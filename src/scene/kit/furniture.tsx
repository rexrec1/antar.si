import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { domainOf, isActive, lightColor, lightLevel } from '@/ha/derive'
import { t } from '@/i18n'
import { HEADBOARD } from '@/model/bindings'
import { CATALOG, RUG_DEFAULT } from '@/model/catalog'
import { DRAWER_SLIDE } from '@/model/containers'
import { islandParts, SINK_W, SLOT_W } from '@/model/counter'
import { activeLevel, useLayout } from '@/model/layoutStore'
import { isSectional, sectionalArm, SOFA_D, sofaSeats } from '@/model/sofa'
import { markShadows } from '../frame'
import { KEPT } from '../graphicsLoss'
import { Glow, Mist, StripGlow, useEased, useLitMaterial, Wash } from './effects'
import { BOOK_COLORS, C, shadeOf } from './palette'
import { bladeLeaves, leafCloud, Leaves } from './foliage'
import { Ball, Box, Cyl, mat, rng } from './primitives'
import { rugTexture } from './textures'
import { ovalPlane, Vessel } from './vessel'
import { filmMaterial } from './water'
import { contactOpen, DONE_LIGHT, gainOf, type Visual, working } from './visual'

/*
 * Furniture: not bound to HA, makes the home recognizable. Dimensions match the footprints in the catalog.
 * Local convention: origin at the center of the base on the floor, front faces +z.
 */

/* ---------- cabinet interiors: carcass, door, drawer ---------- */

/*
 * Furniture with doors and drawers holds items inside (every part that opens; compartments in model/containers.ts >
 * INTERIOR). The carcass is hollow (sides, bottom, top, back, shelves); doors swing on their hinges, drawers slide out
 * (Visual.open; for drawers only those with items inside, all of them if none). Closed, it looks like a solid cabinet.
 */
const shades = new Map<string, string>()
const shade = (hex: string, k: number) => {
  const key = `${hex}${k}`
  let out = shades.get(key)
  if (!out) {
    out = `#${new THREE.Color(shadeOf(hex)).multiplyScalar(k).getHexString()}`
    shades.set(key, out)
  }
  return out
}
const T = 0.018

/** Upholstery in a chosen color, k times as light: woven fabric, or smooth leather for the leather tones */
const LEATHERS: string[] = [C.leather, '#2f3136']
const cloth = (hex: string, k = 1) => mat(k === 1 ? hex : shade(hex, k), LEATHERS.includes(hex) ? { roughness: 0.46 } : { roughness: 0.96, finish: 'fabric' })
/** Default wood tones: hexes of the catalog's color lists (palette.ts > SHADE draws them) */
const OAK = '#dcb98c'
const WALNUT = '#8a5a3b'
/** Mirrors reflect the studio light (scene/environment.ts) */
const mirrorGlass = mat('#d9e0e6', { metalness: 1, roughness: 0.07 })

/** Hollow carcass, open at the front; shelves (heights from the carcass bottom). top false: the countertop covers it (room for the sink bowl) */
function Carcass({ w, h, d, y = 0, z = 0, color, shelves = [], top = true }: { w: number; h: number; d: number; y?: number; z?: number; color: string; shelves?: number[]; top?: boolean }) {
  const inner = shade(color, 0.9)
  return (
    <group position={[0, y, z]}>
      <Box size={[T, h, d]} position={[-w / 2 + T / 2, h / 2, 0]} color={color} />
      <Box size={[T, h, d]} position={[w / 2 - T / 2, h / 2, 0]} color={color} />
      <Box size={[w, T, d]} position={[0, T / 2, 0]} color={color} />
      {top && <Box size={[w, T, d]} position={[0, h - T / 2, 0]} color={color} />}
      <Box size={[w - 2 * T, h - 2 * T, 0.012]} position={[0, h / 2, -d / 2 + 0.006]} color={inner} shadow={false} />
      {shelves.map((sy) => (
        <Box key={sy} size={[w - 2 * T, T, d - 0.03]} position={[0, sy, -0.01]} color={color} />
      ))}
    </group>
  )
}

/** Hinged door: swings about 100° on the hinge edge; handle on the free edge */
function SwingDoor({ w, h, at, hinge, open, color, handle = 0.3 }: { w: number; h: number; at: [number, number, number]; hinge: 'l' | 'r'; open: number; color: string; handle?: number }) {
  const s = hinge === 'l' ? 1 : -1
  const ref = useEased(open * -s * 1.8)
  return (
    <group ref={ref} position={[at[0] - (s * w) / 2, at[1], at[2]]}>
      <Box size={[w, h, T]} position={[(s * w) / 2, 0, 0]} color={color} shadow={false} />
      {handle > 0 && <Box size={[0.012, Math.min(handle, h * 0.5), 0.018]} position={[s * (w - 0.04), h * 0.06, 0.018]} color={C.ink} shadow={false} />}
    </group>
  )
}

/** Sliding drawer: front, sides, back and bottom (open top); slides DRAWER_SLIDE forward when open */
function Drawer({ w, h, d, at, open, color }: { w: number; h: number; d: number; at: [number, number, number]; open: number; color: string }) {
  const ref = useRef<THREE.Group>(null)
  const invalidate = useThree((st) => st.invalidate)
  const target = open * DRAWER_SLIDE
  useEffect(() => invalidate(), [target, invalidate])
  useFrame((state, dt) => {
    const g = ref.current
    if (!g) return
    const dz = target - g.position.z
    if (Math.abs(dz) < 0.0005) return
    g.position.z += dz * Math.min(1, dt * 6)
    markShadows(1)
    state.invalidate()
  })
  const inner = shade(color, 0.92)
  return (
    <group position={at}>
      <group ref={ref}>
        <Box size={[w, h, T]} position={[0, 0, d / 2]} color={color} shadow={false} />
        <Box size={[Math.min(0.3, w * 0.36), 0.01, 0.016]} position={[0, h * 0.24, d / 2 + 0.014]} color={C.ink} shadow={false} />
        <Box size={[w - 0.04, 0.012, d - 0.03]} position={[0, -h / 2 + 0.02, 0]} color={inner} shadow={false} />
        <Box size={[0.012, h - 0.04, d - 0.03]} position={[-w / 2 + 0.026, -0.01, 0]} color={inner} shadow={false} />
        <Box size={[0.012, h - 0.04, d - 0.03]} position={[w / 2 - 0.026, -0.01, 0]} color={inner} shadow={false} />
        <Box size={[w - 0.04, h - 0.04, 0.012]} position={[0, -0.01, -d / 2 + 0.03]} color={inner} shadow={false} />
      </group>
    </group>
  )
}

/* ---------- kitchen sink ---------- */

// Little metalness: the studio light is dim by day, polished steel would turn dark
const steelBright = mat('#dfe3ea', { roughness: 0.28, metalness: 0.25 })
const steelBowl = mat('#c3c8d1', { roughness: 0.42, metalness: 0.15 })

/**
 * Countertop (top surface at y + 0.025). With a sink (sinkAt: local x) the top is split into pieces around the bowl: a
 * hollow steel bowl (19 cm deep, with drain and rim) and a gooseneck faucet at the back (body, arc, spout, lever).
 */
function CounterTop({ len, color, sinkAt, y = 0.885, d = 0.62 }: { len: number; color: string; sinkAt?: number; y?: number; d?: number }) {
  if (sinkAt == null) return <Box size={[len, 0.05, d]} position={[0, y, 0]} color={color} />
  const hw = SINK_W / 2
  const z0 = -0.18
  const z1 = 0.22
  const top = y + 0.025
  const L0 = -len / 2
  const L1 = len / 2
  const D = 0.19
  const cz = (z0 + z1) / 2
  return (
    <group>
      {sinkAt - hw > L0 + 0.001 && <Box size={[sinkAt - hw - L0, 0.05, d]} position={[(L0 + sinkAt - hw) / 2, y, 0]} color={color} />}
      {L1 - (sinkAt + hw) > 0.001 && <Box size={[L1 - (sinkAt + hw), 0.05, d]} position={[(sinkAt + hw + L1) / 2, y, 0]} color={color} />}
      <Box size={[SINK_W, 0.05, z0 + d / 2]} position={[sinkAt, y, (-d / 2 + z0) / 2]} color={color} />
      <Box size={[SINK_W, 0.05, d / 2 - z1]} position={[sinkAt, y, (z1 + d / 2) / 2]} color={color} />
      {/* bowl: bottom, four sides, drain; thin rim on top */}
      <group position={[sinkAt, top, cz]}>
        <Box size={[SINK_W - 0.02, 0.01, z1 - z0 - 0.02]} position={[0, -D, 0]} material={steelBowl} shadow={false} />
        <Box size={[0.01, D, z1 - z0]} position={[-hw + 0.005, -D / 2, 0]} material={steelBowl} shadow={false} />
        <Box size={[0.01, D, z1 - z0]} position={[hw - 0.005, -D / 2, 0]} material={steelBowl} shadow={false} />
        <Box size={[SINK_W, D, 0.01]} position={[0, -D / 2, (z0 - z1) / 2 + 0.005]} material={steelBowl} shadow={false} />
        <Box size={[SINK_W, D, 0.01]} position={[0, -D / 2, (z1 - z0) / 2 - 0.005]} material={steelBowl} shadow={false} />
        <Cyl r={0.032} h={0.006} position={[0, -D + 0.008, 0]} color={C.inkSoft} segments={18} shadow={false} />
        {[-1, 1].map((sx) => (
          <Box key={`x${sx}`} size={[0.018, 0.006, z1 - z0 + 0.036]} position={[sx * (hw + 0.009), 0.003, 0]} material={steelBright} shadow={false} />
        ))}
        {[-1, 1].map((sz) => (
          <Box key={`z${sz}`} size={[SINK_W + 0.036, 0.006, 0.018]} position={[0, 0.003, sz * ((z1 - z0) / 2 + 0.009)]} material={steelBright} shadow={false} />
        ))}
      </group>
      {/* gooseneck faucet: body at the back, arc up and forward, spout pointing down; lever on the side */}
      <group position={[sinkAt, top, -0.245]}>
        <Cyl r={0.026} h={0.03} position={[0, 0.015, 0]} material={steelBright} segments={18} />
        <Cyl r={0.014} h={0.27} position={[0, 0.165, 0]} material={steelBright} segments={14} />
        <mesh position={[0, 0.3, 0.095]} rotation={[0, -Math.PI / 2, 0]} material={steelBright} castShadow>
          <torusGeometry args={[0.095, 0.014, 10, 24, Math.PI]} />
        </mesh>
        <Cyl r={0.014} h={0.06} position={[0, 0.27, 0.19]} material={steelBright} segments={14} />
        <Cyl r={0.017} h={0.012} position={[0, 0.24, 0.19]} color={C.inkSoft} segments={14} shadow={false} />
        <Box size={[0.012, 0.012, 0.09]} position={[0.03, 0.13, 0.02]} rotation={[0.35, 0.5, 0]} material={steelBright} />
      </group>
    </group>
  )
}

/** Is compartment i open: while the cabinet is open, the compartments that hold items (all of them if none do) */
const partOpen = (v: Visual, i: number) => (v.open ? (!v.openParts?.length || v.openParts.includes(i) ? v.open : 0) : 0)

/** Slim metal feet, set in from the edges */
const feet = (w: number, d: number, h = 0.1, inset = 0.12) =>
  [-1, 1].flatMap((sx) => [-1, 1].map((sz) => <Cyl key={`${sx}${sz}`} r={0.014} h={h} position={[sx * (w / 2 - inset), h / 2, sz * (d / 2 - inset)]} color={C.ink} segments={10} shadow={false} />))

