import { BONE, FRAMES, TAIL, type Bone } from './humanFrame'
import type { HairStyle, Look } from './humanLook'
import { blendRgb, dim, rgb, type Part, type Rgb } from './humanParts'
import { atLeast, ball, both, carve, distance, egg, FAR_AWAY, half, mix, ribbon, ring, slab, step, strand, type Blob, type Dist, type OnRibbon, type V3 } from './sculpt'

/*
 * Hair: a cap over the skull that ends at the hairline, and flat locks laid over it that overlap like sheets; the single
 * hairs are drawn by the material (humanModel.ts), which gets from every point where it lies on its lock. In the space of
 * the head (origin at its joint, a head of size 1). Long hair rests on the shoulders (the chest carries it), a ponytail
 * hangs on its own joint.
 */

const C: V3 = [0, 0.134, -0.012]
const R: V3 = [0.0855, 0.0935, 0.0995]
const DEG = Math.PI / 180

/** The bare skull of whoever is being made: hair lies on it, wherever it is */
let skull: Dist = () => 1

/** A point over the skull: t degrees from the crown, f degrees around (0 the face, 90 the left ear), `lift` above it */
const on = (t: number, f: number, lift = 0): V3 => {
  const [a, b] = [t * DEG, f * DEG]
  return [C[0] + Math.sin(a) * Math.sin(b) * (R[0] + lift), C[1] + Math.cos(a) * (R[1] + lift), C[2] + Math.sin(a) * Math.cos(b) * (R[2] + lift)]
}

/** A shape of hair that knows its own hairs */
type Hairy = Blob & { on?: OnRibbon }

/** The hairline: its height by the angle around the head (0 the face, 180 the nape) */
const hairline = (line: readonly (readonly [number, number])[], k = 0.006): Hairy => ({
  c: [0, 0, 0], r: FAR_AWAY, k, cut: true,
  d: (x, y, z) => {
    const f = Math.atan2(Math.abs(x), z - C[2]) / DEG
    let i = 0
    while (i + 2 < line.length && line[i + 1][0] < f) i++
    const [a, b] = [line[i], line[i + 1]]
    return (y - mix(a[1], b[1], step(a[0], b[0], f))) * 0.75
  },
})
/** Waves up and down evenly, so nothing breaks where the head closes */
const zigzag = (x: number) => Math.abs((((x % 2) + 2) % 2) - 1)
const cap = (lift: number, k = 0.01): Hairy => {
  const bare = skull
  return { c: C, r: 0.125, k, d: (x, y, z) => bare(x, y, z) - lift, on: (x, y, z) => [zigzag((Math.atan2(x, z - C[2]) / Math.PI) * 9), step(0.23, 0.02, y)] }
}

/** Ears free, a sideburn in front of them; the neck shaved up to the nape */
const SHORT: [number, number][] = [[0, 0.179], [24, 0.178], [38, 0.172], [48, 0.157], [56, 0.126], [63, 0.094], [69, 0.08], [80, 0.084], [88, 0.121], [104, 0.121], [122, 0.072], [150, 0.034], [180, 0.026]]
/** The same, parted: open in the middle up to the parting */
const PARTED: [number, number][] = [[0, 0.206], [14, 0.202], [28, 0.187], ...SHORT.slice(3)]
/** Longer hair: from the temples down over the ears */
const LONG: [number, number][] = [[0, 0.206], [16, 0.202], [31, 0.186], [43, 0.165], [53, 0.138], [62, 0.07], [71, 0.02], [90, 0.0], [120, -0.01], [180, -0.01]]
/** Combed back: the ears free, everything else up */
const TIED: [number, number][] = [[0, 0.181], [24, 0.179], [39, 0.17], [50, 0.148], [59, 0.112], [67, 0.086], [80, 0.09], [87, 0.117], [104, 0.118], [122, 0.072], [150, 0.032], [180, 0.02]]

type Lock = [pts: V3[], wide: number[], thick: number[]]
/** Lays locks over the head: a point that would lie in the skull is lifted onto it */
const lay = (locks: Lock[], k = 0.007, n = 3): Hairy[] =>
  locks.map(([p, w, t]) => {
    const free = p.map((q, i): V3 => {
      const lack = t[i] * 0.45 - skull(...q)
      if (lack <= 0 || q[1] < 0.03) return q
      const [x, y, z] = [q[0] - C[0], q[1] - C[1], q[2] - C[2]]
      const l = Math.hypot(x, y, z) || 1
      return [q[0] + (x / l) * lack, q[1] + (y / l) * lack, q[2] + (z / l) * lack]
    })
    return ribbon(free, w, t, C, { k, n })
  })
