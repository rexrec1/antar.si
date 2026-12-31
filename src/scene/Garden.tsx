import { useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { dropFloors } from '@/model/apartment'
import { regularTreeScale } from '@/model/catalog'
import { activeLevel, FLOOR_H, useLayout } from '@/model/layoutStore'
import type { Phase } from '@/model/seasons'
import { useView } from './camera'
import { floorY } from './floors'
import { lessMotion, markShadows } from './frame'
import { rng } from './kit/primitives'
import { surfaceTime } from './kit/surface'
import { BROADLEAF, dressOf } from './kit/trees'
import { hsGarden } from './roomLights'
import { sendNext } from './sendFirst'
import { GardenClock, useGarden } from './useGarden'

/*
 * What the time of the year does to the ground: the lawn changes its color, leaves fall from the broadleaf trees (petals from
 * the cherry and the apple tree) and lie around them. The trees and beds change by themselves (kit/trees.tsx, kit/plants.tsx).
 * The leaves on the ground are painted by its shader (roomLights.ts > FRAG_LITTER), which reads where from a small picture of
 * the garden from above; those on their way down are one draw call, and move only with frames that are drawn anyway.
 */

/** Dark and light tone of the lawn; it is dull in winter and freshest in May */
const LAWN: Record<Phase, [string, string]> = {
  winter: ['#7f855a', '#9b976c'],
  buds: ['#7a9152', '#98aa66'],
  bloom: ['#6c9b4c', '#8ab660'],
  spring: ['#679c48', '#87b85d'],
  summer: ['#6f9a4e', '#8fb765'],
  late: ['#7a9950', '#99b167'],
  autumn: ['#7e9250', '#9da565'],
  fall: ['#838b56', '#9e9d6b'],
}

/** How much of the ground under a tree its leaves cover, how long one is (m) and how many are in the air */
interface Fall {
  cover: number
  size: number
  air: number
  /** Which trees drop something (all) */
  only?: Record<string, number>
}
const FALL: Partial<Record<Phase, Fall>> = {
  bloom: { cover: 1, size: 0.075, air: 9, only: { blossom: 0.5, fruit: 0.34 } },
  spring: { cover: 1, size: 0.075, air: 0, only: { blossom: 0.13, fruit: 0.08 } },
  late: { cover: 0.2, size: 0.15, air: 2 },
  autumn: { cover: 0.85, size: 0.15, air: 7 },
  fall: { cover: 1.25, size: 0.15, air: 5 },
  winter: { cover: 0.25, size: 0.15, air: 0 },
}
/** What has lain there for weeks */
const OLD = new THREE.Color('#7a5c3e')

interface Tree {
  kind: string
  x: number
  z: number
  /** The ground it stands on */
  y: number
  k: number
}

/** The mean color of what a kind of tree drops at a time of the year */
function colorOf(kind: string, phase: Phase) {
  const d = dressOf(BROADLEAF[kind], phase === 'winter' ? 'fall' : phase === 'spring' ? 'bloom' : phase)!
  const c = new THREE.Color(0, 0, 0)
  // The last one of a blossoming apple tree are its leaves
  const cols = kind === 'fruit' && (phase === 'bloom' || phase === 'spring') ? d.colors.slice(0, -1) : phase === 'late' ? dressOf(BROADLEAF[kind], 'autumn')!.colors : d.colors
  for (const x of cols) c.add(new THREE.Color(x))
  c.multiplyScalar(1 / cols.length)
  return phase === 'winter' ? c.lerp(OLD, 0.75) : phase === 'fall' ? c.lerp(OLD, 0.25) : c
}

/** Broadleaf trees on the ground most of them stand on: not those in a pot on the roof terrace */
function treesOf(s: ReturnType<typeof useLayout.getState>): Tree[] {
  const { layout } = s
  const open = activeLevel(s)
  if (!layout || !open) return []
  const all = layout.levels.flatMap((l) =>
    l.items.flatMap((it): Tree[] => {
      const kind = it.kind === 'tree' ? (it.variant && BROADLEAF[it.variant] ? it.variant : ['olive', 'palm', 'pine', 'cypress'].includes(it.variant ?? '') ? null : 'oak') : it.kind === 'streetTree' && it.variant !== 'columnar' ? 'linden' : null
      return kind ? [{ kind, x: it.x, z: it.z, y: floorY(l, open) - dropFloors(layout, l, it) * FLOOR_H, k: it.kind === 'tree' ? regularTreeScale(it.len) : 1 }] : []
    }),
  )
  const many = new Map<number, number>()
  for (const t of all) many.set(t.y, (many.get(t.y) ?? 0) + 1)
  const y = [...many].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0]
  return all.filter((t) => t.y === y)
}

