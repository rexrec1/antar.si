import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { treeScale } from '@/model/catalog'
import { WALL_H } from '@/model/geometry'
import type { Phase } from '@/model/seasons'
import { twigs } from './branches'
import { Glow, useAmbient } from './effects'
import { Leaves, limbs, plant, type Pen, type Puff } from './foliage'
import { usePhase } from './garden'
import { C } from './palette'
import { Ball, Box, Cyl, lathe, mat, rng, Shape, shape, tube } from './primitives'
import { lit } from './surface'
import { bark, BARK_DARK, DEEP, GREENS, Wood } from './trees'
import { Vessel } from './vessel'
import type { Visual } from './visual'

/*
 * Plants: bushes and hedges, flower beds, planters; houseplants, vases, the Christmas tree (trees: trees.tsx). Leaves come
 * from kit/foliage.tsx (one geometry per plant, vertex colors), pots and trunks are plain kit shapes. Every plant is seeded:
 * the same on every load. What grows outside goes by the time of the year (useGarden.ts). Origin at the center of the base.
 */

type P = { v: Visual }
type V3 = [number, number, number]

const SOIL = '#4b3a2f'

/* ---------- bushes, flowers ---------- */

const BLOSSOMS = ['#e88aa8', '#f3c1cf', '#f6f1ea', '#d95f4e', '#e9b13f', '#a78bc9']

/** Clipped boxwood hedge L long, 2H high, 2D deep: leaves over a dark box (once per size) */
const hedge = (L: number, H = 0.51, D = 0.25) =>
  plant(`hedge-${L.toFixed(2)}-${H}-${D}`, (p) => {
    const x = L / 2 - 0.03
    const dark = new THREE.Color('#2f4f33')
    const quad = (a: V3, b: V3, c: V3, d: V3, n: V3) => {
      const nn = new THREE.Vector3(...n)
      p.tri([a, b, c], [nn, nn, nn], [dark, dark, dark])
      p.tri([a, c, d], [nn, nn, nn], [dark, dark, dark])
    }
    const [X, Y, Z] = [x - 0.03, 2 * H - 0.03, D - 0.03]
    for (const s of [-1, 1]) {
      quad([-X, 0.02, s * Z], [X, 0.02, s * Z], [X, Y, s * Z], [-X, Y, s * Z], [0, 0, s])
      quad([s * X, 0.02, -Z], [s * X, 0.02, Z], [s * X, Y, Z], [s * X, Y, -Z], [s, 0, 0])
    }
    quad([-X, Y, -Z], [X, Y, -Z], [X, Y, Z], [-X, Y, Z], [0, 1, 0])
    const o = { per: 300, size: 0.085, slim: 0.42, colors: ['#4f8450', '#5d925b', '#43754a', '#6a9f64'] }
    p.sheet([0, 2 * H, 0], [0, 0, D], [x, 0, 0], { ...o, shade: 1.12 })
    for (const s of [-1, 1]) {
      p.sheet([0, H, s * D], [s * x, 0, 0], [0, H, 0], o)
      p.sheet([s * x, H, 0], [0, H, 0], [0, 0, s * D], o)
    }
  })

/** A flowering shrub: in blossom from spring to September, reddish with berries in autumn, green with red berries in winter */
const BUSHES: Partial<Record<Phase, { leaves: string[]; blossoms?: number; berries?: number }>> = {
  winter: { leaves: ['#46694a', '#527a52', '#3f6043', '#5d8458'], berries: 46 },
  buds: { leaves: ['#5f8a53', '#7ba35f', '#527d4d', '#8bb068'], blossoms: 7 },
  bloom: { leaves: ['#6aa457', '#82b965', '#5b954f', '#93c670'], blossoms: 34 },
  late: { leaves: GREENS, blossoms: 9 },
  autumn: { leaves: ['#a8553a', '#8f7a3e', '#b96f3a', '#7d8a45', '#c0623c'], berries: 40 },
  fall: { leaves: ['#7f4b38', '#6f6a3c', '#94573a', '#5f7443'], berries: 46 },
}
const roundBush = (phase: Phase | null) =>
  plant(phase && BUSHES[phase] ? `bush-${phase}` : 'bush', (p) => {
    const { leaves, blossoms = 0, berries = 0 } = (phase && BUSHES[phase]) || { leaves: GREENS, blossoms: 22 }
    const puffs: Puff[] = [[-0.2, 0.32, 0.02, 0.29], [0.2, 0.3, -0.03, 0.29], [0, 0.42, 0.02, 0.33], [-0.08, 0.6, 0.02, 0.23], [0.13, 0.56, -0.05, 0.22], [0.02, 0.28, 0.2, 0.22]]
    p.cloud(puffs, { n: 640, size: 0.11, slim: 0.36, colors: leaves })
    for (let i = 0; i < blossoms + berries; i++) {
      const [x, y, z, r] = puffs[i % puffs.length]
      const a = p.r() * Math.PI * 2
      const e = 0.15 + p.r() * 1.2
      const d: V3 = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)]
      const at: V3 = [x + d[0] * r * 1.06, y + d[1] * r * 1.06, z + d[2] * r * 1.06]
      if (i < blossoms) p.flower(at, d, 0.045, i % 3 ? '#e79ab2' : '#f7e3e8', '#f0d58a', 5)
      else for (let k = 0; k < 3; k++) p.ball([at[0] + (p.r() - 0.5) * 0.035, at[1] + (p.r() - 0.5) * 0.035, at[2] + (p.r() - 0.5) * 0.035], 0.013, k ? '#c2352c' : '#d6493a', 0)
    }
  })

