import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { regularTreeScale, treeScale } from '@/model/catalog'
import { WALL_H } from '@/model/geometry'
import { Glow, useAmbient } from './effects'
import { TreeLights } from './festive'
import { Leaves, limbs, plant, type Pen, type Puff } from './foliage'
import { EARLY } from './layers'
import { C } from './palette'
import { Ball, Box, Cyl, lathe, mat, rng, Shape, shape, tube } from './primitives'
import { lit } from './surface'
import { Vessel } from './vessel'
import type { Visual } from './visual'

/*
 * Plants: garden trees, bushes and hedges, flower beds, planters, street trees; houseplants, vases, the Christmas tree.
 * Leaves come from kit/foliage.tsx (one geometry per plant, vertex colors), pots and trunks are plain kit shapes. Every
 * plant is seeded: the same on every load. Origin at the center of the base.
 */

type P = { v: Visual }
type V3 = [number, number, number]

const BARK = '#8a7159'
const BARK_DARK = '#6d5845'
const BIRCH = '#e6e2d9'
const SOIL = '#4b3a2f'
const GREENS = [C.leaf, C.leafDark, '#5d8f58', '#7bab6d', '#558a55']
const DEEP = ['#3f6f49', '#4a7d52', '#37633f']
const bark = (color = BARK) => mat(color, { roughness: 0.95, finish: 'stone' })

/* ---------- trees ---------- */

/** Crown of a broadleaf tree around (0, y): one large ball, a ring around it, a few on top */
function crown(y: number, R: number, seed: number, o: { tall?: number; ring?: number; top?: number } = {}): Puff[] {
  const r = rng(seed)
  const tall = o.tall ?? 1
  const out: Puff[] = [[0, y, 0, R * 0.62]]
  const n = o.ring ?? 7
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + r() * 0.5
    out.push([Math.cos(a) * R * 0.52, y - R * 0.32 * tall + r() * R * 0.45 * tall, Math.sin(a) * R * 0.52, R * (0.4 + r() * 0.12)])
  }
  for (let i = 0; i < (o.top ?? 3); i++) {
    const a = i * 2.1 + r()
    out.push([Math.cos(a) * R * 0.24, y + R * (0.42 + 0.2 * r()) * tall, Math.sin(a) * R * 0.24, R * (0.36 + r() * 0.08)])
  }
  return out
}

interface TreeLook {
  trunk: () => THREE.BufferGeometry
  color?: string
  leaves: () => THREE.BufferGeometry
}

const oakTrunk = () =>
  limbs('oak', [
    { pts: [[0, 0, 0], [0.02, 0.35, 0.01], [0.03, 1.1, 0.02], [0, 2.4, 0]], r: [0.19, 0.08] },
    { pts: [[0.02, 1.35, 0], [0.28, 1.9, 0.08], [0.55, 2.4, 0.14]], r: [0.075, 0.03], sides: 7 },
    { pts: [[0, 1.6, 0], [-0.26, 2.05, -0.1], [-0.5, 2.5, -0.18]], r: [0.07, 0.03], sides: 7 },
    { pts: [[0, 1.75, 0], [0.04, 2.2, -0.28], [0.1, 2.6, -0.46]], r: [0.06, 0.03], sides: 7 },
    { pts: [[0, 1.5, 0], [-0.08, 2.0, 0.26], [-0.1, 2.5, 0.46]], r: [0.06, 0.03], sides: 7 },
  ])
const slimTrunk = (key: string, h: number, r0: number) =>
  limbs(`slim-${key}`, [
    { pts: [[0, 0, 0], [0.03, h * 0.3, 0.01], [-0.02, h * 0.7, -0.02], [0, h, 0]], r: [r0, r0 * 0.35] },
    { pts: [[0, h * 0.5, 0], [0.2, h * 0.68, 0.06], [0.34, h * 0.86, 0.1]], r: [r0 * 0.42, r0 * 0.16], sides: 6 },
    { pts: [[0, h * 0.56, 0], [-0.18, h * 0.74, -0.08], [-0.3, h * 0.92, -0.14]], r: [r0 * 0.4, r0 * 0.16], sides: 6 },
    { pts: [[0, h * 0.62, 0], [0.02, h * 0.78, -0.2], [0.06, h * 0.94, -0.3]], r: [r0 * 0.36, r0 * 0.16], sides: 6 },
  ])

