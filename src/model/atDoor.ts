import { isApartment } from './apartment'
import { bindingsOf } from './bindings'
import { besideDoor, exteriorSide, frontDoor, isOutdoor, roomAt } from './geometry'
import { personGrid, route } from './people'
import { isFree, nearestFree } from './pets'
import type { Item, Layout, Level } from './types'

/*
 * Somebody rings at the door: where they stand in the 3D home and how they walk off again when nobody opens
 * (scene/Caller.tsx).
 */

export interface CallerSpot {
  levelId: string
  x: number
  z: number
  /** Heading: to the bell, or to the door */
  rot: number
  /** Heading away from the house */
  out: number
  /** Height of the button (m) */
  reach: number
}

/** Steps away from the wall of the bell and to its side, and from the door without one (m) */
const AWAY = 0.84
const ASIDE = 0.16
const AT_DOOR = 0.75
/** How far whoever was not let in walks before they are out of sight (m) */
export const WALKS_OFF = 3.4

/** From the ground up: the front door is rarely on the upper floor */
const fromGround = (layout: Layout) => [...layout.levels].sort((a, b) => Math.abs(a.elevation ?? 0) - Math.abs(b.elevation ?? 0))

/** Free floor at a point, else next to it on the same ground; outside the plan nothing is in the way */
function roomFor(level: Level, p: { x: number; z: number }) {
  const room = level.rooms.indexOf(roomAt(level.rooms, p.x, p.z)!)
  const grid = personGrid(level)
  return room < 0 || isFree(grid, p.x, p.z, true) ? p : (nearestFree(grid, p.x, p.z, { room, outdoor: true, max: 0.9 }) ?? p)
}

/** Where somebody stands who rings at this bell: in front of it, else of the front door; null in a flat, whose stairs are not drawn */
export function callerSpot(layout: Layout | null | undefined, bell: string): CallerSpot | null {
  if (!layout || isApartment(layout)) return null
  const inFront = (level: Level, it: Item): CallerSpot => {
    const [s, c] = [Math.sin(it.rot), Math.cos(it.rot)]
    const p = roomFor(level, { x: it.x + s * AWAY + c * ASIDE, z: it.z + c * AWAY - s * ASIDE })
    return { levelId: level.id, ...p, rot: Math.atan2(it.x - p.x, it.z - p.z), out: it.rot, reach: 1.38 + (it.y ?? 0) }
  }
  const outside = layout.levels.flatMap((l) =>
    l.items.flatMap((item) => {
      if (item.kind !== 'doorbell') return []
      const spot = inFront(l, item)
      const room = roomAt(l.rooms, spot.x, spot.z)
      return !room || isOutdoor(room) ? [{ item, spot }] : []
    }),
  )
  const own = outside.find(({ item }) => bindingsOf(item).includes(bell)) ?? outside[0]
  if (own) return own.spot
  for (const level of fromGround(layout)) {
    const way = frontDoor(level.items, level.rooms)
    if (!way) continue
    const rot = way.door.rot + (way.side > 0 ? 0 : Math.PI)
    return { levelId: level.id, ...roomFor(level, besideDoor(way.door, -way.side, AT_DOOR)), rot, out: rot + Math.PI, reach: 1.2 }
  }
  return null
}

const GATES = ['gate', 'drivewayGate', 'barrier']
/** An outer door so near to a bell is the one it hangs beside (m) */
const BESIDE = 3.5

/**
 * What is opened for whoever rings at this bell: the door beside it, the front door and the gates. Somebody who goes out
 * to the terrace behind the house has not met them.
 */
export function doorsFor(layout: Layout | null | undefined, bell: string): Item[] {
  if (!layout) return []
  const levels = fromGround(layout)
  const doors = new Set(levels.flatMap((l) => l.items.filter((i) => GATES.includes(i.kind))))
  for (const l of levels) {
    const front = frontDoor(l.items, l.rooms, isApartment(layout))
    if (!front) continue
    doors.add(front.door)
    break
  }
  for (const l of levels)
    for (const b of l.items.filter((i) => i.kind === 'doorbell' && bindingsOf(i).includes(bell))) {
      const way = (i: Item) => Math.hypot(i.x - b.x, i.z - b.z)
      const near = l.items.filter((i) => i.kind === 'door' && way(i) < BESIDE && exteriorSide(i, l.rooms) !== 0).sort((x, y) => way(x) - way(y))[0]
      if (near) doors.add(near)
    }
  return [...doors]
}

/** The way they walk off: straight away from the house, around whatever stands there */
export function wayOff(level: Level, { x, z, out }: CallerSpot) {
  const to = { x: x + Math.sin(out) * WALKS_OFF, z: z + Math.cos(out) * WALKS_OFF }
  return route(level, { x, z }, { ...to, y: 0, rot: out, pose: 'stand', roomId: roomAt(level.rooms, to.x, to.z)?.id ?? null })
}
