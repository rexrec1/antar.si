import { useContext } from 'react'
import * as THREE from 'three'
import { regularTreeScale } from '@/model/catalog'
import type { Phase } from '@/model/seasons'
import { BatchCtx } from './batch'
import { bareTree, type TreeShape, woodMaterial } from './branches'
import { TreeLights } from './festive'
import { Leaves, limbs, plant, type Puff } from './foliage'
import { usePhase } from './garden'
import { EARLY } from './layers'
import { C } from './palette'
import { Box, mat, rng, Shape, shape } from './primitives'
import type { Visual } from './visual'

/*
 * Garden and street trees. Evergreens look the same all year; a broadleaf tree goes by the time of the year (useGarden.ts):
 * a full crown is a cloud of leaves around a plain trunk (foliage.tsx), and when it has few leaves or none it is drawn with
 * all its branches (branches.ts). One geometry per kind and time of the year, built when it is needed. Origin at the center
 * of the base.
 */

type P = { v: Visual }

export const BARK = '#8a7159'
export const BARK_DARK = '#6d5845'
const BIRCH = '#e6e2d9'
const SOIL = '#4b3a2f'
export const GREENS = [C.leaf, C.leafDark, '#5d8f58', '#7bab6d', '#558a55']
export const DEEP = ['#3f6f49', '#4a7d52', '#37633f']
export const bark = (color = BARK) => mat(color, { roughness: 0.95, finish: 'stone' })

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

/* ---------- what a broadleaf tree wears ---------- */

/** n leaves (blossoms, buds) of a size; bare: they sit on the twigs and its branches show, else a full crown (core: how much of it is dark inside) */
interface Dress {
  n: number
  size: number
  slim?: number
  colors: string[]
  bare?: boolean
  core?: number
  /** Apples: how many, their color and that of every fourth one */
  fruit?: [number, string, string]
}
interface Broadleaf {
  trunk: () => THREE.BufferGeometry
  bark: string
  crown: () => Puff[]
  shape: TreeShape
  /** Its most typical look: in the pictures of the build bar, and when there are no seasons */
  typical: Dress
  year: Record<Exclude<Phase, 'winter'>, Dress>
}

const FRESH = ['#7fb95e', '#6ea955', '#90c56c', '#649f50']
const SUMMER_MAPLE = ['#5f9a52', '#6faa5c', '#4f8a4b', '#7cb265']

const OAK: Dress = { n: 1500, size: 0.22, slim: 0.38, colors: GREENS }
const LINDEN: Dress = { n: 1100, size: 0.19, slim: 0.44, colors: GREENS }
const MAPLE: Dress = { n: 1500, size: 0.21, slim: 0.46, colors: ['#c4552f', '#d9772f', '#b3412c', '#e0993a', '#cc6630'] }
const BIRCHEN: Dress = { n: 1450, size: 0.16, slim: 0.4, colors: ['#8db264', '#a3c274', '#7da35a', '#b3cc80'], core: 0.7 }
const CHERRY: Dress = { n: 1650, size: 0.16, slim: 0.55, colors: ['#f3cdd6', '#f8e2e6', '#eeb4c3', '#fbeef0', '#f0c0cd'], core: 0.72 }
const APPLE: Dress = { n: 1300, size: 0.21, slim: 0.38, colors: GREENS, fruit: [26, '#c23b30', '#d98a3a'] }

