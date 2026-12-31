import * as THREE from 'three'
import { asUnit } from './batch'
import { rng } from './primitives'
import { asWire, FINISH, surfacePixel, WIRE_GLSL } from './surface'

/*
 * A tree without its leaves: a trunk, limbs that reach for the outline of the crown, branches on them and twigs on those.
 * One geometry per kind with vertex colors, seeded like every plant; the points of its twigs are where its last leaves,
 * buds and first small leaves sit (foliage.tsx > Pen.sprout).
 *
 * A twig is a few millimeters thick, from where the home is looked at that is a fraction of a pixel: drawn as it is, it
 * would break up into dashes that flicker while the camera moves. Every point therefore carries the thickness of its branch
 * (aWire), the vertex shader never makes it thinner than a pixel, and what is too wide by that gets fainter instead
 * (kit/surface.ts > WIRE_GLSL; alpha to coverage: no sorting, and it goes through the batch).
 */

export interface TreeShape {
  seed: number
  /** Trunk: its radius at the ground and at its top, and how high it goes (m) */
  trunk: [number, number, number]
  /** Height of the lowest limb */
  from: number
  /** The crown: height of its middle, its radius and half its height */
  crown: [number, number, number]
  limbs: number
  /** Angle of the lowest limbs above the horizon, radians; the upper ones are steeper */
  rise: number
  /** How far the twigs hang (birch), 0 to 1 */
  hang?: number
  /** Color of trunk and limbs, and of the twigs */
  bark: string
  twig: string
}

/** A point of a twig and the way it points: where a leaf sits */
export interface Twig {
  p: THREE.Vector3
  d: THREE.Vector3
}
interface Bar {
  p: THREE.Vector3[]
  r: [number, number]
  sides: number
  c: [THREE.Color, THREE.Color]
  /** A trunk: wider where it leaves the ground */
  foot?: boolean
}

const UP = new THREE.Vector3(0, 1, 0)
const _t = new THREE.Vector3()
const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _n = new THREE.Vector3()

/** Point and direction at a share u of a bent bar */
function along(p: THREE.Vector3[], u: number) {
  const k = Math.min(p.length - 1.0001, Math.max(0, u * (p.length - 1)))
  const i = Math.floor(k)
  return { p: p[i].clone().lerp(p[i + 1], k - i), d: p[i + 1].clone().sub(p[i]).normalize() }
}

