import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { FestiveColor } from '@/model/festive'
import { type Bulbs, bulbGeometry, bulbMaterial, bulbs, setBulbs } from './festiveLights'
import { useAmbient } from './kit/effects'
import { useFestive } from './useFestive'
import { useNight } from './useNight'

/*
 * Festive lights: strings along the eaves, ridges and hips (Roofs.tsx hangs them on the roof, they lift with it), on the
 * conifers of the garden (kit/plants.tsx), the railings of balconies and terraces (RoomMesh.tsx) and a wreath on the front
 * door (kit/devices.tsx). By themselves in December (model/festive.ts), or as set in the house's exterior.
 */

const noRay = () => {}
/** Test hook (window.__homescape.festive): what hangs in the scene */
export const festiveDebug = { strings: 0, bulbs: 0 }
let shared: THREE.ShaderMaterial | null = null

/** One string of bulbs in the space of its parent; fade: read when it is drawn (a roof that lifts takes its lights with it) */
export function BulbString({ at, color, fade }: { at: Bulbs; color: FestiveColor; fade?: () => number }) {
  const geo = useMemo(() => bulbGeometry(at, color), [at, color])
  useEffect(() => {
    const n = geo.attributes.position.count
    festiveDebug.strings += 1
    festiveDebug.bulbs += n
    return () => {
      festiveDebug.strings -= 1
      festiveDebug.bulbs -= n
      geo.dispose()
    }
  }, [geo])
  const mat = (shared ??= bulbMaterial())
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [geo, invalidate])
  return (
    <points
      geometry={geo}
      material={mat}
      raycast={noRay}
      renderOrder={9}
      userData={{ selectionAid: true }}
      onBeforeRender={(gl, scene, camera) => setBulbs(mat, gl, scene as THREE.Scene, camera, fade?.() ?? 1)}
    />
  )
}

/** Moves the time of all bulbs and dims them by day; mounted once (Scene.tsx) */
export function FestiveClock() {
  const on = useFestive() !== null
  const night = useNight()
  const power = useRef(night ? 1 : DAY)
  useAmbient(on, true)
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [on, night, invalidate])
  useFrame((state, dt) => {
    if (!on) return
    // Starts over once an hour: on a tablet that runs for weeks the number gets too large for the graphics chip
    bulbs.time.value = (bulbs.time.value + Math.min(dt, 0.1)) % 3600
    const to = night ? 1 : DAY
    if (power.current === to) return
    power.current = Math.abs(to - power.current) < 0.01 ? to : power.current + (to - power.current) * Math.min(1, dt * 4)
    bulbs.power.value = power.current
    state.invalidate()
  })
  useEffect(() => {
    bulbs.power.value = power.current
  }, [])
  return null
}
/** By day they are only just seen */
const DAY = 0.4
