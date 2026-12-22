import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { AID } from './common'
import { Glow, useAmbient } from './effects'

/*
 * Fire: one sheet that faces the camera, its tongues drawn in the fragment shader from rising noise. Used by every
 * fireplace, stove, oven and fire pit; frames only while it burns.
 */

const time = { value: 0 }
let sheet: THREE.PlaneGeometry | null = null
let fire: THREE.ShaderMaterial | null = null

const NOISE = /* glsl */ `
  float h( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
  float n( vec2 p ) {
    vec2 i = floor( p );
    vec2 f = fract( p );
    f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( h( i ), h( i + vec2( 1.0, 0.0 ) ), f.x ), mix( h( i + vec2( 0.0, 1.0 ) ), h( i + 1.0 ), f.x ), f.y );
  }`

function fireMaterial() {
  return (fire ??= new THREE.ShaderMaterial({
    uniforms: { uTime: time },
    // Turned around the vertical axis toward the camera (the camera sits at the origin of view space), tipped back a little
    // so it still shows from above. The seed comes from its place: two fires never burn alike
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        vUv = uv;
        vec4 at = modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
        vSeed = fract( at.x * 0.37 + at.z * 0.71 ) * 40.0;
        vec2 size = vec2( length( modelMatrix[ 0 ].xyz ), length( modelMatrix[ 1 ].xyz ) );
        vec4 mv = viewMatrix * at;
        vec3 up = normalize( mix( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz, vec3( 0.0, 1.0, 0.0 ), 0.35 ) );
        vec3 right = normalize( cross( up, - mv.xyz ) );
        mv.xyz += right * position.x * size.x + up * ( position.y + 0.5 ) * size.y;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying float vSeed;
      ${NOISE}
      void main() {
        float x = vUv.x * 2.0 - 1.0;
        float y = vUv.y;
        float t = uTime + vSeed;
        float a = n( vec2( x * 1.6 + vSeed, y * 1.7 - t * 1.5 ) );
        float b = n( vec2( x * 4.2 - vSeed, y * 3.4 - t * 2.6 ) );
        float lick = ( a - 0.5 ) * 1.1 + ( b - 0.5 ) * 0.5;
        // Wide at the bottom, tongues of different height that lean where the air takes them
        float tongues = 0.62 + 0.3 * n( vec2( x * 2.6 + vSeed * 3.0, t * 0.9 ) ) - 0.45 * x * x;
        float edge = 1.0 - abs( x + lick * y * 0.7 ) / mix( 0.92, 0.3, y );
        float body = smoothstep( 0.0, 0.5, edge ) * smoothstep( tongues, tongues * 0.35, y + lick * 0.3 );
        float heat = clamp( body * ( 1.25 - y * 1.05 ) + ( b - 0.5 ) * 0.25 * body, 0.0, 1.0 );
        vec3 c = mix( vec3( 0.62, 0.09, 0.01 ), vec3( 1.0, 0.36, 0.05 ), smoothstep( 0.05, 0.45, heat ) );
        c = mix( c, vec3( 1.0, 0.83, 0.42 ), smoothstep( 0.45, 0.95, heat ) );
        gl_FragColor = vec4( c * ( 0.7 + 0.8 * heat ), body * smoothstep( 0.0, 0.06, y + 0.02 ) );
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    // Adds its light, and covers what is behind a little: visible by day in front of a bright wall too
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    toneMapped: false,
  }))
}

/** Flames from y up, w wide and h high; mounted only while it burns */
export function Fire({ position = [0, 0, 0], w = 0.6, h = 0.4, night, halo = 1 }: { position?: [number, number, number]; w?: number; h?: number; night: boolean; halo?: number }) {
  useAmbient(true)
  useFrame(({ clock }) => {
    time.value = clock.elapsedTime
  })
  sheet ??= new THREE.PlaneGeometry(1, 1)
  return (
    <group position={position}>
      <mesh geometry={sheet} material={fireMaterial()} scale={[w, h, 1]} renderOrder={10} frustumCulled={false} {...AID} />
      {halo > 0 && <Glow position={[0, h * 0.35, 0.05]} color="#ff8a3d" opacity={(night ? 0.5 : 0.18) * halo} size={Math.max(w, h) * 2} />}
    </group>
  )
}
