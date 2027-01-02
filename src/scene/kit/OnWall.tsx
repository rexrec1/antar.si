import { type ReactNode, type RefObject, useEffect, useRef } from 'react'
import type * as THREE from 'three'
import { WALL_H } from '@/model/geometry'
import { useWallHeight } from './wallHeight'

/**
 * Shows what hangs on a wall as long as the wall reaches its middle (height in m): it goes with its wall when that is cut away,
 * instead of hanging in the air with its back to the camera. wall: a group whose local +z looks into the room, this one unless given.
 */
export function OnWall({ wall, interior, middle, always = false, children }: { wall?: RefObject<THREE.Group | null>; interior: boolean; middle: number; always?: boolean; children: ReactNode }) {
  const group = useRef<THREE.Group>(null)
  const height = useRef(WALL_H)
  const show = () => {
    if (group.current) group.current.visible = always || height.current > middle
  }
  useEffect(show)
  useWallHeight(wall ?? group, interior, WALL_H, (h) => {
    height.current = h
    show()
  })
  return (
    <group ref={group} name="on-wall">
      {children}
    </group>
  )
}
