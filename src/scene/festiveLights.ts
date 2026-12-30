import * as THREE from 'three'
import { BULBS, type FestiveColor } from '@/model/festive'
import { rng } from './kit/primitives'

/*
 * Strings of lights (scene/Festive.tsx): every bulb is a point the graphics chip draws as a small soft light, a whole string
 * is one draw call. From afar a bulb would be smaller than a pixel and flicker while the camera moves: it never gets smaller
 * than a few pixels, it gets fainter instead.
 */

export type V3 = [number, number, number]
/** A string runs from a to b */
export interface Strand {
  a: V3
  b: V3
}
/** Bulbs of several strings: positions, the way to the next bulb, their place in the row of colors, size (m), how much each twinkles */
export interface Bulbs {
  at: number[]
  next: number[]
  hue: number[]
  size: number[]
  twinkle: number[]
}
export const noBulbs = (): Bulbs => ({ at: [], next: [], hue: [], size: [], twinkle: [] })

const NONE: V3 = [0, 0, 0]
const put = (o: Bulbs, p: V3, hue: number, size: number, twinkle: number, next = NONE) => {
  o.at.push(...p)
  o.next.push(...next)
  o.hue.push(hue)
  o.size.push(size)
  o.twinkle.push(twinkle)
}
const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const length = (s: Strand) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2])

/** Bulbs one after the other along the strings; sag: how far the string hangs through between posts every `span` meters */
export function along(o: Bulbs, strands: Strand[], step: number, size: number, sag = 0, span = 1.2) {
  let k = 0
  for (const s of strands) {
    const l = length(s)
    const n = Math.max(1, Math.round(l / step))
    const bays = Math.max(1, Math.round(l / span))
    const next: V3 = [(s.b[0] - s.a[0]) / n, (s.b[1] - s.a[1]) / n, (s.b[2] - s.a[2]) / n]
    for (let i = 0; i <= n; i++) {
      const t = i / n
      const p = lerp(s.a, s.b, t)
      if (sag) {
        const u = (t * bays) % 1
        p[1] -= sag * 4 * u * (1 - u)
      }
      put(o, p, k++, size, 0.35, next)
    }
  }
  return o
}

/** Curtain of icicles: strings of a few lights of different length hang down side by side */
export function icicles(o: Bulbs, strands: Strand[], size: number) {
  const r = rng(29)
  const HANG = [2, 4, 3, 6, 2, 5, 3, 4]
  let k = 0
  for (const s of strands) {
    const l = length(s)
    const n = Math.max(1, Math.round(l / 0.13))
    for (let i = 0; i <= n; i++) {
      const p = lerp(s.a, s.b, i / n)
      const m = Math.max(1, HANG[k % HANG.length] + Math.round((r() - 0.5) * 2))
      for (let j = 0; j < m; j++) put(o, [p[0], p[1] - j * 0.085, p[2]], k, size * (1 - 0.05 * j), 0.5)
      k++
    }
  }
  return o
}

/** Lights on a plant: the outermost points of its leaves, evenly around and from bottom to top (g: its leaves, k: its scale) */
export function onLeaves(g: THREE.BufferGeometry, k: number, rows: number, around: number): Bulbs {
  const p = g.attributes.position
  let lo = Infinity
  let hi = -Infinity
  for (let i = 0; i < p.count; i++) {
    lo = Math.min(lo, p.getY(i))
    hi = Math.max(hi, p.getY(i))
  }
  const best = new Map<number, { i: number; r: number }>()
  for (let i = 0; i < p.count; i++) {
    const row = Math.min(rows - 1, Math.floor(((p.getY(i) - lo) / (hi - lo)) * rows))
    // Fewer at the narrow top; every second row half a step on
    const n = Math.max(3, Math.round(around * (1 - (0.75 * row) / rows)))
    const a = (Math.atan2(p.getZ(i), p.getX(i)) / (Math.PI * 2) + 1 + (row % 2) / (2 * n)) % 1
    const key = row * 1000 + Math.min(n - 1, Math.floor(a * n))
    const d = Math.hypot(p.getX(i), p.getZ(i))
    if (d > (best.get(key)?.r ?? -1)) best.set(key, { i, r: d })
  }
  const o = noBulbs()
  let n = 0
  for (const { i } of best.values()) put(o, [p.getX(i) * k * 1.02, p.getY(i) * k, p.getZ(i) * k * 1.02], n++, 0.26, 0.6)
  return o
}

