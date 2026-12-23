import { ARM, BONE, EYE, FRAMES, HEAD_Y, HEAD_Z, HIP_Y, LEG, LIDS, SHOULDER_Y, SPREAD, type Bone, type Kind } from './humanFrame'
import { hairParts } from './humanHair'
import type { Look } from './humanLook'
import { blendRgb, dim, rgb, sculptParts, type BodyMesh, type Part, type Rgb, type Weights } from './humanParts'
import { ball, both, carve, column, curve, distance, egg, facing, FAR_AWAY, lerp3, limb, mirrored, mix, ring, rod, slab, step, strand, touch, within, type Blob, type Dist, type Row, type V3 } from './sculpt'

/*
 * The people: body, face and clothes sculpted from a look (humanLook.ts) with the tools of sculpt.ts; the hair has its own
 * file (humanHair.ts). Everything is made in the resting pose (arms spread, legs straight; humanFrame.ts) in the size of
 * someone of 1.7 m; every part says which bones carry it. Clothes are bodies of their own, a little wider than the person
 * inside, so nothing shows through when an arm or a knee bends. Pure (runs in humanWorker.ts).
 */

/** Half widths and half depths of the trunk, radii of the limbs */
interface Figure {
  hips: [number, number]
  waist: [number, number]
  ribs: [number, number]
  pits: [number, number]
  /** Shoulder, neck */
  delt: number
  neck: number
  bust: number
  /** Upper arm, elbow, wrist */
  arm: [number, number, number]
  /** Thigh, knee, calf, ankle */
  leg: [number, number, number, number]
  hand: number
  /** Where a loose top ends */
  hem: number
}

const FIGURES: Record<Kind, Figure> = {
  woman: { hips: [0.144, 0.105], waist: [0.101, 0.079], ribs: [0.114, 0.09], pits: [0.12, 0.083], delt: 0.04, neck: 0.0375, bust: 0.045, arm: [0.036, 0.03, 0.022], leg: [0.067, 0.047, 0.046, 0.032], hand: 0.92, hem: 0.905 },
  man: { hips: [0.135, 0.102], waist: [0.12, 0.093], ribs: [0.138, 0.105], pits: [0.147, 0.098], delt: 0.0445, neck: 0.048, bust: 0, arm: [0.044, 0.038, 0.028], leg: [0.0715, 0.053, 0.05, 0.036], hand: 1.04, hem: 0.87 },
  girl: { hips: [0.125, 0.095], waist: [0.094, 0.076], ribs: [0.104, 0.083], pits: [0.109, 0.077], delt: 0.037, neck: 0.0355, bust: 0, arm: [0.032, 0.027, 0.0205], leg: [0.06, 0.043, 0.0415, 0.03], hand: 0.93, hem: 0.925 },
  boy: { hips: [0.121, 0.093], waist: [0.105, 0.084], ribs: [0.118, 0.091], pits: [0.128, 0.085], delt: 0.043, neck: 0.0405, bust: 0, arm: [0.036, 0.031, 0.024], leg: [0.0615, 0.046, 0.0445, 0.033], hand: 1, hem: 0.88 },
  child: { hips: [0.13, 0.11], waist: [0.12, 0.103], ribs: [0.117, 0.097], pits: [0.12, 0.09], delt: 0.047, neck: 0.046, bust: 0, arm: [0.041, 0.036, 0.029], leg: [0.07, 0.053, 0.05, 0.041], hand: 1.1, hem: 0.87 },
}

/** Direction of the spread arm on the right side (x < 0) */
const ARM_X = -Math.sin(SPREAD)
const ARM_Y = -Math.cos(SPREAD)
const KNEE = LEG.sole + LEG.shin
/** Middle of the neck where the clothes end (z) */
const NECK_C = -0.01

/* ---------- bones ---------- */

const w = (b: Bone, k: number): [number, number] => [BONE[b], k]
const only = (b: Bone) => (): Weights => [w(b, 1)]

/** A joint between two bones with the half turned one between them; t: 0 on the first, 1 on the second */
const joint = (a: Bone, half: Bone, b: Bone, t: number, k = 1): Weights => [w(a, k * (1 - t) * (1 - t)), w(half, k * 2 * t * (1 - t)), w(b, k * t * t)]

/** Trunk by height */
function trunk(y: number, k = 1): Weights {
  const u = step(HIP_Y + 0.03, HIP_Y + 0.16, y)
  const v = step(HIP_Y + 0.16, HIP_Y + 0.31, y)
  return [w('hips', k * (1 - u)), w('spine', k * u * (1 - v)), w('chest', k * u * v)]
}

/** Along the right arm: how far the point lies from the shoulder joint toward the hand */
const along = (S: V3, x: number, y: number) => (-Math.abs(x) - S[0]) * ARM_X + (y - S[1]) * ARM_Y

/** Trunk and arms of a top: which of the two a point belongs to follows from how near it lies to either */
const topBind =
  (S: V3, body: Dist, sleeve: Dist): Part['bind'] =>
  ([x, y, z]) => {
    const a = step(-0.045, 0.04, body(x, y, z) - sleeve(-Math.abs(x), y, z))
    const s = x < 0 ? 'N' : 'P'
    if (a <= 0) return hemBind([x, y, z], [x, y, z])
    const out = trunk(y, (1 - a) * (1 - a))
    out.push(w(`halfArm${s}`, 2 * a * (1 - a)))
    const e = step(ARM.upper - 0.055, ARM.upper + 0.055, along(S, x, y))
    out.push(...joint(`arm${s}`, `halfElbow${s}`, `elbow${s}`, e, a * a))
    return out
  }

/** Trousers: hips, thigh and shin of the side the point lies on */
const legBind: Part['bind'] = ([x, y]) => {
  // The waistband bends with the trunk, like the top over it
  if (y > HIP_Y + 0.055) return trunk(y)
  const s = x < 0 ? 'N' : 'P'
  // Between the legs both sides hold on to the hips
  const side = step(0, 0.03, Math.abs(x))
  const t = step(HIP_Y + 0.055, HIP_Y - 0.12, y) * mix(0.35, 1, side)
  if (y > HIP_Y - 0.2) return joint('hips', `halfHip${s}`, `thigh${s}`, t)
  return joint(`thigh${s}`, `halfKnee${s}`, `knee${s}`, step(KNEE + 0.06, KNEE - 0.06, y))
}

/** The part of a top that hangs over the trousers: it gives way to the thigh that moves below it */
const hemBind: Part['bind'] = ([x, y]) => {
  if (y > HIP_Y + 0.03) return trunk(y)
  const s = x < 0 ? 'N' : 'P'
  return joint('hips', `halfHip${s}`, `thigh${s}`, 0.62 * step(HIP_Y + 0.03, HIP_Y - 0.12, y) * mix(0.35, 1, step(0, 0.05, Math.abs(x))))
}

/** Hand and forearm in the space of the right arm (shoulder at 0, down to the fingers) */
const WRIST = -(ARM.upper + ARM.fore)
const KNUCKLES = WRIST - 0.088
const handBind: Part['bind'] = (_p, [, y]) => {
  const g = step(KNUCKLES + 0.008, KNUCKLES - 0.014, y)
  if (g > 0) return [w('handN', 1 - g), w('gripN', g)]
  const h = step(WRIST + 0.05, WRIST - 0.012, y)
  if (y < WRIST + 0.06) return [w('elbowN', 1 - h), w('handN', h)]
  return joint('armN', 'halfElbowN', 'elbowN', step(-ARM.upper + 0.05, -ARM.upper - 0.05, y))
}

/* ---------- colors ---------- */

/** Uneven like cloth seen close up */
const uneven = (x: number, y: number, z: number) => Math.sin(x * 61 + y * 23) * Math.sin(y * 47 - z * 31) * Math.sin(z * 53 + x * 17)
const cloth = (c: Rgb, k = 0.04) => (p: V3): Rgb => dim(c, 1 + k * uneven(p[0], p[1], p[2]))
/** Jeans: worn lighter on the thighs and knees, darker at the sides and in the creases */
const denim = (c: Rgb): Part['paint'] => {
  const worn = blendRgb(c, [0.72, 0.8, 0.9], 0.42)
  return ([x, y, z], [, , nz]) => {
    const front = Math.max(0, nz) * step(0.36, 0.6, y) * step(0.93, 0.78, y) + 0.5 * Math.max(0, -nz) * step(0.7, 0.82, y) * step(0.95, 0.86, y)
    return dim(blendRgb(c, worn, 0.75 * front + 0.12), 1 + 0.06 * uneven(x * 1.6, y * 1.2, z * 1.6))
  }
}
const denimTop = (c: Rgb): Part['paint'] => ([x, y, z], [, , nz]) => dim(blendRgb(c, [0.72, 0.8, 0.9], 0.12 + 0.2 * Math.max(0, nz)), 1 + 0.06 * uneven(x * 1.6, y * 1.2, z * 1.6))

/* ---------- head ---------- */

const headBind =
  (neck: Dist, head: Dist): Part['bind'] =>
  ([, y], [qx, qy, qz]) => {
    const h = step(-0.012, 0.022, neck(qx, qy, qz) - head(qx, qy, qz))
    const n = step(HEAD_Y - 0.11, HEAD_Y - 0.03, y)
    return [w('head', h), w('neck', (1 - h) * n), w('chest', (1 - h) * (1 - n))]
  }

interface Face {
  /** Width of the jaw, length of the chin, size of the eyes and the nose, thickness of the brows, fullness of the lips */
  jaw: number
  chin: number
  eyes: number
  nose: number
  brow: number
  lips: number
  cheek: number
}
const FACES: Record<Kind, Face> = {
  woman: { jaw: 0.92, chin: 1, eyes: 1, nose: 0.82, brow: 0.9, lips: 1.12, cheek: 1.04 },
  man: { jaw: 1.09, chin: 1.08, eyes: 0.92, nose: 1.04, brow: 1.3, lips: 0.85, cheek: 0.96 },
  girl: { jaw: 0.93, chin: 0.93, eyes: 1.05, nose: 0.76, brow: 0.88, lips: 1, cheek: 1.1 },
  boy: { jaw: 0.99, chin: 0.97, eyes: 1, nose: 0.86, brow: 1.12, lips: 0.85, cheek: 1.04 },
  child: { jaw: 1, chin: 0.8, eyes: 1.12, nose: 0.74, brow: 0.88, lips: 0.85, cheek: 1.2 },
}

