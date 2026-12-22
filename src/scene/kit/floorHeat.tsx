import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { activeLevel, useLayout } from '@/model/layoutStore'
import { rectsOf, roomAt } from '@/model/geometry'
import { subtractRects } from '@/model/stairwell'
import type { Rect } from '@/model/types'
import { atWork, cools, noHit } from './common'
import { useAmbient } from './effects'
import type { Visual } from './visual'

/*
 * Underfloor heating (Item.led 'floor' of a thermostat): while it heats, its pipes glow through the floor of the whole
 * room (every part of an L, T or U shaped room) and warm water runs along them. Drawn in world coordinates like the
 * ceiling strip; never clickable, no light of its own.
 */

/** Distance between the pipes, their distance to the walls, half the width of the drawn band (m) */
const STEP = 0.3
const EDGE = 0.24
const HALF = 0.05
const LIFT = 0.006

/** One pipe laid back and forth over a rectangle, with round bends */
function serpentine(r: Rect): THREE.Vector2[] {
  const long = r.w >= r.d
  const L = (long ? r.w : r.d) - 2 * EDGE
  const D = (long ? r.d : r.w) - 2 * EDGE
  if (L < 0.2 || D < 0) return []
  const rows = Math.max(1, Math.round(D / STEP) + 1)
  const step = rows > 1 ? D / (rows - 1) : 0
  const bend = Math.min(step / 2, L / 2)
  const at = (a: number, b: number) => (long ? new THREE.Vector2(r.x + EDGE + a, r.z + EDGE + b) : new THREE.Vector2(r.x + EDGE + b, r.z + EDGE + a))
  const out: THREE.Vector2[] = []
  for (let i = 0; i < rows; i++) {
    const b = rows > 1 ? i * step : D / 2
    const fwd = i % 2 === 0
    const from = i === 0 ? 0 : bend
    const to = i === rows - 1 ? L : L - bend
    const N = Math.max(1, Math.round((to - from) / 0.4))
    for (let k = 0; k <= N; k++) {
      const a = from + ((to - from) * k) / N
      out.push(at(fwd ? a : L - a, b))
    }
    if (i === rows - 1) break
    // Half circle into the next row
    for (let k = 1; k < 8; k++) {
      const t = (k / 8) * Math.PI
      const a = L - bend + Math.sin(t) * bend
      out.push(at(fwd ? a : L - a, b + step / 2 - (Math.cos(t) * step) / 2))
    }
  }
  return out
}

/** Bands along the pipes: position, across (-1 to 1) and the way along the pipe (m) */
function bands(rects: Rect[]) {
  const pos: number[] = []
  const uv: number[] = []
  const index: number[] = []
  let way = 0
  for (const r of rects) {
    const pts = serpentine(r)
    if (pts.length < 2) continue
    const base = pos.length / 3
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)]
      const b = pts[Math.min(pts.length - 1, i + 1)]
      const d = b.clone().sub(a).normalize()
      if (i) way += p.distanceTo(pts[i - 1])
      pos.push(p.x - d.y * HALF, 0, p.y + d.x * HALF, p.x + d.y * HALF, 0, p.y - d.x * HALF)
      uv.push(-1, way, 1, way)
      if (i) {
        const k = base + i * 2
        index.push(k - 2, k - 1, k, k - 1, k + 1, k)
      }
    })
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  return g
}

const clock = { value: 0 }
const WARM = new THREE.Color('#ff7a33')
const COOL = new THREE.Color('#58b6ff')

const pipeMaterial = (color: THREE.Color, opacity: number) =>
  new THREE.ShaderMaterial({
    uniforms: { uTime: clock, uColor: { value: color }, uOpacity: { value: opacity } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float d = abs(vUv.x);
        float body = smoothstep(1.0, 0.0, d);
        float core = smoothstep(0.42, 0.18, d);
        float flow = 0.72 + 0.28 * sin(vUv.y * 2.2 - uTime * 1.6);
        gl_FragColor = vec4(mix(uColor, vec3(1.0, 0.86, 0.68), core * 0.35), (body * body * 0.55 + core * 0.45) * flow * uOpacity);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  })

/** The floor of the room as rectangles that do not overlap */
const floorOf = (parts: Rect[]) => parts.flatMap((r, i) => subtractRects(r, parts.slice(0, i)))

/** Patch shown before the item has a room (thumbnail, placing ghost) */
const SAMPLE: Rect[] = [{ x: -0.7, z: 0.05, w: 1.4, d: 1.1 }]

const step = (dt: number) => {
  clock.value += Math.min(dt, 0.1)
}

export function FloorHeat({ v }: { v: Visual }) {
  const at = v.at
  const rooms = useLayout((s) => (at ? (s.layout?.levels.find((l) => l.id === at.level) ?? activeLevel(s))?.rooms : undefined))
  const room = at && rooms ? roomAt(rooms, at.x, at.z) : undefined
  const heats = at ? atWork(v) : true
  const cold = cools(v)
  const g = useMemo(() => bands(at ? (room ? floorOf(rectsOf(room)) : []) : SAMPLE), [at, room])
  useEffect(() => () => g.dispose(), [g])
  const m = useMemo(() => pipeMaterial(cold ? COOL : WARM, v.night ? 0.62 : 0.74), [cold, v.night])
  useEffect(() => () => m.dispose(), [m])
  useAmbient(heats && Boolean(at), true)
  useFrame((_, dt) => {
    if (heats && at) step(dt)
  })
  if (!heats) return null
  const mesh = <mesh geometry={g} material={m} position-y={LIFT} raycast={noHit} renderOrder={1} userData={{ selectionAid: true }} />
  if (!at) return mesh
  return (
    <group rotation-y={-at.rot}>
      <group position={[-at.x, -(at.y ?? 0), -at.z]}>{mesh}</group>
    </group>
  )
}