/** A blanket hanging over a sofa arm (its middle at x, z; the arm is w wide and h high) */
function ArmThrow({ x, z, w, h, color }: { x: number; z: number; w: number; h: number; color: string }) {
  const m = cloth(color)
  return (
    <group position={[x, 0, z]}>
      <Box size={[w + 0.022, 0.014, 0.4]} position={[0, h + 0.004, 0]} material={m} shadow={false} />
      <Box size={[0.014, 0.3, 0.4]} position={[w / 2 + 0.006, h - 0.146, 0]} material={m} shadow={false} />
      <Box size={[0.014, 0.12, 0.4]} position={[-w / 2 - 0.006, h - 0.056, 0]} material={m} shadow={false} />
    </group>
  )
}

/**
 * Sofa: a low block sofa on slim metal feet, its fabric Item.body. Three seats (2.2 m) or a two-seat loveseat
 * (Item.variant '2', 1.6 m). The width is Item.len and the cushions follow it: three from 2 m, else two (people.ts and
 * pets.ts count the seats the same way).
 */
export function Sofa({ v }: { v: Visual }) {
  const W = v.opts.len ?? CATALOG.sofa.size[0]
  const color = v.opts.body ?? C.sofa
  if (isSectional(v.opts.variant)) return <Sectional W={W} variant={v.opts.variant!} len2={v.opts.len2} color={color} />
  const n = W >= 2 ? 3 : 2
  const step = (W - 0.43) / n
  const body = cloth(color)
  const seat = cloth(color, 1.13)
  // Seat top at 0.49 m (a real sofa): a seated person's feet reach the floor; the back cushions keep them forward
  // (seats in model/people.ts, pose in scene/Human.tsx). Back at 0.93 m and arms at 0.64 m: the cat's perches (pets.ts)
  return (
    <group>
      {feet(W, 0.9)}
      <Box size={[W - 0.02, 0.2, 0.88]} position={[0, 0.2, 0]} material={body} radius={0.03} />
      <Box size={[W, 0.66, 0.2]} position={[0, 0.6, -0.35]} material={body} radius={0.055} />
      {[-1, 1].map((sx) => (
        <Box key={sx} size={[0.2, 0.5, 0.9]} position={[sx * (W / 2 - 0.1), 0.39, 0]} material={body} radius={0.055} />
      ))}
      {Array.from({ length: n }, (_, k) => (k - (n - 1) / 2) * step).map((x) => (
        <group key={x}>
          <Box size={[step - 0.012, 0.2, 0.68]} position={[x, 0.39, 0.105]} material={seat} radius={0.05} />
          <Box size={[step - 0.02, 0.42, 0.17]} position={[x, 0.68, -0.155]} rotation={[-0.13, 0, 0]} material={seat} radius={0.075} />
        </group>
      ))}
      <Box size={[0.38, 0.36, 0.13]} position={[W / 2 - 0.4, 0.66, -0.01]} rotation={[-0.3, -0.5, 0.08]} material={cloth(C.sun)} radius={0.06} />
      <Box size={[0.36, 0.34, 0.13]} position={[-W / 2 + 0.4, 0.65, -0.01]} rotation={[-0.3, 0.45, -0.06]} material={cloth(C.linen)} radius={0.06} />
      <ArmThrow x={W / 2 - 0.1} z={0.12} w={0.2} h={0.64} color={C.throw} />
    </group>
  )
}

/**
 * L-shaped sectional sofa (Item.variant 'lLeft' | 'lRight'): the main run with an arm at the far end and a back that turns
 * the corner, and a second run coming forward from the corner with an arm at its end (model/sofa.ts; its cushions are the
 * seats people and pets use).
 */
function Sectional({ W, variant, len2, color }: { W: number; variant: string; len2?: number; color: string }) {
  const sx = variant === 'lRight' ? 1 : -1
  const D = SOFA_D
  const leg = sectionalArm(len2)
  const runL = leg - D
  const sideX = sx * (W / 2 - D / 2)
  const sideZ = D / 2 + runL / 2
  const seats = sofaSeats(W, variant, len2)
  const body = cloth(color)
  const seat = cloth(color, 1.13)
  return (
    <group>
      {feet(W, D)}
      <Cyl r={0.014} h={0.1} position={[sx * (W / 2 - 0.12), 0.05, -D / 2 + leg - 0.12]} color={C.ink} segments={10} shadow={false} />
      <Cyl r={0.014} h={0.1} position={[sx * (W / 2 - D + 0.12), 0.05, -D / 2 + leg - 0.12]} color={C.ink} segments={10} shadow={false} />
      {/* main run: base, back, far arm and the back on the corner's outer side */}
      <Box size={[W - 0.02, 0.2, D - 0.02]} position={[0, 0.2, 0]} material={body} radius={0.03} />
      <Box size={[W, 0.66, 0.2]} position={[0, 0.6, -0.35]} material={body} radius={0.055} />
      <Box size={[0.2, 0.5, D]} position={[-sx * (W / 2 - 0.1), 0.39, 0]} material={body} radius={0.055} />
      <Box size={[0.2, 0.66, D]} position={[sx * (W / 2 - 0.1), 0.6, 0]} material={body} radius={0.055} />
      {/* second run: base, outer back and the arm at its end */}
      <Box size={[D - 0.02, 0.2, runL]} position={[sideX, 0.2, sideZ]} material={body} radius={0.03} />
      <Box size={[0.2, 0.66, runL]} position={[sx * (W / 2 - 0.1), 0.6, sideZ]} material={body} radius={0.055} />
      <Box size={[D, 0.5, 0.2]} position={[sideX, 0.39, -D / 2 + leg - 0.1]} material={body} radius={0.055} />
      {seats.map((s) => {
        const side = s.rot !== 0
        // The back cushion leans against the back of its run: the main run's back (-z) or the outer side (sx)
        const back: [number, number, number] = side ? [sx * (W / 2 - 0.29), 0.68, s.z] : [s.x, 0.68, -0.155]
        return (
          <group key={`${s.x.toFixed(3)}${s.z.toFixed(3)}`}>
            <Box size={side ? [0.68, 0.2, s.w - 0.012] : [s.w - 0.012, 0.2, 0.68]} position={[s.x, 0.39, s.z]} material={seat} radius={0.05} />
            <Box size={side ? [0.17, 0.42, s.w - 0.02] : [s.w - 0.02, 0.42, 0.17]} position={back} rotation={side ? [0, 0, sx * 0.13] : [-0.13, 0, 0]} material={seat} radius={0.075} />
          </group>
        )
      })}
      <Box size={[0.38, 0.36, 0.13]} position={[-sx * (W / 2 - 0.4), 0.66, -0.01]} rotation={[-0.3, sx * 0.5, -0.08 * sx]} material={cloth(C.linen)} radius={0.06} />
      <Box size={[0.38, 0.36, 0.13]} position={[sx * (W / 2 - 0.45), 0.66, -0.12]} rotation={[-0.25, -sx * 0.6, 0.05]} material={cloth(C.sun)} radius={0.06} />
    </group>
  )
}

/** Lounge chair: a soft shell in leather or fabric (Item.body) on wooden legs. Seat at 0.44 m (people.ts > SEAT). */
export function Armchair({ v }: { v: Visual }) {
  const color = v.opts.body ?? C.leather
  const shell = cloth(color)
  const seat = cloth(color, 1.1)
  return (
    <group>
      {[-1, 1].flatMap((sx) =>
        [-1, 1].map((sz) => (
          <Cyl key={`${sx}${sz}`} r={0.014} rTop={0.022} h={0.17} position={[sx * 0.35, 0.085, sz * 0.31]} rotation={[sz * 0.12, 0, -sx * 0.12]} color={WALNUT} segments={12} />
        )),
      )}
      <Box size={[0.88, 0.16, 0.82]} position={[0, 0.24, 0]} material={shell} radius={0.06} />
      <Box size={[0.9, 0.56, 0.18]} position={[0, 0.58, -0.32]} material={shell} radius={0.08} />
      {[-1, 1].map((sx) => (
        <Box key={sx} size={[0.16, 0.42, 0.8]} position={[sx * 0.37, 0.42, 0.01]} material={shell} radius={0.075} />
      ))}
      <Box size={[0.575, 0.17, 0.66]} position={[0, 0.355, 0.075]} material={seat} radius={0.06} />
      <Box size={[0.575, 0.42, 0.15]} position={[0, 0.63, -0.17]} rotation={[-0.14, 0, 0]} material={seat} radius={0.07} />
    </group>
  )
}

/** Coffee table: wooden top and shelf in a slim black frame, a few books and a bowl. Surface at 0.44 m. */
export function CoffeeTable({ v }: { v: Visual }) {
  const wood = v.opts.top ?? WALNUT
  return (
    <group>
      <Box size={[1.1, 0.036, 0.6]} position={[0, 0.422, 0]} color={wood} radius={0.014} />
      <Box size={[0.98, 0.018, 0.5]} position={[0, 0.13, 0]} color={wood} />
      {[-1, 1].flatMap((sx) => [-1, 1].map((sz) => <Box key={`${sx}${sz}`} size={[0.022, 0.404, 0.022]} position={[sx * 0.5, 0.202, sz * 0.26]} color={C.ink} />))}
      <Box size={[0.28, 0.026, 0.2]} position={[-0.27, 0.453, 0.02]} rotation={[0, 0.2, 0]} color={C.linen} />
      <Box size={[0.24, 0.022, 0.17]} position={[-0.27, 0.477, 0.015]} rotation={[0, 0.42, 0]} color={C.sage} />
      <Vessel w={0.2} d={0.2} rings={BOWL} position={[0.22, 0.44, 0.04]} color={C.white} />
    </group>
  )
}
/** Shallow bowl: [inset from the outline, height] rings from the foot up the outside and down the inside */
const BOWL: [number, number][] = [
  [0.06, 0],
  [0.05, 0.008],
  [0.015, 0.035],
  [0, 0.062],
  [0.007, 0.064],
  [0.02, 0.04],
  [0.055, 0.016],
]

/** Small round side table: wooden top, single leg, round base, a cup on top. Lamps and diffusers can stand on it. */
export function RoundTable({ v }: { v: Visual }) {
  return (
    <group>
      <Cyl r={0.3} h={0.03} position={[0, 0.455, 0]} color={v.opts.top ?? OAK} segments={48} />
      <Cyl r={0.014} h={0.42} position={[0, 0.23, 0]} color={C.ink} segments={16} />
      <Cyl r={0.17} h={0.014} position={[0, 0.008, 0]} color={C.ink} segments={40} />
      <Cyl r={0.034} rTop={0.04} h={0.07} position={[0.1, 0.507, 0.06]} color={C.white} segments={24} />
      <Cyl r={0.055} h={0.005} position={[0.1, 0.4725, 0.06]} color={C.sage} segments={24} shadow={false} />
    </group>
  )
}

/** Rug outline in the unit square (0-1; y = 1 is the item's back, -z). Hides have four legs; the sheepskin is a soft blob. */
function rugOutline(shape: string): THREE.Vector2[] {
  const V = (x: number, y: number) => new THREE.Vector2(x, y)
  if (shape === 'round') return Array.from({ length: 96 }, (_, i) => V(0.5 + Math.cos((i / 96) * Math.PI * 2) * 0.5, 0.5 + Math.sin((i / 96) * Math.PI * 2) * 0.5))
  if (shape === 'sheep') {
    return Array.from({ length: 128 }, (_, i) => {
      const a = (i / 128) * Math.PI * 2
      // Slightly wavy edge with four short leg bumps on the diagonals
      const r = 0.9 + 0.035 * Math.sin(3 * a + 0.5) + 0.025 * Math.sin(7 * a + 1.3) + 0.06 * Math.max(0, -Math.cos(4 * a)) ** 6
      return V(0.5 + Math.cos(a) * r * 0.49, 0.5 + Math.sin(a) * r * 0.49)
    })
  }
  if (shape === 'cowhide') {
    // Right half from neck to tail; the left half mirrors it. The centripetal curve does not self-intersect at the pointed legs.
    const half: [number, number][] = [
      [0.5, 0.985], [0.585, 0.965], [0.615, 0.9], [0.7, 0.875], [0.82, 0.92], [0.93, 0.995], [0.985, 0.95], [0.92, 0.84], [0.875, 0.74], [0.895, 0.6],
      [0.88, 0.46], [0.9, 0.34], [0.95, 0.2], [0.995, 0.06], [0.94, 0.015], [0.84, 0.11], [0.72, 0.15], [0.62, 0.1], [0.555, 0.03], [0.5, 0.0],
    ]
    const left = half.slice(1, -1).reverse().map(([x, y]) => [1 - x, y] as [number, number])
    const curve = new THREE.CatmullRomCurve3([...half, ...left].map(([x, y]) => new THREE.Vector3(x, y, 0)), true, 'centripetal')
    return curve.getSpacedPoints(160).slice(0, -1).map((p) => V(p.x, p.y))
  }
  // Rectangle with slightly rounded corners
  const r = 0.02
  const pts: THREE.Vector2[] = []
  const corners: [number, number, number][] = [[1 - r, 1 - r, 0], [r, 1 - r, Math.PI / 2], [r, r, Math.PI], [1 - r, r, (Math.PI * 3) / 2]]
  for (const [cx, cy, a0] of corners) for (let k = 0; k <= 4; k++) pts.push(V(cx + Math.cos(a0 + (k / 4) * (Math.PI / 2)) * r, cy + Math.sin(a0 + (k / 4) * (Math.PI / 2)) * r))
  return pts
}

