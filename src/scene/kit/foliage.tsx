import { createContext, useContext, useMemo } from 'react'
import * as THREE from 'three'
import { asUnit, BatchCtx } from './batch'
import { rng } from './primitives'
import { FINISH, LEAF_GLSL, surfaceTime } from './surface'

/*
 * Leaves: a crown is a cloud of small folded leaves around a few balls (trees, shrubs), a houseplant a handful of large
 * bent ones. Each is one geometry with vertex colors, built once per key and drawn with one shared material; the leaves
 * stir a little while the scene is moving anyway (kit/surface.ts > surfaceTime), no frames are requested for it.
 */

export const leafMaterial = (() => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, side: THREE.DoubleSide })
  m.defines = { ...m.defines, HS_LEAF: '' }
  m.onBeforeCompile = (shader, renderer) => {
    THREE.MeshStandardMaterial.prototype.onBeforeCompile.call(m, shader, renderer)
    shader.uniforms.sfTime = surfaceTime
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>${LEAF_GLSL}\nuniform float sfTime;`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nLEAF_SWAY( ( modelMatrix * vec4( position, 1.0 ) ).xyz )')
  }
  m.customProgramCacheKey = () => 'leaf'
  // The batch draws every tree of a kind at once (kit/batch.ts)
  m.userData.plain = true
  m.userData.finish = FINISH.leaf
  return m
})()

const geos = new Map<string, THREE.BufferGeometry>()
const once = (key: string, make: () => THREE.BufferGeometry) => {
  let g = geos.get(key)
  if (!g) {
    g = asUnit(key, make())
    geos.set(key, g)
  }
  return g
}

type V3 = [number, number, number]
const _n = new THREE.Vector3()
const _u = new THREE.Vector3()
const _v = new THREE.Vector3()

/** Ball of leaves: center, radius, vertical squash */
export type Puff = [x: number, y: number, z: number, r: number, squash?: number]

/** One bent leaf with a midrib fold */
export interface LeafSpec {
  at: V3
  /** Direction around the stem and the angle above the horizon it starts with, radians */
  yaw: number
  pitch: number
  l: number
  w: number
  /** How far the tip bends down, radians */
  bend: number
  color: string
  /** Color of the tip (default: the same) */
  tip?: string
  /** Where the blade is widest, 0 at the stem to 1 at the tip (default 0.42) */
  belly?: number
  /** Length of a bare stalk before the blade */
  stalk?: number
  /** Edges up (a leaf, default 0.28 of the half width) or down (a fir's branch, negative) */
  fold?: number
  /** Steps along the length (default 6) */
  rows?: number
}

/** Draws plants into one geometry with vertex colors: leaves, petals, whole crowns */
export class Pen {
  r: () => number
  private pos: number[] = []
  private nor: number[] = []
  private col: number[] = []
  /** How far each point of the crown (not of its leaf) faces up: snow lies on it by that, and neighboring leaves turn white together */
  private up: number[] = []

  constructor(seed = 9) {
    this.r = rng(seed)
  }

  /** Triangle whose front is the side the normals point to; up: of the crown it belongs to (default: its own) */
  tri(p: V3[], n: THREE.Vector3[], c: THREE.Color[], up?: number) {
    _u.set(p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2])
    _v.set(p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2])
    _n.crossVectors(_u, _v)
    const order = _n.dot(n[0]) + _n.dot(n[1]) + _n.dot(n[2]) >= 0 ? [0, 1, 2] : [0, 2, 1]
    for (const k of order) {
      this.pos.push(...p[k])
      this.nor.push(n[k].x, n[k].y, n[k].z)
      this.col.push(c[k].r, c[k].g, c[k].b)
      this.up.push(up ?? n[k].y)
    }
  }

  /** Plain ball (berries) */
  ball([x, y, z]: V3, r: number, color: string, detail = 1, squash = 1) {
    const g = new THREE.IcosahedronGeometry(r, detail)
    const a = g.attributes.position
    const c = new THREE.Color(color)
    for (let i = 0; i < a.count; i++) {
      _n.fromBufferAttribute(a, i).normalize()
      this.pos.push(x + a.getX(i), y + a.getY(i) * squash, z + a.getZ(i))
      this.nor.push(_n.x, _n.y, _n.z)
      this.col.push(c.r, c.g, c.b)
      this.up.push(_n.y)
    }
    g.dispose()
    return this
  }

  /** The dark inside of a crown: a crumpled ball whose facets read as leaves further in */
  private inside([x, y, z]: V3, r: number, color: THREE.Color, squash: number, detail: number) {
    const g = new THREE.IcosahedronGeometry(r, detail)
    const a = g.attributes.position
    const c = new THREE.Color()
    for (let i = 0; i < a.count; i++) {
      // Corners of neighboring facets share a position: the same shift for all of them
      const px = a.getX(i)
      const py = a.getY(i)
      const pz = a.getZ(i)
      const k = 1 + 0.16 * Math.sin(px * 41 + py * 23) * Math.cos(pz * 37 - py * 19)
      if (i % 3 === 0) c.copy(color).multiplyScalar((0.62 + 0.75 * this.r()) * (0.8 + 0.25 * (py / r)))
      _n.set(px, py, pz).normalize()
      this.pos.push(x + px * k, y + py * k * squash, z + pz * k)
      this.nor.push(_n.x, _n.y, _n.z)
      this.col.push(c.r, c.g, c.b)
      this.up.push(_n.y)
    }
    g.dispose()
  }

  /** One leaf (a folded diamond) at p, its base there and its tip towards `up`, facing `nrm`, shaded along n, on a crown that looks to `out` there */
  private leaf(p: V3, up: THREE.Vector3, side: THREE.Vector3, nrm: THREE.Vector3, l: number, w: number, n: THREE.Vector3, c: THREE.Color, out: THREE.Vector3) {
    const f = w * 0.35
    const pt = (sx: number, sy: number, sz: number): V3 => [p[0] + side.x * sx + up.x * sy + nrm.x * sz, p[1] + side.y * sx + up.y * sy + nrm.y * sz, p[2] + side.z * sx + up.z * sy + nrm.z * sz]
    const a0 = pt(0, 0, 0)
    const a2 = pt(0, l, 0)
    this.tri([a0, pt(w, l * 0.5, f), a2], [n, n, n], [c, c, c], out.y)
    this.tri([a0, a2, pt(-w, l * 0.5, f)], [n, n, n], [c, c, c], out.y)
  }

  /** Single leaves, buds or small blossoms on the twigs of a bare tree (branches.ts), n of them, wherever there is room */
  sprout(twigs: { p: THREE.Vector3; d: THREE.Vector3 }[], o: { n: number; size: number; slim?: number; colors: string[] }) {
    const r = this.r
    const cols = o.colors.map((c) => new THREE.Color(c))
    const box = new THREE.Box3().setFromPoints(twigs.map((t) => t.p))
    const mid = box.getCenter(new THREE.Vector3())
    const tall = box.max.y - box.min.y || 1
    const out = new THREE.Vector3()
    const up = new THREE.Vector3()
    const side = new THREE.Vector3()
    const nrm = new THREE.Vector3()
    const c = new THREE.Color()
    for (let i = 0; i < o.n; i++) {
      const { p, d } = twigs[Math.floor(r() * twigs.length)]
      out.copy(p).sub(mid).normalize()
      up.set(r() - 0.5, r() * 0.7 - 0.25, r() - 0.5).addScaledVector(d, 0.6).normalize()
      side.crossVectors(up, out).normalize()
      nrm.crossVectors(side, up).normalize()
      if (nrm.dot(out) < 0) nrm.negate()
      const l = o.size * (0.7 + 0.6 * r())
      c.copy(cols[Math.floor(r() * cols.length)]).multiplyScalar((0.72 + 0.28 * ((p.y - box.min.y) / tall)) * (0.88 + 0.2 * r()))
      this.leaf([p.x, p.y, p.z], up, side, nrm, l, l * (o.slim ?? 0.4), nrm.clone().multiplyScalar(0.5).addScaledVector(out, 0.7).normalize(), c, out)
    }
    return this
  }

  /** Leaves on a flat patch (a clipped hedge): center, its two half extents, `per` leaves per square meter */
  sheet(at: V3, a: V3, b: V3, o: { per: number; size: number; colors: string[]; slim?: number; shade?: number }) {
    const r = this.r
    const cols = o.colors.map((c) => new THREE.Color(c))
    const va = new THREE.Vector3(...a)
    const vb = new THREE.Vector3(...b)
    const out = new THREE.Vector3().crossVectors(va, vb).normalize()
    const up = new THREE.Vector3()
    const side = new THREE.Vector3()
    const nrm = new THREE.Vector3()
    const c = new THREE.Color()
    const n = Math.round(4 * va.length() * vb.length() * o.per)
    for (let i = 0; i < n; i++) {
      const u = r() * 2 - 1
      const v = r() * 2 - 1
      const depth = (r() - 0.6) * o.size * 0.5
      up.set(r() - 0.5, r() * 0.8 - 0.1, r() - 0.5).addScaledVector(out, 0.25).normalize()
      side.crossVectors(up, out).normalize()
      nrm.crossVectors(side, up).normalize()
      if (nrm.dot(out) < 0) nrm.negate()
      const l = o.size * (0.7 + 0.6 * r())
      c.copy(cols[Math.floor(r() * cols.length)]).multiplyScalar((o.shade ?? 1) * (0.72 + 0.4 * r()))
      this.leaf(
        [at[0] + va.x * u + vb.x * v + out.x * depth - up.x * l * 0.5, at[1] + va.y * u + vb.y * v + out.y * depth - up.y * l * 0.5, at[2] + va.z * u + vb.z * v + out.z * depth - up.z * l * 0.5],
        up,
        side,
        nrm,
        l,
        l * (o.slim ?? 0.4),
        nrm.clone().multiplyScalar(0.4).addScaledVector(out, 0.85).normalize(),
        c,
        out,
      )
    }
    return this
  }

  /** Crown of about n small leaves spread over the puffs, lighter towards the top and the outside, dark inside */
  cloud(puffs: Puff[], o: { n: number; size: number; colors: string[]; slim?: number; core?: number }) {
    const r = this.r
    const cols = o.colors.map((c) => new THREE.Color(c))
    const area = puffs.map((p) => p[3] * p[3])
    const total = area.reduce((s, a) => s + a, 0)
    const top = Math.max(...puffs.map((p) => p[1] + p[3]))
    const low = Math.min(...puffs.map((p) => p[1] - p[3]))
    const out = new THREE.Vector3()
    const up = new THREE.Vector3()
    const side = new THREE.Vector3()
    const nrm = new THREE.Vector3()
    const c = new THREE.Color()
    const dark = cols[0].clone().lerp(cols[1] ?? cols[0], 0.5).multiplyScalar(0.5)
    puffs.forEach(([x, y, z, rad, squash = 1], k) => {
      if (o.core !== 0) this.inside([x, y, z], rad * (o.core ?? 0.8), dark, squash, rad > 0.3 ? 2 : rad > 0.12 ? 1 : 0)
      const count = Math.round((o.n * area[k]) / total)
      for (let i = 0; i < count; i++) {
        // Even spread over the ball (golden angle), jittered in depth
        const h = 1 - (2 * (i + 0.5)) / count
        const a = i * 2.39996 + r() * 0.5
        const s = Math.sqrt(1 - h * h)
        out.set(Math.cos(a) * s, h, Math.sin(a) * s)
        const d = rad * (0.78 + 0.28 * r())
        const px = x + out.x * d
        const py = y + out.y * d * squash
        const pz = z + out.z * d
        // Hidden inside a neighbor
        if (puffs.some(([qx, qy, qz, qr, qs = 1], q) => q !== k && (px - qx) ** 2 + ((py - qy) / qs) ** 2 + (pz - qz) ** 2 < (qr * 0.7) ** 2)) continue
        // Leaf plane: roughly tangential to the ball, tilted at random
        up.set(r() - 0.5, r() * 0.9 - 0.1, r() - 0.5).addScaledVector(out, 0.35).normalize()
        side.crossVectors(up, out).normalize()
        nrm.crossVectors(side, up).normalize()
        if (nrm.dot(out) < 0) nrm.negate()
        const l = o.size * (0.7 + 0.6 * r())
        const w = l * (o.slim ?? 0.32)
        // Shaded as part of the ball, so the crown reads as a volume
        const n = nrm.clone().multiplyScalar(0.35).addScaledVector(out, 0.9).normalize()
        const t = (py - low) / (top - low || 1)
        c.copy(cols[Math.floor(r() * cols.length)]).multiplyScalar((0.55 + 0.5 * t) * (0.82 + 0.3 * (d / rad - 0.78) * 1.2 + 0.12 * r()))
        this.leaf([px, py, pz], up, side, nrm, l, w, n, c, out)
      }
    })
    return this
  }

  /** Large leaf with a midrib, bent along its length */
  blade(f: LeafSpec) {
    const N = f.rows ?? 6
    const c0 = new THREE.Color(f.color)
    const c1 = new THREE.Color(f.tip ?? f.color)
    const sx = -Math.sin(f.yaw)
    const sz = Math.cos(f.yaw)
    const p: V3 = [...f.at]
    const walk = (len: number, ang: number) => {
      p[0] += Math.cos(f.yaw) * Math.cos(ang) * len
      p[1] += Math.sin(ang) * len
      p[2] += Math.sin(f.yaw) * Math.cos(ang) * len
    }
    const normal = (ang: number, s: number) => new THREE.Vector3(-Math.cos(f.yaw) * Math.sin(ang), Math.cos(ang), -Math.sin(f.yaw) * Math.sin(ang)).addScaledVector(new THREE.Vector3(sx, 0, sz), -s * (f.fold ?? 0.28)).normalize()
    const strip = (rows: { e: V3[]; n: THREE.Vector3[]; c: THREE.Color[] }[]) => {
      for (let i = 0; i < rows.length - 1; i++) {
        const A = rows[i]
        const B = rows[i + 1]
        for (const [q, w] of [
          [0, 1],
          [1, 2],
        ]) {
          this.tri([A.e[q], B.e[q], A.e[w]], [A.n[q], B.n[q], A.n[w]], [A.c[q], B.c[q], A.c[w]])
          this.tri([A.e[w], B.e[q], B.e[w]], [A.n[w], B.n[q], B.n[w]], [A.c[w], B.c[q], B.c[w]])
        }
      }
    }
    const row = (w: number, ang: number, t: number) => {
      const lift = w * (f.fold ?? 0.28)
      const c = c0.clone().lerp(c1, t)
      return {
        e: [[p[0] - sx * w, p[1] + lift, p[2] - sz * w], [...p] as V3, [p[0] + sx * w, p[1] + lift, p[2] + sz * w]] as V3[],
        n: [normal(ang, -1), normal(ang, 0), normal(ang, 1)],
        c: [c, c.clone().multiplyScalar(0.74), c],
      }
    }
    if (f.stalk) {
      const a = row(0.006, f.pitch, 0)
      walk(f.stalk, f.pitch)
      strip([a, row(0.006, f.pitch, 0)])
    }
    const rows = []
    const belly = f.belly ?? 0.42
    for (let i = 0; i <= N; i++) {
      const t = i / N
      const u = t < belly ? (t / belly) * 0.5 : 0.5 + ((t - belly) / (1 - belly)) * 0.5
      rows.push(row((f.w / 2) * Math.sin(Math.PI * Math.min(0.995, Math.max(0.03, u))) ** 0.75, f.pitch - f.bend * t, t))
      walk(f.l / N, f.pitch - f.bend * t)
    }
    strip(rows)
    return this
  }

  /** Open flower facing `dir`: petals around a heart */
  flower([x, y, z]: V3, dir: V3, r: number, color: string, heart = '#e7b73e', petals = 6) {
    const n = new THREE.Vector3(...dir).normalize()
    const a = new THREE.Vector3(0, 1, 0)
    if (Math.abs(n.y) > 0.9) a.set(1, 0, 0)
    a.crossVectors(a, n).normalize()
    const b = new THREE.Vector3().crossVectors(n, a)
    const at = (ang: number, rad: number, up: number): V3 => {
      const c = Math.cos(ang) * rad
      const s = Math.sin(ang) * rad
      return [x + a.x * c + b.x * s + n.x * up, y + a.y * c + b.y * s + n.y * up, z + a.z * c + b.z * s + n.z * up]
    }
    const col = new THREE.Color(color)
    const deep = col.clone().multiplyScalar(0.72)
    const nn = [n, n, n]
    const step = (Math.PI * 2) / petals
    for (let i = 0; i < petals; i++) {
      const m = i * step
      const base = at(m, r * 0.12, 0)
      const l = at(m - step * 0.46, r * 0.72, r * 0.18)
      const e = at(m, r, r * 0.12)
      const q = at(m + step * 0.46, r * 0.72, r * 0.18)
      this.tri([base, l, e], nn, [deep, col, col])
      this.tri([base, e, q], nn, [deep, col, col])
    }
    this.ball([x + n.x * r * 0.08, y + n.y * r * 0.08, z + n.z * r * 0.08], r * 0.24, heart, 0)
    return this
  }

  /** Closed cup of petals on a stalk (a tulip, a crocus): its foot, height and color */
  cup([x, y, z]: V3, h: number, color: string, tip = color, petals = 6) {
    for (let k = 0; k < petals; k++) this.blade({ at: [x, y, z], yaw: (k * Math.PI * 2) / petals + (k % 2) * 0.2, pitch: 0.95, l: h * 1.15, w: h * 0.72, bend: -0.95, belly: 0.5, rows: 2, color, tip, fold: 0.1 })
    return this
  }

  /** Conifer: rings of drooping branches around a dark core */
  fir(o: { from: number; to: number; radius: number; layers: number; colors: string[]; tips: string[]; around?: number }) {
    const r = this.r
    const { from, to, radius, layers } = o
    // The inside: one dark cone
    const core = new THREE.Color(o.colors[0]).multiplyScalar(0.4)
    const S = 12
    for (let i = 0; i < S; i++) {
      const a = (i / S) * Math.PI * 2
      const b = ((i + 1) / S) * Math.PI * 2
      const R = radius * 0.62
      const n = (x: number) => new THREE.Vector3(Math.cos(x), 0.4, Math.sin(x)).normalize()
      this.tri([[Math.cos(a) * R, from + 0.02, Math.sin(a) * R], [Math.cos(b) * R, from + 0.02, Math.sin(b) * R], [0, to - 0.06 * (to - from), 0]], [n(a), n(b), n((a + b) / 2)], [core, core, core])
    }
    for (let i = 0; i < layers; i++) {
      const t = i / (layers - 1)
      const y = from + (to - from) * (0.03 + 0.9 * t ** 0.95)
      const rad = radius * ((1 - t) ** 0.82 * 0.93 + 0.07)
      const count = Math.max(5, Math.round((o.around ?? 19) * (0.35 + 0.65 * (1 - t))))
      for (let k = 0; k < count; k++) {
        const q = Math.floor(r() * o.colors.length)
        const l = rad * (0.86 + 0.3 * r())
        this.blade({
          at: [0, y + (r() - 0.5) * 0.03 * radius, 0],
          yaw: (k / count) * Math.PI * 2 + i * 2.39996 + (r() - 0.5) * 0.25,
          pitch: -0.02 + 0.55 * t + (r() - 0.5) * 0.12,
          l,
          w: Math.max(0.08 * radius, ((Math.PI * 2 * rad) / count) * 1.4),
          bend: 0.55 + 0.25 * r(),
          belly: 0.62,
          fold: -0.42,
          rows: 4,
          color: o.colors[q],
          tip: o.tips[q % o.tips.length],
        })
      }
    }
    // The leader at the very top
    for (let k = 0; k < 4; k++) this.blade({ at: [0, to - 0.16 * radius, 0], yaw: k * 1.57, pitch: 1.35, l: 0.26 * radius, w: 0.09 * radius, bend: 0.1, color: o.colors[0], tip: o.tips[0], rows: 2 })
    return this
  }

  /** Palm frond: narrow leaflets on both sides of a rib that arches and droops */
  frond(at: V3, yaw: number, pitch: number, l: number, color: string, tip: string, pairs = 13) {
    const p: V3 = [...at]
    let ang = pitch
    const step = l / pairs
    const w = 0.012 * l
    for (let i = 0; i < pairs; i++) {
      const t = i / (pairs - 1)
      const from: V3 = [...p]
      p[0] += Math.cos(yaw) * Math.cos(ang) * step
      p[1] += Math.sin(ang) * step
      p[2] += Math.sin(yaw) * Math.cos(ang) * step
      ang -= (1.65 / pairs) * (0.55 + 0.9 * t)
      const c = new THREE.Color(color)
      const n = new THREE.Vector3(-Math.cos(yaw) * Math.sin(ang), Math.cos(ang), -Math.sin(yaw) * Math.sin(ang))
      const sx = -Math.sin(yaw) * w
      const sz = Math.cos(yaw) * w
      this.tri([[from[0] - sx, from[1], from[2] - sz], [from[0] + sx, from[1], from[2] + sz], [...p]], [n, n, n], [c, c, c])
      if (i < 1) continue
      const len = l * 0.34 * Math.sin(Math.PI * (0.16 + 0.8 * t)) ** 0.7
      for (const s of [-1, 1])
        this.blade({ at: [...p], yaw: yaw + s * (1.15 - 0.55 * t), pitch: ang * 0.55 + 0.12, l: len, w: 0.055 * l, bend: 0.85, belly: 0.35, rows: 2, color, tip, fold: 0.2 })
    }
    return this
  }

  geometry() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    g.setAttribute('aUp', new THREE.Float32BufferAttribute(this.up, 1))
    return g
  }
}

/** A plant drawn once per key */
export const plant = (key: string, draw: (p: Pen) => unknown, seed?: number) =>
  once(`plant-${key}`, () => {
    const p = new Pen(seed)
    draw(p)
    return p.geometry()
  })

/** Crown of n small leaves of the given length spread over the puffs' surfaces */
export const leafCloud = (key: string, puffs: Puff[], o: { n: number; size: number; colors: string[]; seed?: number }) => plant(`cloud-${key}`, (p) => p.cloud(puffs, o), o.seed ?? 5)

/** Large leaves with a midrib fold, bent along their length */
export const bladeLeaves = (key: string, make: (r: () => number) => LeafSpec[]) =>
  plant(`blade-${key}`, (p) => {
    for (const f of make(p.r)) p.blade(f)
  })

/** Trunk and branches: bent bars that get thinner, one geometry */
export function limbs(key: string, list: { pts: V3[]; r: [number, number]; sides?: number }[]) {
  return once(`limbs-${key}`, () => {
    const pos: number[] = []
    const nor: number[] = []
    const idx: number[] = []
    for (const { pts, r, sides = 9 } of list) {
      const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.5)
      const N = Math.max(1, (pts.length - 1) * 4)
      const { normals, binormals } = curve.computeFrenetFrames(N)
      const at = pos.length / 3
      for (let i = 0; i <= N; i++) {
        const c = curve.getPointAt(i / N)
        const rad = r[0] + (r[1] - r[0]) * (i / N)
        for (let k = 0; k <= sides; k++) {
          const a = (k / sides) * Math.PI * 2
          _n.set(0, 0, 0).addScaledVector(normals[i], Math.cos(a)).addScaledVector(binormals[i], Math.sin(a))
          pos.push(c.x + _n.x * rad, c.y + _n.y * rad, c.z + _n.z * rad)
          nor.push(_n.x, _n.y, _n.z)
        }
      }
      for (let i = 0; i < N; i++)
        for (let k = 0; k < sides; k++) {
          const a = at + i * (sides + 1) + k
          const b = a + sides + 1
          idx.push(a, a + 1, b, a + 1, b + 1, b)
        }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
    g.setIndex(idx)
    return g
  })
}

/** How dry a plant is (0-1, kit/thirst.tsx); soil: height of the soil of a bed of many small plants, which sink toward it instead of hanging */
export interface Dryness {
  value: number
  soil?: number
}
/** null: nobody knows, the leaves are drawn with all others */
export const DryCtx = createContext<Dryness | null>(null)

/** Lets the leaves of a material hang, the further out the more, and turn yellow with the dryness; k: how much they hang */
export function withDry(m: THREE.MeshStandardMaterial, dry: Dryness, k = 1) {
  const bed = dry.soil != null
  const hang = bed ? `0.38 * max( position.y - ${dry.soil!.toFixed(3)}, 0.0 )` : `${k.toFixed(2)} * ( 0.5 * reach + 1.1 * reach * reach )`
  m.onBeforeCompile = (shader, renderer) => {
    THREE.MeshStandardMaterial.prototype.onBeforeCompile.call(m, shader, renderer)
    shader.uniforms.uDry = dry
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uDry;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  float reach = length( position.xz );
  transformed.y -= uDry * ${hang};${bed ? '' : '\n  transformed.xz *= 1.0 - 0.14 * uDry;'}`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uDry;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.5, 0.36, 0.12 ) * ( 0.45 + 2.2 * dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) ) ), 0.62 * uDry );')
  }
  m.customProgramCacheKey = () => `leaf-dry-${hang}`
  return m
}

interface LeavesProps {
  g: THREE.BufferGeometry
  shadow?: boolean
  position?: [number, number, number]
  rotation?: [number, number, number]
  scale?: number | [number, number, number]
}
/** Mesh of a leaf geometry */
export function Leaves(props: LeavesProps) {
  const dry = useContext(DryCtx)
  const batch = useContext(BatchCtx)
  if (dry) return <DryLeaves {...props} dry={dry} />
  const { g, shadow = true, ...rest } = props
  return <mesh ref={batch?.add} geometry={g} material={leafMaterial} castShadow={shadow} receiveShadow {...rest} />
}
/** Leaves of a plant with a sensor in its pot: a material of its own, not part of the batch */
function DryLeaves({ g, shadow = true, dry, ...rest }: LeavesProps & { dry: Dryness }) {
  const m = useMemo(() => withDry(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, side: THREE.DoubleSide }), dry), [dry])
  return <mesh geometry={g} material={m} castShadow={shadow} receiveShadow {...rest} />
}
