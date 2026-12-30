import { type RootState, useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { play } from '@/audio/engine'
import { panelSpace, isWide } from '@/ui/panelState'
import { useView } from './camera'
import { lessMotion } from './frame'
import { rng } from './kit/primitives'
import { AHEAD_GLSL } from './kit/surface'
import { useSeason } from './useFestive'
import { useWeak } from './useWeak'
import { weatherLight } from './weatherState'

/*
 * Fireworks at the turn of the year (ui/yearEnd.ts starts them; a rehearsal at any time). Rockets climb from behind the house
 * and burst where the picture is free, whatever the camera looks at; the first one writes the new year into the sky. All
 * stars are points moved on the graphics chip: one draw call for every burst that is up, one for the year. Each burst
 * lights up the roofs and the ground for a moment (weatherState.ts > flare) and is heard a little later.
 */

const SLOTS = 14
/** Points of a star's trail */
const TRAIL = 8
/** Drag of the stars (1/s): fast at first, then they hang in the air */
const DRAG = 2.4
/** Kinds: round, ring with a core, falling gold, thick arms, crackling, the year */
const KIND = { ball: 0, ring: 1, willow: 2, palm: 3, crackle: 4, year: 5 } as const
type Kind = keyof typeof KIND
const LIFE: Record<Kind, number> = { ball: 2.1, ring: 1.9, willow: 3.4, palm: 2.5, crackle: 2.4, year: 5.2 }

const VERT = /* glsl */ `
attribute vec4 aStar;
attribute vec4 iAt;
attribute vec4 iFrom;
attribute vec3 iColor;
attribute vec3 iColor2;
attribute vec4 iForm;
uniform float uTime;
uniform float uPx;
varying vec3 vColor;
varying float vA;
varying float vSoft;
mat3 turn( float a, float b ) {
  float ca = cos( a ), sa = sin( a ), cb = cos( b ), sb = sin( b );
  return mat3( ca, 0.0, - sa, sa * sb, cb, ca * sb, sa * cb, - sb, ca * cb );
}
void main() {
  // aStar: place in the trail (0 the star itself), three random numbers; iForm: radius, life, kind, seed
  float t = uTime - iAt.w;
  float rise = iFrom.w;
  float R = iForm.x;
  float life = iForm.y;
  float kind = iForm.z;
  vec3 p = iAt.xyz;
  vec2 flat2 = vec2( 0.0 );
  vA = 0.0;
  vSoft = 0.0;
  vColor = iColor;
  float size = 0.0;
  float small = 1.0;
  if ( aStar.x < 0.0 ) {
    // The flash of the burst
    if ( t >= rise && t < rise + 0.7 ) {
      vSoft = 1.0;
      vA = 0.5 * exp( - 6.5 * ( t - rise ) ) * ( kind > 4.5 ? 0.4 : 1.0 );
      vColor = mix( vec3( 1.0, 0.96, 0.88 ), iColor, 0.55 );
      size = R * 2.1;
    }
  } else if ( t > 0.0 && t < rise + 0.25 ) {
    // The rocket: a few of the points are its trail of sparks
    if ( aStar.y < 0.12 ) {
      float back = aStar.y / 0.12;
      float u = clamp( ( t - back * 0.42 ) / rise, 0.0, 1.0 );
      u = 1.0 - ( 1.0 - u ) * ( 1.0 - u );
      p = mix( iFrom.xyz, iAt.xyz, u );
      p += ( vec3( aStar.z, aStar.w, fract( aStar.z * 7.0 ) ) - 0.5 ) * back * R * 0.09;
      p.y -= back * back * R * 0.08;
      float out1 = 1.0 - smoothstep( rise - 0.05, rise + 0.25, t );
      vA = ( 1.0 - back ) * 0.9 * out1 * step( 0.02, u );
      vColor = mix( vec3( 1.0, 0.86, 0.6 ), vec3( 1.0, 0.45, 0.12 ), back );
      size = R * 0.045 * ( 1.0 - 0.5 * back );
    }
  } else if ( t >= rise ) {
    bool arms = kind > 2.5 && kind < 3.5;
    float trail = arms ? 0.8 : kind > 1.5 && kind < 2.5 ? 0.62 : kind > 4.5 ? 0.1 : 0.3;
    // The stars of an arm fill the gaps of each other's trails
    float back = arms ? min( 1.0, aStar.x + aStar.y * 0.125 ) : aStar.x;
    float s = t - rise - back * trail;
    float u = ( t - rise ) / life;
    if ( s > 0.0 && u < 1.0 ) {
      vec3 dir = position;
      float reach = 0.92 + 0.14 * aStar.y;
      if ( kind > 0.5 && kind < 1.5 ) {
        // A ring around a small ball of the second color
        if ( aStar.y < 0.72 ) {
          dir = normalize( vec3( dir.x, dir.y * 0.05, dir.z ) + 1e-4 );
          reach = 1.0;
        } else {
          reach = 0.42;
          vColor = iColor2;
        }
        dir = turn( iForm.w * 6.28, 0.5 + iForm.w ) * dir;
      } else if ( arms ) {
        // Few thick arms
        float n = floor( aStar.z * 13.0 );
        float a = n / 13.0 * 6.2832 * 2.0 + iForm.w * 6.0;
        float up = fract( n * 0.618 ) * 1.5 - 0.35;
        dir = normalize( vec3( cos( a ), up, sin( a ) ) + position * 0.07 );
        reach = 1.0;
      }
      float k = 1.0 - exp( - ${DRAG.toFixed(1)} * s );
      if ( kind > 4.5 ) {
        // The year: every star flies to its place, hangs there and sinks away; its digits always face the camera
        flat2 = position.xy * R * ( 1.0 - exp( - 3.4 * s ) );
        p += ( vec3( aStar.y, aStar.z, aStar.w ) - 0.5 ) * R * ( 0.02 + 0.22 * smoothstep( 0.62, 1.0, u ) );
        p.y -= R * 0.35 * pow( max( 0.0, u - 0.62 ), 2.0 ) * 4.0;
        vA = ( 1.0 - smoothstep( 0.66, 1.0, u ) ) * ( 0.75 + 0.25 * sin( uTime * 17.0 + aStar.y * 60.0 ) );
      } else {
        p += dir * R * reach * k;
        p.y -= R * ( kind > 1.5 && kind < 3.5 ? 0.13 : 0.055 ) * s * s;
        vA = pow( 1.0 - u, 0.8 );
        // Some switch to the second color on their way
        if ( kind < 0.5 && aStar.w > 0.55 ) vColor = mix( iColor, iColor2, smoothstep( 0.25, 0.45, u ) );
        if ( kind > 3.5 || u > 0.72 ) {
          // Crackling, and the last glimmer of every burst: single stars flash up, without a trail
          float f = fract( sin( floor( uTime * 15.0 + aStar.y * 40.0 ) * 12.9898 + aStar.z * 78.233 ) * 43758.5453 );
          float c = kind > 3.5 ? smoothstep( 0.42, 0.55, u ) : smoothstep( 0.72, 0.8, u );
          vA *= mix( 1.0, step( 0.6, f ) * step( aStar.x, 0.01 ) * 2.4, c );
          small = mix( 1.0, 0.62, c );
          if ( kind > 3.5 ) vColor = mix( vColor, vec3( 1.0, 0.85, 0.55 ), c * 0.7 );
        }
      }
      // White hot in the first moment
      vColor = mix( vec3( 1.0, 0.97, 0.9 ), vColor, smoothstep( 0.0, 0.22, s ) );
      vA *= pow( 1.0 - back, 1.5 );
      size = R * ( kind > 4.5 ? 0.036 : arms ? 0.085 : 0.072 ) * ( 1.0 - 0.45 * back ) * small;
    }
  }
  if ( vA < 0.005 ) {
    gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
    gl_PointSize = 1.0;
    return;
  }
  vec4 mv = modelViewMatrix * vec4( p, 1.0 );
  mv.xy += flat2;
  float px = size * uPx / max( - mv.z, 0.1 );
  gl_PointSize = clamp( px, 3.0, 480.0 );
  vA *= min( 1.0, px * px / 9.0 );
  gl_Position = projectionMatrix * mv;
  ${AHEAD_GLSL}
}`
const FRAG = /* glsl */ `
varying vec3 vColor;
varying float vA;
varying float vSoft;
void main() {
  float r = length( gl_PointCoord * 2.0 - 1.0 );
  float core = ( 1.0 - smoothstep( 0.12, 0.5, r ) ) * ( 1.0 - vSoft );
  float a = ( core + ( 0.45 + 0.55 * vSoft ) * exp( - r * r * 4.5 ) * ( 1.0 - smoothstep( 0.55, 1.0, r ) ) ) * vA;
  if ( a < 0.004 ) discard;
  gl_FragColor = vec4( mix( vColor, vec3( 1.0 ), core * 0.14 ), min( a, 1.6 ) );
  #include <colorspace_fragment>
}`

const PAIRS: [string, string][] = [
  ['#ff3524', '#ffb01f'],
  ['#ffab1f', '#ff4a2e'],
  ['#2be06a', '#d2ff4d'],
  ['#2b86ff', '#6fe3ff'],
  ['#ab45ff', '#ff62cf'],
  ['#ff459b', '#ffc94d'],
  ['#12d6cf', '#3f83ff'],
  ['#ffcf73', '#ff7a2b'],
]
const GOLD = '#ffc369'

/** Directions spread evenly over a ball, each with its trail */
function starGeometry(stars: number, slots: number) {
  // The last one is the flash
  const n = stars * TRAIL + 1
  const dir = new Float32Array(n * 3)
  const star = new Float32Array(n * 4)
  star[(n - 1) * 4] = -1
  const r = rng(3)
  for (let i = 0; i < stars; i++) {
    const y = 1 - (2 * (i + 0.5)) / stars
    const q = Math.sqrt(1 - y * y)
    const a = i * 2.39996323 + r() * 0.25
    const [u, v, w] = [r(), r(), r()]
    for (let j = 0; j < TRAIL; j++) {
      const k = i * TRAIL + j
      dir.set([Math.cos(a) * q, y, Math.sin(a) * q], k * 3)
      star.set([j / TRAIL, u, v, w], k * 4)
    }
  }
  return withSlots(dir, star, slots)
}
function withSlots(dir: Float32Array, star: Float32Array, slots: number) {
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(dir, 3))
  g.setAttribute('aStar', new THREE.BufferAttribute(star, 4))
  const own = (name: string, size: number) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(slots * size), size)
    a.setUsage(THREE.DynamicDrawUsage)
    g.setAttribute(name, a)
  }
  own('iAt', 4)
  own('iFrom', 4)
  own('iColor', 3)
  own('iColor2', 3)
  own('iForm', 4)
  for (let i = 0; i < slots; i++) (g.attributes.iAt as THREE.InstancedBufferAttribute).setW(i, -1000)
  g.instanceCount = slots
  return g
}

