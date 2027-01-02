import { type ThreeElements, useFrame, useThree } from '@react-three/fiber'
import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { DRAWER_SLIDE } from '@/model/containers'
import type { Kitchen } from '@/model/types'
import { markShadows } from '../frame'
import { Glow, useEased, useLitMaterial } from './effects'
import { clearGlass } from './glass'
import { C, finishOf, shadeOf } from './palette'
import { Box, Cyl, mat, ring, rng, Shape } from './primitives'
import type { Visual } from './visual'

/*
 * Cabinets: what furniture with doors and drawers (kit/furniture.tsx) and kitchens (kit/kitchen.tsx) are built from.
 * It holds items inside (every part that opens; compartments in model/containers.ts > interiorOf). The carcass is hollow
 * (sides, bottom, top, back, shelves); doors swing on their hinges, drawers slide out (Visual.open; for drawers only those
 * with items inside, all of them if none). Closed, it looks like a solid cabinet.
 */

const shades = new Map<string, string>()
/** A color k times as light */
export const shade = (hex: string, k: number) => {
  const key = `${hex}${k}`
  let out = shades.get(key)
  if (!out) {
    out = `#${new THREE.Color(shadeOf(hex)).multiplyScalar(k).getHexString()}`
    shades.set(key, out)
  }
  return out
}
/** Thickness of the boards */
export const T = 0.018

/** Brushed steel of the large appliances */
export const steelPanel = mat('#a9adb2', { roughness: 0.38, metalness: 0.55 })
// Little metalness: the studio light is dim by day, polished steel would turn dark
export const steelBright = mat('#dfe3ea', { roughness: 0.28, metalness: 0.25 })
/** Dark glass of ovens and hobs */
export const BLACK = mat('#15171b', { roughness: 0.1, metalness: 0.1 })

/**
 * Hollow carcass, open at the front; shelves (heights from the carcass bottom). top false: the countertop covers it (room for the sink bowl).
 * flush: no rounded edges, for cabinets that stand next to each other (a groove between them would flicker from afar)
 */
export function Carcass({ w, h, d, y = 0, z = 0, color, shelves = [], top = true, flush = false }: { w: number; h: number; d: number; y?: number; z?: number; color: string; shelves?: number[]; top?: boolean; flush?: boolean }) {
  const inner = shade(color, 0.9)
  return (
    <group position={[0, y, z]}>
      <Box sharp={flush} size={[T, h, d]} position={[-w / 2 + T / 2, h / 2, 0]} color={color} />
      <Box sharp={flush} size={[T, h, d]} position={[w / 2 - T / 2, h / 2, 0]} color={color} />
      <Box sharp={flush} size={[w, T, d]} position={[0, T / 2, 0]} color={color} />
      {top && <Box sharp={flush} size={[w, T, d]} position={[0, h - T / 2, 0]} color={color} />}
      <Box size={[w - 2 * T, h - 2 * T, 0.012]} position={[0, h / 2, -d / 2 + 0.006]} color={inner} shadow={false} />
      {shelves.map((sy) => (
        <Box key={sy} size={[w - 2 * T, T, d - 0.03]} position={[0, sy, -0.01]} color={color} />
      ))}
    </group>
  )
}

/** Stays true for a moment after something was last so: a door takes its time to close */
export function useLinger(now: boolean, ms = 1000) {
  const [late, setLate] = useState(now)
  if (now && !late) setLate(true)
  useEffect(() => {
    if (now || !late) return
    const id = setTimeout(() => setLate(false), ms)
    return () => clearTimeout(id)
  }, [now, late, ms])
  return now || late
}

/**
 * Body of a kitchen cabinet. While its doors are shut it is one solid block: nobody sees the inside, and its shelves do not come
 * through its side as thin lines from afar. Hollow, with its shelves, while one of them is open.
 */
