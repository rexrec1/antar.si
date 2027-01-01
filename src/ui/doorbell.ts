import { useEffect } from 'react'
import { create } from 'zustand'
import { deviceClass, domainOf, friendlyName, num } from '@/ha/derive'
import { together } from '@/ha/names'
import { ofDomain } from '@/ha/states'
import { useHa } from '@/ha/store'
import type { Entities, HaRegistry } from '@/ha/types'
import { keyName } from '@/ha/words'
import { bindingsOf } from '@/model/bindings'
import { cameraIdOf, RINGING, saysVisitor, seenOf } from '@/model/cameras'
import { DOORBELL } from '@/model/generate'
import { useLayout } from '@/model/layoutStore'
import type { Item, Layout } from '@/model/types'
import { callAtDoor } from '@/scene/callerState'
import { useCameras } from './cameraState'
import { keepVisitor } from './visitors'

/*
 * Someone rings: the live picture of the doorbell's camera opens by itself, with the lock of the door next to it
 * (ui/CameraViewer.tsx), a few pictures of it are kept for whoever is out (ui/visitors.ts), and somebody stands at the door
 * of the 3D home (scene/Caller.tsx). A ring is an event entity that changes, or a button-like sensor that turns on: whatever
 * is bound to a doorbell or a chime in the plan, and entities of Home Assistant that are doorbells by their class or name
 * (or say "visitor", model/cameras.ts > saysVisitor). A sensor with a word for it ("ringing") has to be bound.
 */

const KEYS = { on: 'homescape-doorbell-popup', keep: 'homescape-doorbell-pictures' }
type Choice = keyof typeof KEYS
const read = (what: Choice) => {
  try {
    return localStorage.getItem(KEYS[what]) !== '0'
  } catch {
    return true
  }
}
/** Whether the live picture opens by itself, and whether pictures of who rings are kept (remembered on this device) */
export const useDoorbellSetting = create<Record<Choice, boolean> & { set: (what: Choice, to: boolean) => void }>((set) => ({
  on: read('on'),
  keep: read('keep'),
  set: (what, to) => {
    try {
      localStorage.setItem(KEYS[what], to ? '1' : '0')
    } catch {
      /* storage unavailable: valid for this session only */
    }
    set({ [what]: to })
  },
}))

const RING_DOMAINS = ['event', 'binary_sensor', 'button', 'input_button']
/** Sensors of a doorbell that are not its button */
const NOT_A_RING = /motion|person|animal|vehicle|package|battery|connectivity|occupancy|sound|tamper/
/** An event older than this is not a ring now (a reconnect sends all states again) */
const FRESH_MS = 60_000

const allItems = (layout: Layout | null): Item[] => layout?.levels.flatMap((l) => l.items) ?? []
const atDoor = (i: Item) => ['doorbell', 'chime', 'intercom'].includes(i.kind)

/** Entities that ring: those of doorbells, chimes and intercoms in the plan, and those recognized by class or name */
export function isRing(id: string, entities: Entities, items: Item[]) {
  const d = domainOf(id)
  const e = entities[id]
  const bound = () => items.some((i) => atDoor(i) && bindingsOf(i).includes(id))
  if (d === 'sensor') return num(e?.state) == null && bound()
  if (!RING_DOMAINS.includes(d)) return false
  const { registry } = useHa.getState()
  if (e && saysVisitor(e, ofDomain(entities, 'camera').some((c) => together(registry, id, c.entity_id)))) return true
  if (NOT_A_RING.test(id)) return false
  const dc = deviceClass(e) ?? ''
  // Someone walking by, a car and a parcel ring no bell, whatever the language of their names
  if (NOT_A_RING.test(dc) || NOT_A_RING.test(keyName(id)) || seenOf(e)) return false
  if (d === 'event' && dc === 'doorbell') return true
  if (bound()) return true
  return DOORBELL.test(`${id.replace(/_/g, ' ')} ${friendlyName(e)}`.toLowerCase())
}

/** The camera to show for a ring: on the same item, on the same device, a doorbell camera of the plan, one named like a doorbell */
export function ringCamera(id: string, entities: Entities, registry: HaRegistry | null, layout: Layout | null): string | null {
  const items = allItems(layout)
  const here = items.find((i) => bindingsOf(i).includes(id) && cameraIdOf(i))
  if (here) return cameraIdOf(here)
  const cams = ofDomain(entities, 'camera').map((c) => c.entity_id)
  const mate = cams.find((c) => together(registry, id, c))
  if (mate) return mate
  const bell = items.find((i) => (i.kind === 'doorbell' || i.kind === 'intercom') && cameraIdOf(i))
  if (bell) return cameraIdOf(bell)
  return cams.find((c) => DOORBELL.test(`${c.replace(/_/g, ' ')} ${friendlyName(entities[c])}`.toLowerCase())) ?? null
}

/** Sensors bound to what hangs at the door; asked at every change in the home, so only looked up when the plan is another one */
let wired: { layout: Layout | null; ids: string[] } = { layout: null, ids: [] }
function sensorsAtDoor(layout: Layout | null) {
  if (wired.layout !== layout) wired = { layout, ids: [...new Set(allItems(layout).filter(atDoor).flatMap(bindingsOf))].filter((id) => domainOf(id) === 'sensor') }
  return wired.ids
}

/** Watches for rings while the app is open */
export function useDoorbell() {
  useEffect(
    () =>
      useHa.subscribe((s, p) => {
        // Not on the first states of a connection
        const { on, keep } = useDoorbellSetting.getState()
        if (s.live === p.live || s.source !== p.source) return
        const layout = useLayout.getState().layout
        let items: Item[] | null = null
        for (const b of [...RING_DOMAINS.flatMap((d) => ofDomain(s.live, d)), ...sensorsAtDoor(layout).flatMap((id) => s.live[id] ?? [])]) {
          const id = b.entity_id
          const a = p.live[id]
          if (!a || a === b || a.state === b.state || ['unavailable', 'unknown'].includes(b.state)) continue
          const d = domainOf(id)
          if (d === 'binary_sensor' && (b.state !== 'on' || a.state !== 'off')) continue
          if (d === 'sensor' && (!RINGING.test(b.state) || RINGING.test(a.state))) continue
          items ??= allItems(layout)
          if (!isRing(id, s.live, items)) continue
          // The state of an event or a button is the moment it happened. By the clock of Home Assistant, like in the house log
          const moment = d !== 'binary_sensor' && d !== 'sensor'
          const at = Date.parse((moment ? b.state : b.last_changed) ?? '') || Date.now()
          if (moment && Date.now() - at > FRESH_MS) continue
          callAtDoor(id, at)
          const camera = on || keep ? ringCamera(id, s.live, s.registry, layout) : null
          if (!camera) continue
          if (keep) void keepVisitor(id, at, camera)
          if (on) useCameras.setState({ key: camera, view: 'single', from: null, ring: { at: Date.now(), name: friendlyName(s.live[camera]), entityId: id } })
          return
        }
      }),
    [],
  )
}
