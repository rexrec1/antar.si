import * as THREE from 'three'
import type { FloorMaterial, Rect } from '@/model/types'
import { DEEPER, deeper } from './layers'

/*
 * Procedural surfaces: floors, and the finishes of the batched primitives (wood grain, fabric, painted wall, stone;
 * kit/batch.ts). The patterns are computed in the fragment shader from positions in meters: sharp at any zoom, no two
 * boards alike, no texture memory. Everything finer than a pixel fades to its average, so nothing flickers when the home
 * is seen from afar. Road markings stay canvas textures (kit/roads.ts, textures.ts > markedFloor).
 */

/** Noise and patterns shared by floors and finishes. px: meters per pixel. */
export const SURFACE_GLSL = /* glsl */ `
float sfHash( vec2 p ) {
  vec3 q = fract( vec3( p.xyx ) * 0.1031 );
  q += dot( q, q.yzx + 33.33 );
  return fract( ( q.x + q.y ) * q.z );
}
float sfNoise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( sfHash( i ), sfHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( sfHash( i + vec2( 0.0, 1.0 ) ), sfHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
/** 1 while a pattern of freq cycles per meter is wider than about two pixels, 0 below one */
float sfFade( float freq, float px ) { return 1.0 - smoothstep( 0.35, 0.95, freq * px ); }
/** 0 on a joint of half width w (d: distance to it), 1 beside it; a joint thinner than a pixel gets fainter, not wider */
float sfJoint( float d, float w, float px ) {
  float e = max( px, 1e-5 );
  return 1.0 - ( 1.0 - smoothstep( w - 0.5 * e, w + 0.5 * e, d ) ) * min( 1.0, 2.0 * w / e );
}
/** Wood grain, about -1..1; p: along and across the grain, s: seed of the board */
float sfGrain( vec2 p, float s, float px ) {
  float w = sfNoise( vec2( p.x * 1.1 + s * 17.0, p.y * 8.0 + s * 31.0 ) );
  float a = sfNoise( vec2( p.x * 2.2 + s * 53.0, p.y * 44.0 + w * 6.0 + s * 7.0 ) );
  float b = sfNoise( vec2( p.x * 8.0 + s * 11.0, p.y * 210.0 + s * 3.0 ) );
  return ( w - 0.5 ) * 0.8 + ( a - 0.5 ) * 0.9 * sfFade( 40.0, px ) + ( b - 0.5 ) * 0.55 * sfFade( 200.0, px );
}
/** Wood color: streaks a little darker and redder */
vec3 sfWood( vec3 base, float g ) { return mix( base * vec3( 0.7, 0.62, 0.55 ), base * vec3( 1.1, 1.1, 1.09 ), clamp( 0.72 + 0.5 * g, 0.0, 1.0 ) ); }
`

/** Finishes of the batched primitives (instance attribute aSurf.z) */
export const FINISH = { plain: 0, wood: 1, fabric: 2, wall: 3, stone: 4, leaf: 5 } as const
export type Finish = keyof typeof FINISH

/*
 * The outside of the house: a wall piece's seed (aSurf.w) says which of its faces looks outwards, whether the cladding of
 * the entrance covers it, how its two ends are cut, and whether it is a sleeve: open above and below, where other walls
 * reach into it. The outer face is drawn as the facade (Layout.look,
 * model/houseLook.ts), the others as the room's wall.
 */
export const OUTER_SIDE = { back: 0, front: 1, left: 2, right: 3 } as const
/** The end of a wall piece: straight, or cut at 45 degrees where it meets the next wall at an outer corner or at one that points into the room */
export type WallEnd = 0 | 1 | 2
export const outerSeed = (side: keyof typeof OUTER_SIDE, accent: boolean, start: WallEnd, end: WallEnd, sleeve = false) => 2 + OUTER_SIDE[side] + (accent ? 4 : 0) + 8 * (start + 3 * end) + (sleeve ? 72 : 0)
const ACCENT = { none: 0, wood: 1, stone: 2, panel: 3 } as const
const facade = {
  sfFacade: { value: new THREE.Color('#f1efea') },
  sfAccent: { value: 0 },
  /** Height of the ground the house stands on; how far the eaves shade the wall below them */
  sfGround: { value: 0 },
  sfEave: { value: 0 },
  /** Height above which there are eaves: below the top floor another floor stands on the wall */
  sfEaveFrom: { value: 0 },
  /** Light of festive strings under the eaves on the wall below them (Roofs.tsx), in many colors along the wall when w is set */
  sfFestive: { value: new THREE.Vector4() },
  /** 1 while no outer wall is cut */
  sfWhole: { value: 0 },
}
export function setFacade(color: string, accent: keyof typeof ACCENT, ground: number) {
  facade.sfFacade.value.set(color)
  facade.sfAccent.value = ACCENT[accent]
  facade.sfGround.value = ground
}
export const setEaves = (k: number, from = 0) => {
  facade.sfEave.value = k
  facade.sfEaveFrom.value = from
}
export const setFestive = (color: THREE.Color | null, k: number, mixed: boolean) => {
  if (color) facade.sfFestive.value.set(color.r * k, color.g * k, color.b * k, mixed ? 1 : 0)
  else facade.sfFestive.value.set(0, 0, 0, 0)
}
export const setWhole = (on: boolean) => {
  facade.sfWhole.value = on ? 1 : 0
}
/** Uniforms of the wall finish (kit/batch.ts) */
export const facadeUniforms = facade

/**
 * Vertex function for the pieces of outer walls (seed in aSurf.w, outerSeed). bFace: 1 on a top face, 2 on the face that
 * looks outwards, 1000 and where the middle of the wall lies on a straight end (its outer half belongs to the facade, the other
 * to the room: at a joint, single pixels of it can show between the faces). bEnd: 1 where a face counts as lying deeper
 * (END_GLSL): on the two ends, and on the top and the underside while nobody can see them. bCut: how far this corner of the box
 * moves, so that two walls meet at a corner of the house like the sides of a picture frame: none of their faces lies in the
 * other's plane or runs into it. bGone: 1 on those slanted ends while no wall is cut (sfWhole): nobody sees them then, except
 * for single pixels along the corner. A sleeve never has a top and a bottom.
 */