export function Body({ open, ...c }: Omit<Parameters<typeof Carcass>[0], 'flush'> & { open: boolean }) {
  const hollow = useLinger(open)
  if (hollow) return <Carcass flush {...c} />
  return <Box sharp size={[c.w, c.h, c.d - 0.002]} position={[0, (c.y ?? 0) + c.h / 2, (c.z ?? 0) - 0.001]} color={c.color} />
}

/** Hinged door: swings about 100° on the hinge edge; handle on the free edge */
export function SwingDoor({ w, h, at, hinge, open, color, handle = 0.3 }: { w: number; h: number; at: [number, number, number]; hinge: 'l' | 'r'; open: number; color: string; handle?: number }) {
  const s = hinge === 'l' ? 1 : -1
  const ref = useEased(open * -s * 1.8)
  return (
    <group ref={ref} position={[at[0] - (s * w) / 2, at[1], at[2]]}>
      <Box size={[w, h, T]} position={[(s * w) / 2, 0, 0]} color={color} shadow={false} />
      {handle > 0 && <Box size={[0.012, Math.min(handle, h * 0.5), 0.018]} position={[s * (w - 0.04), h * 0.06, 0.018]} color={C.ink} shadow={false} />}
    </group>
  )
}

/** Slides forward (z) to where it should be */
export function Slide({ to, children, ...g }: Omit<ThreeElements['group'], 'ref'> & { to: number; children: ReactNode }) {
  const ref = useRef<THREE.Group>(null)
  const invalidate = useThree((st) => st.invalidate)
  useEffect(() => invalidate(), [to, invalidate])
  useFrame((state, dt) => {
    const o = ref.current
    if (!o) return
    const dz = to - o.position.z
    if (Math.abs(dz) < 0.0005) return
    o.position.z += dz * Math.min(1, dt * 6)
    markShadows(1)
    state.invalidate()
  })
  return (
    <group {...g}>
      <group ref={ref}>{children}</group>
    </group>
  )
}

/** The box behind a drawer's front: bottom, sides and back, open at the top (its front stands at d / 2) */
function DrawerBox({ w, h, d, color }: { w: number; h: number; d: number; color: string }) {
  const inner = shade(color, 0.92)
  return (
    <>
      <Box size={[w - 0.04, 0.012, d - 0.03]} position={[0, -h / 2 + 0.02, 0]} color={inner} shadow={false} />
      <Box size={[0.012, h - 0.04, d - 0.03]} position={[-w / 2 + 0.026, -0.01, 0]} color={inner} shadow={false} />
      <Box size={[0.012, h - 0.04, d - 0.03]} position={[w / 2 - 0.026, -0.01, 0]} color={inner} shadow={false} />
      <Box size={[w - 0.04, h - 0.04, 0.012]} position={[0, -0.01, -d / 2 + 0.03]} color={inner} shadow={false} />
    </>
  )
}

/** Sliding drawer: front, sides, back and bottom (open top); slides DRAWER_SLIDE forward when open */
export function Drawer({ w, h, d, at, open, color }: { w: number; h: number; d: number; at: [number, number, number]; open: number; color: string }) {
  return (
    <Slide to={open * DRAWER_SLIDE} position={at}>
      <Box size={[w, h, T]} position={[0, 0, d / 2]} color={color} shadow={false} />
      <Box size={[Math.min(0.3, w * 0.36), 0.01, 0.016]} position={[0, h * 0.24, d / 2 + 0.014]} color={C.ink} shadow={false} />
      <DrawerBox w={w} h={h} d={d} color={color} />
    </Slide>
  )
}

/** Is compartment i open: while the cabinet is open, the compartments that hold items (all of them if none do) */
export const partOpen = (v: Visual, i: number) => (v.open ? (!v.openParts?.length || v.openParts.includes(i) ? v.open : 0) : 0)

/* ---------- fronts of a kitchen ---------- */

