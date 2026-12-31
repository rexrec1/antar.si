import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { DEEPER, deeper } from './layers'
import { waterMaterial } from './water'

/*
 * A pond (the floor "water"): its ground falls away from the shore, pebbles near it, silt farther out, seen through water
 * that gets darker with its depth (kit/water.ts). The shore is where the ground around it begins: ponds that touch are one.
 */

/** The shore as lines from (x, z) to (x, z), in meters from the corner that the floor's uv count from (kit/surface.ts > floorSlab) */
export type Shore = [number, number, number, number][]

/** Lines the shader takes; a pond of many parts has short ones left over, which are dropped */
const LINES = 20
/** How deep it gets (m), and how far from the shore */
const DEEP = 0.75
const SLOPE = 1.15

const VARYING = /* glsl */ `
varying vec2 vWtAt;
varying vec3 vWtWay;`
const VERT = /* glsl */ `
  vWtAt = uv;
  vWtWay = position - ( inverse( modelViewMatrix ) * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;`

const DECL = /* glsl */ `
uniform vec4 pdLine[ ${LINES} ];
uniform int pdLines;
/** Meters from the shore, with round corners */
float pdShore( vec2 p ) {
  float s = 0.0;
  for ( int i = 0; i < ${LINES}; i ++ ) {
    if ( i >= pdLines ) break;
    vec2 a = p - pdLine[ i ].xy;
    vec2 b = pdLine[ i ].zw - pdLine[ i ].xy;
    s += exp( - 6.0 * length( a - b * clamp( dot( a, b ) / dot( b, b ), 0.0, 1.0 ) ) );
  }
  return max( - log( s + 1e-6 ) / 6.0 - 0.08, 0.0 );
}
float pdDeep( vec2 p ) {
  float d = pdShore( p );
  return 0.05 + ${DEEP.toFixed(2)} * smoothstep( 0.0, ${SLOPE.toFixed(2)}, d + 0.16 * ( sfNoise( p * 1.3 ) - 0.5 ) * min( d * 2.0, 1.0 ) );
}
/** Pebbles: each a cell with a point somewhere in it, darker in between */
vec3 pdStones( vec2 q, float px ) {
  vec2 c = q / 0.12;
  vec2 id = floor( c );
  float a = 9.0;
  float b = 9.0;
  vec2 best = id;
  for ( int j = - 1; j <= 1; j ++ ) for ( int i = - 1; i <= 1; i ++ ) {
    vec2 o = id + vec2( float( i ), float( j ) );
    vec2 r = o + 0.5 + 0.7 * ( vec2( sfHash( o + 0.5 ), sfHash( o + 37.5 ) ) - 0.5 ) - c;
    float d = dot( r, r );
    if ( d < a ) {
      b = a;
      a = d;
      best = o;
    } else b = min( b, d );
  }
  float gap = smoothstep( 0.0, 0.3, sqrt( b ) - sqrt( a ) ) * ( 1.0 - 0.7 * a );
  float t = sfHash( best + 11.5 );
  vec3 tone = mix( mix( vec3( 0.2, 0.18, 0.15 ), vec3( 0.42, 0.37, 0.29 ), t ), vec3( 0.5, 0.49, 0.46 ), step( 0.72, sfHash( best + 71.5 ) ) );
  return mix( vec3( 0.27, 0.245, 0.2 ), tone * mix( 0.42, 1.12, gap ), sfFade( 8.0, px ) );
}`

const MAIN = /* glsl */ `
{
  vec3 up = normal;
  vec3 ax = normalize( ( viewMatrix * vec4( 1.0, 0.0, 0.0, 0.0 ) ).xyz );
  vec3 az = normalize( ( viewMatrix * vec4( 0.0, 0.0, 1.0, 0.0 ) ).xyz );
  vec3 V = normalize( vWtWay );
  V.y = min( V.y, - 0.02 );
  vec2 w = vWtAt;
  vec2 dx = dFdx( w );
  vec2 dy = dFdy( w );
  float px = max( length( dx ), length( dy ) );
  vec3 Lw = refract( - wtSunAt( ax, up, az ), vec3( 0.0, 1.0, 0.0 ), 0.75 );
  vec2 s = wtSlope( w, dx, dy, wtTime, 0.75 ) * 0.04 + wtRain( w, px );
  vec3 n = normalize( vec3( - s.x, 1.0, - s.y ) );
  vec3 R = refract( V, normalize( vec3( - 0.6 * s.x, 1.0, - 0.6 * s.y ) ), 0.75 );
  // Where the eye's ray meets the ground: from the depth below it, twice better
  float d = pdDeep( w );
  d = pdDeep( w + R.xz * ( 0.75 * d / - R.y ) );
  vec2 h = w + R.xz * ( d / - R.y );
  float t = d / - R.y;
  float silt = smoothstep( 0.22, 0.62, d + 0.2 * ( sfNoise( h * 3.1 ) - 0.5 ) );
  vec3 c = mix( pdStones( h, px ), vec3( 0.13, 0.125, 0.085 ) * ( 0.8 + 0.4 * sfNoise( h * 5.0 ) ), silt );
  float back = d / - Lw.y;
  // The deeper, the more of the light is scattered on its way
  wtSun = mix( 1.0, wtNet( h - Lw.xz * back, dx, dy, wtTime, 0.62 ), smoothstep( 0.02, 0.2, d ) * ( 1.0 - 0.75 * smoothstep( 0.25, 0.75, d ) ) );
  wtSky = 0.95;
  wtLook1( V, n );
  wtC = c * exp( - vec3( 1.15, 0.42, 0.62 ) * ( t + 0.8 * back ) ) * ( 1.0 - wtMirror );
  wtB = vec3( 0.018, 0.066, 0.068 ) * ( 1.0 - exp( - 1.6 * t ) ) * ( 1.0 - wtMirror );
  normal = normalize( up - ax * s.x - az * s.y );
  roughnessFactor = 0.06 + 0.1 * smoothstep( 0.006, 0.05, px );
}`

function pondMaterial(shore: Shore) {
  const lines = shore
    .filter((l) => Math.hypot(l[2] - l[0], l[3] - l[1]) > 0.01)
    .sort((a, b) => Math.hypot(b[2] - b[0], b[3] - b[1]) - Math.hypot(a[2] - a[0], a[3] - a[1]))
    .slice(0, LINES)
  const m = waterMaterial(
    'pond',
    { pdLine: { value: Array.from({ length: LINES }, (_, i) => new THREE.Vector4(...(lines[i] ?? [0, 0, 1, 0]))) }, pdLines: { value: lines.length } },
    { varying: VARYING, vert: VERT, decl: DECL, main: MAIN },
  )
  return deeper(m, DEEPER.floor)
}

/** Material of a pond's top face; shore as text (JSON), so it is made anew only when the shore changes */
export function usePond(shore: string) {
  const m = useMemo(() => pondMaterial(JSON.parse(shore) as Shore), [shore])
  useEffect(() => () => m.dispose(), [m])
  return m
}