const TREES: Record<string, TreeLook> = {
  oak: { trunk: oakTrunk, leaves: () => plant('oak', (p) => p.cloud(crown(2.95, 1.25, 17), { n: 1500, size: 0.22, slim: 0.38, colors: GREENS })) },
  maple: { trunk: oakTrunk, color: BARK_DARK, leaves: () => plant('maple', (p) => p.cloud(crown(2.95, 1.25, 23), { n: 1500, size: 0.21, slim: 0.46, colors: ['#c4552f', '#d9772f', '#b3412c', '#e0993a', '#cc6630'] })) },
  birch: {
    trunk: () => slimTrunk('birch', 3.1, 0.09),
    color: BIRCH,
    leaves: () => plant('birch', (p) => p.cloud(crown(2.9, 1.05, 31, { tall: 1.55, ring: 7, top: 4 }), { n: 1450, size: 0.16, slim: 0.4, colors: ['#8db264', '#a3c274', '#7da35a', '#b3cc80'], core: 0.7 })),
  },
  blossom: {
    trunk: oakTrunk,
    color: BARK_DARK,
    leaves: () =>
      plant('blossom', (p) => {
        const c = crown(2.85, 1.25, 41)
        p.cloud(c, { n: 1650, size: 0.16, slim: 0.55, colors: ['#f3cdd6', '#f8e2e6', '#eeb4c3', '#fbeef0', '#f0c0cd'], core: 0.72 })
      }),
  },
  fruit: {
    trunk: oakTrunk,
    leaves: () =>
      plant('fruit', (p) => {
        const c = crown(2.7, 1.15, 53)
        p.cloud(c, { n: 1300, size: 0.21, slim: 0.38, colors: GREENS })
        for (let i = 0; i < 26; i++) {
          const [x, y, z, r] = c[1 + (i % (c.length - 1))]
          const a = Math.atan2(z, x) + (p.r() - 0.5) * 1.8
          const e = (p.r() - 0.6) * 1.1
          p.ball([x + Math.cos(a) * Math.cos(e) * r * 1.02, y + Math.sin(e) * r * 1.02, z + Math.sin(a) * Math.cos(e) * r * 1.02], 0.055, i % 4 ? '#c23b30' : '#d98a3a', 1)
        }
      }),
  },
  olive: {
    trunk: () =>
      limbs('olive', [
        { pts: [[0, 0, 0], [0.1, 0.4, 0.04], [-0.02, 0.95, -0.05]], r: [0.15, 0.085] },
        { pts: [[0.05, 0.02, 0.03], [-0.05, 0.4, 0.05], [0.02, 0.9, 0.02]], r: [0.1, 0.05], sides: 7 },
        { pts: [[-0.02, 0.92, -0.05], [-0.2, 1.25, 0.06], [-0.36, 1.7, 0.16]], r: [0.065, 0.03], sides: 7 },
        { pts: [[0, 0.9, -0.02], [0.18, 1.2, -0.06], [0.34, 1.65, -0.12]], r: [0.065, 0.03], sides: 7 },
        { pts: [[-0.01, 0.92, -0.03], [0.03, 1.3, 0.02], [0.05, 1.8, 0.06]], r: [0.055, 0.03], sides: 7 },
      ]),
    color: '#87796a',
    leaves: () =>
      plant('olive', (p) =>
        p.cloud(
          [[0, 1.98, 0, 0.55, 0.75], [-0.42, 1.78, 0.2, 0.42, 0.75], [0.4, 1.75, -0.14, 0.42, 0.75], [0.1, 2.24, -0.16, 0.38, 0.75], [-0.16, 2.18, 0.26, 0.36, 0.75], [0.32, 2.04, 0.32, 0.34, 0.75], [-0.1, 1.8, -0.4, 0.36, 0.75]],
          { n: 1150, size: 0.15, slim: 0.2, colors: ['#8f9f82', '#a9b69b', '#78896b', '#9aa98c'], core: 0.74 },
        ),
      ),
  },
  palm: {
    trunk: () =>
      shape('palm-trunk', () => {
        // A curved trunk with a ring every 20 cm
        const pts: THREE.Vector2[] = []
        for (let i = 0; i <= 56; i++) {
          const t = i / 56
          pts.push(new THREE.Vector2(0.135 - 0.05 * t + 0.05 * Math.exp(-t * 14) + 0.012 * (i % 3 === 0 ? 1 : 0), 3.75 * t))
        }
        const g = new THREE.LatheGeometry(pts, 11)
        const a = g.attributes.position
        for (let i = 0; i < a.count; i++) a.setX(i, a.getX(i) + 0.35 * (a.getY(i) / 3.75) ** 2)
        g.computeVertexNormals()
        return g
      }),
    color: '#a08663',
    leaves: () =>
      plant('palm', (p) => {
        for (let i = 0; i < 15; i++) {
          const high = i % 3 === 0
          p.frond([0.35, 3.74, 0], i * 2.39996 + p.r() * 0.3, high ? 0.95 + p.r() * 0.2 : 0.35 + p.r() * 0.35, 1.5 + p.r() * 0.3, i % 2 ? '#5f9455' : '#4c8049', '#8bb36c')
        }
        for (let i = 0; i < 4; i++) p.ball([0.35 + Math.cos(i * 1.6) * 0.12, 3.64, Math.sin(i * 1.6) * 0.12], 0.085, '#7a5a3a', 1)
      }),
  },
  pine: {
    trunk: () => limbs('pine', [{ pts: [[0, 0, 0], [0, 0.8, 0], [0, 3.6, 0]], r: [0.14, 0.03] }]),
    color: BARK_DARK,
    leaves: () => plant('pine', (p) => p.fir({ from: 0.72, to: 4.25, radius: 1.12, layers: 13, colors: DEEP, tips: ['#5f9563', '#6fa56d', '#558a5a'] })),
  },
  cypress: {
    trunk: () => limbs('cypress', [{ pts: [[0, 0, 0], [0, 0.6, 0], [0, 1.6, 0]], r: [0.09, 0.05] }]),
    color: BARK_DARK,
    leaves: () =>
      plant('cypress', (p) =>
        p.cloud(
          Array.from({ length: 8 }, (_, i): Puff => {
            const t = i / 7
            return [(p.r() - 0.5) * 0.06, 0.75 + t * 3.1, (p.r() - 0.5) * 0.06, 0.4 * Math.sin(Math.PI * (0.22 + 0.72 * t)) ** 0.8 + 0.07, 1.5]
          }),
          { n: 1500, size: 0.13, slim: 0.24, colors: ['#3f6b47', '#4a7a50', '#355c3d', '#568a5a'], core: 0.86 },
        ),
      ),
  },
}
export const TREE_KINDS = Object.keys(TREES)

