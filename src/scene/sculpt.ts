/*
 * Sculpting in code (the bodies, faces, hair and clothes of the people: scene/humanBody.ts). A part is a list of soft shapes
 * (balls, eggs, limbs, columns with a profile) that melt into each other, each described by its distance: below zero inside,
 * above zero outside. Where the distance is zero is the skin of the part; surface nets turn it into a mesh whose normals come
 * from the shapes themselves, so few triangles still look smooth. Plain numbers, no three.js.
 */

export type V3 = readonly [number, number, number]
export type Dist = (x: number, y: number, z: number) => number

export interface Blob {
  d: Dist
  /** A ball around the shape: what is farther away does not ask it */
  c: V3
  r: number
  /** How softly it melts into the shapes before it (m) */
  k: number
  /** Long shapes: the corners of the box they lie in (a ball around them would reach far beyond) */
  box?: readonly [V3, V3]
  /** The same shape with only what matters near a point */
  near?: (x: number, y: number, z: number, reach: number) => Blob | null
  /** Carves instead of adding */
  cut?: boolean
}

export interface Solid {
  pos: Float32Array
  nor: Float32Array
  idx: Uint32Array
}

const FAR = 1e3
/** Radius of a shape without an end (a plane): it is always asked */
/** The direction a surface faces at a point (h: how finely it is looked at) */
export function facing(d: Dist, [x, y, z]: V3, h = 0.0012): V3 {
  const [a, b, c] = [d(x + h, y, z) - d(x - h, y, z), d(x, y + h, z) - d(x, y - h, z), d(x, y, z + h) - d(x, y, z - h)]
  const l = len(a, b, c) || 1
  return [a / l, b / l, c / l]
}

export const FAR_AWAY = FAR
const len = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z)
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x)
/** 0 below a, 1 above b, soft in between */
export const step = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const lerp3 = (a: V3, b: V3, t: number): V3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]
export const add3 = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const flip = (p: V3): V3 => [-p[0], p[1], p[2]]

/** Smaller of two distances with a soft transition k wide */
export function soft(a: number, b: number, k: number) {
  if (k <= 0) return a < b ? a : b
  const h = k - Math.abs(a - b)
  return (a < b ? a : b) - (h > 0 ? (h * h) / (4 * k) : 0)
}

/** Rows of the inverse of a rotation given as Euler angles (radians, XYZ like three.js) */
function turn(r: V3 | undefined) {
  if (!r) return null
  const [a, b, c] = [Math.cos(r[0]), Math.cos(r[1]), Math.cos(r[2])]
  const [d, e, f] = [Math.sin(r[0]), Math.sin(r[1]), Math.sin(r[2])]
  // columns of X * Y * Z are the rows of its inverse
  return [b * c, a * f + d * e * c, d * f - a * e * c, -b * f, a * c - d * e * f, d * c + a * e * f, e, -d * b, a * b]
}

/* ---------- shapes ---------- */

export const ball = (c: V3, r: number, k = 0.02): Blob => ({ c, r, k, d: (x, y, z) => len(x - c[0], y - c[1], z - c[2]) - r })

/** An ellipsoid with these radii */
export function egg(c: V3, r: V3, k = 0.02, rot?: V3): Blob {
  const m = turn(rot)
  const [rx, ry, rz] = r
  const least = Math.min(rx, ry, rz)
  return {
    c,
    r: Math.max(rx, ry, rz),
    k,
    d: (x, y, z) => {
      let px = x - c[0]
      let py = y - c[1]
      let pz = z - c[2]
      if (m) {
        const [a, b, e] = [px, py, pz]
        px = m[0] * a + m[1] * b + m[2] * e
        py = m[3] * a + m[4] * b + m[5] * e
        pz = m[6] * a + m[7] * b + m[8] * e
      }
      const ax = px / rx
      const ay = py / ry
      const az = pz / rz
      const k0 = len(ax, ay, az)
      const k1 = len(ax / rx, ay / ry, az / rz)
      return k1 < 1e-6 ? -least : (k0 * (k0 - 1)) / k1
    },
  }
}

