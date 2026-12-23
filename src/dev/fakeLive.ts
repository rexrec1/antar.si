import { toRegistry, type RegLists } from '@/ha/registry'
import { useHa } from '@/ha/store'
import type { Entities, HaArea, HaFloor, HaMessage, HaSource, HassEntity } from '@/ha/types'

/*
 * Test hook (window.__homescape.fakeLive): a source that imitates a live HA connection. It connects to no real home; it
 * records the service calls it receives (to check that the sample home's commands never reach the real HA). It carries a
 * single "real" light and whatever fakeHome adds. demo() switches back to the demo connection.
 */

export const fakeCalls: { domain: string; service: string; data: Record<string, unknown> }[] = []

/*
 * User data store of the fake HA (for the page's lifetime; plan sync test, ha/planSync.ts). put imitates a write from
 * another device: it notifies subscribers (the real HA also echoes its own writes to subscribers).
 */
const userStore = new Map<string, unknown>()
const userSubs = new Map<string, Set<(v: unknown) => void>>()
const copy = (v: unknown) => (v == null ? null : (JSON.parse(JSON.stringify(v)) as unknown))
export const fakeUserData = {
  /** While true every read and write fails, like a dropped connection */
  failing: false,
  /** Home Assistant user of the connection (plan sync tells accounts apart) */
  user: 'user-a',
  get: (key: string) => copy(userStore.get(key)),
  put(key: string, value: unknown) {
    if (value == null) userStore.delete(key)
    else userStore.set(key, copy(value))
    for (const cb of userSubs.get(key) ?? []) cb(copy(userStore.get(key)))
  },
}

/** What the fake home has besides its lamp: entities, the device, area and model of each, and the answers to WebSocket commands by type */
export const fakeHome = {
  entities: {} as Entities,
  devices: {} as Record<string, string>,
  areas: {} as Record<string, string>,
  /** Its floors; an area says which one it is on (floor_id) */
  floors: [] as HaFloor[],
  models: {} as Record<string, string>,
  /** Where the texts of an entity's states are: "integration.translation_key" */
  words: {} as Record<string, string>,
  /** Entities somebody hid in Home Assistant, and settings of devices */
  skip: [] as string[],
  /** Areas a robot vacuum knows, by its entity */
  cleanAreas: {} as Record<string, string[]>,
  /** Home Assistant's own lists of areas, devices and entities: read like those of a real connection (ha/registry.ts) in place of the above */
  lists: null as RegLists | null,
  /** Stream kinds its cameras offer, as Home Assistant reports them; webrtc: whether the offered WebRTC stream works */
  camera: { types: ['web_rtc'] as string[], webrtc: true },
  /** Answers to other commands (a value, or a function of the command); a missing one fails like an unknown command */
  answers: {} as Record<string, unknown>,
  /** Services it refuses ("tts.speak") and the reason it gives */
  refuses: {} as Record<string, string>,
  /** Commands received, newest last */
  messages: [] as HaMessage[],
}
let notify: ((e: Entities) => void) | null = null
const answerTo = (msg: HaMessage) => {
  const a = fakeHome.answers[msg.type]
  return typeof a === 'function' ? (a as (m: HaMessage) => unknown)(msg) : a
}

/** Subscriptions by command: an event for them, like a new message in Home Assistant */
const listeners = new Map<string, Set<(ev: unknown) => void>>()
export const fakeEvent = (type: string, ev: unknown) => listeners.get(type)?.forEach((cb) => cb(ev))

let tellStatus: ((status: 'lost' | 'ready' | 'denied') => void) | null = null
/** The connection drops or is back, as when Home Assistant restarts */
export const fakeStatus = (status: 'lost' | 'ready' | 'denied') => tellStatus?.(status)
const LAMP: Entities = { 'light.real_lamp': { entity_id: 'light.real_lamp', state: 'off', attributes: { friendly_name: 'Real lamp' } } }
/** Changes or adds an entity of the fake home, like a state change in Home Assistant */
export function fakeEntity(e: HassEntity) {
  fakeHome.entities = { ...fakeHome.entities, [e.entity_id]: e }
  notify?.({ ...LAMP, ...fakeHome.entities })
}