/** The skin of the head in its own space (origin at the joint of the head, a head of size 1) */
function headShape(look: Look, f: Face, neckR: number, chest: Blob) {
  const skull = [
    egg([0, 0.132, -0.012], [0.083, 0.0915, 0.097], 0.02),
    egg([0, 0.146, 0.026], [0.067, 0.056, 0.057], 0.03),
    // Face, jaw, cheeks and chin
    egg([0, 0.068, 0.018], [0.0665, 0.074 * f.chin, 0.0655], 0.036),
    ...both(egg([0.0245 * f.jaw, 0.0275, 0.035], [0.0255 * f.jaw, 0.0235 * f.chin, 0.031], 0.032)),
    ...both(egg([0.0405, 0.0605, 0.0445], [0.0265 * f.cheek, 0.0255 * f.cheek, 0.028], 0.032)),
    egg([0, 0.0665 - 0.064 * f.chin, 0.0615], [0.0205 * f.jaw, 0.0155, 0.0195], 0.024),
    ...(look.kind === 'man' ? both(ball([0.0425, 0.0235, 0.014], 0.0235, 0.03)) : []),
    // The soft mound the mouth sits on
    egg([0, 0.0335, 0.0735], [0.027, 0.019, 0.0145], 0.026),
    // The bone around the eyes, and the hollows they lie in
    ...both(egg([0.0465, 0.1, 0.031], [0.0275, 0.029, 0.0275], 0.03)),
    ...both(carve(egg([EYE.x + 0.001, EYE.y + 0.0035, 0.0985], [0.0245, 0.0165, 0.0205], 0.016))),
  ]
  const nose = [
    limb([0, 0.104, 0.0765], [0, 0.0705, 0.0905], 0.0058 * f.nose, 0.0082 * f.nose, 0.02),
    egg([0, 0.066, 0.094], [0.0108 * f.nose, 0.0094 * f.nose, 0.0108 * f.nose], 0.011),
    ...both(egg([0.0098 * f.nose, 0.0625, 0.088], [0.006 * f.nose, 0.0056 * f.nose, 0.0072], 0.008)),
  ]
  const ears = [
    ...both(egg([0.0845, 0.0865, -0.014], [0.0085, 0.0275, 0.0185], 0.009, [0, 0.42, -0.13])),
    ...both(carve(egg([0.0935, 0.091, -0.0075], [0.0062, 0.0155, 0.01], 0.006, [0, 0.42, -0.13]))),
  ]
  // A hole for each eye, hidden under the lids (eyeParts)
  const hole = [0.0238, 0.0184] as const
  const sockets = both(carve({ c: [EYE.x + 0.0015, EYE.y + 0.0005, 0.08], r: 0.06, k: 0, d: (x, y, z) => Math.max((Math.hypot((x - EYE.x - 0.0015) / hole[0], (y - EYE.y - 0.0005) / hole[1]) - 1) * hole[1], 0.034 - z) }, 0.001))
  const neck = [limb([0, -0.1, -0.004], [0, 0.035, -0.012], neckR * 1.02, neckR, 0.02), chest]
  return { bare: [...skull, ...nose], skull, neck, all: [...skull, ...neck, ...nose, ...ears, ...sockets] }
}

/** Points on a line drawn over the face: x and y as given, laid onto the skin and lifted off it a little */
const onFace = (d: Dist, pts: readonly (readonly [number, number])[], lift: number): V3[] =>
  pts.map(([x, y]) => {
    const p = touch(d, [x * 1.02, y, 0.16], [-x * 0.35, 0, -1], 0.3)
    return [p[0], p[1], p[2] + lift]
  })

function headParts(look: Look, fig: Figure, S: V3): Part[] {
  const f = FACES[look.kind]
  const frame = FRAMES[look.kind]
  const skin = rgb(look.skin)
  const hair = rgb(look.hair)
  const k = frame.head
  const place = { o: [0, HEAD_Y, HEAD_Z] as V3, s: k }
  // The skin seen in the opening of a top: the upper chest, a little below the cloth
  const under = distance(trunkShape(fig, S, SKIN, 0.03))
  const seen = within(under, { c: [0, 1.34, 0], r: 0.13, k: 0, d: (x, y, z) => Math.max(Math.hypot(x, z - NECK_C) - fig.neck - 0.045, 1.27 - y) }, 0.01)
  const chest: Blob = { c: [0, (seen.c[1] - HEAD_Y) / k, 0], r: 0.13 / k, k: 0.026, d: (x, y, z) => seen.d(x * k, HEAD_Y + y * k, HEAD_Z + z * k) / k }
  const shape = headShape(look, f, fig.neck / k, chest)
  const face = distance(shape.bare)
  const blush = blendRgb(skin, [0.78, 0.17, 0.13], 0.3)
  const dark = blendRgb(dim(skin, 0.55), hair, 0.35)
  const beard = look.beard
  const paint = ([x, y, z]: V3): Rgb => {
    const a = Math.abs(x)
    const cheek = Math.exp(-(((a - 0.046) / 0.019) ** 2) - ((y - 0.058) / 0.015) ** 2) * step(0.02, 0.05, z)
    const nose = Math.exp(-((a / 0.012) ** 2) - ((y - 0.065) / 0.011) ** 2) * step(0.085, 0.1, z)
    const ear = step(0.081, 0.09, a) * 0.5
    let c = blendRgb(skin, blush, Math.min(1, 0.8 * cheek * f.cheek + 0.4 * nose + ear))
    if (beard === 'stubble') c = blendRgb(c, dark, 0.34 * jaw(a, y, z))
    return c
  }
  /** Where the holes for the eyes are cut, the face goes on as if there were none */
  const smooth: Part['facing'] = (q, n) => (q[2] < 0.03 || Math.abs(Math.abs(q[0]) - EYE.x) > 0.037 || Math.abs(q[1] - EYE.y) > 0.032 ? n : facing(face, q))
  const head: Part = { facing: smooth, blobs: shape.all, cell: 0.0072, far: 0.0165, paint, rough: 0.5, skin: true, place, bind: headBind(distance(shape.neck), distance(shape.skull)) }
  const parts: Part[] = [head]

  // Lips: a rosy tone of the skin, closed in a small smile (from above only the upper one shows, and it must not hang)
  const rosy = look.kind === 'woman' ? 0.68 : look.kind === 'girl' ? 0.52 : 0.36
  const lip = blendRgb(skin, blendRgb([0.7, 0.1, 0.115], dim(skin, 0.6), 0.22), rosy)
  const m = look.kind === 'child' ? 0.85 : look.kind === 'man' ? 1.06 : 1
  const t = 0.0034 * f.lips
  // They look out of a beard
  const thick = beard === 'full' ? 0.008 : beard === 'short' ? 0.0042 : 0
  const out = thick ? thick - 0.0004 : 0
  const smile = thick ? 0.0016 : 0.0046
  /** A line across the mouth: half of it from the middle to the corner, the other half mirrored */
  const across = (half: [number, number][]): [number, number][] => [...half.slice(1).reverse().map(([x, y]): [number, number] => [-x, y]), ...half]
  const same = (half: number[]) => [...half.slice(1).reverse(), ...half]
  parts.push({
    blobs: [
      strand(onFace(face, across([[0, 0.0368], [0.0078, 0.0383 + smile * 0.04], [0.0165 * m, 0.0386 + smile * 0.42], [0.024 * m, 0.0389 + smile]]), out - 0.0012), same([t * 0.86, t, t * 0.78, 0.0011]), { k: 0.002, n: 4 }),
      strand(onFace(face, across([[0, 0.0297], [0.0095, 0.0309 + smile * 0.08], [0.0208 * m, 0.0362 + smile * 0.8]]), out - 0.0013), same([t * 1.25, t * 1.1, 0.0011]), { k: 0.002, n: 4 }),
    ],
    cell: look.kind === 'woman' ? 0.0023 : 0.0019, far: 0.0078, paint: lip, rough: 0.4, place, bind: only('head'),
  })
  // The line between them, the corners up
  const line = curve(onFace(face, across([[0, 0.0337], [0.0125, 0.0349 + smile * 0.18], [0.023 * m, 0.0385 + smile]]), out + 0.0012), 4)
  parts.push({
    grid: {
      u: line.length - 1, v: 1,
      at: (u, v) => {
        const i = Math.round(u * (line.length - 1))
        const thin = Math.sin(Math.PI * mix(0.1, 0.9, u))
        return { p: [line[i][0], line[i][1] + 0.0015 * thin * (v - 0.5), line[i][2]], n: [0, 0.2, 0.98], c: blendRgb(dim(lip, 0.75), dim(lip, 0.3), thin ** 1.5) }
      },
    },
    paint: lip, rough: 0.7, place, near: true, bind: only('head'),
  })

  // Brows: bones of their own turn them with the view (humanAnim.ts > browsFor)
  const soft = look.kind === 'woman' || look.kind === 'girl' ? 0.0014 : 0
  const b = 0.0031 * f.brow
  const lightHair = hair[0] + hair[1] + hair[2] > 0.9
  parts.push({
    blobs: [strand(onFace(face, [[-0.0155, 0.1297], [-0.0335, 0.1336 + soft], [-0.0545, 0.1264]], 0.0008), [b * 0.9, b, b * 0.55], { k: 0.002, n: 4 })],
    cell: 0.0024, far: 0.0042, paint: dim(hair, lightHair ? 0.5 : 0.62), rough: 0.8, place, twin: true, bind: only('browN'),
  })

  if (thick) {
    const cover = (x: number, y: number, z: number) => jaw(Math.abs(x), y, z)
    parts.push({
      blobs: [
        // Thin at its border, where it comes out of the skin
        { c: [0, 0.025, 0.03], r: 0.12, k: 0, d: (x, y, z) => face(x, y, z) - mix(-0.014, thick, step(0, 0.9, cover(x, y, z))) },
        ...(beard === 'full' ? [egg([0, -0.009, 0.06], [0.026, 0.016, 0.02], 0.014)] : []),
      ],
      cell: 0.0066, far: 0.0155, rough: 0.88, place, bind: only('head'),
      paint: ([x, y, z]) => blendRgb(dim(hair, 0.95 + 0.12 * uneven(x * 4, y * 3, z * 4)), skin, 0.08 + 0.5 * step(0.8, 0.45, cover(x, y, z))),
      pattern: 'hair', lock: ([x, y, z], n) => [(Math.atan2(x, z) / Math.PI + 1) / 2, step(0.05, -0.03, y), downhill(n), 8],
    })
  }

  if (look.glasses) {
    const [gx, gy, gz] = [0.0365, 0.0965, 0.0925]
    const rim = 0.0022
    parts.push({
      blobs: [
        ...both(ring([gx, gy, gz], 0.0255, 0.0225, rim, 0.002, [Math.PI / 2, 0, 0])),
        limb([-0.0115, gy + 0.005, gz + 0.0015], [0.0115, gy + 0.005, gz + 0.0015], rim * 0.9, rim * 0.9, 0.002),
        ...both(strand([[0.0615, gy + 0.005, gz - 0.002], [0.0805, gy + 0.005, 0.054], [0.088, gy + 0.003, -0.004], [0.0875, gy - 0.011, -0.02]], [rim, rim, rim, rim], { k: 0.002, n: 3 })),
      ],
      cell: 0.0029, far: 0.0048, paint: rgb(look.glasses), rough: 0.3, place, bind: only('head'),
    })
  }
  if (look.earrings) parts.push({ blobs: [ring([-0.0885, 0.0525, -0.012], 0.0085, 0.0085, 0.0017, 0, [Math.PI / 2, 0, 0])], cell: 0.0021, near: true, paint: rgb(look.earrings), rough: 0.25, place, twin: true, bind: only('head') })

  parts.push(...eyeParts(look, f, place, skin, hair, face, head))
  parts.push(...hairParts(look, place, distance(shape.skull), { at: [Math.abs(S[0]) / k, (S[1] - HEAD_Y) / k, (S[2] - HEAD_Z) / k], r: (fig.delt + 0.02) / k }))
  return parts
}