/** Size of a pixel of the picture (m) */
const CELL = 0.25
let picture: THREE.DataTexture | null = null

/** Draws where leaves lie and in which color */
function drawLitter(trees: Tree[], phase: Phase, fall: Fall) {
  const list = trees.flatMap((t) => {
    const cover = fall.only ? (fall.only[t.kind] ?? 0) : fall.cover
    return cover ? [{ ...t, cover, r: BROADLEAF[t.kind].shape.crown[1] * t.k * 2.1 + 0.3, c: colorOf(t.kind, phase) }] : []
  })
  if (!list.length) return false
  const [minX, minZ] = [Math.min(...list.map((t) => t.x - t.r)) - CELL, Math.min(...list.map((t) => t.z - t.r)) - CELL]
  const nx = Math.min(1024, Math.ceil((Math.max(...list.map((t) => t.x + t.r)) + CELL - minX) / CELL))
  const nz = Math.min(1024, Math.ceil((Math.max(...list.map((t) => t.z + t.r)) + CELL - minZ) / CELL))
  const sum = new Float32Array(nx * nz * 4)
  for (const t of list) {
    const reach = t.r + CELL * 1.5
    for (let j = Math.max(0, Math.floor((t.z - reach - minZ) / CELL)); j < Math.min(nz, (t.z + reach - minZ) / CELL); j++)
      for (let i = Math.max(0, Math.floor((t.x - reach - minX) / CELL)); i < Math.min(nx, (t.x + reach - minX) / CELL); i++) {
        const d = Math.hypot(minX + (i + 0.5) * CELL - t.x, minZ + (j + 0.5) * CELL - t.z) / t.r
        const k = Math.max(0, Math.min(1, (1 - d) / 0.72))
        const w = t.cover * k * k * (3 - 2 * k)
        const o = (j * nx + i) * 4
        // A trace beyond the edge: only its color counts there
        const share = w + 1e-3
        sum[o] += t.c.r * share
        sum[o + 1] += t.c.g * share
        sum[o + 2] += t.c.b * share
        sum[o + 3] += share
      }
  }
  const data = new Uint8Array(nx * nz * 4)
  for (let o = 0; o < sum.length; o += 4) {
    const w = sum[o + 3]
    if (!w) continue
    for (let k = 0; k < 3; k++) data[o + k] = Math.round(255 * Math.sqrt(Math.min(1, sum[o + k] / w)))
    data[o + 3] = Math.round(255 * Math.min(1, w - 1e-3))
  }
  picture?.dispose()
  picture = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat)
  picture.magFilter = picture.minFilter = THREE.LinearFilter
  picture.needsUpdate = true
  sendNext(picture)
  hsGarden.hsLitter.value = picture
  hsGarden.hsLitterBox.value.set(minX, minZ, 1 / (nx * CELL), 1 / (nz * CELL))
  hsGarden.hsLitterAt.value.set(trees[0].y, fall.size)
  return true
}

/* ---------- leaves on their way down ---------- */