/** The hedge of a fence (outdoor.tsx > Fence): narrow, 1.1 m high */
export const FenceHedge = ({ length }: { length: number }) => <Leaves g={hedge(length, 0.55, 0.15)} />

/** Bush. Item.variant 'round' (default): a flowering shrub, ~0.8 m. 'hedge': clipped boxwood (evergreen), length Item.len (default 1.5 m, along x), 1.05 m tall. */
export function Bush({ v }: P) {
  const phase = usePhase()
  return <Leaves g={v.opts.variant === 'hedge' ? hedge(v.opts.len ?? 1.5) : roundBush(phase)} />
}

/** What grows in the beds: bulbs in spring, perennials in summer, asters and golden grass in autumn, heather and dry grass in winter */
type Bed = 'early' | 'bulbs' | 'summer' | 'autumn' | 'winter'
const BED: Record<Phase, Bed> = { winter: 'winter', buds: 'early', bloom: 'bulbs', spring: 'summer', summer: 'summer', late: 'autumn', autumn: 'autumn', fall: 'winter' }
const bedOf = (phase: Phase | null): Bed => (phase ? BED[phase] : 'summer')
/** Seed and key of a bed: the one of summer is the one it always had */
const bedKey = (key: string, bed: Bed) => (bed === 'summer' ? key : `${key}-${bed}`)

const TULIPS = ['#d5443c', '#ec8fa8', '#f0b93a', '#f7f2ea', '#8d5aa8', '#e2703a']
const ASTERS = ['#9a7cc4', '#c884b4', '#7f6bb8', '#d9a3c4', '#a8506e']
const STRAW: [string, string] = ['#c2a76a', '#e3d2a0']

/** Tuft of grass */
function tuft(p: Pen, [x, y, z]: V3, n: number, l: number, [color, tip]: [string, string], pitch = 1.15) {
  const r = p.r
  for (let k = 0; k < n; k++) p.blade({ at: [x, y, z], yaw: r() * 6.28, pitch: pitch + r() * 0.35, l: l * (0.65 + 0.4 * r()), w: 0.012, bend: 0.9 + r() * 0.8, rows: 3, color, tip, fold: 0.1 })
}
/** A bed outside of summer, on the same strip as border() */
function seasonBorder(p: Pen, L: number, D: number, y: number, tall: number, bed: Exclude<Bed, 'summer'>) {
  const r = p.r
  const n = Math.max(3, Math.round(L / 0.2))
  const step = L / n
  /** A flower on its stalk: where it stands, its height, and what sits on top */
  const stalk = (x: number, z: number, h: number, top: (at: V3, lean: number) => void, color = '#6fa05c') => {
    const a = r() * 6.28
    const lean = 0.04 + r() * 0.16
    p.blade({ at: [x, y, z], yaw: a, pitch: Math.PI / 2 - lean, l: h * 1.02, w: 0.009, bend: 0, rows: 1, color, fold: 0 })
    top([x + Math.cos(a) * Math.sin(lean) * h, y + h * Math.cos(lean), z + Math.sin(a) * Math.sin(lean) * h], a)
  }
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + (i + 0.5) * step + (r() - 0.5) * 0.04
    const z = -D * 0.2 + (r() - 0.5) * 0.06
    const near = D * 0.22
    if (bed === 'early' || bed === 'bulbs') {
      const daffodil = bed === 'early' || r() < 0.25
      const color = TULIPS[Math.floor(r() * TULIPS.length)]
      for (let k = 0; k < 7; k++) {
        const px = x + (r() - 0.5) * step * 0.95
        const pz = z + (r() - 0.5) * D * 0.4
        const h = (0.17 + r() * 0.09) * tall
        if (daffodil) stalk(px, pz, h, (at, a) => p.flower(at, [Math.cos(a) * 0.9, 0.7, Math.sin(a) * 0.9 + 0.4], 0.034, '#f6d64a', '#ee9a2e', 6))
        else stalk(px, pz, h, (at) => p.cup([at[0], at[1] - 0.008, at[2]], 0.06 * (0.85 + 0.3 * r()), color))
        for (let q = 0; q < 2; q++) p.blade({ at: [px, y, pz], yaw: r() * 6.28, pitch: 1.05 + r() * 0.3, l: h * 0.85, w: 0.022, bend: 0.5, rows: 2, color: '#7fae72', tip: '#93bf80' })
      }
      // Crocuses, later grape hyacinths, in front
      for (let k = 0; k < 4; k++) {
        const px = x + (r() - 0.5) * step
        const pz = near + (r() - 0.5) * D * 0.24
        if (bed === 'early') p.cup([px, y + 0.012, pz], 0.042, ['#8f6bc0', '#f3eef7', '#f0bf3e'][Math.floor(r() * 3)])
        else for (let q = 0; q < 5; q++) p.ball([px, y + 0.05 + q * 0.011, pz], 0.013 - q * 0.0015, q % 2 ? '#5a68b8' : '#7280cc', 0)
        p.blade({ at: [px, y, pz], yaw: r() * 6.28, pitch: 1, l: 0.07, w: 0.012, bend: 0.8, rows: 2, color: '#6fa05c' })
      }
    } else if (bed === 'autumn') {
      if (r() < 0.36) tuft(p, [x, y, z], 18, 0.36 * tall, ['#a39a52', '#e0bd6c'])
      else {
        // A cushion full of asters
        const c = ASTERS[Math.floor(r() * ASTERS.length)]
        const cr = (0.095 + r() * 0.02) * tall
        p.cloud([[x, y + cr * 0.75, z, cr, 0.95]], { n: 60, size: 0.05, slim: 0.36, colors: ['#6d8f55', '#5b7d4c', '#7f9a5a'] })
        for (let k = 0; k < 15; k++) {
          const a = r() * 6.28
          const e = 0.25 + r() * 1.2
          const d: V3 = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)]
          p.flower([x + d[0] * cr * 1.05, y + cr * 0.75 + d[1] * cr, z + d[2] * cr * 1.05], d, 0.026, c, '#e7b73e', 7)
        }
      }
      // Stonecrop in front: flat dusky heads
      const cr = 0.055 + r() * 0.02
      p.cloud([[x + step / 2 - 0.02, y + cr * 0.8, near, cr, 0.8]], { n: 40, size: 0.045, slim: 0.5, colors: ['#8a9f78', '#9fae86', '#7b9069'] })
      for (let k = 0; k < 7; k++) p.ball([x + step / 2 - 0.02 + (r() - 0.5) * cr * 1.6, y + cr * 1.62, near + (r() - 0.5) * cr * 1.6], 0.017, k % 2 ? '#a8566a' : '#c07a86', 0, 0.6)
    } else {
      if (i % 3 === 0) tuft(p, [x, y, z], 15, 0.3 * tall, STRAW, 1.05)
      else if (i % 3 === 1) {
        const cr = (0.1 + r() * 0.02) * tall
        p.cloud([[x, y + cr * 0.7, z, cr, 0.9]], { n: 90, size: 0.05, slim: 0.4, colors: ['#4c6f50', '#587c57', '#446448'] })
      } else for (let k = 0; k < 6; k++) stalk(x + (r() - 0.5) * 0.09, z + (r() - 0.5) * 0.09, (0.08 + r() * 0.09) * tall, (at) => p.ball(at, 0.011, '#7a6246', 0), '#9c8460')
      // Heather in front
      const cr = 0.06 + r() * 0.02
      p.cloud([[x + step / 2 - 0.02, y + cr * 0.6, near, cr, 0.85]], { n: 70, size: 0.034, slim: 0.34, colors: i % 2 ? ['#c26a92', '#d68bab', '#a8557c', '#6d8558'] : ['#eee3e8', '#d8c3cf', '#8a9c78', '#f6eff2'] })
    }
  }
}

