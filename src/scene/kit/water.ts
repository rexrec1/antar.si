import * as THREE from 'three'
import { sendNext } from '../sendFirst'
import { SURFACE_GLSL, surfaceTime } from './surface'

/*
 * Water (user request, December 2026: "the water in the pool and the fountain does not match the rest"): what all of it has
 * in common. kit/basin.ts is water with walls around it (pools, tubs, fountains), kit/pond.ts a pond, kit/flow.tsx water that
 * falls.
 *
 * It is a flat mesh; what is seen in it is worked out for every pixel: the eye's ray goes down to the water, bends there and
 * meets what lies below, which the sun lights through the waves; every meter of water takes some of the red away. On top
 * the surface mirrors the sky, more of it at a flat angle.
 *
 * Waves and the net of light on the floor come from one small picture that repeats without a seam (waterTile). Two layers of
 * it move against each other. It has mipmaps: what gets finer than a pixel fades instead of flickering.
 */

/* ---------- the tile ---------- */

/** Pixels along a side; light rays along a side */
const N = 256
const RAYS = 512
/** The brightest light on the floor the tile can hold (1: as bright as without waves), the steepest slope (1: the usual one) */
const NET_MAX = 5
const SLOPE_MAX = 3.2

interface Wave {
  m: number
  n: number
  a: number
  phase: number
}

function random(seed: number) {
  let s = seed
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

/** Waves in all directions that repeat with the tile: whole numbers of them (lo to hi) along its sides; the shorter, the lower (fall) */
function wavesOf(r: () => number, count: number, lo: number, hi: number, fall: number): Wave[] {
  return Array.from({ length: count }, (_, i) => {
    const dir = (i + r() * 0.7) * 2.39996
    const k = lo * (hi / lo) ** ((i + r()) / count)
    return { m: Math.round(Math.cos(dir) * k), n: Math.round(Math.sin(dir) * k), a: k ** -fall, phase: r() * Math.PI * 2 }
  }).filter((w) => w.m || w.n)
}

/** Slope of the water at every point of a grid of p x p, 1 on average */
function slopes(waves: Wave[], p: number) {
  const x = new Float32Array(p * p)
  const y = new Float32Array(p * p)
  const c = new Float64Array(waves.length)
  const s = new Float64Array(waves.length)
  const dc = waves.map((w) => Math.cos((Math.PI * 2 * w.m) / p))
  const ds = waves.map((w) => Math.sin((Math.PI * 2 * w.m) / p))
  let sum = 0
  for (let j = 0; j < p; j++) {
    waves.forEach((w, k) => {
      const at = (Math.PI * 2 * w.n * j) / p + w.phase
      c[k] = Math.cos(at)
      s[k] = Math.sin(at)
    })
    for (let i = 0; i < p; i++) {
      let a = 0
      let b = 0
      for (let k = 0; k < waves.length; k++) {
        const w = waves[k]
        a += w.a * w.m * s[k]
        b += w.a * w.n * s[k]
        // The next point: turned on by one step instead of a sine for each of them
        const t = c[k] * dc[k] - s[k] * ds[k]
        s[k] = s[k] * dc[k] + c[k] * ds[k]
        c[k] = t
      }
      x[j * p + i] = a
      y[j * p + i] = b
      sum += a * a + b * b
    }
  }
  const k = 1 / Math.sqrt(sum / (p * p))
  for (let i = 0; i < x.length; i++) {
    x[i] *= k
    y[i] *= k
  }
  return { x, y }
}

/** Light on the floor under waves: every ray lands where the slope of the water sends it (bend: how far, in tiles) */
function netOf(waves: Wave[], bend: number) {
  const { x, y } = slopes(waves, RAYS)
  const out = new Float32Array(N * N)
  const k = N / RAYS
  const mask = N - 1
  for (let j = 0; j < RAYS; j++)
    for (let i = 0; i < RAYS; i++) {
      const q = j * RAYS + i
      const u = (i + 0.5) * k + x[q] * bend * N - 0.5
      const v = (j + 0.5) * k + y[q] * bend * N - 0.5
      const u0 = Math.floor(u)
      const v0 = Math.floor(v)
      const a = u - u0
      const b = v - v0
      const l = u0 & mask
      const r = (u0 + 1) & mask
      const t = (v0 & mask) * N
      const d = ((v0 + 1) & mask) * N
      out[t + l] += (1 - a) * (1 - b) * k * k
      out[t + r] += a * (1 - b) * k * k
      out[d + l] += (1 - a) * b * k * k
      out[d + r] += a * b * k * k
    }
  return out
}

/** Bubbles lying next to and over each other: bright rims, brighter on one side (0-1) */
function foamOf(r: () => number) {
  const out = new Float32Array(N * N)
  const mask = N - 1
  for (let n = 0; n < 2600; n++) {
    const cx = r() * N
    const cy = r() * N
    const rad = 1.4 + 5.5 * r() ** 3
    const R = Math.ceil(rad + 1)
    for (let j = -R; j <= R; j++)
      for (let i = -R; i <= R; i++) {
        const d = Math.hypot(i, j) / rad
        if (d > 1.15) continue
        const rim = Math.exp(-(((d - 0.86) / 0.2) ** 2))
        const v = rim * (0.75 - 0.25 * ((i + j) / rad)) + (d < 0.9 ? 0.34 : 0)
        const q = ((Math.floor(cy + j) & mask) * N + (Math.floor(cx + i) & mask)) | 0
        out[q] = Math.max(out[q] * 0.82, Math.min(1, v))
      }
  }
  return out
}

let tile: THREE.DataTexture | null = null
/** Slope along x and z, light on the floor, foam: made when the first water comes into the picture */
export function waterTile() {
  if (tile) return tile
  const r = random(2027)
  const s = slopes(wavesOf(r, 30, 3, 19, 1.35), N)
  const net = netOf(wavesOf(r, 16, 2.6, 7.4, 1.65), 0.028)
  const foam = foamOf(r)
  const data = new Uint8Array(N * N * 4)
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)))
  for (let i = 0; i < N * N; i++) {
    data[i * 4] = byte(0.5 + s.x[i] / (2 * SLOPE_MAX))
    data[i * 4 + 1] = byte(0.5 + s.y[i] / (2 * SLOPE_MAX))
    data[i * 4 + 2] = byte(net[i] / NET_MAX)
    data[i * 4 + 3] = byte(foam[i])
  }
  tile = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType, THREE.UVMapping, THREE.RepeatWrapping, THREE.RepeatWrapping, THREE.LinearFilter, THREE.LinearMipmapLinearFilter, 8)
  tile.generateMipmaps = true
  tile.needsUpdate = true
  return sendNext(tile)
}