export const WALL_GLSL = /* glsl */ `
uniform float sfWhole;
float bFace = 0.0;
float bEnd = 0.0;
float bGone = 0.0;
vec3 bCut = vec3( 0.0 );
void wallPart( inout vec3 n ) {
  bFace = step( 0.5, normal.y );
  if ( aSurf.w < 1.5 ) return;
  // While no wall is cut, the top is under the roof or the next floor, and the underside on the floor below
  bEnd = step( 0.5, abs( normal.y ) ) * sfWhole;
  float k = aSurf.w - 2.0;
  if ( k > 71.5 ) {
    k -= 72.0;
    if ( abs( normal.y ) > 0.5 ) bGone = 1.0;
  }
  float side = mod( k, 4.0 );
  float ends = floor( k / 8.0 + 0.01 );
  bool alongX = side < 1.5;
  // Along and across the wall, across: positive outwards
  float outer = mod( side, 2.0 ) < 0.5 ? - 1.0 : 1.0;
  vec2 p = alongX ? vec2( position.x, position.z * outer ) : vec2( position.z, position.x * outer );
  vec2 f = alongX ? vec2( normal.x, normal.z * outer ) : vec2( normal.z, normal.x * outer );
  float s = p.x < 0.0 ? - 1.0 : 1.0;
  float turn = s < 0.0 ? mod( ends, 3.0 ) : floor( ends / 3.0 + 0.01 );
  if ( f.y > 0.5 ) bFace = 2.0;
  if ( abs( f.x ) > 0.5 ) {
    bEnd = 1.0;
    if ( turn > 0.5 ) {
      bGone = sfWhole;
      vec2 m = vec2( s, turn > 1.5 ? 1.0 : - 1.0 ) * 0.7071;
      n = alongX ? vec3( m.x, 0.0, m.y * outer ) : vec3( m.y * outer, 0.0, m.x );
    } else {
      bFace = 1000.0 + ( alongX ? instanceMatrix[ 3 ].z : instanceMatrix[ 3 ].x );
    }
  }
  if ( turn > 1.5 ? p.y > 0.0 : turn > 0.5 && p.y < 0.0 ) {
    // By the thickness of the wall; its size may be in the instance's matrix
    float lx = length( instanceMatrix[ 0 ].xyz );
    float lz = length( instanceMatrix[ 2 ].xyz );
    float d = - s * 2.0 * ( alongX ? aDim.z * lz / lx : aDim.x * lx / lz );
    bCut = alongX ? vec3( d, 0.0, 0.0 ) : vec3( 0.0, 0.0, d );
  }
}
`

/**
 * Vertex code after three's project_vertex: the ends of an outer wall count as lying a few centimeters deeper than they
 * are. Where the wall goes on, the next piece's faces run right over them, and a graphics chip that places the corners of a
 * triangle on a coarse grid let them through: a dotted line at every joint of the facade. The same goes for the dark top of a
 * wall below the next floor.
 */
export const END_GLSL = /* glsl */ `
  if ( bEnd > 0.5 ) {
    float bD = length( mvPosition.xyz );
    vec4 bP = projectionMatrix * vec4( mvPosition.xyz * ( 1.0 + ( 0.02 + 0.001 * bD ) / max( bD, 0.01 ) ), 1.0 );
    gl_Position.z = bP.z / bP.w * gl_Position.w;
  }
`

/**
 * Vertex code after gl_Position for small things in the air (rain, snow, fireworks, birds): the picture begins where the home
 * begins (scene/nearPlane.ts); what is closer is drawn on that plane instead of being cut off.
 */
export const AHEAD_GLSL = 'gl_Position.z = max( gl_Position.z, - 0.9999 * gl_Position.w );'

/** Declarations and function of the facade; q: along the wall and up from the ground, in meters */
export const FACADE_PARS = /* glsl */ `
uniform vec3 sfFacade;
uniform float sfAccent;
uniform float sfGround;
uniform float sfEave;
uniform float sfEaveFrom;
uniform vec4 sfFestive;
vec3 sfOutside( vec2 q, float accent, float px, inout float rough ) {
  vec3 c = sfFacade * ( 1.0 + 0.035 * ( sfNoise( q * 1.1 ) - 0.5 ) + 0.09 * ( sfNoise( q * 95.0 ) - 0.5 ) * sfFade( 90.0, px ) );
  rough = 0.0;
  if ( accent > 0.5 ) {
    if ( accent < 1.5 ) {
      // Vertical timber slats, 9 cm wide with an open joint
      float n = floor( q.x / 0.1 );
      float x = q.x - n * 0.1;
      float s = sfHash( vec2( n, 7.0 ) );
      float g = sfGrain( vec2( q.y, x + s * 3.0 ), s, px );
      // The joints run over the picture as thin upright lines: softened over more than a pixel, they do not break into dashes
      float ax = 1.7 * fwidth( q.x );
      c = sfWood( mix( vec3( 0.36, 0.21, 0.115 ), vec3( 0.47, 0.29, 0.165 ), mix( 0.5, s, sfFade( 5.0, ax ) ) ), g );
      c *= mix( 0.22, 1.0, mix( 0.88, sfJoint( min( x, 0.1 - x ), 0.006, ax ), sfFade( 5.0, ax ) ) );
      rough = - 0.25;
    } else if ( accent < 2.5 ) {
      // Ledge stone: thin rows of stones of random length
      float r = floor( q.y / 0.085 );
      float x = q.x + sfHash( vec2( r, 2.0 ) ) * 5.0;
      float l = 0.24 + 0.2 * sfHash( vec2( r, 5.0 ) );
      float n = floor( x / l );
      vec2 f = vec2( x - n * l, q.y - r * 0.085 );
      float s = sfHash( vec2( n, r ) + 0.5 );
      c = mix( vec3( 0.2, 0.19, 0.175 ), vec3( 0.47, 0.44, 0.4 ), s ) * ( 0.86 + 0.28 * sfNoise( q * 34.0 ) );
      c *= mix( 0.42, 1.0, sfJoint( min( min( f.x, l - f.x ), min( f.y, 0.085 - f.y ) ), 0.004, px ) );
    } else {
      // Large dark fiber cement panels
      vec2 k = vec2( 1.2, 0.86 );
      vec2 n = floor( q / k );
      vec2 f = q - n * k;
      float s = sfHash( n + 0.5 );
      c = vec3( 0.075, 0.083, 0.095 ) * ( 0.88 + 0.24 * s ) * ( 0.94 + 0.12 * sfNoise( q * 7.0 ) );
      vec2 e = min( f, k - f );
      c *= mix( 0.3, 1.0, sfJoint( min( e.x, e.y ), 0.005, px ) );
      rough = - 0.35;
    }
  }
  // The plinth over the ground, in gray plaster
  float base = 1.0 - smoothstep( 0.3 - max( px, 0.004 ), 0.3 + max( px, 0.004 ), q.y );
  c = mix( c, vec3( 0.2, 0.205, 0.212 ) * ( 0.93 + 0.14 * sfNoise( q * 60.0 ) ), base * step( - 0.2, q.y ) );
  return c;
}
`

