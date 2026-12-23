import { useEffect } from 'react'
import { create } from 'zustand'
import { deviceClass, domainOf, friendlyName } from '@/ha/derive'
import { ofDomain } from '@/ha/states'
import { useHa } from '@/ha/store'
import type { Entities, HaRegistry } from '@/ha/types'
import { keyName } from '@/ha/words'
import { bindingsOf } from '@/model/bindings'
import { cameraIdOf, seenOf } from '@/model/cameras'
import { DOORBELL } from '@/model/generate'
import { useLayout } from '@/model/layoutStore'
import type { Item, Layout } from '@/model/types'
import { useCameras } from './cameraState'

/*
 * Someone rings: the live picture of the doorbell's camera opens by itself, with the lock of the door next to it
 * (ui/CameraViewer.tsx). A ring is an event entity that changes, or a button-like sensor that turns on: whatever is bound to
 * a doorbell or a chime in the plan, and entities of Home Assistant that are doorbells by their class or name.
 */

const KEY = 'homescape-doorbell-popup'
const read = () => {
  try {
    return localStorage.getItem(KEY) !== '0'
  } catch {
    return true
  }
}
/** Whether the picture opens by itself (remembered on this device) */
export const useDoorbellSetting = create<{ on: boolean; set: (on: boolean) => void }>((set) => ({
  on: read(),
  set: (on) => {
    try {
      localStorage.setItem(KEY, on ? '1' : '0')
    } catch {
      /* storage unavailable: valid for this session only */
    }
    set({ on })
  },
}))

const RING_DOMAINS = ['event', 'binary_sensor', 'button', 'input_button']
/** Sensors of a doorbell that are not its button */
const NOT_A_RING = /motion|person|animal|vehicle|package|battery|connectivity|occupancy|sound|tamper/
/** An event older than this is not a ring now (a reconnect sends all states again) */
const FRESH_MS = 60_000

const allItems = (layout: Layout | null): Item[] => layout?.levels.flatMap((l) => l.items) ?? []

/** Entities that ring: those of doorbells, chimes and intercoms in the plan, and those recognized by class or name */
function isRing(id: string, entities: Entities, items: Item[]) {
  if (!RING_DOMAINS.includes(domainOf(id)) || NOT_A_RING.test(id)) return false
  const e = entities[id]
  const dc = deviceClass(e) ?? ''
  // Someone walking by, a car and a parcel ring no bell, whatever the language of their names
  if (NOT_A_RING.test(dc) || NOT_A_RING.test(keyName(id)) || seenOf(e)) return false
  if (domainOf(id) === 'event' && dc === 'doorbell') return true
  if (items.some((i) => ['doorbell', 'chime', 'intercom'].includes(i.kind) && bindingsOf(i).includes(id))) return true
  return DOORBELL.test(`${id.replace(/_/g, ' ')} ${friendlyName(e)}`.toLowerCase())
}

/** The camera to show for a ring: on the same item, on the same device, a doorbell camera of the plan, one named like a doorbell */
export function ringCamera(id: string, entities: Entities, registry: HaRegistry | null, layout: Layout | null): string | null {
  const items = allItems(layout)
  const here = items.find((i) => bindingsOf(i).includes(id) && cameraIdOf(i))
  if (here) return cameraIdOf(here)
  const device = registry?.entityDevice?.[id]
  const cams = ofDomain(entities, 'camera').map((c) => c.entity_id)
  const mate = device ? cams.find((c) => registry?.entityDevice?.[c] === device) : undefined
  if (mate) return mate
  const bell = items.find((i) => (i.kind === 'doorbell' || i.kind === 'intercom') && cameraIdOf(i))
  if (bell) return cameraIdOf(bell)
  return cams.find((c) => DOORBELL.test(`${c.replace(/_/g, ' ')} ${friendlyName(entities[c])}`.toLowerCase())) ?? null
}

/** Watches for rings while the app is open */
export function useDoorbell() {
  useEffect(
    () =>
      useHa.subscribe((s, p) => {
        // Not on the first states of a connection
        if (s.entities === p.entities || s.source !== p.source || !useDoorbellSetting.getState().on) return
        const layout = useLayout.getState().layout
        let items: Item[] | null = null
        for (const b of RING_DOMAINS.flatMap((d) => ofDomain(s.entities, d))) {
          const id = b.entity_id
          const a = p.entities[id]
          if (!a || a === b || a.state === b.state || ['unavailable', 'unknown'].includes(b.state)) continue
          const d = domainOf(id)
          if (d === 'binary_sensor' && (b.state !== 'on' || a.state !== 'off')) continue
          items ??= allItems(layout)
          if (!isRing(id, s.entities, items)) continue
          if (d !== 'binary_sensor' && Date.now() - Date.parse(b.state) > FRESH_MS) continue
          const camera = ringCamera(id, s.entities, s.registry, layout)
          if (!camera) continue
          const name = friendlyName(s.entities[camera])
          useCameras.setState({ key: camera, view: 'single', from: null, ring: { at: Date.now(), name, entityId: id } })
          return
        }
      }),
    [],
  )
}