/* ---------- what every kind of water shares ---------- */

/** Declarations and functions; p in meters. Whoever reads the tile calls wtPixel first */
export const WATER_GLSL = /* glsl */ `
uniform sampler2D wtTile;
uniform float wtTime;
const mat2 WT_TURN = mat2( 0.829, 0.559, - 0.559, 0.829 );
/** How fine the tile may be here, laid out one meter wide */
float wtFine = 0.0;
/**
 * How big a pixel is in the water (m); dx, dy: how the place in it changes from one pixel to the next. It counts for whatever
 * lies below too: what the eye's ray meets jumps from the floor to a wall, and there the graphics chip by itself would read
 * the tile much too coarse. At a flat angle the tile is read between the long and the short side of what a pixel sees.
 */
float wtPixel( vec2 dx, vec2 dy ) {
  float a = max( dot( dx, dx ), dot( dy, dy ) );
  float b = max( min( dot( dx, dx ), dot( dy, dy ) ), 1e-12 );
  wtFine = ${Math.log2(N).toFixed(1)} + 0.35 * log2( max( a, b ) ) + 0.15 * log2( b );
  return sqrt( a );
}
vec4 wtRead( vec2 p, float k, vec2 move ) { return textureLod( wtTile, p * k + move, wtFine + log2( k ) ); }
/** How far the water rises per meter along x and z; size: of its waves (1: a pool) */
vec2 wtSlope( vec2 p, float t, float size ) {
  float s = t / sqrt( size );
  vec2 a = wtRead( p, 1.0 / ( 2.9 * size ), s * vec2( 0.019, 0.011 ) ).rg - 0.5;
  vec2 b = wtRead( WT_TURN * p, 1.0 / ( 1.7 * size ), s * vec2( - 0.017, - 0.031 ) ).rg - 0.5;
  return ( a + 0.85 * b * WT_TURN ) * ${(2 * SLOPE_MAX).toFixed(1)};
}
uniform float hsRain;
/** Every cell of a grid gets one raindrop after the other, from each of them a ring runs out */
vec2 wtRing( vec2 q, float t ) {
  vec2 id = floor( q );
  t += 9.0 * sfHash( id + 0.5 );
  float n = floor( t );
  t -= n;
  vec2 d = q - id - 0.32 - 0.36 * vec2( sfHash( id + 1.7 * n ), sfHash( id.yx + 3.1 * n + 17.0 ) );
  float r = length( d );
  float at = r - 0.32 * t;
  return d / max( r, 1e-3 ) * sin( at * 55.0 ) * exp( - 420.0 * at * at ) * ( 1.0 - t ) * step( sfHash( id + 2.3 * n + 41.0 ), hsRain );
}
/** How far raindrops on water under the open sky tilt it; px: a pixel in meters */
vec2 wtRain( vec2 p, float px ) {
  if ( hsRain < 0.01 || vHsWorld.y < textureLod( hsSky, ( vHsWorld.xz - hsSkyBox.xy ) * hsSkyBox.zw, 0.0 ).r + hsSkyRise ) return vec2( 0.0 );
  return 0.34 * sfFade( 28.0, px ) * ( wtRing( p * 3.2, wtTime * 1.3 ) + wtRing( p * 4.3 + 5.3, wtTime * 1.1 ) );
}
/** Light that the waves gather on the floor, 1 on average */
float wtNet( vec2 p, float t, float size ) {
  float s = t / sqrt( size );
  float a = wtRead( p, 1.0 / ( 2.5 * size ), s * vec2( 0.021, - 0.013 ) ).b;
  float b = wtRead( WT_TURN * p, 1.0 / ( 3.1 * size ), s * vec2( - 0.012, - 0.019 ) ).b;
  return min( a, b ) * ${(NET_MAX * 1.28).toFixed(2)};
}
/*
 * What a pixel of water shows: the color of what lies below, seen through the water (wtC), and what the water itself gives
 * back (wtB); how much of the sun (wtSun, 1: all of it) and of the sky (wtSky) gets there. wtMirror: the share of the sky
 * that the surface mirrors, wtHigh: how high in the sky that is (0-1).
 */
vec3 wtC = vec3( 0.0 );
vec3 wtB = vec3( 0.0 );
float wtSun = 0.0;
float wtSky = 0.0;
float wtMirror = 0.0;
float wtHigh = 1.0;
vec3 wtDirect;
/** Direction to the sun (the moon) in the axes ax, up, az */
vec3 wtSunAt( vec3 ax, vec3 up, vec3 az ) {
  vec3 L = vec3( 0.0, 1.0, 0.0 );
  #if NUM_DIR_LIGHTS > 0
    vec3 d = directionalLights[ 0 ].direction;
    L = vec3( dot( d, ax ), dot( d, up ), dot( d, az ) );
  #endif
  return normalize( vec3( L.x, max( L.y, 0.12 ), L.z ) );
}
/** What the surface mirrors along V, with a wave's normal n. Of a wave that leans away nothing is seen: the one before it hides it */
void wtLook1( vec3 V, vec3 n ) {
  wtMirror = 0.02 + 0.98 * pow( 1.0 - min( max( dot( n, - V ), - 0.6 * V.y ), 1.0 ), 5.0 );
  wtHigh = abs( reflect( V, n ).y );
}
`