const flipped = (l: Lock[]): Lock[] => l.map(([p, w, t]) => [p.map((q): V3 => [-q[0], q[1], q[2]]), w, t])
/** A round lock: curls, braids, the turns of a bun; its hairs run around its axis */
const curl = (c: V3, r: number, axis: V3, k: number): Hairy => ({ ...ball(c, r, k), on: (x, y, z) => [0.5 + (0.5 * ((x - c[0]) * axis[0] + (y - c[1]) * axis[1] + (z - c[2]) * axis[2])) / r, 0.5] })

/** Which of the shapes a point lies on */
function owner(list: Hairy[]) {
  return ([x, y, z]: V3) => {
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

/** A strand that waves from side to side on its way down */
const wavy = (p: V3[], amount: number, phase: number): V3[] => p.map(([x, y, z], i): V3 => (i < 2 ? [x, y, z] : [x + amount * Math.sin(i * 1.9 + phase), y, z + amount * 0.7 * Math.cos(i * 1.9 + phase)]))

/** Long hair down the back, from the crown over the shoulders to `end` */
function back(end: number, wave: number, wide: number): Lock[] {
  const out: Lock[] = []
  for (const [i, f] of [180, 142, 218, 104, 256].entries()) {
    const s = Math.sin(f * DEG)
    const c = Math.cos(f * DEG)
    const fall = (y: number): V3 => {
      const t = step(0.06, -0.1, y)
      return [s * mix(0.095, wide, t), y, C[2] + c * mix(0.11, 0.114, t) - 0.008 * t]
    }
    const ys = [0.05, -0.01, -0.07, -0.125, end - 0.012 * Math.sin(i * 2.3)].filter((y, j, a) => j === a.length - 1 || y > end + 0.03)
    out.push([wavy([on(10, f, 0.004), on(42, f, 0.01), on(74, f, 0.013), ...ys.map(fall)], wave, i * 1.7), [0.018, 0.038, 0.046, ...ys.map((_, j) => (j === ys.length - 1 ? 0.026 : 0.047))], [0.009, 0.013, 0.015, ...ys.map((_, j) => (j === ys.length - 1 ? 0.004 : 0.0165))]])
  }
  return out
}
/** What fills the space between long hair and the neck, so nobody looks through */
const behind = (end: number): Hairy => ({ ...egg([0, (0.1 + end) / 2, -0.066], [0.078, (0.13 - end) / 2, 0.036], 0.02), on: (x, _y, z) => [zigzag((Math.atan2(x, z - C[2]) / Math.PI) * 9), 0.5] })

const sides = (hi: number, lo: number, amount = 1) => ([x, y, z]: V3) => step(hi, lo, y) * step(0.02, 0.05, Math.abs(x) + Math.max(0, -z - 0.05)) * amount

const STYLES: Record<HairStyle, () => Hair> = {
  waves: () => {
    // Parted on the left, falling in loose waves in front of the shoulders
    const right: Lock[] = [
      [wavy([[0.02, 0.236, -0.006], [-0.04, 0.226, 0.008], [-0.084, 0.184, 0.008], [-0.106, 0.124, -0.006], [-0.114, 0.056, -0.014], [-0.117, -0.012, -0.008], [-0.115, -0.076, 0.012], [-0.118, -0.134, 0.04], [-0.108, -0.176, 0.058]], 0.0075, 1.9), [0.016, 0.032, 0.036, 0.037, 0.038, 0.039, 0.039, 0.034, 0.016], [0.006, 0.0125, 0.0145, 0.015, 0.015, 0.0155, 0.016, 0.0135, 0.004]],
      [wavy([[0.022, 0.234, 0.022], [-0.018, 0.231, 0.05], [-0.064, 0.2, 0.06], [-0.093, 0.146, 0.046], [-0.105, 0.084, 0.031], [-0.107, 0.02, 0.034], [-0.102, -0.042, 0.054], [-0.105, -0.102, 0.08], [-0.092, -0.15, 0.095]], 0.007, 0.7), [0.014, 0.026, 0.031, 0.032, 0.032, 0.033, 0.033, 0.029, 0.012], [0.006, 0.0115, 0.0135, 0.014, 0.014, 0.0145, 0.0155, 0.013, 0.004]],
      [wavy([[0.023, 0.229, 0.04], [-0.008, 0.226, 0.078], [-0.046, 0.203, 0.093], [-0.076, 0.16, 0.08], [-0.0915, 0.106, 0.062], [-0.0955, 0.05, 0.057], [-0.089, -0.004, 0.07], [-0.092, -0.056, 0.09], [-0.079, -0.1, 0.1]], 0.006, 2.2), [0.009, 0.016, 0.0185, 0.0185, 0.018, 0.0185, 0.0185, 0.015, 0.005], [0.005, 0.0095, 0.0105, 0.011, 0.011, 0.0115, 0.012, 0.01, 0.003]],
    ]
    const left: Lock[] = [
      [wavy([[0.022, 0.235, -0.004], [0.07, 0.208, 0.006], [0.1, 0.148, 0.0], [0.11, 0.08, -0.012], [0.116, 0.012, -0.012], [0.115, -0.054, 0.004], [0.119, -0.116, 0.036], [0.109, -0.168, 0.055]], 0.0075, 4.1), [0.016, 0.031, 0.036, 0.038, 0.039, 0.039, 0.034, 0.016], [0.006, 0.012, 0.0145, 0.015, 0.0155, 0.016, 0.0135, 0.004]],
      [wavy([[0.024, 0.232, 0.026], [0.058, 0.213, 0.052], [0.088, 0.162, 0.053], [0.102, 0.1, 0.034], [0.107, 0.034, 0.032], [0.103, -0.03, 0.05], [0.107, -0.09, 0.076], [0.093, -0.142, 0.093]], 0.007, 2.6), [0.013, 0.025, 0.03, 0.032, 0.033, 0.033, 0.029, 0.012], [0.006, 0.011, 0.013, 0.014, 0.0145, 0.0155, 0.013, 0.004]],
    ]
    return { base: [cap(0.007), hairline(LONG.map(([a, y]): [number, number] => [a, y + (a < 40 ? 0.004 : 0)])), behind(-0.15)], locks: lay([...back(-0.18, 0.008, 0.094), right[0], left[0], right[1], left[1], right[2]]) }
  },
  long: () => {
    // Straight and sleek, parted in the middle, a shorter strand framing the face
    const side: Lock[] = [
      [[[0.003, 0.236, -0.016], [0.064, 0.211, -0.012], [0.101, 0.15, -0.016], [0.112, 0.08, -0.022], [0.113, 0.008, -0.02], [0.113, -0.06, -0.004], [0.117, -0.124, 0.03], [0.109, -0.19, 0.052]], [0.016, 0.034, 0.039, 0.04, 0.041, 0.041, 0.038, 0.022], [0.006, 0.0125, 0.0145, 0.015, 0.0155, 0.0155, 0.013, 0.0035]],
      [[[0.003, 0.237, 0.014], [0.045, 0.225, 0.042], [0.084, 0.176, 0.046], [0.101, 0.112, 0.032], [0.105, 0.044, 0.028], [0.103, -0.024, 0.042], [0.106, -0.09, 0.07], [0.099, -0.156, 0.09], [0.092, -0.204, 0.095]], [0.014, 0.028, 0.032, 0.033, 0.033, 0.034, 0.033, 0.03, 0.018], [0.006, 0.0105, 0.0125, 0.013, 0.0135, 0.014, 0.0135, 0.011, 0.0035]],
      [[[0.0025, 0.234, 0.034], [0.026, 0.228, 0.073], [0.06, 0.192, 0.087], [0.082, 0.142, 0.075], [0.0925, 0.086, 0.06], [0.0925, 0.028, 0.06], [0.088, -0.026, 0.074]], [0.009, 0.0175, 0.0205, 0.0205, 0.0195, 0.0175, 0.007], [0.0045, 0.0085, 0.0095, 0.0095, 0.009, 0.008, 0.003]],
    ]
    const [a, b, c] = side.map((l) => [l, ...flipped([l])])
    return { base: [cap(0.006), hairline(LONG), behind(-0.17)], locks: lay([...back(-0.21, 0.0015, 0.096), ...a, ...b, ...c]) }
  },
  bob: () => {
    // To the chin, turned in at the ends, the fringe swept to one side
    const around: Lock[] = []
    for (const [i, f] of [180, 145, 215, 110, 250, 78, 282].entries()) {
      const s = Math.sin(f * DEG)
      const c = Math.cos(f * DEG)
      const face = f < 90 || f > 270 ? 0.01 : 0
      const at = (y: number, o: number): V3 => [s * (0.099 + o), y, C[2] + c * (0.11 + o) - face]
      around.push([[on(9, f, 0.006), on(42, f, 0.014), on(72, f, 0.018), at(0.07, 0.016), at(0.02, 0.012), at(-0.014 + 0.003 * (i % 2), -0.002), at(-0.028, -0.018)], [0.016, 0.033, 0.039, 0.039, 0.037, 0.031, 0.02], [0.008, 0.013, 0.0145, 0.0145, 0.014, 0.0115, 0.005]])
    }
    const fringe: Lock[] = [
      [[[0.038, 0.229, 0.032], [0.053, 0.213, 0.068], [0.078, 0.172, 0.07], [0.093, 0.114, 0.05], [0.0955, 0.052, 0.044], [0.09, 0.006, 0.044]], [0.01, 0.0185, 0.021, 0.022, 0.0205, 0.007], [0.005, 0.0095, 0.011, 0.0115, 0.0105, 0.004]],
      [[[0.04, 0.23, 0.026], [0.012, 0.231, 0.076], [-0.03, 0.207, 0.0955], [-0.066, 0.167, 0.084], [-0.089, 0.115, 0.06], [-0.0955, 0.058, 0.046], [-0.09, 0.008, 0.044]], [0.011, 0.0215, 0.0245, 0.023, 0.0215, 0.0195, 0.007], [0.005, 0.0105, 0.0115, 0.0115, 0.011, 0.01, 0.004]],
    ]
    return { base: [cap(0.008), hairline(LONG)], locks: lay([...around, ...fringe]) }
  },
  ponytail: () => {
    const combed: Lock[] = []
    for (const f of [18, 52, 80]) combed.push([[on(f > 60 ? 80 : f > 40 ? 63 : 55, f, -0.002), on(f > 60 ? 58 : 32, f * 1.05, 0.0065), on(26, 125, 0.007), [0.004, TAIL.y + 0.012, TAIL.z + 0.014]], [0.017, 0.029, 0.026, 0.01], [0.005, 0.0085, 0.0095, 0.008]])
    const nape: Lock[] = [150, 210].map((f): Lock => [[on(118, f, -0.003), on(92, f, 0.004), on(74, 180 + (f - 180) * 0.4, 0.005), [0, TAIL.y - 0.004, TAIL.z + 0.008]], [0.02, 0.03, 0.025, 0.01], [0.005, 0.0085, 0.009, 0.007]])
    const wisps: Lock[] = [[[[0.074, 0.168, 0.056], [0.0895, 0.122, 0.053], [0.09, 0.078, 0.048], [0.084, 0.036, 0.05]], [0.006, 0.008, 0.007, 0.002], [0.003, 0.0045, 0.004, 0.0015]]]
    const y = TAIL.y
    const z = TAIL.z
    const tail: Lock[] = [
      [[[0, y, z], [0, y + 0.018, z - 0.036], [0.004, y - 0.03, z - 0.064], [-0.003, y - 0.1, z - 0.066], [0.005, y - 0.17, z - 0.05], [-0.002, y - 0.232, z - 0.036]], [0.013, 0.027, 0.036, 0.038, 0.03, 0.006], [0.012, 0.02, 0.025, 0.025, 0.019, 0.004]],
      [[[0.006, y, z], [0.02, y + 0.012, z - 0.034], [0.027, y - 0.04, z - 0.056], [0.021, y - 0.11, z - 0.056], [0.024, y - 0.17, z - 0.044], [0.012, y - 0.204, z - 0.036]], [0.01, 0.017, 0.021, 0.021, 0.016, 0.004], [0.009, 0.0145, 0.018, 0.018, 0.013, 0.003]],
      [[[-0.006, y, z], [-0.02, y + 0.012, z - 0.034], [-0.027, y - 0.04, z - 0.058], [-0.022, y - 0.11, z - 0.058], [-0.024, y - 0.165, z - 0.048], [-0.013, y - 0.214, z - 0.036]], [0.01, 0.017, 0.021, 0.021, 0.016, 0.004], [0.009, 0.0145, 0.018, 0.018, 0.013, 0.003]],
    ]
    return { base: [cap(0.003), hairline(TIED)], locks: lay([...nape, ...combed, ...flipped(combed), ...wisps, ...flipped(wisps)]), tail: lay(tail, 0.006), tie: [ring([0, y + 0.006, z - 0.011], 0.0165, 0.0165, 0.0085, 0.002, [-1.15, 0, 0])] }
  },
  bun: () => {
    const combed: Lock[] = []
    const top: V3 = [0, 0.243, -0.052]
    for (const f of [180, 140, 220, 100, 260, 66, 294, 32, 328, 0]) combed.push([[on(f < 40 || f > 320 ? 55 : f > 120 && f < 240 ? 112 : 80, f, -0.003), on(f > 120 && f < 240 ? 60 : 42, f, 0.006), top], [0.016, 0.028, 0.013], [0.005, 0.0095, 0.009]])
    const wisps: Lock[] = [[[[0.074, 0.168, 0.058], [0.0905, 0.12, 0.054], [0.0925, 0.072, 0.047], [0.084, 0.026, 0.05]], [0.0065, 0.009, 0.0078, 0.002], [0.003, 0.0048, 0.0042, 0.0015]]]
    const y = 0.27
    const z = -0.066
    const turns = Array.from({ length: 11 }, (_, i): V3 => {
      const a = i * 0.72
      return [Math.sin(a) * 0.027, y - 0.006 + 0.0032 * i, z + Math.cos(a) * 0.027]
    })
    const turn: Hairy = { ...strand(turns, turns.map((_, i) => (i === 0 || i === 10 ? 0.011 : 0.0205)), { k: 0.003, n: 2 }), on: (_x, py) => [zigzag((py - y) * 34), 0.5] }
    return {
      base: [cap(0.003), hairline(TIED)],
      locks: [...lay([...combed, ...wisps, ...flipped(wisps)]), curl([0, y - 0.004, z], 0.036, [0, 1, 0], 0.008), turn],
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
    return { base: [cap(0.016), hairline(LONG.map(([a, y]): [number, number] => [a, a < 60 ? y + 0.004 : y + 0.012]))], locks: out, cell: 0.0085 }
  },
  braids: () => {
    const combed: Lock[] = []
    const knot: V3 = [0.091, 0.048, -0.032]
    for (const f of [168, 132, 98, 66, 36, 12]) combed.push([[on(f > 60 ? 20 : 28, 6 + f * 0.1, 0.004), on(f > 90 ? 62 : 55, f, 0.0075), on(88, mix(f, 105, 0.45), 0.005), knot], [0.014, 0.029, 0.027, 0.012], [0.005, 0.009, 0.0095, 0.009]])
    // Three strands that cross: seen from outside a row of slanted eggs, each lying over the next
    const braid: Hairy[] = []
    for (let i = 0; i < 12; i++) {
      const t = i / 11
      const y = 0.034 - t * 0.2
      const x = 0.095 + 0.008 * Math.sin(t * 2.6)
      const z = -0.028 + 0.116 * step(0.05, 0.75, t)
      const s = i % 2 ? 1 : -1
      const tilt = 0.62 * s
      braid.push({ ...egg([x + s * 0.0062, y, z], [0.0148 - 0.0045 * t, 0.019 - 0.003 * t, 0.014 - 0.004 * t], 0.0028, [0, 0, tilt]), on: (px, py) => [0.5 + 32 * ((px - x - s * 0.0062) * Math.cos(tilt) + (py - y) * Math.sin(tilt)), t] })
    }
    const end: V3 = [0.099, -0.173, 0.09]
    const tip = strand([end, [end[0], end[1] - 0.02, end[2] + 0.003], [end[0] - 0.002, end[1] - 0.045, end[2] + 0.003]], [0.0068, 0.0108, 0.003], { k: 0.003 })
    return { base: [cap(0.004), hairline(TIED)], locks: [...lay([...combed, ...flipped(combed)]), ...braid.flatMap(both).map((b, i): Hairy => (i % 2 ? { ...b, on: (x, y, z) => braid[(i - 1) / 2].on!(-x, y, z) } : b)), ...both(tip)], tie: both(ring([end[0], end[1] + 0.001, end[2]], 0.0072, 0.0072, 0.0042, 0.001)), cell: 0.007 }
  },
  buns: () => {
    const combed: Lock[] = []
    const knot: V3 = [0.056, 0.222, -0.03]
    for (const f of [165, 130, 98, 68, 40, 14]) combed.push([[on(f < 40 ? 55 : f > 120 ? 112 : 82, f, -0.003), on(f > 120 ? 74 : 52, mix(f, 90, 0.3), 0.006), knot], [0.016, 0.027, 0.012], [0.005, 0.0095, 0.009]])
    const wisps: Lock[] = [[[[0.072, 0.17, 0.058], [0.0895, 0.124, 0.054], [0.0915, 0.072, 0.048], [0.0865, 0.022, 0.052]], [0.0062, 0.0088, 0.0078, 0.002], [0.003, 0.0046, 0.0042, 0.0015]]]
    const turns = Array.from({ length: 10 }, (_, i): V3 => {
      const a = i * 0.76
      return [0.064 + Math.sin(a) * 0.02, 0.2475 + 0.003 * i, -0.034 + Math.cos(a) * 0.02]
    })
    const bun: Hairy[] = [curl([0.064, 0.2495, -0.034], 0.028, [0.4, 0.9, 0], 0.006), { ...strand(turns, turns.map((_, i) => (i === 0 || i === 9 ? 0.0085 : 0.0165)), { k: 0.003, n: 2 }), on: (_x, y) => [zigzag((y - 0.25) * 38), 0.5] }]
    return { base: [cap(0.003), hairline(TIED)], locks: [...lay([...combed, ...flipped(combed), ...wisps, ...flipped(wisps)]), ...bun.flatMap(both)], tie: both(ring([0.0575, 0.2295, -0.0325], 0.022, 0.022, 0.0058, 0.002, [0, 0, -0.42])) }
  },
  quiff: () => {
    // Short sides, the top combed up and back
    const top: Lock[] = []
    for (const [i, x] of [-0.054, 0.054, -0.033, 0.033, -0.011, 0.012].entries()) {
      const a = Math.abs(x)
      const o = 0.004 * Math.sin(i * 2.1)
      top.push([[[x * 1.02, 0.187 - a * 0.34, 0.078 - a * a * 6.5], [x * 1.08, 0.2175 - a * 0.36, 0.0885 - a * a * 6.5 + o], [x * 1.04 + 0.004, 0.2455 - a * 0.42 + o, 0.063 - a * 0.15], [x * 0.98 + 0.007, 0.2505 - a * 0.42 - o, 0.016], [x * 0.95 + 0.005, 0.238 - a * 0.4, -0.034], [x * 0.92, 0.206 - a * 0.3, -0.082]], [0.011, 0.0175, 0.0195, 0.0205, 0.0195, 0.011], [0.0055, 0.0125, 0.0145, 0.014, 0.0115, 0.0045]])
    }
    return { base: [cap(0.0005), hairline(SHORT)], locks: lay(top, 0.005), fade: sides(0.165, 0.085) }
  },
  crop: () => {
    // Short all over, the top brushed forward into a choppy fringe
    const top: Lock[] = []
    for (const [i, x] of [-0.058, 0.058, -0.04, 0.041, -0.021, 0.022, 0.001].entries()) {
      const a = Math.abs(x)
      const o = Math.sin(i * 2.7)
      top.push([[[x * 0.72, 0.226 - a * 0.2, -0.054], [x * 0.9, 0.2385 - a * 0.42, -0.008], [x + 0.003 * o, 0.2325 - a * 0.42, 0.042], [x * 1.03 + 0.004 * o, 0.2085 - a * 0.36, 0.0785 - a * a * 6], [x * 1.05 + 0.006 * o, 0.1785 - a * 0.2 + 0.004 * o, 0.0885 - a * a * 8]], [0.013, 0.0185, 0.0185, 0.0165, 0.006], [0.006, 0.0115, 0.0115, 0.0105, 0.0035]])
    }
    return { base: [cap(0.001), hairline(SHORT)], locks: lay(top, 0.004), fade: sides(0.16, 0.08, 0.85) }
  },
  part: () => {
    // Parted on the left and combed over
    const over: Lock[] = []
    for (const [i, z] of [-0.07, -0.044, -0.016, 0.012, 0.04, 0.066].entries()) {
      const f = Math.max(0, z) / 0.066
      over.push([[[0.052, 0.2045 - 0.02 * f, z * 0.95], [0.026, 0.2355 - 0.012 * f, z * 1.12 + 0.004], [-0.018, 0.2425 - 0.014 * f, z * 1.18 + 0.004], [-0.06, 0.2195 - 0.012 * f, z * 1.02 + 0.002 * Math.sin(i * 2)], [-0.087, 0.174 - 0.012 * f, z * 0.8 - 0.002], [-0.0925, 0.132, z * 0.62 - 0.006]], [0.012, 0.0195, 0.0215, 0.0205, 0.0175, 0.008], [0.005, 0.0115, 0.0125, 0.0115, 0.0085, 0.0035]])
    }
    const near: Lock[] = [62, 92, 122].map((f): Lock => [[on(36, f, 0.0), on(56, f, 0.004), on(78, f, -0.001)], [0.013, 0.02, 0.012], [0.005, 0.0075, 0.003]])
    return { base: [cap(0.002), hairline(SHORT)], locks: lay([...near, ...over], 0.005), fade: sides(0.135, 0.06, 0.6) }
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
    return { base: [cap(0.0), hairline(SHORT), { ...egg([0, 0.186, -0.008], [0.076, 0.052, 0.086], 0.008), on: () => [0.5, 0.5] }], locks: out, cell: 0.0072, fade: sides(0.165, 0.085) }
  },
  buzz: () => ({ base: [cap(-0.0018), hairline(SHORT)], locks: [], fade: ([, y]) => 0.35 + 0.45 * step(0.17, 0.07, y) }),
  swept: () => {
    // Longer, swept back behind the ears to the nape
    const locks: Lock[] = []
    for (const [i, x] of [-0.06, 0.06, -0.036, 0.036, -0.012, 0.012].entries()) {
      const a = Math.abs(x)
      const o = Math.sin(i * 2.4)
      locks.push([[[x, 0.1905 - a * 0.42, 0.076 - a * a * 7], [x * 1.1, 0.226 - a * 0.42, 0.068 - a * a * 6], [x * 1.24, 0.2445 - a * 0.48 + 0.002 * o, 0.016], [x * 1.32, 0.2275 - a * 0.42, -0.05], [x * 1.3, 0.168 - a * 0.2, -0.108], [x * 1.18, 0.094, -0.12], [x * 1.05 + 0.003 * o, 0.032 - 0.006 * o, -0.104]], [0.0115, 0.0185, 0.0215, 0.0235, 0.0245, 0.0225, 0.01], [0.005, 0.0115, 0.0125, 0.0125, 0.0125, 0.011, 0.0035]])
    }
    const side: Lock[] = [[[[0.081, 0.146, 0.046], [0.0945, 0.141, 0.0], [0.094, 0.113, -0.052], [0.08, 0.066, -0.09]], [0.009, 0.018, 0.0205, 0.009], [0.004, 0.0085, 0.01, 0.004]]]
    return { base: [cap(0.002), hairline(TIED)], locks: lay([...side, ...flipped(side), ...locks], 0.005) }
  },
  curtains: () => {
    // Parted in the middle, the fringe falls to both sides of the forehead
    const side: Lock[] = [
      [[[0.002, 0.232, -0.066], [0.022, 0.206, -0.102], [0.034, 0.148, -0.121], [0.034, 0.088, -0.116], [0.027, 0.034, -0.101]], [0.013, 0.025, 0.028, 0.0235, 0.008], [0.006, 0.0125, 0.0135, 0.011, 0.0035]],
      [[[0.003, 0.238, -0.052], [0.05, 0.219, -0.062], [0.086, 0.16, -0.064], [0.087, 0.1, -0.072], [0.07, 0.05, -0.084]], [0.013, 0.026, 0.0285, 0.0235, 0.008], [0.006, 0.0125, 0.0135, 0.011, 0.0035]],
      [[[0.004, 0.242, -0.03], [0.055, 0.226, -0.006], [0.092, 0.176, 0.0], [0.1, 0.13, -0.014], [0.096, 0.094, -0.03]], [0.013, 0.025, 0.027, 0.0225, 0.0075], [0.006, 0.0125, 0.0135, 0.011, 0.0035]],
      [[[0.004, 0.242, -0.006], [0.043, 0.234, 0.038], [0.077, 0.197, 0.057], [0.094, 0.149, 0.044], [0.096, 0.108, 0.025]], [0.012, 0.022, 0.0245, 0.0215, 0.0065], [0.0055, 0.0115, 0.0125, 0.0105, 0.0035]],
      [[[0.003, 0.238, 0.02], [0.02, 0.237, 0.07], [0.046, 0.211, 0.0965], [0.069, 0.171, 0.0915], [0.083, 0.128, 0.0715]], [0.0105, 0.0185, 0.021, 0.0185, 0.0055], [0.005, 0.0105, 0.0115, 0.01, 0.003]],
    ]
    return { base: [cap(0.007), hairline(PARTED)], locks: lay(side.flatMap((l) => [l, ...flipped([l])]), 0.005) }
  },
  fluffy: () => {
    // Full and soft on top, falling onto the forehead; the sides short
    const locks: Lock[] = []
    for (const [i, f] of [180, 145, 215, 110, 250].entries()) locks.push([[on(6, f, 0.011), on(32, f, 0.021), on(60, f + 5 * Math.sin(i * 2), 0.016), on(82, f, 0.001)], [0.015, 0.0285, 0.0285, 0.01], [0.008, 0.0135, 0.0125, 0.004]])
    for (const [i, x] of [-0.063, 0.063, -0.043, 0.044, -0.022, 0.023, 0.001].entries()) {
      const a = Math.abs(x)
      const o = Math.sin(i * 2.9 + 0.6)
      locks.push([[[x * 0.6, 0.234 - a * 0.1, -0.056], [x * 0.92, 0.2575 - a * 0.42, -0.008 + 0.004 * o], [x * 1.06, 0.2505 - a * 0.46 + 0.003 * o, 0.05], [x * 1.09 + 0.005 * o, 0.2165 - a * 0.4, 0.0935 - a * a * 6.5], [x * 1.08 + 0.01 * o, 0.1665 - a * 0.1 + 0.006 * o, 0.0975 - a * a * 8.5]], [0.0145, 0.0225, 0.0245, 0.0215, 0.006], [0.0085, 0.0145, 0.0155, 0.013, 0.0035]])
    }
    return { base: [cap(0.003), hairline(SHORT)], locks: lay(locks, 0.005), fade: sides(0.13, 0.06, 0.7) }
  },
}

/** Hair, hair ties and hats of a person */
export function hairParts(look: Look, place: Part['place'], bare: Dist): Part[] {
  skull = bare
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
        // Every lock a little different; darker near the roots, lighter toward the ends of long hair
        const tone = Math.sin(of(p) * 12.9898 + 4.1) * 0.5 + 0.5
        const h = blendRgb(deep, light, 0.3 + 0.24 * tone + 0.28 * step(0.09, -0.15, p[1]) + 0.12 * step(0.17, 0.25, p[1]))
        return style.fade ? blendRgb(h, blendRgb(skin, c, 0.6), 0.62 * style.fade(p)) : h
      },
      lock: (p: V3): [number, number] => {
        const [across, along] = shapes[of(p)].on?.(...p) ?? [0, 0.5]
        return [across * 0.5 + 0.5, along]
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
      out.push({ blobs: [egg([0, 0.158, -0.018], [0.103, 0.106, 0.1175], 0.01), carve(half([0, 0.142, 0], [0, -1, -0.14]), 0.01), ball([0, 0.27, -0.03], 0.02, 0.02)], cell: 0.0098, far: 0.022, paint: col, rough: 0.95, sheen: 1, place, bind: to('head'), pattern: 'knit' })
      out.push({ blobs: [ring([0, 0.153, -0.0145], 0.0975, 0.1105, 0.0125, 0.004, [-0.1, 0, 0], 1.75)], cell: 0.0098, far: 0.022, paint: dim(col, 0.88), rough: 0.95, sheen: 1, place, bind: to('head'), pattern: 'rib' })
    } else {
      // Worn backwards
      const crown = [egg([0, 0.151, -0.012], [0.0985, 0.1035, 0.113], 0.01), carve(half([0, 0.153, 0], [0, -1, 0.05]), 0.005)]
      const d = distance(crown)
      out.push({ blobs: crown, cell: 0.0098, far: 0.022, paint: col, rough: 0.86, sheen: 0.5, place, bind: to('head') })
      out.push({ blobs: [slab([0, 0.149, -0.144], [0.067, 0.0045, 0.052], 0.004, 0.004, [-0.2, 0, 0]), carve({ c: [0, 0.15, -0.1], r: FAR_AWAY, k: 0, d: (x, _y, z) => -(Math.hypot(x / 0.072, (z + 0.096) / 0.1) - 1) * 0.07 }, 0.003)], cell: 0.0082, far: 0.02, paint: dim(col, 0.86), rough: 0.86, sheen: 0.5, place, bind: to('head') })
      out.push({ blobs: [{ c: [0, 0.16, 0.07], r: 0.07, k: 0, d: (x, y, z) => Math.max(Math.abs(d(x, y, z) - 0.0015) - 0.0022, Math.abs(y - 0.161) - 0.0075, Math.abs(x) - 0.055, 0.02 - z) }], cell: 0.0066, near: true, paint: dim(col, 0.6), rough: 0.7, place, bind: to('head') })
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
