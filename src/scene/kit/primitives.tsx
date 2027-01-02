import type { ThreeElements } from '@react-three/fiber'
import { useContext } from 'react'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { asUnit, BatchCtx, FLUSH, type Unit } from './batch'
import { C, LOOK_OF, shadeOf } from './palette'
import { FINISH, type Finish } from './surface'

/** finish: what the surface is made of (kit/surface.ts); by default from the color (palette.ts > LOOK_OF) */
type MatOpts = { roughness?: number; metalness?: number; emissive?: string; emissiveIntensity?: number; opacity?: number; flat?: boolean; finish?: Finish; double?: boolean }

const cache = new Map<string, THREE.MeshStandardMaterial>()
/** A sign in the color of a lamp that runs through all colors would keep a new one every second, for months on a wall tablet */
const MOST = 4000

/** One material per color. Surfaces that change with state (glowing ones) get their own material from Glow/emissive components. */
export function mat(color: string, o: MatOpts = {}) {
  const key = JSON.stringify([color, o])
  let m = cache.get(key)
  if (!m) {
    const opacity = o.opacity ?? 1
    const shade = shadeOf(color)
    const look = LOOK_OF[shade] ?? LOOK_OF[color]
    m = new THREE.MeshStandardMaterial({
      color: shade,
      roughness: o.roughness ?? look?.roughness ?? 0.8,
      metalness: o.metalness ?? look?.metalness ?? 0,
      emissive: o.emissive ?? '#000000',
      emissiveIntensity: o.emissiveIntensity ?? 1,
      transparent: opacity < 1,
      opacity,
      flatShading: o.flat ?? false,
      side: o.double ? THREE.DoubleSide : THREE.FrontSide,
    })
    // Nothing but a color, roughness and metalness: the batch can draw it (kit/batch.ts)
    m.userData.plain = opacity >= 1 && (!o.emissive || o.emissive === '#000000')
    m.userData.finish = FINISH[o.finish ?? look?.finish ?? 'plain']
    // Merged parts know how thin they are (kit/thin.ts)
    m.defines = { ...m.defines, HS_PARTS: '' }
    cache.set(key, m)
    // The oldest one goes: whatever still shows it keeps it
    if (cache.size > MOST) cache.delete(cache.keys().next().value!)
  }
  return m
}

type MeshProps = Omit<ThreeElements['mesh'], 'args' | 'material' | 'ref'>
type Size = [number, number, number]

/*
 * Geometry cache: boxes, cylinders and spheres of the same size share one geometry.
 * Rounded boxes use three's RoundedBoxGeometry with 2 segments instead of drei RoundedBox (separate and dense each):
 * less than half the triangles, same look. Cached geometries are never disposed.
 * In the main scene these geometries are only for clicks and measuring: what is drawn are the batch's unit shapes, for
 * which userData.unit holds the measures (kit/batch.ts). There every plain box and cylinder also gets a small bevel.
 */
const geos = new Map<string, THREE.BufferGeometry>()
function cached(key: string, unit: () => Unit, make: () => THREE.BufferGeometry) {
  let g = geos.get(key)
  if (!g) {
    g = make()
    g.userData.unit = unit()
    geos.set(key, g)
  }
  return g
}
const k3 = (n: number) => Math.round(n * 1000)
/** Bevel of a plain edge: 12% of the thinnest side, at most 8 mm; none on sheets thinner than 6 mm */
const bevelOf = (...sides: number[]) => {
  const min = Math.min(...sides)
  return min < 0.006 ? 0 : Math.min(0.008, min * 0.12)
}
const boxUnit = (shape: string, [w, h, d]: Size, r: number): Unit => ({ shape: r > 0 ? shape : 'box', dim: [w / 2 - r, h / 2 - r, d / 2 - r, r] })
const boxGeo = (s: Size) =>
  cached(
    `b${k3(s[0])},${k3(s[1])},${k3(s[2])}`,
    () => boxUnit('round1', s, bevelOf(...s)),
    () => new THREE.BoxGeometry(...s),
  )
/** Sharp edges: pieces next to each other (along x) that lie in one plane and should look like one. Their left and right sides count as a little deeper, or single pixels of them come through along every joint (batch.ts) */
const sharpGeo = (s: Size) =>
  cached(
    `s${k3(s[0])},${k3(s[1])},${k3(s[2])}`,
    () => ({ shape: 'box', dim: [s[0] / 2, s[1] / 2, s[2] / 2, FLUSH] }),
    () => new THREE.BoxGeometry(...s),
  )
