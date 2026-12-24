import { BONES } from './humanFrame'
import { clamp, distance, solidify, type Blob, type Dist, type Solid, type V3 } from './sculpt'

/*
 * From sculpted parts to one mesh: colors, the shade where parts meet (what lies deep between others gets less light),
 * which bones carry each point, and the second side of whatever a person has twice. Pure (runs in humanWorker.ts).
 */

/** Linear red, green and blue */
export type Rgb = readonly [number, number, number]
export type Weights = [bone: number, share: number][]

/** Patterns of cloth drawn by the material (humanModel.ts) */
export const PATTERNS = { none: 0, knit: 1, rib: 2, stripes: 3, hair: 4 } as const

export interface Part {
  /** What it is sculpted from... */
  blobs?: Blob[]
  /** ...or a sheet of points (the eyes): u goes around, v from row to row; far: the share of u left from afar */
  grid?: { u: number; v: number; far?: number; at: (u: number, v: number) => { p: V3; n: V3; c: Rgb } }
  /** Size of the cells of the mesh close up and from afar (m) */
  cell?: number
  far?: number
  /** Only there close up */
  near?: boolean
  /** Folds: how far the surface stands out */
  relief?: Dist
  /** Color, in the space of the part */
  paint: Rgb | ((p: V3, n: V3) => Rgb)
  rough: number
  /** Soft light at the edge of cloth, 0-1 */
  sheen?: number
  skin?: boolean
  pattern?: Exclude<keyof typeof PATTERNS, 'none'>
  /** Stripes: what their color leaves of the light the cloth between them gives back (0-1 each) */
  stripe?: Rgb
  /** Hair: where a point lies on its lock, across it and along it (0-1), for how many locks (1-8) the piece counts, and which way the hairs run there (from it the material draws the single hairs and the light on them) */
  lock?: (q: V3, n: V3) => [across: number, along: number, way: V3, wide?: number]
  /** The direction the surface faces where that is not its own (the face around the holes for the eyes) */
  facing?: (q: V3, n: V3) => V3
  /** Which bones carry a point; p: in the space of the person, q: in the space of the part */
  bind: (p: V3, q: V3) => Weights
  /** Where the space of the part lies: its origin, its size, and how far it is turned about z */
  place?: { o: V3; s: number; a?: number }
  /** The part is the right side (x < 0) of something there is on both sides */
  twin?: boolean
  /** A sheet that lies on this part: shaded like it */
  on?: Part
  /** Lies flat on what is below (a pocket, a trim): no shade falls from it */
  flat?: boolean
}

export interface BodyMesh {
  pos: Float32Array<ArrayBuffer>
  /** Normalized, four per point */
  nor: Int16Array<ArrayBuffer>
  col: Float32Array<ArrayBuffer>
  /** Roughness, sheen (hair: across and along the lock), pattern, skin (normalized) */
  fin: Uint16Array<ArrayBuffer>
  /** Hair: which way it runs; stripes: the roots of their color (normalized, four per point) */
  way: Int8Array<ArrayBuffer>
  bone: Uint8Array<ArrayBuffer>
  share: Uint8Array<ArrayBuffer>
  idx: Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer>
}

/* ---------- colors ---------- */

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
export function rgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16)
  return [linear((n >> 16) / 255), linear(((n >> 8) & 255) / 255), linear((n & 255) / 255)]
}
export const dim = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k]
export const blendRgb = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

/* ---------- the mesh ---------- */

/** The same bone on the other side of the body */
const OTHER = BONES.map((b) => (b.endsWith('N') ? BONES.indexOf(`${b.slice(0, -1)}P` as (typeof BONES)[number]) : BONES.indexOf(b)))

/** A part as the others see it: its distance in the space of the person, and a ball around it */
interface Neighbor {
  of: Part
  d: Dist
  c: V3
  r: number
}