/** After all lights: the light that falls on the water becomes the light that comes out of it */
const LIT = /* glsl */ `
#ifndef HS_ALIVE
if ( hsHeatOn > 0.0 ) {
  wtC = mix( wtC, vec3( dot( wtC, HS_LUMA ) ), 0.9 * hsHeatOn );
  wtB = mix( wtB, vec3( dot( wtB, HS_LUMA ) ), 0.9 * hsHeatOn );
}
#endif
reflectedLight.directDiffuse = reflectedLight.directDiffuse * ( wtC * wtSky + wtB ) + wtDirect * ( wtC * wtSun + wtB );
reflectedLight.indirectDiffuse *= wtC * wtSky + wtB;
#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_CUBE_UV )
  // The sky as bright as it is above the home, bluer the higher; near the horizon what stands around the water
  reflectedLight.indirectSpecular = wtMirror * wtAbove * mix( vec3( 0.62, 0.68, 0.74 ), vec3( 0.5, 0.68, 0.95 ), smoothstep( 0.0, 0.7, wtHigh ) );
#endif`

/** The light of the sky comes from straight above; what the surface mirrors is worked out at the end (LIT) */
const SKY = /* glsl */ `
#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_CUBE_UV )
  vec3 wtAbove = textureCubeUV( envMap, envMapRotation * vec3( 0.0, 1.0, 0.0 ), 1.0 ).rgb;
  iblIrradiance += PI * wtAbove * envMapIntensity;
#endif`

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0]
/** A material that shows water. decl, vert: declarations and lines for both shaders; main: works out wtC, wtB... and the normal */
export function waterMaterial(key: string, uniforms: Record<string, THREE.IUniform>, glsl: { varying: string; vert: string; decl: string; main: string }) {
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.06 })
  m.defines = { ...m.defines, HS_DRY: '' }
  m.onBeforeCompile = (shader: Shader, renderer) => {
    THREE.MeshStandardMaterial.prototype.onBeforeCompile.call(m, shader, renderer)
    Object.assign(shader.uniforms, uniforms, { wtTile: { value: waterTile() }, wtTime: surfaceTime })
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>${glsl.varying}`).replace('#include <begin_vertex>', `#include <begin_vertex>${glsl.vert}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>${SURFACE_GLSL}${WATER_GLSL}${glsl.varying}${glsl.decl}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>${glsl.main}\ndiffuseColor.rgb = vec3( 1.0 );`)
      .replace('#include <lights_fragment_begin>', '#include <lights_fragment_begin>\nwtDirect = reflectedLight.directDiffuse;\nreflectedLight.directDiffuse = vec3( 0.0 );')
      .replace('#include <lights_fragment_maps>', SKY)
      .replace('#include <aomap_fragment>', LIT)
  }
  m.customProgramCacheKey = () => key
  return m
}

