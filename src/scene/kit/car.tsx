import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { deviceClass, domainOf, isActive } from '@/ha/derive'
import { useAmbient, useLitMaterial } from './effects'
import { C } from './palette'
import { Box, lathe, mat, Shape, shape, tube } from './primitives'
import { glowTexture } from './textures'
import type { Visual } from './visual'

/*
 * Cars: body and glass house are surfaces lofted along the car's length (z, front at +z) from a few curves per model, so
 * hood, shoulders, windshield and roof are smooth; wheel arches are cut into the body. All parts are built once per model.
 */

type V3 = [number, number, number]
type Line = [z: number, y: number][]

interface CarSpec {
  /** Half width, wheel radius, half wheelbase, wheel arch radius, height of the underside */
  W: number
  wr: number
  wb: number
  arch: number
  low: number
  /** Nose and tail */
  front: number
  back: number
  /** Hood, belt line and trunk seen from the side, front to back */
  top: Line
  /** Glass house seen from the side: the windshield's foot, the roof, the rear window's foot */
  cabin: Line
  /** Half width of the glass at the belt and at the roof */
  glass: [number, number]
  /** Where the painted roof starts and ends */
  roof: [number, number]
  /** Door gaps */
  doors: number[]
  rails?: boolean
  /** Load bed with a cover: from, to */
  bed?: [number, number]
  dark?: boolean
}

const CARS: Record<string, CarSpec> = {
  sedan: {
    W: 0.92, wr: 0.34, wb: 1.4, arch: 0.41, low: 0.18, front: 2.27, back: -2.27,
    top: [[2.27, 0.6], [2.1, 0.71], [1.6, 0.83], [0.95, 0.91], [0, 0.93], [-1.2, 0.96], [-1.95, 1.0], [-2.18, 0.97], [-2.27, 0.84]],
    cabin: [[1.02, 0.88], [0.55, 1.13], [0.05, 1.36], [-0.35, 1.43], [-0.85, 1.4], [-1.35, 1.24], [-1.92, 0.98]],
    glass: [0.8, 0.6], roof: [0.04, -0.98], doors: [0.86, -0.18, -1.02],
  },
  wagon: {
    W: 0.92, wr: 0.34, wb: 1.4, arch: 0.41, low: 0.18, front: 2.27, back: -2.28,
    top: [[2.27, 0.6], [2.1, 0.71], [1.6, 0.83], [0.95, 0.91], [0, 0.94], [-1.5, 0.98], [-2.12, 0.99], [-2.28, 0.84]],
    cabin: [[1.02, 0.88], [0.56, 1.13], [0.08, 1.37], [-0.35, 1.44], [-1.4, 1.42], [-1.88, 1.3], [-2.18, 0.99]],
    glass: [0.8, 0.62], roof: [0.06, -1.8], doors: [0.86, -0.18, -1.05], rails: true,
  },
  suv: {
    W: 0.95, wr: 0.38, wb: 1.42, arch: 0.46, low: 0.27, front: 2.28, back: -2.28,
    top: [[2.28, 0.78], [2.12, 0.93], [1.7, 1.03], [1.05, 1.09], [0, 1.1], [-1.4, 1.13], [-2.12, 1.13], [-2.28, 0.98]],
    cabin: [[1.16, 1.05], [0.7, 1.31], [0.2, 1.58], [-0.3, 1.67], [-1.25, 1.65], [-1.78, 1.53], [-2.14, 1.13]],
    glass: [0.84, 0.67], roof: [0.18, -1.68], doors: [0.92, -0.16, -1.02], rails: true,
  },
  hatch: {
    W: 0.88, wr: 0.32, wb: 1.28, arch: 0.385, low: 0.19, front: 2.0, back: -2.0,
    top: [[2.0, 0.62], [1.86, 0.74], [1.42, 0.86], [0.86, 0.94], [0, 0.96], [-1.2, 1.0], [-1.84, 1.0], [-2.0, 0.86]],
    cabin: [[0.98, 0.91], [0.52, 1.18], [0.06, 1.42], [-0.38, 1.48], [-1.1, 1.44], [-1.54, 1.29], [-1.88, 1.0]],
    glass: [0.78, 0.6], roof: [0.04, -1.4], doors: [0.76, -0.24, -0.98],
  },
  sport: {
    W: 0.95, wr: 0.35, wb: 1.32, arch: 0.41, low: 0.13, front: 2.22, back: -2.22,
    top: [[2.22, 0.48], [2.05, 0.58], [1.5, 0.72], [0.9, 0.8], [0, 0.85], [-1.2, 0.93], [-1.95, 0.96], [-2.14, 0.93], [-2.22, 0.78]],
    cabin: [[0.98, 0.77], [0.5, 1.0], [0.02, 1.19], [-0.35, 1.24], [-0.8, 1.19], [-1.4, 1.06], [-1.95, 0.94]],
    glass: [0.76, 0.53], roof: [0, -0.8], doors: [0.72, -0.56], dark: true,
  },
  van: {
    W: 0.95, wr: 0.34, wb: 1.5, arch: 0.42, low: 0.22, front: 2.29, back: -2.29,
    top: [[2.29, 0.86], [2.18, 1.0], [1.86, 1.13], [1.5, 1.19], [0, 1.2], [-2.12, 1.2], [-2.29, 1.08]],
    cabin: [[1.74, 1.13], [1.42, 1.42], [1.08, 1.7], [0.66, 1.88], [-1.6, 1.9], [-2.06, 1.84], [-2.24, 1.2]],
    glass: [0.88, 0.77], roof: [1.02, -2.06], doors: [1.2, 0.36, -0.85],
  },
  pickup: {
    W: 0.95, wr: 0.39, wb: 1.44, arch: 0.47, low: 0.3, front: 2.28, back: -2.28,
    top: [[2.28, 0.82], [2.12, 0.98], [1.62, 1.05], [1.05, 1.09], [-0.7, 1.1], [-2.18, 1.1], [-2.28, 1.02]],
    cabin: [[1.18, 1.05], [0.78, 1.3], [0.34, 1.56], [-0.05, 1.67], [-0.45, 1.65], [-0.72, 1.45], [-0.84, 1.1]],
    glass: [0.83, 0.68], roof: [0.32, -0.6], doors: [0.94, 0.02, -0.72], bed: [-0.96, -2.14],
  },
}
export const CAR_KINDS = Object.keys(CARS)

