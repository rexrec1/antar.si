import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useAmbient, useLitMaterial } from './effects'
import { bladeLeaves, leafCloud, type LeafSpec, Leaves, limbs } from './foliage'
import { clearGlass } from './glass'
import { C } from './palette'
import { Ball, Box, Cyl, lathe, mat, Shape } from './primitives'
import { rockShape } from './street'
import { patched, SURFACE_GLSL, surfaceTime } from './surface'
import type { Visual } from './visual'
import { filmMaterial, WATER_GLSL, waterTile } from './water'

/*
 * Aquarium and fishbowl: light falls through the waves onto the sand and in shafts onto the background, plants stir, the
 * fish beat their tails and come up when they are fed. Its lamp lights all of it. Half of the ambient frame rate is enough.
 */

type P = { v: Visual }
type V3 = [number, number, number]

/** How long (s) the fish stay at the surface eating after feeding */
const FEED_SECONDS = 9

/* ---------- fish ---------- */

interface FishLook {
  /** Height and thickness of the body, by its length */
  high: number
  thick: number
  /** Height of the tail and of the fins above and below */
  tail: number
  fins: [number, number]
  back: string
  belly: string
  fin: string
  /** Its marks: color at t along the body (0: nose, 1: tail) and h (-1: belly, 1: back), or nothing */
  mark?: (t: number, h: number) => string | null
}

const FISH = {
  clown: { high: 0.4, thick: 0.2, tail: 0.3, fins: [0.13, 0.12], back: '#f07a1c', belly: '#ffa24a', fin: '#f58a2c', mark: (t) => (Math.abs(t - 0.3) < 0.055 || Math.abs(t - 0.62) < 0.05 || t > 0.95 ? '#fbf7ef' : null) },
  neon: { high: 0.25, thick: 0.13, tail: 0.24, fins: [0.09, 0.07], back: '#3b4a4f', belly: '#dfe6e4', fin: '#c9d6d8', mark: (t, h) => (h > 0.02 && h < 0.5 ? '#27b7f2' : t > 0.45 && h <= 0.02 ? '#e23a35' : null) },
  angel: { high: 0.74, thick: 0.15, tail: 0.34, fins: [0.42, 0.42], back: '#d9d7c4', belly: '#f3f1e6', fin: '#c8c3a6', mark: (t) => ([0.16, 0.42, 0.72].some((k) => Math.abs(t - k) < 0.04) ? '#3a3a38' : null) },
  gold: { high: 0.46, thick: 0.28, tail: 0.5, fins: [0.2, 0.12], back: '#ee6a1b', belly: '#ffc06b', fin: '#ff9a4a' },
  lemon: { high: 0.36, thick: 0.18, tail: 0.32, fins: [0.14, 0.12], back: '#efc02a', belly: '#fbe58a', fin: '#f6d04c' },
} satisfies Record<string, FishLook>
type FishKind = keyof typeof FISH

