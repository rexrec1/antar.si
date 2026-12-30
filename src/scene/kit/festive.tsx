import { useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { FestiveColor } from '@/model/festive'
import { isApartment } from '@/model/apartment'
import { frontDoor } from '@/model/geometry'
import { useLayout } from '@/model/layoutStore'
import { BulbString } from '../Festive'
import { along, noBulbs, onLeaves, type Strand } from '../festiveLights'
import { useFestive } from '../useFestive'
import { Leaves, plant } from './foliage'
import { mat, Shape, shape } from './primitives'
import type { Visual } from './visual'

/* What the festive season adds to things of the home (model/festive.ts): lights on conifers and railings, a wreath on the front door. */

/** Lights on a tree of the garden: g its leaves, k its scale, rows and bulbs around its foot */
export function TreeLights({ g, k, rows, around }: { g: THREE.BufferGeometry; k: number; rows: number; around: number }) {
  const color = useFestive()
  return color ? <OnTree g={g} k={k} rows={rows} around={around} color={color} /> : null
}
function OnTree({ g, k, rows, around, color }: { g: THREE.BufferGeometry; k: number; rows: number; around: number; color: FestiveColor }) {
  const at = useMemo(() => onLeaves(g, k, rows, around), [g, k, rows, around])
  return <BulbString at={at} color={color} />
}

/** A garland along the handrail of a balcony or terrace, hanging through between its posts */
export function RailLights({ a, b }: Strand) {
  const color = useFestive()
  const key = JSON.stringify([a, b])
  const at = useMemo(() => {
    const [p, q] = JSON.parse(key) as [Strand['a'], Strand['b']]
    return along(noBulbs(), [{ a: p, b: q }], 0.16, 0.2, 0.16)
  }, [key])
  return color ? <BulbString at={at} color={color} /> : null
}

const R = 0.165
/** Fir twigs all around a ring, berries and small baubles between them; the ring lies in the xy plane, its front is +z */
const wreath = () =>
  plant(
    'wreath',
    (p) => {
      const N = 150
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2 + (p.r() - 0.5) * 0.1
        const side = p.r() * Math.PI * 2
        // Along the ring, and away from it on all sides
        const d = new THREE.Vector3(-Math.sin(a), Math.cos(a), 0).multiplyScalar(0.8)
        d.add(new THREE.Vector3(Math.cos(a) * Math.cos(side), Math.sin(a) * Math.cos(side), Math.sin(side) * 0.8).multiplyScalar(0.75)).normalize()
        if (d.z < -0.25) d.z = -0.25
        const c = Math.floor(p.r() * 3)
        p.blade({
          at: [Math.cos(a) * R, Math.sin(a) * R, 0.02],
          yaw: Math.atan2(d.z, d.x),
          pitch: Math.asin(d.y),
          l: 0.075 + p.r() * 0.03,
          w: 0.034,
          bend: 0.2,
          rows: 2,
          color: ['#2f5a3a', '#3a6b45', '#274d33'][c],
          tip: ['#5d8f5f', '#6fa06c', '#4f8054'][c],
        })
      }
      for (let i = 0; i < 15; i++) {
        const a = i * 2.39996
        p.ball([Math.cos(a) * (R + (p.r() - 0.5) * 0.07), Math.sin(a) * (R + (p.r() - 0.5) * 0.07), 0.055 + p.r() * 0.015], 0.0105, '#b3231d', 1)
      }
      for (let i = 0; i < 5; i++) {
        const a = 0.5 + (i / 5) * Math.PI * 2
        p.ball([Math.cos(a) * R, Math.sin(a) * R, 0.062], 0.021, i % 2 ? '#d9ad55' : '#c2362c', 2)
      }
    },
    13,
  )
/** A ribbon bow: two loops, a knot, two ends */
const bow = () =>
  shape('wreath-bow', () => {
    const loop = (s: number) => new THREE.TorusGeometry(0.036, 0.0125, 8, 22).scale(1, 0.68, 1.5).rotateZ(s * 0.32).translate(s * 0.043, 0.008, 0)
    const end = (s: number) => new THREE.BoxGeometry(0.024, 0.105, 0.005).translate(0, -0.055, 0).rotateZ(s * 0.3).translate(s * 0.008, 0, 0.004)
    const parts = [loop(-1), loop(1), new THREE.SphereGeometry(0.0175, 14, 10), end(-1), end(1)].map((g) => g.toNonIndexed())
    const g = mergeGeometries(parts)!
    parts.forEach((x) => x.dispose())
    return g
  })
const lightsOf = () => {
  const o = noBulbs()
  const n = 18
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2
    o.at.push(Math.cos(a) * (R + (i % 2 ? 0.028 : -0.024)), Math.sin(a) * (R + (i % 2 ? 0.028 : -0.024)), 0.065)
    o.next.push(0, 0, 0)
    o.hue.push(i)
    o.size.push(0.085)
    o.twinkle.push(0.6)
  }
  return o
}
const RIBBON = mat('#b02a25', { roughness: 0.6, finish: 'fabric' })
const WREATH_LIGHTS = lightsOf()

export function Wreath({ color }: { color: FestiveColor }) {
  return (
    <group>
      <Leaves g={wreath()} shadow={false} />
      <Shape g={bow()} position={[0, -R, 0.075]} material={RIBBON} shadow={false} />
      <BulbString at={WREATH_LIGHTS} color={color} />
    </group>
  )
}

/** The bulbs' color while this door is the front door of the home and wears a wreath */
export function useWreath(at: Visual['at']): FestiveColor | null {
  const color = useFestive()
  const front = useLayout((s) => {
    if (!color || !at || s.mode === 'edit') return false
    const ground = s.layout?.levels.find((l) => (l.elevation ?? 0) === 0)
    const f = ground && frontDoor(ground.items, ground.rooms, isApartment(s.layout))
    return Boolean(f && Math.hypot(f.door.x - at.x, f.door.z - at.z) < 0.02)
  })
  return front ? color : null
}
