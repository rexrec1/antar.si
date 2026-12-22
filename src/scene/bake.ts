import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/*
 * Bodies of people and pets: every bone merges colored primitives into one geometry (vertex colors, one material). A round
 * shape gets as many edges as its size needs, a fingertip fewer than a head. Seen from afar (the whole home on a tablet) a
 * lighter geometry of the same bone takes over (useDetail): a person is some fifty pixels tall there, and people would
 * otherwise be half of all triangles in the picture.
 */

export type V3 = [number, number, number]
export interface Prim {
  g: THREE.BufferGeometry
  c: string | THREE.Color
  p?: V3
  /** Euler (radians, XYZ) */
  r?: V3
  /** Orientation (instead of Euler) */
  q?: THREE.Quaternion
  s?: V3
}

/** How far an edge may lie inside the round shape it stands for (m): close up, and from afar */
const CLOSE = 0.0009
const AFAR = 0.004

const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _e = new THREE.Euler()
const _p = new THREE.Vector3()
const _s = new THREE.Vector3()

/** The same primitive with only the edges its size needs, never more than it was made with; a new geometry */
function fit(g: THREE.BufferGeometry, scale: number, off: number): THREE.BufferGeometry {
  const p = (g as THREE.BufferGeometry & { parameters?: Record<string, number> }).parameters
  if (!p) return g.clone()
  /** Edges of a full circle of this radius */
  const n = (radius: number, most: number, least: number) => {
    const need = Math.PI / Math.acos(1 - Math.min(1, off / Math.max(1e-6, radius * scale)))
    return Math.max(least, Math.min(most, Math.ceil(need)))
  }
  const open = Boolean(p.openEnded)
  switch (g.type) {
    case 'SphereGeometry': {
      const w = n(p.radius, p.widthSegments, 6)
      return new THREE.SphereGeometry(p.radius, w, Math.max(4, Math.round((p.heightSegments * w) / p.widthSegments)), p.phiStart, p.phiLength, p.thetaStart, p.thetaLength)
    }
    case 'CapsuleGeometry': {
      const w = n(p.radius, p.radialSegments, 6)
      return new THREE.CapsuleGeometry(p.radius, p.height, Math.max(2, Math.min(p.capSegments, Math.round(w / 3.5))), w)
    }
    case 'CylinderGeometry':
      return new THREE.CylinderGeometry(p.radiusTop, p.radiusBottom, p.height, n(Math.max(p.radiusTop, p.radiusBottom), p.radialSegments, 6), p.heightSegments, open, p.thetaStart, p.thetaLength)
    case 'ConeGeometry':
      return new THREE.ConeGeometry(p.radius, p.height, n(p.radius, p.radialSegments, 6), p.heightSegments, open, p.thetaStart, p.thetaLength)
    case 'TorusGeometry': {
      const share = p.arc / (Math.PI * 2)
      const around = Math.min(p.tubularSegments, Math.max(4, Math.ceil(n(p.radius, 64, 8) * share)))
      return new THREE.TorusGeometry(p.radius, p.tube, n(p.tube, p.radialSegments, 4), around, p.arc)
    }
    case 'RoundedBoxGeometry': {
      const round = p.radius * scale
      if (round < off * 2.5) return new THREE.BoxGeometry(p.width, p.height, p.depth)
      return new RoundedBoxGeometry(p.width, p.height, p.depth, round < off * 9 ? 1 : p.segments, p.radius)
    }
    default:
      return g.clone()
  }
}

function merge(prims: Prim[], off: number): THREE.BufferGeometry {
  if (!prims.length) return new THREE.BufferGeometry()
  const parts = prims.map(({ g, c, p = [0, 0, 0], r = [0, 0, 0], q, s = [1, 1, 1] }) => {
    const geo = fit(g, Math.max(Math.abs(s[0]), Math.abs(s[1]), Math.abs(s[2])), off)
    geo.deleteAttribute('uv')
    _m.compose(_p.set(...p), q ?? _q.setFromEuler(_e.set(...r)), _s.set(...s))
    geo.applyMatrix4(_m)
    const col = c instanceof THREE.Color ? c : new THREE.Color(c)
    const n = geo.attributes.position.count
    // The rounded box comes without an index: only parts of one sort can merge
    if (!geo.index) geo.setIndex(Array.from({ length: n }, (_, i) => i))
    const arr = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) col.toArray(arr, i * 3)
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3))
    return geo
  })
  const out = mergeGeometries(parts, false) ?? new THREE.BufferGeometry()
  for (const g of parts) g.dispose()
  out.computeBoundingSphere()
  return out
}

/** What a bone was made of, for its lighter version */
const RECIPE = new WeakMap<THREE.BufferGeometry, Prim[]>()
const LIGHT = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>()
/** From the lighter version back to the full one */
const FULL = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>()

/** Places primitives by position, rotation and scale and merges them with their colors into one geometry. */
export function bake(prims: Prim[]): THREE.BufferGeometry {
  const out = merge(prims, CLOSE)
  if (prims.length) RECIPE.set(out, prims)
  return out
}

/** The lighter version of a baked geometry, made when it is first needed */
export function lightOf(full: THREE.BufferGeometry): THREE.BufferGeometry {
  let g = LIGHT.get(full)
  if (!g) {
    const prims = RECIPE.get(full)
    if (!prims) return full
    g = merge(prims, AFAR)
    LIGHT.set(full, g)
    FULL.set(g, full)
  }
  return g
}

/** Full detail above this share of the picture's height, the lighter one below the second */
const SHARE_FULL = 0.24
const SHARE_LIGHT = 0.19
const _at = new THREE.Vector3()

function setDetail(root: THREE.Object3D, height: number, camera: THREE.Camera) {
  const cam = camera as THREE.PerspectiveCamera
  const d = _at.setFromMatrixPosition(root.matrixWorld).distanceTo(cam.position)
  const share = height / Math.max(0.01, 2 * d * Math.tan(((cam.fov ?? 50) * Math.PI) / 360))
  let swap: boolean | null = null
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh || swap === false) return
    const full = FULL.get(m.geometry)
    // The first bone tells which version is on; a new look starts with the full one
    if (swap === null) {
      if (!full && !RECIPE.has(m.geometry)) return
      swap = full ? share > SHARE_FULL : share < SHARE_LIGHT
      if (!swap) return
    }
    if (full) m.geometry = full
    else if (RECIPE.has(m.geometry)) m.geometry = lightOf(m.geometry)
  })
}

/** Keeps a body as detailed as its size in the picture needs. height: how tall it is (m) */
export function useDetail(root: () => THREE.Object3D | undefined, height: number) {
  useFrame(({ camera }) => {
    const o = root()
    if (o?.visible) setDetail(o, height, camera)
  })
}