function neighbor(part: Part): Neighbor[] {
  const own = distance(part.blobs!)
  const { o, s, a = 0 } = part.place ?? { o: [0, 0, 0] as V3, s: 1 }
  const [ca, sa] = [Math.cos(a), Math.sin(a)]
  const d: Dist = (x, y, z) => {
    const px = (x - o[0]) / s
    const py = (y - o[1]) / s
    return own(ca * px + sa * py, ca * py - sa * px, (z - o[2]) / s) * s
  }
  const solid = part.blobs!.filter((b) => !b.cut && b.r < 100)
  const lo = [0, 1, 2].map((i) => Math.min(...solid.map((b) => b.c[i] - b.r)))
  const hi = [0, 1, 2].map((i) => Math.max(...solid.map((b) => b.c[i] + b.r)))
  const m = [0, 1, 2].map((i) => (lo[i] + hi[i]) / 2)
  const c: V3 = [o[0] + s * (ca * m[0] - sa * m[1]), o[1] + s * (sa * m[0] + ca * m[1]), o[2] + s * m[2]]
  const r = Math.max(...solid.map((b) => Math.hypot(b.c[0] - m[0], b.c[1] - m[1], b.c[2] - m[2]) + b.r)) * s
  const one: Neighbor = { of: part, d, c, r }
  return part.twin ? [one, { of: part, d: (x, y, z) => d(-x, y, z), c: [-c[0], c[1], c[2]], r }] : [one]
}

/** How far a point is from the nearest part, as long as that is less than h; `but`: this part does not count */
function nearest(all: readonly Neighbor[], x: number, y: number, z: number, h: number, but?: Part) {
  let d = h
  for (const n of all) {
    if (n.of === but) continue
    const q = Math.sqrt((x - n.c[0]) ** 2 + (y - n.c[1]) ** 2 + (z - n.c[2]) ** 2) - n.r
    if (q < d) d = Math.min(d, n.d(x, y, z))
  }
  return d
}

/** 1 in the numbers of the finish */
const FULL = 65535
/** A point this deep inside another part is never seen (m) */
const HIDDEN = 0.011
/** Shade is looked for this far off the surface (m), and how much it counts */
const SHADE: [number, number][] = [[0.014, 0.42], [0.05, 0.4]]

function sheet(g: NonNullable<Part['grid']>, far: boolean): Solid & { col: Rgb[] } {
  const nu = Math.max(8, Math.round(g.u * (far ? (g.far ?? 1) : 1)))
  const pos: number[] = []
  const nor: number[] = []
  const col: Rgb[] = []
  const idx: number[] = []
  for (let j = 0; j <= g.v; j++)
    for (let i = 0; i <= nu; i++) {
      const { p, n, c } = g.at(i / nu, j / g.v)
      pos.push(...p)
      nor.push(...n)
      col.push(c)
      if (i < nu && j < g.v) {
        const a = j * (nu + 1) + i
        idx.push(a, a + nu + 1, a + 1, a + 1, a + nu + 1, a + nu + 2)
      }
    }
  // Whichever way u and v run: the front of the triangles is where the normals point
  let out = 0
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3]
    const [ux, uy, uz] = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]]
    const [vx, vy, vz] = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]]
    out += (uy * vz - uz * vy) * nor[a] + (uz * vx - ux * vz) * nor[a + 1] + (ux * vy - uy * vx) * nor[a + 2]
  }
  if (out < 0) for (let t = 0; t < idx.length; t += 3) [idx[t + 1], idx[t + 2]] = [idx[t + 2], idx[t + 1]]
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), idx: new Uint32Array(idx), col }
}