export interface FrontLook {
  /** Kitchen.front: flat without handles, the same glossy, with bar handles, framed */
  style: NonNullable<Kitchen['front']>
  metal: THREE.MeshStandardMaterial
}
const METALS: Record<NonNullable<Kitchen['metal']>, THREE.MeshStandardMaterial> = { black: mat('#26282c'), steel: steelBright, brass: mat('#b59a56') }
/** The metal of handles and edges; black when nothing is chosen */
export const metalOf = (k?: Kitchen, def: NonNullable<Kitchen['metal']> = 'black') => METALS[k?.metal ?? def]
export const frontLook = (k?: Kitchen): FrontLook => ({ style: k?.front ?? 'flat', metal: metalOf(k) })
/** Fronts without handles leave a dark channel to reach into */
export const handleless = (look: FrontLook) => look.style === 'flat' || look.style === 'gloss'

/** Where the handle sits: along the top or bottom edge (drawers, flaps), or upright at the left or right one, near the top or the bottom */
export type Grip = 'top' | 'bottom' | 'leftTop' | 'rightTop' | 'leftBottom' | 'rightBottom' | 'none'

/**
 * Gap between two fronts (m). In the scene there is none: they touch and the joint is painted on them (surface.ts > FINISH.front), which
 * stays calm from afar. Where nothing is drawn in batches (pictures of the cards, the ghost) there is a real one.
 */
export const GapCtx = createContext(0)
const frontMat = (color: string, gloss: boolean) => mat(color, { finish: finishOf(color) === 'wood' ? 'woodFront' : 'front', ...(gloss ? { roughness: 0.12 } : {}) })

/** One front, its middle at the origin, its face towards +z; w and h: its place, up to the next front */
export function Front({ w: fw, h: fh, color, look, grip = 'none' }: { w: number; h: number; color: string; look: FrontLook; grip?: Grip }) {
  const gap = useContext(GapCtx)
  const [w, h] = [fw - gap, fh - gap]
  const framed = look.style === 'shaker'
  const m = frontMat(color, look.style === 'gloss')
  const f = Math.min(0.062, h * 0.27, w * 0.2)
  const upright = grip !== 'top' && grip !== 'bottom'
  const len = upright ? Math.min(0.16, h * 0.4) : Math.min(0.28, w * 0.5)
  const in0 = framed ? f / 2 : 0.04
  const at: [number, number] = upright
    ? [(grip.startsWith('left') ? -1 : 1) * (w / 2 - in0), (grip.endsWith('Bottom') ? -1 : 1) * (h / 2 - in0 - len / 2)]
    : [0, (grip === 'bottom' ? -1 : 1) * (h / 2 - in0)]
  return (
    <>
      <Box sharp size={[w, h, framed ? 0.012 : T]} position={[0, 0, framed ? -0.003 : 0]} material={m} shadow={false} />
      {framed && (
        <>
          {[-1, 1].map((s) => (
            <Box sharp key={`h${s}`} size={[w, f, 0.02]} position={[0, s * (h / 2 - f / 2), 0.001]} material={m} shadow={false} />
          ))}
          {[-1, 1].map((s) => (
            <Box sharp key={`v${s}`} size={[f, h - 2 * f, 0.02]} position={[s * (w / 2 - f / 2), 0, 0.001]} material={m} shadow={false} />
          ))}
        </>
      )}
      {grip !== 'none' && !handleless(look) && (
        <group position={[at[0], at[1], 0.01]}>
          <Box size={upright ? [0.012, len, 0.012] : [len, 0.012, 0.012]} position={[0, 0, 0.028]} material={look.metal} radius={0.004} shadow={false} />
          {[-1, 1].map((s) => (
            <Box key={s} size={[0.01, 0.01, 0.026]} position={upright ? [0, s * (len / 2 - 0.02), 0.012] : [s * (len / 2 - 0.02), 0, 0.012]} material={look.metal} shadow={false} />
          ))}
        </group>
      )}
    </>
  )
}