/** Mixed border on a strip L long and D deep whose soil is at height y: grasses, lavender, daisies and low green cushions */
function border(p: Pen, L: number, D: number, y: number, tall = 1, bed: Bed = 'summer') {
  if (bed !== 'summer') return seasonBorder(p, L, D, y, tall, bed)
  const r = p.r
  const n = Math.max(3, Math.round(L / 0.2))
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + ((i + 0.5) * L) / n + (r() - 0.5) * 0.04
    const kind = Math.floor(r() * 4)
    const z = -D * 0.22 + (r() - 0.5) * 0.06
    if (kind === 0) {
      // Ornamental grass
      for (let k = 0; k < 16; k++) p.blade({ at: [x, y, z], yaw: r() * 6.28, pitch: 1.15 + r() * 0.35, l: (0.24 + r() * 0.14) * tall, w: 0.012, bend: 0.9 + r() * 0.8, rows: 3, color: '#7f9a5a', tip: '#c9c48e', fold: 0.1 })
    } else if (kind === 1) {
      // Lavender
      for (let k = 0; k < 11; k++) {
        const a = r() * 6.28
        const lean = 0.1 + r() * 0.35
        const h = (0.2 + r() * 0.1) * tall
        const tip: V3 = [x + Math.cos(a) * lean * h, y + h, z + Math.sin(a) * lean * h]
        p.blade({ at: [x, y, z], yaw: a, pitch: Math.PI / 2 - lean, l: h, w: 0.008, bend: 0, rows: 1, color: '#7d9a78', fold: 0 })
        for (let q = 0; q < 3; q++) p.ball([tip[0], tip[1] + q * 0.018 * tall, tip[2]], 0.013 - q * 0.002, q % 2 ? '#a995cf' : '#8c76bd', 0, 1.3)
      }
    } else {
      // Daisies, tulips and the like
      const c = BLOSSOMS[Math.floor(r() * BLOSSOMS.length)]
      for (let k = 0; k < 5; k++) {
        const a = r() * 6.28
        const lean = 0.08 + r() * 0.3
        const h = (0.14 + r() * 0.12) * tall
        const top: V3 = [x + Math.cos(a) * lean * h * 1.6, y + h, z + Math.sin(a) * lean * h * 1.6]
        p.blade({ at: [x, y, z], yaw: a, pitch: Math.PI / 2 - lean * 1.2, l: h * 1.04, w: 0.008, bend: 0, rows: 1, color: '#5d8f58', fold: 0 })
        p.flower(top, [Math.cos(a) * 0.4, 1, Math.sin(a) * 0.4], 0.036 * (0.8 + 0.5 * r()), c, '#e7b73e', 6)
      }
      for (let k = 0; k < 8; k++) p.blade({ at: [x, y, z], yaw: k * 0.8 + r(), pitch: 0.6 + r() * 0.5, l: 0.1 * tall, w: 0.03, bend: 0.9, rows: 2, color: GREENS[k % 4] })
    }
    // Low cushion in front
    const cz = D * 0.24 + (r() - 0.5) * 0.04
    const cr = 0.065 + r() * 0.03
    p.cloud([[x + L / n / 2 - 0.02, y + cr * 0.5, cz, cr, 0.8]], { n: 46, size: 0.045, slim: 0.4, colors: i % 2 ? GREENS : ['#9fb39a', '#b4c4ac', '#8ba287'] })
    if (r() > 0.45) for (let k = 0; k < 6; k++) {
      const a = r() * 6.28
      p.flower([x + L / n / 2 - 0.02 + Math.cos(a) * cr * 0.7, y + cr * 1.16, cz + Math.sin(a) * cr * 0.7], [Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5], 0.02, BLOSSOMS[(i + k) % 3], '#e7b73e', 5)
    }
  }
}