/** Straight down along the surface */
const downhill = ([x, y, z]: V3): V3 => {
  const l = Math.sqrt(Math.max(1e-6, 1 - y * y))
  return [(x * y) / l, (y * y - 1) / l, (z * y) / l]
}

/** Where a beard grows: 1 on the jaw, the chin and above the lip, 0 on the cheeks and the neck */
function jaw(a: number, y: number, z: number) {
  const line = 0.04 + 0.72 * Math.max(0, a - 0.034) + 0.14 * Math.max(0, 0.05 - z)
  const below = step(line + 0.013, line - 0.007, y) * step(-0.043, -0.022, y) * step(-0.035, 0.0, z)
  const moustache = step(1.35, 0.6, (a / 0.031) ** 2 + ((y - 0.0455 + 0.05 * a) / 0.0076) ** 2) * step(0.055, 0.075, z)
  return Math.max(below, moustache)
}

/** The opening of an eye: half its width (degrees), how far it is turned toward the temple, like the face there */
const CORNER = 57
const TURNED = 6

/** Eyeballs that can look around, the skin around them, lids that can close. The right side is made, the left one mirrored */
function eyeParts(look: Look, f: Face, place: Part['place'], skin: Rgb, hair: Rgb, face: Dist, head: Part): Part[] {
  const R = EYE.r * f.eyes
  const c: V3 = [-EYE.x, EYE.y, EYE.z]
  const iris = rgb(look.eyes)
  const [pupil, edge] = [0.25, 0.55]
  const white: Rgb = [0.86, 0.855, 0.84]
  const deg = Math.PI / 180
  // Rings around the middle of the eye: angle from the front, color
  const rings: [number, Rgb][] = [
    [0, [0.008, 0.007, 0.007]], [pupil, [0.008, 0.007, 0.007]], [pupil + 0.025, dim(iris, 0.75)], [(pupil + edge) / 2, dim(iris, 1.35)], [edge - 0.08, dim(iris, 0.85)], [edge, dim(iris, 0.2)], [edge + 0.035, white], [0.95, white], [1.6, dim(white, 0.7)],
  ]
  const eye: Part = {
    grid: {
      u: 24, v: rings.length - 1, far: 0.5,
      at: (u, v) => {
        const [a, col] = rings[Math.round(v * (rings.length - 1))]
        const s = u * Math.PI * 2
        const n: V3 = [Math.sin(a) * Math.sin(s), Math.sin(a) * Math.cos(s), Math.cos(a)]
        // The iris is lighter below, where light falls into it; the lid shades the top
        const up = Math.max(0, Math.cos(s))
        const lightness = a > 0.255 && a < edge ? 1 - 0.45 * Math.cos(s) : a > edge ? 1 - 0.38 * up * step(0.2, 0.7, Math.sin(a) * up) : 1
        return { p: [c[0] + n[0] * R, c[1] + n[1] * R, c[2] + n[2] * R], n, c: dim(col, lightness) }
      },
    },
    paint: white, rough: 0.12, place, twin: true, bind: only('eyeN'),
  }
  // The light in the eyes: on the same side of both
  const glint = (side: 1 | -1): Part => ({
    grid: {
      u: 10, v: 1,
      at: (u, v) => {
        const s = u * Math.PI * 2
        const n: V3 = [0.17 + 0.105 * v * Math.sin(s), 0.2 + 0.105 * v * Math.cos(s), 0.95]
        const l = Math.hypot(...n)
        const r = R + 0.0005
        return { p: [side * EYE.x + (n[0] / l) * r, c[1] + (n[1] / l) * r, c[2] + (n[2] / l) * r], n: [n[0] / l, n[1] / l, n[2] / l], c: [1.6, 1.6, 1.6] }
      },
    },
    paint: white, rough: 0.3, place, near: true, bind: only('head'),
  })
  const female = look.kind === 'woman' || look.kind === 'girl'
  const lash = blendRgb(dim(hair, 0.18), [0.012, 0.008, 0.007], 0.6)
  const shadow = dim(blendRgb(skin, [0.42, 0.12, 0.09], 0.42), 0.78)
  const lidSkin = blendRgb(skin, shadow, female ? 0.5 : 0.35)
  // The outer corner lies a little higher
  const lift = (female ? 5 : 2) * deg
  /** On a ball around the eye: l sideways (below 0 toward the temple), a up */
  const around = (l: number, a: number, r: number): V3 => [c[0] + Math.sin(l) * r, c[1] + Math.cos(l) * Math.sin(a) * r, c[2] + Math.cos(l) * Math.cos(a) * r]

  // The skin from the edge of the lids out to the face: over the ball of the eye first, then over the face, as one surface
  const RL = R + 0.0027
  const paint = head.paint as (p: V3, n: V3) => Rgb
  const crease = (female ? 5.5 : 3.5) * deg
  const point = (u: number, t: number): V3 => {
    const w = u * Math.PI * 2
    const [cs, sn] = [Math.cos(w), Math.sin(w)]
    const l = (cs * (CORNER + 2) - TURNED) * deg
    const open = 1 - Math.abs(cs) ** 2.3
    const a = (sn > 0 ? LIDS.up * deg + crease : -LIDS.down * deg) * open - lift * Math.sin(l)
    const p = around(l, a, RL)
    if (t <= 0) return p
    const x = mix(p[0], c[0] - 0.0015 + cs * 0.0292, t)
    const y = mix(p[1], c[1] + 0.0005 + sn * 0.0236, t)
    const far2 = (x - c[0]) ** 2 + (y - c[1]) ** 2
    const lidZ = far2 < RL * RL * 0.98 ? c[2] + Math.sqrt(RL * RL - far2) : c[2] + RL * 0.14 - (Math.sqrt(far2) - RL * 0.99) * 4
    const faceZ = touch(face, [x, y, 0.16], [0, 0, -1], 0.2)[2]
    const k = 0.0075
    const h = k - Math.abs(lidZ - faceZ)
    return [x, y, Math.max(lidZ, faceZ) + (h > 0 ? (h * h) / (4 * k) : 0)]
  }
  const rows = [-1, 0, 0.06, 0.14, 0.25, 0.4, 0.56, 0.74, 0.9, 1]
  const around1 = (u: number) => u - Math.floor(u)
  const sheet: Part = {
    grid: {
      u: 40, v: rows.length - 1, far: 0.45,
      at: (u, v) => {
        const t = rows[Math.round(v * (rows.length - 1))]
        const q = Math.max(0, t)
        const p = point(u, q)
        // The direction it faces, from its neighbors
        const [a, b] = [point(around1(u + 0.012), q), point(around1(u - 0.012), q)]
        const [d, e] = [point(u, q + 0.03), q > 0 ? point(u, Math.max(0, q - 0.03)) : p]
        const s: V3 = [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
        const o: V3 = [d[0] - e[0], d[1] - e[1], d[2] - e[2]]
        let n: V3 = [s[1] * o[2] - s[2] * o[1], s[2] * o[0] - s[0] * o[2], s[0] * o[1] - s[1] * o[0]]
        const l = Math.hypot(...n) * (n[2] < 0 ? -1 : 1) || 1
        // Farther out it goes over into the face
        const out = step(0.22, 0.72, q)
        const m = facing(face, p)
        n = [mix(n[0] / l, m[0], out), mix(n[1] / l, m[1], out), mix(n[2] / l, m[2], out)]
        const w = u * Math.PI * 2
        const sn = Math.sin(w)
        const base = paint(p, n)
        if (t < 0) {
          // The edge of the lid: from the skin back to the eye
          const r = (R + 0.0002) / Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2])
          return { p: [mix(c[0], p[0], r), mix(c[1], p[1], r), mix(c[2], p[2], r)], n, c: sn > 0 ? dim(shadow, 0.5) : blendRgb(shadow, [0.5, 0.16, 0.13], 0.3) }
        }
        // Lashes below only toward the temple; a soft shade in the fold of the lid
        const below = sn < 0 ? step(0.4, -0.9, Math.cos(w)) * (female ? 0.75 : 0.4) + 0.12 : 0
        const near = t === 0 ? 1 : Math.exp(-((t / 0.16) ** 2))
        let col = blendRgb(base, shadow, near * (sn > 0 ? 0.55 * Math.min(1, sn * 2.5) : 0.22))
        if (t === 0 && below) col = blendRgb(col, lash, below)
        // The last row dives under the face
        const z = t === 1 ? -0.0012 : t > 0.5 ? 0.0004 : 0
        return { p: [p[0], p[1], p[2] + z], n, c: col }
      },
    },
    paint: skin, rough: 0.5, skin: true, place, twin: true, on: head, bind: only('head'),
  }

  // The upper lid: part of a ball just over the eye, under the skin around it; its free edge carries the lashes.
  // Enough rows, or it cuts through the eye between two of them and the light in the eye shows on a closed lid
  const line = female ? 7.5 : 4
  const lidRows: [number, number, Rgb][] = [[0, 0.0002, lash], [0, female ? 0.0022 : 0.0016, lash], [line * 0.55, 0.0021, lash], [line, 0.0016, lash], [line + 1.2, 0.0014, lidSkin], ...[20, 33, 46, 59, 72, 84].map((at): [number, number, Rgb] => [at, 0.0013, lidSkin])]
  const lid: Part = {
    grid: {
      u: 22, v: lidRows.length - 1, far: 0.45,
      at: (u, v) => {
        const [up, h, col] = lidRows[Math.round(v * (lidRows.length - 1))]
        const l = mix(-CORNER - TURNED - 1.5, CORNER - TURNED + 1.5, u) * deg
        const open = Math.max(0, 1 - Math.abs((l / deg + TURNED) / CORNER) ** 2.3)
        const a = LIDS.up * deg * open - lift * Math.sin(l) + up * deg * (up > line + 2 ? 1 : mix(0.35, 1, Math.sqrt(open)))
        const p = around(l, a, R + h)
        return { p, n: [(p[0] - c[0]) / (R + h), (p[1] - c[1]) / (R + h), (p[2] - c[2]) / (R + h)], c: col }
      },
    },
    paint: lidSkin, rough: 0.5, place, twin: true, bind: only('lidN'),
  }
  // Lashes that sweep out at the outer corner
  const wing: Part = {
    grid: {
      u: 8, v: 1,
      at: (u, v) => {
        const l = mix(-CORNER - TURNED + 22, -CORNER - TURNED - 7, u) * deg
        const open = Math.max(0, 1 - Math.abs((l / deg + TURNED) / CORNER) ** 2.3)
        const a = LIDS.up * deg * open - lift * Math.sin(l) + (v ? 7 * (1 - u) + 1.5 + 5 * u * u : 4 * u * u) * deg
        const p = around(l, a, R + 0.0024 + 0.0016 * u)
        return { p, n: [0.2, 0.3, 0.93], c: lash }
      },
    },
    paint: lash, rough: 0.7, place, twin: true, near: true, bind: only('lidN'),
  }
  return [eye, glint(-1), glint(1), sheet, lid, ...(female ? [wing] : [])]
}