/** A kitchen door on its hinges; the handle at its free edge, above for base cabinets and below for wall cabinets */
export function FrontDoor({ w, h, at, hinge, open, color, look, low = false }: { w: number; h: number; at: [number, number, number]; hinge: 'l' | 'r'; open: number; color: string; look: FrontLook; low?: boolean }) {
  const s = hinge === 'l' ? 1 : -1
  const ref = useEased(open * -s * 1.8)
  return (
    <group ref={ref} position={[at[0] - (s * w) / 2, at[1], at[2]]}>
      <group position-x={(s * w) / 2}>
        <Front w={w} h={h} color={color} look={look} grip={`${s > 0 ? 'right' : 'left'}${low ? 'Bottom' : 'Top'}`} />
      </group>
    </group>
  )
}

/** A kitchen drawer: its front from y0 to y1, the box behind it d deep */
export function FrontDrawer({ x, w, y0, y1, z, d = 0.5, open, color, look, children }: { x: number; w: number; y0: number; y1: number; z: number; d?: number; open: number; color: string; look: FrontLook; children?: ReactNode }) {
  const h = y1 - y0
  // Shut, only its front is there to see
  const shown = useLinger(open > 0)
  return (
    <Slide to={open * DRAWER_SLIDE} position={[x, (y0 + y1) / 2, z]}>
      <Front w={w} h={h} color={color} look={look} grip="top" />
      {shown && (
        <>
          <group position-z={-d / 2}>
            <DrawerBox w={w - 0.03} h={Math.min(h - 0.03, 0.2)} d={d} color={color} />
          </group>
          {children}
        </>
      )}
    </Slide>
  )
}

/** Glass of cabinet doors */
const cabinetGlass = clearGlass('#dbe6ea', 0.14, 0.55)

/** A glass door in a thin frame */
export function GlassDoor({ w, h, at, hinge, open, look, low = false, smoked = false }: { w: number; h: number; at: [number, number, number]; hinge: 'l' | 'r'; open: number; look: FrontLook; low?: boolean; smoked?: boolean }) {
  const s = hinge === 'l' ? 1 : -1
  const ref = useEased(open * -s * 1.8)
  const f = 0.022
  return (
    <group ref={ref} position={[at[0] - (s * w) / 2, at[1], at[2]]}>
      <group position-x={(s * w) / 2}>
        {[-1, 1].map((k) => (
          <Box key={`h${k}`} size={[w, f, T]} position={[0, k * (h / 2 - f / 2), 0]} material={look.metal} shadow={false} />
        ))}
        {[-1, 1].map((k) => (
          <Box key={`v${k}`} size={[f, h - 2 * f, T]} position={[k * (w / 2 - f / 2), 0, 0]} material={look.metal} shadow={false} />
        ))}
        <mesh material={smoked ? smokedGlass : cabinetGlass}>
          <planeGeometry args={[w - 2 * f, h - 2 * f]} />
        </mesh>
        <Box size={[0.012, Math.min(0.16, h * 0.3), 0.02]} position={[s * (w / 2 - f / 2), (low ? -1 : 1) * h * 0.2, 0.018]} material={look.metal} shadow={false} />
      </group>
    </group>
  )
}
const smokedGlass = clearGlass('#8fa0ac', 0.2, 0.6)

/* ---------- what stands on a shelf ---------- */

const GLASSWARE = mat('#dfeaed', { roughness: 0.08 })
const CHINA = [C.white, '#e9e2d6', '#9fb0ae', '#c98a6b', '#5f7486']