/** Rug geometry: the unit outline extruded (puffy edge for the sheepskin), laid flat and centered; built once per shape. */
const rugGeos = new Map<string, THREE.BufferGeometry>()
function rugGeometry(shape: string) {
  const key = shape === 'zebra' ? 'cowhide' : shape
  let g = rugGeos.get(key)
  if (g) return g
  const sheep = key === 'sheep'
  const depth = sheep ? 0.02 : key === 'cowhide' ? 0.005 : 0.012
  const bevel = 0.012
  g = new THREE.ExtrudeGeometry(new THREE.Shape(rugOutline(key)), { depth, bevelEnabled: sheep, bevelThickness: bevel, bevelSize: 0.025, bevelSegments: 3, curveSegments: 4 })
  // UVs come from the outline's 0-1 square (top face); then center, lay flat (thickness up) and lift 1 mm off the floor
  g.translate(-0.5, -0.5, 0)
  g.rotateX(-Math.PI / 2)
  g.translate(0, (sheep ? bevel : 0) + 0.001, 0)
  rugGeos.set(key, g)
  return g
}

/**
 * Rug: shape Item.variant (rectangle, round, cowhide, zebra hide, sheepskin), width Item.len, length Item.len2, color
 * Item.body. The unit outline is scaled to size (round becomes oval when width and length differ); the pattern is drawn
 * at the size's aspect ratio.
 */
export function Rug({ v }: { v: Visual }) {
  const shape = v.opts.variant ?? 'rect'
  const w = v.opts.len ?? CATALOG.rug.size[0]
  const d = v.opts.len2 ?? CATALOG.rug.size[1]
  const color = v.opts.body ?? RUG_DEFAULT[shape] ?? RUG_DEFAULT.rect
  const material = useMemo(() => new THREE.MeshStandardMaterial({ map: rugTexture(shape, color, w, d), roughness: shape === 'sheep' ? 1 : 0.9 }), [shape, color, w, d])
  useEffect(() => () => material.dispose(), [material])
  return <mesh geometry={rugGeometry(shape)} material={material} scale={[w, 1, d]} receiveShadow />
}

/* ---------- doormat ---------- */

const matCache = new Map<string, THREE.CanvasTexture>()
/**
 * Doormat texture (Item.variant): coir (fibrous brown, dark border), rubber (anthracite, grid of holes), welcome (text on
 * coir), striped (colored bands). 200 px per meter, so width and length extend the pattern instead of stretching it.
 */
function doormatTexture(kind: string, color: string, w: number, d: number) {
  const key = `${kind}-${color}-${w.toFixed(2)}-${d.toFixed(2)}`
  let tex = matCache.get(key)
  if (tex) return tex
  const P = 200
  const c = document.createElement('canvas')
  c.width = Math.max(32, Math.round(w * P))
  c.height = Math.max(32, Math.round(d * P))
  const g = c.getContext('2d', KEPT)!
  const W = c.width
  const H = c.height
  let k = 11
  const rnd = () => (k = (k * 9301 + 49297) % 233280) / 233280
  const shadeHex = (hex: string, f: number) => {
    const n = parseInt(hex.slice(1), 16)
    const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v * f)))
    return `rgb(${ch((n >> 16) & 255)}, ${ch((n >> 8) & 255)}, ${ch(n & 255)})`
  }
  const fibre = (base: string) => {
    g.fillStyle = base
    g.fillRect(0, 0, W, H)
    for (let i = 0; i < (W * H) / 6; i++) {
      g.fillStyle = shadeHex(color, 0.7 + rnd() * 0.55)
      g.fillRect(Math.floor(rnd() * W), Math.floor(rnd() * H), 1, 2 + Math.round(rnd() * 3))
    }
  }
  if (kind === 'rubber') {
    g.fillStyle = shadeHex(color === '#b08452' ? '#4a4f5c' : color, 0.75)
    g.fillRect(0, 0, W, H)
    g.fillStyle = 'rgba(0, 0, 0, 0.55)'
    const step = 0.06 * P
    for (let y = step; y < H - step / 2; y += step) for (let x = step; x < W - step / 2; x += step) g.fillRect(x - 0.012 * P, y - 0.02 * P, 0.024 * P, 0.04 * P)
  } else if (kind === 'striped') {
    const stripes = [color, shadeHex(color, 1.35), shadeHex(color, 0.7)]
    const sw = 0.07 * P
    for (let x = 0, i = 0; x < W; x += sw, i++) {
      g.fillStyle = stripes[i % 3]
      g.fillRect(x, 0, sw, H)
    }
  } else fibre(shadeHex(color, 0.9))
  // border
  const e = 0.035 * P
  g.strokeStyle = shadeHex(color, 0.45)
  g.lineWidth = e
  g.strokeRect(e / 2, e / 2, W - e, H - e)
  if (kind === 'welcome') {
    g.fillStyle = shadeHex(color, 0.35)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    let size = Math.min(H * 0.32, (W * 0.8) / 7)
    g.font = `800 ${size}px system-ui, sans-serif`
    const text = t('WELCOME')
    while (g.measureText(text).width > W * 0.82 && size > 6) g.font = `800 ${(size *= 0.92)}px system-ui, sans-serif`
    g.fillText(text, W / 2, H / 2)
  }
  tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  matCache.set(key, tex)
  return tex
}

/** Doormat: 1.5 cm thick, adjustable width and length (Item.len, Item.len2); type and color on the card. */
export function Doormat({ v }: { v: Visual }) {
  const w = v.opts.len ?? CATALOG.doormat.size[0]
  const d = v.opts.len2 ?? CATALOG.doormat.size[1]
  const kind = v.opts.variant ?? 'coir'
  const color = v.opts.body ?? (kind === 'rubber' ? '#4a4f5c' : '#b08452')
  const material = useMemo(() => new THREE.MeshStandardMaterial({ map: doormatTexture(kind, color, w, d), roughness: kind === 'rubber' ? 0.75 : 1 }), [kind, color, w, d])
  useEffect(() => () => material.dispose(), [material])
  return (
    <mesh position={[0, 0.0075, 0]} material={material} receiveShadow>
      <boxGeometry args={[w, 0.015, d]} />
    </mesh>
  )
}

/** State of the LED entity picked on the card (among the extra entities; same rule as bindings.ts > ledSource), else null. */
function pickedLed(v: Visual) {
  const id = v.opts.ledEntity
  const e = id ? v.related.find((x) => x.entity_id === id) : undefined
  return e ? { on: isActive(e), level: Math.max(0.35, lightLevel(e) || 1) * gainOf(v), color: lightColor(e) } : null
}

/** Source of the headboard light (main or extra entity): the one picked on the card, else a light, else a switch whose name looks like a headboard light. */
function headboardLight(v: Visual) {
  const picked = pickedLed(v)
  if (picked) return picked
  const self = v.bound && (v.domain === 'light' || v.domain === 'switch') ? { on: v.on, level: v.level, color: v.color, d: v.domain } : null
  const light = v.related.find((e) => domainOf(e.entity_id) === 'light')
  if (light) return { on: isActive(light), level: Math.max(0.35, lightLevel(light)) * gainOf(v), color: lightColor(light) }
  if (self?.d === 'light') return self
  const sw = v.related.find((e) => domainOf(e.entity_id) === 'switch' && HEADBOARD.test(e.entity_id))
  if (sw) return { on: isActive(sw), level: gainOf(v), color: lightColor(sw) }
  return self
}

/**
 * Bed: single, double or king size (Item.variant), its width Item.len (1, 1.7 or 2 m), 2.1 m long; one pillow in a single
 * bed, two from 1.3 m. Headboard light Item.led: 'strip' is a horizontal LED strip on the front of the headboard below its top edge with a
 * soft halo in front; 'back' is a hidden LED behind the headboard casting a rectangular halo on the wall. It glows while
 * the bound light or plug is on, takes the light's color and also lights the room slightly (roomLights.ts).
 */
export function Bed({ v }: { v: Visual }) {
  const src = headboardLight(v)
  // Not chosen: strip if a light is bound; only for a bed in the plan (ghosts and thumbnails have no v.at)
  const mode = v.opts.led ?? (src && v.at ? 'strip' : 'none')
  const on = Boolean(src?.on)
  const color = src?.color ?? '#ffd29a'
  const level = src?.level ?? 1
  const strip = useLitMaterial('#d9dbe6', on, color, level, 2.6)
  const W = v.opts.len ?? CATALOG.bed.size[0]
  const pillow = W >= 1.9 ? 0.7 : 0.6
  const pillows = W >= 1.3 ? [-(W / 4 - 0.025), W / 4 - 0.025] : [0]
  const channels = Math.round(W / 0.19)
  const bedding = v.opts.body ?? C.bedding
  return (
    <group>
      {feet(W, 2.05, 0.12, 0.14)}
      <Box size={[W, 0.16, 2.06]} position={[0, 0.2, 0]} color={v.opts.top ?? OAK} radius={0.02} />
      <Box size={[W - 0.08, 0.26, 1.95]} position={[0, 0.41, 0.03]} material={cloth(C.white)} radius={0.07} />
      {/* upholstered headboard in vertical channels; its front stays behind the LED strip */}
      {Array.from({ length: channels }, (_, i) => (
        <Box key={i} size={[W / channels - 0.004, 0.86, 0.075]} position={[-W / 2 + (W / channels) * (i + 0.5), 0.545, -0.998]} material={cloth(C.linen)} radius={0.03} />
      ))}
      {mode === 'strip' && (
        <>
          <Box size={[W - 0.14, 0.022, 0.016]} position={[0, 0.905, -0.952]} material={strip} shadow={false} />
          {on && (
            <>
              <StripGlow length={W - 0.14} width={0.07} position={[0, 0.905, -0.944]} color={color} opacity={level * (v.night ? 1 : 0.6)} />
              {/* light spreading down the headboard face */}
              <Wash length={W - 0.06} depth={0.62} position={[0, 0.895 - 0.31, -0.955]} color={color} opacity={level * (v.night ? 0.75 : 0.36)} />
            </>
          )}
        </>
      )}
      {mode === 'back' && (
        <>
          <Box size={[W - 0.2, 0.02, 0.02]} position={[0, 0.94, -1.05]} material={strip} shadow={false} />
          {on && (
            <>
              <StripGlow length={W - 0.2} width={0.06} position={[0, 0.96, -1.05]} color={color} opacity={level * (v.night ? 0.9 : 0.48)} />
              {/* light spreading up the wall from behind the headboard */}
              <Wash length={W + 0.4} depth={0.95} position={[0, 0.975 + 0.475, -1.064]} rotation={[0, 0, Math.PI]} color={color} opacity={level * (v.night ? 0.8 : 0.4)} />
            </>
          )}
        </>
      )}
      {pillows.map((x) => (
        <group key={x}>
          <Box size={[pillow + 0.03, 0.38, 0.13]} position={[x, 0.68, -0.85]} rotation={[-0.35, 0, 0]} material={cloth(C.white)} radius={0.06} />
          <Box size={[pillow, 0.12, 0.38]} position={[x, 0.6, -0.68]} rotation={[0.1, 0, 0]} material={cloth(bedding, 1.12)} radius={0.055} />
        </group>
      ))}
      {/* duvet over the sides, its folded edge, a throw across the foot end */}
      <Box size={[W - 0.02, 0.3, 1.44]} position={[0, 0.44, 0.29]} material={cloth(bedding)} radius={0.06} />
      <Box size={[W - 0.015, 0.06, 0.22]} position={[0, 0.575, -0.35]} material={cloth(C.white)} radius={0.028} />
      <Box size={[W - 0.008, 0.305, 0.44]} position={[0, 0.443, 0.62]} material={cloth(C.throw)} radius={0.06} />
    </group>
  )
}

