import { BONE, FRAMES, TAIL, type Bone } from './humanFrame'
import type { HairStyle, Look } from './humanLook'
import { blendRgb, dim, rgb, type Part, type Rgb } from './humanParts'
import { atLeast, ball, both, carve, curve, distance, egg, FAR_AWAY, half, mix, ribbon, ring, slab, step, strand, type Blob, type Dist, type OnRibbon, type V3 } from './sculpt'

/*
 * Hair: a cap over the skull that ends at the hairline, and flat locks laid over it that overlap like sheets and melt into
 * each other; the single hairs and the light on them are drawn by the material (humanModel.ts), which gets from every point
 * where it lies on its lock and which way the hairs run there. In the space of the head (origin at its joint, a head of
 * size 1). Long hair rests on the shoulders (the chest carries it), a ponytail hangs on its own joint.
 */

const C: V3 = [0, 0.134, -0.012]
const R: V3 = [0.0855, 0.0935, 0.0995]
const DEG = Math.PI / 180

/** The bare skull of whoever is being made: hair lies on it, wherever it is */
let skull: Dist = () => 1
/** Their shoulder in its clothes, a ball around the joint (its x to both sides): long hair falls in front of it or behind it */
export interface Shoulder {
  at: V3
  r: number
}
let shoulder: Shoulder = { at: [9, 0, 0], r: 0 }

/** A point over the skull: t degrees from the crown, f degrees around (0 the face, 90 the left ear), `lift` above it */
const on = (t: number, f: number, lift = 0): V3 => {
  const [a, b] = [t * DEG, f * DEG]
  return [C[0] + Math.sin(a) * Math.sin(b) * (R[0] + lift), C[1] + Math.cos(a) * (R[1] + lift), C[2] + Math.sin(a) * Math.cos(b) * (R[2] + lift)]
}

/** Height of the crown over a point of the head seen from above */
const top = (x: number, z: number) => C[1] + R[1] * Math.sqrt(Math.max(0, 1 - (x / R[0]) ** 2 - ((z - C[2]) / R[2]) ** 2))

/** A shape of hair that knows how its hairs lie (across the lock, along it, which way they run); `edge`: how far above the hairline */
type Hairy = Blob & { on?: OnRibbon; edge?: Dist }

/** A hairline: its height by the angle around the head (0 the face, 180 the nape) */
type Line = readonly (readonly [number, number])[]
/** How far a point lies above the hairline */
const above = (line: Line): Dist => (x, y, z) => {
  const f = Math.atan2(Math.abs(x), z - C[2]) / DEG
  let i = 0
  while (i + 2 < line.length && line[i + 1][0] < f) i++
  const [a, b] = [line[i], line[i + 1]]
  return (y - mix(a[1], b[1], step(a[0], b[0], f))) * 0.75
}
/** Over the surface of the head toward a point (or away from the crown) */
const toward = (x: number, y: number, z: number, to?: V3): V3 => {
  const n: V3 = [(x - C[0]) / R[0], (y - C[1]) / R[1], (z - C[2]) / R[2]]
  const l = Math.hypot(...n) || 1
  const g: V3 = to ? [to[0] - x, to[1] - y, to[2] - z] : [0.02, -1, 0.25]
  const k = (g[0] * n[0] + g[1] * n[1] + g[2] * n[2]) / (l * l)
  const t: V3 = [g[0] - n[0] * k, g[1] - n[1] * k, g[2] - n[2] * k]
  const m = Math.hypot(...t) || 1
  return [t[0] / m, t[1] / m, t[2] / m]
}
/** Around the head from the nape over the face to the nape: across a piece that counts for many locks */
const round = (x: number, z: number) => Math.atan2(x, z - C[2]) / Math.PI
/** Hair close to the head. It rises softly out of the skin at the hairline; `to`: where it is combed */
const cap = (lift: number, line: Line, to?: V3 | ((x: number, y: number, z: number) => V3), k = 0.01): Hairy => {
  const bare = skull
  const edge = above(line)
  const rise = Math.max(0.011, lift * 2.1)
  return {
    c: C, r: 0.125, k, edge,
    d: (x, y, z) => {
      const h = edge(x, y, z)
      return bare(x, y, z) - (h > rise ? lift : h > 0 ? lift * Math.sin((h / rise) * 1.571) : Math.max(-0.02, h * 0.9))
    },
    on: (x, y, z) => [round(x, z), step(0.23, 0.02, y), toward(x, y, z, typeof to === 'function' ? to(x, y, z) : to), 8],
  }
}
/** Combed to both sides from a parting at x */
const parted = (at: number) => (x: number, y: number, z: number): V3 => [x + (x > at ? 1 : -1), y - 0.75, z + 0.25]

/** Ears free, a sideburn in front of them; the neck shaved up to the nape */
const SHORT: Line = [[0, 0.179], [24, 0.178], [38, 0.172], [48, 0.157], [56, 0.126], [63, 0.094], [69, 0.08], [80, 0.084], [88, 0.121], [104, 0.121], [122, 0.072], [150, 0.034], [180, 0.026]]
/** The same, parted: open in the middle up to the parting */
const PARTED: Line = [[0, 0.193], [14, 0.191], [28, 0.182], ...SHORT.slice(3)]
/** Longer hair: from the temples down over the ears */
const LONG: Line = [[0, 0.193], [16, 0.191], [31, 0.181], [43, 0.162], [53, 0.136], [62, 0.07], [71, 0.02], [90, 0.0], [120, -0.01], [180, -0.01]]
/** Combed back: the ears free, everything else up */
const TIED: Line = [[0, 0.181], [24, 0.179], [39, 0.17], [50, 0.148], [59, 0.112], [67, 0.086], [80, 0.09], [87, 0.117], [104, 0.118], [122, 0.072], [150, 0.032], [180, 0.02]]