/** Flower bed: length Item.len (default 1.5 m, along x), depth 0.6 m; a low edging of boards or stone (Item.variant 'wood' or 'stone'), mixed perennials. */
export function FlowerBed({ v }: P) {
  const L = v.opts.len ?? 1.5
  const bed = bedOf(usePhase())
  const m = v.opts.variant === 'stone' ? mat('#c9c5bd', { finish: 'stone', roughness: 0.9 }) : mat('#9b7350', { finish: 'wood', roughness: 0.85 })
  return (
    <group>
      {[-1, 1].map((s) => (
        <group key={s}>
          <Box size={[L, 0.18, 0.045]} position={[0, 0.09, s * 0.2775]} material={m} radius={0.006} />
          <Box size={[0.045, 0.18, 0.51]} position={[s * (L / 2 - 0.0225), 0.09, 0]} material={m} radius={0.006} />
        </group>
      ))}
      <Box size={[L - 0.09, 0.13, 0.51]} position={[0, 0.065, 0]} color={SOIL} shadow={false} />
      <Leaves g={plant(bedKey(`bed-${L.toFixed(2)}`, bed), (p) => border(p, L - 0.14, 0.5, 0.13, 1, bed), Math.round(L * 100) + 11)} />
    </group>
  )
}

const PLANTER_BODY: Record<string, string> = { wood: '#9b7350', concrete: '#c9c6bf', corten: '#93543a' }

/** Large planter (50 cm): length Item.len (default 1.2 m, along x). Item.variant 'wood' (slats), 'concrete' or 'corten' (weathering steel). */
export function Planter({ v }: P) {
  const L = v.opts.len ?? 1.2
  const bed = bedOf(usePhase())
  const kind = PLANTER_BODY[v.opts.variant ?? ''] ? v.opts.variant! : 'wood'
  const m = mat(PLANTER_BODY[kind], { finish: kind === 'wood' ? 'wood' : 'stone', roughness: kind === 'corten' ? 0.75 : 0.9 })
  return (
    <group>
      {kind === 'wood' ? (
        [0, 1, 2, 3].map((i) => (
          <group key={i}>
            {[-1, 1].map((s) => (
              <Box key={s} size={[L, 0.108, 0.03]} position={[0, 0.07 + i * 0.118, s * 0.235]} material={m} radius={0.004} />
            ))}
            {[-1, 1].map((s) => (
              <Box key={s} size={[0.03, 0.108, 0.44]} position={[s * (L / 2 - 0.015), 0.07 + i * 0.118, 0]} material={m} radius={0.004} />
            ))}
          </group>
        ))
      ) : (
        [-1, 1].map((s) => (
          <group key={s}>
            <Box size={[L, 0.5, 0.045]} position={[0, 0.25, s * 0.2275]} material={m} radius={kind === 'concrete' ? 0.012 : 0.003} />
            <Box size={[0.045, 0.5, 0.47]} position={[s * (L / 2 - 0.0225), 0.25, 0]} material={m} radius={kind === 'concrete' ? 0.012 : 0.003} />
          </group>
        ))
      )}
      <Box size={[L - 0.07, 0.3, 0.43]} position={[0, 0.17, 0]} color="#3a2f28" shadow={false} />
      <Box size={[L - 0.06, 0.03, 0.44]} position={[0, 0.487, 0]} color={SOIL} shadow={false} />
      <Leaves
        g={plant(
          bedKey(`planter-${L.toFixed(2)}`, bed),
          (p) => {
            const n = Math.max(2, Math.round(L / 0.5))
            for (let i = 0; i < n; i++) p.cloud([[-L / 2 + ((i + 0.5) * L) / n, 0.68, -0.05, 0.17]], { n: 190, size: 0.075, slim: 0.4, colors: GREENS })
            border(p, L - 0.1, 0.4, 0.5, 0.8, bed)
          },
          Math.round(L * 100) + 4,
        )}
      />
    </group>
  )
}