/** The digits of a year as stars: x from -1 to 1, y in the same measure */
function yearGeometry(text: string) {
  const W = 220
  const H = 80
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.font = '700 74px "Plus Jakarta Sans Variable", system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, W / 2, H / 2 + 3, W - 8)
  const px = ctx.getImageData(0, 0, W, H).data
  const at: number[] = []
  const star: number[] = []
  const r = rng(8)
  for (let y = 1; y < H; y += 3)
    for (let x = 1; x < W; x += 3) {
      if (px[(y * W + x) * 4 + 3] < 128) continue
      const [u, v, w] = [r(), r(), r()]
      for (let j = 0; j < 3; j++) {
        at.push(((x - W / 2) / W) * 2, ((H / 2 - y) / W) * 2, 0)
        star.push(j / 3, u, v, w)
      }
    }
  return withSlots(new Float32Array(at), new Float32Array(star), 1)
}

const _p = new THREE.Vector3()
const _d = new THREE.Vector3()
const _c = new THREE.Color()
const _v4 = new THREE.Vector4()
const rand = (a: number, b: number) => a + Math.random() * (b - a)

/**
 * Where a burst goes up: x and y on the screen from -1 to 1 and how far (parts of the way to the home). In the walk it is a
 * direction around the one who looks, always up in the sky. unit: how large a burst may be there (m).
 */
