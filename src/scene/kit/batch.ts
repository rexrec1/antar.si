import { createContext } from 'react'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { asWire, END_GLSL, FACADE_PARS, facadeUniforms, FINISH, FINISH_GLSL, LEAF_GLSL, SHEEN_GLSL, SURFACE_GLSL, surfacePixel, surfaceTime, WALL_GLSL, wallCap, WIRE_GLSL } from './surface'
import { ORDER } from './layers'
import { markShape, THIN_GLSL } from './thin'

/*
 * Batches: a furnished home is thousands of small boxes, cylinders and spheres, and a draw call for each of them is what
 * makes a tablet stutter. The kit's primitives (kit/primitives.tsx: Box, Cyl, Ball) with a plain color from mat() are
 * therefore not drawn one by one: every frame their world matrices are copied into a few instanced meshes, one per shape.
 *
 * - The original meshes stay in the scene graph (clicks, selection outline, bounding boxes and animation work on them as
 *   before), on BATCH_LAYER: cameras do not draw that layer, rays reach it (raycaster.layers.enable).
 * - One unit geometry per shape; its size, bevel, color, roughness, metalness and finish (wood grain, fabric, painted wall;
 *   kit/surface.ts) are instance attributes, so a box of any size keeps the same small bevel (it catches the light along
 *   the edges) instead of a stretched one, and every board has its own grain.
 * - A geometry built once and used by many items (a curtain, a basin, a tree's leaves; asUnit) is a shape of its own.
 * - A mesh whose material is swapped for another one (a ghost, a highlight, a glowing screen) leaves the batch by itself:
 *   membership follows geometry.userData.unit and material.userData.plain, checked every frame.
 * - Nothing is uploaded to the GPU while nothing moves.
 * Only the main scene has a batch (scene/BatchLayer.tsx); thumbnails and labs draw the meshes themselves.
 */

/** Layer of the meshes drawn through a batch */
export const BATCH_LAYER = 1

/** What a unit geometry stands for: the shape and its measures (box: inner half extents and corner radius; cylinder: top and bottom radius, half height, bevel; ball: radius) */
export interface Unit {
  shape: string
  dim: [number, number, number, number]
}

/** The bevel of a box that stands flush beside others: none, and a sign that its left and right sides lie deeper (surface.ts > END_GLSL) */
export const FLUSH = -1e-6

/** Geometries that are a shape of their own, by key */
const customs = new Map<string, THREE.BufferGeometry>()
/** Lets the batch draw a shared geometry (built once, never disposed) as it is; key: unique among all of them */
export function asUnit<T extends THREE.BufferGeometry>(key: string, g: T): T {
  const shape = `own:${key}`
  customs.set(shape, g)
  markShape(g)
  g.userData.unit = { shape, dim: [1, 1, 1, 0] } satisfies Unit
  return g
}

type Marked = THREE.Object3D & { hsSeen?: number; hsShown?: boolean }
let epoch = 0
/** Whether the object and all its parents are visible (remembered for this frame) */
function shown(o: Marked): boolean {
  if (o.hsSeen === epoch) return o.hsShown as boolean
  o.hsSeen = epoch
  o.hsShown = o.visible && (!o.parent || shown(o.parent as Marked))
  return o.hsShown
}

/* ---------- unit geometries ---------- */

/** Box with a bevel: position holds the corner's signs, the vertex shader adds normal * radius (as RoundedBoxGeometry does) */
function roundUnit(segments: number) {
  const g = new RoundedBoxGeometry(2, 2, 2, segments, 0.5)
  const p = g.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < p.array.length; i++) p.array[i] = Math.sign(p.array[i])
  g.deleteAttribute('uv')
  g.clearGroups()
  return g
}
function sharpUnit() {
  const g = new THREE.BoxGeometry(2, 2, 2)
  g.deleteAttribute('uv')
  g.clearGroups()
  return g
}
/**
 * Cylinder with a bevel on both rims: position = (cos, side -1 | 1, sin), 0 at the middle of a cap; aIn = how much of the
 * bevel the vertex moves in (radially, vertically).
 */