export function Nightstand({ v }: { v: Visual }) {
  // Open compartment below, drawer on top (model/containers.ts: 0 lower compartment, 1 drawer)
  const wood = v.opts.top ?? OAK
  return (
    <group>
      <Carcass w={0.45} h={0.48} d={0.4} color={wood} shelves={[0.27]} />
      <Drawer w={0.41} h={0.17} d={0.36} at={[0, 0.365, -0.01]} open={partOpen(v, 1)} color={v.opts.body ?? C.front} />
    </group>
  )
}

/** Two-door wardrobe: carcass and door colors are selectable (v.opts.body / top). */
export function Wardrobe({ v }: { v: Visual }) {
  const body = v.opts.body ?? C.white
  const door = v.opts.top ?? C.front
  const open = v.open ?? 0
  return (
    <group>
      <Carcass w={1.4} h={2.1} d={0.6} color={body} shelves={[0.6, 1.6]} />
      {/* hanging rail */}
      <Cyl r={0.012} h={1.34} position={[0, 1.5, 0]} rotation={[0, 0, Math.PI / 2]} color={C.steel} segments={10} shadow={false} />
      <SwingDoor w={0.69} h={2.06} at={[-0.35, 1.05, 0.309]} hinge="l" open={open} color={door} />
      <SwingDoor w={0.69} h={2.06} at={[0.35, 1.05, 0.309]} hinge="r" open={open} color={door} />
    </group>
  )
}

/**
 * Dresser with mirror: wide three-drawer body, top in a separate color, framed mirror leaning on the wall at the back.
 * Lamps and pots can stand on the top (surface at 0.81 m). With a light or plug bound, the mirror frame glows.
 */
export function Dresser({ v }: { v: Visual }) {
  const body = v.opts.body ?? C.white
  const top = v.opts.top ?? OAK
  const glow = useLitMaterial(C.white, v.on, v.on ? v.color : C.white, v.level || 1, 1.4)
  return (
    <group>
      {[-0.44, 0.44].flatMap((x) => [-0.17, 0.17].map((z) => <Cyl key={`${x}${z}`} r={0.018} h={0.06} position={[x, 0.03, z]} color={C.ink} segments={10} shadow={false} />))}
      <group position={[0, 0.06, 0]}>
        <Drawers w={1} h={0.72} d={0.45} color={body} n={3} v={v} />
      </group>
      <Box size={[1.02, 0.025, 0.47]} position={[0, 0.795, 0]} color={top} radius={0.008} />
      {/* mirror: at the back, resting on the top */}
      <Box size={[0.78, 0.82, 0.03]} position={[0, 1.235, -0.19]} material={v.bound && v.on ? glow : mat(body)} radius={0.02} />
      <mesh position={[0, 1.235, -0.173]} material={mirrorGlass}>
        <planeGeometry args={[0.68, 0.72]} />
      </mesh>
    </group>
  )
}

/**
 * Mirror cabinet: wall-hung, 60 × 70 cm, two mirrored doors; above the washbasin (center at 1.5 m).
 * With a light bound, the strip on its bottom edge glows and lights the washbasin.
 */
export function MirrorCabinet({ v }: { v: Visual }) {
  const strip = useLitMaterial(C.offWhite, v.on, v.on ? v.color : C.white, v.level || 1, 1.6)
  return (
    <group>
      <Box size={[0.6, 0.7, 0.14]} position={[0, 1.5, -0.01]} color={v.opts.body ?? C.white} radius={0.015} />
      <mesh material={mirrorGlass} position={[-0.148, 1.5, 0.0625]}>
        <planeGeometry args={[0.285, 0.66]} />
      </mesh>
      <mesh material={mirrorGlass} position={[0.148, 1.5, 0.0625]}>
        <planeGeometry args={[0.285, 0.66]} />
      </mesh>
      <Box size={[0.56, 0.016, 0.03]} position={[0, 1.145, 0.03]} material={strip} shadow={false} />
      {v.on && (
        <>
          <StripGlow length={0.56} width={0.05} position={[0, 1.14, 0.04]} color={v.color} opacity={v.level * (v.night ? 0.85 : 0.4)} />
          {/* wall face at local z -0.09: spreads down the wall and onto the washbasin from below the cabinet */}
          <Wash length={0.72} depth={0.7} position={[0, 1.14 - 0.35, -0.086]} color={v.color} opacity={v.level * (v.night ? 0.5 : 0.22)} />
        </>
      )}
    </group>
  )
}

/** Laundry basket: wicker style box, lid ajar, a piece of laundry sticking out. */
export function LaundryBasket() {
  return (
    <group>
      <Box size={[0.45, 0.55, 0.35]} position={[0, 0.275, 0]} material={cloth(C.throw)} radius={0.04} />
      {[0.1, 0.2, 0.3, 0.4].map((y) => (
        <Box key={y} size={[0.456, 0.012, 0.356]} position={[0, y, 0]} color={C.kraftDark} shadow={false} />
      ))}
      <Box size={[0.2, 0.08, 0.14]} position={[0.08, 0.57, 0.02]} rotation={[0.2, 0.3, 0.1]} material={cloth(C.bedding)} radius={0.03} shadow={false} />
      <Box size={[0.46, 0.03, 0.36]} position={[-0.02, 0.6, -0.04]} rotation={[-0.35, 0, 0]} color={C.kraftDark} radius={0.01} />
    </group>
  )
}

/** Trash bin: pedal bin, stainless body, white lid. */
export function TrashBin() {
  return (
    <group>
      <Cyl r={0.14} rTop={0.15} h={0.42} position={[0, 0.21, 0]} color={C.steel} segments={24} />
      <Cyl r={0.155} h={0.035} position={[0, 0.437, 0]} color={C.white} segments={24} />
      <Box size={[0.1, 0.02, 0.06]} position={[0, 0.03, 0.15]} color={C.ink} />
    </group>
  )
}

/** Single-door wardrobe (60 cm): the door is hinged on the right, handle on the left. Colors as for the two-door wardrobe. */
export function WardrobeSingle({ v }: { v: Visual }) {
  const body = v.opts.body ?? C.white
  const door = v.opts.top ?? C.front
  return (
    <group>
      <Carcass w={0.6} h={2.1} d={0.6} color={body} shelves={[0.53]} />
      <SwingDoor w={0.59} h={2.06} at={[0, 1.05, 0.309]} hinge="r" open={v.open ?? 0} color={door} />
    </group>
  )
}

/**
 * Shower enclosure 90 × 90: square (glass at the front and side, sliding door line at the corner) or round (quarter circle
 * curved glass). Stands against the back wall (-z) and the left side wall; with v.hingeRight against the right wall
 * (mirrored). The shower head is on the back wall, not the ceiling.
 */
export function Shower({ v }: { v: Visual }) {
  const round = v.opts.shape === 'round'
  const S = 0.9
  const H = 1.95
  const glass = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#d5e4e8', transparent: true, opacity: 0.2, roughness: 0.04, depthWrite: false, side: THREE.DoubleSide }),
    [],
  )
  const tray = mat(C.white, { roughness: 0.4 })
  const frame = C.ink
  return (
    <group scale-x={v.hingeRight ? -1 : 1}>
      {round ? (
        <>
          {/* quarter circle tray and curved glass: corner at (-S/2, -S/2), arc from the front to the right */}
          <mesh position={[-S / 2, 0.03, -S / 2]} material={tray} castShadow receiveShadow>
            <cylinderGeometry args={[S, S, 0.06, 32, 1, false, 0, Math.PI / 2]} />
          </mesh>
          <mesh position={[-S / 2, 0.06 + H / 2, -S / 2]} material={glass} renderOrder={4}>
            <cylinderGeometry args={[S - 0.02, S - 0.02, H, 32, 1, true, 0, Math.PI / 2]} />
          </mesh>
          <mesh position={[-S / 2, 0.06 + H, -S / 2]} rotation-x={Math.PI / 2}>
            <torusGeometry args={[S - 0.02, 0.012, 6, 32, Math.PI / 2]} />
            <meshStandardMaterial color={frame} roughness={0.4} />
          </mesh>
        </>
      ) : (
        <>
          <Box size={[S, 0.06, S]} position={[0, 0.03, 0]} material={tray} />
          {/* front and right glass, thin frame, corner post */}
          <mesh position={[0, 0.06 + H / 2, S / 2 - 0.01]} material={glass} renderOrder={4}>
            <boxGeometry args={[S, H, 0.012]} />
          </mesh>
          <mesh position={[S / 2 - 0.01, 0.06 + H / 2, 0]} material={glass} renderOrder={4}>
            <boxGeometry args={[0.012, H, S]} />
          </mesh>
          <Box size={[0.025, H, 0.025]} position={[S / 2 - 0.01, 0.06 + H / 2, S / 2 - 0.01]} color={frame} shadow={false} />
          <Box size={[S, 0.02, 0.02]} position={[0, 0.06 + H, S / 2 - 0.01]} color={frame} shadow={false} />
          <Box size={[0.02, 0.02, S]} position={[S / 2 - 0.01, 0.06 + H, 0]} color={frame} shadow={false} />
          <Box size={[0.012, H - 0.1, 0.02]} position={[0.02, 0.06 + H / 2, S / 2]} color={frame} shadow={false} />
        </>
      )}
      {/* drain, mixer, riser pipe and head (on the back wall) */}
      <Cyl r={0.04} h={0.004} position={[-S / 2 + 0.3, 0.062, -S / 2 + 0.3]} color={C.steel} segments={16} shadow={false} />
      <Box size={[0.22, 0.04, 0.05]} position={[-S / 2 + 0.3, 1.05, -S / 2 + 0.03]} color={frame} />
      <Cyl r={0.01} h={1.04} position={[-S / 2 + 0.3, 1.57, -S / 2 + 0.03]} color={frame} segments={12} />
      <Cyl r={0.01} h={0.3} position={[-S / 2 + 0.3, 2.085, -S / 2 + 0.17]} rotation={[Math.PI / 2, 0, 0]} color={frame} segments={12} />
      <Cyl r={0.13} h={0.012} position={[-S / 2 + 0.3, 2.06, -S / 2 + 0.32]} color={frame} segments={36} />
    </group>
  )
}

/** Chest of drawers: hollow, the drawers slide (compartments 0, 1, 2... from the bottom up). */
function Drawers({ w, h, d, color, n, v }: { w: number; h: number; d: number; color: string; n: number; v: Visual }) {
  const dh = (h - 0.04) / n
  return (
    <group>
      <Carcass w={w} h={h} d={d} color={color} />
      {Array.from({ length: n }, (_, i) => (
        <Drawer key={i} w={w - 0.03} h={dh - 0.016} d={d - 0.04} at={[0, 0.02 + dh * (i + 0.5), -0.01]} open={partOpen(v, i)} color={color} />
      ))}
    </group>
  )
}