/** Every point takes on half of what its neighbors have (k numbers a point): with few points a dark or a crooked one would show as a blot */
function soften(v: Float32Array, k: number, idx: Uint32Array) {
  const sum = new Float32Array(v.length)
  const count = new Uint16Array(v.length / k)
  for (let t = 0; t < idx.length; t++) {
    const [a, b] = [idx[t], idx[t % 3 === 2 ? t - 2 : t + 1]]
    count[a]++
    count[b]++
    for (let j = 0; j < k; j++) {
      sum[a * k + j] += v[b * k + j]
      sum[b * k + j] += v[a * k + j]
    }
  }
  for (let i = 0; i < v.length; i++) {
    const c = count[Math.floor(i / k)]
    if (c) v[i] = (v[i] + sum[i] / c) / 2
  }
}

export function sculptParts(parts: readonly Part[], far: boolean): BodyMesh {
  const live = parts.filter((p) => !(far && p.near))
  const all = live.filter((p) => p.blobs).flatMap(neighbor)
  const shading = all.filter((n) => !n.of.flat)
  const pos: number[] = []
  const nor: number[] = []
  const col: number[] = []
  const fin: number[] = []
  const way: number[] = []
  const bone: number[] = []
  const share: number[] = []
  const idx: number[] = []
  for (const part of live) {
    const painted = part.grid ? sheet(part.grid, far) : null
    const cell = part.cell ?? 0.01
    const solid: Solid = painted ?? solidify(part.blobs!, far ? (part.far ?? cell * 2.2) : cell, part.relief)
    const { o, s, a = 0 } = part.place ?? { o: [0, 0, 0] as V3, s: 1 }
    const [ca, sa] = [Math.cos(a), Math.sin(a)]
    const n = solid.pos.length / 3
    const start = pos.length / 3
    const hidden = new Uint8Array(n)
    const shades = new Float32Array(n)
    const paints: Rgb[] = []
    if (far && part.lock) soften(solid.nor, 3, solid.idx)
    const finish = [part.rough, part.sheen ?? 0, PATTERNS[part.pattern ?? 'none'] / 8, part.skin ? 1 : 0].map((v) => Math.round(clamp(v) * FULL))
    for (let i = 0; i < n; i++) {
      const q: V3 = [solid.pos[i * 3], solid.pos[i * 3 + 1], solid.pos[i * 3 + 2]]
      let m: V3 = [solid.nor[i * 3], solid.nor[i * 3 + 1], solid.nor[i * 3 + 2]]
      if (part.facing) m = part.facing(q, m)
      const p: V3 = [o[0] + s * (ca * q[0] - sa * q[1]), o[1] + s * (sa * q[0] + ca * q[1]), o[2] + s * q[2]]
      const v: V3 = [ca * m[0] - sa * m[1], sa * m[0] + ca * m[1], m[2]]
      paints.push(painted ? painted.col[i] : typeof part.paint === 'function' ? part.paint(q, m) : part.paint)
      if (!painted || part.on) {
        const own = part.on ?? part
        if (!painted && nearest(all, p[0], p[1], p[2], 0.02, own) < -HIDDEN) hidden[i] = 1
        for (const [h, k] of SHADE) shades[i] += k * clamp((h - nearest(shading, p[0] + v[0] * h, p[1] + v[1] * h, p[2] + v[2] * h, h)) / h)
      }
      pos.push(p[0], p[1], p[2])
      nor.push(v[0], v[1], v[2], 0)
      if (part.lock) {
        const [across, along, [x, y, z], wide = 1] = part.lock(q, m)
        fin.push(Math.round(clamp(across) * FULL), Math.round(clamp(along) * FULL), finish[2], 0)
        way.push(ca * x - sa * y, sa * x + ca * y, z, (wide - 1) / 7)
      } else {
        fin.push(...finish)
        const [r, g, b] = part.stripe ?? [0, 0, 0]
        way.push(Math.sqrt(r), Math.sqrt(g), Math.sqrt(b), 0)
      }
      const held = part
        .bind(p, q)
        .filter((h) => h[1] > 0.004)
        .sort((x, y) => y[1] - x[1])
        .slice(0, 4)
      const sum = held.reduce((t, h) => t + h[1], 0) || 1
      let left = 255
      for (let k = 3; k > 0; k--) {
        const part255 = held[k] ? Math.round((held[k][1] / sum) * 255) : 0
        left -= part255
        bone[(start + i) * 4 + k] = held[k]?.[0] ?? 0
        share[(start + i) * 4 + k] = part255
      }
      bone[(start + i) * 4] = held[0]?.[0] ?? 0
      share[(start + i) * 4] = left
    }
    if (far) for (let pass = 0; pass < 2; pass++) soften(shades, 1, solid.idx)
    for (let i = 0; i < n; i++) {
      const [c, shade] = [paints[i], shades[i]]
      // Light that finds its way into a fold of skin is red
      col.push(...(part.skin ? [c[0] * (1 - shade * 0.62), c[1] * (1 - shade * 0.78), c[2] * (1 - shade * 0.8)] : dim(c, 1 - shade * 0.92)))
    }
    const from = idx.length
    for (let t = 0; t < solid.idx.length; t += 3) {
      const [x, y, z] = [solid.idx[t], solid.idx[t + 1], solid.idx[t + 2]]
      if (hidden[x] && hidden[y] && hidden[z]) continue
      idx.push(start + x, start + y, start + z)
    }
    if (part.twin) {
      const to = idx.length
      for (let i = start; i < start + n; i++) {
        pos.push(-pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2])
        nor.push(-nor[i * 4], nor[i * 4 + 1], nor[i * 4 + 2], 0)
        col.push(col[i * 3], col[i * 3 + 1], col[i * 3 + 2])
        way.push(way[i * 4] * (part.stripe ? 1 : -1), way[i * 4 + 1], way[i * 4 + 2], way[i * 4 + 3])
        for (let k = 0; k < 4; k++) {
          fin.push(fin[i * 4 + k])
          bone.push(OTHER[bone[i * 4 + k]])
          share.push(share[i * 4 + k])
        }
      }
      for (let t = from; t < to; t += 3) idx.push(idx[t] + n, idx[t + 2] + n, idx[t + 1] + n)
    }
  }
  return compact({ pos, nor, col, fin, way, bone, share, idx })
}