const roundGeo = (s: Size, r: number) => {
  const rad = Math.min(r, s[0] / 2, s[1] / 2, s[2] / 2)
  return cached(
    `r${k3(s[0])},${k3(s[1])},${k3(s[2])},${k3(r)}`,
    () => boxUnit(rad <= 0.012 ? 'round1' : 'round2', s, rad),
    () => new RoundedBoxGeometry(s[0], s[1], s[2], 2, rad),
  )
}
const cylGeo = (rt: number, rb: number, h: number, seg: number) => {
  const b = Math.min(rt, rb) > 0.004 ? bevelOf(2 * rt, 2 * rb, h) : 0
  return cached(
    `c${k3(rt)},${k3(rb)},${k3(h)},${seg}`,
    () => ({ shape: `${b > 0 ? 'rim' : 'cyl'}${seg}`, dim: [rt, rb, h / 2, b] }),
    () => new THREE.CylinderGeometry(rt, rb, h, seg),
  )
}
const icoGeo = (r: number, detail: number) =>
  cached(
    `i${k3(r)},${detail}`,
    () => ({ shape: `ball${detail}`, dim: [r, r, r, 0] }),
    () => new THREE.IcosahedronGeometry(r, detail),
  )

export function Box({
  size,
  color = C.white,
  radius = 0,
  sharp = false,
  shadow = true,
  material,
  ...rest
}: MeshProps & { size: Size; color?: string; radius?: number; sharp?: boolean; shadow?: boolean; material?: THREE.Material }) {
  const batch = useContext(BatchCtx)
  return <mesh ref={batch?.add} castShadow={shadow} receiveShadow material={material ?? mat(color)} geometry={radius > 0 ? roundGeo(size, radius) : sharp ? sharpGeo(size) : boxGeo(size)} {...rest} />
}

export function Cyl({
  r,
  rTop,
  h,
  color = C.white,
  segments = 24,
  shadow = true,
  material,
  ...rest
}: MeshProps & { r: number; rTop?: number; h: number; color?: string; segments?: number; shadow?: boolean; material?: THREE.Material }) {
  const batch = useContext(BatchCtx)
  return <mesh ref={batch?.add} castShadow={shadow} receiveShadow material={material ?? mat(color)} geometry={cylGeo(rTop ?? r, r, h, segments)} {...rest} />
}

export function Ball({
  r,
  color = C.white,
  detail = 2,
  flat = false,
  shadow = true,
  material,
  ...rest
}: MeshProps & { r: number; color?: string; detail?: number; flat?: boolean; shadow?: boolean; material?: THREE.Material }) {
  const batch = useContext(BatchCtx)
  return <mesh ref={batch?.add} castShadow={shadow} receiveShadow material={material ?? mat(color, { flat })} geometry={icoGeo(r, detail)} {...rest} />
}

/** A geometry of its own, built once and shared (kit/batch.ts > asUnit): lathes, tubes, cloth */
export type ShapeProps = MeshProps & { g: THREE.BufferGeometry; color?: string; shadow?: boolean; material?: THREE.Material }
export function Shape({ g, color = C.white, shadow = true, material, ...rest }: ShapeProps) {
  const batch = useContext(BatchCtx)
  return <mesh ref={batch?.add} castShadow={shadow} receiveShadow material={material ?? mat(color)} geometry={g} {...rest} />
}

/** Shared geometries by key, never disposed; the batch draws them (kit/batch.ts) */
const shapes = new Map<string, THREE.BufferGeometry>()
export function shape(key: string, make: () => THREE.BufferGeometry) {
  let g = shapes.get(key)
  if (!g) {
    g = asUnit(key, make())
    shapes.set(key, g)
  }
  return g
}
/** Body of revolution around y; pts: [radius, height] from the bottom up the outside (and down the inside when hollow) */
export const lathe = (key: string, pts: [number, number][], segments = 32) => shape(`lathe-${key}`, () => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(Math.max(0, x), y)), segments))
/** Round bar bent along points */
export const tube = (key: string, pts: [number, number, number][], r: number, segments = 24, sides = 10) =>
  shape(`tube-${key}`, () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.35), segments, r, sides))
/** Ring around z */
export const ring = (r: number, tubeR: number, segments = 40, sides = 10) => shape(`ring-${r},${tubeR},${segments},${sides}`, () => new THREE.TorusGeometry(r, tubeR, sides, segments))

/** Seeded random number generator: same result on every load. */
export function rng(seed = 1) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s >>>= 0
    s ^= s >> 17
    s ^= s << 5
    s >>>= 0
    return s / 4294967296
  }
}