function spot(camera: THREE.Camera, target: THREE.Vector3 | null, w: number, x: number, y: number, far: number) {
  const D = target ? camera.position.distanceTo(target) : 62
  const P = camera.projectionMatrix.elements
  const unit = Math.min(D / P[5], (D / P[0]) * 1.15)
  if (!target) {
    camera.getWorldDirection(_d)
    const yaw = Math.atan2(_d.x, _d.z) - x * 0.85
    const up = 0.3 + 0.42 * Math.max(0, y)
    return { at: camera.position.clone().addScaledVector(_d.set(Math.sin(yaw) * Math.cos(up), Math.sin(up), Math.cos(yaw) * Math.cos(up)), D * far), unit: unit * 0.7 }
  }
  // The middle of the free part of the screen: the panel on the right lies over the scene
  const free = isWide() ? Math.max(0.4, 1 - panelSpace(w) / w) : 1
  _p.set(-1 + free + x * free, y, 0.5).unproject(camera)
  _d.copy(_p).sub(camera.position).normalize()
  return { at: camera.position.clone().addScaledVector(_d, D * far), unit }
}

/** Test hook (window.__homescape.fireworks): what has been launched; step and until: seconds per frame, and when their clock stops (a slow renderer, pictures) */
export const fireworksDebug = { on: false, t: 0, bursts: 0, year: '', brightest: 0, up: [] as { x: number; y: number }[], step: null as number | null, until: Infinity }