const VERT = /* glsl */ `
attribute vec3 color;
attribute vec3 aBulb;
attribute vec3 aNext;
uniform float uTime;
uniform float uPx;
uniform vec2 uFog;
uniform float uPower;
varying vec3 vColor;
varying float vA;
void main() {
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  float d = max( - mv.z, 0.1 );
  float px = aBulb.y * uPx / d;
  float shown = clamp( px, 5.0, 120.0 );
  float faint = min( 1.0, px / 5.0 );
  // Seen along the string the bulbs stand close together: fainter, or they run into a bright line
  vec3 on = mv.xyz + ( modelViewMatrix * vec4( aNext, 0.0 ) ).xyz;
  if ( dot( aNext, aNext ) > 0.0 ) faint *= clamp( length( on.xy / max( - on.z, 0.1 ) - mv.xy / d ) * uPx / 5.0, 0.25, 1.0 );
  // Each at its own pace, and once in a while one sparkles
  float s = sin( uTime * ( 1.3 + aBulb.x * 1.1 ) + aBulb.x * 40.0 );
  float tw = 1.0 - aBulb.z * ( 0.5 - 0.5 * s ) + 0.5 * aBulb.z * pow( max( 0.0, sin( uTime * 0.9 + aBulb.x * 91.0 ) ), 24.0 );
  vA = faint * tw * uPower * ( 1.0 - smoothstep( uFog.x, uFog.y, d ) );
  vColor = color;
  gl_PointSize = shown;
  gl_Position = projectionMatrix * mv;
  // Counts as a little closer, so the gutter or leaf it touches does not cut it in half
  vec4 near = projectionMatrix * vec4( mv.xyz * ( 1.0 - min( 0.08, 0.02 + 0.002 * d ) / d ), 1.0 );
  gl_Position.z = near.z / near.w * gl_Position.w;
}`
const FRAG = /* glsl */ `
varying vec3 vColor;
varying float vA;
void main() {
  float r = length( gl_PointCoord * 2.0 - 1.0 );
  float core = 1.0 - smoothstep( 0.1, 0.34, r );
  float halo = exp( - r * r * 6.0 ) * ( 1.0 - smoothstep( 0.6, 1.0, r ) );
  float a = ( core + halo * 0.4 ) * vA;
  if ( a < 0.004 ) discard;
  gl_FragColor = vec4( mix( vColor, vec3( 1.0 ), core * 0.32 ), a );
  #include <colorspace_fragment>
}`

/** Time of all bulbs, brightness for the time of day; one material for every string */
export const bulbs = { time: { value: 0 }, power: { value: 1 } }
export function bulbMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: { uTime: bulbs.time, uPx: { value: 1000 }, uFog: { value: new THREE.Vector2(1e4, 2e4) }, uPower: { value: 1 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
}

const _c = new THREE.Color()
export function bulbGeometry(b: Bulbs, color: FestiveColor) {
  const n = b.hue.length
  const row = BULBS[color]
  const rgb = new Float32Array(n * 3)
  const own = new Float32Array(n * 3)
  const r = rng(11)
  for (let i = 0; i < n; i++) {
    _c.set(row[b.hue[i] % row.length]).toArray(rgb, i * 3)
    own.set([r(), b.size[i], b.twinkle[i]], i * 3)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.at, 3))
  g.setAttribute('color', new THREE.BufferAttribute(rgb, 3))
  g.setAttribute('aBulb', new THREE.BufferAttribute(own, 3))
  g.setAttribute('aNext', new THREE.Float32BufferAttribute(b.next, 3))
  return g
}

const _v = new THREE.Vector4()
/**
 * Before a string is drawn: how many pixels a meter has in this picture (the screen, a camera of the home), its fog and
 * how far it is lit. fade: of the roof it hangs on.
 */
export function setBulbs(m: THREE.ShaderMaterial, gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, fade: number) {
  gl.getCurrentViewport(_v)
  m.uniforms.uPx.value = _v.w * camera.projectionMatrix.elements[5] * 0.5
  const fog = scene.fog instanceof THREE.Fog ? scene.fog : null
  m.uniforms.uFog.value.set(fog?.near ?? 1e4, fog?.far ?? 2e4)
  m.uniforms.uPower.value = bulbs.power.value * fade
  m.uniformsNeedUpdate = true
}
