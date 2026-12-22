import { num } from './derive'
import { isSimulated } from './store'
import type { HaRegistry, HaSource, HassEntity } from './types'

/*
 * Live camera pictures from Home Assistant. A camera can arrive in four ways; cameraModes lists the ones it offers, best
 * first, and the player (ui/LiveVideo.tsx) moves on to the next one when a way does not work:
 * - webrtc: direct video with under a second of delay (Home Assistant 2024.11 and newer, for every stream through its
 *   built in go2rtc)
 * - hls: video in short pieces, a few seconds behind; played with hls.js, which behaves the same on every Android browser
 * - mjpeg: a picture stream every camera has
 * - still: single pictures, refreshed every second
 * Everything here only reads: no service is called.
 */

export type CameraMode = 'webrtc' | 'hls' | 'mjpeg' | 'still'

/** CameraEntityFeature.STREAM of Home Assistant */
const STREAM = 2
/** Give up on a way that shows no picture within this time (ms) */
const WAIT = { webrtc: 9000, hls: 20_000 }

const text = (v: unknown) => (typeof v === 'string' && v ? v : null)
/** Home Assistant gives paths ("/api/..."); the app may be opened from another origin */
const full = (source: HaSource | null, path: string) => (/^(https?:|data:|blob:)/.test(path) ? path : (source?.url?.(path) ?? path))

/** Address of an entity's picture as it is (a player's cover art, a person's photo); null when it has none */
export function pictureOf(source: HaSource | null, e: HassEntity | undefined): string | null {
  const picture = text(e?.attributes.entity_picture)
  return picture ? full(source, picture) : null
}

/** Address of the camera's current picture; tick changes it, so the browser loads a new one */
export function stillUrl(source: HaSource | null, e: HassEntity, tick: number | string): string | null {
  const picture = text(e.attributes.entity_picture)
  if (!picture) return null
  const url = full(source, picture)
  return /^(data:|blob:)/.test(url) ? url : `${url}${url.includes('?') ? '&' : '?'}t=${tick}`
}

/** Address of the camera's picture stream (multipart JPEG) */
export function mjpegUrl(source: HaSource | null, e: HassEntity): string | null {
  const token = text(e.attributes.access_token)
  return token ? full(source, `/api/camera_proxy_stream/${e.entity_id}?token=${token}`) : null
}

/** The camera is switched off or gone: no picture to ask for */
export const cameraDown = (e: HassEntity | undefined) => !e || ['unavailable', 'off'].includes(e.state)

/** Whether the camera is simulated (the demo, the sample home, not connected yet): its picture is the 3D home (scene/CameraFeeds.tsx) */
export const isVirtual = (e: HassEntity | undefined, source: HaSource | null) => !e || !source || source.kind === 'demo' || isSimulated(e.entity_id)

/** The ways this camera can be shown live, best first */
export async function cameraModes(source: HaSource, e: HassEntity): Promise<CameraMode[]> {
  const modes: CameraMode[] = []
  if (source.message) {
    let types: string[]
    try {
      const answer = await source.message<{ frontend_stream_types?: string[] } | null>({ type: 'camera/capabilities', entity_id: e.entity_id })
      types = answer?.frontend_stream_types ?? []
    } catch {
      // Home Assistant before 2024.11 does not know the command: the feature flag tells whether there is a stream
      types = ((num(e.attributes.supported_features) ?? 0) & STREAM) !== 0 ? ['hls'] : []
    }
    if (types.includes('web_rtc') && typeof RTCPeerConnection !== 'undefined') modes.push('webrtc')
    if (types.includes('hls')) modes.push('hls')
  }
  if (mjpegUrl(source, e)) modes.push('mjpeg')
  if (stillUrl(source, e, 0)) modes.push('still')
  return modes
}

export interface StreamEvents {
  /** The first picture is on the screen */
  onPlaying: () => void
  /** This way does not work (or stopped working): try the next one */
  onFail: (reason: string) => void
}

/** Muted video may start by itself; with sound the browser can refuse until the first touch, then it starts muted */
async function play(video: HTMLVideoElement) {
  try {
    await video.play()
  } catch (err) {
    if ((err as DOMException)?.name !== 'NotAllowedError' || video.muted) return
    video.muted = true
    await video.play().catch(() => {})
  }
}