/* ---------- hands ---------- */

/** The right hand in the space of its arm, half closed; the palm faces the body (+x), the thumb is in front (+z) */
function handShape(k: number, wrist: number): Blob[] {
  const p = (x: number, y: number, z: number): V3 => [x * k, WRIST + y * k, z * k]
  const out: Blob[] = [
    limb([0, WRIST + 0.075, 0], [0, WRIST - 0.012, 0], wrist * 1.12, wrist * 0.94, 0.012),
    slab(p(0.0005, -0.046, 0.0005), [0.0125 * k, 0.043 * k, 0.0355 * k], 0.0118 * k, 0.014),
    egg(p(0.007, -0.03, 0.022), [0.012 * k, 0.025 * k, 0.0145 * k], 0.012),
  ]
  const fingers: [number, number, number][] = [[0.0268, 0.94, 0.0081], [0.0092, 1.05, 0.0083], [-0.0084, 0.99, 0.0079], [-0.0252, 0.8, 0.007]]
  for (const [z, l, r] of fingers) {
    out.push(strand([p(0, -0.078, z), p(0.0025, -0.106, z * 1.04), p(0.0105, -0.106 - 0.027 * l, z * 1.04), p(0.0235, -0.106 - 0.045 * l, z)], [r * k, r * k, r * 0.95 * k, r * 0.8 * k], { k: 0.0035, n: 2 }))
  }
  out.push(strand([p(0.004, -0.018, 0.024), p(0.0105, -0.045, 0.0415), p(0.014, -0.07, 0.0475), p(0.0165, -0.09, 0.0455)], [0.0108 * k, 0.0103 * k, 0.0092 * k, 0.0074 * k], { k: 0.007, n: 2 }))
  return out
}

/* ---------- clothes ---------- */

/** How much wider than the body a top is, by height */
interface Ease {
  hem: number
  hip: number
  waist: number
  ribs: number
  pits: number
  arm: number
}
/** The body itself, a little below the cloth */
const SKIN: Ease = { hem: 0.95, hip: -0.004, waist: -0.004, ribs: -0.003, pits: -0.002, arm: 0 }

/** The trunk of a top: profile of the body plus its ease */
function trunkShape(g: Figure, S: V3, e: Ease, k = 0.03): Blob[] {
  const at = (y: number, [rx, rz]: readonly [number, number], o: number, z = 0, n = 2.25): Row => ({ y, rx: rx + o, rz: rz + o, z, n })
  const mid: [number, number] = [mix(g.hips[0], g.waist[0], 0.45), mix(g.hips[1], g.waist[1], 0.45)]
  const s = Math.abs(S[0])
  const rows: Row[] = [
    ...(e.hem < 0.92 ? [at(e.hem, g.hips, e.hip, -0.004), at(0.95, mid, mix(e.hip, e.waist, 0.45), -0.003)] : [at(e.hem, mid, mix(e.hip, e.waist, 0.3), -0.003)]),
    at(1.032, g.waist, e.waist),
    at(1.145, g.ribs, e.ribs, 0.002),
    at(1.238, g.pits, e.pits, -0.002),
    { y: 1.298, rx: s * 0.9 + e.pits * 0.5, rz: 0.071 + (g.pits[1] - 0.083) * 0.6 + e.pits * 0.6, z: -0.008, n: 2.2 },
    { y: 1.336, rx: mix(s, g.neck, 0.5) + e.pits * 0.4, rz: 0.059 + (g.neck - 0.038) * 0.8 + e.pits * 0.5, z: -0.012 },
    { y: 1.37, rx: g.neck + 0.0165 + e.pits * 0.35, rz: g.neck + 0.0135 + e.pits * 0.35, z: -0.014 },
  ]
  return [
    column(rows, { k, round: 0.012 }),
    // From the neck to the shoulders
    ...both(limb([0.042, 1.353, -0.013], [s, SHOULDER_Y + 0.001, -0.006], 0.02 + e.pits * 0.4, g.delt + e.arm * 0.5, 0.045)),
    ...(g.bust ? both(egg([0.052, 1.198, 0.047], [0.054, 0.05, 0.046 + e.ribs * 0.6], 0.05)) : both(egg([0.065, 1.225, 0.047], [0.067, 0.055, 0.042 + e.pits * 0.6], 0.05))),
  ]
}

const onArm = (S: V3, t: number, z = 0): V3 => [S[0] + ARM_X * t, S[1] + ARM_Y * t, S[2] + z]

/** The right sleeve from the shoulder to `to` (m along the arm), wide by e */
function sleeveShape(g: Figure, S: V3, e: number, to: number, end: number): Blob[] {
  const r0 = g.delt + e * 0.55
  if (to < ARM.upper) return [rod(onArm(S, -0.01), onArm(S, to), r0, end, 0.045, 0.006)]
  const r1 = g.arm[1] + e
  return [limb(onArm(S, -0.002), onArm(S, ARM.upper), r0, r1, 0.045), rod(onArm(S, ARM.upper - 0.02), onArm(S, to), r1, end, 0.03, 0.006)]
}

/** Soft folds around the bent joints and at the hem: how far they stand out */
const folds =
  (amount: number, open = false): Dist =>
  (x, y, z) => {
    const arm = step(0.02, 0.1, Math.abs(x) - 0.15)
    const a = Math.sin((y + Math.abs(x) * 0.8) * 118 + Math.sin(z * 38) * 1.4)
    const b = Math.sin(y * 74 + x * 46 * Math.sign(z || 1) + z * 22)
    return amount * (arm * 0.75 * a + (1 - arm) * 0.6 * b * step(1.1, 0.93, y)) * (open ? step(0.05, 0.09, Math.abs(x)) : 1)
  }