const mixN = (a: number, b: number, t: number) => a + (b - a) * t
const ramp = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Smooth curve through the points of a line (monotone cubic): the height at z */
function along(pts: Line) {
  const n = pts.length
  const d = pts.slice(1).map(([z, y], i) => (y - pts[i][1]) / (z - pts[i][0]))
  const m = pts.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])))
  return (z: number) => {
    let i = 0
    while (i < n - 2 && z < pts[i + 1][0]) i++
    const h = pts[i + 1][0] - pts[i][0]
    const t = Math.min(1, Math.max(0, (z - pts[i][0]) / h))
    const t2 = t * t
    const t3 = t2 * t
    return (2 * t3 - 3 * t2 + 1) * pts[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * pts[i + 1][1] + (t3 - t2) * h * m[i + 1]
  }
}

/** Surface through rings (each from the right side over the top to the left side), front to back */
function loft(rings: V3[][], flip = false) {
  const K = rings[0].length
  const pos: number[] = []
  const idx: number[] = []
  for (const r of rings) for (const p of r) pos.push(...p)
  for (let i = 0; i < rings.length - 1; i++)
    for (let k = 0; k < K - 1; k++) {
      const a = i * K + k
      const c = a + K
      if (flip) idx.push(a, a + 1, c, a + 1, c + 1, c)
      else idx.push(a, c, a + 1, a + 1, c, c + 1)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}
const mirror = (half: V3[]) => [...half, ...half.slice(0, -1).reverse().map(([x, y, z]): V3 => [-x, y, z])]

const NOSE = { p: 6.5, q: 2.5 }
const TAIL = { p: 10, q: 2.6 }
function profile(s: CarSpec) {
  const top = along(s.top)
  const cab = along(s.cabin)
  /** Half width of the body at z: rounded corners seen from above, a little wider over the wheels */
  const width = (z: number) => {
    const { p, q } = z > 0 ? NOSE : TAIL
    const k = Math.min(1, z > 0 ? z / s.front : z / s.back)
    return s.W * (1 - 0.016 + 0.016 * Math.exp(-(((Math.abs(z) - s.wb) / 0.5) ** 2))) * Math.max(0, 1 - k ** p) ** (1 / q)
  }
  /** Where the nose (dir 1) or the tail (-1) is at x */
  const end = (x: number, dir: 1 | -1) => {
    const { p, q } = dir > 0 ? NOSE : TAIL
    return (dir > 0 ? s.front : s.back) * Math.max(0, 1 - Math.min(1, Math.abs(x) / (s.W * 0.986)) ** q) ** (1 / p)
  }
  /** Lower edge: straight, up over the wheels, up at both ends */
  const low = (z: number) => {
    for (const c of [s.wb, -s.wb]) if (Math.abs(z - c) < s.arch) return s.wr + Math.sqrt(s.arch ** 2 - (z - c) ** 2)
    return s.low + 0.17 * ramp(0.84, 1, z > 0 ? z / s.front : z / s.back)
  }
  const ring = (z: number): V3[] => {
    const w = width(z)
    const y0 = low(z)
    const y1 = Math.max(y0 + 0.02, top(z) - 0.028)
    const h = y1 - y0
    return mirror([
      [w * 0.972, y0, z],
      [w * 0.99, y0 + h * 0.13, z],
      [w, y0 + h * 0.4, z],
      [w * 0.996, y0 + h * 0.62, z],
      [w * 0.978, y0 + h * 0.82, z],
      [w * 0.945, y0 + h * 0.94, z],
      [w * 0.87, y1, z],
      [w * 0.5, y1 + 0.022, z],
      [0, y1 + 0.028, z],
    ])
  }
  const H = Math.max(...s.cabin.map(([z, y]) => y - top(z)))
  const [z0, z1] = [s.cabin[0][0], s.cabin[s.cabin.length - 1][0]]
  /** Cross section of the glass house; its windshield and rear window curve around the car */
  const house = (z: number, grow = 0): V3[] => {
    const base = top(z) - 0.03
    const h = Math.max(0.001, cab(z) - base)
    const xc = mixN(s.glass[0], s.glass[1], Math.min(1, h / (H + 0.03)))
    const bow = (x: number) => z + (0.1 * ramp(0.1, z0, z) - 0.09 * ramp(s.roof[1], z1, z)) * (0.35 - (x / s.glass[0]) ** 2)
    const at = (x: number, y: number): V3 => [x + grow * (x > 0 ? 1 : 0), y + grow, bow(x)]
    return mirror([
      at(s.glass[0], base),
      at(mixN(s.glass[0], xc, 0.34), base + h * 0.32),
      at(mixN(s.glass[0], xc, 0.68), base + h * 0.64),
      at(mixN(s.glass[0], xc, 0.94), base + h * 0.88),
      at(xc * 0.965, base + h * 0.955),
      at(xc * 0.86, base + h * 0.988),
      at(xc * 0.45, base + h + 0.008),
      at(0, base + h + 0.014),
    ])
  }
  return { top, width, end, low, ring, house, z0, z1 }
}

/** All parts of a model; each a shape the batch can draw */
function carParts(kind: string) {
  const s = CARS[kind]
  const f = profile(s)
  // Stations along the body: close together at the ends and around the wheel arches
  const zs: number[] = []
  for (const k of [1, 0.997, 0.988, 0.972, 0.95, 0.92, 0.885, 0.84]) zs.push(s.front * k, s.back * k)
  for (let z = s.back * 0.8; z < s.front * 0.8; z += 0.11) zs.push(z)
  for (const c of [s.wb, -s.wb]) {
    for (let i = 1; i < 14; i++) zs.push(c + s.arch * Math.cos((i / 14) * Math.PI))
    for (const e of [-1, 1]) zs.push(c + e * (s.arch - 0.002), c + e * (s.arch + 0.002))
  }
  const near = (z: number) => [s.wb, -s.wb].some((c) => Math.abs(Math.abs(z - c) - s.arch) < 0.0025)
  const stations = zs.sort((a, b) => b - a).filter((z, i, a) => i === 0 || near(z) || (Math.abs(z - a[i - 1]) > 0.014 && !(i < a.length - 1 && near(a[i + 1]) && z - a[i + 1] < 0.014)))
  const span = (a: number, b: number, n: number) => Array.from({ length: n + 1 }, (_, i) => mixN(a, b, i / n))
  const edge = (z: number): V3 => {
    const r = f.house(z)[4]
    return [r[0] + 0.004, r[1] + 0.004, r[2]]
  }
  /** Raised band on the nose or the tail between two x, following its curve */
  const band = (key: string, x0: number, x1: number, y: number, h: number, dir: 1 | -1, out = 0.012) =>
    shape(`car-${kind}-${key}`, () => {
      const rows = span(x0, x1, 14).map((x) => {
        const z = f.end(x, dir)
        const yy = y
        return [
          [x, yy - h / 2, z - dir * 0.03],
          [x, yy - h / 2, z + dir * out],
          [x, yy + h / 2, z + dir * out],
          [x, yy + h / 2, z - dir * 0.03],
        ] as V3[]
      })
      const g = loft(rows, dir > 0).toNonIndexed()
      g.computeVertexNormals()
      return g
    })
  const headY = f.top(s.front * 0.95) - 0.1
  const tailY = f.top(s.back * 0.96) - 0.11
  const inner = s.W * 0.3
  const outer = s.W * 0.86
  return {
    s,
    f,
    headY,
    tailY,
    body: shape(`car-${kind}-body`, () => loft(stations.map(f.ring))),
    under: shape(`car-${kind}-under`, () =>
      loft(
        stations.map((z): V3[] => {
          const w = f.width(z) * 0.972
          return [[w, f.low(z), z], [-w, f.low(z), z]]
        }),
        true,
      ),
    ),
    glass: shape(`car-${kind}-glass`, () => loft(span(f.z0, f.z1, 56).map((z) => f.house(z)))),
    roof: shape(`car-${kind}-roof`, () =>
      loft(
        span(s.roof[0], s.roof[1], Math.ceil((s.roof[0] - s.roof[1]) / 0.07)).map((z) => {
          const r = f.house(z, 0.009)
          return r.slice(3, r.length - 3)
        }),
      ),
    ),
    pillars: [-1, 1].flatMap((sx) =>
      [
        [f.z0 - 0.02, s.roof[0] - 0.02],
        [s.roof[1] + 0.04, f.z1 + 0.03],
      ].map(([a, b], i) =>
        tube(
          `car-${kind}-pillar-${sx}${i}`,
          span(a, b, 6).map((z) => {
            const e = edge(z)
            return [e[0] * sx, e[1], e[2]]
          }),
          i ? 0.032 : 0.022,
          14,
          6,
        ),
      ),
    ),
    gaps: s.doors.flatMap((z) =>
      [-1, 1].map((sx) =>
        tube(
          `car-${kind}-gap-${z}${sx}`,
          f
            .ring(z)
            .slice(0, 6)
            .map(([x, y]) => [(x + 0.0005) * sx, y, z]),
          0.0035,
          14,
          4,
        ),
      ),
    ),
    heads: [-1, 1].map((sx) => band(`head${sx}`, sx * inner, sx * outer, headY, 0.062, 1)),
    line: band('line', -inner, inner, headY + 0.018, 0.012, 1, 0.008),
    intake: band('intake', -s.W * 0.55, s.W * 0.55, s.low + 0.24, 0.11, 1, 0.006),
    tails: band('tails', -outer, outer, tailY, 0.055, -1),
    skirt: band('skirt', -s.W * 0.62, s.W * 0.62, s.low + 0.25, 0.1, -1, 0.006),
  }
}
const partsCache = new Map<string, ReturnType<typeof carParts>>()
const partsOf = (kind: string) => {
  let p = partsCache.get(kind)
  if (!p) {
    p = carParts(kind)
    partsCache.set(kind, p)
  }
  return p
}

/** Five double spokes and a hub, for a wheel of radius r lying on its side (outside up) */
const spokes = (r: number) =>
  shape(`car-spokes-${r}`, () => {
    const list: THREE.BufferGeometry[] = []
    const hub = new THREE.CylinderGeometry(0.045, 0.055, 0.03, 20)
    hub.translate(0, 0.086, 0)
    list.push(hub)
    for (let i = 0; i < 5; i++)
      for (const e of [-1, 1]) {
        const g = new THREE.BoxGeometry(0.026, 0.026, r * 0.66)
        g.translate(0, 0, r * 0.36)
        g.rotateX(-0.045)
        g.rotateY(e * 0.13)
        g.rotateY((i * Math.PI * 2) / 5)
        g.translate(0, 0.082, 0)
        list.push(g)
      }
    const out = mergeGeometries(
      list.map((g) => {
        const n = g.index ? g.toNonIndexed() : g
        n.deleteAttribute('uv')
        return n
      }),
    )
    return out
  })

function Wheel({ r, dark, ghost }: { r: number; dark?: boolean; ghost: THREE.Material | null }) {
  const metal = mat(dark ? '#3c4046' : '#b4b8bf', { roughness: 0.32, metalness: 0.5 })
  return (
    <group>
      <Shape g={lathe(`car-tire-${r}`, [[r * 0.6, -0.1], [r * 0.7, -0.112], [r * 0.93, -0.112], [r * 0.985, -0.09], [r, -0.04], [r, 0.04], [r * 0.985, 0.09], [r * 0.93, 0.112], [r * 0.7, 0.112], [r * 0.68, 0.1]], 32)} material={ghost ?? mat('#1c1d20', { roughness: 0.9 })} shadow={!ghost} />
      <Shape g={lathe(`car-rim-${r}`, [[r * 0.7, 0.112], [r * 0.69, 0.114], [r * 0.655, 0.108], [r * 0.64, 0.06], [0, 0.05]], 32)} material={ghost ?? mat('#26282c', { roughness: 0.5, metalness: 0.3 })} shadow={false} />
      <Shape g={lathe(`car-ring-${r}`, [[r * 0.695, 0.1], [r * 0.7, 0.115], [r * 0.665, 0.117], [r * 0.65, 0.1]], 32)} material={ghost ?? metal} shadow={false} />
      <Shape g={spokes(r)} material={ghost ?? metal} shadow={false} />
    </group>
  )
}

const isAway = (domain: string, state: string) => (domain === 'device_tracker' || domain === 'person') && !['home', 'unavailable', 'unknown', ''].includes(state)

/**
 * Car (1.9 x 4.6 m; front at +z). Item.variant 'sedan' (default), 'wagon', 'suv', 'hatch', 'sport', 'van', 'pickup'; paint
 * Item.body (default red). roll: meters driven, turns the wheels (street life).
 * States: away (main or extra device_tracker / person not 'home') the car becomes a faint ghost over parking lines; while
 * charging (extra binary_sensor battery_charging on, or the main switch on) a green pulse at the charge port; while
 * unlocked (main or extra lock) the indicators glow amber.
 */
export function Car({ v, roll }: { v: Visual; roll?: React.RefObject<number> }) {
  const kind = CARS[v.opts.variant ?? ''] ? v.opts.variant! : 'sedan'
  const g = partsOf(kind)
  const { s, f } = g
  const color = v.opts.body ?? '#c8323c'
  const away = isAway(v.domain, v.state) || v.related.some((e) => isAway(domainOf(e.entity_id), e.state))
  const charging =
    (v.domain === 'switch' && v.on) ||
    (v.domain === 'binary_sensor' && v.attrs.device_class === 'battery_charging' && v.on) ||
    v.related.some((e) => domainOf(e.entity_id) === 'binary_sensor' && deviceClass(e) === 'battery_charging' && isActive(e))
  const unlocked = (v.domain === 'lock' && v.state === 'unlocked') || v.related.some((e) => domainOf(e.entity_id) === 'lock' && e.state === 'unlocked')
  const paint = mat(color, { roughness: 0.24, metalness: 0.3 })
  const ghost = useMemo(() => (away ? new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.16, depthWrite: false, roughness: 0.5 }) : null), [color, away])
  useEffect(() => () => ghost?.dispose(), [ghost])
  const amber = useLitMaterial('#8e7f66', unlocked && !away, C.warn, 1, 2.2)
  const port = useLitMaterial('#26282c', charging && !away, C.ok, 1, 2.4)
  const pulse = useRef<THREE.SpriteMaterial>(null)
  const pulsing = charging && !away
  useAmbient(pulsing)
  const wheels = useRef<(THREE.Group | null)[]>([])
  const rolled = useRef(0)
  useFrame(({ clock }) => {
    if (roll && roll.current !== rolled.current) {
      rolled.current = roll.current
      for (const w of wheels.current) if (w) w.rotation.x = roll.current / s.wr
    }
    if (pulsing && pulse.current) pulse.current.opacity = (v.night ? 0.55 : 0.3) + 0.3 * Math.sin(clock.elapsedTime * 3.2)
  })
  const m = (x: THREE.Material) => ghost ?? x
  const sh = !away
  const glass = mat('#1b2129', { roughness: 0.06, metalness: 0.35 })
  const black = mat('#1d1f22', { roughness: 0.55 })
  const trim = mat('#141517', { roughness: 0.9, double: true })
  const headM = mat('#f6f3ea', { emissive: '#fff4dc', emissiveIntensity: v.night ? 1.3 : 0.7, roughness: 0.2 })
  const tailM = mat('#b3262a', { emissive: '#ff2a22', emissiveIntensity: v.night ? 0.9 : 0.45, roughness: 0.25 })
  const pz = -s.wb - s.arch - 0.12
  const portAt: V3 = [-f.width(pz) - 0.001, f.top(pz) - 0.16, pz]
  const mirrorZ = f.z0 - 0.24
  const beltAt = f.top(0) - 0.12
  return (
    <group>
      <Shape g={g.body} material={m(paint)} shadow={sh} />
      <Shape g={g.under} material={m(trim)} shadow={sh} />
      {sh && <Box size={[s.W * 1.42, 0.42, s.wb * 2 + 0.9]} position={[0, s.low + 0.25, 0]} material={trim} />}
      <Shape g={g.glass} material={m(glass)} shadow={sh} />
      <Shape g={g.roof} material={m(paint)} shadow={false} />
      {g.pillars.map((p, i) => (
        <Shape key={i} g={p} material={m(paint)} shadow={false} />
      ))}
      {sh && g.gaps.map((p, i) => <Shape key={i} g={p} material={trim} shadow={false} />)}
      {[-1, 1].map((sx) => (
        <group key={sx}>
          {/* wheels, sill, mirror, handles, side indicator */}
          {[-1, 1].map((sz, k) => (
            <group key={sz} ref={(o) => void (wheels.current[(sx + 1) + k] = o)} position={[sx * (s.W - 0.125), s.wr, sz * s.wb]}>
              <group rotation-z={(-sx * Math.PI) / 2}>
                <Wheel r={s.wr} dark={s.dark} ghost={ghost} />
              </group>
            </group>
          ))}
          <Box size={[0.03, 0.075, (s.wb - s.arch) * 2 - 0.02]} position={[sx * (s.W - 0.03), s.low + 0.035, 0]} material={m(black)} radius={0.012} shadow={false} />
          <Box size={[0.17, 0.1, 0.085]} position={[sx * (s.glass[0] + 0.15), f.top(mirrorZ) + 0.07, mirrorZ]} rotation-y={sx * 0.18} material={m(paint)} radius={0.035} shadow={false} />
          <Box size={[0.1, 0.022, 0.04]} position={[sx * (s.glass[0] + 0.05), f.top(mirrorZ) + 0.03, mirrorZ]} material={m(black)} shadow={false} />
          <Box size={[0.012, 0.014, 0.075]} position={[sx * (s.glass[0] + 0.234), f.top(mirrorZ) + 0.06, mirrorZ + 0.03]} material={m(amber)} shadow={false} />
          {s.doors.slice(0, -1).map((z, i) => (
            <Box key={z} size={[0.02, 0.022, 0.17]} position={[sx * (s.W * 0.972 + 0.004), beltAt - 0.02, (s.doors[i + 1] ?? z - 1) + 0.16]} material={m(sh ? mat(color, { roughness: 0.3, metalness: 0.45 }) : black)} radius={0.008} shadow={false} />
          ))}
          <Box size={[0.012, 0.024, 0.1]} position={[sx * (f.width(s.wb + s.arch + 0.09) + 0.001), g.headY + 0.05, s.wb + s.arch + 0.09]} rotation-y={sx * -0.16} material={m(amber)} shadow={false} />
        </group>
      ))}
      {g.heads.map((p, i) => (
        <Shape key={i} g={p} material={m(headM)} shadow={false} />
      ))}
      <Shape g={g.line} material={m(headM)} shadow={false} />
      <Shape g={g.intake} material={m(black)} shadow={false} />
      <Shape g={g.tails} material={m(tailM)} shadow={false} />
      <Shape g={g.skirt} material={m(black)} shadow={false} />
      <Box size={[0.5, 0.11, 0.012]} position={[0, s.low + 0.255, s.front + 0.008]} material={m(mat(C.white))} radius={0.004} shadow={false} />
      <Box size={[0.5, 0.11, 0.012]} position={[0, g.tailY - 0.14, s.back - 0.006]} material={m(mat(C.white))} radius={0.004} shadow={false} />
      {s.rails && [-1, 1].map((sx) => <Box key={sx} size={[0.03, 0.03, s.roof[0] - s.roof[1] - 0.25]} position={[sx * (s.glass[1] - 0.045), Math.max(...s.cabin.map((c) => c[1])) + 0.012, (s.roof[0] + s.roof[1]) / 2]} material={m(mat('#9ea2a8', { roughness: 0.35, metalness: 0.5 }))} radius={0.012} shadow={false} />)}
      {s.bed && <Box size={[s.W * 1.62, 0.02, s.bed[0] - s.bed[1]]} position={[0, f.top(-1.4) + 0.008, (s.bed[0] + s.bed[1]) / 2]} material={m(black)} radius={0.008} shadow={false} />}
      <Box size={[0.006, 0.13, 0.13]} position={portAt} rotation-y={-0.06} material={m(port)} radius={0.003} shadow={false} />
      {pulsing && (
        <sprite position={[portAt[0] - 0.08, portAt[1], portAt[2]]} scale={[0.6, 0.6, 0.6]} renderOrder={10}>
          <spriteMaterial ref={pulse} map={glowTexture()} color={C.ok} transparent opacity={0.4} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
        </sprite>
      )}
      {away && (
        <>
          {/* parking lines: show the spot and the selection box while the car is away */}
          {[-1, 1].map((sx) => (
            <Box key={sx} size={[0.06, 0.004, 4.5]} position={[sx * 0.92, 0.002, 0]} color={C.white} shadow={false} />
          ))}
          <Box size={[1.9, 0.004, 0.06]} position={[0, 0.002, -2.27]} color={C.white} shadow={false} />
        </>
      )}
    </group>
  )
}
