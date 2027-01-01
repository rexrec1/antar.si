import * as THREE from 'three'
import { DEEPER, deeper } from './kit/layers'
import { patched, SURFACE_GLSL } from './kit/surface'

/*
 * The ground around the home: a studio floor. It is lit and takes the shadows near the house and melts into the
 * background a little farther out, so the home stands on a soft pool of light instead of on an endless plane. In edit mode
 * a grid of dots a meter apart gives the scale. In walk mode it is plain ground up to the horizon (Scene > FogRange).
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

/** Towards a low sun the background glows, on the other side it is cooler */
export function setGroundGlow(sun: THREE.Vector3, glow: THREE.Color, cool: THREE.Color) {
  const flat = Math.hypot(sun.x, sun.z) || 1
  uniforms.gdSun.value.set(sun.x / flat, sun.z / flat)
  uniforms.gdGlow.value.copy(glow)
  uniforms.gdCool.value.copy(cool)
}

export function groundMaterial() {
  // Dithered: the pool of light fades over a hundred meters in a few steps of gray
  const m = deeper(new THREE.MeshStandardMaterial({ roughness: 1, dithering: true }), DEEPER.ground)
  // Its snow comes with its color (EditLayer.tsx > tintGround)
  m.defines = { ...m.defines, HS_DRY: '' }
  patched(m, 'ground', (f) =>
    f
      .replace('#include <common>', `#include <common>\nuniform vec2 gdCenter;\nuniform vec2 gdPool;\nuniform vec2 gdSun;\nuniform vec3 gdGlow;\nuniform vec3 gdCool;\nuniform float gdStudio;\nuniform float gdDots;${SURFACE_GLSL}`)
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
    float gdSide = 0.5 + 0.5 * dot( vHsWorld.xz - gdCenter, gdSun ) / max( gdD, 0.001 );
    vec3 gdSky = fogColor * mix( mix( vec3( 1.0 ), gdCool, pow( 1.0 - gdSide, 2.0 ) ), gdGlow, pow( gdSide, 3.0 ) );
    gl_FragColor.rgb = mix( gl_FragColor.rgb, gdSky, gdFar * gdStudio );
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