function grow(s: TreeShape): { bars: Bar[]; twigs: Twig[] } {
  const r = rng(s.seed)
  const bars: Bar[] = []
  const twigs: Twig[] = []
  const [r0, r1, top] = s.trunk
  const [cy, R, H] = s.crown
  const bark = new THREE.Color(s.bark)
  const twig = new THREE.Color(s.twig)
  const tone = (k: number) => bark.clone().lerp(twig, k)
  const some = (k: number) => (r() - 0.5) * k

  /** How far it is from a point to the outline of the crown (an ellipsoid) in a direction */
  const reach = (p: THREE.Vector3, d: THREE.Vector3) => {
    const [px, py, pz, dx, dy, dz] = [p.x / R, (p.y - cy) / H, p.z / R, d.x / R, d.y / H, d.z / R]
    const a = dx * dx + dy * dy + dz * dz
    const b = px * dx + py * dy + pz * dz
    const q = b * b - a * (px * px + py * py + pz * pz - 1)
    return q <= 0 ? 0 : Math.max(0, (Math.sqrt(q) - b) / a)
  }
  /** A bar that starts one way and bends up (lift > 0) or down on its way, a little crooked */
  const bend = (from: THREE.Vector3, dir: THREE.Vector3, len: number, lift: number, n: number, crook: number) => {
    const p = [from.clone()]
    const d = dir.clone()
    for (let i = 0; i < n; i++) {
      d.x += some(crook)
      d.z += some(crook)
      d.y += lift / n + some(crook * 0.6)
      d.normalize()
      p.push(p[i].clone().addScaledVector(d, len / n))
    }
    return p
  }
  /** Sideways out of a branch: turned around it by an angle, still leaning along it, a little up */
  const aside = (d: THREE.Vector3, turn: number, lean: number, up: number) => {
    _a.crossVectors(d, Math.abs(d.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : UP).normalize()
    _b.crossVectors(_a, d)
    return new THREE.Vector3().addScaledVector(d, lean).addScaledVector(_a, Math.cos(turn)).addScaledVector(_b, Math.sin(turn)).addScaledVector(UP, up).normalize()
  }

  /** A twig with a few finer ones */
  const spray = (at: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number) => {
    const hang = s.hang ?? 0
    const d = dir.clone().addScaledVector(UP, -0.9 * hang).normalize()
    const p = bend(at, d, len, 0.25 - 1.3 * hang, 2, 0.3)
    bars.push({ p, r: [rad, rad * 0.45], sides: 3, c: [tone(0.85), twig] })
    for (const u of [0.45, 0.8, 1]) twigs.push(along(p, u))
    for (let k = 0; k < 2; k++) {
      const q = along(p, 0.35 + 0.4 * k + some(0.2))
      const e = aside(q.d, r() * 6.28, 1, 0.15 - 0.8 * hang)
      const l = len * (0.38 + 0.22 * r())
      const f = [q.p, q.p.clone().addScaledVector(e, l)]
      bars.push({ p: f, r: [rad * 0.55, rad * 0.3], sides: 3, c: [twig, twig] })
      twigs.push({ p: f[1].clone(), d: e }, { p: f[0].clone().lerp(f[1], 0.55), d: e })
    }
  }
  /** A branch full of twigs */
  const branch = (at: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, n: number) => {
    const p = bend(at, dir, len, 0.32 - 0.5 * (s.hang ?? 0), 3, 0.24)
    bars.push({ p, r: [rad, Math.max(0.005, rad * 0.4)], sides: 4, c: [tone(0.45), tone(0.9)] })
    for (let j = 0; j < n; j++) {
      const u = 0.22 + (0.74 * (j + r() * 0.8)) / n
      const q = along(p, u)
      const d = aside(q.d, j * 2.39996 + r(), 0.75, 0.12)
      const l = Math.min((0.2 + 0.17 * r()) * R, reach(q.p, d) * 1.08 + 0.05)
      if (l > 0.06) spray(q.p, d, l, Math.min(0.0085, rad * 0.6))
    }
    const end = along(p, 1)
    spray(end.p, end.d, 0.2 * R, 0.007)
  }

  // The trunk, a little crooked, up into the crown
  const trunk = [0, 0.02, 0.05, 0.1, 0.3, 0.55, 0.8, 1].map((t, i) => new THREE.Vector3(i > 3 ? some(0.07) : 0, t * top, i > 3 ? some(0.07) : 0))
  bars.push({ p: trunk, r: [r0, r1], sides: 9, c: [bark, tone(0.2)], foot: true })
  const limb = (at: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, lift: number) => {
    const p = bend(at, dir, len, lift, 6, 0.17)
    bars.push({ p, r: [rad, Math.max(0.011, rad * 0.26)], sides: 6, c: [tone(0.12), tone(0.5)] })
    const n = Math.max(3, Math.round(len * 5.6))
    for (let j = 0; j < n; j++) {
      const u = 0.24 + (0.72 * (j + r() * 0.7)) / n
      const q = along(p, u)
      const d = aside(q.d, j * 2.39996 + r() * 0.8, 0.72, 0.28)
      const l = Math.min(len * (0.52 - 0.3 * u) * (0.75 + 0.5 * r()), reach(q.p, d) * 0.92)
      if (l > 0.1) branch(q.p, d, l, rad * (1 - 0.7 * u) * 0.55, Math.max(3, Math.round(l * 9)))
    }
    const end = along(p, 1)
    branch(end.p, end.d, Math.max(0.12, reach(end.p, end.d)), Math.max(0.008, rad * 0.24), 4)
  }
  for (let i = 0; i < s.limbs; i++) {
    const t = i / (s.limbs - 1)
    const h = s.from + (top - s.from) * 0.94 * t ** 0.9
    const { p } = along(trunk, at(trunk, h))
    const az = i * 2.39996 + some(0.5)
    const el = s.rise + (1.15 - s.rise) * t + some(0.16)
    const d = new THREE.Vector3(Math.cos(az) * Math.cos(el - 0.3), Math.sin(el - 0.3), Math.sin(az) * Math.cos(el - 0.3))
    const aim = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el))
    limb(p, d, reach(p, aim) * (0.8 + 0.13 * r()), (r0 + ((r1 - r0) * h) / top) * (0.6 - 0.12 * t), 0.62)
  }
  // It goes on into the top of the crown
  const { p, d } = along(trunk, 1)
  limb(p, d, reach(p, d) * 0.85, r1 * 0.85, 0.1)
  return { bars, twigs }
}
/** Share of a bar at which it reaches a height */
function at(p: THREE.Vector3[], y: number) {
  const i = Math.max(1, p.findIndex((q) => q.y >= y))
  return (i - 1 + (y - p[i - 1].y) / Math.max(1e-6, p[i].y - p[i - 1].y)) / (p.length - 1)
}