/** Drawer pedestal: a box with drawer fronts and handles (front faces +z). */
function DrawerStack({ x, w, h, d, color, n = 3 }: { x: number; w: number; h: number; d: number; color: string; n?: number }) {
  const dh = (h - 0.04) / n
  return (
    <group position={[x, 0, 0]}>
      <Box size={[w, h, d]} position={[0, h / 2, 0]} color={color} radius={0.012} />
      {Array.from({ length: n }, (_, i) => {
        const y = 0.02 + dh * (i + 0.5)
        return (
          <group key={i}>
            <Box size={[w - 0.03, dh - 0.016, 0.012]} position={[0, y, d / 2 + 0.004]} color={color} shadow={false} />
            <Box size={[w * 0.36, 0.01, 0.016]} position={[0, y + dh * 0.24, d / 2 + 0.014]} color={C.ink} shadow={false} />
          </group>
        )
      })}
    </group>
  )
}

/**
 * Desk: adjustable length (v.opts.len), selectable top and body colors, optional drawer pedestal on the left, right or
 * both sides (left and right as seen by the person sitting at the desk; desk front is +z).
 */
export function Desk({ v }: { v: Visual }) {
  const L = v.opts.len ?? 1.4
  const D = 0.7
  const top = v.opts.top ?? OAK
  const legs = v.opts.body ?? C.ink
  const drawerColor = v.opts.body ?? C.white
  const dr = v.opts.drawers ?? 'none'
  const PED = 0.42
  return (
    <group>
      <Box size={[L, 0.034, D]} position={[0, 0.733, 0]} color={top} radius={0.012} />
      {([-1, 1] as const).map((sgn) => {
        const has = dr === 'both' || (dr === 'left' && sgn < 0) || (dr === 'right' && sgn > 0)
        return has ? (
          <DrawerStack key={sgn} x={sgn * (L / 2 - PED / 2 - 0.02)} w={PED} h={0.7} d={D - 0.06} color={drawerColor} />
        ) : (
          <group key={sgn} position={[sgn * (L / 2 - 0.05), 0, 0]}>
            {[-1, 1].map((sz) => (
              <Box key={sz} size={[0.04, 0.716, 0.04]} position={[0, 0.358, sz * (D / 2 - 0.06)]} color={legs} />
            ))}
            <Box size={[0.04, 0.03, D - 0.16]} position={[0, 0.7, 0]} color={legs} shadow={false} />
          </group>
        )
      })}
    </group>
  )
}

/** Drawer unit (like a rolling pedestal): four drawers, top in a separate color. Fits under a desk. */
export function DrawerUnit({ v }: { v: Visual }) {
  return (
    <group>
      <Drawers w={0.42} h={0.69} d={0.5} color={v.opts.body ?? C.white} n={4} v={v} />
      <Box size={[0.42, 0.025, 0.5]} position={[0, 0.7, 0]} color={v.opts.top ?? v.opts.body ?? C.white} radius={0.008} />
    </group>
  )
}

/** Dining chair: an upholstered seat and back (Item.body) on slim legs. Seat at 0.49 m (people.ts > SEAT). */
export function Chair({ v }: { v: Visual }) {
  const color = v.opts.body ?? C.linen
  return (
    <group>
      {[-1, 1].flatMap((sx) =>
        [-1, 1].map((sz) => <Cyl key={`${sx}${sz}`} r={0.011} rTop={0.016} h={0.44} position={[sx * 0.2, 0.22, sz * 0.19]} rotation={[sz * 0.07, 0, -sx * 0.07]} color={C.ink} segments={10} />),
      )}
      <Box size={[0.48, 0.075, 0.48]} position={[0, 0.453, 0]} material={cloth(color)} radius={0.034} />
      <Box size={[0.46, 0.4, 0.055]} position={[0, 0.74, -0.215]} rotation={[-0.08, 0, 0]} material={cloth(color)} radius={0.026} />
      {[-1, 1].map((sx) => (
        <Cyl key={sx} r={0.011} h={0.24} position={[sx * 0.17, 0.51, -0.225]} rotation={[-0.08, 0, 0]} color={C.ink} segments={10} shadow={false} />
      ))}
    </group>
  )
}

/** Dining table: a solid wooden top on black trestle legs, a bowl of fruit in the middle. Surface at 0.78 m. */
export function DiningTable({ v }: { v: Visual }) {
  return (
    <group>
      <Box size={[1.4, 0.04, 0.85]} position={[0, 0.76, 0]} color={v.opts.top ?? OAK} radius={0.012} />
      {[-1, 1].map((sx) => (
        <group key={sx} position={[sx * 0.56, 0, 0]}>
          {[-1, 1].map((sz) => (
            <Box key={sz} size={[0.05, 0.74, 0.03]} position={[0, 0.37, sz * 0.31]} color={C.ink} />
          ))}
          <Box size={[0.05, 0.03, 0.62]} position={[0, 0.725, 0]} color={C.ink} shadow={false} />
        </group>
      ))}
      <Vessel w={0.3} d={0.3} rings={BOWL} position={[0, 0.78, 0]} scale={[1, 1.4, 1]} color={C.white} />
      <Ball r={0.04} position={[0.04, 0.84, 0.02]} color="#cf6a3c" />
      <Ball r={0.042} position={[-0.04, 0.84, -0.03]} color="#a8b553" />
      <Ball r={0.038} position={[-0.02, 0.84, 0.055]} color="#c9493f" />
    </group>
  )
}

/**
 * Counter run: base cabinets with doors, countertop, wall cabinets; optional LED.
 * Local: length along x, front faces +z, back against the wall. LED "under": below the wall cabinets, lights the counter;
 * "plinth": in the plinth, lights the floor.
 */
function CounterRun({ len, top, body, upper: upperColor, led, lit, v, uppers = true, sinkAt }: { len: number; top: string; body: string; upper: string; led: NonNullable<Visual['opts']['led']>; lit: THREE.Material; v: Visual; uppers?: boolean; sinkAt?: number }) {
  const n = Math.max(1, Math.round(len / 0.5))
  const dw = len / n
  const fronts = Array.from({ length: n }, (_, i) => -len / 2 + dw * (i + 0.5))
  // Base cabinet: plinth, hollow carcass with a shelf, hinged doors; wall cabinet likewise (compartments 0-1 base, 2-3 wall)
  const lower = Math.max(partOpen(v, 0), partOpen(v, 1))
  const upper = Math.max(partOpen(v, 2), partOpen(v, 3))
  return (
    <group>
      <Box size={[len, 0.08, 0.52]} position={[0, 0.04, -0.04]} color={C.ink} />
      <Carcass w={len} h={0.78} d={0.6} y={0.08} color={body} shelves={[0.37]} top={sinkAt == null} />
      {/* handleless fronts: a dark grip channel under the worktop */}
      <Box size={[len - 0.01, 0.026, 0.02]} position={[0, 0.847, 0.297]} color={C.ink} shadow={false} />
      {fronts.map((x, i) => (
        <SwingDoor key={x} w={dw - 0.005} h={0.74} at={[x, 0.46, 0.309]} hinge={i % 2 ? 'r' : 'l'} open={lower} color={body} handle={0} />
      ))}
      <CounterTop len={len + 0.02} color={top} sinkAt={sinkAt} />
      {uppers && (
        <>
          {/* splashback: the worktop's stone up to the wall cabinets */}
          <Box size={[len, 0.74, 0.01]} position={[0, 1.28, -0.312]} color={top} shadow={false} />
          <Carcass w={len} h={0.6} d={0.34} y={1.65} z={-0.13} color={upperColor} shelves={[0.3]} />
          {fronts.map((x, i) => (
            <SwingDoor key={x} w={dw - 0.005} h={0.59} at={[x, 1.945, 0.049]} hinge={i % 2 ? 'r' : 'l'} open={upper} color={upperColor} handle={0} />
          ))}
        </>
      )}
      {led === 'under' && uppers && (
        <>
          <Box size={[len - 0.04, 0.012, 0.02]} position={[0, 1.643, 0.0]} material={lit} shadow={false} />
          {v.on && (
            <>
              <StripGlow length={len - 0.04} width={0.05} position={[0, 1.636, 0.0]} color={v.color} opacity={v.level * (v.night ? 1 : 0.6)} />
              {/* counter surface: bright at the back (by the wall), fading towards the front */}
              <Wash length={len} depth={0.6} position={[0, 0.913, 0]} rotation={[-Math.PI / 2, 0, 0]} color={v.color} opacity={v.level * (v.night ? 0.8 : 0.4)} />
              {/* backsplash: from below the wall cabinets down to the counter */}
              <Wash length={len} depth={0.72} position={[0, 1.643 - 0.36, -0.304]} color={v.color} opacity={v.level * (v.night ? 0.72 : 0.34)} />
            </>
          )}
        </>
      )}
      {led === 'plinth' && (
        <>
          <Box size={[len - 0.04, 0.012, 0.012]} position={[0, 0.03, 0.27]} material={lit} shadow={false} />
          {v.on && (
            <>
              <StripGlow length={len - 0.04} width={0.04} position={[0, 0.03, 0.28]} color={v.color} opacity={v.level * (v.night ? 1 : 0.55)} />
              {/* floor: fading forward from the cabinet base */}
              <Wash length={len} depth={0.5} position={[0, 0.004, 0.27 + 0.25]} rotation={[-Math.PI / 2, 0, 0]} color={v.color} opacity={v.level * (v.night ? 0.8 : 0.4)} />
            </>
          )}
        </>
      )}
    </group>
  )
}

/**
 * Kitchen counter: adjustable length (v.opts.len); the L variants (left or right corner) add a second run along the side
 * wall (len2: total length of that run from the corner). Counter and cabinet colors are selectable. With a light bound, the
 * LED follows that light.
 */
export function KitchenCounter({ v }: { v: Visual }) {
  const L = v.opts.len ?? 2
  const D = 0.6
  const top = v.opts.top ?? C.worktop
  const body = v.opts.body ?? C.sage
  const upper = v.opts.body ?? C.front
  const led = v.opts.led ?? 'none'
  // The LED follows the entity picked on the card, else the counter's main entity
  const picked = pickedLed(v)
  const lv: Visual = picked ? { ...v, on: picked.on, color: picked.color, level: picked.level } : v
  const lit = useLitMaterial(C.offWhite, lv.on, lv.color, lv.level || 1, 2)
  const variant = v.opts.variant ?? 'straight'
  const isL = variant === 'lLeft' || variant === 'lRight'
  const leg = Math.max(D + 0.2, v.opts.len2 ?? 1.8)
  const sx = variant === 'lRight' ? 1 : -1
  const run = { top, body, upper, led, lit, v: lv }
  return (
    <group>
      {/* Away from a wall (an island, Visual.free) there is nothing to hang wall cabinets on */}
      <CounterRun len={L} {...run} sinkAt={v.opts.sinkAt} uppers={!v.free} />
      {isL && (
        // Run along the side wall: starts after the corner square, its front faces into the room (towards the opposite corner).
        <group position={[sx * (L / 2 - D / 2), 0, D / 2 + (leg - D) / 2]} rotation-y={sx > 0 ? -Math.PI / 2 : Math.PI / 2}>
          {/* No wall cabinets on this run: there may be no side wall (it can reach into the room like a peninsula). */}
          <CounterRun len={leg - D} {...run} uppers={false} led={led === 'under' ? 'none' : led} />
        </group>
      )}
    </group>
  )
}

/**
 * Kitchen island: base cabinets along the front (+z, 0.6 m deep), worktop over the whole depth (v.opts.len2) so the part
 * behind the cabinets is a seating overhang for bar stools, closed back panel and worktop-colored end panels. Optional
 * built-in sink (v.opts.sink) and integrated dishwasher (v.opts.dishwasher) placed by model/counter.ts > islandParts; the
 * dishwasher's light shows while it works, and in green when it has finished.
 */