interface WebRtcConfig {
  configuration?: RTCConfiguration
  dataChannel?: string
  getCandidatesUpfront?: boolean
}
type WebRtcEvent =
  | { type: 'session'; session_id: string }
  | { type: 'answer'; answer: string }
  | { type: 'candidate'; candidate: RTCIceCandidateInit | string }
  | { type: 'error'; code: string; message: string }

/** Starts a WebRTC stream in the video element; returns the function that ends it. */
export function startWebRtc(source: HaSource, entityId: string, video: HTMLVideoElement, on: StreamEvents): () => void {
  let done = false
  let peer: RTCPeerConnection | null = null
  let unsubscribe: (() => void) | null = null
  let session: string | null = null
  const waiting: RTCIceCandidateInit[] = []
  const stop = () => {
    done = true
    window.clearTimeout(timer)
    video.removeEventListener('playing', playing)
    unsubscribe?.()
    peer?.close()
    peer = null
    if (video.srcObject) video.srcObject = null
  }
  const fail = (reason: string) => {
    if (done) return
    stop()
    on.onFail(reason)
  }
  const playing = () => {
    window.clearTimeout(timer)
    if (!done) on.onPlaying()
  }
  const timer = window.setTimeout(() => fail('timeout'), WAIT.webrtc)
  video.addEventListener('playing', playing)

  const send = (candidate: RTCIceCandidateInit) =>
    void source.message?.({ type: 'camera/webrtc/candidate', entity_id: entityId, session_id: session, candidate }).catch(() => {
      /* one candidate less; the others may still connect */
    })

  const handle = async (ev: WebRtcEvent) => {
    if (done || !peer) return
    if (ev.type === 'session') {
      session = ev.session_id
      waiting.splice(0).forEach(send)
    } else if (ev.type === 'answer') {
      if (['stable', 'closed'].includes(peer.signalingState)) return
      try {
        await peer.setRemoteDescription({ type: 'answer', sdp: ev.answer })
      } catch {
        fail('answer')
      }
    } else if (ev.type === 'candidate') {
      const init = typeof ev.candidate === 'string' ? { candidate: ev.candidate } : ev.candidate
      // Older versions send the candidate without the media section it belongs to
      const c = init.sdpMid != null || init.sdpMLineIndex != null ? init : { ...init, sdpMid: '0' }
      await peer.addIceCandidate(c).catch(() => {})
    } else if (ev.type === 'error') fail(ev.message || ev.code)
  }

  const start = async () => {
    if (!source.message || !source.listen) return fail('unsupported')
    const config = await source.message<WebRtcConfig>({ type: 'camera/webrtc/get_client_config', entity_id: entityId })
    if (done) return
    const pc = new RTCPeerConnection(config.configuration)
    peer = pc
    // Some cameras (Nest) need a data channel before they send anything
    if (config.dataChannel) pc.createDataChannel(config.dataChannel)
    const stream = new MediaStream()
    pc.ontrack = (ev) => {
      stream.addTrack(ev.track)
      if (video.srcObject !== stream) video.srcObject = stream
      void play(video)
    }
    pc.onicecandidate = (ev) => {
      if (!ev.candidate?.candidate) return
      const c = ev.candidate.toJSON()
      if (session) send(c)
      else waiting.push(c)
    }
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') fail('connection')
    }
    pc.addTransceiver('audio', { direction: 'recvonly' })
    pc.addTransceiver('video', { direction: 'recvonly' })
    await pc.setLocalDescription(await pc.createOffer())
    if (config.getCandidatesUpfront && pc.iceGatheringState !== 'complete')
      await new Promise<void>((resolve) => {
        pc.addEventListener('icegatheringstatechange', () => {
          if (pc.iceGatheringState === 'complete') resolve()
        })
      })
    if (done) return
    // With the candidates gathered first, the local description carries them
    if (config.getCandidatesUpfront) waiting.length = 0
    const off = await source.listen<WebRtcEvent>({ type: 'camera/webrtc/offer', entity_id: entityId, offer: pc.localDescription?.sdp ?? '' }, (ev) => void handle(ev), true)
    if (done) off()
    else unsubscribe = off
  }
  start().catch((err: unknown) => fail(err instanceof Error ? err.message : 'offer'))
  return stop
}