/** A box with these half sizes and rounded edges */
export function slab(c: V3, h: V3, round: number, k = 0.01, rot?: V3): Blob {
  const m = turn(rot)
  return {
    c,
    r: len(h[0], h[1], h[2]),
    k,
    d: (x, y, z) => {
      let px = x - c[0]
      let py = y - c[1]
      let pz = z - c[2]
      if (m) {
        const [a, b, e] = [px, py, pz]
        px = m[0] * a + m[1] * b + m[2] * e
        py = m[3] * a + m[4] * b + m[5] * e
        pz = m[6] * a + m[7] * b + m[8] * e
      }
      const qx = Math.abs(px) - h[0] + round
      const qy = Math.abs(py) - h[1] + round
      const qz = Math.abs(pz) - h[2] + round
      return len(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - round
    },
  }
}

/** Distance to a cone with round ends between two points */
function cone(a: V3, b: V3, ra: number, rb: number): Dist {
  const bx = b[0] - a[0]
  const by = b[1] - a[1]
  const bz = b[2] - a[2]
  const l2 = Math.max(1e-9, bx * bx + by * by + bz * bz)
  const rr = ra - rb
  const a2 = l2 - rr * rr
  const il2 = 1 / l2
  const s = Math.sign(rr) * rr * rr
  return (x, y, z) => {
    const px = x - a[0]
    const py = y - a[1]
    const pz = z - a[2]
    const h = px * bx + py * by + pz * bz
    const e = h - l2
    const qx = px * l2 - bx * h
    const qy = py * l2 - by * h
    const qz = pz * l2 - bz * h
    const x2 = qx * qx + qy * qy + qz * qz
    const y2 = h * h * l2
    const z2 = e * e * l2
    const kk = s * x2
    if (Math.sign(e) * a2 * z2 > kk) return Math.sqrt(x2 + z2) * il2 - rb
    if (Math.sign(h) * a2 * y2 < kk) return Math.sqrt(x2 + y2) * il2 - ra
    return (Math.sqrt(x2 * a2 * il2) + h * rr) * il2 - ra
  }
}

/** A sleeve or a trouser leg: a cone with flat ends from a to b, its edges rounded by `round` */
export function rod(a: V3, b: V3, ra: number, rb: number, k = 0.02, round = 0.004): Blob {
  const L = len(b[0] - a[0], b[1] - a[1], b[2] - a[2])
  const [ux, uy, uz] = [(b[0] - a[0]) / L, (b[1] - a[1]) / L, (b[2] - a[2]) / L]
  const slope = 1 / Math.sqrt(1 + ((ra - rb) / L) ** 2)
  return {
    c: lerp3(a, b, 0.5),
    r: len(L / 2, Math.max(ra, rb), 0),
    k,
    d: (x, y, z) => {
      const px = x - a[0]
      const py = y - a[1]
      const pz = z - a[2]
      const h = px * ux + py * uy + pz * uz
      const side = (len(px - ux * h, py - uy * h, pz - uz * h) - mix(ra, rb, clamp(h / L))) * slope
      return -soft(-side, Math.min(h, L - h), round)
    },
  }
}

const around = (pts: readonly V3[], rad: readonly number[]) => {
  const c = [0, 1, 2].map((i) => pts.reduce((s, p) => s + p[i], 0) / pts.length) as unknown as V3
  const at = (f: (...v: number[]) => number, s: number) => [0, 1, 2].map((i) => f(...pts.map((p, j) => p[i] + s * rad[j]))) as unknown as V3
  return { c, r: Math.max(...pts.map((p, i) => len(p[0] - c[0], p[1] - c[1], p[2] - c[2]) + rad[i])), box: [at(Math.min, -1), at(Math.max, 1)] as const }
}

/** At least this far away: from the box around the shape, or from the ball */
export function atLeast(b: Blob, x: number, y: number, z: number) {
  if (!b.box) return len(x - b.c[0], y - b.c[1], z - b.c[2]) - b.r
  const [lo, hi] = b.box
  return len(Math.max(lo[0] - x, 0, x - hi[0]), Math.max(lo[1] - y, 0, y - hi[1]), Math.max(lo[2] - z, 0, z - hi[2]))
}

/** A shape made of pieces in a row (the nearest one counts); near a point only the pieces there are asked */
function chain(seg: { d: Dist; c: V3; r: number }[], join: number, rest: Omit<Blob, 'd' | 'near'>): Blob {
  const d = (list: typeof seg): Dist => {
    if (list.length === 1) return list[0].d
    return (x, y, z) => {
      let m = FAR
      for (const s of list) {
        if (len(x - s.c[0], y - s.c[1], z - s.c[2]) - s.r > m + join) continue
        const e = s.d(x, y, z)
        m = join ? soft(m, e, join) : Math.min(m, e)
      }
      return m
    }
  }
  return {
    ...rest,
    d: d(seg),
    near: (x, y, z, reach) => {
      const list = seg.filter((s) => len(x - s.c[0], y - s.c[1], z - s.c[2]) - s.r < reach)
      return list.length ? { ...rest, d: d(list) } : null
    },
  }
}

/** A limb: a cone with round ends from a to b */
export const limb = (a: V3, b: V3, ra: number, rb: number, k = 0.02): Blob => ({ ...around([a, b], [ra, rb]), k, d: cone(a, b, ra, rb) })

/** A smooth curve through the points, `n` pieces between two of them */
export function curve(pts: readonly V3[], n: number): V3[] {
  const out: V3[] = []
  for (let i = 0; i + 1 < pts.length; i++) {
    const [p0, p1, p2, p3] = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)]]
    for (let j = 0; j < n; j++) {
      const t = j / n
      const at = (q: number) => {
        const [a, b, c, d] = [p0[q], p1[q], p2[q], p3[q]]
        return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t)
      }
      out.push([at(0), at(1), at(2)])
    }
  }
  out.push(pts[pts.length - 1])
  return out
}