const fishes = new Map<FishKind, THREE.BufferGeometry>()
/** A fish of length 1, its nose at +x: one mesh with vertex colors */
function fishGeometry(kind: FishKind) {
  const known = fishes.get(kind)
  if (known) return known
  const f: FishLook = FISH[kind]
  const pos: number[] = []
  const col: number[] = []
  const idx: number[] = []
  const c = new THREE.Color()
  const d = new THREE.Color()
  const point = (x: number, y: number, z: number, color: THREE.Color) => {
    pos.push(x, y, z)
    col.push(color.r, color.g, color.b)
    return pos.length / 3 - 1
  }
  // The body: rings that swell and thin out to the root of the tail
  const N = 16
  const M = 14
  const BODY = 0.78
  for (let i = 0; i <= N; i++) {
    const t = i / N
    const swell = Math.sin(Math.PI * Math.min(1, t ** 0.62 * 0.93)) ** 0.8 * (1 - 0.2 * t) + 0.09 * t
    for (let k = 0; k <= M; k++) {
      const a = (k / M) * Math.PI * 2
      const h = Math.cos(a)
      c.set(f.belly).lerp(d.set(f.back), THREE.MathUtils.smoothstep(h, -0.5, 0.6))
      const m = f.mark?.(t, h)
      if (m) c.lerp(d.set(m), 0.92)
      point(0.5 - t * BODY, (h * f.high * swell) / 2, (Math.sin(a) * f.thick * swell) / 2, c)
    }
  }
  for (let i = 0; i < N; i++)
    for (let k = 0; k < M; k++) {
      const a = i * (M + 1) + k
      idx.push(a, a + M + 1, a + 1, a + 1, a + M + 1, a + M + 2)
    }
  // Fins: thin fans, darker at their root
  const fan = (root: V3[], tip: V3[]) => {
    const at = pos.length / 3
    root.forEach((q, i) => {
      point(...q, c.set(f.fin).multiplyScalar(0.8))
      point(...tip[i], d.set(f.fin).lerp(c.set('#ffffff'), 0.15))
    })
    for (let i = 0; i < root.length - 1; i++) idx.push(at + i * 2, at + i * 2 + 1, at + i * 2 + 2, at + i * 2 + 2, at + i * 2 + 1, at + i * 2 + 3)
  }
  const T = f.tail / 2
  fan(
    [-1, -0.5, 0, 0.5, 1].map((k): V3 => [0.5 - BODY + 0.02, k * 0.035, 0]),
    [-1, -0.55, 0, 0.55, 1].map((k): V3 => [-0.5 + 0.1 * (1 - Math.abs(k)), k * T, 0]),
  )
  const along = (from: number, to: number, side: 1 | -1, high: number) => {
    const ts = [0, 0.25, 0.5, 0.75, 1]
    const edge = (t: number) => (Math.sin(Math.PI * Math.min(1, t ** 0.62 * 0.93)) ** 0.8 * (1 - 0.2 * t) + 0.09 * t) * f.high * 0.48
    fan(
      ts.map((k): V3 => [0.5 - (from + (to - from) * k) * BODY, side * edge(from + (to - from) * k), 0]),
      ts.map((k): V3 => [0.5 - (from + (to - from) * k) * BODY - 0.06 - 0.05 * k, side * (edge(from + (to - from) * k) + high * Math.sin(Math.PI * (0.16 + 0.8 * k)) ** 0.7), 0]),
    )
  }
  along(0.3, 0.82, 1, f.fins[0])
  along(0.5, 0.84, -1, f.fins[1])
  for (const s of [-1, 1])
    fan(
      [0, 1].map((k): V3 => [0.2 - k * 0.03, -0.02 - k * 0.05 * f.high, s * f.thick * 0.44]),
      [0, 1].map((k): V3 => [0.09 - k * 0.02, -0.05 - k * 0.14, s * (f.thick * 0.5 + 0.09)]),
    )
  // Eyes
  for (const s of [-1, 1])
    for (const [r, color, out] of [
      [0.034, '#f4f2ea', 0.36],
      [0.021, '#111315', 0.4],
    ] as const) {
      const e = new THREE.CircleGeometry(r, 10)
      const at = pos.length / 3
      const p = e.attributes.position
      c.set(color)
      for (let i = 0; i < p.count; i++) point(0.375 + p.getX(i), 0.05 * f.high + 0.02 + p.getY(i), s * (f.thick * out + (r < 0.03 ? 0.006 : 0)), c)
      for (const i of e.index!.array) idx.push(at + i)
      e.dispose()
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  fishes.set(kind, g)
  return g
}

/** One material for all fish: the body bends from side to side, the more the closer to the tail */
const fishMaterial = (() => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, side: THREE.DoubleSide })
  m.onBeforeCompile = (shader, renderer) => {
    THREE.MeshStandardMaterial.prototype.onBeforeCompile.call(m, shader, renderer)
    shader.uniforms.sfTime = surfaceTime
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float sfTime;').replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
  float reach = max( 0.3 - position.x, 0.0 );
  transformed.z += 0.26 * reach * reach * sin( sfTime * 8.0 + position.x * 5.0 + modelMatrix[ 3 ].x * 9.0 + modelMatrix[ 0 ].y );`,
    )
  }
  m.customProgramCacheKey = () => 'fish'
  return m
})()

const Fish = ({ kind, size }: { kind: FishKind; size: number }) => <mesh geometry={fishGeometry(kind)} material={fishMaterial} scale={size} />

/* ---------- light in the water ---------- */

/** Sand (and gravel) on which the light plays; lamp: how bright the light above it is (0-1) */
function sandMaterial(color: string, scale: number) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.95 })
  patched(m, 'aqua-sand', (f) =>
    f
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\n${SURFACE_GLSL}${WATER_GLSL}uniform float aqSize;`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  {
    vec2 p = vHsWorld.xz;
    float px = wtPixel( dFdx( p ), dFdy( p ) );
    diffuseColor.rgb *= 1.0 + 0.3 * ( sfNoise( p * 420.0 ) - 0.5 ) * sfFade( 420.0, px );
    diffuseColor.rgb *= 0.55 + 0.5 * wtNet( p, wtTime, aqSize );
  }`,
      ),
  )
  const compile = m.onBeforeCompile
  m.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer)
    Object.assign(shader.uniforms, { wtTile: { value: waterTile() }, wtTime: surfaceTime, aqSize: { value: scale } })
  }
  return m
}

/** Deep blue behind the plants, with shafts of light from above; uv 0..1 */
function backMaterial(glow: { value: number }) {
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 })
  m.onBeforeCompile = (shader, renderer) => {
    THREE.MeshStandardMaterial.prototype.onBeforeCompile.call(m, shader, renderer)
    Object.assign(shader.uniforms, { wtTile: { value: waterTile() }, wtTime: surfaceTime, aqGlow: glow })
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vBack;').replace('#include <begin_vertex>', '#include <begin_vertex>\n  vBack = uv;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBack;\nuniform sampler2D wtTile;\nuniform float wtTime;\nuniform float aqGlow;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
  {
    vec2 q = vBack;
    vec3 c = mix( vec3( 0.008, 0.045, 0.075 ), vec3( 0.05, 0.27, 0.36 ), q.y * q.y );
    float a = texture2D( wtTile, vec2( ( q.x + ( 1.0 - q.y ) * 0.16 ) * 0.75 + wtTime * 0.004, wtTime * 0.011 ), 1.5 ).b;
    float b = texture2D( wtTile, vec2( ( q.x + ( 1.0 - q.y ) * 0.1 ) * 1.1 - wtTime * 0.006, 0.5 + wtTime * 0.008 ), 1.5 ).b;
    float shaft = min( a, b ) * 5.0 * q.y;
    diffuseColor.rgb = c;
    totalEmissiveRadiance += aqGlow * ( c * 1.1 + vec3( 0.16, 0.42, 0.48 ) * shaft * shaft );
  }`,
      )
  }
  m.customProgramCacheKey = () => 'aqua-back'
  return m
}

