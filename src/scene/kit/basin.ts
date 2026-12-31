import { useEffect, useLayoutEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { domainOf, isActive, lightColor, lightLevel } from '@/ha/derive'
import { useAmbient } from './effects'
import { gainOf, type Visual } from './visual'
import { waterMaterial } from './water'

/*
 * Water with walls around it: pools, tubs, fountains, bowls. One flat mesh over the opening shows it all (kit/water.ts):
 * the eye's ray meets the dry part of the wall above the water, or it goes on below the surface to the walls, the steps, the
 * bench or the floor. So a basin has a depth that moves with the camera, although nothing is dug into the ground.
 */

/** Average slope of the waves at height 1 */
const WAVE = 0.075

export interface BasinLook {
  /** Half its length (x) and width (z) in meters; a round one: its radius and 0 */
  half: [number, number]
  /** Depth of the water, and how far below the opening it stands */
  deep: number
  drop?: number
  /** Floor and walls, the band around them at the water line, the size of their tiles (none: plain) */
  wall: string
  band?: string
  tile?: number
  /** Steps down from its left end; a bench all around; a post in the middle (its radius); a ladder (where it stands) */
  steps?: number
  bench?: boolean
  post?: number
  ladder?: [number, number]
  /** What a meter of water takes away of red, green and blue; what the water gives back by itself */
  take: [number, number, number]
  body: string
  /** Height (0-1) and size (1: a pool) of its waves while it is still, height while its pump or its jets run */
  still: number
  moved: number
  size?: number
  /** Water that falls into it: at this distance from the middle (m) */
  falls?: number
  /** Foam while it runs (0-1) */
  foam?: number
  /** Lamps in its long wall */
  lamps?: number
}

const VARYING = /* glsl */ `
varying vec2 vWtAt;
varying vec3 vWtWay;
varying vec3 vWtX;
varying vec3 vWtZ;`
const VERT = /* glsl */ `
  vWtAt = position.xz;
  vWtWay = position - ( inverse( modelViewMatrix ) * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
  vWtX = normalize( normalMatrix * vec3( 1.0, 0.0, 0.0 ) );
  vWtZ = normalize( normalMatrix * vec3( 0.0, 0.0, 1.0 ) );`

const DECL = /* glsl */ `
uniform vec4 wtSize;
uniform vec4 wtForm;
uniform vec4 wtLadder;
uniform vec4 wtLook;
uniform vec3 wtFall;
uniform vec3 wtWall;
uniform vec3 wtBand;
uniform vec3 wtTake;
uniform vec3 wtBody;
uniform vec4 wtGlow;
#define WT_ROUND ( wtSize.y <= 0.0 )
/** How far along d from a the walls of a basin of half size s are, and which way the one it meets faces */
float wtOut( vec2 a, vec2 d, vec2 s, out vec2 face ) {
  if ( s.y <= 0.0 ) {
    float k = max( dot( d, d ), 1e-6 );
    float b = dot( a, d );
    float t = ( - b + sqrt( max( b * b - k * ( dot( a, a ) - s.x * s.x ), 0.0 ) ) ) / k;
    face = - ( a + d * t ) / s.x;
    return t;
  }
  vec2 g = vec2( d.x < 0.0 ? - 1.0 : 1.0, d.y < 0.0 ? - 1.0 : 1.0 );
  vec2 t = ( g * s - a ) / ( g * max( abs( d ), 1e-4 ) );
  face = t.x < t.y ? vec2( - g.x, 0.0 ) : vec2( 0.0, - g.y );
  return min( t.x, t.y );
}
/** Distance from the walls, inside */
float wtIn( vec2 p ) { return WT_ROUND ? wtSize.x - length( p ) : min( wtSize.x - abs( p.x ), wtSize.y - abs( p.y ) ); }
/** How far along d from a the post in the middle is, 1e6: not there */
float wtPost( vec2 a, vec2 d ) {
  float k = max( dot( d, d ), 1e-6 );
  float b = dot( a, d );
  float q = b * b - k * ( dot( a, a ) - wtForm.w * wtForm.w );
  return wtForm.w > 0.0 && q > 0.0 && b < 0.0 ? ( - b - sqrt( q ) ) / k : 1e6;
}
/** How much of a pixel an upright bar of radius r at c covers, and how far along d it is */
float wtBar( vec2 a, vec2 d, vec2 c, float r, float px, out float t ) {
  vec2 m = c - a;
  float k = max( dot( d, d ), 1e-6 );
  t = dot( m, d ) / k;
  return 1.0 - smoothstep( r - 0.5 * px, r + 0.5 * px, length( m - d * t ) );
}
/** A band of width w, d into it: fades where it is thinner than a pixel */
float wtBand1( float d, float w, float px ) { return ( 1.0 - smoothstep( w - 0.5 * px, w + 0.5 * px, d ) ) * min( 1.0, w / px ); }`

const MAIN = /* glsl */ `
{
  vec3 up = normal;
  vec3 V = normalize( vWtWay );
  V.y = min( V.y, - 0.02 );
  vec2 p = vWtAt;
  vec2 dx = dFdx( p );
  vec2 dy = dFdy( p );
  float px = max( length( dx ), length( dy ) );
  vec3 L = wtSunAt( vWtX, up, vWtZ );
  vec3 Lw = refract( - L, vec3( 0.0, 1.0, 0.0 ), 0.75 );
  float drop = wtSize.w;
  float tw = drop / - V.y;
  vec2 face;
  vec2 w = p + V.xz * tw;
  // The line where the wall above the water (or the post) ends: nobody else smooths it
  float rim = wtIn( w );
  if ( wtForm.w > 0.0 ) {
    float r = length( w );
    rim = min( rim, r - wtForm.w );
    w *= max( 1.0, wtForm.w / max( r, 1e-4 ) );
  }
  float dry = drop > 0.0 ? clamp( 0.5 - rim / max( fwidth( rim ), 1e-5 ), 0.0, 1.0 ) : 0.0;
  w = WT_ROUND ? w * min( 1.0, wtSize.x / max( length( w ), 1e-4 ) ) : clamp( w, - wtSize.xy, wtSize.xy );
  {
    float size = wtLook.z;
    vec2 s = wtSlope( w, dx, dy, wtTime, size ) * wtLook.y;
    float foam = 0.0;
    if ( wtFall.y > 0.0 ) {
      // Rings run away from where the water comes down, inwards and outwards
      float r = length( w );
      float a = r - wtFall.x;
      float g = sign( a );
      float ring = 0.0;
      float far = abs( a ) * 0.3 / size;
      float at = far * 74.0 - wtTime * 9.0 + 2.5 * sfNoise( w * 2.7 / size + wtTime * 0.4 );
      ring = cos( at ) * exp( - far * 6.0 ) * sfFade( 3.6 / size, px );
      s += w / max( r, 0.02 ) * g * ring * 0.34 * wtFall.y;
      foam = 0.85 * wtFall.y * exp( - far * far * 520.0 ) * ( 0.35 + 0.65 * smoothstep( 0.25, 0.7, sfNoise( w * 6.3 / size - wtTime * 0.9 ) ) );
    }
    s += wtRain( w, px );
    vec3 n = normalize( vec3( - s.x, 1.0, - s.y ) );
    // What lies below is bent by the wide waves; the short ones only glitter
    vec3 R = refract( V, normalize( vec3( - 0.6 * s.x, 1.0, - 0.6 * s.y ) ), 0.75 );
    float t = wtSize.z / - R.y;
    vec3 F = vec3( 0.0, 1.0, 0.0 );
    float edge = 1.0;
    float nose = 1.0;
    float tb = wtOut( w, R.xz, wtSize.xy, face );
    // How much of the pixel lies flat (floor, tops of the steps): their edges are not smoothed by anybody else
    vec2 low = w + R.xz * t;
    float far0 = wtIn( low );
    if ( wtForm.x > 0.0 ) far0 = min( far0, low.x + wtSize.x - 0.34 * wtForm.x );
    if ( wtForm.z > 0.0 ) far0 = min( far0, wtSize.x - wtForm.z - abs( low.x ) );
    if ( wtForm.z > 0.0 ) far0 = min( far0, wtSize.y - wtForm.z - abs( low.y ) );
    float lie = clamp( far0 / max( fwidth( far0 ), 1e-5 ) + 0.5, 0.0, 1.0 );
    if ( tb < t ) {
      t = tb;
      F = vec3( face.x, 0.0, face.y );
    }
    for ( int i = 0; i < 4; i ++ ) {
      if ( float( i ) >= wtForm.x ) break;
      // A step: its top this deep, its front this far from the wall
      float down = wtForm.y * float( i + 1 );
      float e = 0.34 * float( i + 1 ) - wtSize.x;
      float a = down / - R.y;
      float x = w.x + R.x * a;
      float fx = max( fwidth( x ), 1e-5 );
      float on = clamp( ( e - x ) / fx + 0.5, 0.0, 1.0 );
      float b = ( e - w.x ) / min( R.x, - 1e-4 );
      float y = - R.y * b;
      float fy = max( fwidth( y ), 1e-5 );
      if ( a < t && x < e ) {
        t = a;
        F = vec3( 0.0, 1.0, 0.0 );
        edge = e - x;
        nose = on;
        lie = i > 0 ? min( on, clamp( ( x - e + 0.34 ) / fx + 0.5, 0.0, 1.0 ) ) : on;
      }
      if ( R.x < 0.0 && b > 0.0 && b < t && y > down ) {
        t = b;
        F = vec3( 1.0, 0.0, 0.0 );
        edge = 1.0;
        nose = on;
        lie = max( on, clamp( 0.5 - ( down + wtForm.y - y ) / fy, 0.0, 1.0 ) );
      }
    }
    if ( wtForm.z > 0.0 ) {
      // A bench all around, and the pit in front of it
      vec2 inner = wtSize.xy - wtForm.z;
      float a = 0.42 / - R.y;
      vec2 q = abs( w + R.xz * a ) - inner;
      float over = max( q.x, q.y );
      nose = clamp( over / max( fwidth( over ), 1e-5 ) + 0.5, 0.0, 1.0 );
      if ( over > 0.0 ) {
        if ( a < t ) {
          t = a;
          F = vec3( 0.0, 1.0, 0.0 );
          edge = over;
          lie = nose;
        }
      } else {
        float b = wtOut( w, R.xz, inner, face );
        if ( b < t && b > a ) {
          t = b;
          F = vec3( face.x, 0.0, face.y );
          lie = nose;
        }
      }
    }
    float tp = wtPost( w, R.xz );
    if ( tp < t ) {
      t = tp;
      F = vec3( ( w + R.xz * tp ) / wtForm.w, 0.0 ).xzy;
      lie = 0.0;
      edge = 1.0;
    }
    vec2 h = w + R.xz * t;
    float d = - R.y * t;
    bool flatPart = F.y > 0.5;
    vec3 c = wtWall;
    if ( wtLook.x > 0.0 ) {
      vec2 q = flatPart ? h : vec2( abs( F.x ) > 0.5 ? h.y : h.x, d );
      if ( WT_ROUND && ! flatPart ) q.x = atan( h.y, h.x ) * wtSize.x;
      vec2 id = floor( q / wtLook.x );
      vec2 f = q - id * wtLook.x;
      f = min( f, wtLook.x - f );
      c *= 1.0 + ( 0.16 * sfHash( id + 0.5 ) - 0.08 ) * sfFade( 1.0 / wtLook.x, px );
      c *= mix( 0.86, 1.0, sfJoint( min( f.x, f.y ), 0.0035, px ) );
    }
    c = mix( c, wtBand, max( flatPart ? 0.0 : wtBand1( d, 0.15, px ), flatPart ? wtBand1( edge, 0.045, px ) * nose : ( wtForm.x + wtForm.z > 0.0 && nose < 0.5 ? nose * min( 1.0, 0.045 / px ) : 0.0 ) ) );
    // Where the sun's way to this point leads through the surface and the opening
    float back = d / - Lw.y;
    vec2 e = h - Lw.xz * back;
    float open = smoothstep( - 0.015 - 0.05 * d, 0.015 + 0.05 * d, wtIn( e + L.xz / L.y * drop ) );
    float net = mix( 1.0, wtNet( e, dx, dy, wtTime, size ), smoothstep( 0.0, 0.45 * size, d ) * wtLook.w );
    float upright = flatPart ? 0.35 : clamp( dot( F, - Lw ) / - Lw.y, 0.0, 1.5 );
    wtSun = open * net * mix( upright, 1.0, lie );
    wtSky = mix( 0.72 - 0.22 * d / wtSize.z, 1.0 - 0.38 * exp( - wtIn( h ) * 2.6 ), lie );
    // The ladder goes on under water
    if ( wtLadder.w > 0.0 && abs( w.x - wtLadder.x ) < 1.2 ) {
      float at;
      float bar = 0.0;
      for ( int i = 0; i < 2; i ++ ) {
        float k = wtBar( w, R.xz, vec2( wtLadder.x + ( i == 0 ? - 0.22 : 0.22 ), wtLadder.y ), 0.02, px, at );
        if ( at > 0.0 && at < t && - R.y * at < wtLadder.w ) bar = max( bar, k );
      }
      for ( int i = 0; i < 3; i ++ ) {
        float k = ( 0.22 + 0.27 * float( i ) ) / - R.y;
        vec2 q = abs( w + R.xz * k - wtLadder.xy ) - vec2( 0.21, 0.04 );
        if ( k < t ) bar = max( bar, 1.0 - smoothstep( - 0.5 * px, 0.5 * px, max( q.x, q.y ) ) );
      }
      c = mix( c, vec3( 0.62 ), bar );
      wtSun = mix( wtSun, 0.8, bar );
    }
    vec3 take = exp( - wtTake * ( t + 0.8 * back ) );
    wtLook1( V, n );
    wtC = c * take * ( 1.0 - wtMirror );
    wtB = wtBody * ( 1.0 - exp( - 1.4 * t ) ) * ( 1.0 - wtMirror );
    if ( wtGlow.w > 0.0 ) {
      // Lamps in the wall at the back: what they light, their halo in the water and themselves
      vec3 sum = vec3( 0.0 );
      vec3 P = vec3( h.x, - d, h.y );
      for ( int i = 0; i < 4; i ++ ) {
        if ( float( i ) >= wtGlow.w ) break;
        vec3 A = vec3( wtSize.x * ( ( 2.0 * float( i ) + 1.0 ) / wtGlow.w - 1.0 ), - min( 0.55, 0.5 * wtSize.z ), - ( WT_ROUND ? wtSize.x : wtSize.y ) );
        vec3 l = A - P;
        float q = dot( l, l );
        sum += c * take * ( 0.4 + 0.6 * clamp( dot( F, l ) / sqrt( q + 1e-4 ), 0.0, 1.0 ) ) * 1.2 / ( 0.3 + q );
        vec3 m = A - vec3( w.x, 0.0, w.y );
        float along = clamp( dot( m, R ), 0.0, t );
        m -= R * along;
        float near = dot( m, m );
        sum += vec3( 0.5 ) * exp( - 0.35 * along ) / ( 1.0 + 26.0 * near ) + vec3( 3.0 ) * ( 1.0 - smoothstep( 0.07, 0.1, sqrt( near ) ) ) * step( t - 0.02, along );
      }
      totalEmissiveRadiance += wtGlow.rgb * sum * ( 0.75 + 0.25 * net );
    }
    if ( foam > 0.0 || wtFall.z > 0.0 ) {
      float a = textureGrad( wtTile, w * 1.9 + wtTime * vec2( 0.05, 0.03 ), dx * 1.9, dy * 1.9 ).a;
      float b = textureGrad( wtTile, WT_TURN * w * 1.3 - wtTime * vec2( 0.04, 0.06 ), WT_TURN * dx * 1.3, WT_TURN * dy * 1.3 ).a;
      float much = max( foam, wtFall.z * ( 0.3 + 0.7 * smoothstep( 0.32, 0.72, sfNoise( w * 2.9 + wtTime * 0.35 ) ) ) );
      float f = max( a, b );
      float white = smoothstep( 1.0 - 0.72 * much, 1.16 - 0.5 * much, f ) * smoothstep( 0.02, 0.3, much );
      // Water full of air is pale; bubbles on top are white, darker between them
      wtB += vec3( 0.1, 0.17, 0.18 ) * much;
      wtC = mix( wtC, vec3( 0.5 + 0.42 * f ), white * 0.9 );
      wtB *= 1.0 - white * 0.9;
      wtSun = mix( wtSun, 1.0, white );
      wtSky = mix( wtSky, 1.0, white );
    }
    normal = normalize( up - vWtX * s.x - vWtZ * s.y );
    // Waves finer than a pixel spread the light they mirror
    roughnessFactor = 0.06 + 0.24 * smoothstep( 0.006, 0.05, px / size ) * wtLook.y * 5.0;
  }
  if ( dry > 0.0 ) {
    // The wall above the water, or the post in the middle
    float ta = wtOut( p, V.xz, wtSize.xy, face );
    float tp = wtPost( p, V.xz );
    if ( tp < ta ) {
      ta = tp;
      face = ( p + V.xz * tp ) / wtForm.w;
    }
    vec2 h = p + V.xz * ta;
    float d = min( - V.y * ta, drop );
    vec2 o = h + L.xz / L.y * d;
    float wet = smoothstep( drop - 0.035, drop - 0.01, d );
    wtSun = mix( wtSun, smoothstep( - 0.01, 0.01, wtIn( o ) ), dry );
    wtSky = mix( wtSky, 0.75, dry );
    wtC = mix( wtC, wtBand * mix( 1.0, 0.72, wet ), dry );
    wtB *= 1.0 - dry;
    wtMirror *= 1.0 - dry;
    totalEmissiveRadiance *= 1.0 - dry;
    normal = normalize( mix( normal, vWtX * face.x + vWtZ * face.y, dry ) );
    roughnessFactor = mix( roughnessFactor, mix( 0.5, 0.25, wet ), dry );
  }
}`

/** Material of a basin's flat mesh (basinPlane) and what moves in it */
class Basin {
  readonly material: THREE.MeshStandardMaterial
  private readonly look: BasinLook
  private readonly waves: THREE.Vector4
  private readonly fall = new THREE.Vector3()
  private readonly glow = new THREE.Vector4()
  /** Its pump runs (0-1) */
  private run = -1

  constructor(o: BasinLook) {
    this.look = o
    const steps = o.steps ?? 0
    this.waves = new THREE.Vector4(o.tile ?? 0, 0, o.size ?? 1, 1)
    const uniforms = {
      wtSize: { value: new THREE.Vector4(o.half[0], o.half[1], o.deep, o.drop ?? 0) },
      wtForm: { value: new THREE.Vector4(steps, steps ? o.deep / (steps + 1) : 0, o.bench ? 0.36 : 0, o.post ?? 0) },
      wtLadder: { value: new THREE.Vector4(o.ladder?.[0] ?? 0, o.ladder?.[1] ?? 0, 0, o.ladder ? Math.min(0.95, o.deep - 0.2) : 0) },
      wtLook: { value: this.waves },
      wtFall: { value: this.fall },
      wtWall: { value: new THREE.Color(o.wall) },
      wtBand: { value: new THREE.Color(o.band ?? o.wall) },
      wtTake: { value: new THREE.Vector3(...o.take) },
      wtBody: { value: new THREE.Color(o.body) },
      wtGlow: { value: this.glow },
    }
    this.material = waterMaterial('basin', uniforms, { varying: VARYING, vert: VERT, decl: DECL, main: MAIN })
  }

  private set(run: number) {
    const o = this.look
    this.run = run
    this.waves.y = WAVE * (o.still + (o.moved - o.still) * run)
    this.fall.set(o.falls ?? 0, o.falls ? run : 0, (o.foam ?? 0) * run)
  }

  /** Waves, foam and rings ease with the pump; true while they do */
  step(on: boolean, dt: number) {
    const to = on ? 1 : 0
    if (this.run === to) return false
    const d = to - this.run
    // Seen for the first time: as it is
    this.set(this.run < 0 || Math.abs(d) < 0.01 ? to : this.run + d * Math.min(1, Math.min(dt, 0.1) * 1.8))
    return true
  }

  light(color: string, level: number) {
    const c = new THREE.Color(color).multiplyScalar(level)
    this.glow.set(c.r, c.g, c.b, level > 0 ? (this.look.lamps ?? 0) : 0)
  }
}

/** Water in a basin: the material for its flat mesh (basinPlane). on: its pump or its jets run; light: its lamps */
export function useBasin(look: BasinLook, on: boolean, light?: { color: string; level: number } | null) {
  const key = JSON.stringify(look)
  const basin = useMemo(() => new Basin(JSON.parse(key) as BasinLook), [key])
  useEffect(() => () => basin.material.dispose(), [basin])
  const invalidate = useThree((s) => s.invalidate)
  useAmbient(on, true)
  const color = light?.color ?? '#000000'
  const level = light?.level ?? 0
  useLayoutEffect(() => {
    basin.light(color, level)
    basin.step(on, 0)
    invalidate()
  }, [basin, color, level, on, invalidate])
  useFrame((state, dt) => {
    if (basin.step(on, dt)) state.invalidate()
  })
  return basin.material
}

/** The lamp in the water: the main entity if it is a light that is on, else an extra light that is on; faint by day */
export function lampIn(v: Visual) {
  const day = v.night ? 1 : 0.2
  if (v.bound && v.domain === 'light' && v.on) return { color: v.color, level: Math.max(0.3, v.level) * day }
  const e = v.related.find((x) => domainOf(x.entity_id) === 'light' && isActive(x))
  return e ? { color: lightColor(e), level: Math.max(0.3, lightLevel(e)) * gainOf(v) * day } : null
}

const planes = new Map<string, THREE.BufferGeometry>()
/** The opening of a basin, lying flat: half length and width, or a radius and 0 */
export function basinPlane(half: [number, number]) {
  const key = half.map((x) => x.toFixed(3)).join('x')
  let g = planes.get(key)
  if (!g) {
    g = half[1] > 0 ? new THREE.PlaneGeometry(half[0] * 2, half[1] * 2) : new THREE.CircleGeometry(half[0], 56)
    g.rotateX(-Math.PI / 2)
    planes.set(key, g)
  }
  return g
}