/** How far the opening for the neck reaches: more in front than at the back; f: angle around the neck, 0 in front */
const opening = (g: Figure, front: number, back: number) => (f: number) => g.neck + mix(back, front, ((1 + Math.cos(f)) / 2) ** 1.4)
const neckHole = (r: (f: number) => number): Blob => ({
  c: [0, 1.4, 0], r: FAR_AWAY, k: 0.005, cut: true,
  d: (x, y, z) => Math.max(Math.hypot(x, z - NECK_C) - r(Math.atan2(x, z - NECK_C)), 1.24 - y),
})
/** The edge of the opening, laid onto the garment; from and to: angles in turns, 0 and 1 in front */
function neckline(d: Dist, r: (f: number) => number, lift = 0, from = 0, to = 1, n = 16): V3[] {
  return Array.from({ length: n + 1 }, (_, i): V3 => {
    const f = mix(from, to, i / n) * Math.PI * 2
    const p = touch(d, [Math.sin(f) * r(f), 1.52, NECK_C + Math.cos(f) * r(f)], [0, -1, 0], 0.45)
    return [p[0], p[1] + lift, p[2]]
  })
}
/** A hole for the neck cut square to the cloth along that line, so its edge comes out even also where the chest is steep */
function neckCut(d: Dist, r: (f: number) => number): Blob {
  const n = 32
  const line = Array.from({ length: n + 1 }, (_, i) => {
    const f = (i / n) * Math.PI * 2
    const [above, at, below] = [-0.003, 0, 0.003].map((by) => touch(d, [Math.sin(f) * (r(f) + by), 1.52, NECK_C + Math.cos(f) * (r(f) + by)], [0, -1, 0], 0.45)[1])
    const slope = Math.atan2(above - below, 0.006)
    return [at, Math.cos(slope), Math.sin(slope)] as const
  })
  return {
    c: [0, 1.4, 0], r: FAR_AWAY, k: 0.003, cut: true,
    d: (x, y, z) => {
      const f = Math.atan2(x, z - NECK_C)
      const t = ((f / (Math.PI * 2) + 1) % 1) * n
      const i = Math.min(n - 1, Math.floor(t))
      const [h, c, s] = lerp3(line[i], line[i + 1], t - i)
      // How far below the line, along the cloth
      return Math.max(c * (Math.hypot(x, z - NECK_C) - r(f)) + s * (h - y), 1.24 - y)
    },
  }
}
/** A band around the opening: the cloth thicker there by `lift`, `wide` along it */
function band(d: Dist, r: (f: number) => number, wide: number, lift: number): Blob {
  const edge = strand(neckline(d, r), Array.from({ length: 17 }, () => wide), { n: 2 })
  return {
    c: [0, 1.36, 0], r: 0.13, k: 0,
    d: (x, y, z) => {
      const e = Math.hypot(x, z - NECK_C) - r(Math.atan2(x, z - NECK_C))
      const a = d(x, y, z) - lift
      const b = Math.max(-0.003 - e, edge.d(x, y, z))
      const h = lift - Math.abs(a - b)
      return Math.max(a, b) + (h > 0 ? (h * h) / (4 * lift) : 0)
    },
  }
}
const collarBind: Part['bind'] = ([, y]) => [w('chest', 1 - 0.35 * step(1.35, 1.42, y)), w('neck', 0.35 * step(1.35, 1.42, y))]

/** How the top hangs, by its style; under a jacket it is a little longer in front */
function topEase({ top: { style }, over }: Look, g: Figure): Ease {
  if (style === 'knit') return { hem: g.hem, hip: 0.0165, waist: 0.036, ribs: 0.027, pits: 0.019, arm: 0.019 }
  if (style === 'hoodie' || style === 'sweat') return { hem: g.hem + 0.004, hip: 0.016, waist: 0.034, ribs: 0.025, pits: 0.018, arm: 0.018 }
  if (style === 'roll') return { hem: g.hem - 0.01, hip: 0.0125, waist: 0.013, ribs: 0.008, pits: 0.006, arm: 0.008 }
  return { hem: g.hem - (over ? 0.02 : 0.005), hip: 0.01, waist: 0.02, ribs: 0.013, pits: 0.009, arm: over ? -0.012 : 0.013 }
}
function overEase({ over }: Look, g: Figure): Ease {
  const style = over?.style
  const short = style === 'bomber' || style === 'denim'
  return { hem: short ? g.hem + 0.012 : g.hem - (style === 'cardigan' ? 0.09 : style === 'blazer' ? 0.075 : 0.045), hip: short ? 0.02 : 0.025, waist: style === 'bomber' ? 0.044 : 0.034, ribs: 0.026, pits: 0.0195, arm: style === 'bomber' || style === 'cardigan' ? 0.0195 : 0.0155 }
}
/** The lower edge of the top (its ribbed hem included) and of what is worn open over it */
const RIBS = 0.034
function hemsOf(look: Look, g: Figure): [top: number, over: number] {
  const { style } = look.top
  const top = topEase(look, g).hem - (style === 'knit' || style === 'hoodie' || style === 'sweat' ? RIBS : 0)
  return [top, look.over ? overEase(look, g).hem - (look.over.style === 'bomber' ? RIBS : 0) : top]
}

function topParts(look: Look, g: Figure, S: V3): Part[] {
  const { style, color, accent, stripes } = look.top
  const c = rgb(color)
  const rib = dim(c, 0.9)
  const loose = style === 'knit' || style === 'hoodie' || style === 'sweat'
  const covered = Boolean(look.over)
  const e = topEase(look, g)
  const long = style !== 'tee'
  const body = trunkShape(g, S, e)
  const cuff = ARM.upper + ARM.fore - (loose ? 0.026 : 0.012)
  const right = sleeveShape(g, S, e.arm, long ? cuff : 0.155, long ? g.arm[2] + (loose ? 0.019 : 0.009) : g.arm[0] + 0.018)
  const r = style === 'tee' ? opening(g, 0.032, 0.013) : opening(g, 0.021, 0.0105)
  // The band around the neck covers the edge of the hole
  const banded = style === 'knit' || style === 'sweat'
  const hole = style === 'tee' ? neckCut(distance(body), (f) => r(f) + mix(-0.005, 0.0018, (1 + Math.cos(f)) / 2)) : neckHole(banded ? (f) => r(f) - 0.0075 - 0.003 * Math.max(0, Math.cos(f)) : r)
  // The collar of a roll neck closes the opening
  const holes = style === 'roll' ? [] : [hole]
  const blobs = [...body, ...right.flatMap(both), ...holes]
  // Under an open jacket the sleeves of the tee and the back of its neck do not show: they would only push through
  const under: Dist = (x, y, z) => Math.min(Math.max(1.13 - y, 0.1 - (style === 'roll' ? 0 : 0.034) * step(1.13, 1.25, y) - Math.abs(x)), Math.max(1.2 - y, z + 0.035))
  const shown = covered ? [...body, ...holes, carve({ c: [0, 1.3, 0], r: FAR_AWAY, k: 0, d: under }, 0.01)] : blobs
  const dBody = distance(body)
  const bind = topBind(S, dBody, distance(right))
  const line = stripes && accent ? rgb(accent).map((v, i) => Math.min(1, v / c[i])) : null
  const parts: Part[] = [{ blobs: shown, cell: covered || style === 'tee' ? 0.0122 : 0.016, far: 0.0225, paint: cloth(c), rough: 0.92, sheen: loose ? 1 : 0.6, relief: covered ? undefined : folds(loose ? 0.003 : 0.0018), bind, pattern: line ? 'stripes' : style === 'knit' || style === 'roll' ? 'knit' : undefined, stripe: line ? [line[0], line[1], line[2]] : undefined }]
  const collar = (wide: number, lift: number): Part => ({ blobs: [band(dBody, r, wide, lift)], cell: 0.0062, far: 0.011, paint: rib, rough: 0.92, sheen: 0.7, bind: collarBind, pattern: 'rib' })
  if (style === 'roll') {
    const n = g.neck
    parts.push({
      blobs: [column([{ y: 1.33, rx: n + (covered ? 0.016 : 0.03), rz: n + (covered ? 0.014 : 0.028), z: -0.004 }, { y: 1.352, rx: n + 0.0145, rz: n + 0.0145, z: -0.006 }, { y: 1.385, rx: n + 0.0105, rz: n + 0.0105, z: -0.009 }, { y: 1.412, rx: n + 0.0115, rz: n + 0.0115, z: -0.011 }], { round: 0.007 })],
      cell: 0.0088, far: 0.0145, paint: rib, rough: 0.92, sheen: 0.7, bind: ([, y]) => [w('chest', 1 - step(1.34, 1.41, y) * 0.8), w('neck', step(1.34, 1.41, y) * 0.8)], pattern: 'rib',
    })
  } else if (style === 'knit') parts.push(collar(0.0165, 0.006))
  else if (style === 'sweat') parts.push(collar(0.014, 0.0044))
  else if (style === 'tee') parts.push({ blobs: [strand(neckline(dBody, (f) => r(f) + 0.0025, -0.002), Array.from({ length: 17 }, () => 0.0068), { n: 2 })], cell: 0.0056, near: true, paint: rib, rough: 0.92, sheen: 0.7, bind: collarBind, pattern: 'rib', flat: true })
  if (loose) {
    // Ribbed hem and cuffs: narrower than the cloth that falls over them
    const y = e.hem
    const [hx, hz] = y > 0.91 ? [mix(g.hips[0], g.waist[0], 0.3), mix(g.hips[1], g.waist[1], 0.3)] : g.hips
    parts.push({
      blobs: [column([{ y: y - RIBS, rx: hx + 0.0118, rz: hz + 0.0118, z: -0.004, n: 2.25 }, { y: y + 0.012, rx: hx + 0.013, rz: hz + 0.013, z: -0.004, n: 2.25 }], { round: 0.008 })],
      cell: 0.014, far: 0.0205, paint: rib, rough: 0.92, sheen: 0.7, bind: hemBind, pattern: 'rib',
    })
    parts.push({
      blobs: [rod(onArm(S, cuff - 0.012), onArm(S, cuff + 0.034), g.arm[2] + 0.012, g.arm[2] + 0.009, 0, 0.006)],
      cell: 0.0095, far: 0.021, paint: rib, rough: 0.92, sheen: 0.7, twin: true, bind: only('elbowN'), pattern: 'rib',
    })
  }
  if (style === 'hoodie') parts.push(...hoodParts(g, c, dBody, bind, r, e.hem))
  if (accent && !stripes) parts.push({ ...patch(dBody, 0.0022, slab([0, 1.185, 0.14], [0.044, 0.032, 0.09], 0.012), rgb(accent), bind), pattern: undefined })
  return parts
}