/** Light of the lamp in the water, faint by day */
const lampOf = (v: Visual) => (v.on ? (v.night ? 1 : 0.65) * Math.max(0.35, v.domain === 'light' ? v.level : 1) : 0)

const glass = clearGlass('#eaf6fa', 0.05, 0.62)
/** What the water itself takes away of what stands behind it */
const body = clearGlass('#1f7f95', 0.12, 0.42, true)

/** Whether the fish are being fed, and for how long already */
const feedingOf = (fedAt: number) => {
  const since = (Date.now() - fedAt) / 1000
  return { since, feeding: fedAt > 0 && since >= 0 && since < FEED_SECONDS }
}

/* ---------- fishbowl ---------- */

const BOWL_R = 0.13
const BOWL_Y = 0.14
const BOWL_WATER = BOWL_Y + 0.05
const GRAVEL = BOWL_Y - BOWL_R + 0.034
const BOWL_FISH: { kind: FishKind; speed: number; phase: number; size: number }[] = [
  { kind: 'gold', speed: 0.9, phase: 0, size: 0.075 },
  { kind: 'lemon', speed: 0.7, phase: 2.6, size: 0.056 },
]
/** Points of a ball's profile from height a to height b, seen from its center */
const arc = (r: number, a: number, b: number, n = 18): [number, number][] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const y = a + ((b - a) * i) / n
    return [Math.sqrt(Math.max(0, r * r - y * y)), y]
  })
