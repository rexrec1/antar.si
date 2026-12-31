import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { bake } from './bake'
import { ARM, BONES, BROW, EYE, FRAMES, HEAD_Y, HEAD_Z, HIP_Y, LEG, SHOULDER_Y, SPREAD, TAIL, TRUNK, type Bone } from './humanFrame'
import type { Look } from './humanLook'
import { patched, SURFACE_GLSL } from './kit/surface'
import { EarlySkeleton } from './sendFirst'

/*
 * People as three.js sees them: the bones (measures in humanFrame.ts), the one mesh that bends with them (its shape comes
 * from humanShape.ts), the material that knows skin, cloth and hair, and the things they hold. Looks in humanLook.ts, the
 * sculpting in humanBody.ts, motion in humanAnim.ts.
 */

/* ---------- material ---------- */

const FIN_PARS = /* glsl */ `
varying vec4 vFin;
varying vec3 vRest;
varying vec4 vWay;`

/**
 * Knitted and striped cloth and hair, close up. Stitches, ribs and stripes run around the trunk, the neck and the arms (vRest: the point on the
 * resting body); single hairs run along their lock (vFin.xy: across and along it, vWay.w how broad it is) and catch the light one by one: hsHair is
 * how far a hair stands out, from which the normal is bent below.
 */
const CLOTH_GLSL = /* glsl */ `
float hsHair = 0.0;
{
  float kind = floor( vFin.z * 8.0 + 0.5 );
  if ( kind > 3.5 ) {
    float u = vFin.x * 2.0 * ( 1.0 + 7.0 * vWay.w );
    float w = fwidth( u );
    float s = vFin.y * 1.6;
    // Where one lock ends on another the two do not fit together: smooth there
    float px = length( fwidth( vRest ) ) + 1e-7;
    float calm = smoothstep( 95.0, 50.0, w / px ) * smoothstep( 32.0, 14.0, fwidth( vFin.y ) / px );
    float clump = ( sfNoise( vec2( u * 4.0, s * 0.8 ) ) - 0.5 ) * calm;
    float thin = ( sfNoise( vec2( u * 14.0, s * 1.4 + 9.0 ) ) - 0.5 ) * sfFade( 14.0, w ) * calm;
    float single = ( sfNoise( vec2( u * 46.0, s * 2.0 + 31.0 ) ) - 0.5 ) * sfFade( 46.0, w ) * calm;
    hsHair = clump * 2.2 + thin * 1.1 + single * 0.6;
    diffuseColor.rgb *= 1.0 + 0.2 * clump + 0.17 * thin + 0.17 * single;
  } else if ( kind > 0.5 && kind < 2.5 ) {
    float px = length( fwidth( vRest ) );
    vec2 a = vec2( abs( vRest.x ) - ${(0.15).toFixed(3)}, vRest.y - ${SHOULDER_Y.toFixed(3)} );
    float down = a.x * ${Math.sin(SPREAD).toFixed(4)} - a.y * ${Math.cos(SPREAD).toFixed(4)};
    float over = a.x * ${Math.cos(SPREAD).toFixed(4)} + a.y * ${Math.sin(SPREAD).toFixed(4)};
    bool arm = abs( vRest.x ) > 0.175 && down > 0.06;
    float turn = arm ? atan( vRest.z, over ) : atan( vRest.x, vRest.z );
    float count = arm ? 34.0 : vRest.y > ${(SHOULDER_Y + 0.03).toFixed(3)} ? 52.0 : 112.0;
    float along = arm ? down : vRest.y;
    float u = turn / 6.2831853 * count;
    float wide = arm ? 0.0085 : 0.0072;
    float seen = sfFade( 1.0 / wide, px );
    if ( kind < 1.5 ) {
      // Two slanted halves of every stitch
      float v = along / ( wide * 0.85 ) + abs( fract( u ) - 0.5 ) * 1.3;
      float s = 0.5 + 0.5 * sin( v * 6.2831853 );
      float r = abs( fract( u ) - 0.5 ) * 2.0;
      diffuseColor.rgb *= mix( 0.95, mix( 0.84, 1.04, s * 0.65 + 0.35 ) * mix( 1.0, 0.88, r * r * r ), seen );
    } else {
      float r = 0.5 + 0.5 * cos( u * 6.2831853 );
      diffuseColor.rgb *= mix( 0.92, mix( 0.76, 1.05, smoothstep( 0.0, 0.7, r ) ), seen );
    }
  } else if ( kind > 2.5 ) {
    // Stripes of 12 mm around the trunk and the sleeves, up to the chest
    float u = ( vRest.y + max( 0.0, abs( vRest.x ) - 0.15 ) * 0.45 ) / 0.0314;
    float w = fwidth( u );
    float line = 1.0 - smoothstep( 0.19 - w * 0.6, 0.19 + w * 0.6, abs( fract( u + 0.25 ) - 0.5 ) );
    line = mix( 0.38, line, 1.0 - smoothstep( 0.4, 1.0, w ) ) * step( vRest.y, 1.28 );
    diffuseColor.rgb *= mix( vec3( 1.0 ), vWay.xyz * vWay.xyz, line );
  }
}`