/** Bent bars as one geometry; aWire: radius, how level the branch runs (a steep one holds no snow) and a number of its own */
function bake(bars: Bar[]) {
  const pos: number[] = []
  const nor: number[] = []
  const col: number[] = []
  const wire: number[] = []
  const idx: number[] = []
  const c = new THREE.Color()
  let own = 0
  for (const { p, r, sides, c: [c0, c1], foot } of bars) {
    const N = p.length - 1
    own = (own + 0.618034) % 1
    const first = pos.length / 3
    _t.copy(p[1]).sub(p[0]).normalize()
    // One direction across the whole bar: its rings do not twist
    const ref = new THREE.Vector3().crossVectors(_t, Math.abs(_t.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP).normalize()
    for (let i = 0; i <= N; i++) {
      _t.copy(p[Math.min(N, i + 1)]).sub(p[Math.max(0, i - 1)]).normalize()
      _a.copy(ref).addScaledVector(_t, -ref.dot(_t)).normalize()
      _b.crossVectors(_t, _a)
      const u = foot ? p[i].y / p[N].y : i / N
      const rad = (r[0] + (r[1] - r[0]) * u) * (foot ? 1 + 0.42 * Math.exp(-p[i].y * 9) : 1)
      c.copy(c0).lerp(c1, u)
      for (let k = 0; k <= sides; k++) {
        const w = (k / sides) * Math.PI * 2
        _n.set(0, 0, 0).addScaledVector(_a, Math.cos(w)).addScaledVector(_b, Math.sin(w))
        pos.push(p[i].x + _n.x * rad, p[i].y + _n.y * rad, p[i].z + _n.z * rad)
        nor.push(_n.x, _n.y, _n.z)
        col.push(c.r, c.g, c.b)
        wire.push(rad, 1 - Math.abs(_t.y), own)
      }
    }
    for (let i = 0; i < N; i++)
      for (let k = 0; k < sides; k++) {
        const a = first + i * (sides + 1) + k
        const b = a + sides + 1
        idx.push(a, a + 1, b, a + 1, b + 1, b)
      }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setAttribute('aWire', new THREE.Float32BufferAttribute(wire, 3))
  g.setIndex(idx)
  return g
}

const trees = new Map<string, { wood: THREE.BufferGeometry; twigs: Twig[] }>()
/** The bare tree of a kind (once per key) and the points of its twigs */
export function bareTree(key: string, s: TreeShape) {
  let t = trees.get(key)
  if (!t) {
    const { bars, twigs } = grow(s)
    t = { wood: asUnit(`wood-${key}`, bake(bars)), twigs }
    trees.set(key, t)
  }
  return t
}
/** Bent twigs of a climber or a bush, by hand: points, radius at both ends */
export function twigs(key: string, make: () => { p: [number, number, number][]; r: [number, number]; sides?: number; color: string; tip?: string }[]) {
  let t = trees.get(key)
  if (!t) {
    const bars = make().map((b): Bar => ({ p: b.p.map((q) => new THREE.Vector3(...q)), r: b.r, sides: b.sides ?? 4, c: [new THREE.Color(b.color), new THREE.Color(b.tip ?? b.color)] }))
    t = { wood: asUnit(`wood-${key}`, bake(bars)), twigs: bars.flatMap((b) => [along(b.p, 0.6), along(b.p, 1)]) }
    trees.set(key, t)
  }
  return t.wood
}

export const woodMaterial = (() => {
  const m = asWire(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }))
  m.onBeforeCompile = (shader, renderer) => {
    THREE.MeshStandardMaterial.prototype.onBeforeCompile.call(m, shader, renderer)
    shader.uniforms.sfPixel = surfacePixel
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>${WIRE_GLSL}`).replace('#include <begin_vertex>', '#include <begin_vertex>\nWIRE( modelMatrix )')
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a = vWire.x;')
  }
  m.customProgramCacheKey = () => 'wood'
  // The batch draws every tree of a kind at once (kit/batch.ts)
  m.userData.plain = true
  m.userData.finish = FINISH.stone
  return m
})()