const PEBBLES = ['#c9b89a', '#9aa7a5', '#e6dccb', '#7f8f92', '#d98f5f']

/** Small round fishbowl for a desk: an open glass bowl with water, gravel, a plant and two fish that come up when fed. */
export function Fishbowl({ v }: P) {
  const fish = useRef<(THREE.Group | null)[]>([])
  const food = useRef<THREE.Group>(null)
  const fedAt = v.opts.fedAt ? Date.parse(v.opts.fedAt) : 0
  useAmbient(true, true)
  const made = useMemo(() => ({ film: filmMaterial({ tint: '#a9d9e4', size: 0.07, wave: 0.06, net: 0.5, thick: 0.18 }), sand: sandMaterial('#cdbb9c', 0.07) }), [])
  useEffect(
    () => () => {
      made.film.dispose()
      made.sand.dispose()
    },
    [made],
  )
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const { since, feeding } = feedingOf(fedAt)
    if (food.current) {
      food.current.visible = feeding
      if (feeding)
        food.current.children.forEach((c, i) => {
          const sink = Math.min(1, since * (0.03 + (i % 3) * 0.008))
          c.position.set(-0.03 + (i % 3) * 0.03, BOWL_WATER - sink * 0.12, -0.02 + (i % 2) * 0.04)
        })
    }
    BOWL_FISH.forEach((f, i) => {
      const g = fish.current[i]
      if (!g) return
      const a = t * f.speed + f.phase
      const r = feeding ? 0.025 : 0.06
      const y = feeding ? BOWL_WATER - 0.025 : BOWL_Y - 0.012 + Math.sin(a * 0.7) * 0.025
      g.position.set(Math.cos(a) * r, y, Math.sin(a) * r)
      g.rotation.y = -a - Math.PI / 2
    })
  })
  const surface = Math.sqrt((BOWL_R - 0.004) ** 2 - (BOWL_WATER - BOWL_Y) ** 2)
  return (
    <group>
      <Cyl r={0.07} rTop={0.06} h={0.012} position={[0, 0.006, 0]} color={C.ink} segments={32} />
      {/* gravel, following the glass */}
      <Shape g={lathe('bowl-gravel', [...arc(BOWL_R - 0.004, 0.006 - BOWL_R, GRAVEL - BOWL_Y, 8), [0, GRAVEL - BOWL_Y + 0.004]], 36)} material={made.sand} position={[0, BOWL_Y, 0]} shadow={false} />
      {PEBBLES.flatMap((c, k) => [0, 1, 2].map((i) => <Ball key={`${k}${i}`} r={0.0075} scale={[1.2, 0.7, 1]} position={[Math.cos(k * 1.26 + i * 2.1) * (0.02 + i * 0.018), GRAVEL + 0.004, Math.sin(k * 1.26 + i * 2.1) * (0.02 + i * 0.018)]} color={c} detail={1} shadow={false} />))}
      <Leaves
        g={bladeLeaves('fishbowl', (r) => Array.from({ length: 11 }, (_, i): LeafSpec => ({ at: [0.045 + (r() - 0.5) * 0.02, GRAVEL, -0.035 + (r() - 0.5) * 0.02], yaw: i * 2.4, pitch: 1.35 + r() * 0.15, l: 0.06 + r() * 0.05, w: 0.008, bend: 0.5 * r(), color: '#2f7a46', tip: '#79c05b', fold: 0.1, rows: 5 })))}
        shadow={false}
      />
      {BOWL_FISH.map((f, i) => (
        <group
          key={i}
          ref={(g) => {
            fish.current[i] = g
          }}
        >
          <Fish kind={f.kind} size={f.size} />
        </group>
      ))}
      <group ref={food} visible={false}>
        {Array.from({ length: 6 }, (_, i) => (
          <Ball key={i} r={0.004} color={C.kraftDark} detail={0} shadow={false} />
        ))}
      </group>
      <Shape g={lathe('bowl-water', arc(BOWL_R - 0.004, GRAVEL - BOWL_Y, BOWL_WATER - BOWL_Y), 40)} material={body} position={[0, BOWL_Y, 0]} renderOrder={3} shadow={false} />
      <mesh position={[0, BOWL_WATER, 0]} material={made.film} geometry={round(surface)} renderOrder={4} />
      {/* the glass is open on top, with a rim */}
      <Shape g={lathe('bowl-glass', [...arc(BOWL_R, 0.004 - BOWL_R, 0.106), [0.084, 0.109], [0.086, 0.112], [0.081, 0.113], [0.074, 0.108]], 44)} material={glass} position={[0, BOWL_Y, 0]} renderOrder={5} shadow={false} />
    </group>
  )
}