interface Up {
  t: number
  color: string
  k: number
  at: THREE.Vector3
  kind: Kind
}

/** One show: its bursts, their light and their sound. Moved by the frames of the scene. */
function makeShow(stars: number, year: string) {
  const geo = starGeometry(stars, SLOTS)
  const digits = yearGeometry(year)
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uTime: { value: 0 }, uPx: { value: 1000 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
  const F = [0, 0, 0]
  let [t, next, slot, wave, last] = [0, 0.2, 0, 0, 0]
  let first = true
  let up: Up[] = []

  /** Farther than 30 m a sound is not played at all: it comes from the same side, as far as it may */
  const hear = (name: 'rocket' | 'boom' | 'crackle', at: { x: number; y: number; z: number }, camera: THREE.Camera, gain: number) => {
    const c = camera.position
    _d.set(at.x - c.x, at.y - c.y, at.z - c.z)
    const k = Math.min(1, 26 / _d.length())
    play(name, { x: c.x + _d.x * k, y: c.y + _d.y * k, z: c.z + _d.z * k }, { ref: 12, gain })
  }
  const launch = (s: RootState, ground: number, kind: Kind, x: number, y: number, far: number) => {
    const target = (s.controls as { getTarget?: (v: THREE.Vector3) => THREE.Vector3 } | null)?.getTarget?.(new THREE.Vector3()) ?? null
    const { at, unit } = spot(s.camera, target, s.size.width, x, y, far)
    const R = unit * (kind === 'year' ? 0.66 : kind === 'willow' || kind === 'palm' ? rand(0.42, 0.58) : rand(0.3, 0.5))
    // High enough over the ground: closer to the camera where the view goes down steeply
    for (let i = 0; i < 12 && at.y < ground + R * 0.7 + 3; i++) at.copy(spot(s.camera, target, s.size.width, x, y, (far *= 0.92)).at)
    const g = kind === 'year' ? digits : geo
    const i = kind === 'year' ? 0 : slot++ % SLOTS
    const pair = kind === 'willow' || kind === 'palm' ? [GOLD, '#fff0cf'] : PAIRS[Math.floor(Math.random() * PAIRS.length)]
    const rise = kind === 'year' ? 1.2 : rand(0.9, 1.35)
    const set = (name: string, v: number[]) => {
      const a = g.attributes[name] as THREE.InstancedBufferAttribute
      a.set(v, i * a.itemSize)
      a.needsUpdate = true
    }
    set('iAt', [at.x, at.y, at.z, t])
    set('iFrom', [at.x + rand(-0.8, 0.8) * R, ground, at.z + rand(-0.8, 0.8) * R, rise])
    set('iColor', _c.set(kind === 'year' ? '#ffd27a' : pair[0]).toArray())
    set('iColor2', _c.set(pair[1]).toArray())
    set('iForm', [R, LIFE[kind], KIND[kind], Math.random()])
    up.push({ t: t + rise, color: pair[0], k: kind === 'year' ? 1 : R / (unit * 0.4), at, kind })
    last = Math.max(last, t + rise + LIFE[kind])
    hear('rocket', { x: at.x, y: ground + 2, z: at.z }, s.camera, 0.5)
  }
  const burst = (u: Up, camera: THREE.Camera) => {
    fireworksDebug.bursts += 1
    _p.copy(u.at).project(camera)
    fireworksDebug.up = [...fireworksDebug.up.slice(-20), { x: Math.round(_p.x * 100) / 100, y: Math.round(_p.y * 100) / 100 }]
    _c.set(u.color)
    const k = 0.62 * Math.min(1.3, u.k)
    if (!lessMotion()) [_c.r, _c.g, _c.b].forEach((v, i) => (F[i] = Math.min(1.1, F[i] + (0.25 + 0.75 * v) * k)))
    window.setTimeout(() => hear('boom', u.at, camera, u.kind === 'year' || u.kind === 'willow' ? 1 : 0.75), 140 + Math.random() * 120)
    if (u.kind === 'crackle') window.setTimeout(() => hear('crackle', u.at, camera, 0.7), 1250)
  }

  return {
    geo,
    digits,
    mat,
    /** ground: height of the ground plane; to: when the last rocket goes up (performance.now) */
    frame(s: RootState, delta: number, ground: number, to: number) {
      const dt = Math.max(0, Math.min(fireworksDebug.step ?? Math.min(delta, 0.1), fireworksDebug.until - t))
      t += dt
      fireworksDebug.t = t
      mat.uniforms.uTime.value = t
      const left = (to - performance.now()) / 1000
      if (t >= next && left > 0) {
        if (first) {
          // The first one is the new year
          first = false
          launch(s, ground, 'year', 0, 0.3, 1)
          next = t + 3.6
        } else {
          const kinds: Kind[] = ['ball', 'ball', 'ring', 'willow', 'palm', 'crackle', 'ball', 'crackle']
          const finale = left < 9
          // Volleys, then single ones again; the last seconds are the loudest, and a long show takes its time after a while
          const n = finale || wave % 6 === 5 ? 3 : 1
          wave++
          // With the sky above the house they burst behind it, else between the house and the camera
          const { focus } = useView.getState()
          const sky = focus.kind === 'house' && Boolean(focus.sky)
          for (let i = 0; i < n; i++) {
            const kind = finale && i === 0 ? 'willow' : kinds[Math.floor(Math.random() * kinds.length)]
            launch(s, ground, kind, rand(-0.76, 0.76), sky ? rand(0.22, 0.8) : rand(0.12, 0.74), sky ? rand(1.05, 1.5) : rand(0.72, 1.1))
          }
          next = t + (finale ? 0.5 : n > 1 ? 1.7 : rand(0.45, 1.15)) * (t > 100 && !finale ? 2.4 : 1)
        }
      }
      // The light of the bursts fades quickly
      const fall = Math.exp(-dt * 3.6)
      for (let i = 0; i < 3; i++) F[i] *= fall
      for (const u of up) if (t >= u.t) burst(u, s.camera)
      up = up.filter((u) => t < u.t)
      fireworksDebug.brightest = Math.max(fireworksDebug.brightest, ...F)
      weatherLight.flare = F[0] + F[1] + F[2] < 0.01 ? [0, 0, 0] : [F[0], F[1], F[2]]
      if (left <= 0 && t > last + 0.3) useSeason.setState({ show: null })
    },
    draw(gl: THREE.WebGLRenderer, _s: THREE.Scene, camera: THREE.Camera) {
      gl.getCurrentViewport(_v4)
      mat.uniforms.uPx.value = _v4.w * camera.projectionMatrix.elements[5] * 0.5
      mat.uniformsNeedUpdate = true
    },
    dispose() {
      geo.dispose()
      digits.dispose()
      mat.dispose()
      weatherLight.flare = [0, 0, 0]
      fireworksDebug.on = false
    },
  }
}

/** ground: height of the ground plane */
export function Fireworks({ ground }: { ground: number }) {
  const show = useSeason((s) => s.show)
  return show ? <Show key={show.from} ground={ground} to={show.to} year={String(show.year)} /> : null
}

function Show({ ground, to, year }: { ground: number; to: number; year: string }) {
  const lite = useView((s) => s.lite)
  const weak = useWeak()
  const stars = lite ? 48 : weak ? 90 : 150
  const show = useMemo(() => makeShow(stars, year), [stars, year])
  useEffect(() => {
    Object.assign(fireworksDebug, { on: true, t: 0, bursts: 0, brightest: 0, year, up: [] })
    return () => show.dispose()
  }, [show, year])
  useFrame((state, delta) => {
    show.frame(state, delta, ground, to)
    state.invalidate()
  })
  return (
    <>
      <points geometry={show.geo} material={show.mat} frustumCulled={false} renderOrder={13} raycast={() => {}} onBeforeRender={show.draw} />
      <points geometry={show.digits} material={show.mat} frustumCulled={false} renderOrder={13} raycast={() => {}} onBeforeRender={show.draw} />
    </>
  )
}