export const BROADLEAF: Record<string, Broadleaf> = {
  oak: {
    trunk: oakTrunk,
    bark: BARK,
    crown: () => crown(2.95, 1.25, 17),
    shape: { seed: 17, trunk: [0.17, 0.055, 2.7], from: 1.35, crown: [3.0, 1.32, 1.28], limbs: 9, rise: 0.4, bark: '#8b7b6a', twig: '#6b5d50' },
    typical: OAK,
    year: {
      buds: { bare: true, n: 700, size: 0.06, slim: 0.34, colors: ['#a3ad62', '#b3a866', '#97a45c'] },
      bloom: { bare: true, n: 1700, size: 0.13, slim: 0.4, colors: ['#9cc46a', '#8dbb5e', '#afd07c', '#a5bf62'] },
      spring: { ...OAK, colors: FRESH },
      summer: OAK,
      late: { ...OAK, colors: ['#6f9a52', '#7ba35a', '#a3a24f', '#5f8d4f', '#8f9c50'] },
      autumn: { ...OAK, colors: ['#b9772f', '#c98a3a', '#a8622a', '#d2a04a', '#9c6a33'] },
      fall: { bare: true, n: 520, size: 0.17, colors: ['#9a6a3c', '#86592f', '#b07f45'] },
    },
  },
  maple: {
    trunk: oakTrunk,
    bark: BARK_DARK,
    crown: () => crown(2.95, 1.25, 23),
    shape: { seed: 23, trunk: [0.16, 0.05, 2.8], from: 1.3, crown: [3.0, 1.3, 1.3], limbs: 10, rise: 0.62, bark: '#776859', twig: '#5e5046' },
    typical: MAPLE,
    year: {
      buds: { bare: true, n: 750, size: 0.055, slim: 0.4, colors: ['#b4553f', '#c46a4a', '#a4483a'] },
      bloom: { bare: true, n: 1600, size: 0.13, slim: 0.46, colors: ['#b3c95f', '#a2bf58', '#c2d272', '#c9cf74'] },
      spring: { ...MAPLE, colors: ['#83bd62', '#72ad57', '#95c96f', '#68a251'] },
      summer: { ...MAPLE, colors: SUMMER_MAPLE },
      late: { ...MAPLE, colors: ['#7d9c4c', '#c98a3a', '#6b9450', '#cf6a38', '#8fa552'] },
      autumn: MAPLE,
      fall: { bare: true, n: 480, size: 0.17, slim: 0.46, colors: ['#b3522f', '#c9772f', '#8f4a2c'] },
    },
  },
  birch: {
    trunk: () => slimTrunk('birch', 3.1, 0.09),
    bark: BIRCH,
    crown: () => crown(2.9, 1.05, 31, { tall: 1.55, ring: 7, top: 4 }),
    shape: { seed: 31, trunk: [0.085, 0.018, 3.75], from: 1.15, crown: [2.95, 1.02, 1.38], limbs: 13, rise: 0.75, hang: 0.7, bark: BIRCH, twig: '#86705f' },
    typical: BIRCHEN,
    year: {
      buds: { bare: true, n: 800, size: 0.06, slim: 0.26, colors: ['#b5a45c', '#c1b36a', '#a8a65e'] },
      bloom: { bare: true, n: 1700, size: 0.1, slim: 0.46, colors: ['#b9d47c', '#a8c96c', '#c7dc90'] },
      spring: { ...BIRCHEN, colors: ['#98c266', '#a9ce74', '#88b55c', '#bbd888'] },
      summer: BIRCHEN,
      late: { ...BIRCHEN, colors: ['#a9b95c', '#c4be5a', '#93ab58', '#d3c25e'] },
      autumn: { ...BIRCHEN, colors: ['#e3b93c', '#edca55', '#d6a632', '#f0d56c'] },
      fall: { bare: true, n: 520, size: 0.12, colors: ['#d9ac3c', '#c49633', '#e4c25a'] },
    },
  },
  blossom: {
    trunk: oakTrunk,
    bark: BARK_DARK,
    crown: () => crown(2.85, 1.25, 41),
    shape: { seed: 41, trunk: [0.17, 0.06, 2.25], from: 1.15, crown: [2.85, 1.34, 1.2], limbs: 9, rise: 0.4, bark: '#735b4d', twig: '#644a42' },
    typical: CHERRY,
    year: {
      buds: { bare: true, n: 1100, size: 0.055, slim: 0.5, colors: ['#d98aa0', '#e7a5b5', '#c9788f'] },
      bloom: CHERRY,
      spring: { n: 1500, size: 0.18, slim: 0.42, colors: ['#8fbf68', '#a3cb78', '#7db05c', '#98c36f'] },
      summer: { n: 1500, size: 0.19, slim: 0.42, colors: ['#5c944f', '#6ca55a', '#4d8447', '#78ae62'] },
      late: { n: 1500, size: 0.19, slim: 0.42, colors: ['#7f9a4c', '#c08c3e', '#6c9049', '#d08040'] },
      autumn: { n: 1500, size: 0.19, slim: 0.42, colors: ['#cf6a35', '#dd8a3e', '#b9502f', '#e6a54a'] },
      fall: { bare: true, n: 460, size: 0.15, slim: 0.42, colors: ['#c4693a', '#b1552f', '#d08f45'] },
    },
  },
  fruit: {
    trunk: oakTrunk,
    bark: BARK,
    crown: () => crown(2.7, 1.15, 53),
    shape: { seed: 53, trunk: [0.16, 0.06, 2.1], from: 1.05, crown: [2.7, 1.24, 1.1], limbs: 8, rise: 0.32, bark: '#8b7b6a', twig: '#6e5f50' },
    typical: APPLE,
    year: {
      buds: { bare: true, n: 800, size: 0.06, slim: 0.4, colors: ['#a9bf74', '#bccb88', '#c9a7a4'] },
      bloom: { n: 1500, size: 0.15, slim: 0.52, colors: ['#fbf3f1', '#f6e2e4', '#ffffff', '#f2d3d8', '#b5d08c'], core: 0.72 },
      spring: { ...APPLE, colors: FRESH, fruit: undefined },
      summer: { ...APPLE, fruit: [26, '#a9bf5a', '#b9c465'] },
      late: APPLE,
      autumn: { ...APPLE, colors: ['#b3a548', '#c9b04e', '#8f9a4a', '#d0a044'], fruit: [9, '#c23b30', '#d98a3a'] },
      fall: { bare: true, n: 460, size: 0.16, colors: ['#b39a45', '#9a7a3a', '#c7ab52'] },
    },
  },
  linden: {
    trunk: () => slimTrunk('linden', 3.0, 0.085),
    bark: BARK,
    crown: () => crown(3.0, 0.95, 61, { tall: 1.1, ring: 6 }),
    shape: { seed: 61, trunk: [0.085, 0.028, 3.35], from: 1.75, crown: [3.05, 1.02, 1.18], limbs: 10, rise: 0.6, bark: '#857766', twig: '#66594d' },
    typical: LINDEN,
    year: {
      buds: { bare: true, n: 620, size: 0.055, slim: 0.4, colors: ['#a8b468', '#b7a566', '#9aa860'] },
      bloom: { bare: true, n: 1300, size: 0.13, slim: 0.46, colors: ['#a6cb70', '#96c064', '#b6d684'] },
      spring: { ...LINDEN, colors: FRESH },
      summer: LINDEN,
      late: { ...LINDEN, colors: ['#8ba552', '#b3b151', '#749a50', '#c6b652'] },
      autumn: { ...LINDEN, colors: ['#d9b03e', '#e6c355', '#c49a38', '#cfa63a'] },
      fall: { bare: true, n: 420, size: 0.15, slim: 0.44, colors: ['#c4a03c', '#a9853a', '#d6b550'] },
    },
  },
}
/** What a tree wears at a time of the year; null: nothing. No season: its most typical look */
export const dressOf = (t: Broadleaf, phase: Phase | null): Dress | null => (phase === null ? t.typical : phase === 'winter' ? null : t.year[phase])