function cylUnit(segments: number, bevel: boolean) {
  const pos: number[] = []
  const nor: number[] = []
  const ins: number[] = []
  const idx: number[] = []
  const ring = (side: number, n: 'side' | 'cap', ri: number, vi: number) => {
    const at = pos.length / 3
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2
      pos.push(Math.sin(a), side, Math.cos(a))
      if (n === 'side') nor.push(Math.sin(a), 0, Math.cos(a))
      else nor.push(0, side, 0)
      ins.push(ri, vi)
    }
    return at
  }
  const quads = (a: number, b: number) => {
    // a above b, seen from outside counterclockwise
    for (let i = 0; i < segments; i++) idx.push(a + i, b + i, b + i + 1, a + i, b + i + 1, a + i + 1)
  }
  const st = ring(1, 'side', 0, bevel ? 1 : 0)
  const sb = ring(-1, 'side', 0, bevel ? 1 : 0)
  quads(st, sb)
  const ct = ring(1, 'cap', bevel ? 1 : 0, 0)
  const cb = ring(-1, 'cap', bevel ? 1 : 0, 0)
  if (bevel) {
    quads(ct, st)
    quads(sb, cb)
  }
  for (const [side, r] of [
    [1, ct],
    [-1, cb],
  ] as const) {
    const c = pos.length / 3
    pos.push(0, side, 0)
    nor.push(0, side, 0)
    ins.push(0, 0)
    for (let i = 0; i < segments; i++) if (side > 0) idx.push(c, r + i, r + i + 1)
      else idx.push(c, r + i + 1, r + i)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('aIn', new THREE.Float32BufferAttribute(ins, 2))
  g.setIndex(idx)
  return g
}
function ballUnit(detail: number) {
  const g = new THREE.IcosahedronGeometry(1, detail)
  g.deleteAttribute('uv')
  return g
}

const units = new Map<string, THREE.BufferGeometry>()
function unitGeometry(shape: string) {
  let g = customs.get(shape) ?? units.get(shape)
  if (!g) {
    const n = Number(shape.replace(/^\D+/, ''))
    if (shape === 'box') g = sharpUnit()
    else if (shape.startsWith('round')) g = roundUnit(n)
    else if (shape.startsWith('cyl')) g = cylUnit(n, false)
    else if (shape.startsWith('rim')) g = cylUnit(n, true)
    else g = ballUnit(n)
    units.set(shape, g)
  }
  return g
}

/* ---------- material ---------- */

const VERT_PARS = /* glsl */ `
attribute vec4 aDim;
attribute vec4 aSurf;
#ifndef HS_WIRE
  uniform float sfPixel;
#endif
#ifndef BATCH_DEPTH
  flat varying vec2 vSurf;
  flat varying vec3 vFinish;
  varying vec3 vGrain;${THIN_GLSL}
#endif
#ifdef BATCH_CYL
  attribute vec2 aIn;
#endif
#ifdef BATCH_LEAF
  uniform float sfTime;
#endif
${WALL_GLSL}`
const VERT_NORMAL = /* glsl */ `
vec3 objectNormal = normal;
#ifdef BATCH_CYL
  if ( abs( normal.y ) < 0.5 ) objectNormal = normalize( vec3( normal.x, ( aDim.y - aDim.x ) / max( 2.0 * aDim.z, 1e-4 ), normal.z ) );
#endif
// Finish, seed, and whether this is a top face (cut walls) or one that looks out of the house
wallPart( objectNormal );
#ifndef BATCH_CYL
  if ( aDim.w < 0.0 && abs( normal.x ) > 0.5 ) bEnd = 2.0;
#endif`
const VERT_POSITION = /* glsl */ `
#ifdef BATCH_CYL
  float bR = position.y > 0.0 ? aDim.x : aDim.y;
  float bB = min( aDim.w, 0.6 * bR );
  vec3 transformed = vec3( position.x * ( bR - aIn.x * bB ), position.y * ( aDim.z - aIn.y * bB ), position.z * ( bR - aIn.x * bB ) );
#else
  #ifdef BATCH_DEPTH
    // The depth pass has no normals
    vec3 bN = normal;
    wallPart( bN );
  #endif
  vec3 transformed = ( position * aDim.xyz + normal * aDim.w + bCut ) * ( 1.0 - bGone );
#endif
#ifndef BATCH_DEPTH
  vSurf = aSurf.xy;
  vFinish = vec3( aSurf.z, aSurf.w > 1.5 ? 2.0 + mod( aSurf.w - 2.0, 8.0 ) : aSurf.w, bFace );
  // For the snow on it (kit/thin.ts)
  #ifdef BATCH_CYL
    vThin = 2.0 * max( aDim.x, aDim.y );
    if ( abs( instanceMatrix[ 1 ].y ) > 0.7 && 2.0 * aDim.z < vThin ) vThin = - 2.0 * aDim.z;
    vGrain = transformed.yxz;
  #else
    vec3 bS = aDim.xyz + aDim.w;
    vThin = thinOf( aSize.y > 0.0 ? PART_SIZE : 2.0 * bS, mat3( instanceMatrix ) );
    vGrain = bS.x >= bS.y && bS.x >= bS.z ? transformed : bS.y >= bS.z ? transformed.yxz : transformed.zyx;
    // Fronts of cabinets (FINISH.front): where on the front this is, and how far its edges are
    if ( aSurf.z > 6.5 ) {
      vGrain = vec3( transformed.xy, bS.y );
      vFinish.yz = vec2( bS.x + 4.0 * floor( 31.0 * aSurf.w ), normal.z > 0.5 ? 1.0 : 0.0 );
    }
  #endif
#endif
#ifdef BATCH_LEAF
  LEAF_SWAY( ( instanceMatrix * vec4( position, 1.0 ) ).xyz )
#endif
#ifdef HS_WIRE
  #ifdef BATCH_DEPTH
    WIRE_SHADOW
  #else
    WIRE( instanceMatrix )
  #endif
#endif`

