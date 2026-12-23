import { useFrame, useThree } from '@react-three/fiber'
import { useContext, useEffect, useRef, type RefObject } from 'react'
import * as THREE from 'three'
import { WALL_CUT_H, WALL_INNER_H } from '@/model/geometry'
import { roofView, useView } from '../camera'
import { markShadows } from '../frame'
import { useWhole, WholeCtx } from './effects'

const _p = new THREE.Vector3()
const _d = new THREE.Vector3()

/**
 * How tall the wall is in which an item sits or on which it hangs (the rule of RoomMesh > Wall): low for interior walls when
 * the inner walls are low and in plan view, cut on outer walls facing the camera. ref: a group whose local +z looks into the
 * room; full: the height of the whole wall for this item; apply gets the height of every step until it has settled.
 */
export function useWallHeight(ref: RefObject<THREE.Group | null>, interior: boolean, full: number, apply: (h: number) => void) {
  const h = useRef(full)
  const whole = useContext(WholeCtx)
  const invalidate = useThree((s) => s.invalidate)
  const innerFull = useView((s) => s.innerWalls === 'full')
  useEffect(() => invalidate(), [interior, innerFull, invalidate])
  useWhole(h, full, apply)
  useFrame((state, dt) => {
    const { camera } = state
    const g = ref.current
    if (!g) return
    let target = full
    // Full height in walk mode and while the roof is down (otherwise the wall is full height but the window stays at the cut
    // height and disappears)
    if (whole || useView.getState().fps || roofView.covered) target = full
    else if (useView.getState().plan) target = WALL_INNER_H
    else if (interior) target = innerFull ? full : WALL_INNER_H
    else {
      g.getWorldPosition(_p)
      g.getWorldDirection(_d) // local +z: into the room; the outer normal is the opposite
      const dx = camera.position.x - _p.x
      const dz = camera.position.z - _p.z
      if ((-_d.x * dx - _d.z * dz) / (Math.hypot(dx, dz) || 1) > 0.2) target = WALL_CUT_H
    }
    const d = target - h.current
    if (Math.abs(d) < 0.001) return
    h.current += d * Math.min(1, dt * 8)
    apply(h.current)
    // Request frames and shadows until the transition ends (on demand rendering).
    markShadows(1)
    state.invalidate()
  })
}