export function KitchenIsland({ v }: { v: Visual }) {
  const L = v.opts.len ?? CATALOG.kitchenIsland.size[0]
  const D = Math.max(0.6, v.opts.len2 ?? CATALOG.kitchenIsland.size[1])
  const top = v.opts.top ?? C.worktop
  const body = v.opts.body ?? C.sage
  const { sink, dish } = islandParts(L, v.opts.sink, v.opts.dishwasher)
  const CD = 0.6
  const zc = D / 2 - CD / 2
  const front = zc + CD / 2 + 0.009
  const over = D - CD
  const on = working(v)
  const ready = Boolean(v.done) && !on
  const light = ready ? DONE_LIGHT : C.cool
  const led = useLitMaterial('#9aa0b8', on || ready, light, 1, 2.2)
  // Door fronts fill the run, skipping the dishwasher slot; doors about 0.5 m wide
  const spans: [number, number][] = dish == null ? [[-L / 2, L / 2]] : [[-L / 2, dish - SLOT_W / 2], [dish + SLOT_W / 2, L / 2]]
  const doors = spans.flatMap(([a, b]) => {
    const w = b - a
    if (w < 0.1) return []
    const n = Math.max(1, Math.round(w / 0.5))
    return Array.from({ length: n }, (_, i) => ({ x: a + (w / n) * (i + 0.5), w: w / n }))
  })
  return (
    <group>
      <Box size={[L - 0.04, 0.08, CD - 0.08]} position={[0, 0.04, zc - 0.04]} color={C.ink} />
      <Carcass w={L} h={0.78} d={CD} y={0.08} z={zc} color={body} shelves={[0.37]} top={sink == null} />
      <Box size={[L - 0.01, 0.026, 0.02]} position={[0, 0.847, front - 0.012]} color={C.ink} shadow={false} />
      {doors.map((d, i) => (
        <SwingDoor key={d.x} w={d.w - 0.005} h={0.74} at={[d.x, 0.46, front]} hinge={i % 2 ? 'r' : 'l'} open={0} color={body} handle={0} />
      ))}
      {dish != null && (
        <group position={[dish, 0, front]}>
          <Box size={[SLOT_W - 0.006, 0.74, 0.018]} position={[0, 0.46, 0]} color={body} shadow={false} />
          <Box size={[0.18, 0.01, 0.006]} position={[0.14, 0.8, 0.011]} material={led} shadow={false} />
          {(on || ready) && <Glow position={[0, 0.05, 0.15]} color={light} opacity={v.night ? 0.5 : 0.2} size={0.7} />}
        </group>
      )}
      {/* Worktop: the cabinet part (with the sink) and the overhang behind it */}
      <group position={[0, 0, zc]}>
        <CounterTop len={L + 0.06} color={top} sinkAt={sink ?? undefined} d={CD + 0.02} />
      </group>
      {over > 0.005 && <Box size={[L + 0.06, 0.05, over - 0.01]} position={[0, 0.885, -D / 2 + (over - 0.01) / 2]} color={top} />}
      {/* Back panel on the seating side and end panels in the worktop color */}
      <Box size={[L - 0.02, 0.8, 0.02]} position={[0, 0.48, zc - CD / 2 - 0.01]} color={body} />
      {[-1, 1].map((sx) => (
        <Box key={sx} size={[0.03, 0.86, D]} position={[sx * (L / 2 + 0.015), 0.43, 0]} color={top} />
      ))}
    </group>
  )
}

/** Brushed steel of the large appliances */
export const steelPanel = mat('#a9adb2', { roughness: 0.38, metalness: 0.55 })

/**
 * Fridge freezer: brushed steel, a pair of doors over two freezer drawers, a display in the left door. A bound door sensor
 * swings the doors open and lights the inside up; a bound plug or sensor that is on lights the display.
 */
export function Fridge({ v }: { v: Visual }) {
  const open = contactOpen(v)
  const display = useLitMaterial('#1c2026', v.on || !v.bound, '#bfe3ff', 0.7, 1.1)
  const liner = useLitMaterial('#eef1f4', open, '#f4f9ff', 1, 0.9)
  const left = useEased(open ? -1.75 : 0)
  const right = useEased(open ? 1.75 : 0)
  const F = 0.345
  return (
    <group>
      <Box size={[0.74, 0.04, 0.6]} position={[0, 0.02, -0.02]} color={C.ink} shadow={false} />
      {/* body: hollow behind the doors, the drawers' part below */}
      <Box size={[0.74, 0.74, 0.65]} position={[0, 0.41, -0.015]} material={steelPanel} />
      <group position={[0, 0.78, 0]}>
        <Box size={[0.02, 1.12, 0.65]} position={[-0.36, 0.56, -0.015]} material={steelPanel} />
        <Box size={[0.02, 1.12, 0.65]} position={[0.36, 0.56, -0.015]} material={steelPanel} />
        <Box size={[0.74, 0.02, 0.65]} position={[0, 1.11, -0.015]} material={steelPanel} />
        <Box size={[0.7, 1.1, 0.02]} position={[0, 0.55, -0.33]} material={liner} shadow={false} />
        {open &&
          [0.02, 0.34, 0.68].map((y) => (
            <group key={y}>
              <Box size={[0.69, 0.012, 0.5]} position={[0, y, -0.05]} color="#e6eaee" shadow={false} />
              {[-0.24, -0.08, 0.1, 0.25].map((x, i) => (
                <Box key={x} size={[0.09, 0.12 + 0.03 * ((i * 7 + Math.round(y * 10)) % 4), 0.09]} position={[x, y + 0.075 + 0.015 * ((i * 7 + Math.round(y * 10)) % 4), -0.08]} color={['#d9774f', '#7fa46a', '#e8d9a8', '#8fb3c9'][(i + Math.round(y * 5)) % 4]} radius={0.012} shadow={false} />
              ))}
            </group>
          ))}
      </group>
      {/* doors and drawer fronts, dark gaps between them */}
      <group ref={left} position={[-0.37, 0, F - 0.03]}>
        <Box size={[0.365, 1.115, 0.045]} position={[0.1825, 1.338, 0.012]} material={steelPanel} radius={0.01} />
        <Box size={[0.13, 0.22, 0.006]} position={[0.2, 1.46, 0.036]} material={display} shadow={false} />
        <Box size={[0.012, 0.6, 0.03]} position={[0.335, 1.2, 0.05]} color={C.ink} shadow={false} />
      </group>
      <group ref={right} position={[0.37, 0, F - 0.03]}>
        <Box size={[0.365, 1.115, 0.045]} position={[-0.1825, 1.338, 0.012]} material={steelPanel} radius={0.01} />
        <Box size={[0.012, 0.6, 0.03]} position={[-0.335, 1.2, 0.05]} color={C.ink} shadow={false} />
      </group>
      {[0.215, 0.575].map((y) => (
        <group key={y}>
          <Box size={[0.736, 0.35, 0.045]} position={[0, y, F - 0.018]} material={steelPanel} radius={0.01} />
          <Box size={[0.5, 0.012, 0.03]} position={[0, y + 0.13, F + 0.018]} color={C.ink} shadow={false} />
        </group>
      ))}
      {open && <Glow position={[0, 1.35, 0.1]} color="#eef6ff" opacity={v.night ? 0.6 : 0.3} size={0.9} />}
    </group>
  )
}

/** Tall cabinet: plinth height and the plane of the doors (as on the wardrobes) */
const TC_P = 0.1
const TC_F = 0.309

/**
 * Tall kitchen cabinet (60 × 60 cm, 2.2 m high), a column next to the counters. Item.variant: a pantry (two doors over
 * five shelves), an oven column (a built-in oven at waist height with a microwave above it, cabinets below and on top)
 * or a fridge column (a built-in fridge behind its own door, a freezer below, a cabinet on top; lit inside while open).
 * Cabinet color like the kitchen counter (v.opts.body). The doors open like the counter's (compartments in
 * model/containers.ts > interiorOf); the oven glows while its switch or climate entity is on.
 */
export function TallCabinet({ v }: { v: Visual }) {
  const body = v.opts.body ?? C.front
  const door = body
  const type = v.opts.variant === 'oven' || v.opts.variant === 'fridge' ? v.opts.variant : 'pantry'
  const open = (...parts: number[]) => Math.max(...parts.map((i) => partOpen(v, i)))
  const fridgeOpen = type === 'fridge' ? open(1, 2, 3) : 0
  const glass = useLitMaterial('#1b2036', type === 'oven' && v.on, '#ff9a4a', 0.9, 1.6)
  const liner = useLitMaterial('#e9eef5', fridgeOpen > 0.05, '#f4f9ff', 1, 0.9)
  const plinth = <Box size={[0.6, TC_P, 0.52]} position={[0, TC_P / 2, -0.04]} color={C.ink} />
  // Cabinet on top of the oven and fridge columns (1.82 to 2.2 m), compartment k
  const topCabinet = (k: number) => (
    <>
      <Carcass w={0.6} h={0.38} d={0.6} y={1.82} color={body} />
      <SwingDoor w={0.588} h={0.366} at={[0, 2.007, TC_F]} hinge="r" open={partOpen(v, k)} color={door} handle={0.14} />
    </>
  )
  if (type === 'oven')
    return (
      <group>
        {plinth}
        <Carcass w={0.6} h={0.68} d={0.6} y={TC_P} color={body} />
        <SwingDoor w={0.588} h={0.666} at={[0, TC_P + 0.34, TC_F]} hinge="r" open={partOpen(v, 0)} color={door} handle={0.14} />
        {/* solid middle (0.78 to 1.82 m): the oven, its control strip and the microwave above it */}
        <Box size={[0.6, 1.04, 0.6]} position={[0, 1.3, 0]} color={body} />
        <Box size={[0.57, 0.58, 0.014]} position={[0, 1.09, TC_F]} color={C.ink} shadow={false} />
        <Box size={[0.46, 0.3, 0.008]} position={[0, 1.05, TC_F + 0.009]} material={glass} shadow={false} />
        <Box size={[0.4, 0.02, 0.03]} position={[0, 1.28, TC_F + 0.025]} color={C.steel} />
        <Box size={[0.57, 0.07, 0.014]} position={[0, 1.42, TC_F]} color={C.ink} shadow={false} />
        <OvenPanel y={1.42} z={TC_F + 0.008} on={v.on} />
        <Box size={[0.57, 0.3, 0.014]} position={[0, 1.63, TC_F]} color={C.ink} shadow={false} />
        <Box size={[0.36, 0.2, 0.008]} position={[-0.08, 1.63, TC_F + 0.009]} color="#2a3550" shadow={false} />
        <Box size={[0.1, 0.03, 0.008]} position={[0.2, 1.71, TC_F + 0.009]} color="#3a4a6a" shadow={false} />
        {[1.65, 1.61, 1.57].map((y) => (
          <Box key={y} size={[0.08, 0.014, 0.006]} position={[0.2, y, TC_F + 0.009]} color={C.steel} shadow={false} />
        ))}
        {v.on && <Glow position={[0, 1.05, TC_F + 0.15]} color="#ff9a4a" opacity={v.night ? 0.6 : 0.3} size={0.8} />}
        {topCabinet(1)}
      </group>
    )
  if (type === 'fridge')
    return (
      <group>
        {plinth}
        {/* freezer (0.1 to 0.82 m) and fridge (0.83 to 1.81 m), each behind its own door, with a light inner lining */}
        <Carcass w={0.6} h={0.72} d={0.6} y={TC_P} color={body} />
        <Box size={[0.55, 0.68, 0.01]} position={[0, TC_P + 0.36, -0.28]} color="#e9eef5" shadow={false} />
        <SwingDoor w={0.588} h={0.706} at={[0, TC_P + 0.36, TC_F]} hinge="r" open={partOpen(v, 0)} color={door} handle={0.2} />
        <Carcass w={0.6} h={0.98} d={0.6} y={0.83} color={body} shelves={[0.33, 0.66]} />
        <Box size={[0.55, 0.94, 0.01]} position={[0, 1.32, -0.28]} material={liner} shadow={false} />
        <SwingDoor w={0.588} h={0.966} at={[0, 1.32, TC_F]} hinge="r" open={fridgeOpen} color={door} handle={0.3} />
        {fridgeOpen > 0.05 && <Glow position={[0, 1.45, 0.15]} color="#eef6ff" opacity={v.night ? 0.6 : 0.3} size={0.7} />}
        {topCabinet(4)}
      </group>
    )
  return (
    <group>
      {plinth}
      <Carcass w={0.6} h={2.1} d={0.6} y={TC_P} color={body} shelves={[0.42, 0.82, 1.24, 1.64]} />
      <SwingDoor w={0.588} h={1.226} at={[0, TC_P + 0.617, TC_F]} hinge="r" open={open(0, 1, 2)} color={door} handle={0.3} />
      <SwingDoor w={0.588} h={0.846} at={[0, 1.768, TC_F]} hinge="r" open={open(3, 4)} color={door} handle={0.2} />
    </group>
  )
}