/** Bends the normal where a hair stands out (like a bump map, from the difference to the next pixel) */
const HAIR_GLSL = /* glsl */ `
if ( vFin.z > 0.45 ) {
  vec3 hP = - vViewPosition;
  vec3 hX = dFdx( hP );
  vec3 hY = dFdy( hP );
  vec3 hA = cross( hY, normal );
  vec3 hB = cross( normal, hX );
  float hD = dot( hX, hA );
  vec3 hG = sign( hD ) * ( dFdx( hsHair ) * hA + dFdy( hsHair ) * hB ) * 0.0008;
  normal = normalize( abs( hD ) * normal - clamp( hG, - abs( hD ) * 1.2, abs( hD ) * 1.2 ) );
}`

/**
 * Light on hair: a bright band across the locks (each hair is a thin cylinder that reflects in a cone around its own
 * direction, vWay): a narrow one of the color of the light and a wider one of the color of the hair.
 */
const SHINE_GLSL = /* glsl */ `
#if NUM_DIR_LIGHTS > 0
if ( vFin.z > 0.45 ) {
  vec3 sT = normalize( vWay.xyz + 1e-5 );
  vec3 sH = normalize( directLight.direction + geometryViewDir );
  float a = dot( normalize( sT + normal * ( 0.1 + 0.16 * hsHair ) ), sH );
  float b = dot( normalize( sT - normal * ( 0.2 - 0.16 * hsHair ) ), sH );
  float lit = saturate( dot( normal, directLight.direction ) * 0.7 + 0.3 );
  reflectedLight.directSpecular += directLight.color * lit * ( 0.022 * pow( max( 0.0, 1.0 - a * a ), 40.0 ) + diffuseColor.rgb * 0.34 * pow( max( 0.0, 1.0 - b * b ), 12.0 ) );
}
#endif`

/** Skin, cloth and hair of the people: colors, roughness and pattern come with the points of the mesh */
export const bodyMaterial = patched(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0 }), 'human', (f) =>
  f
    .replace('#include <common>', `#include <common>\n${FIN_PARS}\n${SURFACE_GLSL}`)
    .replace('#include <color_fragment>', `#include <color_fragment>\n${CLOTH_GLSL}`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFin.z > 0.45 ? 0.62 : vFin.x;')
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${HAIR_GLSL}`)
    .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>\n${SHINE_GLSL}`)
    // Cloth catches light at its edge; so does skin, but warmer, as light passes through it there
    .replace(
      '#include <opaque_fragment>',
      `{
  // Light goes into skin and comes out again beside it: soft and red in the shade
  outgoingLight += vFin.w * reflectedLight.indirectDiffuse * vec3( 0.3, 0.17, 0.13 );
  float rim = pow( 1.0 - saturate( dot( normal, geometryViewDir ) ), 3.0 );
  outgoingLight += totalDiffuse * rim * ( ( vFin.z > 0.45 ? 0.3 : vFin.y ) * 0.5 + vFin.w * vec3( 0.42, 0.16, 0.1 ) );
}
#include <opaque_fragment>`,
    ),
)
// Snow stays on what stands still (roomLights.ts > FRAG_WEATHER)
bodyMaterial.defines = { ...bodyMaterial.defines, HS_DRY: '', HS_ALIVE: '' }
const withRest = bodyMaterial.onBeforeCompile
bodyMaterial.onBeforeCompile = (shader, renderer) => {
  withRest.call(bodyMaterial, shader, renderer)
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\nattribute vec4 fin;\nattribute vec4 way;\n${FIN_PARS}`)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFin = fin;\nvRest = position;')
    .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>\nvec4 hairWay = vec4( way.xyz, 0.0 );\n#ifdef USE_SKINNING\nhairWay = skinMatrix * hairWay;\n#endif\nvWay = abs( fin.z * 8.0 - 3.0 ) < 0.5 ? way : vec4( normalMatrix * hairWay.xyz, way.w );`)
}