function dressGeometry(kind: string, phase: Phase | null, d: Dress) {
  const t = BROADLEAF[kind]
  return plant(phase === null || d === t.typical ? kind : `${kind}-${phase}`, (p) => {
    if (d.bare) return p.sprout(bareTree(kind, t.shape).twigs, d)
    const c = t.crown()
    p.cloud(c, d)
    const [n, color, other] = d.fruit ?? [0, '', '']
    for (let i = 0; i < n; i++) {
      const [x, y, z, r] = c[1 + (i % (c.length - 1))]
      const a = Math.atan2(z, x) + (p.r() - 0.5) * 1.8
      const e = (p.r() - 0.6) * 1.1
      p.ball([x + Math.cos(a) * Math.cos(e) * r * 1.02, y + Math.sin(e) * r * 1.02, z + Math.sin(a) * Math.cos(e) * r * 1.02], 0.055, i % 4 ? color : other, 1)
    }
  })
}

/** Bare wood (branches.ts) */
export function Wood({ g }: { g: THREE.BufferGeometry }) {
  const batch = useContext(BatchCtx)
  return <mesh ref={batch?.add} geometry={g} material={woodMaterial} castShadow receiveShadow />
}

function BroadleafTree({ kind }: { kind: string }) {
  const t = BROADLEAF[kind]
  const phase = usePhase()
  const d = dressOf(t, phase)
  return (
    <>
      {!d || d.bare ? <Wood g={bareTree(kind, t.shape).wood} /> : <Shape g={t.trunk()} material={bark(t.bark)} />}
      {d && <Leaves g={dressGeometry(kind, phase, d)} />}
    </>
  )
}

/* ---------- evergreens ---------- */

interface Evergreen {
  trunk: () => THREE.BufferGeometry
  color: string
  leaves: () => THREE.BufferGeometry
}

const EVERGREEN: Record<string, Evergreen> = {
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

/**
 * Garden tree, about 2.6-4.3 m as drawn and scaled to its height (Item.len); the crown may reach past the footprint. Kind
 * Item.variant: oak (default), maple, birch, blossom (cherry), fruit (apple), olive, palm, pine, cypress.
 */
export function Tree({ v }: P) {
  const kind = v.opts.variant ?? ''
  const green = EVERGREEN[kind]
  const k = regularTreeScale(v.opts.len)
  // Festive lights: on the conifers of the garden (not on their pictures in the build bar)
  const lights = v.at && LIT_TREES[kind]
  return (
    <group>
      <group scale={k}>
        {green ? (
          <>
            <Shape g={green.trunk()} material={bark(green.color)} />
            <Leaves g={green.leaves()} />
          </>
        ) : (
          <BroadleafTree kind={kind !== 'linden' && BROADLEAF[kind] ? kind : 'oak'} />
        )}
      </group>
      {green && lights && <TreeLights g={green.leaves()} k={k} {...lights} />}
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
  const { cypress } = EVERGREEN
  return (
    <group>
      <TreeGrate />
      {v.opts.variant === 'columnar' ? (
        <>
          <Shape g={cypress.trunk()} material={bark(BARK_DARK)} />
          <Leaves g={cypress.leaves()} />
        </>
      ) : (
        <BroadleafTree kind="linden" />
      )}
    </group>
  )
}