/** Touch panel of a built-in oven: a clock and four symbols in its dark glass strip */
export function OvenPanel({ y, z, on }: { y: number; z: number; on: boolean }) {
  const lit = useLitMaterial('#6d7480', on, '#ffd7a8', 1, 1.6)
  return (
    <group position={[0, y, z]}>
      <Box size={[0.09, 0.022, 0.004]} material={lit} shadow={false} />
      {[-0.2, -0.13, 0.13, 0.2].map((x) => (
        <Cyl key={x} r={0.009} h={0.004} position={[x, 0, 0]} rotation={[Math.PI / 2, 0, 0]} material={lit} segments={14} shadow={false} />
      ))}
    </group>
  )
}

/** A cooking zone: a thin ring in the glass, glowing while the hob is on */
function Zone({ x, z, r, on, level }: { x: number; z: number; r: number; on: boolean; level: number }) {
  const lit = useLitMaterial('#5d636d', on, '#ff5a2a', level, 2.4)
  return (
    <mesh position={[x, 0.9035, z]} rotation-x={-Math.PI / 2} material={lit}>
      <ringGeometry args={[r - (on ? 0.05 : 0.006), r, 40]} />
    </mesh>
  )
}

/**
 * Range: an induction hob over a built-in oven and a slim hood on the wall. While the bound plug, power or operation
 * sensor is on, two zones and the oven glow and steam rises from the pot.
 */
export function Stove({ v }: { v: Visual }) {
  const glass = useLitMaterial('#15181d', v.on, '#ff9a4a', 0.9, 1.5)
  const hood = useLitMaterial('#d8d4cb', v.on, '#fff1d8', 1, 1.6)
  // A hood of its own in the plan (rangeHood, bound to the fan) hangs in place of the built-in one
  const ownHood = useLayout((s) => {
    const at = v.at
    const lv = at && (s.layout?.levels.find((l) => l.id === at.level) ?? activeLevel(s))
    return Boolean(lv?.items.some((it) => it.kind === 'rangeHood' && Math.hypot(it.x - at!.x, it.z - at!.z) < 0.6))
  })
  return (
    <group>
      <Box size={[0.74, 0.08, 0.52]} position={[0, 0.04, -0.03]} color={C.ink} shadow={false} />
      <Box size={[0.74, 0.8, 0.59]} position={[0, 0.48, -0.005]} material={steelPanel} />
      <Box size={[0.76, 0.022, 0.62]} position={[0, 0.891, 0]} color={C.screenOff} radius={0.006} />
      <Zone x={-0.18} z={-0.13} r={0.105} on={v.on} level={0.9} />
      <Zone x={0.18} z={0.12} r={0.105} on={v.on} level={0.6} />
      <Zone x={0.18} z={-0.15} r={0.08} on={false} level={0} />
      <Zone x={-0.18} z={0.14} r={0.08} on={false} level={0} />
      {/* pot on the back left zone */}
      <Cyl r={0.085} h={0.11} position={[-0.18, 0.958, -0.13]} material={steelBright} segments={28} />
      <Cyl r={0.088} h={0.008} position={[-0.18, 1.017, -0.13]} material={steelBright} segments={28} shadow={false} />
      <Ball r={0.013} position={[-0.18, 1.03, -0.13]} color={C.ink} detail={2} shadow={false} />
      <group position={[-0.18, 0, -0.13]}>
        <Mist active={v.on} y={1.03} size={0.55} />
      </group>
      {/* oven: control strip, door with its window and handle */}
      <Box size={[0.7, 0.08, 0.014]} position={[0, 0.81, 0.296]} color={C.screenOff} shadow={false} />
      <OvenPanel y={0.81} z={0.305} on={v.on} />
      <Box size={[0.7, 0.54, 0.02]} position={[0, 0.48, 0.297]} color={C.screenOff} shadow={false} />
      <Box size={[0.52, 0.3, 0.006]} position={[0, 0.45, 0.309]} material={glass} shadow={false} />
      <Box size={[0.56, 0.014, 0.014]} position={[0, 0.7, 0.335]} material={steelBright} shadow={false} />
      <Box size={[0.7, 0.09, 0.014]} position={[0, 0.15, 0.296]} material={steelPanel} shadow={false} />
      {/* hood: a slim black chimney with a light underneath */}
      {!ownHood && (
        <>
          <Box size={[0.75, 0.05, 0.46]} position={[0, 1.7, -0.075]} color={C.ink} radius={0.012} />
          <Box size={[0.5, 0.008, 0.2]} position={[0, 1.672, -0.05]} material={hood} shadow={false} />
          <Box size={[0.26, 0.85, 0.24]} position={[0, 2.15, -0.18]} color={C.ink} />
        </>
      )}
      {v.on && <Glow position={[0, 0.45, 0.45]} color="#ff9a4a" opacity={v.night ? 0.5 : 0.22} size={0.8} />}
    </group>
  )
}

/** Sink cabinet: plinth, two-door base cabinet, inset steel bowl and gooseneck faucet (CounterTop). */
export function Sink() {
  return (
    <group>
      <Box size={[1, 0.08, 0.52]} position={[0, 0.04, -0.04]} color={C.ink} />
      <Carcass w={1} h={0.78} d={0.6} y={0.08} color={C.sage} top={false} />
      <Box size={[0.99, 0.026, 0.02]} position={[0, 0.847, 0.297]} color={C.ink} shadow={false} />
      <SwingDoor w={0.495} h={0.74} at={[-0.25, 0.46, 0.309]} hinge="l" open={0} color={C.sage} handle={0} />
      <SwingDoor w={0.495} h={0.74} at={[0.25, 0.46, 0.309]} hinge="r" open={0} color={C.sage} handle={0} />
      <CounterTop len={1.02} color={C.worktop} sinkAt={0} />
    </group>
  )
}

/** Sanitary ware: glossy white */
const ceramic = mat('#f8f7f4', { roughness: 0.16 })

/** Freestanding bathtub: an oval shell with a thin rim, filled, a slim black tap at its end. */
export function Bathtub() {
  const water = useMemo(() => filmMaterial({ tint: '#9fd4dd', size: 0.32, wave: 0.045, net: 0.5, thick: 0.34 }), [])
  useEffect(() => () => water.dispose(), [water])
  return (
    <group>
      <Vessel
        w={1.6}
        d={0.75}
        n={2.7}
        rings={[
          [0.13, 0],
          [0.11, 0.02],
          [0.05, 0.25],
          [0.004, 0.52],
          [0, 0.56],
          [0.008, 0.572],
          [0.022, 0.57],
          [0.032, 0.55],
          [0.07, 0.3],
          [0.13, 0.14],
          [0.2, 0.11],
        ]}
        material={ceramic}
      />
      <mesh geometry={ovalPlane(1.49, 0.64, 2.7)} position-y={0.445} material={water} renderOrder={3} />
      {/* overflow and tap */}
      <Cyl r={0.022} h={0.01} position={[0.735, 0.47, 0]} rotation={[0, 0, Math.PI / 2 - 0.15]} color={C.steel} segments={20} shadow={false} />
      <Cyl r={0.016} h={0.86} position={[-0.6, 0.43, -0.34]} color={C.ink} segments={16} />
      <Cyl r={0.013} h={0.22} position={[-0.6, 0.85, -0.24]} rotation={[Math.PI / 2, 0, 0]} color={C.ink} segments={14} />
      <Cyl r={0.013} h={0.05} position={[-0.6, 0.828, -0.135]} color={C.ink} segments={14} shadow={false} />
      <Box size={[0.012, 0.012, 0.07]} position={[-0.565, 0.8, -0.34]} rotation={[0, Math.PI / 2, 0]} color={C.ink} shadow={false} />
    </group>
  )
}

/** Toilet: a skirted oval bowl with a thin soft-close lid, a slim cistern behind it. Seat at 0.43 m (people.ts). */
export function Toilet() {
  return (
    <group>
      <Box size={[0.38, 0.8, 0.15]} position={[0, 0.4, -0.245]} material={ceramic} radius={0.02} />
      <Cyl r={0.022} h={0.008} position={[0, 0.803, -0.245]} color={C.steel} segments={20} shadow={false} />
      <Vessel
        w={0.36}
        d={0.5}
        n={2.5}
        rings={[
          [0.06, 0],
          [0.055, 0.02],
          [0.03, 0.22],
          [0.004, 0.37],
          [0, 0.395],
          [0.02, 0.4],
          [0.06, 0.38],
          [0.1, 0.27],
        ]}
        position={[0, 0, 0.05]}
        material={ceramic}
      />
      {/* seat, and the lid standing against the cistern */}
      <Vessel w={0.365} d={0.49} n={2.5} rings={[[0.004, 0.402], [0, 0.41], [0.004, 0.42], [0.055, 0.42], [0.062, 0.412], [0.06, 0.402]]} position={[0, 0, 0.055]} material={ceramic} shadow={false} hollow />
      <group position={[0, 0.42, -0.155]} rotation-x={-Math.PI / 2 + 0.1}>
        <Vessel w={0.35} d={0.44} n={2.5} rings={[[0.003, -0.008], [0, 0], [0.003, 0.008]]} position={[0, 0, -0.2]} rotation={[Math.PI, 0, 0]} material={ceramic} shadow={false} />
      </group>
    </group>
  )
}

/** Washbasin: a wall-hung wooden vanity with a drawer, a thin ceramic basin and a tall black tap. Rim at 0.8 m. */
export function Washbasin({ v }: { v: Visual }) {
  return (
    <group>
      <Box size={[0.59, 0.36, 0.42]} position={[0, 0.54, -0.01]} color={v.opts.body ?? OAK} />
      <Box size={[0.575, 0.006, 0.004]} position={[0, 0.54, 0.201]} color={C.ink} shadow={false} />
      <Vessel
        w={0.6}
        d={0.45}
        n={7}
        rings={[
          [0.012, 0.72],
          [0.004, 0.725],
          [0, 0.74],
          [0, 0.79],
          [0.004, 0.8],
          [0.03, 0.8],
          [0.05, 0.785],
          [0.08, 0.735],
          [0.12, 0.728],
        ]}
        material={ceramic}
      />
      <Cyl r={0.018} h={0.004} position={[0, 0.7305, 0]} color={C.steel} segments={20} shadow={false} />
      <Cyl r={0.013} h={0.2} position={[0, 0.9, -0.19]} color={C.ink} segments={16} />
      <Cyl r={0.011} h={0.15} position={[0, 0.985, -0.12]} rotation={[Math.PI / 2 + 0.12, 0, 0]} color={C.ink} segments={14} shadow={false} />
      <Box size={[0.07, 0.01, 0.014]} position={[0.03, 0.93, -0.19]} color={C.ink} shadow={false} />
    </group>
  )
}