const patchVertex = (v: string) =>
  v
    .replace('#include <common>', `#include <common>${LEAF_GLSL}${WIRE_GLSL}${VERT_PARS}`)
    .replace('#include <beginnormal_vertex>', VERT_NORMAL)
    .replace('#include <begin_vertex>', VERT_POSITION)
    .replace('#include <project_vertex>', `#include <project_vertex>\n#ifndef BATCH_DEPTH${END_GLSL}#endif`)

const FRAG_PARS = /* glsl */ `
flat varying vec2 vSurf;
flat varying vec3 vFinish;
varying vec3 vGrain;
flat varying float vThin;
#define HS_THIN vThin
uniform vec3 sfCap;
float sfRough = 0.0;
float sfSheen = 0.0;${SURFACE_GLSL}${FACADE_PARS}`

/** What the instances of a group share: everything a material decides per program instead of per instance */
interface Look {
  flat: boolean
  side: THREE.Side
  shadowSide: THREE.Side | null
  /** Colors per vertex (leaves); they stir when leaf is set */
  vertexColors: boolean
  leaf: boolean
  /** Twigs: never thinner than a pixel (surface.ts > WIRE_GLSL) */
  wire: boolean
}
const lookKey = (l: Look) => `${l.flat ? 1 : 0}${l.side}${l.shadowSide ?? '-'}${l.vertexColors ? 1 : 0}${l.leaf ? 1 : 0}${l.wire ? 1 : 0}`

/** Standard material reading size, roughness and metalness from the instance; the room lights are added by the prototype hook (scene/roomLights.ts) */
function batchMaterial(cyl: boolean, look: Look) {
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', flatShading: look.flat, shadowSide: look.shadowSide, side: look.side, vertexColors: look.vertexColors })
  if (cyl) m.defines = { ...m.defines, BATCH_CYL: '' }
  if (look.leaf) m.defines = { ...m.defines, BATCH_LEAF: '', HS_LEAF: '' }
  if (look.wire) asWire(m)
  m.onBeforeCompile = (shader, renderer) => {
    THREE.MeshStandardMaterial.prototype.onBeforeCompile.call(m, shader, renderer)
    shader.uniforms.sfCap = wallCap
    shader.uniforms.sfTime = surfaceTime
    shader.uniforms.sfPixel = surfacePixel
    Object.assign(shader.uniforms, facadeUniforms)
    shader.vertexShader = patchVertex(shader.vertexShader)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${FRAG_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>${FINISH_GLSL}\n${look.wire ? 'diffuseColor.a = vWire.x;' : ''}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( vSurf.x + sfRough, 0.04, 1.0 );')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;')
      .replace('#include <opaque_fragment>', `${SHEEN_GLSL}#include <opaque_fragment>`)
  }
  m.customProgramCacheKey = () => 'batch'
  return m
}
function batchDepthMaterial(cyl: boolean, wire: boolean) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })
  m.defines = { ...m.defines, BATCH_DEPTH: '', ...(cyl ? { BATCH_CYL: '' } : {}), ...(wire ? { HS_WIRE: '' } : {}) }
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = patchVertex(shader.vertexShader)
  }
  m.customProgramCacheKey = () => 'batch-depth'
  return m
}
const materials = new Map<string, THREE.Material>()
const shared = (key: string, make: () => THREE.Material) => {
  let m = materials.get(key)
  if (!m) {
    m = make()
    materials.set(key, m)
  }
  return m
}

/* ---------- groups ---------- */

interface Entry {
  mesh: THREE.Mesh
  geometry: THREE.BufferGeometry | null
  material: THREE.Material | THREE.Material[] | null
  cast: boolean
  receive: boolean
  group: BatchGroup | null
  index: number
}