/** Cloth lying on cloth: thicker by `lift` inside the shape, from whose border it rises softly */
const raised = (d: Dist, lift: number, shape: Dist): Dist => (x, y, z) => {
  const e = shape(x, y, z)
  return d(x, y, z) - (e < 0 ? lift * Math.sin(Math.min(1, -e / 0.006) * 1.571) : Math.max(-0.02, -e))
}

/** Something flat sewn or printed on: the garment a little thicker inside a shape */
const patch = (d: Dist, lift: number, shape: Blob, c: Rgb, bind: Part['bind'], cell = 0.0082): Part => ({
  blobs: [{ ...shape, d: raised(d, lift, shape.d) }], cell, far: 0.013, paint: c, rough: 0.9, sheen: 0.4, bind, flat: true,
})

/** Hood lying on the back, its opening around the neck, drawstrings and the pocket on the belly */
function hoodParts(g: Figure, c: Rgb, d: Dist, bind: Part['bind'], r: (f: number) => number, hem: number): Part[] {
  const n = g.neck
  // Thick around the neck, thicker toward the back, where the hood hangs
  const edge = neckline(d, (f) => r(f) + 0.0115, 0.0065)
  const thick = edge.map((_, i) => mix(0.0115, 0.0205, (1 - Math.cos((i / 16) * Math.PI * 2)) / 2))
  const cord = (s: 1 | -1) => strand([[s * 0.026, 1.335], [s * 0.03, 1.29], [s * 0.033, 1.24], [s * 0.032, 1.19]].map(([x, y]): V3 => touch(d, [x, y, 0.2], [0, 0, -1], 0.3)), [0.0034, 0.0034, 0.0034, 0.0042], { n: 3 })
  const y = hem + 0.105
  return [
    {
      blobs: [
        strand(edge, thick, { k: 0.02, n: 2, join: 0.004 }),
        egg([0, 1.348, -0.088], [0.09, 0.043, 0.034], 0.035, [0.4, 0, 0]),
        egg([0, 1.312, -0.106], [0.06, 0.045, 0.026], 0.035, [0.2, 0, 0]),
        carve(limb([0, 1.3, NECK_C], [0, 1.54, NECK_C - 0.012], n + 0.0065, n + 0.03, 0.004)),
      ],
      cell: 0.0108, far: 0.026, paint: dim(c, 0.95), rough: 0.92, sheen: 1, bind: collarBind,
    },
    { blobs: [cord(1), cord(-1)], cell: 0.0036, near: true, paint: [0.86, 0.85, 0.82], rough: 0.8, bind },
    patch(d, 0.0075, { c: [0, y, 0.11], r: 0.17, k: 0, d: (x, py, z) => Math.max(Math.abs(py - y) - 0.056, Math.abs(x) - 0.1 + Math.max(0, py - y + 0.012) * 0.62, 0.02 - z) }, dim(c, 0.94), bind, 0.0115),
  ]
}

/** What is worn open over the top: its front stands apart, so the top shows */
function overParts(look: Look, g: Figure, S: V3): Part[] {
  const over = look.over
  if (!over) return []
  const c = rgb(over.color)
  const { style } = over
  const e = overEase(look, g)
  const cuff = ARM.upper + ARM.fore - (style === 'bomber' ? 0.028 : 0.002)
  const whole = trunkShape(g, S, e, 0.03)
  const right = sleeveShape(g, S, e.arm, cuff, g.arm[2] + (style === 'bomber' ? 0.024 : 0.0165))
  /** Half the width of the opening at a height */
  const open = (y: number) => 0.024 + 0.026 * step(0.98, 0.82, y) + (style === 'blazer' ? 0.04 * step(1.04, 1.31, y) : 0.024 * step(1.1, 1.33, y))
  const gap: Blob = { c: [0, 1.1, 0.1], r: FAR_AWAY, k: 0.011, cut: true, d: (x, y, z) => Math.max(Math.abs(x) - open(y), 0.012 - z) }
  const r = opening(g, 0.034, 0.0155)
  const blobs = [...whole, ...right.flatMap(both), neckHole(r), gap]
  const dBody = distance(whole)
  const bind = topBind(S, dBody, distance(right))
  const d = distance(blobs)
  const parts: Part[] = [{ blobs, cell: 0.0125, far: 0.0225, paint: style === 'denim' ? denimTop(c) : cloth(c), rough: style === 'bomber' ? 0.55 : 0.9, sheen: style === 'bomber' ? 0.2 : 0.7, relief: folds(0.0025, true), bind, pattern: style === 'cardigan' ? 'knit' : undefined }]
  /** A band along the opening from hem to collar: it covers the edge */
  const edge = (from: number, to: number, wide: number, lift: number, col: Rgb): Part => {
    const shape: Dist = (x, y, z) => Math.max(-x - open(y) - wide * 2, from - y, y - to, 0.01 - z)
    const cloth = raised(dBody, lift, shape)
    return {
      blobs: [{ c: [-0.045, (from + to) / 2, 0.09], r: (to - from) / 2 + 0.05, k: 0, box: [[-open(1.33) - wide * 2 - 0.012, from - 0.012, 0], [-0.012, to + 0.012, 0.17]], d: (x, y, z) => Math.max(cloth(x, y, z), open(y) - 0.001 + x) }],
      cell: 0.0075, far: 0.013, paint: col, rough: 0.9, sheen: 0.5, twin: true, bind, flat: true,
    }
  }
  const light = dim(c, style === 'denim' ? 1.1 : 0.9)
  /** A collar turned over: around the back of the neck, in front down to its two points; it lies on the garment */
  const turned = (wide: number, tip: V3 | null, lift: number): Part => {
    const edge = neckline(dBody, r, 0, 0.1, 0.9, 14)
    const area = distance([
      strand(edge, edge.map(() => wide), { k: 0, n: 2 }),
      ...(tip ? [strand([edge[1], [mix(edge[1][0], tip[0], 0.5), mix(edge[1][1], tip[1], 0.5), tip[2]], tip], [wide * 0.8, wide * 0.72, wide * 0.3], { k: 0.004, n: 2 })].flatMap(both) : []),
    ])
    const inner: Dist = (x, _y, z) => -0.003 - (Math.hypot(x, z - NECK_C) - r(Math.atan2(x, z - NECK_C)))
    const cloth = raised(dBody, lift, area)
    const whole: Dist = (x, y, z) => Math.max(cloth(x, y, z), inner(x, y, z), Math.abs(x) < 0.09 && z > 0 ? -gap.d(x, y, z) : -1)
    return { blobs: [{ c: [0, 1.34, 0], r: 0.17, k: 0, d: whole }], flat: true, cell: 0.0062, far: 0.012, paint: light, rough: 0.9, sheen: 0.5, bind: collarBind }
  }
  if (style === 'blazer') {
    // Lapels: a broad fold beside the opening, widest at the chest
    parts.push(patch(d, 0.005, { c: [0, 1.18, 0.08], r: 0.3, k: 0, d: (x, y, z) => { const a = Math.abs(x) - open(y); return Math.max(a - 0.04 * step(1.03, 1.24, y) * (1 - 0.35 * step(1.28, 1.34, y)), 1.035 - y, y - 1.345, 0.0 - z) } }, dim(c, 0.86), bind, 0.0092))
    parts.push({ ...turned(0.022, null, 0.0062), paint: dim(c, 0.86) })
    for (const s of [-1, 1]) parts.push(patch(d, 0.0042, slab([s * 0.1, g.hem + 0.005, 0.12], [0.046, 0.011, 0.1], 0.006), dim(c, 0.82), bind, 0.0092))
  } else if (style === 'shirt' || style === 'denim') {
    parts.push(edge(e.hem + 0.006, 1.325, 0.0125, 0.0062, light))
    parts.push(turned(0.0205, touch(d, [0.064, 1.268, 0.2], [0, 0, -1], 0.3), 0.0058))
    parts.push(patch(d, 0.004, slab([-0.086, 1.17, 0.13], [0.031, 0.032, 0.1], 0.006), light, bind))
    if (style === 'denim') parts.push(patch(d, 0.004, slab([0.086, 1.17, 0.13], [0.031, 0.032, 0.1], 0.006), light, bind))
    parts.push({ blobs: [rod(onArm(S, cuff - 0.046), onArm(S, cuff + 0.004), g.arm[2] + 0.0195, g.arm[2] + 0.0188, 0, 0.005)], cell: 0.0095, far: 0.0165, paint: light, rough: 0.9, sheen: 0.5, twin: true, bind: only('elbowN') })
  } else if (style === 'bomber') {
    const rib = dim(c, 0.55)
    parts.push(edge(e.hem + 0.01, 1.322, 0.009, 0.0055, [0.42, 0.4, 0.37]))
    parts.push({ ...turned(0.0155, null, 0.0085), paint: rib, pattern: 'rib', rough: 0.92, sheen: 0.7 })
    parts.push({
      blobs: [column([{ y: e.hem - RIBS, rx: g.hips[0] + 0.0175, rz: g.hips[1] + 0.0175, z: -0.004, n: 2.25 }, { y: e.hem + 0.016, rx: g.hips[0] + 0.0195, rz: g.hips[1] + 0.0195, z: -0.004, n: 2.25 }], { round: 0.008 }), gap],
      cell: 0.0135, far: 0.0205, paint: rib, rough: 0.92, sheen: 0.7, bind: hemBind, pattern: 'rib',
    })
    parts.push({ blobs: [rod(onArm(S, cuff - 0.012), onArm(S, cuff + 0.034), g.arm[2] + 0.0135, g.arm[2] + 0.0105, 0, 0.006)], cell: 0.0095, far: 0.0165, paint: rib, rough: 0.92, sheen: 0.7, twin: true, bind: only('elbowN'), pattern: 'rib' })
  } else {
    // Cardigan: a broad ribbed band along the opening and around the neck, large pockets
    parts.push({ ...edge(e.hem + 0.006, 1.332, 0.0155, 0.0078, dim(c, 0.88)), pattern: 'rib' })
    parts.push({ ...turned(0.0155, null, 0.0068), paint: dim(c, 0.88), pattern: 'rib', rough: 0.92, sheen: 0.7 })
    for (const s of [-1, 1]) parts.push({ ...patch(d, 0.005, slab([s * 0.105, e.hem + 0.075, 0.12], [0.046, 0.046, 0.1], 0.01), dim(c, 0.94), bind, 0.0115), pattern: 'knit' })
    parts.push({ blobs: [rod(onArm(S, cuff - 0.038), onArm(S, cuff + 0.006), g.arm[2] + 0.0192, g.arm[2] + 0.018, 0, 0.007)], cell: 0.0095, far: 0.0165, paint: dim(c, 0.88), rough: 0.92, sheen: 0.7, twin: true, bind: only('elbowN'), pattern: 'rib' })
  }
  return parts
}

