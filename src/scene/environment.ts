import * as THREE from 'three'

/*
 * Studio environment: what glossy and matte surfaces mirror and are softly lit by (scene.environment). Nothing is loaded:
 * a sky gradient with a few soft light panels is computed in a shader and prefiltered once per renderer and time of day
 * (three's PMREM). Metal, glass, polished floors and screens get their reflections from it; without it steel was gray
 * plastic. The room lamps come on top (scene/roomLights.ts).
 */

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize( position );
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`

const FRAG = /* glsl */ `
uniform vec3 zenith;
uniform vec3 horizon;
uniform vec3 ground;
uniform vec3 key;
uniform vec3 keyColor;
uniform vec3 fill;
uniform vec3 stripColor;
varying vec3 vDir;
/** Soft light panel: 1 inside a rectangle of half size s around direction c, fading over f */
float panel( vec3 d, vec3 c, vec2 s, float f ) {
  if ( dot( d, c ) <= 0.0 ) return 0.0;
  vec3 r = normalize( cross( abs( c.y ) > 0.95 ? vec3( 0.0, 0.0, 1.0 ) : vec3( 0.0, 1.0, 0.0 ), c ) );
  vec3 u = cross( c, r );
  vec2 q = abs( vec2( dot( d, r ), dot( d, u ) ) / max( dot( d, c ), 1e-3 ) ) - s;
  return ( 1.0 - smoothstep( 0.0, f, max( q.x, q.y ) ) );
}
void main() {
  vec3 d = normalize( vDir );
  vec3 c = d.y > 0.0 ? mix( horizon, zenith, pow( d.y, 0.6 ) ) : mix( horizon * 0.8, ground, min( 1.0, - d.y * 2.6 ) );
  // The key light (sun side), a wide fill opposite and two thin window strips: highlights with an edge, not a blur
  c += keyColor * panel( d, normalize( key ), vec2( 0.42, 0.42 ), 0.12 );
  c += fill * panel( d, normalize( vec3( - 0.75, 0.42, 0.5 ) ), vec2( 0.62, 0.34 ), 0.2 );
  c += stripColor * panel( d, normalize( vec3( 0.15, 0.34, - 1.0 ) ), vec2( 0.95, 0.07 ), 0.05 );
  c += stripColor * panel( d, normalize( vec3( 1.0, 0.3, - 0.35 ) ), vec2( 0.08, 0.5 ), 0.05 );
  gl_FragColor = vec4( c, 1.0 );
}`

const LOOK = {
  day: { zenith: [0.72, 0.82, 1.0], horizon: [1.0, 0.985, 0.96], ground: [0.5, 0.47, 0.43], key: [0.56, 0.76, 0.6], keyColor: [5.2, 4.7, 4.0], fill: [0.9, 1.05, 1.3], strip: [2.4, 2.5, 2.7] },
  night: { zenith: [0.06, 0.075, 0.12], horizon: [0.15, 0.17, 0.23], ground: [0.035, 0.035, 0.042], key: [-0.45, 0.8, 0.4], keyColor: [1.1, 1.25, 1.65], fill: [0.12, 0.135, 0.19], strip: [0.4, 0.43, 0.55] },
} as const

const vec = (a: readonly number[]) => ({ value: new THREE.Vector3(a[0], a[1], a[2]) })

/** The prefiltered environment for a renderer; size: edge of the largest cube face (128 is plenty for soft panels) */
export function makeEnvironment(gl: THREE.WebGLRenderer, night: boolean, size = 128): THREE.WebGLRenderTarget {
  const l = night ? LOOK.night : LOOK.day
  const scene = new THREE.Scene()
  const material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: { zenith: vec(l.zenith), horizon: vec(l.horizon), ground: vec(l.ground), key: vec(l.key), keyColor: vec(l.keyColor), fill: vec(l.fill), stripColor: vec(l.strip) },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  })
  const geometry = new THREE.SphereGeometry(10, 32, 16)
  scene.add(new THREE.Mesh(geometry, material))
  const pmrem = new THREE.PMREMGenerator(gl)
  const target = pmrem.fromScene(scene, 0, 0.1, 50, { size })
  pmrem.dispose()
  geometry.dispose()
  material.dispose()
  return target
}