/** Things in the hands: plain vertex colors */
export const propMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0 })
propMaterial.defines = { ...propMaterial.defines, HS_DRY: '', HS_ALIVE: '' }

/* ---------- bones ---------- */

/** What each bone hangs on and where, for a figure of this look */
function joints(look: Look): Record<Bone, [parent: Bone | null, x: number, y: number, z: number]> {
  const { shoulder, hip, head } = FRAMES[look.kind]
  const T = TRUNK
  const both = (s: 1 | -1) => ({
    eye: ['head', s * EYE.x * head, EYE.y * head, EYE.z * head] as [Bone, number, number, number],
    brow: ['head', s * BROW.x * head, BROW.y * head, BROW.z * head] as [Bone, number, number, number],
    thigh: ['hips', s * hip, 0, 0] as [Bone, number, number, number],
    arm: ['chest', s * shoulder, T.shoulder, -0.005] as [Bone, number, number, number],
  })
  const [n, p] = [both(-1), both(1)]
  return {
    hips: [null, 0, HIP_Y, 0],
    spine: ['hips', 0, T.spine, 0],
    chest: ['spine', 0, T.chest, 0],
    neck: ['chest', 0, T.neck, T.neckZ],
    head: ['neck', 0, T.head, T.headZ],
    tail: ['head', 0, TAIL.y * head, TAIL.z * head],
    eyeN: n.eye, eyeP: p.eye, lidN: n.eye, lidP: p.eye, browN: n.brow, browP: p.brow,
    thighN: n.thigh, thighP: p.thigh, halfHipN: n.thigh, halfHipP: p.thigh,
    kneeN: ['thighN', 0, -LEG.thigh, 0], kneeP: ['thighP', 0, -LEG.thigh, 0],
    halfKneeN: ['thighN', 0, -LEG.thigh, 0], halfKneeP: ['thighP', 0, -LEG.thigh, 0],
    footN: ['kneeN', 0, -LEG.shin, 0], footP: ['kneeP', 0, -LEG.shin, 0],
    armN: n.arm, armP: p.arm, halfArmN: n.arm, halfArmP: p.arm,
    elbowN: ['armN', 0, -ARM.upper, 0], elbowP: ['armP', 0, -ARM.upper, 0],
    halfElbowN: ['armN', 0, -ARM.upper, 0], halfElbowP: ['armP', 0, -ARM.upper, 0],
    handN: ['elbowN', 0, -ARM.fore, 0], handP: ['elbowP', 0, -ARM.fore, 0],
    gripN: ['handN', 0, -0.088, 0], gripP: ['handP', 0, -0.088, 0],
  }
}

export interface Rig {
  /** Holds the bones; turned and moved as a whole when lying down */
  body: THREE.Group
  bones: Record<Bone, THREE.Bone>
  mesh: THREE.SkinnedMesh
  skeleton: EarlySkeleton
}

const noRay = () => {}
/** Until the shape is there (never drawn: Human.tsx shows the mesh once it has one) */
const NOTHING = new THREE.BufferGeometry()
NOTHING.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.35)

/** The bones of a person in their resting pose and the mesh that will bend with them (without a shape yet) */
export function makeRig(look: Look): Rig {
  const at = joints(look)
  const body = new THREE.Group()
  const bones = Object.fromEntries(BONES.map((b) => [b, new THREE.Bone()])) as Record<Bone, THREE.Bone>
  for (const b of BONES) {
    const [parent, x, y, z] = at[b]
    bones[b].name = b
    bones[b].position.set(x, y, z)
    ;(parent ? bones[parent] : body).add(bones[b])
  }
  bones.armN.rotation.z = -SPREAD
  bones.armP.rotation.z = SPREAD
  body.updateMatrixWorld(true)
  const list = BONES.map((b) => bones[b])
  const skeleton = new EarlySkeleton(list, list.map((b) => b.matrixWorld.clone().invert()))
  const mesh = new THREE.SkinnedMesh(NOTHING, bodyMaterial)
  mesh.bind(skeleton, new THREE.Matrix4())
  mesh.boundingSphere = NOTHING.boundingSphere!.clone()
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.visible = false
  mesh.raycast = noRay
  return { body, bones, mesh, skeleton }
}

/** Height of the eyes above the ground at scale 1 (the camera of the lab) */
export const EYE_Y = HEAD_Y + EYE.y
export const FACE_Z = HEAD_Z + EYE.z