/** Plates, bowls, cups, glasses, jars and books next to each other until the shelf is full: the same ones every time (seed) */
export function Dishes({ w, h, d, seed, at }: { w: number; h: number; d: number; seed: number; at: [number, number, number] }) {
  const things = useMemo(() => {
    const r = rng(seed * 7919 + 17)
    r()
    const out: { kind: number; x: number; w: number; tone: string; k: number }[] = []
    let x = -w / 2 + 0.02
    for (let n = 0; n < 12; n++) {
      const kind = Math.floor(r() * 6)
      const size = [0.21, 0.15, 0.17, 0.17, 0.1, 0.13][kind]
      if (x + size > w / 2 - 0.01) {
        if (x + 0.1 > w / 2 - 0.01) break
        out.push({ kind: 4, x: x + 0.05, w: 0.1, tone: CHINA[n % CHINA.length], k: r() })
        break
      }
      out.push({ kind, x: x + size / 2, w: size, tone: CHINA[Math.floor(r() * CHINA.length)], k: r() })
      x += size + 0.02 + r() * 0.04
    }
    return out
  }, [w, seed])
  const tall = Math.min(1, h / 0.24)
  return (
    <group position={at}>
      {things.map(({ kind, x, tone, k }, i) => {
        const z = (k - 0.5) * Math.max(0, d - 0.24)
        if (kind === 0)
          return (
            <group key={i} position={[x, 0, z]}>
              <Cyl r={0.055} rTop={Math.min(0.1, d / 2 - 0.02)} h={0.035 + 0.03 * k} position={[0, 0.018 + 0.015 * k, 0]} color={tone} segments={28} shadow={false} />
              <Cyl r={Math.min(0.1, d / 2 - 0.02)} h={0.006} position={[0, 0.04 + 0.03 * k, 0]} color={C.white} segments={28} shadow={false} />
            </group>
          )
        if (kind === 1)
          return (
            <group key={i} position={[x, 0, z]}>
              {[0, 1, 2].map((n) => (
                <Cyl key={n} r={0.032} rTop={0.068} h={0.05} position={[0, 0.026 + n * 0.018, 0]} color={n === 1 ? C.white : tone} segments={24} shadow={false} />
              ))}
            </group>
          )
        if (kind === 2)
          return (
            <group key={i} position={[x, 0, z]}>
              {[-0.042, 0.042].map((dx, n) => (
                <group key={dx} position={[dx, 0, n ? 0.02 : -0.02]}>
                  <Cyl r={0.032} rTop={0.036} h={0.08} position={[0, 0.04, 0]} color={n ? C.white : tone} segments={20} shadow={false} />
                  <Shape g={ring(0.02, 0.005, 16, 6)} position={[0.04, 0.042, 0]} color={n ? C.white : tone} shadow={false} />
                </group>
              ))}
            </group>
          )
        if (kind === 3)
          return (
            <group key={i} position={[x, 0, z]}>
              {[-0.055, 0, 0.055].map((dx, n) => (
                <Cyl key={dx} r={0.022} rTop={0.027} h={0.11 * tall} position={[dx, 0.055 * tall, n % 2 ? 0.035 : -0.02]} material={GLASSWARE} segments={18} shadow={false} />
              ))}
            </group>
          )
        if (kind === 4)
          return (
            <group key={i} position={[x, 0, z]}>
              <Cyl r={0.04} h={0.12 * tall} position={[0, 0.06 * tall, 0]} color={k > 0.5 ? '#d9b98a' : '#b9c2a6'} segments={22} shadow={false} />
              <Cyl r={0.042} h={0.018} position={[0, 0.129 * tall, 0]} color={C.oak} segments={22} shadow={false} />
            </group>
          )
        return (
          <group key={i} position={[x, 0, z]}>
            {[0.036, 0.026, 0.042].map((t, n) => (
              <Box key={n} size={[t, (0.19 + 0.02 * ((n * 7) % 3)) * tall, Math.min(0.16, d - 0.03)]} position={[-0.045 + n * 0.04, ((0.19 + 0.02 * ((n * 7) % 3)) * tall) / 2, 0]} color={[tone, C.linen, C.sage][n]} shadow={false} />
            ))}
          </group>
        )
      })}
    </group>
  )
}