/** Fragment code of the finishes; reads vGrain (position in meters, x along the grain), vFinish (finish, seed, top face) and vHsWorld */
export const FINISH_GLSL = /* glsl */ `
if ( vFinish.x > 0.5 ) {
  float px = length( fwidth( vGrain ) ) * 0.7;
  if ( vFinish.x < 1.5 ) {
    float g = sfGrain( vec2( vGrain.x, vGrain.y + 0.73 * vGrain.z ), vFinish.y, px );
    diffuseColor.rgb = sfWood( diffuseColor.rgb, g );
    sfRough = 0.08 * g;
  } else if ( vFinish.x < 2.5 ) {
    // Fabric: soft mottling, a fine weave close up
    vec2 q = vGrain.xy + vGrain.zz * vec2( 0.61, 0.79 );
    float m = sfNoise( q * 26.0 + vFinish.y * 9.0 ) - 0.5;
    float w = ( sfNoise( q * vec2( 260.0, 620.0 ) ) + sfNoise( q * vec2( 620.0, 260.0 ) ) - 1.0 ) * sfFade( 330.0, px );
    diffuseColor.rgb *= 1.0 + 0.07 * m * sfFade( 24.0, px ) + 0.2 * w;
    sfSheen = 1.0;
  } else if ( vFinish.x < 3.5 ) {
    // Painted wall: darker where it meets the floor, the cut top in its own color; outside the facade
    float y = mod( vHsWorld.y + 0.02, 2.8 );
    float k = vFinish.y - 2.0;
    float face = vFinish.z;
    if ( face > 500.0 ) {
      float across = ( mod( k, 4.0 ) < 1.5 ? vHsWorld.z : vHsWorld.x ) - ( face - 1000.0 );
      face = across * ( mod( k, 2.0 ) < 0.5 ? - 1.0 : 1.0 ) > 0.0 ? 2.0 : 0.0;
    }
    if ( face > 1.5 ) {
      vec2 q = vec2( mod( k, 4.0 ) < 1.5 ? vHsWorld.x : vHsWorld.z, vHsWorld.y - sfGround );
      diffuseColor.rgb = sfOutside( q, k > 3.5 ? sfAccent : 0.0, px, sfRough );
      diffuseColor.rgb *= ( 1.0 - 0.25 * exp( - max( q.y, 0.0 ) * 8.0 ) ) * ( 1.0 - 0.3 * sfEave * step( sfEaveFrom, vHsWorld.y ) * smoothstep( 2.0, 2.6, y ) );
      vec3 fest = sfFestive.rgb * mix( vec3( 1.0 ), 0.55 + 0.75 * cos( 6.2832 * ( q.x * 0.19 + vec3( 0.0, 0.33, 0.67 ) ) ), sfFestive.w );
      totalEmissiveRadiance += diffuseColor.rgb * max( fest, 0.0 ) * step( sfEaveFrom, vHsWorld.y ) * exp( - max( 2.6 - y, 0.0 ) * 1.35 ) * smoothstep( 1.0, 2.1, y );
    } else {
      float up = face;
      diffuseColor.rgb *= 1.0 - 0.3 * exp( - y * 7.0 ) * ( 1.0 - up );
      diffuseColor.rgb = mix( diffuseColor.rgb, sfCap, up );
    }
  } else if ( vFinish.x < 4.5 ) {
    // Stone and composite worktops: fine grain, faint clouds
    vec2 q = vGrain.xz + vGrain.yy;
    float c = sfNoise( q * 5.0 + vFinish.y ) - 0.5;
    float f = sfNoise( q * 240.0 ) - 0.5;
    diffuseColor.rgb *= 1.0 + 0.05 * c + 0.16 * f * sfFade( 230.0, px );
  }
}`

/** Leaves stir a little, more the higher they are; w: the vertex in the world (moves transformed) */
export const LEAF_GLSL = /* glsl */ `
#ifdef HS_LEAF
  attribute float aUp;
  varying float vUp;
#endif
#define LEAF_SWAY( w ) { vUp = aUp; vec3 lw = w; float amp = 0.012 * smoothstep( 0.3, 2.6, position.y ); transformed.x += amp * sin( sfTime * 1.7 + lw.x * 2.1 + lw.y * 1.3 ); transformed.z += amp * sin( sfTime * 1.3 + lw.z * 2.3 + lw.y ); }`

/** One pixel as a part of the picture's height (BatchLayer.tsx, before every frame) */
export const surfacePixel = { value: 1 / 1080 }

/**
 * Twigs (kit/branches.ts): never thinner than a pixel. What they are too wide by that they lose in strength (vWire.x, their
 * alpha), or they would break up into dashes that flicker as soon as the camera moves. A chip gives twigs of the same strength
 * the same samples of a pixel, however many of them lie over each other, and a crown far away would be a pale ghost; so there
 * each has a strength of its own. aWire: their radius, how level they run and that number; m: the mesh in the world (moves
 * transformed). The finest ones cast no shadow: softened, all of them together would give a bare tree the shadow of a leafy one.
 */
export const WIRE_GLSL = /* glsl */ `
#ifdef HS_WIRE
  attribute vec3 aWire;
  uniform float sfPixel;
  varying vec3 vWire;
  #define WIRE( m ) { \
    float wScale = length( m[ 0 ].xyz ); \
    float wR = aWire.x * wScale; \
    float wFar = max( - ( viewMatrix * m * vec4( position, 1.0 ) ).z, 0.0 ); \
    float wDraw = max( wR, 1.25 * sfPixel * wFar / projectionMatrix[ 1 ][ 1 ] ); \
    transformed += normal * ( wDraw - wR ) / wScale; \
    float wShare = wR / wDraw; \
    vWire = vec3( max( wShare, 0.26 + 0.46 * aWire.z * aWire.z * ( 1.0 - smoothstep( 0.12, 0.34, wShare ) ) ), aWire.y, 2.0 * wR ); \
  }
  #define WIRE_SHADOW transformed -= normal * aWire.x * step( aWire.x, 0.0055 );
#endif`

