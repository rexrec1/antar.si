import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { APERTURE_INSET, WALL_IN } from '@/model/geometry'
import { useEase, useMotor } from './common'
import { Box, mat, Shape, shape } from './primitives'
import { markSize } from './thin'

/*
 * Shading on the outside of a window (Item.variant, catalog.ts > OUTER_SHADES): a roller shutter, an exterior venetian
 * blind and hinged shutters. Drawn on the outer face of the wall, driven by the window's cover like the curtains inside
 * (kit/devices.tsx > Shade): pos 1 open, 0 closed; tilt 1 slats level, 0 shut.
 */

/** Outer face of the wall in the window's own space */
const OUT = -APERTURE_INSET - WALL_IN
const BOX_H = 0.17
const SHUTTER_PITCH = 0.055
const LOUVER_PITCH = 0.072
/** Seconds a motor needs from open to closed (real ones take longer; long enough to be seen as a motor) */
const TRAVEL = 7

/** A profile (y, z) drawn out along x, 1 m long; scaled to its width */
const extruded = (key: string, profile: [number, number][], closed: boolean) =>
  shape(key, () => {
    const pos: number[] = []
    const n = closed ? profile.length : profile.length - 1
    for (let i = 0; i < n; i++) {
      const [y0, z0] = profile[i]
      const [y1, z1] = profile[(i + 1) % profile.length]
      pos.push(-0.5, y0, z0, 0.5, y0, z0, 0.5, y1, z1, -0.5, y0, z0, 0.5, y1, z1, -0.5, y1, z1)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.computeVertexNormals()
    return g
  })

/** One slat of a roller shutter: bulging outwards, a groove where the next one hooks in */
const shutterSlat = () =>
  extruded(
    'shutter-slat',
    [
      [-0.0265, 0.003],
      [-0.0265, -0.004],
      [-0.014, -0.0095],
      [0.012, -0.0095],
      [0.0245, -0.004],
      [0.0265, 0.003],
    ].map(([y, z]) => [y, z]) as [number, number][],
    true,
  )

/** One slat of an exterior venetian blind: 8 cm deep, arched, with bent edges */
const louverSlat = () =>
  extruded(
    'louver-slat',
    [
      [-0.006, -0.04],
      [0.002, -0.036],
      [0.0065, -0.018],
      [0.0075, 0],
      [0.0065, 0.018],
      [0.002, 0.036],
      [-0.006, 0.04],
    ],
    false,
  )

/** Leaf of hinged shutters, hung at its left edge (x 0): a frame with slats sloping down to the outside, one rail across the middle. right: the leaf that is turned round */
const leaf = (w: number, h: number, right: boolean) =>
  shape(`shutter-leaf-${w}-${h}-${right}`, () => {
    const pos: number[] = []
    const size: number[] = []
    const box = (cx: number, cy: number, sx: number, sy: number, sz: number, tilt = 0) => {
      const g = new THREE.BoxGeometry(sx, sy, sz).toNonIndexed()
      if (tilt) g.rotateX(tilt)
      g.translate(cx, cy, 0)
      pos.push(...g.attributes.position.array)
      size.push(...markSize(g).attributes.aSize.array)
      g.dispose()
    }
    const F = 0.065
    const D = 0.035
    box(F / 2, 0, F, h, D)
    box(w - F / 2, 0, F, h, D)
    for (const y of [-h / 2 + F / 2, 0, h / 2 - F / 2]) box(w / 2, y, w - 2 * F, F, D)
    const field = h / 2 - 1.5 * F
    const n = Math.max(2, Math.round(field / 0.05))
    for (const s of [-1, 1]) for (let i = 0; i < n; i++) box(w / 2, s * (F / 2 + ((i + 0.5) * field) / n), w - 2 * F, 0.05, 0.008, right ? -0.75 : 0.75)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('aSize', new THREE.BufferAttribute(new Uint8Array(size), 4))
    g.computeVertexNormals()
    return g
  })

export interface OuterShadeProps {
  type: 'shutter' | 'louver' | 'hinged'
  /** 0 closed, 1 open */
  pos: number
  /** Slats: 0 shut, 1 level */
  tilt: number
  /** Window width, lower and upper edge */
  W: number
  B: number
  T: number
  color: string
}

export function OuterShade(p: OuterShadeProps) {
  if (p.type === 'hinged') return <HingedShutters {...p} />
  return <RollDown key={`${p.type}-${p.W}-${p.T - p.B}`} {...p} />
}

/** Roller shutter or venetian blind: a box above the window, rails at the sides, slats that come down */
function RollDown({ type, pos, tilt, W, B, T, color }: OuterShadeProps) {
  const louver = type === 'louver'
  const H = T - B
  const pitch = louver ? LOUVER_PITCH : SHUTTER_PITCH
  const n = Math.max(2, Math.ceil((H - 0.02) / pitch))
  const slats = useRef<(THREE.Group | null)[]>([])
  const bar = useRef<THREE.Group>(null)
  const metal = useMemo(() => mat(color, { roughness: 0.42, metalness: 0.25, finish: 'plain', double: true }), [color])
  // Deep enough for the slats when they lie level
  const D = louver ? 0.12 : 0.1
  const z = OUT - (louver ? 0.055 : 0.022)
  useMotor(pos, TRAVEL, (k) => {
    const y = B + 0.03 + k * (H - 0.02)
    if (bar.current) bar.current.position.y = y
    slats.current.forEach((g, i) => {
      if (!g) return
      if (louver) {
        // Hung from the top in even steps, the rest lies stacked on the bottom rail
        const hung = T - (i + 0.5) * pitch
        const stacked = y + 0.018 + (n - 1 - i) * 0.007
        g.position.y = Math.max(hung, stacked)
        g.visible = g.position.y < T + 0.02
      } else {
        // One curtain of slats: what is above the opening is rolled up in the box
        g.position.y = y + 0.03 + (n - 1 - i + 0.5) * pitch
        g.visible = g.position.y < T + 0.03
      }
    })
  })
  useEase(louver ? tilt : 1, (t) => slats.current.forEach((g) => g?.rotation.set((t - 1) * 1.42, 0, 0)), 4)
  return (
    <group>
      <Box size={[W + 0.12, BOX_H, D]} position={[0, T + BOX_H / 2 - 0.005, OUT - D / 2]} color={color} radius={0.012} />
      {[-1, 1].map((s) => (
        <Box key={s} size={[louver ? 0.024 : 0.045, H, louver ? 0.03 : 0.036]} position={[s * (W / 2 + (louver ? 0.03 : 0.02)), B + H / 2, z]} color={color} shadow={false} />
      ))}
      {Array.from({ length: n }, (_, i) => (
        <group
          key={i}
          ref={(g) => {
            slats.current[i] = g
          }}
          position={[0, T - (i + 0.5) * pitch, z]}
        >
          <Shape g={louver ? louverSlat() : shutterSlat()} scale={[W + 0.02, 1, 1]} material={metal} />
        </group>
      ))}
      <group ref={bar} position={[0, T, z]}>
        <Box size={[W + 0.02, louver ? 0.022 : 0.05, louver ? 0.07 : 0.022]} color={color} />
      </group>
    </group>
  )
}

/** Two wooden leaves: closed they meet in the middle of the window, open they lie on the wall beside it */
function HingedShutters({ pos, W, B, T, color }: OuterShadeProps) {
  const left = useRef<THREE.Group>(null)
  const right = useRef<THREE.Group>(null)
  const w = Math.round((W / 2 + 0.03) * 1000) / 1000
  const h = Math.round((T - B + 0.06) * 1000) / 1000
  useEase(
    pos,
    (k) => {
      left.current?.rotation.set(0, k * 3.05, 0)
      right.current?.rotation.set(0, Math.PI - k * 3.05, 0)
    },
    2,
  )
  const wood = mat(color, { roughness: 0.7, finish: 'wood' })
  const hinge = mat('#2a2c30', { roughness: 0.5, metalness: 0.4 })
  const hinges = [-1, 1].map((s) => <Box key={s} size={[0.022, 0.07, 0.03]} position={[0, s * (h / 2 - 0.16), 0.006]} material={hinge} shadow={false} />)
  return (
    <group position={[0, B + (T - B) / 2, OUT - 0.024]}>
      <group position-x={-W / 2 - 0.034}>
        <group ref={left}>
          <Shape g={leaf(w, h, false)} material={wood} />
        </group>
        {hinges}
      </group>
      <group position-x={W / 2 + 0.034}>
        <group ref={right}>
          <Shape g={leaf(w, h, true)} material={wood} />
        </group>
        {hinges}
      </group>
    </group>
  )
}