/** `front`: the way the lock faces once it hangs free below the ears (else away from the head) */
type Lock = [pts: V3[], wide: number[], thick: number[], front?: V3]
/** A lock that comes down on a shoulder slips off it to the front (or to the back) and hangs down from there */
const past = (p: V3[], thick: number[]): V3[] => {
  const { at, r } = shoulder
  const out = p.map(([x, y, z]): [number, number, number] => [x, y, z])
  const way = p.find((q) => q[1] < 0.02)?.[2] ?? 0
  const s = way < -0.03 ? -1 : 1
  let far = -Infinity
  out.forEach((q, i) => {
    if (q[1] > 0.02) return
    const lack = (r + thick[i] * 0.4) ** 2 - (Math.abs(q[0]) - at[0]) ** 2 - Math.max(0, q[1] - at[1]) ** 2
    if (lack > 0) far = Math.max(far, at[2] * s + Math.sqrt(lack))
    q[2] = Math.max(q[2] * s, far) * s
  })
  // It leans forward on its way there instead of making a step
  for (let i = out.length - 2; i >= 0; i--) if (out[i][1] < 0.09) out[i][2] = Math.max(out[i][2] * s, out[i + 1][2] * s - 0.8 * (out[i][1] - out[i + 1][1])) * s
  return out
}
/** One more point between every two */
const doubled = (l: number[]) => l.flatMap((a, i) => (i + 1 < l.length ? [a, (a + l[i + 1]) / 2] : [a]))
/** Lays locks over the head: a point that would lie in the skull is lifted onto it */
const lay = (locks: Lock[], k = 0.01, n = 5): Hairy[] =>
  locks.map((lock) => {
    let [p, w, t] = lock
    const front = lock[3]
    if (p[p.length - 1][1] < shoulder.at[1] + shoulder.r) {
      ;[w, t] = [doubled(w), doubled(t)]
      p = past(curve(p, 2), t)
    }
    const free = p.map((q, i): V3 => {
      const lack = t[i] * 0.45 - skull(...q)
      if (lack <= 0 || q[1] < 0.03) return q
      const [x, y, z] = [q[0] - C[0], q[1] - C[1], q[2] - C[2]]
      const l = Math.hypot(x, y, z) || 1
      return [q[0] + (x / l) * lack, q[1] + (y / l) * lack, q[2] + (z / l) * lack]
    })
    const out = front && free.map((q): V3 => {
      const f = step(0.1, -0.07, q[1])
      const l = Math.hypot(q[0] - C[0], q[2] - C[2], Math.max(0, q[1] - C[1])) || 1
      return [mix((q[0] - C[0]) / l, front[0], f), mix(Math.max(0, q[1] - C[1]) / l, front[1], f), mix((q[2] - C[2]) / l, front[2], f)]
    })
    return ribbon(free, w, t, C, { k, n, out })
  })
/** A flat lock along a parting at x, under where the locks of both sides start: a fine line stays between them, but no hole */
const seam = (at: number, up = 0): Lock => [[[at, 0.236 + up, -0.05], [at, 0.2385 + up, -0.012], [at, 0.234 + up, 0.026], [at, 0.2225 + up, 0.052], [at, 0.206 + up, 0.072]], [0.012, 0.016, 0.017, 0.016, 0.009], [0.005, 0.0062, 0.0066, 0.006, 0.0028]]
const flipped = (l: Lock[]): Lock[] => l.map(([p, w, t, f]) => [p.map((q): V3 => [-q[0], q[1], q[2]]), w, t, f && [-f[0], f[1], f[2]]])
const pair = (l: Lock[]): Lock[] => l.flatMap((x) => [x, ...flipped([x])])
/** The same lock on the other side, with the hairs on it */
const mirror = (h: Hairy): Hairy[] => both(h).map((b, i): Hairy => (i && h.on ? { ...b, on: (x, y, z) => { const [a, l, w, n] = h.on!(-x, y, z); return [a, l, [-w[0], w[1], w[2]], n] } } : { ...b, on: h.on }))
/** Around an axis: curls and the turns of a bun */
const around = (c: V3, axis: V3, r: number): OnRibbon => {
  const l = Math.hypot(...axis)
  const [ax, ay, az] = [axis[0] / l, axis[1] / l, axis[2] / l]
  return (x, y, z) => {
    const [px, py, pz] = [x - c[0], y - c[1], z - c[2]]
    const t: V3 = [ay * pz - az * py, az * px - ax * pz, ax * py - ay * px]
    const m = Math.hypot(...t) || 1
    return [(ax * px + ay * py + az * pz) / r, 0.5, [t[0] / m, t[1] / m, t[2] / m]]
  }
}
const curl = (c: V3, r: number, axis: V3, k: number): Hairy => ({ ...ball(c, r, k), on: around(c, axis, r) })
const DOWN: V3 = [0, -1, 0]

/** Which of the shapes a point lies on (asked twice for every point: for its color and for its hairs) */
function owner(list: Hairy[]) {
  let last: V3 | null = null
  let was = 0
  return (p: V3) => {
    if (p === last) return was
    const [x, y, z] = p
    let best = 0
    let d = Infinity
    list.forEach((b, i) => {
      if (atLeast(b, x, y, z) > d) return
      const e = b.d(x, y, z)
      if (e < d) {
        d = e
        best = i
      }
    })
    last = p
    was = best
    return best
  }
}

interface Hair {
  base: Hairy[]
  locks: Hairy[]
  /** On the joint of the ponytail */
  tail?: Hairy[]
  /** Hair ties */
  tie?: Blob[]
  /** Short sides through which the skin shows: 1 there */
  fade?: (p: V3) => number
  /** Fine: smaller cells (curls) */
  cell?: number
}

/** A lock that waves from side to side on its way down */
const wavy = (p: V3[], amount: number, phase: number): V3[] => p.map(([x, y, z], i): V3 => (i < 2 ? [x, y, z] : [x + amount * Math.sin(i * 1.9 + phase), y, z + amount * 0.8 * Math.cos(i * 1.9 + phase)]))