/** Starts an HLS stream in the video element; returns the function that ends it. */
export function startHls(source: HaSource, entityId: string, video: HTMLVideoElement, on: StreamEvents): () => void {
  let done = false
  let destroy: (() => void) | null = null
  const stop = () => {
    done = true
    window.clearTimeout(timer)
    video.removeEventListener('playing', playing)
    destroy?.()
    if (video.getAttribute('src')) {
      video.removeAttribute('src')
      video.load()
    }
  }
  const fail = (reason: string) => {
    if (done) return
    stop()
    on.onFail(reason)
  }
  const playing = () => {
    window.clearTimeout(timer)
    if (!done) on.onPlaying()
  }
  const timer = window.setTimeout(() => fail('timeout'), WAIT.hls)
  video.addEventListener('playing', playing)

  const start = async () => {
    if (!source.message) return fail('unsupported')
    const { url } = await source.message<{ url: string }>({ type: 'camera/stream', entity_id: entityId, format: 'hls' })
    if (done) return
    const address = full(source, url)
    const { default: Hls } = await import('hls.js/light')
    if (done) return
    if (!Hls.isSupported()) {
      if (!video.canPlayType('application/vnd.apple.mpegurl')) return fail('unsupported')
      video.src = address
      video.onerror = () => fail('video')
      return void play(video)
    }
    const hls = new Hls({
      lowLatencyMode: true,
      backBufferLength: 30,
      maxLiveSyncPlaybackRate: 1.5,
      manifestLoadingTimeOut: 30_000,
      levelLoadingTimeOut: 30_000,
      fragLoadingTimeOut: 30_000,
    })
    destroy = () => hls.destroy()
    let mediaErrors = 0
    hls.on(Hls.Events.MANIFEST_PARSED, () => void play(video))
    hls.on(Hls.Events.ERROR, (_, data) => {
      if (!data.fatal) return
      // A decoder hiccup is repaired in place, twice at most; the stream address expires, so anything else starts over
      if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaErrors++ < 2) hls.recoverMediaError()
      else fail(data.details)
    })
    hls.loadSource(address)
    hls.attachMedia(video)
  }
  start().catch((err: unknown) => fail(err instanceof Error ? err.message : 'stream'))
  return stop
}

/** Other entities of the camera's device: siren, spotlight, privacy switch, battery, pan and zoom buttons */
export function deviceMates(registry: HaRegistry | null, entities: Record<string, HassEntity>, id: string): HassEntity[] {
  const device = registry?.entityDevice?.[id]
  if (!device) return []
  return Object.entries(registry.entityDevice!)
    .filter(([other, d]) => d === device && other !== id)
    .map(([other]) => entities[other])
    .filter((e): e is HassEntity => Boolean(e))
}

/**
 * The map a robot vacuum draws: a picture (image or camera entity) of its device with a map in its name. Without a device
 * registry (the demo, users without rights) one whose id holds the robot's own.
 */
export function robotMap(registry: HaRegistry | null, entities: Record<string, HassEntity>, id: string): HassEntity | undefined {
  const own = id.slice(id.indexOf('.') + 1)
  const mates = registry?.entityDevice?.[id] ? deviceMates(registry, entities, id) : Object.values(entities).filter((e) => e.entity_id.includes(own))
  const pictures = mates.filter((e) => /^(image|camera)\./.test(e.entity_id) && text(e.attributes.entity_picture))
  return pictures.find((e) => /map|karta|karte|zemljevid|tloris|mapa|carte|harita|kaart/.test(e.entity_id)) ?? pictures.find((e) => e.entity_id.startsWith('image.'))
}

export type PtzMove = 'left' | 'right' | 'up' | 'down' | 'zoom_in' | 'zoom_out' | 'stop'
const PTZ_MOVES: PtzMove[] = ['zoom_in', 'zoom_out', 'left', 'right', 'up', 'down', 'stop']

/** Pan, tilt and zoom buttons among the camera's entities ("button.yard_ptz_left"), by direction */
export function ptzButtons(mates: HassEntity[]): Partial<Record<PtzMove, HassEntity>> {
  const out: Partial<Record<PtzMove, HassEntity>> = {}
  for (const e of mates) {
    if (!e.entity_id.startsWith('button.') || !/ptz|pan|tilt|zoom|move/.test(e.entity_id)) continue
    const move = PTZ_MOVES.find((m) => e.entity_id.endsWith(`_${m}`))
    if (move && !out[move]) out[move] = e
  }
  return out
}
