import type { ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { isOutdoor, rectsOf } from '@/model/geometry'
import { activeLevel, useLayout } from '@/model/layoutStore'
import type { Room } from '@/model/types'
import { cameraKey, clickSlop, pointerKind, roofView, useView } from './camera'

/*
 * The closed house (its roof is down, view mode): a press opens the room below the finger. The camera goes there, the roof
 * lifts and the room's card opens. Nothing under the roof is switched by a touch: what cannot be seen must not react.
 */

/** Height (m) at which the pressed point is looked up: about where the room shows once the roof is off */
const LOOK_Y = 0.9
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -LOOK_Y)
const hit = new THREE.Vector3()

export const houseClosed = () => roofView.covered && useLayout.getState().mode === 'view' && !useView.getState().fps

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

/** A press on the closed house; levelId: the floor whose roof was pressed */
export function enterRoom(e: ThreeEvent<MouseEvent>, levelId?: string) {
  if (!houseClosed() || e.delta > clickSlop(pointerKind.last) || cameraKey()) return
  const s = useLayout.getState()
  const level = levelId ? s.layout?.levels.find((l) => l.id === levelId) : activeLevel(s)
  const p = e.ray.intersectPlane(plane, hit) ?? e.point
  const room = level && nearestRoom(level.rooms, p.x, p.z)
  if (!room) return
  if (level.id !== s.levelId) s.setLevel(level.id)
  s.select({ type: 'room', id: room.id })
  useView.getState().request({ kind: 'room', id: room.id })
}