/** Long hair down the back, from the crown over the shoulders to `end` */
function back(end: number, wave: number, wide: number): Lock[] {
  const out: Lock[] = []
  for (const [i, f] of [180, 142, 218, 106, 254].entries()) {
    const s = Math.sin(f * DEG)
    const c = Math.cos(f * DEG)
    const fall = (y: number): V3 => {
      const t = step(0.06, -0.1, y)
      return [s * mix(0.096, wide, t), y, C[2] + c * mix(0.112, 0.118, t) - 0.01 * t]
    }
    const ys = [0.05, -0.01, -0.07, -0.125, end - 0.012 * Math.sin(i * 2.3)].filter((y, j, a) => j === a.length - 1 || y > end + 0.03)
    out.push([wavy([on(10, f, 0.005), on(42, f, 0.012), on(74, f, 0.015), ...ys.map(fall)], wave, i * 1.7), [0.02, 0.042, 0.05, ...ys.map((_, j) => (j === ys.length - 1 ? 0.034 : 0.05))], [0.008, 0.012, 0.0135, ...ys.map((_, j) => (j === ys.length - 1 ? 0.0035 : 0.0145))]])
  }
  return out
}
/** What fills the space between long hair and the neck, so nobody looks through */
const behind = (end: number): Hairy => ({ ...egg([0, (0.1 + end) / 2, -0.068], [0.08, (0.13 - end) / 2, 0.036], 0.02), on: (x, _y, z) => [round(x, z), 0.5, DOWN, 8] })

const sides = (hi: number, lo: number, amount = 1) => ([x, y, z]: V3) => step(hi, lo, y) * step(0.02, 0.05, Math.abs(x) + Math.max(0, -z - 0.05)) * amount

