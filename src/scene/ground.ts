import * as THREE from 'three'
import { DEEPER, deeper } from './kit/layers'
import { patched, SURFACE_GLSL } from './kit/surface'

/*
 * The ground around the home: a studio floor. It is lit and takes the shadows near the house and melts into the
 * background a little farther out, so the home stands on a soft pool of light instead of on an endless plane. In edit mode
 * a grid of dots a meter apart gives the scale. In walk mode it is plain ground up to the horizon (Scene > FogRange).
 *
 * While the sun is low the background is not one color: it glows on the side of the sun and is cooler on the other. The
 * ground has those colors where it melts into it, and what is seen above the horizon goes on with them (backdropMaterial).
 */

const uniforms = {
  /** Center of the home; where the ground starts to melt into the background and where it is gone (m) */
  gdCenter: { value: new THREE.Vector2() },
  gdPool: { value: new THREE.Vector2(20, 60) },
  /** The side of the background where a low sun stands, and its colors towards it and away from it (daylight.ts) */
  gdSun: { value: new THREE.Vector2(0, 1) },
  gdGlow: { value: new THREE.Color(1, 1, 1) },
  gdCool: { value: new THREE.Color(1, 1, 1) },
  /** 1 bird's eye view, 0 walk mode */
  gdStudio: { value: 1 },
  gdDots: { value: 0 },
}

export function setGround(at: { x: number; z: number; r: number }, studio: boolean, dots: boolean) {
  uniforms.gdCenter.value.set(at.x, at.z)
  uniforms.gdPool.value.set(at.r * 0.75 + 2, at.r * 2 + 10)
  uniforms.gdStudio.value = studio ? 1 : 0
  uniforms.gdDots.value = dots ? 1 : 0
}

/** The color of the background bg on the side of the sky where q (from the home, on the ground) lies */
const GLOW_GLSL = /* glsl */ `
uniform vec2 gdCenter;
uniform vec2 gdSun;
uniform vec3 gdGlow;
uniform vec3 gdCool;
vec3 gdSky( vec3 bg, vec2 q ) {
  float s = 0.5 + 0.5 * dot( q, gdSun ) / max( length( q ), 0.001 );
  return bg * mix( mix( vec3( 1.0 ), gdCool, pow( 1.0 - s, 2.0 ) ), gdGlow, pow( s, 3.0 ) );
}`

let backdrop: THREE.ShaderMaterial | null = null
const isPlain = (c: THREE.Color) => Math.abs(c.r - 1) + Math.abs(c.g - 1) + Math.abs(c.b - 1) < 0.003

/**
 * What is behind everything while the sun is low: a sphere around whoever looks (the camera, or a camera of the home), drawn
 * first. At the horizon it has the color of the ground far out there, higher up the plain color of the background. By day,
 * at night and in the walk, which has a sky of its own, it is not drawn.
 */
export function backdropMaterial() {
  backdrop ??= new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
varying vec3 vDir;
varying vec2 vFrom;
void main() {
  vDir = position;
  vFrom = - ( transpose( mat3( viewMatrix ) ) * viewMatrix[ 3 ].xyz ).xz;
  gl_Position = ( projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 ) ).xyww;
}`,
    fragmentShader: /* glsl */ `
#include <common>
#include <dithering_pars_fragment>
uniform vec3 fogColor;
varying vec3 vDir;
varying vec2 vFrom;${GLOW_GLSL}
void main() {
  vec3 d = normalize( vDir );
  vec3 c = gdSky( fogColor, vFrom - gdCenter + 400.0 * d.xz / max( length( d.xz ), 0.001 ) );
  gl_FragColor = vec4( mix( c, fogColor, smoothstep( 0.0, 0.45, d.y ) ), 1.0 );
  #include <dithering_fragment>
}`,
    // The fog's color comes from the scene, as the ground gets it
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...uniforms },
    fog: true,
    dithering: true,
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    visible: false,
  })
  return backdrop
}

/** Towards a low sun the background glows, on the other side it is cooler */
export function setGroundGlow(sun: THREE.Vector3, glow: THREE.Color, cool: THREE.Color) {
  const flat = Math.hypot(sun.x, sun.z) || 1
  uniforms.gdSun.value.set(sun.x / flat, sun.z / flat)
  uniforms.gdGlow.value.copy(glow)
  uniforms.gdCool.value.copy(cool)
  if (backdrop) backdrop.visible = uniforms.gdStudio.value > 0 && !(isPlain(glow) && isPlain(cool))
}

export function groundMaterial() {
  // Dithered: the pool of light fades over a hundred meters in a few steps of gray
  const m = deeper(new THREE.MeshStandardMaterial({ roughness: 1, dithering: true }), DEEPER.ground)
  // Its snow comes with its color (EditLayer.tsx > tintGround)
  m.defines = { ...m.defines, HS_DRY: '' }
  patched(m, 'ground', (f) =>
    f
      .replace('#include <common>', `#include <common>${GLOW_GLSL}\nuniform vec2 gdPool;\nuniform float gdStudio;\nuniform float gdDots;\n${SURFACE_GLSL}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  float gdD = distance( vHsWorld.xz, gdCenter );
  float gdFar = smoothstep( gdPool.x, gdPool.y, gdD );
  if ( gdDots > 0.0 ) {
    float px = max( length( dFdx( vHsWorld.xz ) ), length( dFdy( vHsWorld.xz ) ) );
    vec2 q = abs( fract( vHsWorld.xz + 0.5 ) - 0.5 );
    float r = max( 0.035, 1.1 * px );
    diffuseColor.rgb *= 1.0 - 0.4 * gdDots * ( 1.0 - smoothstep( r - px, r + px, length( q ) ) ) * ( 1.0 - gdFar ) * sfFade( 3.0, px );
  }`,
      )
      .replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
  #ifdef USE_FOG
    gl_FragColor.rgb = mix( gl_FragColor.rgb, gdSky( fogColor, vHsWorld.xz - gdCenter ), gdFar * gdStudio );
  #endif`,
      ),
  )
  const before = m.onBeforeCompile
  m.onBeforeCompile = (shader, renderer) => {
    before.call(m, shader, renderer)
    Object.assign(shader.uniforms, uniforms)
  }
  return m
}