/** Leaves and hanging flowers of the vine through the year; null: only its stems */
const VINE: Record<Phase, { n: number; colors: string[]; flowers?: boolean; core?: number } | null> = {
  winter: null,
  buds: { n: 170, colors: ['#a5bd6c', '#8fae5c', '#b9c97e'], core: 0 },
  bloom: { n: 520, colors: ['#9cc46a', '#8dbb5e', '#afd07c'], flowers: true, core: 0 },
  spring: { n: 820, colors: ['#7fb95e', '#6ea955', '#90c56c'], flowers: true },
  summer: { n: 820, colors: GREENS, flowers: true },
  late: { n: 820, colors: ['#7b9a4e', '#a5903f', '#6a9050', '#b8653a'] },
  autumn: { n: 820, colors: ['#b5402f', '#c9592f', '#9c3530', '#d5803a', '#a84a3a'] },
  fall: { n: 210, colors: ['#8f3b2f', '#a8512f', '#7f4a35'], core: 0 },
}
/** The vine's stems along the beams it climbs, seen when it has lost its leaves */
const vineStems = () =>
  twigs('vine', () => {
    const r = rng(77)
    const out: { p: V3[]; r: [number, number]; sides?: number; color: string; tip?: string }[] = []
    for (let k = 0; k < 4; k++) {
      const p: V3[] = [[1.32, 2.5 + k * 0.03, 1.36]]
      for (let i = 1; i < 12; i++) p.push([1.32 - i * 0.215, 2.6 + (r() - 0.5) * 0.09, 1.34 - (0.045 + 0.03 * k) * i * (0.6 + 0.8 * r())])
      out.push({ p, r: [0.013, 0.004], sides: 5, color: '#6f5d4c', tip: '#8a7360' })
      for (let i = 1; i < 12; i++)
        for (let q = 0; q < 2; q++) {
          const a = r() * 6.28
          const l = 0.1 + 0.14 * r()
          const [x, y, z] = p[i]
          out.push({ p: [[x, y, z], [x + Math.cos(a) * l * 0.5, y + 0.03 * r(), z + Math.sin(a) * l * 0.5], [x + Math.cos(a) * l, y - 0.07 * r(), z + Math.sin(a) * l]], r: [0.005, 0.002], sides: 3, color: '#7d6853' })
        }
    }
    return out
  })

/** Vines over a pergola's corner, with hanging flowers (kit/street.tsx > Pergola) */
export function PergolaVine() {
  const phase = usePhase()
  const look = phase ? VINE[phase] : VINE.summer
  const thin = !look || look.core === 0
  return (
    <group>
      {thin && <Wood g={vineStems()} />}
      <Shape g={limbs('vine', [{ pts: [[1.5, 0, 1.47], [1.44, 0.9, 1.5], [1.5, 1.8, 1.44], [1.3, 2.6, 1.4]], r: [0.03, 0.014], sides: 6 }])} material={bark(BARK_DARK)} />
      {look && <Leaves
        g={plant(look === VINE.summer ? 'vine' : `vine-${phase}`, (p) => {
          const puffs: Puff[] = []
          for (let i = 0; i < 13; i++) puffs.push([1.45 - i * 0.2, 2.6 + p.r() * 0.05, 1.3 - p.r() * 0.45 * (i / 6), 0.17 + p.r() * 0.09, 0.7])
          for (let i = 0; i < 5; i++) puffs.push([1.47 + (p.r() - 0.5) * 0.06, 0.5 + i * 0.44, 1.48, 0.11 + p.r() * 0.04])
          p.cloud(puffs, { n: look.n, size: 0.12, slim: 0.4, colors: look.colors, core: look.core })
          for (let i = 0; i < (look.flowers ? 16 : 0); i++) {
            const x = 1.4 - p.r() * 2.3
            const z = 1.42 - p.r() * 0.3
            for (let k = 0; k < 6; k++) p.ball([x + (p.r() - 0.5) * 0.03, 2.46 - k * 0.035, z + (p.r() - 0.5) * 0.03], 0.03 - k * 0.0035, k % 2 ? '#a892cf' : '#c3b2e0', 0)
          }
        })}
      />}
    </group>
  )
}

/** Vegetables in the greenhouse: tomato plants on stakes in a row along x, salad heads on the bench (kit/household.tsx > Greenhouse) */
export function GreenhouseCrops() {
  return (
    <Leaves
      g={plant('crops', (p) => {
        for (const x of [-0.8, -0.3, 0.2, 0.7]) {
          p.cloud([[x, 0.5, -0.55, 0.17], [x + 0.03, 0.78, -0.56, 0.16], [x - 0.02, 1.04, -0.54, 0.12]], { n: 170, size: 0.12, slim: 0.34, colors: GREENS })
          for (let i = 0; i < 7; i++) p.ball([x + Math.cos(i * 2.4) * 0.16, 0.42 + i * 0.1, -0.55 + Math.sin(i * 2.4) * 0.16], 0.032, i % 3 ? '#c8402f' : '#d9a23a', 1)
        }
        for (const x of [-0.75, -0.45, -0.15, 0.15, 0.45, 0.75])
          for (let k = 0; k < 15; k++) p.blade({ at: [x, 0.7, 0.6], yaw: k * 2.4, pitch: 0.25 + (k / 15) * 1.1, l: 0.13 - (k / 15) * 0.04, w: 0.1, bend: 0.5, belly: 0.65, rows: 3, color: x > 0 ? '#8db264' : k % 2 ? '#7a3f4d' : '#8db264', tip: x > 0 ? '#b3cc80' : '#93505f' })
      })}
    />
  )
}