const STYLES: Record<HairStyle, () => Hair> = {
  waves: () => {
    // Parted on the left, falling in loose waves over the shoulders
    const right: Lock[] = [
      [wavy([[0.02, 0.238, -0.012], [-0.044, 0.23, -0.002], [-0.09, 0.187, -0.004], [-0.112, 0.127, -0.012], [-0.119, 0.058, -0.012], [-0.12, -0.012, 0.0], [-0.126, -0.076, 0.024], [-0.13, -0.132, 0.054], [-0.12, -0.182, 0.078]], 0.0095, 1.9), [0.018, 0.037, 0.043, 0.045, 0.044, 0.042, 0.04, 0.036, 0.022], [0.006, 0.0115, 0.013, 0.0135, 0.0135, 0.0135, 0.013, 0.011, 0.0035], [-0.6, 0.1, 0.8]],
      [wavy([[0.022, 0.236, 0.02], [-0.02, 0.234, 0.05], [-0.068, 0.202, 0.062], [-0.097, 0.148, 0.05], [-0.107, 0.085, 0.04], [-0.107, 0.02, 0.048], [-0.101, -0.042, 0.07], [-0.098, -0.1, 0.094], [-0.082, -0.158, 0.108]], 0.0095, 0.7), [0.014, 0.029, 0.035, 0.036, 0.034, 0.034, 0.035, 0.032, 0.018], [0.0055, 0.0105, 0.0125, 0.0125, 0.0125, 0.0125, 0.012, 0.01, 0.003], [-0.25, 0.1, 1]],
      [wavy([[0.0225, 0.214, 0.066], [-0.006, 0.217, 0.0885], [-0.042, 0.195, 0.096], [-0.073, 0.155, 0.0855], [-0.091, 0.103, 0.069], [-0.0955, 0.046, 0.067], [-0.0905, -0.01, 0.08], [-0.086, -0.056, 0.084]], 0.0065, 2.4), [0.012, 0.021, 0.0225, 0.0205, 0.0185, 0.018, 0.017, 0.011], [0.0045, 0.0085, 0.0095, 0.0095, 0.0092, 0.009, 0.008, 0.004], [-0.4, 0, 1]],
    ]
    const left: Lock[] = [
      [wavy([[0.022, 0.238, -0.01], [0.074, 0.212, -0.002], [0.104, 0.152, -0.004], [0.116, 0.084, -0.012], [0.12, 0.014, -0.006], [0.124, -0.052, 0.014], [0.13, -0.114, 0.046], [0.122, -0.174, 0.074]], 0.0095, 4.1), [0.018, 0.036, 0.043, 0.045, 0.043, 0.041, 0.037, 0.022], [0.006, 0.0115, 0.0135, 0.0135, 0.0135, 0.013, 0.011, 0.0035], [0.6, 0.1, 0.8]],
      [wavy([[0.024, 0.234, 0.024], [0.06, 0.216, 0.052], [0.091, 0.164, 0.056], [0.105, 0.1, 0.042], [0.108, 0.034, 0.045], [0.102, -0.03, 0.066], [0.1, -0.09, 0.091], [0.085, -0.15, 0.107]], 0.0095, 2.6), [0.013, 0.027, 0.034, 0.036, 0.034, 0.035, 0.032, 0.018], [0.0055, 0.0105, 0.0125, 0.0125, 0.0125, 0.012, 0.01, 0.003], [0.25, 0.1, 1]],
      [wavy([[0.0245, 0.213, 0.064], [0.043, 0.206, 0.08], [0.069, 0.169, 0.082], [0.0885, 0.115, 0.07], [0.0955, 0.056, 0.065], [0.092, 0.0, 0.077], [0.0885, -0.046, 0.081]], 0.0065, 0.6), [0.011, 0.0185, 0.02, 0.0185, 0.018, 0.017, 0.011], [0.0045, 0.0082, 0.0092, 0.0092, 0.009, 0.008, 0.004], [0.4, 0, 1]],
    ]
    return { base: [cap(0.009, LONG, parted(0.022)), behind(-0.15)], locks: lay([seam(0.0225), ...back(-0.18, 0.009, 0.096), right[0], left[0], right[1], left[1], right[2], left[2]]) }
  },
  long: () => {
    // Straight and sleek, parted in the middle, a shorter strand framing the face
    const side: Lock[] = [
      [[[0.003, 0.238, -0.018], [0.066, 0.214, -0.014], [0.104, 0.152, -0.018], [0.115, 0.08, -0.02], [0.117, 0.008, -0.012], [0.121, -0.06, 0.008], [0.128, -0.124, 0.042], [0.124, -0.198, 0.068]], [0.018, 0.037, 0.043, 0.045, 0.043, 0.042, 0.04, 0.032], [0.006, 0.0115, 0.013, 0.0135, 0.0135, 0.0135, 0.0115, 0.003], [0.6, 0.1, 0.8]],
      [[[0.003, 0.239, 0.012], [0.047, 0.227, 0.041], [0.087, 0.178, 0.047], [0.103, 0.112, 0.036], [0.106, 0.044, 0.037], [0.103, -0.024, 0.055], [0.103, -0.09, 0.082], [0.098, -0.156, 0.101], [0.093, -0.216, 0.108]], [0.015, 0.03, 0.035, 0.036, 0.034, 0.035, 0.035, 0.033, 0.026], [0.0055, 0.0098, 0.0118, 0.0122, 0.0125, 0.0125, 0.012, 0.01, 0.003], [0.25, 0.1, 1]],
      [[[0.001, 0.213, 0.066], [0.023, 0.213, 0.0885], [0.055, 0.184, 0.0935], [0.0805, 0.135, 0.079], [0.0935, 0.078, 0.066], [0.0965, 0.02, 0.066], [0.094, -0.036, 0.076], [0.092, -0.082, 0.079]], [0.012, 0.021, 0.0225, 0.021, 0.019, 0.018, 0.017, 0.011], [0.0045, 0.0085, 0.0095, 0.0095, 0.009, 0.0088, 0.008, 0.004], [0.4, 0, 1]],
    ]
    const [a, b, c] = side.map((l) => pair([l]))
    return { base: [cap(0.008, LONG, parted(0)), behind(-0.17)], locks: lay([seam(0), ...back(-0.21, 0.0015, 0.098), ...a, ...b, ...c]) }
  },
  bob: () => {
    // To the chin, turned in at the ends, the fringe swept to one side
    const around: Lock[] = []
    for (const [i, f] of [180, 145, 215, 110, 250, 78, 282].entries()) {
      const s = Math.sin(f * DEG)
      const c = Math.cos(f * DEG)
      const face = f < 90 || f > 270 ? 0.01 : 0
      const at = (y: number, o: number): V3 => [s * (0.099 + o), y, C[2] + c * (0.11 + o) - face]
      around.push([[on(9, f, 0.008), on(42, f, 0.016), on(72, f, 0.02), at(0.07, 0.018), at(0.02, 0.014), at(-0.016 + 0.003 * (i % 2), -0.002), at(-0.03, -0.022)], [0.018, 0.036, 0.043, 0.043, 0.042, 0.037, 0.027], [0.0075, 0.012, 0.0135, 0.0135, 0.013, 0.0105, 0.0045]])
    }
    const fringe: Lock[] = [
      [[[0.038, 0.232, 0.032], [0.055, 0.215, 0.069], [0.081, 0.172, 0.072], [0.0965, 0.114, 0.053], [0.099, 0.052, 0.047], [0.091, 0.002, 0.048]], [0.01, 0.0195, 0.023, 0.025, 0.024, 0.012], [0.005, 0.0092, 0.0105, 0.011, 0.0102, 0.0035]],
      [[[0.04, 0.233, 0.026], [0.012, 0.234, 0.078], [-0.03, 0.21, 0.0985], [-0.068, 0.169, 0.087], [-0.092, 0.115, 0.063], [-0.099, 0.056, 0.049], [-0.0915, 0.003, 0.049]], [0.012, 0.023, 0.0265, 0.0255, 0.025, 0.024, 0.012], [0.005, 0.01, 0.011, 0.011, 0.0108, 0.01, 0.0035]],
    ]
    return { base: [cap(0.009, LONG, parted(0.038))], locks: lay([...around, ...fringe]) }
  },
  ponytail: () => {
    const knot: V3 = [0, TAIL.y + 0.006, TAIL.z + 0.01]
    const combed: Lock[] = []
    for (const f of [18, 52, 80]) combed.push([[on(f > 60 ? 80 : f > 40 ? 63 : 55, f, -0.002), on(f > 60 ? 58 : 32, f * 1.05, 0.0065), on(26, 125, 0.007), [0.004, TAIL.y + 0.012, TAIL.z + 0.014]], [0.017, 0.03, 0.027, 0.01], [0.005, 0.0082, 0.009, 0.008]])
    const nape: Lock[] = [150, 210].map((f): Lock => [[on(118, f, -0.003), on(92, f, 0.004), on(74, 180 + (f - 180) * 0.4, 0.005), [0, TAIL.y - 0.004, TAIL.z + 0.008]], [0.02, 0.031, 0.026, 0.01], [0.005, 0.0082, 0.0086, 0.007]])
    const wisps: Lock[] = [[[[0.071, 0.17, 0.054], [0.0835, 0.125, 0.05], [0.0835, 0.082, 0.047], [0.077, 0.046, 0.05]], [0.009, 0.0115, 0.0105, 0.005], [0.0045, 0.0062, 0.0055, 0.003]]]
    const y = TAIL.y
    const z = TAIL.z
    const tail: Lock[] = [
      [[[0, y, z], [0, y + 0.02, z - 0.036], [0.004, y - 0.028, z - 0.068], [-0.004, y - 0.1, z - 0.07], [0.005, y - 0.172, z - 0.054], [-0.002, y - 0.24, z - 0.034]], [0.014, 0.03, 0.041, 0.043, 0.036, 0.014], [0.0125, 0.02, 0.023, 0.022, 0.016, 0.0035]],
      [[[0.006, y, z], [0.022, y + 0.013, z - 0.034], [0.03, y - 0.04, z - 0.058], [0.023, y - 0.11, z - 0.06], [0.026, y - 0.17, z - 0.046], [0.013, y - 0.212, z - 0.034]], [0.01, 0.018, 0.023, 0.024, 0.02, 0.007], [0.009, 0.014, 0.0165, 0.016, 0.0115, 0.003]],
      [[[-0.006, y, z], [-0.022, y + 0.013, z - 0.034], [-0.03, y - 0.04, z - 0.06], [-0.024, y - 0.11, z - 0.062], [-0.026, y - 0.165, z - 0.05], [-0.014, y - 0.222, z - 0.034]], [0.01, 0.018, 0.023, 0.024, 0.02, 0.007], [0.009, 0.014, 0.0165, 0.016, 0.0115, 0.003]],
    ]
    return { base: [cap(0.003, TIED, knot)], locks: lay([...nape, ...combed, ...flipped(combed), ...pair(wisps)]), tail: lay(tail, 0.009), tie: [ring([0, y + 0.006, z - 0.011], 0.0165, 0.0165, 0.0085, 0.002, [-1.15, 0, 0])] }
  },
  bun: () => {
    const combed: Lock[] = []
    const top: V3 = [0, 0.243, -0.052]
    for (const f of [180, 140, 220, 100, 260, 66, 294, 32, 328, 0]) combed.push([[on(f < 40 || f > 320 ? 55 : f > 120 && f < 240 ? 112 : 80, f, -0.003), on(f > 120 && f < 240 ? 60 : 42, f, 0.0065), top], [0.017, 0.03, 0.013], [0.005, 0.0092, 0.009]])
    const wisps: Lock[] = [[[[0.071, 0.17, 0.055], [0.084, 0.122, 0.051], [0.084, 0.076, 0.048], [0.077, 0.04, 0.052]], [0.009, 0.0118, 0.0108, 0.005], [0.0045, 0.0062, 0.0056, 0.003]]]
    const y = 0.27
    const z = -0.066
    const turns = Array.from({ length: 11 }, (_, i): V3 => {
      const a = i * 0.72
      return [Math.sin(a) * 0.027, y - 0.006 + 0.0032 * i, z + Math.cos(a) * 0.027]
    })
    const turn: Hairy = { ...strand(turns, turns.map((_, i) => (i === 0 || i === 10 ? 0.011 : 0.0205)), { k: 0.003, n: 2 }), on: around([0, y + 0.01, z], [0, 1, 0], 0.03) }
    return {
      base: [cap(0.003, TIED, top)],
      locks: [...lay([...combed, ...pair(wisps)]), curl([0, y - 0.004, z], 0.036, [0, 1, 0], 0.008), turn],
      tie: [ring([0, 0.2455, -0.056], 0.029, 0.029, 0.0068, 0.002, [-0.25, 0, 0])],
    }
  },
  curls: () => {
    // A cloud of curls, wider than the head
    const out: Hairy[] = []
    const n = 92
    for (let i = 0; i < n; i++) {
      const v = (i + 0.5) / n
      const t = Math.acos(1 - 1.6 * v) / DEG
      const f = (i * 137.508) % 360
      if ((f < 56 || f > 304) && t > 57) continue
      if ((f < 78 || f > 282) && t > 95) continue
      const j = Math.sin(i * 7.7) * 0.5 + 0.5
      const a = i * 2.4
      out.push(curl(on(t, f, 0.017 + 0.01 * j + (t > 90 ? 0.004 : 0)), 0.0215 + 0.0055 * (1 - j), [Math.sin(a) * 0.8, 0.6, Math.cos(a) * 0.8], 0.0035))
    }
    return { base: [cap(0.016, LONG.map(([a, y]): [number, number] => [a, a < 60 ? Math.min(y, 0.188) : y + 0.012]))], locks: out, cell: 0.0085 }
  },
  braids: () => {
    const combed: Lock[] = []
    const knot: V3 = [0.091, 0.048, -0.032]
    for (const f of [168, 132, 98, 66, 36, 12]) combed.push([[on(f > 60 ? 20 : 28, 6 + f * 0.1, 0.004), on(f > 90 ? 62 : 55, f, 0.0085), on(88, mix(f, 105, 0.45), 0.006), knot], [0.015, 0.032, 0.03, 0.013], [0.005, 0.0088, 0.0092, 0.009]])
    // Three strands that cross: seen from outside a row of slanted eggs, each lying over the next
    const braid: Hairy[] = []
    for (let i = 0; i < 12; i++) {
      const t = i / 11
      const y = 0.034 - t * 0.2
      const x = 0.095 + 0.008 * Math.sin(t * 2.6)
      const z = -0.028 + 0.116 * step(0.05, 0.75, t)
      const s = i % 2 ? 1 : -1
      const tilt = 0.62 * s
      const [ct, st] = [Math.cos(tilt), Math.sin(tilt)]
      braid.push({ ...egg([x + s * 0.0062, y, z], [0.0148 - 0.0045 * t, 0.019 - 0.003 * t, 0.014 - 0.004 * t], 0.0028, [0, 0, tilt]), on: (px, py) => [50 * ((px - x - s * 0.0062) * ct + (py - y) * st), t, [st, -ct, 0]] })
    }
    const end: V3 = [0.099, -0.173, 0.09]
    const tip: Hairy = { ...strand([end, [end[0], end[1] - 0.02, end[2] + 0.003], [end[0] - 0.002, end[1] - 0.045, end[2] + 0.003]], [0.0068, 0.0108, 0.003], { k: 0.003 }), on: (x) => [(x - end[0]) * 90, 0.5, DOWN] }
    return { base: [cap(0.004, TIED, (x) => [x < 0 ? -knot[0] : knot[0], knot[1], knot[2]])], locks: [...lay([...combed, ...flipped(combed)]), ...braid.flatMap(mirror), ...mirror(tip)], tie: both(ring([end[0], end[1] + 0.001, end[2]], 0.0072, 0.0072, 0.0042, 0.001)), cell: 0.0078 }
  },
  buns: () => {
    const combed: Lock[] = []
    const knot: V3 = [0.056, 0.222, -0.03]
    for (const f of [165, 130, 98, 68, 40, 14]) combed.push([[on(f < 40 ? 55 : f > 120 ? 112 : 82, f, -0.003), on(f > 120 ? 74 : 52, mix(f, 90, 0.3), 0.0065), knot], [0.017, 0.029, 0.012], [0.005, 0.0092, 0.009]])
    const wisps: Lock[] = [[[[0.07, 0.171, 0.055], [0.0835, 0.124, 0.051], [0.084, 0.076, 0.048], [0.078, 0.036, 0.052]], [0.009, 0.0116, 0.0106, 0.005], [0.0045, 0.0062, 0.0056, 0.003]]]
    const c: V3 = [0.064, 0.2555, -0.034]
    const turns = Array.from({ length: 10 }, (_, i): V3 => {
      const a = i * 0.76
      return [c[0] + Math.sin(a) * 0.02, 0.2475 + 0.003 * i, c[2] + Math.cos(a) * 0.02]
    })
    const bun: Hairy[] = [curl([0.064, 0.2495, -0.034], 0.028, [0.2, 0.95, 0], 0.006), { ...strand(turns, turns.map((_, i) => (i === 0 || i === 9 ? 0.0085 : 0.0165)), { k: 0.003, n: 2 }), on: around(c, [0, 1, 0], 0.024) }]
    return { base: [cap(0.003, TIED, (x) => [x < 0 ? -knot[0] : knot[0], knot[1], knot[2]])], locks: [...lay([...combed, ...flipped(combed), ...pair(wisps)]), ...bun.flatMap(mirror)], tie: both(ring([0.0575, 0.2295, -0.0325], 0.022, 0.022, 0.0058, 0.002, [0, 0, -0.42])) }
  },
  quiff: () => {
    // Short sides, the top combed up and back, rounded and a little to one side
    const top: Lock[] = []
    for (const [i, x] of [-0.056, 0.056, -0.038, 0.039, -0.02, 0.021, 0.001].entries()) {
      const a = x * x
      const o = Math.sin(i * 2.1 + 0.4)
      top.push([[[x * 1.0, 0.1835 - a * 2, 0.0765 - a * 7], [x * 1.04 + 0.002, 0.2115 - a * 5.5, 0.0845 - a * 8 + 0.002 * o], [x * 1.0 + 0.006, 0.2375 - a * 8 + 0.0025 * o, 0.064 - a * 5], [x * 0.96 + 0.009, 0.246 - a * 8.5 - 0.002 * o, 0.02], [x * 0.95 + 0.008, 0.2365 - a * 8, -0.034], [x * 0.9 + 0.003, 0.2045 - a * 5, -0.082 + a * 3], [x * 0.8, 0.165 - a * 4, -0.1075 + a * 6]], [0.0105, 0.0165, 0.0185, 0.0195, 0.0185, 0.0165, 0.011], [0.0045, 0.0105, 0.0125, 0.012, 0.0105, 0.007, 0.002]])
    }
    return { base: [cap(0.0014, SHORT)], locks: lay(top, 0.0065), fade: sides(0.165, 0.085) }
  },
  crop: () => {
    // Short all over, the top brushed forward into a choppy fringe
    const top: Lock[] = []
    for (const [i, x] of [-0.058, 0.058, -0.04, 0.041, -0.021, 0.022, 0.001].entries()) {
      const a = Math.abs(x)
      const o = Math.sin(i * 2.7)
      const q = a * a
      top.push([[[x * 0.72, 0.221 - q * 3.5, -0.054], [x * 0.9, 0.2315 - q * 7, -0.008], [x + 0.003 * o, 0.2255 - q * 7, 0.04], [x * 1.03 + 0.004 * o, 0.2045 - q * 6, 0.0755 - q * 6], [x * 1.05 + 0.004 * o, 0.1815 - a * 0.2 + 0.002 * o, 0.0855 - a * a * 8]], [0.013, 0.0185, 0.0185, 0.0165, 0.0105], [0.006, 0.0105, 0.0105, 0.0092, 0.003]])
    }
    return { base: [cap(0.0016, SHORT)], locks: lay(top, 0.0055), fade: sides(0.16, 0.08, 0.85) }
  },
  part: () => {
    // Parted on the left and combed over
    const over: Lock[] = []
    for (const [i, z] of [-0.07, -0.044, -0.016, 0.012, 0.038, 0.06].entries()) {
      const f = Math.max(0, z) / 0.06
      const at = (x: number, k: number, lift: number): V3 => [x, top(x, z * k) + lift, z * k + 0.003]
      over.push([[at(0.05, 0.98, 0.003), at(0.03, 1.08, 0.015 + 0.004 * f), at(-0.01, 1.12, 0.019 + 0.007 * f), at(-0.05, 1.02, 0.017 + 0.004 * f + 0.002 * Math.sin(i * 2)), [-0.0815, 0.171 - 0.012 * f, z * 0.8], [-0.0905, 0.134, z * 0.62 - 0.006]], [0.012, 0.0195, 0.0215, 0.0205, 0.0175, 0.01], [0.005, 0.0112, 0.0122, 0.0112, 0.0085, 0.0035]])
    }
    const near: Lock[] = [62, 92, 122].map((f): Lock => [[on(36, f, 0.0), on(56, f, 0.004), on(78, f, -0.001)], [0.013, 0.02, 0.012], [0.005, 0.0075, 0.003]])
    return { base: [cap(0.0026, SHORT)], locks: lay([...near, ...over], 0.0065), fade: sides(0.135, 0.06, 0.6) }
  },
  curly: () => {
    // Short sides, tight curls on top
    const out: Hairy[] = []
    const n = 52
    for (let i = 0; i < n; i++) {
      const t = Math.acos(1 - 0.6 * ((i + 0.5) / n)) / DEG
      const f = (i * 137.508) % 360
      const j = Math.sin(i * 5.3) * 0.5 + 0.5
      const a = i * 2.4
      out.push(curl(on(t, f, 0.009 + 0.0075 * j), 0.0155 + 0.0032 * (1 - j), [Math.sin(a) * 0.8, 0.6, Math.cos(a) * 0.8], 0.0028))
    }
    return { base: [cap(0.0012, SHORT), { ...egg([0, 0.186, -0.008], [0.076, 0.052, 0.086], 0.008), on: () => [0, 0.5, DOWN] }], locks: out, cell: 0.0072, fade: sides(0.165, 0.085) }
  },
  buzz: () => ({ base: [cap(0.0011, SHORT)], locks: [], fade: ([, y]) => 0.35 + 0.45 * step(0.17, 0.07, y) }),
  swept: () => {
    // Longer, swept back behind the ears to the nape
    const locks: Lock[] = []
    for (const [i, x] of [-0.06, 0.06, -0.036, 0.036, -0.012, 0.012].entries()) {
      const q = x * x
      const o = Math.sin(i * 2.4)
      locks.push([[[x, 0.1895 - q * 4, 0.077 - q * 7], [x * 1.08, 0.2235 - q * 8, 0.067 - q * 6], [x * 1.15, 0.2395 - q * 12 + 0.002 * o, 0.014], [x * 1.15, 0.2255 - q * 13, -0.05], [x, 0.17 - q * 6, -0.106 + q * 5], [x * 0.92, 0.102, -0.1125 + q * 6], [x * 0.88, 0.05, -0.098 + q * 5]], [0.0125, 0.0185, 0.0215, 0.0225, 0.022, 0.0205, 0.0165], [0.005, 0.0105, 0.0112, 0.0112, 0.0108, 0.0095, 0.0055]])
    }
    const side: Lock[] = [[[[0.081, 0.146, 0.046], [0.0945, 0.141, 0.0], [0.094, 0.113, -0.052], [0.08, 0.066, -0.09]], [0.009, 0.018, 0.0205, 0.009], [0.004, 0.0085, 0.01, 0.004]]]
    return { base: [cap(0.0026, TIED, [0, 0.14, -0.2])], locks: lay([...pair(side), ...locks], 0.0065) }
  },
  curtains: () => {
    // Parted in the middle, the fringe falls to both sides of the forehead
    const side: Lock[] = [
      [[[0.002, 0.234, -0.066], [0.024, 0.208, -0.104], [0.036, 0.148, -0.123], [0.036, 0.088, -0.118], [0.029, 0.034, -0.102]], [0.014, 0.028, 0.032, 0.027, 0.012], [0.006, 0.0118, 0.0128, 0.0105, 0.0035]],
      [[[0.003, 0.24, -0.052], [0.052, 0.221, -0.064], [0.089, 0.16, -0.066], [0.09, 0.1, -0.074], [0.072, 0.048, -0.085]], [0.014, 0.029, 0.0325, 0.027, 0.012], [0.006, 0.0118, 0.0128, 0.0105, 0.0035]],
      [[[0.004, 0.244, -0.03], [0.057, 0.228, -0.007], [0.095, 0.177, 0.0], [0.103, 0.129, -0.014], [0.098, 0.09, -0.03]], [0.014, 0.028, 0.031, 0.026, 0.011], [0.006, 0.0118, 0.0128, 0.0105, 0.0035]],
      [[[0.004, 0.244, -0.006], [0.044, 0.236, 0.038], [0.079, 0.199, 0.059], [0.097, 0.149, 0.047], [0.099, 0.104, 0.028]], [0.013, 0.025, 0.028, 0.0245, 0.0095], [0.0055, 0.011, 0.012, 0.01, 0.0035]],
      [[[0.003, 0.24, 0.02], [0.022, 0.237, 0.062], [0.05, 0.213, 0.086], [0.075, 0.171, 0.085], [0.0895, 0.122, 0.069]], [0.011, 0.021, 0.0235, 0.0215, 0.009], [0.005, 0.0102, 0.0112, 0.0095, 0.0035]],
      [[[0.001, 0.214, 0.066], [0.018, 0.2165, 0.092], [0.043, 0.196, 0.1035], [0.0655, 0.161, 0.0985], [0.0805, 0.12, 0.081]], [0.012, 0.0205, 0.0215, 0.0185, 0.007], [0.0045, 0.0095, 0.0105, 0.009, 0.003]],
    ]
    return { base: [cap(0.007, PARTED, parted(0))], locks: lay([seam(0, 0.0065), ...pair(side)], 0.0075) }
  },
  fluffy: () => {
    // Full and soft on top, falling onto the forehead; the sides short
    const locks: Lock[] = []
    for (const [i, f] of [180, 145, 215, 110, 250].entries()) locks.push([[on(6, f, 0.011), on(32, f, 0.021), on(60, f + 5 * Math.sin(i * 2), 0.016), on(82, f, 0.001)], [0.015, 0.0285, 0.0285, 0.01], [0.008, 0.0132, 0.0122, 0.004]])
    for (const [i, x] of [-0.063, 0.063, -0.043, 0.044, -0.022, 0.023, 0.001].entries()) {
      const a = Math.abs(x)
      const o = Math.sin(i * 2.9 + 0.6)
      locks.push([[[x * 0.6, 0.234 - a * 0.1, -0.056], [x * 0.92, 0.2545 - a * a * 6.6, -0.008 + 0.004 * o], [x * 1.06, 0.2475 - a * a * 7.2 + 0.003 * o, 0.05], [x * 1.09 + 0.005 * o, 0.2145 - a * a * 6, 0.0935 - a * a * 6.5], [x * 1.08 + 0.007 * o, 0.1685 - a * 0.1 + 0.004 * o, 0.0965 - a * a * 8.5]], [0.0145, 0.0225, 0.0245, 0.0215, 0.011], [0.0085, 0.014, 0.015, 0.012, 0.0035]])
    }
    return { base: [cap(0.0035, SHORT)], locks: lay(locks, 0.0065), fade: sides(0.13, 0.06, 0.7) }
  },
}

