import { create } from 'zustand'
import { isOutdoor } from '@/model/geometry'
import type { Layout, Room } from '@/model/types'
import { cleanAreas, vacuumCommand } from './actions'
import { isUnavailable, num } from './derive'
import { isSimulated, useHa } from './store'
import type { HaRegistry, HassEntity } from './types'

/*
 * Cleaning single rooms with a robot vacuum (vacuum.clean_area, Home Assistant 2026.3 or newer). The robot's settings in
 * Home Assistant match the rooms of its map with areas (HaRegistry.cleanAreas); a room of the plan is cleaned through its
 * area. The simulated robot of the sample home cleans every room of its floor.
 */

/** VacuumEntityFeature.CLEAN_AREA */
const CLEAN_AREA = 16384
/** So long after the command a robot may still stand in its dock (it empties the bin, washes the mop) */
const START_MS = 90_000

/** A room (or several that share one area) a robot can clean on its own */
export interface CleanSpot {
  area: string
  name: string
  /** Rooms of the plan */
  rooms: string[]
}

export const cleansRooms = (e: HassEntity) => e.entity_id.startsWith('vacuum.') && ((num(e.attributes.supported_features) ?? 0) & CLEAN_AREA) !== 0

export function cleanSpots(e: HassEntity, layout: Layout | null, registry: HaRegistry | null): CleanSpot[] {
  if (!layout || !cleansRooms(e)) return []
  if (isSimulated(e.entity_id)) {
    const level = layout.levels.find((l) => l.items.some((i) => i.entityId === e.entity_id))
    return (level?.rooms ?? []).filter((r) => !isOutdoor(r) && r.type !== 'garage').map((r) => ({ area: r.id, name: r.name, rooms: [r.id] }))
  }
  const rooms = layout.levels.flatMap((l) => l.rooms)
  return (registry?.cleanAreas?.[e.entity_id] ?? []).map((area) => {
    const own = rooms.filter((r) => r.areaId === area)
    return { area, name: own.length === 1 ? own[0].name : (registry?.areas.find((a) => a.area_id === area)?.name ?? own[0]?.name ?? area), rooms: own.map((r) => r.id) }
  })
}

/** Rooms each robot was sent to from this device: the 3D robot drives there, the room says so. Not stored. */
export const useCleanJobs = create<Record<string, string[]>>()(() => ({}))

/** Rooms of the plan the robot was sent to, while it is at it */
export const roomsToClean = (entityId: string | undefined) => (entityId ? useCleanJobs.getState()[entityId] : undefined)

const endJob = (id: string) => useCleanJobs.setState((jobs) => Object.fromEntries(Object.entries(jobs).filter(([robot]) => robot !== id)), true)

/** Forgets the rooms once the robot is done: it went to work and is on its way home, or it never left */
function watch(id: string) {
  const from = Date.now()
  let out = false
  const off = useHa.subscribe((s) => {
    const state = s.entities[id]?.state
    if (state === 'cleaning') out = true
    if (useCleanJobs.getState()[id] && !(out ? ['docked', 'returning', 'idle', 'error'].includes(state ?? 'docked') : Date.now() - from > START_MS)) return
    off()
    endJob(id)
  })
}

/** Sends the robot to clean these rooms only; none: the whole home */
export async function cleanRooms(e: HassEntity, spots: CleanSpot[]) {
  const id = e.entity_id
  if (!spots.length) {
    endJob(id)
    return vacuumCommand(e, 'start')
  }
  const fresh = !useCleanJobs.getState()[id]
  useCleanJobs.setState({ [id]: spots.flatMap((s) => s.rooms) })
  if (fresh) watch(id)
  return cleanAreas(e, spots.map((s) => s.area))
}

/** The robot that cleans this room, with the room's spot: one that is ready goes before one that does not answer */
export function cleanerOf(room: Room, entities: Record<string, HassEntity>, layout: Layout | null, registry: HaRegistry | null) {
  const found = Object.values(entities).flatMap((e) => {
    const spot = cleansRooms(e) ? cleanSpots(e, layout, registry).find((s) => s.rooms.includes(room.id)) : undefined
    return spot ? [{ robot: e, spot }] : []
  })
  return found.find((f) => !isUnavailable(f.robot)) ?? found[0]
}