/** Alpha says how much of a pixel a twig covers; what is written into the picture stays opaque */
export function asWire<M extends THREE.Material>(m: M) {
  m.defines = { ...m.defines, HS_WIRE: '' }
  m.alphaToCoverage = true
  m.blending = THREE.CustomBlending
  m.blendSrc = THREE.OneFactor
  m.blendDst = THREE.ZeroFactor
  m.blendSrcAlpha = THREE.ZeroFactor
  m.blendDstAlpha = THREE.OneFactor
  return m
}

/** The soft rim of fabric seen at a flat angle; before three's opaque_fragment */
export const SHEEN_GLSL = /* glsl */ `
  outgoingLight += sfSheen * 0.45 * totalDiffuse * pow( 1.0 - saturate( dot( normal, geometryViewDir ) ), 3.0 );
`

/** A material whose fragment shader is changed by `edit`, on top of the room lights (roomLights.ts extends every standard material) */
export function patched<M extends THREE.MeshStandardMaterial>(m: M, key: string, edit: (fragment: string) => string) {
  m.onBeforeCompile = (shader, renderer) => {
    THREE.MeshStandardMaterial.prototype.onBeforeCompile.call(m, shader, renderer)
    shader.fragmentShader = edit(shader.fragmentShader)
  }
  m.customProgramCacheKey = () => key
  return m
}

/**
 * Glow of a lit volume (opal glass, lamp shades, LEDs): brightest and whiter where it faces the eye, deeper in color
 * toward its edge, so a glowing globe still looks round.
 */
export const lit = (m: THREE.MeshStandardMaterial) =>
  patched(m, 'lit', (f) =>
    f.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
  {
    float n = clamp( abs( dot( normal, normalize( vViewPosition ) ) ), 0.0, 1.0 );
    float hi = max( totalEmissiveRadiance.r, max( totalEmissiveRadiance.g, totalEmissiveRadiance.b ) );
    float lo = min( totalEmissiveRadiance.r, min( totalEmissiveRadiance.g, totalEmissiveRadiance.b ) );
    float pale = hi > 0.0 ? lo / hi : 0.0;
    totalEmissiveRadiance = mix( totalEmissiveRadiance, vec3( hi ), n * n * ( 0.1 + 0.5 * pale ) ) * ( 0.62 + 0.42 * n );
  }`,
    ),
  )

const panes = new Map<string, THREE.MeshStandardMaterial>()
/**
 * Clear glass (windows, glass doors, railings): see-through by its opacity, but what it reflects shows at full strength,
 * more at a flat angle. One material per color and opacity; it writes no depth, what is behind stays visible.
 */
export function pane(color = '#c3dbe6', opacity = 0.2, roughness = 0.05) {
  const key = `${color},${opacity},${roughness}`
  let m = panes.get(key)
  if (!m) {
    m = patched(new THREE.MeshStandardMaterial({ color, transparent: true, opacity, roughness, metalness: 0, depthWrite: false }), 'pane', (f) =>
      f.replace(
        '#include <opaque_fragment>',
        `float gA = diffuseColor.a;
  float gS = clamp( dot( totalSpecular, vec3( 0.3333 ) ), 0.0, 1.0 );
  float gOut = clamp( gA + gS, 0.0, 1.0 );
  outgoingLight = ( ( totalDiffuse + totalEmissiveRadiance ) * gA + totalSpecular ) / max( gOut, 0.001 );
  diffuseColor.a = gOut;
  #include <opaque_fragment>`,
      ),
    )
    panes.set(key, m)
  }
  return m
}

/** A basin of water: half its size in meters (a round one: its radius twice), deep and shallow color, tiles on its floor, a lamp in it */
export interface WaterLook {
  half: [number, number]
  round?: boolean
  a: string
  b: string
  tiles?: boolean
  glow?: string
  level?: number
  /** Its own clock: moves only while pump or jets run */
  time: { value: number }
}

/**
 * Clear water in a basin, for a flat mesh with uv 0..1: the floor seen through moving waves (tiles, a web of light), darker
 * toward the middle, a bright line at the edge. The caller disposes it.
 */