const SPH_LO = new THREE.SphereGeometry(1, 14, 10)
const cyl = (rt: number, rb: number, h: number, seg = 20) => new THREE.CylinderGeometry(rt, rb, h, seg)
const torus = (r: number, tube: number, arc = Math.PI * 2, seg = 32) => new THREE.TorusGeometry(r, tube, 8, seg, arc)
const rbox = (w: number, h: number, d: number, rad: number) => new RoundedBoxGeometry(w, h, d, 2, Math.min(rad, w / 2, h / 2, d / 2))

/* ---------- held props ---------- */

export type PropName = 'phone' | 'book' | 'knife' | 'spoon' | 'brush' | 'mug' | 'bowl' | 'glass'

let props: Record<PropName, THREE.BufferGeometry> | null = null
/** Hand props (from the right wrist; inside the fist): phone, open book, knife, toothbrush, mug, snack bowl, glass of water. */
export function propParts() {
  if (props) return props
  props = {
    phone: bake([
      { g: rbox(0.072, 0.145, 0.01, 0.007), c: '#1f2430', p: [0, 0, 0] },
      { g: rbox(0.062, 0.128, 0.002, 0.005), c: '#8fb6e8', p: [0, 0.002, 0.0055] },
    ]),
    book: bake([
      // two covers open in a V, pages between them
      { g: rbox(0.13, 0.18, 0.008, 0.003), c: '#9a3f3f', p: [-0.064, 0, -0.012], r: [0, 0.32, 0] },
      { g: rbox(0.13, 0.18, 0.008, 0.003), c: '#9a3f3f', p: [0.064, 0, -0.012], r: [0, -0.32, 0] },
      { g: rbox(0.122, 0.17, 0.014, 0.003), c: '#f4efe2', p: [-0.06, 0, -0.004], r: [0, 0.32, 0] },
      { g: rbox(0.122, 0.17, 0.014, 0.003), c: '#f4efe2', p: [0.06, 0, -0.004], r: [0, -0.32, 0] },
    ]),
    knife: bake([
      { g: rbox(0.022, 0.1, 0.022, 0.006), c: '#3a2a20', p: [0, 0, 0] },
      { g: rbox(0.03, 0.13, 0.004, 0.002), c: '#cfd3dc', p: [0, -0.11, 0.004] },
    ]),
    // Wooden spoon: the handle in the fist, the bowl of it below
    spoon: bake([
      { g: cyl(0.0065, 0.0055, 0.24, 8), c: '#c99a63', p: [0, 0, 0] },
      { g: SPH_LO, c: '#c08f58', p: [0, 0.135, 0], s: [0.022, 0.03, 0.009] },
    ]),
    brush: bake([
      { g: cyl(0.006, 0.006, 0.16, 8), c: '#5aa7d8', p: [0, 0, 0] },
      { g: rbox(0.012, 0.028, 0.016, 0.003), c: '#f4f4f4', p: [0, 0.088, 0.008] },
    ]),
    mug: bake([
      { g: cyl(0.04, 0.036, 0.09, 18), c: '#e9e4da', p: [0, 0, 0] },
      { g: torus(0.025, 0.007, Math.PI * 2, 14), c: '#e9e4da', p: [0.045, 0, 0], r: [0, 0, 0] },
      { g: cyl(0.034, 0.034, 0.004, 18), c: '#5a3a28', p: [0, 0.041, 0] },
    ]),
    // Popcorn bowl: shallow, red striped, kernels on top
    bowl: bake([
      { g: cyl(0.085, 0.055, 0.06, 20), c: '#d9473f', p: [0, 0, 0] },
      { g: cyl(0.087, 0.087, 0.012, 20), c: '#f4efe6', p: [0, 0.026, 0] },
      ...Array.from({ length: 9 }, (_, i) => ({ g: SPH_LO, c: i % 3 ? '#fbf3d6' : '#f2dc8f', p: [Math.cos(i * 2.4) * 0.045 * (i % 2 ? 1 : 0.5), 0.04, Math.sin(i * 2.4) * 0.045 * (i % 2 ? 1 : 0.5)] as [number, number, number], s: [0.022, 0.018, 0.022] as [number, number, number] })),
    ]),
    // Glass: translucent blue, water inside
    glass: bake([
      { g: cyl(0.033, 0.028, 0.11, 18), c: '#cfe3f2', p: [0, 0, 0] },
      { g: cyl(0.03, 0.026, 0.07, 18), c: '#8fc4ea', p: [0, -0.016, 0] },
    ]),
  }
  return props
}