const flats = new Map<string, THREE.BufferGeometry>()
const flat = (key: string, make: () => THREE.BufferGeometry) => {
  let g = flats.get(key)
  if (!g) flats.set(key, (g = make()))
  return g
}
/** The four sides of a box, open above and below */
const walls = (w: number, h: number, d: number) =>
  flat(`walls${w},${h},${d}`, () => {
    const g = new THREE.BoxGeometry(w, h, d)
    const i = [...g.index!.array]
    g.setIndex([...i.slice(0, 12), ...i.slice(24)])
    return g
  })
const round = (r: number) => flat(`r${r.toFixed(4)}`, () => new THREE.CircleGeometry(r, 40).rotateX(-Math.PI / 2))

/* ---------- aquarium ---------- */

const TANK = { w: 0.96, d: 0.38, y0: 0.72, h: 0.46 }
const WATER_TOP = TANK.y0 + TANK.h - 0.05
const SAND = TANK.y0 + 0.055
const SCHOOL: { kind: FishKind; speed: number; phase: number; size: number; y: number }[] = [
  { kind: 'clown', speed: 0.55, phase: 0, size: 0.095, y: 0 },
  { kind: 'clown', speed: 0.5, phase: 1.1, size: 0.08, y: -0.02 },
  { kind: 'lemon', speed: 0.42, phase: 1.9, size: 0.08, y: 0.03 },
  { kind: 'angel', speed: 0.3, phase: 3.4, size: 0.105, y: 0.02 },
  // A school of neons
  { kind: 'neon', speed: 0.6, phase: 4.6, size: 0.05, y: 0.05 },
  { kind: 'neon', speed: 0.6, phase: 4.78, size: 0.046, y: 0.03 },
  { kind: 'neon', speed: 0.6, phase: 4.92, size: 0.05, y: 0.07 },
  { kind: 'neon', speed: 0.6, phase: 5.08, size: 0.044, y: 0.045 },
]

/** Leaves that would come through the glass or out of the water lie against it */
const inside = (g: THREE.BufferGeometry) => {
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) p.setXYZ(i, THREE.MathUtils.clamp(p.getX(i), 0.02 - TANK.w / 2, TANK.w / 2 - 0.02), Math.min(p.getY(i), WATER_TOP - 0.006), THREE.MathUtils.clamp(p.getZ(i), 0.02 - TANK.d / 2, TANK.d / 2 - 0.02))
  return g
}
/** Long leaves that reach for the surface on the left, broad ones, a red bush, grass in front */
const tall = () => flat('aqua-tall', () => inside(tallLeaves()))
const tallLeaves = () =>
  bladeLeaves('aqua-tall', (r) => [
    ...Array.from({ length: 22 }, (_, i): LeafSpec => ({ at: [-0.37 + (r() - 0.5) * 0.14, SAND, -0.11 + (r() - 0.5) * 0.08], yaw: r() * 6.3, pitch: 1.42 + r() * 0.12, l: 0.2 + r() * 0.17, w: 0.011, bend: 0.25 + r() * 0.5, color: i % 3 ? '#2d7d3c' : '#3f8f3f', tip: '#8fcf5a', fold: 0.08, rows: 8 })),
    ...Array.from({ length: 12 }, (_, i): LeafSpec => ({ at: [0.4 + (r() - 0.5) * 0.06, SAND, -0.1 + (r() - 0.5) * 0.06], yaw: i * 2.4, pitch: 1.2 + r() * 0.3, l: 0.13 + r() * 0.12, w: 0.024, bend: 0.5 + r() * 0.5, color: '#256b41', tip: '#5fae5a', stalk: 0.03 + r() * 0.05, rows: 6 })),
    ...Array.from({ length: 80 }, (): LeafSpec => ({ at: [-0.43 + r() * 0.5, SAND - 0.002, 0.06 + r() * 0.11], yaw: r() * 6.3, pitch: 1.1 + r() * 0.4, l: 0.022 + r() * 0.022, w: 0.004, bend: 0.4, color: '#4b9a3d', tip: '#a5d86a', fold: 0.05, rows: 3 })),
  ])