/** Hair, hair ties and hats of a person */
export function hairParts(look: Look, place: Part['place'], bare: Dist, beside: Shoulder): Part[] {
  skull = bare
  shoulder = beside
  const style = STYLES[look.hairStyle]()
  const c = rgb(look.hair)
  const skin = rgb(look.skin)
  const [deep, light] = [dim(c, 0.78), blendRgb(dim(c, 1.3), [0.9, 0.62, 0.36], 0.06)]
  const f = FRAMES[look.kind].head
  /** Color and hairs of a set of shapes */
  const drawn = (list: Hairy[]) => {
    const shapes = list.filter((b) => !b.cut)
    const of = owner(shapes)
    return {
      paint: (p: V3): Rgb => {
        // Every lock a little different; lighter toward the ends of long hair and where the sun reaches it on top
        const tone = Math.sin(of(p) * 12.9898 + 4.1) * 0.5 + 0.5
        const h = blendRgb(deep, light, 0.34 + 0.16 * tone + 0.26 * step(0.09, -0.15, p[1]) + 0.14 * step(0.17, 0.25, p[1]))
        // The skin shows through where the hair is thin: at the hairline, and on short sides
        const rim = shapes[of(p)].edge
        const through = Math.max(style.fade ? 0.6 * style.fade(p) : 0, rim ? 0.55 * step(0.007, 0, rim(...p)) : 0)
        return through ? blendRgb(h, blendRgb(skin, c, 0.55), through) : h
      },
      lock: (p: V3, n: V3): [number, number, V3, number?] => {
        const [across, along, way, wide] = shapes[of(p)].on?.(...p) ?? [0, 0.5, DOWN]
        // Along the surface
        const k = way[0] * n[0] + way[1] * n[1] + way[2] * n[2]
        const t: V3 = [way[0] - n[0] * k, way[1] - n[1] * k, way[2] - n[2] * k]
        const l = Math.hypot(...t)
        return [(across + 1) / 2, along, l > 0.05 ? [t[0] / l, t[1] / l, t[2] / l] : way, wide]
      },
    }
  }
  // Long hair lies on the shoulders: the farther down, the less it turns with the head
  const bind: Part['bind'] = (_p, [, y]) => {
    const t = step(0.03, -0.1, y) * 0.86
    return [[BONE.head, 1 - t], [BONE.neck, t * 0.25 * (1 - t)], [BONE.chest, t]]
  }
  const to = (b: Bone): Part['bind'] => () => [[BONE[b], 1]]
  const cell = (style.cell ?? 0.0088) / Math.sqrt(f)
  const hairy = { cell, far: cell * 2.2, rough: 0.5, pattern: 'hair' as const, place }
  let blobs = [...style.base, ...style.locks]
  const out: Part[] = []
  const hat = look.hat
  if (hat) {
    const col = rgb(hat.color)
    // Nothing stands out above the rim
    const rim: Blob = half([0, hat.style === 'cap' ? 0.166 : 0.158, -0.01], hat.style === 'cap' ? [0, 1, -0.05] : [0, 1, 0.12], 0.004)
    blobs = [...blobs, carve({ ...rim, d: (x, y, z) => -rim.d(x, y, z) })]
    if (hat.style === 'beanie') {
      out.push({ blobs: [egg([0, 0.158, -0.018], [0.103, 0.106, 0.1175], 0.01), carve(half([0, 0.142, 0], [0, 1, 0.14]), 0.01), ball([0, 0.27, -0.03], 0.02, 0.02)], cell: 0.0098, far: 0.022, paint: col, rough: 0.95, sheen: 1, place, bind: to('head'), pattern: 'knit' })
      out.push({ blobs: [ring([0, 0.153, -0.0145], 0.0975, 0.1105, 0.0125, 0.004, [-0.1, 0, 0], 1.75)], cell: 0.0098, far: 0.022, paint: dim(col, 0.88), rough: 0.95, sheen: 1, place, bind: to('head'), pattern: 'rib' })
    } else {
      // Worn backwards
      const crown = [egg([0, 0.151, -0.012], [0.0985, 0.1035, 0.113], 0.01), carve(half([0, 0.153, 0], [0, 1, -0.05]), 0.005)]
      const d = distance(crown)
      out.push({ blobs: crown, cell: 0.0098, far: 0.022, paint: col, rough: 0.86, sheen: 0.5, place, bind: to('head') })
      out.push({ blobs: [slab([0, 0.149, -0.144], [0.067, 0.0045, 0.052], 0.004, 0.004, [-0.2, 0, 0]), carve({ c: [0, 0.15, -0.1], r: FAR_AWAY, k: 0, d: (x, _y, z) => -(Math.hypot(x / 0.072, (z + 0.096) / 0.1) - 1) * 0.07 }, 0.003)], cell: 0.0082, far: 0.02, paint: dim(col, 0.86), rough: 0.86, sheen: 0.5, place, bind: to('head') })
      // The band at its rim
      out.push({ blobs: [{ c: [0, 0.16, -0.012], r: 0.125, k: 0, box: [[-0.11, 0.138, -0.14], [0.11, 0.18, 0.115]], d: (x, y, z) => { const e = Math.abs(y - 0.1595 - 0.05 * z) - 0.0085; return d(x, y, z) - (e < 0 ? 0.0024 * Math.sin(Math.min(1, -e / 0.005) * 1.571) : Math.max(-0.02, -e)) } }], cell: 0.0072, far: 0.02, flat: true, paint: dim(col, 0.8), rough: 0.86, place, bind: to('head') })
      out.push({ blobs: [ball([0, 0.2535, -0.012], 0.0075)], cell: 0.005, near: true, paint: dim(col, 0.8), rough: 0.8, place, bind: to('head') })
    }
  }
  out.push({ blobs, ...hairy, ...drawn([...style.base, ...style.locks]), bind })
  if (style.tail) out.push({ blobs: style.tail, ...hairy, ...drawn(style.tail), bind: to('tail') })
  if (style.tie) {
    const tie = look.top.accent ?? look.shoes.accent
    out.push({ blobs: style.tie, cell: 0.0056, far: 0.0155, paint: rgb(tie), rough: 0.9, sheen: 0.8, place, bind: to(style.tail ? 'tail' : 'head') })
  }
  return out
}