export function waterMaterial(o: WaterLook) {
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.06, emissive: o.glow ?? '#000000', emissiveIntensity: o.glow ? (o.level ?? 1) : 0 })
  m.defines = { ...m.defines, HS_DRY: '' }
  const uniforms = { wtA: { value: new THREE.Color(o.a) }, wtB: { value: new THREE.Color(o.b) }, wtHalf: { value: new THREE.Vector3(o.half[0], o.half[1], o.round ? 1 : 0) }, wtTiles: { value: o.tiles ? 1 : 0 }, wtTime: o.time }
  m.onBeforeCompile = (shader, renderer) => {
    THREE.MeshStandardMaterial.prototype.onBeforeCompile.call(m, shader, renderer)
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vWater;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvWater = uv;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vWater;\nuniform vec3 wtA;\nuniform vec3 wtB;\nuniform vec3 wtHalf;\nuniform float wtTiles;\nuniform float wtTime;${SURFACE_GLSL}`)
      .replace(
        '#include <color_fragment>',
        `vec2 wtN;
  float wtWeb;
  {
    vec2 p = ( vWater - 0.5 ) * 2.0 * wtHalf.xy;
    float px = max( length( dFdx( p ) ), length( dFdy( p ) ) );
    float t = wtTime;
    vec2 g = vec2( 0.9, 0.35 ) * cos( dot( p, vec2( 0.9, 0.35 ) ) * 7.0 + t * 1.3 ) + vec2( - 0.45, 0.85 ) * cos( dot( p, vec2( - 0.45, 0.85 ) ) * 9.5 + t * 1.7 );
    g += ( vec2( sfNoise( p * 5.0 + t * 0.35 ), sfNoise( p * 5.0 - t * 0.3 + 9.0 ) ) - 0.5 ) * 2.2;
    wtN = g * 0.03 * sfFade( 3.0, px );
    vec2 q = p + g * 0.014;
    float e = wtHalf.z > 0.5 ? wtHalf.x - length( p ) : min( wtHalf.x - abs( p.x ), wtHalf.y - abs( p.y ) );
    float span = min( wtHalf.x, wtHalf.y );
    vec3 c = mix( wtB, wtA, smoothstep( 0.0, max( 0.25, span * 0.85 ), e ) );
    vec2 k = abs( fract( q * 4.0 ) - 0.5 ) * 0.25;
    c *= 1.0 - 0.16 * wtTiles * ( 1.0 - sfJoint( 0.125 - max( k.x, k.y ), 0.006, px ) );
    float w1 = sfNoise( q * 3.6 + vec2( t * 0.22, - t * 0.13 ) ) - 0.5;
    float w2 = sfNoise( q * 4.7 - vec2( t * 0.17, t * 0.2 ) + 7.0 ) - 0.5;
    wtWeb = ( exp( - w1 * w1 * 420.0 ) + exp( - w2 * w2 * 420.0 ) ) * sfFade( 2.5, px );
    c += ( wtB * 0.5 + 0.12 ) * 0.42 * wtWeb;
    c = mix( vec3( 0.86, 0.95, 0.96 ), c, smoothstep( 0.0, 0.03, e ) );
    diffuseColor.rgb = c;
  }`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= diffuseColor.rgb * ( 0.8 + 0.9 * wtWeb );')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize( normal + ( viewMatrix * vec4( wtN.x, 0.0, wtN.y, 0.0 ) ).xyz );')
  }
  m.customProgramCacheKey = () => 'basin'
  return m
}

/* ---------- roof ---------- */

const ROOF_GLSL: Record<'tile' | 'metal' | 'concrete', string> = {
  // Interlocking tiles 0.3 x 0.36 m, every second row shifted; each one curved a little and in the shadow of the row above
  tile: /* glsl */ `
    float row = floor( v / 0.36 );
    float fv = v - row * 0.36;
    float uu = u + mod( row, 2.0 ) * 0.15;
    float col = floor( uu / 0.3 );
    float fu = uu - col * 0.3;
    float s = sfHash( vec2( row, col ) + 0.5 );
    float near = sfFade( 3.2, px );
    // The shadow under the row above, 5.5 cm; where a pixel is wider than that, it gets wider and fainter instead of dotted
    float pv = fwidth( v ) + 1e-4;
    float under = max( 1.0 - smoothstep( 0.0, 0.055 + pv, fv ), smoothstep( 0.36 - pv, 0.36, fv ) ) * 0.055 / ( 0.055 + 2.0 * pv );
    float shade = ( 0.9 + 0.2 * s ) * ( 1.0 - 0.6 * under ) * mix( 0.55, 1.0, sfJoint( min( fu, 0.3 - fu ), 0.005, fwidth( u ) ) );
    c *= mix( 0.93, shade, near );
    c *= 0.96 + 0.08 * sfNoise( vec2( u, v ) * 0.7 );
    r += 0.12 * ( s - 0.5 ) * near;
    n = ( acr * cos( fu / 0.3 * 6.2832 ) * 0.2 - dn * 0.1 ) * near;`,
  // Standing seam sheets 0.5 m wide
  metal: /* glsl */ `
    float col = floor( u / 0.5 );
    float fu = u - col * 0.5;
    float s = sfHash( vec2( col, 3.0 ) );
    float near = sfFade( 2.4, px );
    float d = fu < 0.25 ? fu : fu - 0.5;
    float seam = 1.0 - smoothstep( 0.012, 0.012 + max( px, 0.006 ), abs( d ) );
    c *= ( 0.97 + 0.06 * s ) * ( 1.0 + near * ( 0.35 * seam - 0.4 * ( 1.0 - smoothstep( 0.0, 0.045, fu - 0.012 ) ) * ( 1.0 - seam ) ) );
    n = acr * sign( d ) * seam * 0.7 * near + ( vec2( s, fract( s * 37.0 ) ) - 0.5 ) * 0.03;`,
  // Flat roof: washed gravel
  concrete: /* glsl */ `
    vec2 g = p * 30.0;
    float a = sfNoise( g ) - 0.5;
    c *= 1.0 + 0.34 * a * sfFade( 22.0, px ) + 0.07 * ( sfNoise( p * 0.6 ) - 0.5 );
    n = ( vec2( sfNoise( g + 3.0 ), sfNoise( g + 19.0 ) ) - 0.5 ) * 0.5 * sfFade( 22.0, px );`,
}

/**
 * Roof surface: the pattern runs down the slope the face looks to (hip roofs lie along the axes) and stays where it is
 * while the roof lifts. snow: how much of it lies under snow (0-1), shared by all roofs.
 */
export function roofMaterial(style: 'tile' | 'metal' | 'concrete', color: string, snow: { value: number }) {
  const look = { tile: { roughness: 0.62, metalness: 0 }, metal: { roughness: 0.42, metalness: 0.45 }, concrete: { roughness: 0.95, metalness: 0 } }[style]
  const m = new THREE.MeshStandardMaterial({ color, ...look, flatShading: true, transparent: true })
  m.defines = { ...m.defines, HS_DRY: '' }
  m.onBeforeCompile = (shader, renderer) => {
    THREE.MeshStandardMaterial.prototype.onBeforeCompile.call(m, shader, renderer)
    shader.uniforms.rfSnow = snow
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nuniform float rfSnow;${SURFACE_GLSL}`).replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
  {
    vec3 wn = inverseTransformDirection( normal, viewMatrix );
    vec2 p = vHsWorld.xz;
    float px = max( length( dFdx( vHsWorld ) ), length( dFdy( vHsWorld ) ) );
    // Down the slope and across it, meters on the surface
    vec2 dn = abs( wn.x ) > abs( wn.z ) ? vec2( sign( wn.x ), 0.0 ) : vec2( 0.0, sign( wn.z ) );
    vec2 acr = vec2( - dn.y, dn.x );
    float v = dot( p, dn ) / max( wn.y, 0.3 );
    float u = dot( p, acr );
    vec3 c = diffuseColor.rgb;
    float r = roughnessFactor;
    vec2 n = vec2( 0.0 );
    ${ROOF_GLSL[style]}
    float lay = rfSnow * ( 0.86 + 0.14 * sfNoise( p * 3.0 ) );
    diffuseColor.rgb = mix( c, vec3( 0.9, 0.93, 0.97 ), lay );
    roughnessFactor = mix( clamp( r, 0.05, 1.0 ), 0.95, lay );
    normal = normalize( normal + ( viewMatrix * vec4( n.x, 0.0, n.y, 0.0 ) ).xyz * ( 1.0 - 0.92 * lay ) );
  }`,
    )
  }
  m.customProgramCacheKey = () => `roof-${style}`
  return m
}

/** Color of the cut wall tops (they draw the plan's lines); Lights eases it from day to night */
export const wallCap = { value: new THREE.Color('#ffffff') }

/** Time of moving surfaces (water, leaves), seconds. It starts again now and then: the numbers of a tablet that runs for weeks get too coarse to move anything smoothly */
export const surfaceTime = { value: 0 }
const ROUND = 4 * 3600
export function advanceSurface(dt: number) {
  surfaceTime.value = (surfaceTime.value + dt) % ROUND
}

/* ---------- floors ---------- */

type Pattern = 'planks' | 'herringbone' | 'tiles' | 'marble' | 'terrazzo' | 'carpet' | 'concrete' | 'grass' | 'deck' | 'paving' | 'gravel' | 'water'

const PATTERN_GLSL: Record<Pattern, string> = {
  // Boards 0.19 x 1.9 m, each row shifted by its own amount
  planks: /* glsl */ `
    float row = floor( p.y / 0.19 );
    float x = p.x + sfHash( vec2( row, 3.7 ) ) * 1.9;
    float col = floor( x / 1.9 );
    float s = sfHash( vec2( row, col ) + 0.5 );
    vec2 q = vec2( x - col * 1.9, p.y - row * 0.19 );
    float g = sfGrain( q, s, px );
    c = sfWood( mix( colA, colB, s ) * ( 0.94 + 0.12 * sfHash( vec2( col, row ) + 9.1 ) ), g );
    float j = min( sfJoint( min( q.y, 0.19 - q.y ), 0.0011, px ), sfJoint( min( q.x, 1.9 - q.x ), 0.0011, px ) );
    c *= mix( 0.45, 1.0, j );
    r = 0.44 + 0.12 * g + 0.25 * ( 1.0 - j );
    n = ( vec2( s, fract( s * 37.0 ) ) - 0.5 ) * 0.012;`,
  // Herringbone parquet, 0.1 x 0.6 m blocks at 45 degrees
  herringbone: /* glsl */ `
    vec2 u = mat2( 0.70710678, 0.70710678, - 0.70710678, 0.70710678 ) * p / 0.1;
    vec2 i = floor( u );
    float t = mod( i.x - i.y, 12.0 );
    vec2 q;
    vec2 id;
    if ( t < 6.0 ) {
      id = vec2( i.x - t, i.y );
      q = vec2( u.x - id.x, u.y - i.y );
    } else {
      id = vec2( i.x + 531.0, i.y - ( 11.0 - t ) );
      q = vec2( u.y - id.y, u.x - i.x );
    }
    q *= 0.1;
    float s = sfHash( id + 0.5 );
    float g = sfGrain( q, s, px );
    c = sfWood( mix( colA, colB, s ) * ( t < 6.0 ? 1.035 : 0.965 ), g );
    float j = min( sfJoint( min( q.y, 0.1 - q.y ), 0.0009, px ), sfJoint( min( q.x, 0.6 - q.x ), 0.0009, px ) );
    c *= mix( 0.5, 1.0, j );
    r = 0.42 + 0.12 * g + 0.25 * ( 1.0 - j );
    n = ( t < 6.0 ? vec2( 0.012, 0.004 ) : vec2( - 0.004, - 0.012 ) ) * ( 0.4 + s );`,
  // Porcelain tiles 0.6 x 0.6 m, faint clouds, thin joints
  tiles: /* glsl */ `
    vec2 id = floor( p / 0.6 );
    vec2 q = p - id * 0.6;
    float s = sfHash( id + 0.5 );
    float cl = sfNoise( p * 2.3 + s * 40.0 ) * 0.6 + sfNoise( p * 9.0 + s * 20.0 ) * 0.4;
    c = mix( colA, colB, cl ) * ( 0.985 + 0.03 * s );
    vec2 e = min( q, 0.6 - q );
    float j = sfJoint( min( e.x, e.y ), 0.0018, px );
    c = mix( colC, c, j );
    r = mix( 0.8, 0.3, j );
    n = ( vec2( s, fract( s * 53.0 ) ) - 0.5 ) * 0.008;`,
  // Marble slabs 1.2 x 0.6 m with veins that run on from slab to slab
  marble: /* glsl */ `
    float row = floor( p.y / 0.6 );
    float x = p.x + mod( row, 2.0 ) * 0.6;
    vec2 id = vec2( floor( x / 1.2 ), row );
    vec2 q = vec2( x, p.y ) - id * vec2( 1.2, 0.6 );
    float s = sfHash( id + 0.5 );
    vec2 w = p * 1.5 + s * 23.0;
    w += 1.4 * vec2( sfNoise( w * 1.1 ), sfNoise( w * 1.3 + 7.0 ) );
    float v1 = abs( sfNoise( w * 1.4 ) - 0.5 );
    float v2 = abs( sfNoise( w * 3.1 + 11.0 ) - 0.5 );
    float cl = sfNoise( w * 0.8 + 3.0 );
    c = mix( colA, colB, 0.35 * cl );
    c = mix( c, colC, 0.6 * smoothstep( 0.055, 0.0, v1 ) * cl + 0.28 * smoothstep( 0.03, 0.0, v2 ) * sfFade( 60.0, px ) );
    vec2 e = min( q, vec2( 1.2, 0.6 ) - q );
    float j = sfJoint( min( e.x, e.y ), 0.0009, px );
    c *= mix( 0.7, 1.0, j );
    r = mix( 0.6, 0.12, j );
    n = ( vec2( s, fract( s * 53.0 ) ) - 0.5 ) * 0.005;`,
  // Terrazzo: stone chips of three colors in a light binder
  terrazzo: /* glsl */ `
    vec2 u = p * 34.0;
    vec2 i = floor( u );
    vec3 chip = colA;
    float d = 9.0;
    float hue = 0.0;
    for ( int a = - 1; a <= 1; a ++ ) for ( int b = - 1; b <= 1; b ++ ) {
      vec2 k = i + vec2( float( a ), float( b ) );
      vec2 o = k + 0.5 + 0.7 * ( vec2( sfHash( k ), sfHash( k + 41.0 ) ) - 0.5 );
      vec2 f = u - o;
      float an = sfHash( k + 7.0 ) * 6.2832;
      f = vec2( cos( an ) * f.x + sin( an ) * f.y, ( cos( an ) * f.y - sin( an ) * f.x ) * 1.6 );
      float z = max( abs( f.x ), abs( f.y ) * 0.8 + abs( f.x ) * 0.4 ) - 0.1 - 0.26 * sfHash( k + 3.0 );
      if ( z < d ) { d = z; hue = sfHash( k + 19.0 ); }
    }
    chip = hue < 0.4 ? colB : hue < 0.75 ? colC : colC * 0.45;
    float on = smoothstep( 0.05, - 0.05, d );
    vec3 far = mix( colA, mix( colB, colC, 0.5 ), 0.3 );
    c = mix( far, mix( colA, chip, on ), sfFade( 34.0, px ) );
    c *= 0.98 + 0.04 * sfNoise( p * 1.7 );
    r = 0.22;`,
  // Short pile carpet
  carpet: /* glsl */ `
    float m = sfNoise( p * 3.0 ) * 0.5 + sfNoise( p * 11.0 ) * 0.5;
    float f = sfNoise( p * vec2( 420.0, 300.0 ) ) - 0.5;
    c = mix( colA, colB, m ) * ( 1.0 + 0.5 * f * sfFade( 360.0, px ) );
    r = 1.0;
    n = ( vec2( sfNoise( p * 160.0 ), sfNoise( p * 160.0 + 31.0 ) ) - 0.5 ) * 0.5 * sfFade( 160.0, px );
    sfSheen = 0.7;`,
  // Polished screed: clouds at three sizes, faint trowel marks
  concrete: /* glsl */ `
    float a = sfNoise( p * 0.9 + 4.0 );
    float b = sfNoise( p * 3.7 + a * 2.0 );
    float d = sfNoise( p * vec2( 14.0, 9.0 ) + b * 2.0 );
    float t = a * 0.45 + b * 0.35 + d * 0.2;
    c = mix( colA, colB, t ) * ( 1.0 + 0.1 * ( sfNoise( p * 130.0 ) - 0.5 ) * sfFade( 130.0, px ) );
    r = 0.42 + 0.2 * b;`,
  // Lawn: large and small patches, blades close up
  grass: /* glsl */ `
    float a = sfNoise( p * 0.35 + 2.0 ) * 0.6 + sfNoise( p * 1.4 ) * 0.4;
    float b = sfNoise( p * 9.0 );
    float d = sfNoise( p * vec2( 95.0, 60.0 ) );
    // By the time of the year (scene/Garden.tsx)
    c = mix( mix( colA, hsLawnA, hsLawnOn ), mix( colB, hsLawnB, hsLawnOn ), a * 0.65 + b * 0.35 );
    c *= 1.0 + 0.55 * ( d - 0.5 ) * sfFade( 80.0, px ) + 0.16 * ( b - 0.5 );
    r = 1.0;
    n = ( vec2( sfNoise( p * 70.0 ), sfNoise( p * 70.0 + 19.0 ) ) - 0.5 ) * 0.9 * sfFade( 70.0, px );`,
  // Decking: boards 0.14 m wide with open joints
  deck: /* glsl */ `
    float row = floor( p.y / 0.14 );
    float x = p.x + sfHash( vec2( row, 1.3 ) ) * 3.0;
    float col = floor( x / 3.0 );
    float s = sfHash( vec2( row, col ) + 0.5 );
    vec2 q = vec2( x - col * 3.0, p.y - row * 0.14 );
    float g = sfGrain( q, s, px );
    c = sfWood( mix( colA, colB, s ), g );
    c *= 1.0 + 0.1 * sin( q.y * 1100.0 ) * sfFade( 180.0, px );
    float j = min( sfJoint( min( q.y, 0.14 - q.y ), 0.003, px ), sfJoint( min( q.x, 3.0 - q.x ), 0.002, px ) );
    c *= mix( 0.16, 1.0, j );
    r = 0.7 + 0.1 * g;`,
  // Large outdoor slabs 0.8 x 0.4 m, half shifted
  paving: /* glsl */ `
    float row = floor( p.y / 0.4 );
    float x = p.x + mod( row, 2.0 ) * 0.4;
    vec2 id = vec2( floor( x / 0.8 ), row );
    vec2 q = vec2( x, p.y ) - id * vec2( 0.8, 0.4 );
    float s = sfHash( id + 0.5 );
    float m = sfNoise( p * 6.0 + s * 30.0 ) * 0.6 + sfNoise( p * 26.0 ) * 0.4 * sfFade( 26.0, px );
    c = mix( colA, colB, s * 0.6 + m * 0.4 ) * ( 1.0 + 0.14 * ( sfNoise( p * 150.0 ) - 0.5 ) * sfFade( 150.0, px ) );
    vec2 e = min( q, vec2( 0.8, 0.4 ) - q );
    float j = sfJoint( min( e.x, e.y ), 0.004, px );
    c = mix( colC, c, j );
    r = 0.85;`,
  // Gravel: pebbles of random tone
  gravel: /* glsl */ `
    vec2 u = p * 42.0;
    vec2 i = floor( u );
    float d1 = 9.0;
    float tone = 0.0;
    vec2 dir = vec2( 0.0 );
    for ( int a = - 1; a <= 1; a ++ ) for ( int b = - 1; b <= 1; b ++ ) {
      vec2 k = i + vec2( float( a ), float( b ) );
      vec2 o = u - k - 0.5 - 0.8 * ( vec2( sfHash( k ), sfHash( k + 41.0 ) ) - 0.5 );
      float z = dot( o, o );
      if ( z < d1 ) { d1 = z; tone = sfHash( k + 19.0 ); dir = o; }
    }
    float f = sfFade( 42.0, px );
    c = mix( mix( colA, colB, 0.5 ), mix( colA, colB, tone ) * ( 1.08 - 0.9 * d1 ), f ) * ( 0.95 + 0.1 * sfNoise( p * 1.3 ) );
    r = 0.9;
    n = dir * 0.8 * f;`,
  // Still water: ripples from a few crossing waves, darker towards the deep
  water: /* glsl */ `
    float t = sfTime;
    vec2 g = vec2( 0.0 );
    g += vec2( 1.0, 0.3 ) * cos( dot( p, vec2( 1.0, 0.3 ) ) * 5.1 + t * 1.1 );
    g += vec2( - 0.5, 0.9 ) * cos( dot( p, vec2( - 0.5, 0.9 ) ) * 7.7 + t * 1.4 );
    g += vec2( 0.8, - 0.7 ) * cos( dot( p, vec2( 0.8, - 0.7 ) ) * 12.3 + t * 1.9 ) * 0.7;
    g += ( vec2( sfNoise( p * 6.0 + t * 0.3 ), sfNoise( p * 6.0 - t * 0.25 + 9.0 ) ) - 0.5 ) * 1.6;
    n = g * 0.035 * sfFade( 4.0, px );
    float k = sfNoise( p * 1.1 + t * 0.05 );
    c = mix( colA, colB, k );
    float caustic = pow( clamp( 0.5 + 0.5 * sin( ( p.x + g.x * 0.05 ) * 9.0 ) * sin( ( p.y + g.y * 0.05 ) * 9.0 ), 0.0, 1.0 ), 6.0 );
    c += colB * 0.35 * caustic * sfFade( 6.0, px );
    r = 0.06;`,
}

interface FloorLook {
  pattern: Pattern
  /** Two tones the pattern moves between and a third color: joints, veins or chips */
  a: string
  b: string
  c?: string
  metal?: number
}

/** Floors drawn by a shader; road, crosswalk and parking are canvas textures with markings */
export const FLOOR_LOOK: Partial<Record<FloorMaterial, FloorLook>> = {
  wood: { pattern: 'planks', a: '#cfa77a', b: '#ddbb92' },
  walnut: { pattern: 'planks', a: '#7c573c', b: '#936a4a' },
  herringbone: { pattern: 'herringbone', a: '#c39a6b', b: '#d5b085' },
  tile: { pattern: 'tiles', a: '#e6e3dd', b: '#d9d5cd', c: '#bdb8af' },
  slate: { pattern: 'tiles', a: '#4d5157', b: '#3f4247', c: '#2c2f33' },
  marble: { pattern: 'marble', a: '#f1efec', b: '#dcdad8', c: '#8d8c90' },
  terrazzo: { pattern: 'terrazzo', a: '#e9e4db', b: '#c98f6c', c: '#8b9a8d' },
  carpet: { pattern: 'carpet', a: '#c9c2b7', b: '#d8d2c8' },
  concrete: { pattern: 'concrete', a: '#b9b7b3', b: '#cfcdc9' },
  grass: { pattern: 'grass', a: '#6f9a4e', b: '#8fb765' },
  deck: { pattern: 'deck', a: '#a87d58', b: '#bb9069' },
  paving: { pattern: 'paving', a: '#cdc6ba', b: '#ddd7cc', c: '#a29a8c' },
  sidewalk: { pattern: 'tiles', a: '#cbcac6', b: '#bdbcb8', c: '#9b9a97' },
  gravel: { pattern: 'gravel', a: '#b3a894', b: '#e6dfd1' },
  water: { pattern: 'water', a: '#1f6f8f', b: '#3fa3b8' },
}

/** Declarations and the pattern of a floor for the standard material's fragment shader */
function patchFloor(shader: { vertexShader: string; fragmentShader: string }, pattern: Pattern) {
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vFloor;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvFloor = uv;')
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nvarying vec2 vFloor;\nuniform vec3 colA;\nuniform vec3 colB;\nuniform vec3 colC;\nuniform float sfTime;\nfloat sfSheen = 0.0;${SURFACE_GLSL}`)
    .replace(
      '#include <color_fragment>',
      `vec2 sfN = vec2( 0.0 );
  float sfR = 0.8;
  {
    vec2 p = vFloor;
    float px = max( length( dFdx( p ) ), length( dFdy( p ) ) );
    vec3 c = colA;
    float r = 0.8;
    vec2 n = vec2( 0.0 );
    ${PATTERN_GLSL[pattern]}
    diffuseColor.rgb = c;
    sfR = r;
    sfN = n;
  }`,
    )
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( sfR, 0.04, 1.0 );')
    // The floor lies flat: its tangents are the world's x and z axes
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize( normal + ( viewMatrix * vec4( sfN.x, 0.0, sfN.y, 0.0 ) ).xyz );')
    .replace('#include <opaque_fragment>', `${SHEEN_GLSL}#include <opaque_fragment>`)
}