/* ---------- legs and shoes ---------- */

/** A trouser leg by height: half width, half depth, farther out than the hip joint, farther forward */
type Leg = [y: number, rx: number, rz: number, out?: number, z?: number][]

function legParts(look: Look, g: Figure, hip: number): Part[] {
  const { style, color, denim: jeans } = look.legs
  const c = rgb(color)
  const skin = rgb(look.skin)
  const [T, K, C, A] = g.leg
  const X = -hip
  // Under what hangs over them the trousers are slimmer, or they would push through it when the leg moves
  const [top, over] = hemsOf(look, g)
  const tuck: Dist = (x, y, z) => 0.016 * Math.max(step(top, top + 0.022, y), step(over, over + 0.022, y) * step(0.03, 0.075, Math.max(Math.abs(x), 0.05 - z)))
  const under = (b: Blob): Blob => ({ ...b, near: undefined, d: (x, y, z) => b.d(x, y, z) + tuck(x, y, z) })
  const seat = (o: number): Blob[] => [
    column([
      { y: HIP_Y - 0.077, rx: g.hips[0] - 0.02 + o, rz: g.hips[1] * 0.84 + o, z: -0.006, n: 2.2 },
      { y: HIP_Y - 0.035, rx: g.hips[0] + o, rz: g.hips[1] - 0.004 + o, z: -0.006, n: 2.2 },
      { y: HIP_Y + 0.05, rx: mix(g.hips[0], g.waist[0], 0.42) + o, rz: mix(g.hips[1], g.waist[1], 0.42) + o, z: -0.004, n: 2.2 },
      { y: HIP_Y + 0.112, rx: g.waist[0] + 0.002 + o * 0.4, rz: g.waist[1] - 0.001 + o * 0.4, n: 2.2 },
    ], { k: 0.03, round: 0.022 }),
    ...both(egg([0.056, HIP_Y - 0.032, -0.049], [0.06 + o * 0.6, 0.066, 0.053 + o * 0.6], 0.042)),
  ]
  /** Both legs with the seat: they part below the crotch with a clear line */
  const pair = (rows: Leg, o: number, round = 0.006): Blob[] => {
    const right = distance([...seat(o), { ...column(rows.map(([y, rx, rz, out = 0, z = 0]) => ({ y, rx, rz, x: X - out, z, n: 2.1 })), { k: 0.032, round }), c: [X, 0.45, 0], r: 0.5 }])
    const one: Blob = under({ c: [0, 0.53, 0], r: 0.56, k: 0, d: right, box: [[-0.24, 0, -0.2], [0.24, 1.04, 0.2]] })
    return [one, { ...mirrored(one), k: 0.007 }]
  }
  const bare = (from: number): Part => ({
    blobs: [strand([[X, 0.72, 0], [X, 0.64, 0.002], [X, KNEE + 0.05, 0.003], [X, KNEE - 0.015, 0.004], [X, KNEE - 0.075, -0.005], [X, KNEE - 0.145, -0.012], [X, 0.21, -0.01], [X, 0.11, -0.006], [X, 0.06, -0.006]], [T * 0.92, mix(T, K, 0.42), K, K * 0.94, K * 0.9, C * 0.97, mix(C, A, 0.5), A, A], { n: 3 }), egg([X, KNEE, 0.018], [K * 0.62, 0.032, K * 0.66], 0.03), carve({ c: [X, from, 0], r: FAR_AWAY, k: 0, d: (_x, y) => y - from }, 0.002)],
    cell: 0.0145, far: 0.028, paint: ([, y]) => blendRgb(skin, [0.78, 0.2, 0.15], 0.1 * Math.exp(-(((y - KNEE) / 0.035) ** 2))), rough: 0.55, skin: true, twin: true, bind: legBind,
  })
  const sock = (top: number, r: number, col: Rgb): Part => ({ blobs: [rod([X, 0.07, -0.005], [X, top, -0.006], A + 0.005, r, 0, 0.005)], cell: 0.0115, far: 0.024, paint: col, rough: 0.9, sheen: 0.6, twin: true, bind: ([, y]) => [w('kneeN', step(0.09, 0.13, y)), w('footN', 1 - step(0.09, 0.13, y))], pattern: 'rib' })
  const white: Rgb = [0.86, 0.86, 0.85]
  if (style === 'skirt') {
    const hem = 0.59
    /** Pleats: in and out around the middle, the hem level */
    const pleats = (b: Blob): Blob => ({
      ...b, near: undefined,
      d: (x, y, z) => {
        const q = 1 - (0.0052 * step(0.92, 0.64, y) * Math.sin(Math.atan2(x, z) * 22)) / Math.max(0.05, Math.hypot(x, z))
        return b.d(x * q, y, z * q)
      },
    })
    return [
      {
        blobs: [
          under(pleats(column([{ y: hem, rx: 0.186, rz: 0.152, z: 0.004, n: 2 }, { y: 0.73, rx: 0.17, rz: 0.136, z: 0 }, { y: 0.87, rx: g.hips[0] + 0.011, rz: g.hips[1] + 0.009, z: -0.003 }, { y: 0.95, rx: g.waist[0] + 0.024, rz: g.waist[1] + 0.021 }, { y: 1.005, rx: g.waist[0] + 0.01, rz: g.waist[1] + 0.01 }], { round: 0.006 }))),
          carve(column([{ y: hem - 0.03, rx: 0.166, rz: 0.132, z: 0.004 }, { y: 0.65, rx: 0.145, rz: 0.112 }, { y: 0.72, rx: 0.09, rz: 0.07 }], { round: 0.01 }), 0.004),
        ],
        cell: 0.014, far: 0.033, paint: cloth(c), rough: 0.9, sheen: 0.6,
        bind: ([x, y]) => {
          const t = step(0.95, 0.63, y)
          const s = step(-0.09, 0.09, x)
          return [w('hips', 1 - 0.85 * t), w('halfHipN', 0.45 * t * (1 - s)), w('halfHipP', 0.45 * t * s), w('thighN', 0.4 * t * (1 - s)), w('thighP', 0.4 * t * s)]
        },
      },
      bare(0.09),
      sock(0.2, C + 0.001, white),
    ]
  }
  if (style === 'shorts') {
    return [
      { blobs: pair([[0.87, T - 0.013, T + 0.01, -0.008], [0.77, T + 0.006, T + 0.015, 0.001], [KNEE + 0.06, T + 0.012, T + 0.02, 0.006, 0.002]], 0.009), cell: 0.0165, far: 0.034, paint: cloth(c), rough: 0.9, sheen: 0.6, relief: folds(0.002), bind: legBind },
      bare(0.09),
      sock(0.17, C * 0.98, white),
    ]
  }
  const half = mix(T, K, 0.45)
  const rows: Leg =
    style === 'slim' ? [[0.87, T - 0.016, T + 0.008, -0.008], [0.77, T + 0.002, T + 0.01], [0.64, half + 0.005, half + 0.009, 0, 0.002], [KNEE, K + 0.005, K + 0.009, 0, 0.004], [0.33, C + 0.005, C + 0.009, 0, -0.01], [0.16, A + 0.0105, A + 0.0145, 0, -0.006], [0.084, A + 0.0095, A + 0.013, 0, -0.004]]
    : style === 'wide' ? [[0.87, T - 0.012, T + 0.012, -0.008], [0.77, T + 0.007, T + 0.017, 0.002], [0.64, T + 0.008, T + 0.018, 0.009], [KNEE, T + 0.006, T + 0.017, 0.012, 0.003], [0.3, T + 0.011, T + 0.022, 0.015], [0.03, T + 0.02, T + 0.031, 0.021, 0.004]]
    : style === 'joggers' ? [[0.87, T - 0.013, T + 0.01, -0.008], [0.77, T + 0.005, T + 0.014, 0.001], [0.64, half + 0.013, half + 0.018, 0.003, 0.002], [KNEE, K + 0.015, K + 0.019, 0.003, 0.004], [0.3, C + 0.014, C + 0.02, 0.003, -0.006], [0.17, A + 0.023, A + 0.028, 0, -0.005], [0.122, A + 0.012, A + 0.016, 0, -0.004]]
    : [[0.87, T - 0.014, T + 0.009, -0.008], [0.77, T + 0.004, T + 0.012], [0.64, half + 0.01, half + 0.015, 0.002, 0.002], [KNEE, K + 0.0115, K + 0.0155, 0.003, 0.004], [0.33, K + 0.0105, K + 0.016, 0.004, -0.003], [0.052, K + 0.0115, K + 0.019, 0.006, 0.002]]
  // Creases behind the knee, at the hip and where the cloth lies on the shoe
  const relief: Dist = (x, y, z) => {
    const bend = 0.7 * Math.exp(-(((y - KNEE) / 0.06) ** 2)) + 0.8 * step(0.24, 0.1, y) + 0.7 * Math.exp(-(((y - HIP_Y + 0.04) / 0.04) ** 2)) * step(0.0, 0.06, z)
    return 0.0024 * bend * Math.sin(y * 118 + Math.sin(x * 41) * 1.6 + z * 30)
  }
  const parts: Part[] = [{ blobs: pair(rows, style === 'slim' ? 0.002 : 0.006, style === 'joggers' ? 0.014 : 0.006), cell: 0.0172, far: 0.035, paint: jeans ? denim(c) : cloth(c), rough: jeans ? 0.86 : 0.92, sheen: 0.6, relief, bind: legBind }]
  if (style === 'joggers') parts.push({ blobs: [rod([X, 0.086, -0.005], [X, 0.136, -0.005], A + 0.009, A + 0.0135, 0, 0.006)], cell: 0.0105, far: 0.024, paint: dim(c, 0.88), rough: 0.92, sheen: 0.7, twin: true, bind: only('kneeN'), pattern: 'rib' })
  if (style === 'slim' || style === 'joggers') parts.push(sock(0.112, A + 0.004, white))
  if (jeans && style === 'straight') {
    // The hem turned up once
    parts.push({ blobs: [{ ...column([{ y: 0.049, rx: K + 0.0145, rz: K + 0.022, x: X - 0.006, z: 0.002, n: 2.1 }, { y: 0.085, rx: K + 0.0145, rz: K + 0.022, x: X - 0.006, z: 0.0015, n: 2.1 }], { k: 0, round: 0.004 }), c: [X, 0.067, 0], r: 0.09 }], cell: 0.0115, far: 0.026, paint: blendRgb(c, [0.8, 0.86, 0.93], 0.5), rough: 0.88, sheen: 0.6, twin: true, bind: only('kneeN') })
  }
  return parts
}