const red = () =>
  leafCloud(
    'aqua-red',
    [
      [0.02, SAND + 0.05, -0.12, 0.045, 1.2],
      [0.07, SAND + 0.09, -0.11, 0.045, 1.3],
      [-0.03, SAND + 0.11, -0.12, 0.04, 1.3],
    ],
    { n: 260, size: 0.021, colors: ['#a8323c', '#c75045', '#8e2a44', '#d9774f'] },
  )
const wood = () =>
  limbs('aqua-wood', [
    { pts: [[0.02, SAND - 0.01, 0.03], [0.12, SAND + 0.07, 0], [0.24, SAND + 0.1, -0.05], [0.33, SAND + 0.2, -0.07]], r: [0.022, 0.006] },
    { pts: [[0.14, SAND + 0.075, -0.005], [0.2, SAND + 0.15, 0.03], [0.21, SAND + 0.23, 0.02]], r: [0.012, 0.004] },
  ])

/** Bubbles that rise from the air stone: moved in the vertex shader, nothing is sent while they do */
const bubbles = () =>
  flat('bubbles', () => {
    const base = new THREE.IcosahedronGeometry(1, 1)
    const n = base.attributes.position.count
    const N = 18
    const pos = new Float32Array(N * n * 3)
    const nor = new Float32Array(N * n * 3)
    const at = new Float32Array(N * n * 3)
    for (let k = 0; k < N; k++)
      for (let i = 0; i < n; i++) {
        const p = [base.attributes.position.getX(i), base.attributes.position.getY(i), base.attributes.position.getZ(i)]
        const r = 0.0022 + 0.0022 * ((k * 0.37) % 1)
        pos.set(p.map((x) => x * r), (k * n + i) * 3)
        nor.set(p, (k * n + i) * 3)
        at.set([(k * 0.618) % 1, (k * 2.4) % 6.28, 0.8 + 0.4 * ((k * 0.71) % 1)], (k * n + i) * 3)
      }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
    g.setAttribute('aBubble', new THREE.BufferAttribute(at, 3))
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.18, 0), 0.25)
    base.dispose()
    return g
  })
const bubbleMaterial = (() => {
  const m = new THREE.MeshStandardMaterial({ color: '#e9fbff', roughness: 0.1, transparent: true, opacity: 0.55, depthWrite: false })
  m.onBeforeCompile = (shader, renderer) => {
    THREE.MeshStandardMaterial.prototype.onBeforeCompile.call(m, shader, renderer)
    shader.uniforms.sfTime = surfaceTime
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float sfTime;\nattribute vec3 aBubble;').replace(
      '#include <begin_vertex>',
      `float up = fract( aBubble.x + sfTime * 0.32 * aBubble.z );
  vec3 transformed = position * ( 0.7 + 0.6 * up );
  transformed += vec3( sin( up * 9.0 + aBubble.y ) * 0.006 * up, up * ${(WATER_TOP - SAND).toFixed(3)}, cos( up * 7.0 + aBubble.y ) * 0.006 * up );`,
    )
  }
  m.customProgramCacheKey = () => 'bubble'
  return m
})()