/** The same for a row of numbers */
export const spread = (v: readonly number[], n: number) => curve(v.map((x) => [x, 0, 0] as V3), n).map((p) => p[0])

/** A string of limbs along a curve, thick as the numbers say: strands of hair, brows, cords, fingers */
export function strand(pts: readonly V3[], rad: readonly number[], o: { k?: number; n?: number; join?: number } = {}): Blob {
  const n = o.n ?? 3
  const p = curve(pts, n)
  const r = spread(rad, n).map((x) => Math.max(0.0006, x))
  const seg = p.slice(1).map((b, i) => ({ d: cone(p[i], b, r[i], r[i + 1]), c: lerp3(p[i], b, 0.5), r: len(b[0] - p[i][0], b[1] - p[i][1], b[2] - p[i][2]) / 2 + Math.max(r[i], r[i + 1]) }))
  return chain(seg, o.join ?? 0, { ...around(p, r), k: o.k ?? 0.01 })
}

/** Where a point lies on a ribbon: across it (-1 to 1 from edge to edge), along it (0 to 1), which way it runs there, and for how many locks the piece counts */
export type OnRibbon = (x: number, y: number, z: number) => [across: number, along: number, way: V3, wide?: number]

/**
 * A flat lock along a curve: broad on the surface it lies on, thin away from it (from the point `heart`, or the way `out`
 * says for each point). Hair in sheets instead of ropes; with `box` a band of cloth with straight edges.
 */