/* ---------- houseplants ---------- */

const SMALL_POT: [number, number][] = [
  [0.012, 0],
  [0.008, 0.004],
  [0, 0.05],
  [0, 0.086],
  [0.003, 0.09],
  [0.008, 0.088],
  [0.01, 0.075],
]

/** Desk plant: a rosette succulent and a small cactus in a ceramic bowl. */
export function DeskPlant() {
  return (
    <group>
      <Vessel w={0.13} d={0.13} rings={SMALL_POT} color={C.white} />
      <Cyl r={0.054} h={0.008} position={[0, 0.078, 0]} color="#8f8578" segments={20} shadow={false} />
      <Leaves
        g={plant('succulent', (p) => {
          for (let i = 0; i < 26; i++) {
            const t = i / 25
            p.blade({ at: [-0.018, 0.083 + t * 0.012, 0.012], yaw: i * 2.39996, pitch: 0.12 + t * 1.25, l: 0.045 - 0.022 * t, w: 0.021 - 0.006 * t, bend: -0.35, belly: 0.68, rows: 3, color: '#86a58e', tip: t < 0.6 ? '#c98f96' : '#a9c2ab', fold: 0.45 })
          }
          for (let i = 0; i < 5; i++) p.blade({ at: [0.03, 0.146, -0.016], yaw: i * 1.26, pitch: 0.7, l: 0.014, w: 0.011, bend: -0.2, belly: 0.6, rows: 2, color: '#e79ab2', tip: '#f3c1cf' })
        })}
      />
      <Shape g={cactus()} position={[0.03, 0.08, -0.016]} color="#4f7f56" />
    </group>
  )
}
/** Ribbed barrel cactus, 6.6 cm */
const cactus = () =>
  shape('cactus', () => {
    const prof: [number, number][] = [[0.012, 0], [0.019, 0.012], [0.021, 0.034], [0.017, 0.055], [0.008, 0.066], [0, 0.068]]
    const g = new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), 30)
    const a = g.attributes.position
    for (let i = 0; i < a.count; i++) {
      const x = a.getX(i)
      const z = a.getZ(i)
      const k = 1 + 0.12 * Math.cos(Math.atan2(z, x) * 10)
      a.setXYZ(i, x * k, a.getY(i), z * k)
    }
    g.computeVertexNormals()
    return g
  })

/** Hanging plant: a pothos in a ceramic bowl on three cords from the ceiling, its vines trailing down. */
export function HangingPlant() {
  const y = WALL_H - 0.72
  return (
    <group>
      {[0, 1, 2].map((i) => {
        const a = (i / 3) * Math.PI * 2
        return <Shape key={i} g={tube(`pot-cord-${i}`, [[Math.cos(a) * 0.135, y + 0.13, Math.sin(a) * 0.135], [Math.cos(a) * 0.05, WALL_H - 0.24, Math.sin(a) * 0.05], [0, WALL_H, 0]], 0.0025, 8, 5)} color="#d8cbb2" shadow={false} />
      })}
      <Shape g={lathe('hanging-pot', [[0, 0], [0.07, 0.002], [0.115, 0.035], [0.138, 0.09], [0.14, 0.135], [0.135, 0.14], [0.128, 0.132], [0.125, 0.11], [0, 0.108]])} position={[0, y, 0]} color={C.white} />
      <Leaves
        position={[0, y, 0]}
        g={plant('pothos', (p) => {
          for (let i = 0; i < 16; i++) p.blade({ at: [Math.cos(i * 2.4) * 0.05, 0.12, Math.sin(i * 2.4) * 0.05], yaw: i * 2.4, pitch: 0.55 + p.r() * 0.7, l: 0.12 + p.r() * 0.05, w: 0.075, bend: 1.3, belly: 0.35, stalk: 0.05, rows: 4, color: GREENS[i % 4], tip: '#a3bd74' })
          for (let v = 0; v < 8; v++) {
            const a = v * 0.8 + p.r() * 0.3
            const len = 5 + Math.floor(p.r() * 6)
            for (let k = 0; k < len; k++) {
              const out = 0.14 + 0.02 * Math.sin(k)
              const py = 0.1 - k * 0.075
              p.blade({ at: [Math.cos(a) * out, py, Math.sin(a) * out], yaw: a + (k % 2 ? 0.8 : -0.8), pitch: -0.35, l: 0.075 + p.r() * 0.02, w: 0.052, bend: 0.8, belly: 0.35, stalk: 0.012, rows: 3, color: GREENS[(k + v) % 4], tip: '#a3bd74' })
              if (k) p.blade({ at: [Math.cos(a) * out, py + 0.075, Math.sin(a) * out], yaw: a, pitch: -Math.PI / 2, l: 0.078, w: 0.005, bend: 0, rows: 1, color: '#6f8a52', fold: 0 })
            }
          }
        })}
      />
    </group>
  )
}