/**
 * Aquarium: a glass tank on a cabinet. When fed (item.fedAt) food flakes sink from the surface and the fish rush to them.
 * If the main entity is a light or switch it is the aquarium's lamp.
 */
export function Aquarium({ v }: P) {
  const fish = useRef<(THREE.Group | null)[]>([])
  const food = useRef<THREE.Group>(null)
  const fedAt = v.opts.fedAt ? Date.parse(v.opts.fedAt) : 0
  useAmbient(true, true)
  const glow = useMemo(() => ({ value: 0 }), [])
  const made = useMemo(() => ({ film: filmMaterial({ tint: '#8fd0dc', size: 0.16, wave: 0.07, net: 0.45, thick: 0.16 }), sand: sandMaterial('#dcc9a0', 0.16), back: backMaterial(glow) }), [glow])
  useEffect(() => () => Object.values(made).forEach((m) => m.dispose()), [made])
  const lamp = useLitMaterial(C.steel, v.on, '#dff3ff', 0.9, 1.4)
  const light = lampOf(v)

  useFrame(({ clock }) => {
    setGlow(glow, light)
    const t = clock.elapsedTime
    const { since, feeding } = feedingOf(fedAt)
    // Food flakes sink slowly from the surface
    if (food.current) {
      food.current.visible = feeding
      if (feeding)
        food.current.children.forEach((c, i) => {
          const sink = Math.min(1, (since * (0.25 + (i % 3) * 0.05)) / TANK.h)
          c.position.set(-0.1 + (i % 4) * 0.06, WATER_TOP - sink * (TANK.h - 0.12), -0.04 + (i % 3) * 0.04)
          c.visible = since < FEED_SECONDS - (i % 3)
        })
    }
    SCHOOL.forEach((f, i) => {
      const g = fish.current[i]
      if (!g) return
      const s = f.speed
      // Free swimming: a drifting Lissajous path inside the tank
      let x = Math.sin(t * s + f.phase) * (TANK.w / 2 - 0.1)
      let y = TANK.y0 + 0.22 + f.y + Math.sin(t * s * 0.6 + f.phase * 2) * 0.09
      let z = Math.cos(t * s * 0.8 + f.phase) * (TANK.d / 2 - 0.09)
      let dx = Math.cos(t * s + f.phase) * s
      let dz = -Math.sin(t * s * 0.8 + f.phase) * s * 0.8
      if (feeding) {
        // Rush to the food: small circles around it near the surface
        const k = Math.min(1, since / 1.5)
        x += (-0.03 + Math.cos(t * 2 + i) * 0.08 - x) * k
        y += (WATER_TOP - 0.06 - (i % 2) * 0.04 - y) * k
        z += (Math.sin(t * 2 + i) * 0.06 - z) * k
        dx = -Math.sin(t * 2 + i)
        dz = Math.cos(t * 2 + i)
      }
      g.position.set(x, y, z)
      g.rotation.y = Math.atan2(-dz, dx)
    })
  })

  const cabinet = v.opts.body ?? C.white
  const inner = { w: TANK.w - 0.016, d: TANK.d - 0.016, h: WATER_TOP - TANK.y0 }
  return (
    <group>
      {/* cabinet */}
      <Box size={[1, 0.7, 0.42]} position={[0, 0.35, 0]} color={cabinet} radius={0.015} />
      <Box size={[0.46, 0.6, 0.01]} position={[-0.24, 0.36, 0.212]} color={cabinet} shadow={false} />
      <Box size={[0.46, 0.6, 0.01]} position={[0.24, 0.36, 0.212]} color={cabinet} shadow={false} />
      <Box size={[0.012, 0.12, 0.02]} position={[-0.03, 0.4, 0.225]} color={C.steel} shadow={false} />
      <Box size={[0.012, 0.12, 0.02]} position={[0.03, 0.4, 0.225]} color={C.steel} shadow={false} />
      {/* tank: bottom, an open frame on top (the water is visible from above) with a slim lamp at the back, corner posts */}
      <Box size={[TANK.w + 0.02, 0.02, TANK.d + 0.02]} position={[0, TANK.y0 + 0.01, 0]} color={C.ink} />
      {[-1, 1].map((s) => (
        <group key={s}>
          <Box size={[TANK.w + 0.02, 0.018, 0.016]} position={[0, TANK.y0 + TANK.h, (s * TANK.d) / 2]} color={C.ink} shadow={false} />
          <Box size={[0.016, 0.018, TANK.d + 0.016]} position={[(s * TANK.w) / 2, TANK.y0 + TANK.h, 0]} color={C.ink} shadow={false} />
          <Box size={[0.01, TANK.h, 0.01]} position={[(s * TANK.w) / 2, TANK.y0 + TANK.h / 2, TANK.d / 2]} color={C.ink} shadow={false} />
        </group>
      ))}
      <Box size={[TANK.w - 0.08, 0.02, 0.06]} position={[0, TANK.y0 + TANK.h + 0.014, -TANK.d / 2 + 0.05]} color={C.ink} shadow={false} radius={0.006} />
      <Box size={[TANK.w - 0.12, 0.004, 0.045]} position={[0, TANK.y0 + TANK.h + 0.002, -TANK.d / 2 + 0.05]} material={lamp} shadow={false} />
      {/* background film, sand, wood, stones, plants */}
      <mesh position={[0, TANK.y0 + TANK.h / 2, -TANK.d / 2 + 0.004]} material={made.back} geometry={flat('aqua-back', () => new THREE.PlaneGeometry(TANK.w - 0.01, TANK.h - 0.02))} />
      <Box size={[inner.w, 0.035, inner.d]} position={[0, SAND - 0.0175, 0]} material={made.sand} shadow={false} />
      <Shape g={wood()} color="#6b4c36" shadow={false} />
      <Shape g={rockShape(5)} position={[-0.15, SAND + 0.02, -0.04]} scale={[0.075, 0.055, 0.06]} material={mat('#7e807c', { roughness: 0.95, finish: 'stone' })} shadow={false} />
      <Shape g={rockShape(6)} position={[-0.075, SAND + 0.01, 0.02]} scale={[0.04, 0.03, 0.035]} material={mat('#96958d', { roughness: 0.95, finish: 'stone' })} shadow={false} />
      <Shape g={rockShape(7)} position={[0.32, SAND + 0.012, 0.09]} scale={[0.05, 0.034, 0.04]} material={mat('#8a8a84', { roughness: 0.95, finish: 'stone' })} shadow={false} />
      <Leaves g={tall()} shadow={false} />
      <Leaves g={red()} shadow={false} />
      <mesh position={[0.27, SAND, 0.05]} geometry={bubbles()} material={bubbleMaterial} renderOrder={3} raycast={() => null} userData={{ selectionAid: true }} />
      {SCHOOL.map((f, i) => (
        <group
          key={i}
          ref={(g) => {
            fish.current[i] = g
          }}
        >
          <Fish kind={f.kind} size={f.size} />
        </group>
      ))}
      <group ref={food} visible={false}>
        {Array.from({ length: 9 }, (_, i) => (
          <Ball key={i} r={0.006} color={C.kraftDark} detail={0} shadow={false} />
        ))}
      </group>
      <mesh position={[0, TANK.y0 + inner.h / 2, 0]} material={body} geometry={walls(inner.w, inner.h, inner.d)} renderOrder={4} />
      <mesh position={[0, WATER_TOP + 0.001, 0]} material={made.film} geometry={flat('aqua-top', () => new THREE.PlaneGeometry(inner.w, inner.d).rotateX(-Math.PI / 2))} renderOrder={5} />
      <mesh position={[0, TANK.y0 + TANK.h / 2, 0]} material={glass} geometry={walls(TANK.w, TANK.h, TANK.d)} renderOrder={6} />
    </group>
  )
}

const setGlow = (glow: { value: number }, to: number) => {
  glow.value = to
}