/** Snow is cleared from these (roomLights.ts > FRAG_WEATHER), and from the roads with their markings */
const PATHS: FloorMaterial[] = ['paving', 'sidewalk', 'gravel', 'concrete', 'deck']
export const PATH = { STANDARD: '', HS_PATH: '' }

const floors = new Map<FloorMaterial, THREE.MeshStandardMaterial>()

/** Material of a floor's top face (shared by all rooms with it); null for road surfaces */
export function floorMaterial(floor: FloorMaterial): THREE.MeshStandardMaterial | null {
  const look = FLOOR_LOOK[floor]
  if (!look) return null
  let m = floors.get(floor)
  if (!m) {
    const made = new THREE.MeshStandardMaterial({ color: '#ffffff' })
    if (floor === 'water') made.defines = { ...made.defines, HS_DRY: '' }
    else if (PATHS.includes(floor)) made.defines = PATH
    else if (floor === 'grass') made.defines = { ...made.defines, HS_LAWN: '' }
    const uniforms = { colA: { value: new THREE.Color(look.a) }, colB: { value: new THREE.Color(look.b) }, colC: { value: new THREE.Color(look.c ?? look.a) }, sfTime: surfaceTime }
    made.onBeforeCompile = (shader, renderer) => {
      THREE.MeshStandardMaterial.prototype.onBeforeCompile.call(made, shader, renderer)
      Object.assign(shader.uniforms, uniforms)
      patchFloor(shader, look.pattern)
    }
    made.customProgramCacheKey = () => `floor-${look.pattern}`
    m = deeper(made, DEEPER.floor)
    floors.set(floor, m)
  }
  return m
}