const VASE_CUTS: Record<string, (p: Pen) => void> = {
  tulips: (p) => {
    const heads = ['#d95f4e', '#eab4c0', '#e9b13f', '#e07a5f', '#f1dfe0', '#c94f5c', '#eab4c0']
    heads.forEach((c, i) => {
      const a = i * 2.39996
      const lean = i ? 0.24 + p.r() * 0.18 : 0.04
      const h = 0.2 + p.r() * 0.05
      p.blade({ at: [0, 0.18, 0], yaw: a, pitch: Math.PI / 2 - lean, l: h, w: 0.009, bend: 0.12, rows: 3, color: '#6b9a5c', fold: 0 })
      const top: V3 = [Math.cos(a) * Math.sin(lean) * h * 1.1, 0.18 + Math.cos(lean) * h * 0.99, Math.sin(a) * Math.sin(lean) * h * 1.1]
      for (let k = 0; k < 6; k++) p.blade({ at: top, yaw: k * 1.047, pitch: 0.75 + (k % 2) * 0.2, l: 0.05, w: 0.036, bend: -1.1, belly: 0.55, rows: 3, color: c, tip: k % 2 ? c : '#f3d9c9' })
      p.blade({ at: [0, 0.18, 0], yaw: a + 0.6, pitch: 1.05, l: 0.15, w: 0.028, bend: 0.8, rows: 4, color: '#6b9a5c', tip: '#8bb36c' })
    })
  },
  branches: (p) => {
    // Eucalyptus: round leaves in pairs along thin stems
    for (let s = 0; s < 6; s++) {
      const a = s * 2.39996
      const lean = 0.12 + 0.32 * p.r()
      for (let k = 0; k < 9; k++) {
        const h = 0.05 + k * 0.034
        const at: V3 = [Math.cos(a) * lean * h, 0.18 + h, Math.sin(a) * lean * h]
        for (const q of [0, 1]) p.blade({ at, yaw: k * 1.3 + q * Math.PI, pitch: 0.35, l: 0.036 - k * 0.0014, w: 0.032 - k * 0.0012, bend: 0.4, belly: 0.5, rows: 2, color: '#8ea596', tip: '#b2c2b4', fold: 0.12 })
      }
      p.blade({ at: [0, 0.18, 0], yaw: a, pitch: Math.PI / 2 - lean, l: 0.36, w: 0.006, bend: 0, rows: 1, color: '#7a5c46', fold: 0 })
    }
  },
  dried: (p) => {
    // Pampas grass: feathery plumes on straw stems
    for (let s = 0; s < 7; s++) {
      const a = s * 2.39996
      const lean = 0.08 + 0.3 * p.r()
      const h = 0.24 + p.r() * 0.1
      const dir: V3 = [Math.cos(a) * Math.sin(lean), Math.cos(lean), Math.sin(a) * Math.sin(lean)]
      p.blade({ at: [0, 0.16, 0], yaw: a, pitch: Math.PI / 2 - lean, l: h, w: 0.006, bend: 0, rows: 1, color: '#b99d6b', fold: 0 })
      for (let k = 0; k < 26; k++) {
        const t = k / 25
        const at: V3 = [dir[0] * (h * 0.72 + t * 0.15), 0.16 + dir[1] * (h * 0.72 + t * 0.15), dir[2] * (h * 0.72 + t * 0.15)]
        p.blade({ at, yaw: k * 2.4, pitch: 0.85, l: 0.05 - 0.02 * t, w: 0.011, bend: 1, rows: 2, color: '#d8c39c', tip: '#f0e4cb', fold: 0 })
      }
    }
  },
}

/** Vase with flowers (on a surface or the floor): tulips, eucalyptus branches or dried pampas grass (Item.variant), the vase in Item.body. */
export function Vase({ v }: P) {
  const kind = VASE_CUTS[v.opts.variant ?? ''] ? v.opts.variant! : 'tulips'
  const g = lathe('vase', [[0, 0], [0.036, 0.001], [0.05, 0.02], [0.058, 0.06], [0.054, 0.105], [0.038, 0.145], [0.03, 0.17], [0.033, 0.195], [0.037, 0.2], [0.032, 0.198], [0.026, 0.172], [0.026, 0.13]])
  return (
    <group>
      <Shape g={g} material={mat(v.opts.body ?? '#ffffff', { roughness: 0.35, double: true })} />
      <Leaves g={plant(`vase-${kind}`, VASE_CUTS[kind])} />
    </group>
  )
}

/* ---------- Christmas tree ---------- */

/** Glowing or dull bulbs, once per color */
const bulbMats = new Map<string, THREE.MeshStandardMaterial>()
const bulbMat = (color: string, on: boolean, power: number) => {
  const key = `${color}${on}${power}`
  let m = bulbMats.get(key)
  if (!m) {
    m = lit(new THREE.MeshStandardMaterial({ color: on ? color : '#6f6a60', emissive: on ? color : '#000000', emissiveIntensity: on ? power : 0, roughness: 0.4 }))
    bulbMats.set(key, m)
  }
  return m
}