export function ribbon(pts: readonly V3[], wide: readonly number[], thick: readonly number[], heart: V3, o: { k?: number; n?: number; out?: readonly V3[]; box?: boolean } = {}): Blob & { on: OnRibbon } {
  const n = o.n ?? 3
  const p = curve(pts, n)
  const w = spread(wide, n).map((x) => Math.max(0.0008, x))
  const t = spread(thick, n).map((x) => Math.max(0.0007, x))
  const outs = o.out && curve(o.out, n)
  const seg = p.slice(1).map((b, i) => {
    const a = p[i]
    const L = len(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1e-6
    const [ux, uy, uz] = [(b[0] - a[0]) / L, (b[1] - a[1]) / L, (b[2] - a[2]) / L]
    // Away from the heart, at a right angle to the lock; what is left is its breadth
    const m = lerp3(a, b, 0.5)
    let [ox, oy, oz] = outs ? lerp3(outs[i], outs[i + 1], 0.5) : [m[0] - heart[0], m[1] - heart[1], m[2] - heart[2]]
    const along = ox * ux + oy * uy + oz * uz
    ;[ox, oy, oz] = [ox - along * ux, oy - along * uy, oz - along * uz]
    const l = len(ox, oy, oz) || 1
    ;[ox, oy, oz] = [ox / l, oy / l, oz / l]
    const [sx, sy, sz] = [uy * oz - uz * oy, uz * ox - ux * oz, ux * oy - uy * ox]
    const d: Dist = (x, y, z) => {
      const px = x - a[0]
      const py = y - a[1]
      const pz = z - a[2]
      const h = px * ux + py * uy + pz * uz
      const f = clamp(h / L)
      const over = h - f * L
      const W = mix(w[i], w[i + 1], f)
      const T = mix(t[i], t[i + 1], f)
      const s = px * sx + py * sy + pz * sz
      const q = px * ox + py * oy + pz * oz
      if (o.box) {
        const e = T * 0.55
        const [a, b, c] = [Math.abs(s) - W + e, Math.abs(q) - T + e, Math.abs(over) - T + e]
        return len(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - e
      }
      // Full in the middle, flatter toward the edges, and round there
      const r = Math.min(T, W) * 0.62
      const inner = Math.max(1e-4, W - r)
      const e = Math.min(1, Math.abs(s) / inner)
      return len(Math.max(0, Math.abs(s) - inner), q, over) - r - (T - r) * (1 - e * e)
    }
    return { d, c: m, r: L / 2 + Math.max(w[i], w[i + 1], t[i], t[i + 1]), a, u: [ux, uy, uz], s: [sx, sy, sz], L, i }
  })
  const on: OnRibbon = (x, y, z) => {
    let best = seg[0]
    let m = Infinity
    for (const g of seg) {
      const e = g.d(x, y, z)
      if (e < m) [m, best] = [e, g]
    }
    const { a, u, s, L, i } = best
    const f = clamp(((x - a[0]) * u[0] + (y - a[1]) * u[1] + (z - a[2]) * u[2]) / L)
    // Halfway to the next piece the lock already runs halfway like it
    const next = seg[clamp(f < 0.5 ? i - 1 : i + 1, 0, seg.length - 1)].u
    const way = lerp3(u as unknown as V3, next as unknown as V3, Math.abs(f - 0.5))
    return [clamp(((x - a[0]) * s[0] + (y - a[1]) * s[1] + (z - a[2]) * s[2]) / mix(w[i], w[i + 1], f), -1, 1), (i + f) / seg.length, way]
  }
  return { ...chain(seg, 0, { ...around(p, w.map((v, i) => Math.max(v, t[i]))), k: o.k ?? 0.008 }), on }
}

/** One height of a column: half width and half depth there, where its middle is, and how boxy it is (2 round, 4 square) */
export interface Row {
  y: number
  rx: number
  rz: number
  x?: number
  z?: number
  n?: number
}

const ROWS = 40
/** A column with a profile (a torso, a skirt, a collar), flat at both ends with edges rounded by `round` */
export function column(rows: readonly Row[], o: { k?: number; round?: number } = {}): Blob {
  const n = 6
  const get = (f: (r: Row) => number) => spread(rows.map(f), n)
  const ys = get((r) => r.y)
  const cols = [get((r) => r.rx), get((r) => r.rz), get((r) => r.x ?? 0), get((r) => r.z ?? 0), get((r) => r.n ?? 2)]
  const y0 = Math.min(rows[0].y, rows[rows.length - 1].y)
  const y1 = Math.max(rows[0].y, rows[rows.length - 1].y)
  // The profile at even heights
  const table = cols.map((c) => {
    const out = new Float64Array(ROWS + 1)
    for (let i = 0, j = 0; i <= ROWS; i++) {
      const y = mix(y0, y1, i / ROWS)
      const up = ys[ys.length - 1] > ys[0]
      while (j + 2 < ys.length && (up ? ys[j + 1] < y : ys[ys.length - 2 - j] < y)) j++
      const [a, b] = up ? [j, j + 1] : [ys.length - 1 - j, ys.length - 2 - j]
      out[i] = mix(c[a], c[b], clamp((y - ys[a]) / (ys[b] - ys[a] || 1)))
    }
    return out
  })
  const round = o.round ?? 0.01
  const wide = Math.max(...rows.map((r) => Math.max(r.rx + Math.abs(r.x ?? 0), r.rz + Math.abs(r.z ?? 0))))
  const [tx, tz, cx, cz, tn] = table
  return {
    c: [0, (y0 + y1) / 2, 0],
    r: len(wide, (y1 - y0) / 2, 0) + 0.02,
    k: o.k ?? 0.02,
    d: (x, y, z) => {
      const t = clamp((y - y0) / (y1 - y0)) * ROWS
      const i = Math.min(ROWS - 1, Math.floor(t))
      const f = t - i
      const rx = mix(tx[i], tx[i + 1], f)
      const rz = mix(tz[i], tz[i + 1], f)
      const e = mix(tn[i], tn[i + 1], f)
      const ax = Math.abs(x - mix(cx[i], cx[i + 1], f)) / rx
      const az = Math.abs(z - mix(cz[i], cz[i + 1], f)) / rz
      let side: number
      if (e < 2.02) {
        const k0 = Math.sqrt(ax * ax + az * az)
        const k1 = Math.sqrt((ax * ax) / (rx * rx) + (az * az) / (rz * rz))
        side = k1 < 1e-6 ? -Math.min(rx, rz) : (k0 * (k0 - 1)) / k1
      } else side = (Math.pow(Math.pow(ax, e) + Math.pow(az, e), 1 / e) - 1) * Math.min(rx, rz)
      return -soft(-side, Math.min(y - y0, y1 - y), round)
    },
  }
}

/** A ring (its hole along y before the rotation), wider one way than the other when rx and rz differ */
export function ring(c: V3, rx: number, rz: number, tube: number, k = 0.01, rot?: V3, flat = 1): Blob {
  const m = turn(rot)
  return {
    c,
    r: Math.max(rx, rz) + tube,
    k,
    d: (x, y, z) => {
      let px = x - c[0]
      let py = y - c[1]
      let pz = z - c[2]
      if (m) {
        const [a, b, e] = [px, py, pz]
        px = m[0] * a + m[1] * b + m[2] * e
        py = m[3] * a + m[4] * b + m[5] * e
        pz = m[6] * a + m[7] * b + m[8] * e
      }
      const ax = px / rx
      const az = pz / rz
      const k0 = Math.sqrt(ax * ax + az * az)
      const k1 = Math.sqrt((ax * ax) / (rx * rx) + (az * az) / (rz * rz))
      const side = k1 < 1e-6 ? -Math.min(rx, rz) : (k0 * (k0 - 1)) / k1
      const up = py / flat
      return Math.sqrt(side * side + up * up) - tube
    },
  }
}

/** Everything on the side of the plane the normal points away from; as a cut it takes the half the normal points away from */
export const half = (o: V3, n: V3, k = 0.01): Blob => {
  const l = len(n[0], n[1], n[2])
  return { c: o, r: FAR, k, d: (x, y, z) => ((x - o[0]) * n[0] + (y - o[1]) * n[1] + (z - o[2]) * n[2]) / l }
}

/** The shape carves instead of adding */
export const carve = (b: Blob, k = b.k): Blob => ({ ...b, k, cut: true })
export const mirrored = (b: Blob): Blob => ({
  ...b,
  c: flip(b.c),
  d: (x, y, z) => b.d(-x, y, z),
  box: b.box && [[-b.box[1][0], b.box[0][1], b.box[0][2]], [-b.box[0][0], b.box[1][1], b.box[1][2]]],
  near: b.near && ((x, y, z, reach) => {
    const n = b.near!(-x, y, z, reach)
    return n && mirrored(n)
  }),
})
/** The shape and its twin on the other side of the body */
export const both = (b: Blob): Blob[] => [b, mirrored(b)]
/** Only what lies inside the second shape too (a pocket: the sweater a little thicker, inside a box) */
export const within = (a: Dist, box: Blob, k = 0.004): Blob => ({ c: box.c, r: box.r, k: 0, d: (x, y, z) => -soft(-a(x, y, z), -box.d(x, y, z), k) })

/* ---------- the whole part ---------- */

function field(list: readonly Blob[], x: number, y: number, z: number) {
  let d = FAR
  for (const b of list) {
    const e = b.d(x, y, z)
    d = b.cut ? -soft(-d, e, b.k) : soft(d, e, b.k)
  }
  return d
}

/** Distance to a part: its shapes in order, each asked only near it */
export function distance(list: readonly Blob[]): Dist {
  const k = Math.max(0.01, ...list.map((b) => b.k))
  return (x, y, z) => {
    let d = FAR
    for (const b of list) {
      // Farther away than the nearest one and its transition: cannot change anything
      if (!b.cut && b.r < FAR && atLeast(b, x, y, z) > d + k) continue
      const e = b.d(x, y, z)
      d = b.cut ? -soft(-d, e, b.k) : soft(d, e, b.k)
    }
    return d
  }
}

/** Goes from a point along a direction until it meets the part; the point where it does (or the start, if it never does) */
export function touch(d: Dist, from: V3, dir: V3, reach = 0.5): V3 {
  const l = len(dir[0], dir[1], dir[2])
  let t = 0
  for (let i = 0; i < 60 && t < reach; i++) {
    const e = d(from[0] + (dir[0] / l) * t, from[1] + (dir[1] / l) * t, from[2] + (dir[2] / l) * t)
    if (e < 0.0003) break
    t += Math.max(0.0004, e * 0.8)
  }
  return t < reach ? [from[0] + (dir[0] / l) * t, from[1] + (dir[1] / l) * t, from[2] + (dir[2] / l) * t] : from
}

/** Cells along one side of a block: blocks the surface does not pass through are skipped as a whole */
const B = 4

/** The mesh of a part with cells of this size (m). relief: how much farther out the surface lies there (folds, knit) */
export function solidify(blobs: readonly Blob[], cell: number, relief?: Dist): Solid {
  const solid = blobs.filter((b) => !b.cut && b.r < FAR)
  const lo = [0, 1, 2].map((i) => Math.min(...solid.map((b) => (b.box ? b.box[0][i] : b.c[i] - b.r) - b.k * 0.3)) - cell * 2)
  const hi = [0, 1, 2].map((i) => Math.max(...solid.map((b) => (b.box ? b.box[1][i] : b.c[i] + b.r) + b.k * 0.3)) + cell * 2)
  const n = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / cell / B) * B)
  const [nx, ny, nz] = n
  const sx = nx + 1
  const sxy = sx * (ny + 1)
  const val = new Float32Array(sxy * (nz + 1)).fill(NaN)
  const cellAt = new Int32Array(sxy * (nz + 1)).fill(-1)
  const diag = (B * cell * Math.sqrt(3)) / 2
  const widest = Math.max(0.005, ...blobs.map((b) => b.k))
  const pos: number[] = []
  const nor: number[] = []
  const at: number[] = []
  const off = [0, 1, sx, sx + 1, sxy, sxy + 1, sxy + sx, sxy + sx + 1]
  // The twelve edges of a cell as pairs of corners
  const E = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7]
  const v = new Float32Array(8)
  const h = cell * 0.3
  for (let bz = 0; bz < nz; bz += B)
    for (let by = 0; by < ny; by += B)
      for (let bx = 0; bx < nx; bx += B) {
        const mx = lo[0] + (bx + B / 2) * cell
        const my = lo[1] + (by + B / 2) * cell
        const mz = lo[2] + (bz + B / 2) * cell
        const reach = diag + widest * 1.3 + cell
        const near: Blob[] = []
        for (const b of blobs) {
          if (b.r < FAR && atLeast(b, mx, my, mz) >= reach) continue
          const n = b.near ? b.near(mx, my, mz, reach + 0.01) : b
          if (n) near.push(n)
        }
        const f: Dist = relief ? (x, y, z) => field(near, x, y, z) - relief(x, y, z) : (x, y, z) => field(near, x, y, z)
        const mid = near.some((b) => !b.cut) ? f(mx, my, mz) : FAR
        if (Math.abs(mid) > diag * 1.7) continue
        for (let k = 0; k <= B; k++)
          for (let j = 0; j <= B; j++)
            for (let i = 0; i <= B; i++) {
              const q = bx + i + (by + j) * sx + (bz + k) * sxy
              if (Number.isNaN(val[q])) val[q] = f(lo[0] + (bx + i) * cell, lo[1] + (by + j) * cell, lo[2] + (bz + k) * cell)
            }
        for (let k = 0; k < B; k++)
          for (let j = 0; j < B; j++)
            for (let i = 0; i < B; i++) {
              const q = bx + i + (by + j) * sx + (bz + k) * sxy
              let inside = 0
              for (let c = 0; c < 8; c++) {
                v[c] = val[q + off[c]]
                if (v[c] < 0) inside++
              }
              if (inside === 0 || inside === 8) continue
              let [px, py, pz, m] = [0, 0, 0, 0]
              for (let e = 0; e < 24; e += 2) {
                const a = E[e]
                const b = E[e + 1]
                if (v[a] < 0 === v[b] < 0) continue
                const t = v[a] / (v[a] - v[b])
                px += mix(a & 1, b & 1, t)
                py += mix((a >> 1) & 1, (b >> 1) & 1, t)
                pz += mix(a >> 2, b >> 2, t)
                m++
              }
              let x = lo[0] + (bx + i + px / m) * cell
              let y = lo[1] + (by + j + py / m) * cell
              let z = lo[2] + (bz + k + pz / m) * cell
              let [gx, gy, gz] = [0, 1, 0]
              // Onto the surface itself, then the direction it faces there
              for (let pass = 0; pass < 2; pass++) {
                const a = f(x + h, y - h, z - h)
                const b = f(x - h, y - h, z + h)
                const c = f(x - h, y + h, z - h)
                const d = f(x + h, y + h, z + h)
                gx = a - b - c + d
                gy = -a - b + c + d
                gz = -a + b - c + d
                const g2 = gx * gx + gy * gy + gz * gz
                if (g2 < 1e-14) break
                if (pass === 0) {
                  // The four values average to the distance here; their differences are 4 h times its slope
                  const s = Math.max(-1, Math.min(1, ((a + b + c + d) / 4 / g2) * 4 * h * (Math.sqrt(g2) / cell))) * (cell / Math.sqrt(g2))
                  x -= gx * s
                  y -= gy * s
                  z -= gz * s
                }
              }
              const l = len(gx, gy, gz) || 1
              cellAt[q] = pos.length / 3
              pos.push(x, y, z)
              nor.push(gx / l, gy / l, gz / l)
              at.push(q)
            }
      }
  const idx: number[] = []
  const quad = (a: number, b: number, c: number, d: number, out: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return
    const e = (p: number, q: number) => len(pos[p * 3] - pos[q * 3], pos[p * 3 + 1] - pos[q * 3 + 1], pos[p * 3 + 2] - pos[q * 3 + 2])
    if (e(a, c) <= e(b, d)) idx.push(...(out ? [a, b, c, a, c, d] : [a, c, b, a, d, c]))
    else idx.push(...(out ? [a, b, d, b, c, d] : [a, d, b, b, d, c]))
  }
  for (const q of at) {
    const a = val[q] < 0
    if (a !== val[q + 1] < 0) quad(cellAt[q - sx - sxy], cellAt[q - sxy], cellAt[q], cellAt[q - sx], a)
    if (a !== val[q + sx] < 0) quad(cellAt[q - 1 - sxy], cellAt[q - 1], cellAt[q], cellAt[q - sxy], a)
    if (a !== val[q + sxy] < 0) quad(cellAt[q - 1 - sx], cellAt[q - sx], cellAt[q], cellAt[q - 1], a)
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), idx: new Uint32Array(idx) }
}