export function ShoeCabinet({ v }: { v: Visual }) {
  const open = v.open ?? 0
  const body = v.opts.body ?? C.white
  const door = v.opts.top ?? OAK
  return (
    <group>
      <Carcass w={1} h={0.9} d={0.35} color={body} shelves={[0.44]} />
      <SwingDoor w={0.49} h={0.86} at={[-0.25, 0.45, 0.184]} hinge="l" open={open} color={door} handle={0.16} />
      <SwingDoor w={0.49} h={0.86} at={[0.25, 0.45, 0.184]} hinge="r" open={open} color={door} handle={0.16} />
      <Vessel w={0.15} d={0.15} rings={POT} position={[0.32, 0.9, 0]} scale={[1, 0.62, 1]} color={C.ink} />
      <Leaves g={leafCloud('sprig', [[0, 0.13, 0, 0.13, 0.9]], { n: 90, size: 0.075, colors: [C.leaf, C.leafDark, '#7fae74'], seed: 3 })} position={[0.32, 0.93, 0]} />
    </group>
  )
}

/** Open bookcase: a light frame with books standing in groups, stacked and leaning, and a few objects between them. */
export function Bookshelf({ v }: { v: Visual }) {
  const { books, stacks } = useMemo(() => {
    const r = rng(11)
    const pick = () => BOOK_COLORS[Math.floor(r() * BOOK_COLORS.length)]
    const books: { x: number; y: number; w: number; h: number; d: number; tilt: number; color: string }[] = []
    const stacks: { x: number; y: number; w: number; h: number; d: number; rot: number; color: string }[] = []
    // Each shelf: a row of books on one part, objects (or a lying stack) on the other
    const rows: [number, number, number][] = [
      [0.05, -0.55, 0.12],
      [0.54, -0.18, 0.55],
      [1.04, -0.55, -0.02],
      [1.54, 0.02, 0.55],
    ]
    for (const [base, from, to] of rows) {
      let x = from
      while (x < to - 0.05) {
        const w = 0.022 + r() * 0.03
        const h = 0.22 + r() * 0.13
        const last = x + w * 2.2 > to
        const tilt = last ? -0.16 : 0
        books.push({ x: x + w / 2 + (last ? 0.02 : 0), y: base + h / 2, w, h, d: 0.17 + r() * 0.05, tilt, color: pick() })
        x += w + 0.002
      }
    }
    for (const [x, base, n] of [
      [0.35, 0.05, 3],
      [-0.36, 1.54, 4],
    ] as const) {
      let y = base
      for (let k = 0; k < n; k++) {
        const h = 0.022 + r() * 0.018
        stacks.push({ x, y: y + h / 2, w: 0.24 - k * 0.012, h, d: 0.18, rot: (r() - 0.5) * 0.3, color: pick() })
        y += h
      }
    }
    return { books, stacks }
  }, [])
  const frame = v.opts.body ?? C.white
  const back = v.opts.top ?? OAK
  return (
    <group>
      <Box size={[0.03, 2, 0.35]} position={[-0.61, 1, 0]} color={frame} />
      <Box size={[0.03, 2, 0.35]} position={[0.61, 1, 0]} color={frame} />
      <Box size={[1.25, 0.03, 0.35]} position={[0, 1.985, 0]} color={frame} />
      <Box size={[1.25, 0.05, 0.35]} position={[0, 0.025, 0]} color={frame} />
      <Box size={[1.2, 1.94, 0.014]} position={[0, 1.01, -0.165]} color={back} shadow={false} />
      {[0.525, 1.025, 1.525].map((y) => (
        <Box key={y} size={[1.2, 0.028, 0.33]} position={[0, y, 0]} color={frame} />
      ))}
      {books.map((b, i) => (
        <Box key={i} size={[b.w, b.h, b.d]} position={[b.x, b.y, -0.02]} rotation={[0, 0, b.tilt]} color={b.color} shadow={false} />
      ))}
      {stacks.map((b, i) => (
        <Box key={i} size={[b.w, b.h, b.d]} position={[b.x, b.y, 0]} rotation={[0, b.rot, 0]} color={b.color} shadow={false} />
      ))}
      {/* objects: a trailing plant, a vase, a storage box, a framed picture */}
      <Vessel w={0.14} d={0.14} rings={POT} position={[-0.42, 0.54, 0]} scale={[1, 0.5, 1]} color={C.white} />
      <Leaves g={leafCloud('sprig', [[0, 0.13, 0, 0.13, 0.9]], { n: 90, size: 0.075, colors: [C.leaf, C.leafDark, '#7fae74'], seed: 3 })} position={[-0.42, 0.56, 0.02]} scale={0.8} shadow={false} />
      <Vessel w={0.13} d={0.13} rings={VASE} position={[0.16, 1.04, 0]} color={C.terracotta} />
      <Box size={[0.26, 0.2, 0.24]} position={[0.42, 1.14, 0]} color={C.linen} radius={0.014} shadow={false} />
      <Box size={[0.1, 0.014, 0.008]} position={[0.42, 1.18, 0.121]} color={C.ink} shadow={false} />
      <Box size={[0.14, 0.18, 0.012]} position={[-0.1, 1.635, -0.05]} rotation={[-0.16, 0, 0]} color={C.ink} shadow={false} />
      <Box size={[0.11, 0.15, 0.004]} position={[-0.1, 1.635, -0.043]} rotation={[-0.16, 0, 0]} color={C.sage} shadow={false} />
    </group>
  )
}

/** Planter and vase profiles (kit/vessel.tsx): [inset, height] rings */
const POT: [number, number][] = [
  [0.022, 0],
  [0.016, 0.006],
  [0.002, 0.2],
  [0, 0.215],
  [0.004, 0.22],
  [0.013, 0.218],
  [0.016, 0.2],
  [0.018, 0.17],
]
const VASE: [number, number][] = [
  [0.03, 0],
  [0.024, 0.006],
  [0.002, 0.06],
  [0, 0.085],
  [0.012, 0.14],
  [0.042, 0.19],
  [0.044, 0.215],
  [0.04, 0.225],
  [0.048, 0.225],
  [0.052, 0.2],
]

/** Indoor tree (a fiddle-leaf fig): a slender trunk with large leaves around it, in a tall white planter. */
export function Plant() {
  const crown = bladeLeaves('fig', (r) =>
    Array.from({ length: 34 }, (_, i) => {
      const t = i / 33
      const yaw = i * 2.39996 + (r() - 0.5) * 0.5
      const y = 0.72 + t * 0.62
      const stem = 0.035 * (1 - t)
      return {
        at: [Math.cos(yaw) * stem, y, Math.sin(yaw) * stem] as [number, number, number],
        yaw,
        pitch: 0.15 + t * 0.95 + (r() - 0.5) * 0.25,
        l: 0.3 - 0.1 * t + r() * 0.05,
        w: 0.16 - 0.04 * t + r() * 0.03,
        bend: 0.75 + r() * 0.35,
        belly: 0.6,
        stalk: 0.045,
        color: [C.leaf, C.leafDark, '#5d8f58', '#7bab6d'][Math.floor(r() * 4)],
      }
    }),
  )
  return (
    <group>
      <Vessel w={0.36} d={0.36} rings={POT} scale={[1, 1.9, 1]} color={C.white} />
      <Cyl r={0.155} h={0.02} position={[0, 0.36, 0]} color="#4b3a2f" segments={28} shadow={false} />
      <Cyl r={0.017} rTop={0.012} h={0.72} position={[0, 0.7, 0]} color={C.kraftDark} segments={10} />
      <Leaves g={crown} />
    </group>
  )
}

/**
 * TV unit: adjustable length (Item.len, 0.8-3.2 m), number of doors follows the length (one per ~90 cm).
 * Surface at 0.5 m (rules.ts > SURFACE_Y): holds a TV, console, lamp or pot. Door and body colors are selectable.
 */
export function TvUnit({ v }: { v: Visual }) {
  const L = v.opts.len ?? 1.8
  const D = 0.42
  const H = 0.48
  const n = Math.max(2, Math.round(L / 0.9))
  const gap = 0.02
  const doorW = (L - 0.04 - (n - 1) * gap) / n
  const body = v.opts.body ?? WALNUT
  const door = v.opts.top ?? C.front
  const open = v.open ?? 0
  return (
    <group>
      <Carcass w={L} h={H} d={D} y={0.01} color={body} />
      {Array.from({ length: n }, (_, i) => (
        <SwingDoor key={i} w={doorW} h={H - 0.03} at={[-L / 2 + 0.02 + doorW / 2 + i * (doorW + gap), 0.01 + H / 2, D / 2 + 0.009]} hinge={i % 2 ? 'r' : 'l'} open={open} color={door} handle={0.1} />
      ))}
      {[-1, 1].map((sx) => (
        <Box key={sx} size={[0.05, 0.02, D - 0.1]} position={[sx * (L / 2 - 0.12), 0.01, 0]} color={C.ink} shadow={false} />
      ))}
    </group>
  )
}

/**
 * Gaming chair: five-star base with casters, gas lift, racing seat (side bolsters), slightly reclined high back (wings,
 * center stripe), head and lumbar pillows, armrests. Front faces +z (towards the desk). Body color Item.body, stripe color
 * Item.top (bright colors). Fits under a desk (rules.ts > TUCKS).
 */
export function GamingChair({ v }: { v: Visual }) {
  const body = v.opts.body ?? C.ink
  const accent = v.opts.top ?? '#e2564b'
  const legs = [0, 1, 2, 3, 4].map((i) => (i * Math.PI * 2) / 5)
  return (
    <group>
      {/* five-star base and casters */}
      {legs.map((a) => (
        <group key={a} rotation-y={a}>
          <Box size={[0.05, 0.035, 0.3]} position={[0, 0.07, 0.15]} color={C.ink} shadow={false} />
          <Ball r={0.028} position={[0, 0.03, 0.29]} color={C.inkSoft} detail={1} shadow={false} />
        </group>
      ))}
      <Cyl r={0.045} h={0.06} position={[0, 0.09, 0]} color={C.ink} segments={14} shadow={false} />
      <Cyl r={0.026} h={0.28} position={[0, 0.24, 0]} color={C.steel} segments={12} />
      <Box size={[0.24, 0.04, 0.24]} position={[0, 0.39, 0]} color={C.ink} shadow={false} />
      {/* seat and side bolsters */}
      <Box size={[0.54, 0.09, 0.52]} position={[0, 0.455, 0.02]} color={body} radius={0.035} />
      {[-1, 1].map((sx) => (
        <Box key={sx} size={[0.07, 0.06, 0.48]} position={[sx * 0.245, 0.51, 0.02]} color={accent} radius={0.02} shadow={false} />
      ))}
      {/* armrests */}
      {[-1, 1].map((sx) => (
        <group key={sx} position={[sx * 0.31, 0, -0.02]}>
          <Box size={[0.04, 0.22, 0.05]} position={[0, 0.6, 0]} color={C.ink} shadow={false} />
          <Box size={[0.08, 0.035, 0.26]} position={[0, 0.725, 0.02]} color={C.ink} radius={0.012} />
        </group>
      ))}
      {/* backrest: slightly reclined */}
      <group position={[0, 0.5, -0.25]} rotation-x={-0.12}>
        <Box size={[0.5, 0.88, 0.1]} position={[0, 0.46, 0]} color={body} radius={0.04} />
        {[-1, 1].map((sx) => (
          <Box key={sx} size={[0.07, 0.62, 0.13]} position={[sx * 0.245, 0.36, 0.02]} color={accent} radius={0.025} shadow={false} />
        ))}
        <Box size={[0.07, 0.58, 0.102]} position={[0, 0.4, 0.004]} color={accent} shadow={false} />
        {/* head and lumbar pillows */}
        <Box size={[0.26, 0.12, 0.07]} position={[0, 0.78, 0.075]} color={C.ink} radius={0.03} shadow={false} />
        <Box size={[0.3, 0.13, 0.07]} position={[0, 0.2, 0.075]} color={C.ink} radius={0.03} shadow={false} />
      </group>
    </group>
  )
}