const fallingMaterial = (() => {
  const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8 })
  m.defines = { ...m.defines, HS_DRY: '' }
  const uniforms = { sfTime: surfaceTime }
  m.onBeforeCompile = (shader, renderer) => {
    THREE.MeshStandardMaterial.prototype.onBeforeCompile.call(m, shader, renderer)
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
  uniform float sfTime;
  attribute vec4 aFrom;
  attribute vec4 aSeed;
  attribute vec4 aLook;
  varying vec3 vFall;
  // Where it is on its way and how it is turned: each time from another spot of the crown, with a rest in between
  vec3 fallAt;
  mat3 fallTurn;
  float fallSize;
  void falling() {
    float n = sfTime / ( 6.0 + 5.0 * aSeed.x ) + aSeed.y * 19.0;
    float t = fract( n );
    float turn = floor( n );
    float a = 6.2832 * fract( aSeed.z * 7.1 + 0.618 * turn );
    float r = aFrom.w * sqrt( fract( aSeed.w * 13.3 + 0.414 * turn ) );
    fallAt = vec3( aFrom.x + cos( a ) * r + 0.7 * t + 0.24 * sin( t * 15.0 + aSeed.x * 6.0 ), mix( aFrom.y, aLook.w, t ), aFrom.z + sin( a ) * r + 0.22 * cos( t * 12.0 + aSeed.y * 6.0 ) );
    float u = 9.0 * t + aSeed.z * 6.2832;
    float v = 0.9 * sin( 15.0 * t + aSeed.w * 6.0 );
    fallTurn = mat3( cos( u ), 0.0, - sin( u ), 0.0, 1.0, 0.0, sin( u ), 0.0, cos( u ) ) * mat3( 1.0, 0.0, 0.0, 0.0, cos( v ), sin( v ), 0.0, - sin( v ), cos( v ) );
    fallSize = step( fract( aSeed.w * 5.3 + 0.7549 * turn ), 0.62 ) * smoothstep( 0.0, 0.04, t ) * ( 1.0 - smoothstep( 0.985, 1.0, t ) );
  }`,
      )
      .replace('#include <beginnormal_vertex>', 'falling();\nvec3 objectNormal = fallTurn * vec3( 0.0, 1.0, 0.0 );')
      .replace('#include <begin_vertex>', 'vec3 transformed = fallAt + fallTurn * position * fallSize;\nvFall = aLook.rgb;')
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vFall;').replace('#include <color_fragment>', 'diffuseColor.rgb = vFall;')
  }
  m.customProgramCacheKey = () => 'falling'
  return m
})()

function fallingLeaves(trees: Tree[], phase: Phase, fall: Fall) {
  const from: number[] = []
  const seed: number[] = []
  const look: number[] = []
  const r = rng(41)
  for (const t of trees) {
    const share = fall.only ? (fall.only[t.kind] ? 1 : 0) : 1
    const [cy, R, H] = BROADLEAF[t.kind].shape.crown
    const c = colorOf(t.kind, phase)
    for (let i = 0; i < Math.round(fall.air * share * Math.min(2, t.k)); i++) {
      const b = 0.75 + 0.5 * r()
      from.push(t.x, t.y + (cy + H * (r() - 0.55)) * t.k, t.z, R * t.k)
      seed.push(r(), r(), r(), r())
      look.push(c.r * b, c.g * b, c.b * b, t.y + 0.02)
    }
  }
  if (!from.length) return null
  // A folded leaf lying flat
  const [l, w] = [fall.size * 0.55, fall.size * 0.32]
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([-l, 0, 0, 0, w * 0.35, w, l, 0, 0, -l, 0, 0, l, 0, 0, 0, w * 0.35, -w], 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3))
  g.setAttribute('aFrom', new THREE.InstancedBufferAttribute(new Float32Array(from), 4))
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(seed), 4))
  g.setAttribute('aLook', new THREE.InstancedBufferAttribute(new Float32Array(look), 4))
  g.instanceCount = from.length / 4
  return g
}
const noRay = () => {}

/** What the garden shows (test hook `garden`): the time of the year, trees that drop their leaves, whether some lie on the ground and how many are in the air */
export const gardenDebug = { phase: null as Phase | null, trees: 0, litter: false, air: 0 }

export function Garden() {
  const phase = useGarden((s) => s.phase)
  const lite = useView((s) => s.lite)
  const invalidate = useThree((s) => s.invalidate)
  // As text: the trees only count anew when one of them changes
  const text = useLayout((s) => JSON.stringify(treesOf(s)))
  const trees = useMemo(() => JSON.parse(text) as Tree[], [text])
  const fall = phase ? FALL[phase] : undefined

  useEffect(() => {
    hsGarden.hsLawnOn.value = phase ? 1 : 0
    if (phase) {
      hsGarden.hsLawnA.value.set(LAWN[phase][0])
      hsGarden.hsLawnB.value.set(LAWN[phase][1])
    }
    const litter = Boolean(phase && fall && trees.length && drawLitter(trees, phase, fall))
    hsGarden.hsLitterOn.value = litter ? 1 : 0
    Object.assign(gardenDebug, { phase, trees: trees.length, litter })
    // A bare tree has another shadow
    markShadows()
    invalidate()
  }, [phase, fall, trees, invalidate])

  const air = useMemo(() => (phase && fall && !lite && !lessMotion() ? fallingLeaves(trees, phase, fall) : null), [phase, fall, trees, lite])
  useEffect(() => {
    gardenDebug.air = air?.instanceCount ?? 0
    return () => air?.dispose()
  }, [air])
  return (
    <>
      <GardenClock />
      {air && <mesh geometry={air} material={fallingMaterial} frustumCulled={false} raycast={noRay} userData={{ selectionAid: true }} />}
    </>
  )
}