/** A WebRTC camera inside the page: answers the offer with a moving test picture */
async function fakeCameraAnswer(offer: string, send: (ev: unknown) => void) {
  const c = document.createElement('canvas')
  c.width = 640
  c.height = 360
  const g = c.getContext('2d')!
  let n = 0
  const timer = window.setInterval(() => {
    g.fillStyle = `hsl(${(n++ * 4) % 360} 70% 45%)`
    g.fillRect(0, 0, 640, 360)
    g.fillStyle = '#fff'
    g.fillRect((n * 9) % 600, 160, 40, 40)
  }, 60)
  const pc = new RTCPeerConnection()
  const stream = c.captureStream(15)
  pc.onicecandidate = (ev) => ev.candidate && send({ type: 'candidate', candidate: ev.candidate.toJSON() })
  await pc.setRemoteDescription({ type: 'offer', sdp: offer })
  stream.getTracks().forEach((track) => pc.addTrack(track, stream))
  await pc.setLocalDescription(await pc.createAnswer())
  send({ type: 'session', session_id: 'fake' })
  send({ type: 'answer', answer: pc.localDescription!.sdp })
  return {
    candidate: (init: RTCIceCandidateInit) => pc.addIceCandidate(init).catch(() => {}),
    stop: () => {
      window.clearInterval(timer)
      stream.getTracks().forEach((track) => track.stop())
      pc.close()
    },
  }
}
let fakePeer: Awaited<ReturnType<typeof fakeCameraAnswer>> | null = null

export async function fakeLive(areas: HaArea[] = []) {
  fakeCalls.length = 0
  fakeHome.messages.length = 0
  const source: HaSource = {
    kind: 'live',
    label: 'Test',
    subscribe(cb) {
      notify = cb
      cb({ ...LAMP, ...fakeHome.entities })
      return () => {
        notify = null
      }
    },
    url: (path) => new URL(path, location.origin).href,
    async message<T>(msg: HaMessage) {
      fakeHome.messages.push(msg)
      const answer = (v: unknown) => v as T
      if (msg.type === 'camera/capabilities') return answer({ frontend_stream_types: fakeHome.camera.types })
      if (msg.type === 'camera/webrtc/get_client_config') return answer({ configuration: {} })
      if (msg.type === 'camera/webrtc/candidate') return answer(await fakePeer?.candidate(msg.candidate as RTCIceCandidateInit))
      if (msg.type in fakeHome.answers) return answer(answerTo(msg))
      throw new Error(`Unknown command: ${msg.type}`)
    },
    async listen<T>(msg: HaMessage, cb: (ev: T) => void) {
      fakeHome.messages.push(msg)
      if (msg.type === 'camera/webrtc/offer') {
        if (!fakeHome.camera.webrtc) {
          queueMicrotask(() => cb({ type: 'error', code: 'webrtc_offer_failed', message: 'no stream' } as T))
          return () => {}
        }
        fakePeer = await fakeCameraAnswer(String(msg.offer), (ev) => cb(ev as T))
        const peer = fakePeer
        return () => peer.stop()
      }
      if (msg.type in fakeHome.answers) {
        queueMicrotask(() => cb(answerTo(msg) as T))
        const set = listeners.get(msg.type) ?? new Set()
        listeners.set(msg.type, set)
        set.add(cb as (ev: unknown) => void)
        return () => void set.delete(cb as (ev: unknown) => void)
      }
      throw new Error(`Unknown command: ${msg.type}`)
    },
    async callService(domain, service, data) {
      fakeCalls.push({ domain, service, data })
      const reason = fakeHome.refuses[`${domain}.${service}`]
      if (reason) throw { code: 'home_assistant_error', message: reason }
    },
    async registry() {
      if (fakeHome.lists) return toRegistry(fakeHome.lists)
      return { areas, floors: fakeHome.floors, entityArea: { ...fakeHome.areas }, skip: [...fakeHome.skip], entityDevice: { ...fakeHome.devices }, entityModel: { ...fakeHome.models }, entityWords: { ...fakeHome.words }, cleanAreas: { ...fakeHome.cleanAreas } }
    },
    async lengthUnit() {
      return 'km'
    },
    onStatus(cb) {
      tellStatus = cb
      return () => {
        tellStatus = null
      }
    },
    userData: {
      async get(key) {
        if (fakeUserData.failing) throw new Error('connection lost')
        return fakeUserData.get(key)
      },
      async set(key, value) {
        if (fakeUserData.failing) throw new Error('connection lost')
        fakeUserData.put(key, value)
      },
      async owner() {
        return fakeUserData.user
      },
      async subscribe(key, cb) {
        const set = userSubs.get(key) ?? new Set()
        userSubs.set(key, set)
        set.add(cb)
        // HA also sends the current value on subscribe
        queueMicrotask(() => cb(fakeUserData.get(key)))
        return () => set.delete(cb)
      },
    },
    close() {},
  }
  await useHa.getState().attach(source)
  return true
}