/**
 * Slab of a floor part; the top face's uv are meters from the origin (the room's corner), so parts continue each other's
 * pattern and it moves with the room. drawn: its top is a picture (road markings), which covers it once: uv 0 to 1.
 * Two materials: the sides (0) and the top (1).
 */
const LAP = 0.0006
export function floorSlab(rect: Rect, ox: number, oz: number, drawn = false, thick = 0.12) {
  const g = new THREE.BoxGeometry(rect.w, thick, rect.d)
  const pos = g.attributes.position as THREE.BufferAttribute
  const uv = g.attributes.uv as THREE.BufferAttribute
  // Box faces: +x, -x, +y, -y, +z, -z with 4 vertices each. The top laps over its neighbor by a hair and the sides end just
  // below it: in one plane with the neighbor's top they would show as a dotted line
  for (let i = 0; i < 24; i++) if ((i < 8 || i > 15) && pos.getY(i) > 0) pos.setY(i, pos.getY(i) - 0.002)
  for (let i = 8; i < 12; i++) {
    pos.setX(i, pos.getX(i) + Math.sign(pos.getX(i)) * LAP)
    pos.setZ(i, pos.getZ(i) + Math.sign(pos.getZ(i)) * LAP)
    if (!drawn) uv.setXY(i, pos.getX(i) + rect.x + rect.w / 2 - ox, pos.getZ(i) + rect.z + rect.d / 2 - oz)
  }
  const faces = [...g.index!.array]
  g.setIndex([...faces.slice(0, 12), ...faces.slice(18), ...faces.slice(12, 18)])
  g.clearGroups()
  g.addGroup(0, 30, 0)
  g.addGroup(30, 6, 1)
  return g
}