const BOTTLES = ['#2c3b2a', '#4a1c27', '#26332b', '#6b5a2c']
/** A bottle lying with its neck towards the front */
export function Bottle({ at, n }: { at: [number, number, number]; n: number }) {
  const color = BOTTLES[n % BOTTLES.length]
  return (
    <group position={at} rotation-x={Math.PI / 2}>
      <Cyl r={0.036} h={0.2} position={[0, -0.05, 0]} color={color} segments={16} shadow={false} />
      <Cyl r={0.034} rTop={0.013} h={0.05} position={[0, 0.075, 0]} color={color} segments={16} shadow={false} />
      <Cyl r={0.014} h={0.06} position={[0, 0.125, 0]} color={n % 3 ? '#8c2f39' : '#c8a552'} segments={12} shadow={false} />
    </group>
  )
}

/* ---------- built-in machines ---------- */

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

/** A built-in oven, its front at z and h high from y up: a strip with its clock, the door with its window (down when its contact says so) */
export function BuiltInOven({ y, h = 0.6, w = 0.594, z, on, open, night, metal = steelBright }: { y: number; h?: number; w?: number; z: number; on: boolean; open: boolean; night: boolean; metal?: THREE.Material }) {
  const glass = useLitMaterial('#22262d', on, '#ff9a4a', 0.9, 1.3)
  const door = useEased(open ? 1.5 : 0, 5, 'x')
  const strip = 0.09
  const dh = h - strip - 0.012
  return (
    <group position={[0, y, z]}>
      <Box size={[w - 0.02, h - 0.02, 0.02]} position={[0, h / 2, -0.012]} color="#2a2d33" shadow={false} />
      {open && [0.14, 0.27].map((k) => <Box key={k} size={[0.46, 0.006, 0.3]} position={[0, k, -0.05]} color="#8d9197" shadow={false} />)}
      <group ref={door} position={[0, 0.004, 0]}>
        <Box size={[w, dh, 0.026]} position={[0, dh / 2, 0.005]} material={BLACK} radius={0.004} />
        <Box size={[w * 0.74, dh * 0.52, 0.004]} position={[0, dh * 0.42, 0.019]} material={glass} shadow={false} />
        <Box size={[w * 0.78, 0.014, 0.016]} position={[0, dh - 0.055, 0.05]} material={metal} radius={0.005} />
        {[-0.34, 0.34].map((k) => (
          <Box key={k} size={[0.012, 0.012, 0.034]} position={[w * k, dh - 0.055, 0.032]} material={metal} shadow={false} />
        ))}
      </group>
      <Box size={[w, strip, 0.026]} position={[0, h - strip / 2, 0.005]} material={BLACK} radius={0.004} shadow={false} />
      <OvenPanel y={h - strip / 2} z={0.0195} on={on} />
      {on && <Glow position={[0, h * 0.4, 0.12]} color="#ff9a4a" opacity={night ? 0.55 : 0.22} size={0.8} />}
    </group>
  )
}

/** The two racks of an open dishwasher */
export function DishRacks({ w = 0.54, d = 0.48 }: { w?: number; d?: number }) {
  return [0.24, 0.52].map((y, r) => (
    <group key={y} position={[0, y, 0.02]}>
      <Box size={[w, 0.006, d]} color="#8d9197" shadow={false} />
      {Array.from({ length: 7 }, (_, i) => (
        <Cyl key={i} r={r ? 0.035 : 0.1} h={r ? 0.09 : 0.008} position={[-0.21 + i * 0.07, r ? 0.05 : 0.1, 0.04]} rotation={r ? [0, 0, 0] : [0, 0, Math.PI / 2 - 0.15]} color={i % 3 === 1 && r ? '#9fc3d3' : C.white} segments={20} shadow={false} />
      ))}
    </group>
  ))
}