/**
 * Garden tree, about 2.6-4.3 m as drawn and scaled to its height (Item.len); the crown may reach past the footprint. Kind
 * Item.variant: oak (default), maple in autumn colors, birch, blossom (cherry), fruit (apple), olive, palm, pine, cypress.
 */
export function Tree({ v }: P) {
  const t = TREES[v.opts.variant ?? ''] ?? TREES.oak
  const k = regularTreeScale(v.opts.len)
  // Festive lights: on the conifers of the garden (not on their pictures in the build bar)
  const lights = v.at && LIT_TREES[v.opts.variant ?? '']
  return (
    <group>
      <group scale={k}>
        <Shape g={t.trunk()} material={bark(t.color)} />
        <Leaves g={t.leaves()} />
      </group>
      {lights && <TreeLights g={t.leaves()} k={k} {...lights} />}
    </group>
  )
}
const LIT_TREES: Record<string, { rows: number; around: number }> = { pine: { rows: 14, around: 16 }, cypress: { rows: 15, around: 9 } }

/** Cast iron grate around a street tree: a frame, bars that leave the trunk free, soil under it */
function TreeGrate() {
  return (
    <group>
      <Box size={[1.08, 0.012, 1.08]} position={[0, 0.006, 0]} color={SOIL} shadow={false} userData={EARLY} />
      {[-1, 1].map((s) => (
        <group key={s}>
          <Box size={[1.2, 0.03, 0.06]} position={[0, 0.015, s * 0.57]} color={C.ink} userData={EARLY} />
          <Box size={[0.06, 0.03, 1.08]} position={[s * 0.57, 0.015, 0]} color={C.ink} userData={EARLY} />
        </group>
      ))}
      {[-0.45, -0.36, -0.27, 0.27, 0.36, 0.45].map((x) => (
        <Box key={x} size={[0.03, 0.024, 1.08]} position={[x, 0.014, 0]} color={C.ink} shadow={false} userData={EARLY} />
      ))}
      {[-0.45, -0.36, -0.27, 0.27, 0.36, 0.45].map((z) => (
        <Box key={z} size={[0.5, 0.024, 0.03]} position={[0, 0.014, z]} color={C.ink} shadow={false} userData={EARLY} />
      ))}
    </group>
  )
}

/** Street tree (~3.9 m) in a 1.2 m iron grate set into the sidewalk. Item.variant 'round' (default, like a linden) or 'columnar'. */
export function StreetTree({ v }: P) {
  const tall = v.opts.variant === 'columnar'
  return (
    <group>
      <TreeGrate />
      {tall ? (
        <>
          <Shape g={TREES.cypress.trunk()} material={bark(BARK_DARK)} />
          <Leaves g={TREES.cypress.leaves()} />
        </>
      ) : (
        <>
          <Shape g={slimTrunk('linden', 3.0, 0.085)} material={bark()} />
          <Leaves g={plant('linden', (p) => p.cloud(crown(3.0, 0.95, 61, { tall: 1.1, ring: 6 }), { n: 1100, size: 0.19, slim: 0.44, colors: GREENS }))} />
        </>
      )}
    </group>
  )
}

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