/* ---------- a surface over something that is really there ---------- */

const FILM_VARYING = /* glsl */ `
varying vec2 vWtAt;
varying vec3 vWtWay;`
const FILM_VERT = /* glsl */ `
  vWtAt = position.xz;
  vWtWay = position - ( inverse( modelViewMatrix ) * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;`
const FILM_MAIN = /* glsl */ `
{
  vec3 up = normal;
  vec3 ax = normalize( ( viewMatrix * vec4( 1.0, 0.0, 0.0, 0.0 ) ).xyz );
  vec3 az = normalize( ( viewMatrix * vec4( 0.0, 0.0, 1.0, 0.0 ) ).xyz );
  vec3 V = normalize( vWtWay );
  V.y = min( V.y, - 0.02 );
  wtPixel( dFdx( vWtAt ), dFdy( vWtAt ) );
  vec2 s = wtSlope( vWtAt, wtTime, fmLook.x ) * fmLook.y;
  wtLook1( V, normalize( vec3( - s.x, 1.0, - s.y ) ) );
  float lit = clamp( ( wtNet( vWtAt, wtTime, fmLook.x ) - 0.9 ) * fmLook.z, 0.0, 1.0 );
  wtC = mix( fmTint, vec3( 1.0 ), 0.6 * lit );
  wtSun = 1.0;
  wtSky = 1.0;
  diffuseColor.a = clamp( fmLook.w + 0.35 * lit + wtMirror, 0.0, 1.0 );
  normal = normalize( up - ax * s.x - az * s.y );
  roughnessFactor = 0.08;
}`

/**
 * The surface of water in something whose inside is drawn (a bathtub, an aquarium): clear, with a tint, light that plays in
 * it and the sky or the room on top. size: of its waves (1: a pool), wave: how high; net: how much light plays, thick: how
 * much of what lies below it hides (0-1).
 */
export function filmMaterial(o: { tint: string; size: number; wave?: number; net?: number; thick?: number }) {
  const m = waterMaterial(
    'film',
    { fmTint: { value: new THREE.Color(o.tint) }, fmLook: { value: new THREE.Vector4(o.size, o.wave ?? 0.05, o.net ?? 0.5, o.thick ?? 0.3) } },
    { varying: FILM_VARYING, vert: FILM_VERT, decl: '\nuniform vec3 fmTint;\nuniform vec4 fmLook;', main: FILM_MAIN },
  )
  m.transparent = true
  m.depthWrite = false
  return m
}