function shoeParts(look: Look, hip: number, big: number): Part[] {
  const { style } = look.shoes
  const [c, sole, accent] = [rgb(look.shoes.color), rgb(look.shoes.sole), rgb(look.shoes.accent)]
  const k = big
  const F = (x: number, y: number, z: number): V3 => [-hip - x * k, y, z * k]
  const foot = only('footN')
  const chunky = style === 'runner' ? 1 : 0
  const h = style === 'boot' ? 0.024 : 0.03 + 0.008 * chunky
  // The outline of a sole: round at the heel, wider at the ball
  const outline = (o: number): Dist => (x, _y, z) => {
    const [u, v] = [(-x - hip) / k, z / k]
    const t = step(-0.05, 0.13, v)
    const half = mix(0.0335, 0.0445, t) * Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs((v - 0.058) / (0.134 + o)), 3.4))) + o
    return Math.max((Math.abs(u - 0.004 * t) - half) * 0.82, Math.abs(v - 0.058) - 0.134 - o) * k
  }
  const plate = (o: number, y0: number, y1: number, round: number): Blob => {
    const side = outline(o)
    return {
      c: F(0, (y0 + y1) / 2, 0.058), r: 0.16 * k, k: 0.004,
      d: (x, y, z) => {
        const p = side(x, y, z) + round
        const q = Math.max(y0 - y, y - y1) + round
        return Math.min(Math.max(p, q), 0) + Math.hypot(Math.max(p, 0), Math.max(q, 0)) - round
      },
    }
  }
  const collar = style === 'high' ? 0.138 : style === 'boot' ? 0.168 : 0.098
  const upper: Blob[] = [
    egg(F(0.001, 0.036 + 0.004 * chunky, 0.122), [0.0425 * k, 0.034, 0.066 * k], 0.02),
    egg(F(0.0, 0.05, 0.062), [0.0375 * k, 0.041, 0.072 * k], 0.03),
    egg(F(-0.001, 0.053, -0.012), [0.0345 * k, 0.05, 0.0485 * k], 0.03),
    rod(F(0, 0.06, -0.01), F(0, collar, -0.006), 0.0355 * k, (style === 'boot' ? 0.037 : 0.0405) * k, 0.02, 0.008),
    // Flat below, where the sole is
    carve({ c: [0, 0, 0], r: FAR_AWAY, k: 0, d: (_x, y) => y - 0.014 }, 0.002),
  ]
  if (style !== 'boot') upper.push(slab(F(0, 0.092, 0.044), [0.0215 * k, 0.032, 0.0055], 0.005, 0.01, [-0.72, 0, 0]))
  const d = distance(upper)
  const parts: Part[] = [
    { blobs: upper, cell: 0.0098, far: 0.0225, paint: c, rough: style === 'boot' ? 0.5 : 0.68, twin: true, bind: ([, y]) => [w('footN', 1 - 0.55 * step(0.1, 0.17, y)), w('kneeN', 0.55 * step(0.1, 0.17, y))] },
    { blobs: [plate(0.002 + 0.002 * chunky, 0.001, h, 0.009), ...(style === 'boot' ? [plate(-0.001, 0, 0.012, 0.003)] : [])], cell: 0.0098, far: 0.0235, paint: chunky ? ([, y]) => (y > 0.013 && y < 0.021 ? accent : sole) : sole, rough: 0.72, twin: true, bind: foot },
  ]
  if (style !== 'boot') {
    // Laces, a stripe on the outside and the tab at the heel
    parts.push({ blobs: [0, 1, 2, 3].map((i) => limb(F(-0.0175, 0.077 + 0.0105 * i, 0.0835 - 0.0125 * i), F(0.0175, 0.077 + 0.0105 * i, 0.0835 - 0.0125 * i), 0.0026, 0.0026, 0)), cell: 0.0038, near: true, paint: [0.86, 0.86, 0.86], rough: 0.8, twin: true, bind: foot })
    parts.push(...[1, -1].map((s): Part => ({ blobs: [within((x, y, z) => d(x, y, z) - 0.0018, slab(F(s * 0.04, 0.054, 0.05), [0.02, 0.0085, 0.046 * k], 0.006, 0, [0.5, 0, 0]), 0.002)], cell: 0.0064, far: 0.018, paint: accent, rough: 0.6, twin: true, bind: foot })))
    parts.push({ blobs: [within((x, y, z) => d(x, y, z) - 0.002, slab(F(0, 0.078, -0.058), [0.013, 0.017, 0.02], 0.005), 0.002)], cell: 0.0064, near: true, paint: accent, rough: 0.6, twin: true, bind: foot })
  }
  return parts
}

/* ---------- the whole person ---------- */

export function partsOf(look: Look): Part[] {
  const g = FIGURES[look.kind]
  const frame = FRAMES[look.kind]
  const S: V3 = [-frame.shoulder, SHOULDER_Y, -0.005]
  const skin = rgb(look.skin)
  const arm = { o: S, s: 1, a: -SPREAD }
  const bareArms = look.top.style === 'tee' && !look.over
  const flush = blendRgb(skin, [0.8, 0.2, 0.15], 0.14)
  const parts: Part[] = [
    ...headParts(look, g, S),
    ...topParts(look, g, S),
    ...overParts(look, g, S),
    ...legParts(look, g, frame.hip),
    ...shoeParts(look, frame.hip, look.kind === 'man' ? 1.04 : look.kind === 'boy' ? 1.06 : look.kind === 'child' ? 1.08 : 0.96),
    { blobs: handShape(g.hand, g.arm[2]), cell: 0.0062, far: 0.0145, paint: ([, y]) => blendRgb(skin, flush, step(KNUCKLES + 0.01, KNUCKLES - 0.03, y)), rough: 0.55, skin: true, twin: true, place: arm, bind: handBind },
  ]
  if (bareArms) {
    const E = -ARM.upper
    parts.push({
      blobs: [strand([[0, -0.05, 0], [0, -0.13, 0], [0, E + 0.05, -0.001], [0, E, -0.002], [0, E - 0.055, 0], [0, E - 0.13, 0], [0, WRIST + 0.03, 0]], [g.arm[0], g.arm[0] * 0.96, g.arm[1] * 1.02, g.arm[1] * 0.98, g.arm[1] * 1.03, mix(g.arm[1], g.arm[2], 0.5), g.arm[2] * 1.06], { k: 0.01, n: 3 })],
      cell: 0.0125, far: 0.024, paint: skin, rough: 0.55, skin: true, twin: true, place: arm, bind: handBind,
    })
  }
  if (look.watch) {
    const y = WRIST + 0.018
    const strap = rgb(look.watch)
    // On the left wrist
    parts.push({ blobs: [mirrored(ring([0, y, 0], g.arm[2] + 0.005, g.arm[2] + 0.005, 0.0036, 0.004, undefined, 2.6)), slab([g.arm[2] + 0.0085, y, 0], [0.0045, 0.0165, 0.0145], 0.004, 0.003)], cell: 0.0058, near: true, paint: ([x]) => (x > g.arm[2] + 0.0095 ? [0.02, 0.022, 0.028] : strap), rough: 0.35, place: { o: [-S[0], S[1], S[2]], s: 1, a: SPREAD }, bind: only('elbowP') })
  }
  if (look.phones) {
    const c = rgb(look.phones)
    parts.push({
      blobs: [ring([0, 1.392, -0.012], g.neck + 0.027, g.neck + 0.031, 0.0058, 0.006, [0.5, 0, 0], 1.7), { c: [0, 1.38, 0.1], r: FAR_AWAY, k: 0.004, cut: true, d: (x, _y, z) => Math.max(Math.abs(x) - 0.048, 0.02 - z) }, ...both(egg([0.052, 1.366, 0.054], [0.0155, 0.029, 0.0255], 0.006, [0.35, -0.55, 0.15]))],
      cell: 0.0078, far: 0.018, paint: c, rough: 0.42, bind: only('chest'),
    })
    parts.push({ blobs: [egg([-0.0435, 1.365, 0.051], [0.0098, 0.0238, 0.02], 0, [0.35, 0.55, -0.15])], cell: 0.0078, far: 0.018, paint: dim(c, c[0] > 0.4 ? 0.35 : 2.2), rough: 0.8, twin: true, bind: only('chest') })
  }
  return parts
}

/** The mesh of a person; far: lighter, for someone small in the picture */
export const sculptBody = (look: Look, far: boolean): BodyMesh => sculptParts(partsOf(look), far)
