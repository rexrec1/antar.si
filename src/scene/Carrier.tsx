import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { dropFloors } from '@/model/apartment'
import { activeLevel, FLOOR_H, useLayout } from '@/model/layoutStore'
import { useHa } from '@/ha/store'
import { t } from '@/i18n'
import { cameraApi } from './camera'
import { carrier, setOff, useCarry } from './carry'
import { edgeOf, moveEdgeTo, moveHeightTo, moveItemTo, moveRoomTo, roomCorner } from './moving'
import { mountCenter, mountY } from '@/ui/mount'

/*
 * What a finger carries (carry.ts) comes along: on the floor below it, as far as the finger has gone on the screen from where
 * it took hold, so neither a grip beside the thing nor a hold at its edge makes it jump. Close to the edge of the screen the
 * home moves along, so a thing gets further than the picture reaches.
 */

/** The finger has to go this far before anything moves (px) */
const START_PX = 4
/** Within this distance from the edge of the screen the home moves along (px), and how fast at the very edge (px/s) */
const EDGE_PX = 46
const EDGE_SPEED = 420

const UP = new THREE.Vector3(0, 1, 0)

export function Carrier() {
  const get = useThree((s) => s.get)
  const mover = useMemo(() => {
    const ray = new THREE.Raycaster()
    const plane = new THREE.Plane()
    const v = new THREE.Vector3()
    const ndc = new THREE.Vector2()
    /** The thing when it was taken: its place on the floor and on the screen (px). height: how high it hung, and how many px a meter is there */
    let from: { finger: number; x: number; z: number; sx: number; sy: number; y: number; blocked: boolean; height: number; perM: number } | null = null
    const onScreen = (x: number, y: number, z: number) => {
      const { camera, size } = get()
      v.set(x, y, z).project(camera)
      return { sx: (v.x * 0.5 + 0.5) * size.width, sy: (-v.y * 0.5 + 0.5) * size.height }
    }
    const begin = () => {
      const { what } = useCarry.getState()
      const s = useLayout.getState()
      const level = activeLevel(s)
      if (!what || !level) return null
      const item = what.type === 'item' || what.type === 'height' ? level.items.find((i) => i.id === what.id) : undefined
      const room = item ? undefined : level.rooms.find((r) => r.id === what.id)
      const thing = item ?? room
      let at: { x: number; z: number } | null | undefined = item
      if (room) at = roomCorner(room.id)
      if (room && what.type === 'edge') {
        // The middle of that side
        const r = what.part < 0 ? room : room.parts?.[what.part]
        const edge = edgeOf(room.id, what.part, what.edge)
        if (!r || edge === null) return null
        at = what.edge === 'left' || what.edge === 'right' ? { x: edge, z: r.z + r.d / 2 } : { x: r.x + r.w / 2, z: edge }
      }
      if (!at || !thing) return null
      const y = -dropFloors(s.layout, level, thing) * FLOOR_H
      const middle = item && what.type === 'height' ? mountCenter(item) + y : y
      const here = onScreen(at.x, middle, at.z)
      const above = onScreen(at.x, middle + 0.5, at.z)
      // Seen from straight above a height has no length on the screen
      const perM = Math.max(20, (here.sy - above.sy) * 2)
      return { finger: carrier.id, x: at.x, z: at.z, ...here, y, blocked: false, height: item ? mountY(item) : 0, perM }
    }
    return () => {
      const { what } = useCarry.getState()
      if (!what || carrier.id < 0) return void (from = null)
      if (from?.finger !== carrier.id || !carrier.moved) from = begin()
      if (!from) return
      if (!carrier.moved) {
        if (Math.hypot(carrier.x - carrier.fromX, carrier.y - carrier.fromY) < START_PX) return
        setOff()
      }
      if (what.type === 'height') return moveHeightTo(what.id, from.height - (carrier.y - carrier.fromY) / from.perM)
      const { camera, size } = get()
      ndc.set(((from.sx + carrier.x - carrier.fromX) / size.width) * 2 - 1, 1 - ((from.sy + carrier.y - carrier.fromY) / size.height) * 2)
      ray.setFromCamera(ndc, camera)
      if (!ray.ray.intersectPlane(plane.set(UP, -from.y), v)) return
      if (what.type === 'item') return moveItemTo(what.id, v.x, v.z)
      const free = what.type === 'edge' ? moveEdgeTo(what.id, what.part, what.edge, what.edge === 'left' || what.edge === 'right' ? v.x : v.z) : moveRoomTo(what.id, from, v.x - from.x, v.z - from.z)
      if (free || from.blocked) return
      from.blocked = true
      useHa.setState({ notice: what.type === 'edge' ? t('Rooms cannot overlap; stopped at the edge of the neighboring room.') : t('Rooms cannot overlap.') })
    }
  }, [get])
  useEffect(() => {
    carrier.step = mover
    return () => {
      carrier.step = null
    }
  }, [mover])

  useFrame((state, dt) => {
    if (carrier.id < 0) return
    mover()
    if (!carrier.moved) return
    const { width, height } = state.size
    const toward = (v: number, end: number) => (v < EDGE_PX ? v - EDGE_PX : v > end - EDGE_PX ? v - end + EDGE_PX : 0) / EDGE_PX
    const [right, lower] = [toward(carrier.x, width), toward(carrier.y, height)]
    if (!right && !lower) return
    const px = EDGE_SPEED * Math.min(0.05, dt)
    cameraApi.slide(Math.max(-1, Math.min(1, right)) * px, -Math.max(-1, Math.min(1, lower)) * px)
    state.invalidate()
  })
  return null
}