const noRay = () => {}
const _m = new THREE.Matrix4()
/** Seed of the next instance: its wood grain differs from its neighbors'. A mesh may bring its own (userData.seed; surface.ts > outerSeed) */
let serial = 0

/** One instanced mesh: all primitives of a shape with the same shadow settings */
class BatchGroup {
  mesh: THREE.InstancedMesh
  entries: Entry[] = []
  shown: Uint8Array
  moved = false
  private root: THREE.Group
  private shape: string
  private cast: boolean
  private receive: boolean
  private look: Look
  private order: number

  constructor(root: THREE.Group, shape: string, cast: boolean, receive: boolean, look: Look, order: number) {
    this.root = root
    this.shape = shape
    this.cast = cast
    this.receive = receive
    this.look = look
    this.order = order
    this.shown = new Uint8Array(64)
    this.mesh = this.build(64)
  }

  private build(cap: number) {
    const base = unitGeometry(this.shape)
    const g = new THREE.BufferGeometry()
    for (const [name, a] of Object.entries(base.attributes)) g.setAttribute(name, a)
    if (base.index) g.setIndex(base.index)
    g.setAttribute('aDim', new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4))
    g.setAttribute('aSurf', new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4))
    const cyl = this.shape.startsWith('cyl') || this.shape.startsWith('rim')
    const m = new THREE.InstancedMesh(
      g,
      shared(`${cyl}${lookKey(this.look)}`, () => batchMaterial(cyl, this.look)),
      cap,
    )
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3)
    m.customDepthMaterial = shared(`depth${cyl}${this.look.wire}`, () => batchDepthMaterial(cyl, this.look.wire))
    m.castShadow = this.cast
    m.receiveShadow = this.receive
    m.frustumCulled = false
    m.matrixAutoUpdate = false
    m.raycast = noRay
    m.count = 0
    m.renderOrder = this.order
    m.name = `batch-${this.shape}`
    m.userData.selectionAid = true
    this.root.add(m)
    return m
  }

  private grow() {
    const old = this.mesh
    const cap = old.instanceMatrix.count * 2
    const m = this.build(cap)
    ;(m.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array)
    ;(m.instanceColor!.array as Float32Array).set(old.instanceColor!.array)
    for (const name of ['aDim', 'aSurf']) (m.geometry.attributes[name].array as Float32Array).set(old.geometry.attributes[name].array)
    const sh = new Uint8Array(cap)
    sh.set(this.shown)
    this.shown = sh
    m.count = old.count
    this.drop(old)
    this.mesh = m
  }

  private drop(m: THREE.InstancedMesh) {
    this.root.remove(m)
    m.geometry.dispose()
    m.dispose()
  }

  add(e: Entry, unit: Unit, mat: THREE.MeshStandardMaterial) {
    if (this.entries.length >= this.mesh.instanceMatrix.count) this.grow()
    const i = this.entries.length
    this.entries.push(e)
    e.group = this
    e.index = i
    this.mesh.count = i + 1
    this.shown[i] = 0
    const g = this.mesh.geometry
    ;(g.attributes.aDim.array as Float32Array).set(unit.dim, i * 4)
    const seed = (e.mesh.userData.seed as number | undefined) ?? (serial = (serial + 0.61803) % 1)
    ;(g.attributes.aSurf.array as Float32Array).set([mat.roughness, mat.metalness, mat.userData.finish ?? 0, seed], i * 4)
    ;(this.mesh.instanceColor!.array as Float32Array).set([mat.color.r, mat.color.g, mat.color.b], i * 3)
    ;(this.mesh.instanceMatrix.array as Float32Array).fill(0, i * 16, i * 16 + 16)
    this.touch()
  }

  remove(e: Entry) {
    const i = e.index
    const last = this.entries.pop() as Entry
    if (last !== e) {
      this.entries[i] = last
      last.index = i
      const from = this.entries.length
      const move = (a: ArrayLike<number> & { copyWithin: (t: number, s: number, e: number) => unknown }, n: number) => a.copyWithin(i * n, from * n, from * n + n)
      move(this.mesh.instanceMatrix.array as Float32Array, 16)
      move(this.mesh.instanceColor!.array as Float32Array, 3)
      move(this.mesh.geometry.attributes.aDim.array as Float32Array, 4)
      move(this.mesh.geometry.attributes.aSurf.array as Float32Array, 4)
      this.shown[i] = this.shown[from]
    }
    e.group = null
    this.mesh.count = this.entries.length
    this.touch()
  }

  private touch() {
    this.moved = true
    this.mesh.instanceColor!.needsUpdate = true
    this.mesh.geometry.attributes.aDim.needsUpdate = true
    this.mesh.geometry.attributes.aSurf.needsUpdate = true
  }

  /** Copies the entry's world matrix (or hides it) when it changed */
  sync(e: Entry) {
    const a = this.mesh.instanceMatrix.array as Float32Array
    const o = e.index * 16
    if (!shown(e.mesh as Marked)) {
      if (this.shown[e.index]) {
        a.fill(0, o, o + 16)
        this.shown[e.index] = 0
        this.moved = true
      }
      return
    }
    // A mirrored parent (a door hinged on the other side) would turn the faces inside out: the shapes are symmetric about
    // their own x = 0, so mirroring them once more there looks the same and keeps the winding
    const m = _m.fromArray(e.mesh.matrixWorld.elements).elements
    if (e.mesh.matrixWorld.determinant() < 0) for (let k = 0; k < 3; k++) m[k] = -m[k]
    if (this.shown[e.index]) {
      let same = true
      for (let k = 0; k < 16; k++)
        if (Math.abs(a[o + k] - m[k]) > 1e-6) {
          same = false
          break
        }
      if (same) return
    }
    for (let k = 0; k < 16; k++) a[o + k] = m[k]
    this.shown[e.index] = 1
    this.moved = true
  }

  flush() {
    this.mesh.visible = this.entries.length > 0
    if (!this.moved) return
    this.moved = false
    this.mesh.instanceMatrix.needsUpdate = true
  }

  dispose() {
    this.drop(this.mesh)
  }
}

