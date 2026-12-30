import type * as THREE from 'three'
import { reachOf, ROOM_REACH } from '@/model/catalog'
import { bounds, isOutdoor, WALL_H } from '@/model/geometry'
import { activeLevel, useLayout } from '@/model/layoutStore'
import type { Layout, Level, Room } from '@/model/types'
import { usePlacement } from '@/model/placement'
import { roofView, useView } from './camera'
import { floorsBelow, floorY, lidOf, lidRise } from './floors'
import { RADIUS } from './fps'
import { ROOF_MAX } from './roof'

/*
 * Where the picture begins. A graphics chip measures how far away things are between the near and the far plane of the
 * camera, finely behind the near one and coarser and coarser with the distance. Some phones have only about 16 bits for it, a
 * few even in some frames and not in the others: with a near plane 5 m in front of a camera 175 m away from the home they
 * could not tell a doormat from the floor below it. Whatever lies flat on the ground (doormats and rugs, the soil under the
 * trees of the street, the water of the pool) took turns with it and flickered, from one frame to the next, although nothing
 * moved. So the near plane goes as far ahead as nothing of the home can be: the plan knows how high things reach. That is 10
 * to 30 times finer everywhere, on every chip.
 *
 * What flies in the air in front of it (rain, snow, fireworks, birds) must not be cut off: kit/surface.ts > AHEAD_GLSL.
 */

/** Part of the home that may stand in front of the camera: from the ground up to top (m) */
interface Reach {
  x0: number
  x1: number
  z0: number
  z1: number
  top: number
}

/** Something may stand a little outside of its room: eaves, a lamp on the outer wall, a crown */
const PAD = 1.5
/** The ground goes on around the home, as far as one can see */
const GROUND: Reach = { x0: -1e6, x1: 1e6, z0: -1e6, z1: 1e6, top: 0.1 }
/** Highest point of a roof with its chimney and the smoke of that above the floor below it (m) */
const ROOF_REACH = WALL_H + ROOF_MAX + 3

const around = (rooms: Room[], pad: number, top: number): Reach | null => {
  if (!rooms.length) return null
  const b = bounds(rooms)
  return { x0: b.minX - pad, x1: b.maxX + pad, z0: b.minZ - pad, z1: b.maxZ + pad, top }
}

/** What of a floor reaches how high, worked out once per state of its plan */
const known = new WeakMap<Level, { lot: Reach | null; house: Reach | null; tall: Reach[] }>()
function reaches(level: Level) {
  let k = known.get(level)
  if (!k) {
    k = {
      lot: around(level.rooms, PAD, ROOM_REACH),
      house: around(level.rooms.filter((r) => !isOutdoor(r)), PAD, ROOM_REACH),
      tall: level.items.flatMap((i) => {
        const top = reachOf(i) + Math.max(0, i.y ?? 0)
        const r = Math.max(1.2, top * 0.5)
        return top > ROOM_REACH ? [{ x0: i.x - r, x1: i.x + r, z0: i.z - r, z1: i.z + r, top }] : []
      }),
    }
    known.set(level, k)
  }
  return k
}

/** How far ahead of the camera (along its view) the box can begin inside the picture; not above 0 when the camera is in it */
function ahead(b: Reach, lift: number, e: ArrayLike<number>, fall: number) {
  const top = b.top + lift
  const [fx, fy, fz] = [-e[8], -e[9], -e[10]]
  // Its closest corner (looking up at the sky: one far below, the street of a flat)
  const corner = fx * ((fx > 0 ? b.x0 : b.x1) - e[12]) + fz * ((fz > 0 ? b.z0 : b.z1) - e[14]) + fy * ((fy > 0 ? lift - 40 : top) - e[13])
  // Seen from above: the steepest ray of the picture reaches the height of its top first
  const above = e[13] <= top ? -Infinity : fall > 1e-4 ? (e[13] - top) / fall : Infinity
  return Math.max(corner, above)
}

/** Distance along the view at which the first thing of the home can stand (m); Infinity: nothing of it is in the picture */
function firstOf(camera: THREE.PerspectiveCamera, layout: Layout, open: Level) {
  const e = camera.matrixWorld.elements
  // How far the steepest ray of the picture falls on every meter ahead
  const fall = e[9] + (Math.tan((camera.fov * Math.PI) / 360) / camera.zoom) * Math.abs(e[5])
  const { roof, lowerFloors } = useView.getState()
  const { lid } = roofView
  let near = Infinity
  const add = (b: Reach | null, lift = 0, top = 0) => {
    if (b) near = Math.min(near, ahead(top > b.top ? { ...b, top } : b, lift, e, fall))
  }
  const addFloor = (l: Level, lift: number, roofed: boolean) => {
    const r = reaches(l)
    add(r.lot, lift)
    r.tall.forEach((b) => add(b, lift))
    // The closed house; its roofs on their way up or down as well
    if (roofed) add(r.house, lift, ROOF_REACH + (lid < 1 ? 2.5 : 0))
  }
  addFloor(open, 0, lid > 0)
  if (lowerFloors) for (const l of floorsBelow(layout, open)) addFloor(l, floorY(l, open), lid > 0)
  if (lid > 0) for (const l of lidOf(layout, open, roof)) addFloor(l, floorY(l, open) + lidRise(), true)
  add(GROUND)
  if (useLayout.getState().mode === 'edit') {
    // What is in the hand is not in the plan yet, and may be held anywhere: a tree, a new room
    const { target } = usePlacement.getState()
    add(GROUND, 0, target?.type === 'item' ? reachOf({ kind: target.kind, ...target.extra }) : ROOM_REACH)
  }
  return near
}

/** Never closer than this (m) */
const NEAR = 0.3

/** In walk mode: the corners of the near plane stay clear of a wall right in front of the eyes (fps.ts > RADIUS) */
function walkNear(camera: THREE.PerspectiveCamera) {
  const up = Math.tan((camera.fov * Math.PI) / 360)
  return (0.9 * RADIUS) / Math.hypot(1, up, up * camera.aspect)
}

/** Puts the near plane in front of the home, right before a frame is drawn (BatchLayer.tsx); d: the camera's distance to its target */
export function fitNear(camera: THREE.PerspectiveCamera, d: number) {
  let near = useView.getState().fps ? walkNear(camera) : Math.max(NEAR, d * 0.03)
  const s = useLayout.getState()
  const open = activeLevel(s)
  if (s.layout && open && !useView.getState().fps) {
    const first = firstOf(camera, s.layout, open)
    // (a margin for what stirs: a crown in the wind, a light on a tree)
    if (Number.isFinite(first)) near = Math.min(Math.max(near, first * 0.97 - 0.3), camera.far * 0.5)
  }
  if (Math.abs(camera.near - near) < near * 0.005) return
  camera.near = near
  camera.updateProjectionMatrix()
}