type Lists = Record<keyof BodyMesh, number[]>
/** Leaves out the points no triangle uses (what lies hidden inside the clothes) */
function compact(m: Lists): BodyMesh {
  const n = m.pos.length / 3
  const to = new Int32Array(n).fill(-1)
  let count = 0
  for (const i of m.idx) if (to[i] < 0) to[i] = count++
  const pos = new Float32Array(count * 3)
  const nor = new Int16Array(count * 4)
  const col = new Float32Array(count * 3)
  const fin = new Uint16Array(count * 4)
  const way = new Int8Array(count * 4)
  const bone = new Uint8Array(count * 4)
  const share = new Uint8Array(count * 4)
  for (let i = 0; i < n; i++) {
    const j = to[i]
    if (j < 0) continue
    for (let k = 0; k < 3; k++) {
      pos[j * 3 + k] = m.pos[i * 3 + k]
      col[j * 3 + k] = m.col[i * 3 + k]
    }
    for (let k = 0; k < 4; k++) {
      nor[j * 4 + k] = Math.round(clamp(m.nor[i * 4 + k], -1, 1) * 32767)
      fin[j * 4 + k] = m.fin[i * 4 + k]
      way[j * 4 + k] = Math.round(clamp(m.way[i * 4 + k], -1, 1) * 127)
      bone[j * 4 + k] = m.bone[i * 4 + k]
      share[j * 4 + k] = m.share[i * 4 + k]
    }
  }
  const idx = count < 65536 ? new Uint16Array(m.idx.length) : new Uint32Array(m.idx.length)
  for (let t = 0; t < m.idx.length; t++) idx[t] = to[m.idx[t]]
  return { pos, nor, col, fin, way, bone, share, idx }
}