export class Batch {
  root = new THREE.Group()
  private entries = new Map<THREE.Mesh, Entry>()
  private groups = new Map<string, BatchGroup>()

  constructor() {
    this.root.name = 'batches'
    this.root.matrixAutoUpdate = false
  }

  /** Ref callback of the primitives: registers the mesh, returns the cleanup */
  add = (mesh: THREE.Mesh | null) => {
    if (!mesh) return
    this.entries.set(mesh, { mesh, geometry: null, material: null, cast: false, receive: false, group: null, index: 0 })
    return () => {
      const e = this.entries.get(mesh)
      if (e?.group) e.group.remove(e)
      this.entries.delete(mesh)
      mesh.layers.set(0)
    }
  }

  /** Puts the entry into the group its geometry and material belong to, or lets the mesh draw itself */
  private place(e: Entry) {
    const { mesh } = e
    e.geometry = mesh.geometry
    e.material = mesh.material
    e.cast = mesh.castShadow
    e.receive = mesh.receiveShadow
    if (e.group) e.group.remove(e)
    const unit = mesh.geometry.userData.unit as Unit | undefined
    const mat = Array.isArray(mesh.material) ? null : (mesh.material as THREE.MeshStandardMaterial)
    if (!unit || !mat?.userData.plain) {
      mesh.layers.set(0)
      return
    }
    const look: Look = { flat: mat.flatShading, side: mat.side, shadowSide: mat.shadowSide, vertexColors: mat.vertexColors, leaf: mat.userData.finish === FINISH.leaf, wire: mat.defines?.HS_WIRE != null }
    const order = mesh.userData.early ? ORDER.early : ORDER.batch
    const key = `${unit.shape}|${e.cast ? 1 : 0}${e.receive ? 1 : 0}${lookKey(look)}${order}`
    let g = this.groups.get(key)
    if (!g) {
      g = new BatchGroup(this.root, unit.shape, e.cast, e.receive, look, order)
      this.groups.set(key, g)
    }
    g.add(e, unit, mat)
    mesh.layers.set(BATCH_LAYER)
  }

  /** Before every render of the scene (after the world matrices are up to date) */
  update = () => {
    epoch++
    for (const e of this.entries.values()) {
      const m = e.mesh
      if (m.geometry !== e.geometry || m.material !== e.material || m.castShadow !== e.cast || m.receiveShadow !== e.receive) this.place(e)
      if (e.group) e.group.sync(e)
    }
    for (const g of this.groups.values()) g.flush()
  }

  /** Counts for tests and performance (window.__homescape.perf) */
  stats() {
    return { meshes: this.entries.size, batched: [...this.groups.values()].reduce((n, g) => n + g.entries.length, 0), groups: this.groups.size }
  }

  dispose() {
    for (const g of this.groups.values()) g.dispose()
    this.groups.clear()
  }
}

export const BatchCtx = createContext<Batch | null>(null)
