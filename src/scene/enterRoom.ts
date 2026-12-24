import type { ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { isOutdoor, rectsOf, roomAt } from '@/model/geometry'
import { activeLevel, useLayout } from '@/model/layoutStore'
import type { Room } from '@/model/types'
import { cameraKey, clickSlop, pointerKind, roofView, useView } from './camera'
import { floorY } from './floors'

/*
 * The closed house (its roof is down, view mode): a press opens the room below the finger, on whichever floor it is. The
 * camera goes there, the roof (with the floors above) lifts and the room's card opens. Nothing under the roof is switched by
 * a touch: what cannot be seen must not react. In edit mode the house is closed while its exterior is being chosen.
 */

/** Height above the floor (m) at which the pressed point is looked up: about where the room shows once the roof is off */
const LOOK_Y = 0.9
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -LOOK_Y)
const hit = new THREE.Vector3()

export const houseClosed = () => roofView.covered && !useView.getState().fps && (useLayout.getState().mode === 'view' || useView.getState().exterior)

/** How much is seen from above of what stands at (x, z) on the open floor: nothing under the closed roof, all of it outside, in the open house and in the walk */
export function seenFromAbove(rooms: Room[], x: number, z: number) {
  if (roofView.lid <= 0 || useView.getState().fps) return 1
  const room = roomAt(rooms, x, z)
  return room && !isOutdoor(room) ? 1 - roofView.lid : 1
}

/** The indoor room at (x, z), else the nearest one (the eaves reach beyond the walls) */
function nearestRoom(rooms: Room[], x: number, z: number) {
  let best: Room | null = null
  let least = Infinity
  for (const room of rooms) {
    if (isOutdoor(room)) continue
    for (const r of rectsOf(room)) {
      const d = Math.hypot(Math.max(r.x - x, 0, x - r.x - r.w), Math.max(r.z - z, 0, z - r.z - r.d))
      if (d < least) [best, least] = [room, d]
    }
  }
  return best
}

/** A press on the closed house; levelId: the floor whose roof, wall or ground was pressed (the open one when not given) */
export function enterRoom(e: ThreeEvent<MouseEvent>, levelId?: string) {
  if (!houseClosed() || e.delta > clickSlop(pointerKind.last) || cameraKey()) return
  const s = useLayout.getState()
  const open = activeLevel(s)
  const level = levelId ? s.layout?.levels.find((l) => l.id === levelId) : open
  if (!level || !open) return
  plane.constant = -LOOK_Y - floorY(level, open)
  const p = e.ray.intersectPlane(plane, hit) ?? e.point
  const outside = level.id !== open.id ? roomAt(level.rooms, e.point.x, e.point.z) : null
  // The garden of another floor: it opens like the garden of the open one, by a press on its ground
  const room = outside && isOutdoor(outside) && e.point.y < floorY(level, open) + 0.1 ? outside : nearestRoom(level.rooms, p.x, p.z)
  if (!room) return
  if (level.id !== s.levelId) s.setLevel(level.id)
  s.select({ type: 'room', id: room.id })
  if (!isOutdoor(room)) useView.getState().request({ kind: 'room', id: room.id })
}

/** The other floors only take the pointer as part of the closed house: spread these on what they are made of */
export function closedHouse(levelId: string) {
  const stop = (e: ThreeEvent<PointerEvent | MouseEvent>) => e.stopPropagation()
  return {
    raycast(this: THREE.Mesh, raycaster: THREE.Raycaster, hits: THREE.Intersection[]) {
      if (houseClosed()) THREE.Mesh.prototype.raycast.call(this, raycaster, hits)
    },
    onPointerDown: stop,
    onPointerMove: stop,
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation()
      pointAtHouse(true)
    },
    onPointerOut: () => pointAtHouse(false),
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation()
      enterRoom(e, levelId)
    },
  }
}

let hand = false
/** A hand over the closed house: it can be pressed */
export function pointAtHouse(on: boolean) {
  if (on === hand || (on && !houseClosed())) return
  hand = on
  document.body.style.cursor = on ? 'pointer' : 'auto'
}