const roundBush = () =>
  plant('bush', (p) => {
    const puffs: Puff[] = [[-0.2, 0.32, 0.02, 0.29], [0.2, 0.3, -0.03, 0.29], [0, 0.42, 0.02, 0.33], [-0.08, 0.6, 0.02, 0.23], [0.13, 0.56, -0.05, 0.22], [0.02, 0.28, 0.2, 0.22]]
    p.cloud(puffs, { n: 640, size: 0.11, slim: 0.36, colors: GREENS })
    for (let i = 0; i < 22; i++) {
      const [x, y, z, r] = puffs[i % puffs.length]
      const a = p.r() * Math.PI * 2
      const e = 0.15 + p.r() * 1.2
      const d: V3 = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)]
      p.flower([x + d[0] * r * 1.06, y + d[1] * r * 1.06, z + d[2] * r * 1.06], d, 0.045, i % 3 ? '#e79ab2' : '#f7e3e8', '#f0d58a', 5)
    }
  })

/** Bush. Item.variant 'round' (default): a flowering shrub, ~0.8 m. 'hedge': clipped boxwood, length Item.len (default 1.5 m, along x), 1.05 m tall. */
/** The hedge of a fence (outdoor.tsx > Fence): narrow, 1.1 m high */
export const FenceHedge = ({ length }: { length: number }) => <Leaves g={hedge(length, 0.55, 0.15)} />

export function Bush({ v }: P) {
  return <Leaves g={v.opts.variant === 'hedge' ? hedge(v.opts.len ?? 1.5) : roundBush()} />
}

/** Mixed border on a strip L long and D deep whose soil is at height y: grasses, lavender, daisies and low green cushions */
function border(p: Pen, L: number, D: number, y: number, tall = 1) {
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
      <Leaves g={plant(`bed-${L.toFixed(2)}`, (p) => border(p, L - 0.14, 0.5, 0.13), Math.round(L * 100) + 11)} />
    </group>
  )
}

const PLANTER_BODY: Record<string, string> = { wood: '#9b7350', concrete: '#c9c6bf', corten: '#93543a' }

/** Large planter (50 cm): length Item.len (default 1.2 m, along x). Item.variant 'wood' (slats), 'concrete' or 'corten' (weathering steel). */
export function Planter({ v }: P) {
  const L = v.opts.len ?? 1.2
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
          `planter-${L.toFixed(2)}`,
          (p) => {
            const n = Math.max(2, Math.round(L / 0.5))
            for (let i = 0; i < n; i++) p.cloud([[-L / 2 + ((i + 0.5) * L) / n, 0.68, -0.05, 0.17]], { n: 190, size: 0.075, slim: 0.4, colors: GREENS })
            border(p, L - 0.1, 0.4, 0.5, 0.8)
          },
          Math.round(L * 100) + 4,
        )}
      />
    </group>
  )
}

/** Vines over a pergola's corner, with hanging flowers (kit/street.tsx > Pergola) */
export function PergolaVine() {
  return (
    <group>
      <Shape g={limbs('vine', [{ pts: [[1.5, 0, 1.47], [1.44, 0.9, 1.5], [1.5, 1.8, 1.44], [1.3, 2.6, 1.4]], r: [0.03, 0.014], sides: 6 }])} material={bark(BARK_DARK)} />
      <Leaves
        g={plant('vine', (p) => {
          const puffs: Puff[] = []
          for (let i = 0; i < 13; i++) puffs.push([1.45 - i * 0.2, 2.6 + p.r() * 0.05, 1.3 - p.r() * 0.45 * (i / 6), 0.17 + p.r() * 0.09, 0.7])
          for (let i = 0; i < 5; i++) puffs.push([1.47 + (p.r() - 0.5) * 0.06, 0.5 + i * 0.44, 1.48, 0.11 + p.r() * 0.04])
          p.cloud(puffs, { n: 820, size: 0.12, slim: 0.4, colors: GREENS })
          for (let i = 0; i < 16; i++) {
            const x = 1.4 - p.r() * 2.3
            const z = 1.42 - p.r() * 0.3
            for (let k = 0; k < 6; k++) p.ball([x + (p.r() - 0.5) * 0.03, 2.46 - k * 0.035, z + (p.r() - 0.5) * 0.03], 0.03 - k * 0.0035, k % 2 ? '#a892cf' : '#c3b2e0', 0)
          }
        })}
      />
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
