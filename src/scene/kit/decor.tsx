import { useContext, useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { DryCtx, withDry } from './foliage'
import { DEEPER } from './layers'
import { C } from './palette'
import { Ball, Box, Cyl, mat, rng } from './primitives'
import { useScreen } from './screens'
import { artTexture, keyboardTexture, pegboardTexture } from './textures'
import { monitorOn, type Visual } from './visual'

/*
 * Desk and decor: keyboard, mouse, mouse pad, portrait monitor, pegboard (SKÅDIS style), painting, mirror, soap dispenser,
 * desk palm (other plants are in plants.tsx, the aquariums in aquarium.tsx).
 * Desktop items have their origin at their base (ItemNode lifts them onto the desk top).
 * Wall items have their back at local -z and their front facing +z.
 */

type P = { v: Visual }

export function Keyboard() {
  const tex = keyboardTexture()
  return (
    <group>
      <Box size={[0.44, 0.018, 0.14]} position={[0, 0.009, 0]} color={C.ink} radius={0.006} />
      <mesh position={[0, 0.0185, 0]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[0.42, 0.12]} />
        <meshStandardMaterial map={tex} roughness={0.6} />
      </mesh>
    </group>
  )
}

export function Mouse() {
  return (
    <group>
      <Ball r={0.03} position={[0, 0.02, 0]} scale={[1.1, 0.55, 1.75]} color={C.offWhite} detail={2} />
      <Box size={[0.003, 0.004, 0.03]} position={[0, 0.035, -0.025]} color={C.steel} shadow={false} />
    </group>
  )
}

export function MousePad() {
  return <Box size={[0.36, 0.004, 0.28]} position={[0, 0.002, 0]} color={C.inkSoft} radius={0.002} shadow={false} />
}

/** Portrait monitor: the screen glows while on. */
export function MonitorV({ v }: P) {
  // While on: a scrolling document (kit/screens.ts)
  const screen = useScreen(monitorOn(v), 2, mat(C.screenOff, { roughness: 0.25 }), Math.abs((v.at?.x ?? 0) * 3.1 + (v.at?.z ?? 0) * 1.7))
  return (
    <group>
      <Box size={[0.2, 0.02, 0.16]} position={[0, 0.01, 0]} color={C.ink} />
      <Box size={[0.04, 0.16, 0.04]} position={[0, 0.09, -0.03]} color={C.ink} />
      <Box size={[0.38, 0.64, 0.03]} position={[0, 0.5, -0.02]} color={C.ink} radius={0.01} />
      <Box size={[0.34, 0.6, 0.01]} position={[0, 0.5, 0.0]} material={screen} shadow={false} />
    </group>
  )
}

/**
 * SKÅDIS style pegboard (76 × 56 cm): perforated board texture, small shelf with a pot, pen cup, headphones on a hook,
 * small basket. Hangs on the wall above the desk (center at 1.3 m).
 */
export function Pegboard({ v }: P) {
  const tex = pegboardTexture()
  const board = useMemo(() => new THREE.MeshStandardMaterial({ map: tex, color: v.opts.body ?? '#ffffff', roughness: 0.8 }), [tex, v.opts.body])
  const B = -0.025 // front face of the board
  return (
    <group>
      <mesh position={[0, 1.3, -0.03]} material={board} castShadow receiveShadow>
        <boxGeometry args={[0.76, 0.56, 0.012]} />
      </mesh>
      {/* shelf and pot */}
      <Box size={[0.3, 0.012, 0.1]} position={[-0.18, 1.42, B + 0.05]} color={C.white} />
      <Cyl r={0.035} h={0.06} position={[-0.25, 1.456, B + 0.05]} color={C.terracotta} segments={14} />
      <Ball r={0.035} position={[-0.25, 1.51, B + 0.05]} color={C.leaf} flat detail={1} />
      <Box size={[0.06, 0.08, 0.05]} position={[-0.12, 1.466, B + 0.05]} color={C.linen} />
      {/* pen cup */}
      <Cyl r={0.03} h={0.09} position={[0.2, 1.2, B + 0.035]} color={C.sun} segments={14} />
      <Cyl r={0.004} h={0.09} position={[0.19, 1.27, B + 0.035]} color={C.ink} segments={6} shadow={false} />
      <Cyl r={0.004} h={0.08} position={[0.21, 1.265, B + 0.03]} color="#2f6f9f" segments={6} shadow={false} />
      {/* hook and headphones */}
      <Box size={[0.012, 0.012, 0.06]} position={[0.2, 1.47, B + 0.03]} color={C.steel} shadow={false} />
      <mesh position={[0.2, 1.4, B + 0.06]} rotation={[0, 0, 0]}>
        <torusGeometry args={[0.07, 0.012, 8, 20, Math.PI]} />
        <meshStandardMaterial color={C.ink} roughness={0.5} />
      </mesh>
      <Box size={[0.03, 0.06, 0.05]} position={[0.13, 1.37, B + 0.06]} color={C.ink} shadow={false} />
      <Box size={[0.03, 0.06, 0.05]} position={[0.27, 1.37, B + 0.06]} color={C.ink} shadow={false} />
      {/* basket */}
      <Box size={[0.18, 0.07, 0.07]} position={[-0.15, 1.12, B + 0.04]} color={C.sage} radius={0.01} />
    </group>
  )
}

/** Painting: thin frame, pastel abstract picture (front faces +z). Centre height 1.55 m. */
export function Painting({ v }: P) {
  const tex = artTexture()
  return (
    <group>
      <Box size={[0.8, 0.6, 0.03]} position={[0, 1.55, -0.01]} color={v.opts.body ?? C.ink} />
      <mesh position={[0, 1.55, 0.0065]}>
        <planeGeometry args={[0.72, 0.52]} />
        <meshStandardMaterial map={tex} roughness={0.9} polygonOffset polygonOffsetFactor={DEEPER.picture} polygonOffsetUnits={DEEPER.picture} />
      </mesh>
    </group>
  )
}

/* ---------- mirror and soap dispenser ---------- */

/** Mirror surface: light blue gray, metallic and glossy instead of a real reflection. */
function useMirrorMaterial() {
  return useMemo(() => new THREE.MeshStandardMaterial({ color: '#dfe8f5', metalness: 0.75, roughness: 0.08, emissive: '#cfdcf0', emissiveIntensity: 0.15 }), [])
}

/** Mirror: full length (55 × 160 cm, 25 cm above the floor) or small round (55 cm, at eye level). The frame color is selectable. */
export function Mirror({ v }: P) {
  const glass = useMirrorMaterial()
  const frame = v.opts.body ?? C.kraftDark
  if (v.opts.variant === 'small')
    return (
      <group position={[0, 1.55, -0.012]}>
        <mesh>
          <torusGeometry args={[0.265, 0.018, 10, 40]} />
          <meshStandardMaterial color={frame} roughness={0.5} />
        </mesh>
        <mesh material={glass} position={[0, 0, 0.002]}>
          <circleGeometry args={[0.255, 40]} />
        </mesh>
      </group>
    )
  return (
    <group>
      <Box size={[0.56, 1.62, 0.03]} position={[0, 1.06, -0.012]} color={frame} radius={0.012} />
      <mesh material={glass} position={[0, 1.06, 0.0045]}>
        <planeGeometry args={[0.5, 1.56]} />
      </mesh>
    </group>
  )
}

/** Soap dispenser: a pump bottle; placed on a washbasin, sink or counter. */
export function SoapDispenser() {
  return (
    <group>
      <Cyl r={0.028} rTop={0.024} h={0.1} position={[0, 0.05, 0]} color={C.sage} segments={16} />
      <Cyl r={0.012} h={0.02} position={[0, 0.11, 0]} color={C.white} segments={10} shadow={false} />
      <Cyl r={0.006} h={0.035} position={[0, 0.135, 0]} color={C.white} segments={8} shadow={false} />
      <Box size={[0.012, 0.01, 0.04]} position={[0, 0.15, 0.015]} color={C.white} shadow={false} />
    </group>
  )
}

/**
 * Leaf geometry (built once): a long narrow leaf along local +x that first rises, then droops towards the tip; narrow base,
 * widest in the middle, pointed tip, slightly folded along the midrib. Length 1, sized by scale.
 */
let leafGeo: THREE.BufferGeometry | null = null
function palmLeaf() {
  if (leafGeo) return leafGeo
  const N = 14
  const pos: number[] = []
  const idx: number[] = []
  for (let i = 0; i <= N; i++) {
    const t = i / N
    const x = t
    const y = 0.32 * Math.sin(t * Math.PI * 0.62) - 0.42 * t * t
    const hw = 0.055 * Math.sin(Math.min(1, t * 2.4) * (Math.PI / 2)) * Math.pow(1 - t, 0.9) + 0.004 * (1 - t)
    const fold = hw * 0.35
    pos.push(x, y, -hw, x, y + fold, 0, x, y, hw)
  }
  for (let i = 0; i < N; i++) {
    const a = i * 3
    const b = a + 3
    idx.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  leafGeo = g
  return g
}

/** Leaf layout (seeded, the same in every pot): direction (golden angle), rise angle, length, color. */
const PALM_LEAVES = (() => {
  const r = rng(11)
  return Array.from({ length: 15 }, (_, i) => {
    const inner = i < 5
    return {
      az: i * 2.39996 + r() * 0.3,
      up: inner ? 0.95 + r() * 0.35 : 0.35 + r() * 0.4,
      len: inner ? 0.19 + r() * 0.05 : 0.22 + r() * 0.07,
      dark: i % 3 === 0,
    }
  })
})()

/**
 * Mini palm (yucca / dracaena style): pot, short ringed trunk, long narrow pointed leaves arching and drooping in every
 * direction from the top; about 40 cm in total. Desktop item (surfaces only). Pot color is Item.body.
 */
export function DeskPalm({ v }: { v: Visual }) {
  const pot = v.opts.body ?? C.white
  const dry = useContext(DryCtx)
  const [leaf, leafDark] = useMemo(
    () => [C.leaf, C.leafDark].map((color) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness: 0.6, side: THREE.DoubleSide })
      return dry ? withDry(m, dry, 0.3) : m
    }),
    [dry],
  )
  useEffect(
    () => () => {
      leaf.dispose()
      leafDark.dispose()
    },
    [leaf, leafDark],
  )
  const geo = palmLeaf()
  const top = 0.2
  return (
    <group>
      <Cyl r={0.05} rTop={0.062} h={0.1} position={[0, 0.05, 0]} color={pot} segments={20} />
      <Cyl r={0.064} h={0.012} position={[0, 0.1, 0]} color={pot} segments={20} shadow={false} />
      <Cyl r={0.057} h={0.006} position={[0, 0.098, 0]} color={C.kraftDark} segments={20} shadow={false} />
      {/* ringed trunk */}
      {[0, 1, 2, 3].map((k) => (
        <Cyl key={k} r={0.016 - k * 0.0015} rTop={0.014 - k * 0.0015} h={0.026} position={[0, 0.113 + k * 0.024, 0]} color={k % 2 ? C.kraftDark : C.kraft} segments={10} shadow={false} />
      ))}
      {PALM_LEAVES.map((l, i) => (
        <group key={i} position={[0, top, 0]} rotation-y={l.az}>
          <mesh geometry={geo} material={l.dark ? leafDark : leaf} rotation-z={l.up} scale={[l.len, l.len, l.len]} castShadow />
        </group>
      ))}
    </group>
  )
}