const FIR = { from: 0.34, to: 1.88, radius: 0.54 }
/** Points on the fir's outside, from the bottom up: angle, height, distance from the trunk */
const onFir = (n: number, turns: number, seed: number) => {
  const r = rng(seed)
  return Array.from({ length: n }, (_, i) => {
    const t = (i + 0.5) / n
    const y = FIR.from + 0.04 + (FIR.to - FIR.from - 0.12) * t ** 1.15
    const k = (y - FIR.from) / (FIR.to - FIR.from)
    const rad = FIR.radius * ((1 - k) ** 0.85 * 0.88 + 0.06)
    const a = t ** 0.9 * turns * Math.PI * 2 + (r() - 0.5) * 0.5
    return { x: Math.cos(a) * rad, y: y - 0.045 * rad, z: Math.sin(a) * rad, k: r() }
  })
}
const starShape = () =>
  shape('tree-star', () => {
    const s = new THREE.Shape()
    for (let i = 0; i < 10; i++) {
      const a = Math.PI / 2 + (i * Math.PI) / 5
      const r = i % 2 ? 0.032 : 0.078
      if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r)
      else s.moveTo(Math.cos(a) * r, Math.sin(a) * r)
    }
    return new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.006, bevelSegments: 1 }).translate(0, 0, -0.006)
  })
const BAUBLES = ['#b23a34', '#d8b25a', '#e9e4da', '#b23a34', '#5c7a6b']
const GIFTS: [number, number, number, number, string, string][] = [
  [0.34, 0.24, 0.22, 0.16, '#b23a34', '#ead9ae'],
  [-0.3, 0.32, 0.18, 0.12, '#e9e4da', '#b23a34'],
  [0.06, 0.4, 0.2, 0.09, '#3f5f55', '#ead9ae'],
]

/**
 * Christmas tree: a fir with glass baubles, warm lights and a star; while on (a bound plug or light) the lights twinkle and
 * the star glows. Drawn as a 2 m tree and scaled to its height (Item.len, catalog TREE_DEF_H). Stand Item.variant: 'pot'
 * (default: a woven basket, presents around it) or 'ground' (planted outdoors in a mound of earth).
 */
export function ChristmasTree({ v }: P) {
  const bulbs = useRef<THREE.Group>(null)
  const k = treeScale(v.opts.len)
  const planted = v.opts.variant === 'ground'
  const lights = useMemo(() => onFir(k > 1.4 ? 90 : 56, 6.5, 7), [k])
  const balls = useMemo(() => onFir(26, 10.6, 19), [])
  const color = v.domain === 'light' ? v.color : '#ffcf8a'
  // In steps: a material is kept for each
  const shine = Math.round((0.35 + 0.65 * Math.min(1.4, v.level)) * 8) / 8
  useAmbient(v.on, true)
  useFrame(({ clock }) => {
    const g = bulbs.current
    if (!g || !v.on) return
    const t = clock.elapsedTime
    // Three strings of lights that breathe one after the other
    for (let i = 0; i < g.children.length; i++) g.children[i].scale.setScalar(0.72 + 0.4 * Math.max(0, Math.sin(t * 1.9 + (i % 3) * 2.09 + i * 0.05)))
  })
  return (
    <group scale={k}>
      {planted ? (
        <Shape g={lathe('mound', [[0.42, 0], [0.34, 0.03], [0.18, 0.055], [0, 0.06]], 24)} color={SOIL} />
      ) : (
        <>
          <Shape g={lathe('tree-basket', [[0, 0], [0.19, 0.002], [0.215, 0.03], [0.23, 0.13], [0.225, 0.24], [0.235, 0.25], [0.225, 0.258], [0.21, 0.245], [0, 0.23]], 28)} material={mat('#b08a5e', { finish: 'fabric', roughness: 0.9 })} />
          {GIFTS.map(([x, z, w, h, c, ribbon], i) => (
            <group key={i} position={[x, 0, z]} rotation-y={0.5 + i}>
              <Box size={[w, h, w * 0.85]} position={[0, h / 2, 0]} color={c} radius={0.004} />
              <Box size={[w + 0.003, h + 0.003, 0.022]} position={[0, h / 2, 0]} color={ribbon} shadow={false} />
              <Box size={[0.022, h + 0.003, w * 0.85 + 0.003]} position={[0, h / 2, 0]} color={ribbon} shadow={false} />
            </group>
          ))}
        </>
      )}
      <Shape g={limbs('fir', [{ pts: [[0, 0.02, 0], [0, 0.5, 0], [0, 1.7, 0]], r: [0.045, 0.012], sides: 8 }])} material={bark(BARK_DARK)} />
      <Leaves g={plant('fir', (p) => p.fir({ ...FIR, layers: 11, colors: DEEP, tips: ['#5f9563', '#6fa56d'], around: 14 }))} />
      {balls.map((b, i) => (
        <Ball key={i} r={0.026 + b.k * 0.012} position={[b.x, b.y - 0.02, b.z]} material={mat(BAUBLES[i % BAUBLES.length], { roughness: 0.18, metalness: 0.35 })} detail={2} />
      ))}
      <group ref={bulbs}>
        {lights.map((b, i) => (
          <Ball key={i} r={0.0125} position={[b.x * 1.03, b.y, b.z * 1.03]} material={bulbMat(color, v.on, 3.2 * shine)} detail={1} shadow={false} />
        ))}
      </group>
      <Shape g={starShape()} position={[0, FIR.to + 0.07, 0]} rotation-y={Math.PI / 4} material={bulbMat('#ffd36b', v.on, 2.4 * shine)} />
      {v.on && <Glow position={[0, FIR.to + 0.07, 0]} color="#ffd98a" opacity={v.night ? 0.55 : 0.2} size={0.5} />}
    </group>
  )
}
