import * as THREE from 'three'
import { apart } from './daylight'

/*
 * Studio environment: what glossy and matte surfaces mirror and are softly lit by (scene.environment). Nothing is loaded:
 * a sky gradient with a few soft light panels is computed in a shader and prefiltered once per renderer and time of day
 * (three's PMREM). Metal, glass, polished floors and screens get their reflections from it; without it steel was gray
 * plastic. The room lamps come on top (scene/roomLights.ts). Between two times of day their pictures are mixed (EnvironmentMix):
 * prefiltering only adds light up, so the mix of two of them is the same as one of the mixed sky, for next to nothing.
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

/** day and night, and between them a low sun (its key light comes from where the sun stands) and the sky after it has set */
export type EnvLook = 'day' | 'low' | 'dusk' | 'night'
interface Studio {
  zenith: readonly number[]
  horizon: readonly number[]
  ground: readonly number[]
  key: readonly number[]
  keyColor: readonly number[]
  fill: readonly number[]
  strip: readonly number[]
}
const LOOK: Record<EnvLook, Studio> = {
  day: { zenith: [0.72, 0.82, 1.0], horizon: [1.0, 0.985, 0.96], ground: [0.5, 0.47, 0.43], key: [0.56, 0.76, 0.6], keyColor: [5.2, 4.7, 4.0], fill: [0.9, 1.05, 1.3], strip: [2.4, 2.5, 2.7] },
  low: { zenith: [0.5, 0.62, 0.92], horizon: [1.25, 0.88, 0.6], ground: [0.42, 0.34, 0.27], key: [0.56, 0.3, 0.6], keyColor: [7.5, 4.4, 1.9], fill: [0.7, 0.8, 1.15], strip: [2.2, 1.75, 1.45] },
  dusk: { zenith: [0.2, 0.26, 0.5], horizon: [0.86, 0.5, 0.48], ground: [0.13, 0.12, 0.15], key: [0.56, 0.2, 0.6], keyColor: [2.3, 1.0, 0.72], fill: [0.3, 0.36, 0.62], strip: [0.85, 0.7, 0.85] },
  night: { zenith: [0.06, 0.075, 0.12], horizon: [0.15, 0.17, 0.23], ground: [0.035, 0.035, 0.042], key: [-0.45, 0.8, 0.4], keyColor: [1.1, 1.25, 1.65], fill: [0.12, 0.135, 0.19], strip: [0.4, 0.43, 0.55] },
}

const vec = (a: readonly number[]) => ({ value: new THREE.Vector3(a[0], a[1], a[2]) })

/** The prefiltered environment for a renderer; size: edge of the largest cube face (128 is plenty for soft panels); towards: where the low sun stands */
export function makeEnvironment(gl: THREE.WebGLRenderer, look: EnvLook, size = 128, towards?: THREE.Vector3): THREE.WebGLRenderTarget {
  const l = towards ? { ...LOOK[look], key: [towards.x, LOOK[look].key[1], towards.z] } : LOOK[look]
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

/** So far may the low sun have moved on before its environment is made again (cosine of the angle) */
const MOVED = Math.cos((12 * Math.PI) / 180)

/** The environment of any time of day: one of the four looks as it is, or a mix of them in a picture of its own */
export class EnvironmentMix {
  private made: Partial<Record<EnvLook, THREE.WebGLRenderTarget>> = {}
  private from = new THREE.Vector3()
  private target: THREE.WebGLRenderTarget | null = null
  private shown = new THREE.Vector4(-1, 0, 0, 0)
  private quad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vAt;\nvoid main() {\n  vAt = uv;\n  gl_Position = vec4( position.xy, 0.0, 1.0 );\n}',
      fragmentShader: `uniform sampler2D a;
uniform sampler2D b;
uniform sampler2D c;
uniform sampler2D d;
uniform vec4 mixed;
varying vec2 vAt;
void main() {
  gl_FragColor = mixed.x * texture2D( a, vAt ) + mixed.y * texture2D( b, vAt ) + mixed.z * texture2D( c, vAt ) + mixed.w * texture2D( d, vAt );
}`,
      uniforms: { a: { value: null }, b: { value: null }, c: { value: null }, d: { value: null }, mixed: { value: new THREE.Vector4() } },
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    }),
  )
  private scene = new THREE.Scene()
  private camera = new THREE.Camera()
  private gl: THREE.WebGLRenderer

  constructor(gl: THREE.WebGLRenderer) {
    this.gl = gl
    this.quad.frustumCulled = false
    this.scene.add(this.quad)
    this.of('day')
    this.of('night')
  }

  private of(look: EnvLook, sun?: THREE.Vector3) {
    return (this.made[look] ??= makeEnvironment(this.gl, look, undefined, sun))
  }

  /** mix: how much of day, low sun, dusk and night; sun: direction towards it */
  texture(mix: THREE.Vector4, sun: THREE.Vector3): THREE.Texture {
    if (mix.x > 0.999) return this.of('day').texture
    if (mix.w > 0.999) return this.of('night').texture
    const flat = Math.hypot(sun.x, sun.z) || 1
    const low = mix.y > 0.001 || mix.z > 0.001
    if (low && (this.from.lengthSq() === 0 || (this.from.x * sun.x + this.from.z * sun.z) / flat < MOVED)) {
      this.from.set(sun.x / flat, 0, sun.z / flat)
      for (const look of ['low', 'dusk'] as const) {
        this.made[look]?.dispose()
        delete this.made[look]
      }
      this.shown.x = -1
    }
    const day = this.of('day')
    if (this.target && apart(this.shown, mix) < 0.004) return this.target.texture
    this.shown.copy(mix)
    if (!this.target) {
      // The same kind of picture as three's own (PMREMGenerator)
      const { LinearFilter: f, HalfFloatType: type, LinearSRGBColorSpace: colorSpace } = THREE
      this.target = new THREE.WebGLRenderTarget(day.width, day.height, { type, magFilter: f, minFilter: f, colorSpace, generateMipmaps: false, depthBuffer: false })
      this.target.texture.mapping = day.texture.mapping
      this.target.texture.name = 'environment'
    }
    const u = this.quad.material.uniforms
    u.a.value = day.texture
    u.b.value = low ? this.of('low', this.from).texture : day.texture
    u.c.value = low ? this.of('dusk', this.from).texture : day.texture
    u.d.value = this.of('night').texture
    u.mixed.value.copy(mix)
    const { gl } = this
    const was = gl.getRenderTarget()
    gl.setRenderTarget(this.target)
    gl.render(this.scene, this.camera)
    gl.setRenderTarget(was)
    return this.target.texture
  }

  dispose() {
    for (const t of Object.values(this.made)) t.dispose()
    this.target?.dispose()
    this.quad.geometry.dispose()
    this.quad.material.dispose()
  }
}
