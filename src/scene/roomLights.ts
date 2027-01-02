import * as THREE from 'three'
import { deviceClass, isActive, isWorking, lightColor, lightLevel } from '@/ha/derive'
import { ofDomain } from '@/ha/states'
import type { HassEntity } from '@/ha/types'
import { bindingsOf, itemLightIds, ledOf, ledSource } from '@/model/bindings'
import { BEAM, gardenLightDimensions, gardenLightScale, isLightKind, isSlidingDoor, isWallOpening, SOLAR_LIGHT, treeScale } from '@/model/catalog'
import { hoodsOf, type Place, stripsOf } from '@/model/kitchen'
import { apertureOf, besideDoor, doorSides, exteriorSide, isOutdoor, rectsOf, roomAt, WALL_H, WALL_T } from '@/model/geometry'
import type { Item, ItemKind, Level, Rect, Room } from '@/model/types'
import { isSashMotor } from '@/model/sashes'
import { openNeighbors } from '@/model/walls'
import { isStreetRoom, onStreet } from '@/model/apartment'
import { STREET_LAMP_AUTO } from './kit/palette'
import { DEFAULT_Y } from './kit/registry'
import { THIN_GLSL } from './kit/thin'
import { localEntity } from '@/model/localDevices'
import { sendFirst } from './sendFirst'

/*
 * Room lights: light must not pass through walls, and a light in the hallway should light a large area. three.js point
 * lights know nothing about walls (an unshadowed light also lights the other side of a wall) and many of them are
 * expensive. Instead every MeshStandardMaterial gets a small addition:
 * - Each lamp only lights surfaces inside the rectangles of ITS OWN ROOM (room mask). Walls stand inside the room
 *   (geometry.ts > wallRuns); their outer faces lie exactly on the room boundary, so they stay outside the mask.
 * - The falloff is soft: a ceiling lamp (chandelier) takes its range from the room's diagonal and fills the whole room.
 * - Kinds: 0 point (chandelier, floor lamp, sconce...), 1 recessed spot (downward cone), 2 ceiling strip (room sized, top
 *   down: upper walls brighter, floor even), 3 line (LED strip: light comes from the strip's NEAREST point to the surface,
 *   so a long strip lights evenly along its length).
 * - Light passes through an open interior door into the next room: a second entry per door with the same source (same
 *   position, color, falloff) but only in the neighboring room and only where seen from the source THROUGH THE DOOR
 *   OPENING (the ray must cross the door plane inside the opening; edges 6 cm soft). A door-shaped patch of light falls
 *   in the next room. Not when the door sensor reports closed or the door is locked; an interior door without a sensor
 *   counts as open (same rule as Door).
 * - At night a lit room shines out of its windows onto the ground around the house (windowGlow, kind 4 turned outwards).
 * - At most HS_MAX lights; no shadows, no extra draws, just a short loop in the fragment shader.
 * - Kind 4, daylight (first person walk mode only; the ceiling blocks the sun from above, so it comes through windows and
 *   doors): every window facing outside and every open exterior door gives the room skylight. The source is the point of
 *   the opening's rectangle nearest to the surface and the light spreads into the room (along the opening's normal):
 *   bright near the window, fading deeper in the room. Curtains, roller blinds and venetian blinds reduce it as they
 *   close. When the sun hits that window, the bounce of the sun patch on the floor is added. Direct sun (the patches)
 *   comes from the shadowed sun light in Scene > Lights.
 * In daylight lamps contribute little (DAY_FACTOR; more in walk mode where the inside is dimmer); at night they are the
 * main light source.
 */

export const HS_MAX = 32
const HS_RECTS = 4
const DAY_FACTOR = 0.3
const FPS_DAY_FACTOR = 0.65
/** Daylight (kind 4): noon power of an open 1.2 x 1.2 m window; color of the sky and of the sun falling inside */
const WINDOW_POWER = 2.3
const SKY_TINT = new THREE.Color('#d4e2ff')
const SUN_TINT = new THREE.Color('#fff0d8')

/*
 * The light list sits in a small float texture (one row per light), not in uniform arrays: many Android GPUs allow only
 * 224 uniform vectors per fragment shader and 24 lights with their rectangles already needed 216, so the materials did not
 * compile there. Columns:
 * 0 position, range | 1 color, kind (+10 through a door) | 2-5 the light's rectangles (x0, z0, x1, z1)
 * 6 opening for light through a door: (plane, span start, span end, 0 none | 1 horizontal wall z=plane | 2 vertical wall
 *   x=plane); for daylight (kind 4) the opening's normal facing the room and minus half its height (nx, ny, nz, -h)
 * 7 line light: direction of the strip (unit) and half its length; for a spot the cosines of its cone
 * 8 box around all rectangles (rejects most lights with one read) | 9 height range (low, high), number of rectangles
 */
const COLS = 10
const hsData = new Float32Array(COLS * HS_MAX * 4)
const hsTex = new THREE.DataTexture(hsData, COLS, HS_MAX, THREE.RGBAFormat, THREE.FloatType)
hsTex.needsUpdate = true
sendFirst(hsTex)
const put = (row: number, col: number, x: number, y: number, z: number, w: number) => {
  const o = (row * COLS + col) * 4
  hsData[o] = x
  hsData[o + 1] = y
  hsData[o + 2] = z
  hsData[o + 3] = w
}

/** Contact shadows of the active floor (scene/contact.ts): picture (red walls, green furniture), where it lies (x0, z0, 1/width, 1/depth), on */
export const hsContact = {
  hsAo: { value: null as THREE.Texture | null },
  hsAoBox: { value: new THREE.Vector4() },
  hsAoOn: { value: 0 },
}
/** Weather on what lies under the open sky (scene/outside.ts): snow cover, wetness and falling rain (0-1; that one for water only, kit/water.ts), the height at every point below which it stays dry, where that picture lies, how far the lid of the house is lifted */
export const hsOutside = {
  hsSnow: { value: 0 },
  hsWet: { value: 0 },
  hsRain: { value: 0 },
  hsSky: { value: null as THREE.Texture | null },
  hsSkyBox: { value: new THREE.Vector4() },
  hsSkyRise: { value: 0 },
}
/** The heat map (scene/HeatLayer.tsx): how far it has come on (0-1), the open floor from above with every room in its color (scene/heatPicture.ts), where that picture lies */
export const hsHeat = {
  hsHeatOn: { value: 0 },
  hsHeatMap: { value: null as THREE.Texture | null },
  hsHeatBox: { value: new THREE.Vector4() },
}
/**
 * The garden through the year (scene/Garden.tsx). Fallen leaves or petals: a picture from above (their color, how much of the
 * ground they cover), where it lies, the height of the ground under the trees and the length of a leaf (m), on. The lawn: its
 * two tones, on.
 */
export const hsGarden = {
  hsLitter: { value: null as THREE.Texture | null },
  hsLitterBox: { value: new THREE.Vector4() },
  hsLitterAt: { value: new THREE.Vector2() },
  hsLitterOn: { value: 0 },
  hsLawnA: { value: new THREE.Color() },
  hsLawnB: { value: new THREE.Color() },
  hsLawnOn: { value: 0 },
}
const hsUniforms = {
  ...hsContact,
  ...hsOutside,
  ...hsHeat,
  ...hsGarden,
  hsCount: { value: 0 },
  hsTex: { value: hsTex },
  /** Highlights of the lamps on glossy surfaces (floors, metal, glass): 0 off (lite mode), 1 full */
  hsGloss: { value: 1 },
}
/** Lamp highlights on glossy surfaces: off in lite mode (scene/quality.ts). */
export const setLampGloss = (k: number) => {
  hsUniforms.hsGloss.value = k
}

const VERT_DECL = /* glsl */ `
varying vec3 vHsWorld;
#ifdef HS_PARTS${THIN_GLSL}
#endif`

const VERT_MAIN = /* glsl */ `
{
  vec4 hsW = vec4( transformed, 1.0 );
  #ifdef USE_BATCHING
    hsW = batchingMatrix * hsW;
  #endif
  #ifdef USE_INSTANCING
    hsW = instanceMatrix * hsW;
  #endif
  vHsWorld = ( modelMatrix * hsW ).xyz;
  #ifdef HS_PARTS
    vThin = thinOf( PART_SIZE, mat3( modelMatrix ) );
  #endif
}`

const FRAG_DECL = /* glsl */ `
uniform int hsCount;
uniform highp sampler2D hsTex;
uniform float hsGloss;
uniform sampler2D hsAo;
uniform vec4 hsAoBox;
uniform float hsAoOn;
uniform float hsSnow;
uniform float hsWet;
uniform sampler2D hsSky;
uniform vec4 hsSkyBox;
uniform float hsSkyRise;
uniform float hsHeatOn;
uniform sampler2D hsHeatMap;
uniform vec4 hsHeatBox;
varying vec3 vHsWorld;
#ifdef HS_LAWN
  uniform vec3 hsLawnA;
  uniform vec3 hsLawnB;
  uniform float hsLawnOn;
#endif
#if defined( HS_LAWN ) || defined( HS_PATH )
  uniform sampler2D hsLitter;
  uniform vec4 hsLitterBox;
  uniform vec2 hsLitterAt;
  uniform float hsLitterOn;
#endif
#ifdef HS_LEAF
  varying float vUp;
#endif
#ifdef HS_WIRE
  varying vec3 vWire;
#endif
#ifdef HS_PARTS
  flat varying float vThin;
  #define HS_THIN vThin
#endif
float hsHash( vec2 p ) {
  vec3 q = fract( vec3( p.xyx ) * 0.1031 );
  q += dot( q, q.yzx + 33.33 );
  return fract( ( q.x + q.y ) * q.z );
}
/** Soft noise, freq cycles per meter; finer than a pixel (px) it is its average */
float hsNoise( vec2 p, float freq, float px ) {
  p *= freq;
  vec2 i = floor( p );
  vec2 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  float n = mix( mix( hsHash( i ), hsHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( hsHash( i + vec2( 0.0, 1.0 ) ), hsHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
  return mix( n, 0.5, smoothstep( 0.35, 0.95, freq * px ) );
}
#define hsAt( c, i ) texelFetch( hsTex, ivec2( c, i ), 0 )
#define HS_LUMA vec3( 0.2126, 0.7152, 0.0722 )
// How much light still arrives here: 1 open, less where furniture and walls close it in (scene/contact.ts)
float hsOpen( vec3 n ) {
  float y = vHsWorld.y;
  if ( hsAoOn < 0.5 || y < - 0.3 || y > 2.65 ) return 1.0;
  if ( n.y > 0.5 ) {
    if ( y > 0.09 ) return 1.0;
    vec2 m = texture2D( hsAo, ( vHsWorld.xz - hsAoBox.xy ) * hsAoBox.zw ).rg;
    return 1.0 - min( 0.78, 0.62 * m.r + 0.8 * m.g );
  }
  if ( n.y < - 0.5 ) return 1.0;
  // A side: what stands in front of it. Its own wall or furniture reaches there a little too, so weak values do not count
  vec2 m = texture2D( hsAo, ( vHsWorld.xz + n.xz * 0.2 - hsAoBox.xy ) * hsAoBox.zw ).rg;
  float corner = clamp( ( m.r - 0.5 ) * 1.6, 0.0, 1.0 );
  float behind = clamp( ( m.g - 0.35 ) * 1.5, 0.0, 1.0 ) * ( 1.0 - smoothstep( 0.3, 1.1, y ) );
  return ( 1.0 - 0.32 * corner ) * ( 1.0 - 0.5 * behind ) * ( 1.0 - 0.24 * exp( - max( y, 0.0 ) * 10.0 ) );
}`

/**
 * Leaves that fell from the trees (petals in spring) lie on the ground around them, under the snow. They are painted, not
 * modeled: nothing lies on anything, so nothing can flicker, and finer than a pixel they are their average color. Three
 * layers of cells with at most one leaf each, every layer at its own angle.
 */
const FRAG_LITTER = /* glsl */ `
#if defined( HS_LAWN ) || defined( HS_PATH )
if ( hsLitterOn > 0.0 && abs( vHsWorld.y - hsLitterAt.x ) < 0.2 ) {
  vec2 lp = vHsWorld.xz;
  // Out here, where all pixels go: some chips do not know the size of a pixel where only a few of them do
  float px = max( length( dFdx( lp ) ), length( dFdy( lp ) ) );
  vec4 fell = textureLod( hsLitter, ( lp - hsLitterBox.xy ) * hsLitterBox.zw, 0.0 );
  // Stored as square roots: dark browns keep their steps
  fell.rgb *= fell.rgb;
  if ( fell.a > 0.004 && vHsWorld.y > textureLod( hsSky, ( lp - hsSkyBox.xy ) * hsSkyBox.zw, 0.0 ).r + hsSkyRise ) {
    float size = hsLitterAt.y;
    float share = hsLitterOn * clamp( fell.a * ( 0.45 + 1.1 * hsNoise( lp, 1.3, px ) ), 0.0, 1.0 );
    float close = 1.0 - smoothstep( 0.22, 0.55, px / size );
    vec3 c = diffuseColor.rgb;
    // Petals would look like a haze over the lawn: as patches, and a little fewer
    vec3 far = mix( c, fell.rgb * 0.92, 1.0 - pow( 1.0 - 0.2 * share * ( 0.35 + 1.3 * hsNoise( lp + 5.0, 4.3, px ) ), 3.0 ) );
    if ( close > 0.0 ) {
      float cell = 1.32 * size;
      mat2 turn = mat2( 0.83, 0.56, - 0.56, 0.83 );
      for ( int k = 0; k < 3; k ++ ) {
        lp = turn * lp + 17.3;
        vec2 id = floor( lp / cell );
        float h = hsHash( id + 0.31 );
        if ( h > share ) continue;
        vec2 f = ( fract( lp / cell ) - 0.5 - 0.24 * ( vec2( hsHash( id + 3.1 ), hsHash( id + 5.7 ) ) - 0.5 ) ) * cell;
        float g = hsHash( id + 9.4 );
        float a = 6.2832 * g;
        f = vec2( cos( a ) * f.x + sin( a ) * f.y, cos( a ) * f.y - sin( a ) * f.x );
        float u = 2.0 * f.x / size;
        float d = 0.31 * size * ( 1.0 - u * u ) - abs( f.y );
        // Its shadow on what is below, then the leaf with its rib
        c *= 1.0 - 0.3 * smoothstep( - 0.14 * size - px, 0.02 * size, d );
        vec3 one = fell.rgb * ( 0.62 + 0.72 * fract( g * 37.0 ) ) * ( 1.0 - 0.22 * ( 1.0 - smoothstep( 0.0, 0.03 * size + px, abs( f.y ) ) ) );
        one = mix( one, one.grb, 0.16 * ( fract( g * 91.0 ) - 0.2 ) );
        c = mix( c, one, smoothstep( - 0.6 * px, 0.6 * px, d ) );
      }
    }
    diffuseColor.rgb = mix( far, c, close );
    roughnessFactor = mix( roughnessFactor, 0.9, share );
  }
}
#endif`

/**
 * Snow lies on what faces up, first in patches; rain darkens it, makes it shine and stands in puddles on flat ground.
 * HS_DRY: a material the weather leaves alone. HS_PATH: a road or a path. HS_LEAF: leaves. HS_WIRE: twigs. HS_BLANKET: the sides turn white too
 * (solar panels, the edge of a lawn). HS_THIN: the size of the part (m, kit/batch.ts; HS_PARTS: of a merged mesh, kit/thin.ts).
 * White next to dark is the strongest contrast in the picture, so nothing narrower than a pixel may have it: it would break up
 * into dots and dashes that flicker as soon as the camera moves. A narrow top (a board on edge, a rail) therefore keeps the
 * color of its sides from afar, and the thin side of a flat part (a slat, a curb) turns white with its top.
 */
const FRAG_WEATHER = /* glsl */ `
#ifndef HS_DRY
if ( hsSnow + hsWet > 0.004 ) {
  float px = max( length( dFdx( vHsWorld ) ), length( dFdy( vHsWorld ) ) );
  vec3 facing = nonPerturbedNormal;
  #ifdef HS_LEAF
    // By the shape of the crown (kit/foliage.tsx > Pen), not leaf by leaf. Leaves of its far side that stick out over the
    // top have caught it as well, or they would line the white with green dots
    float up = max( vUp, 0.9 * smoothstep( 0.0, 0.4, - dot( facing * faceDirection, normalize( vViewPosition ) ) ) * smoothstep( - 0.7, - 0.35, vUp ) );
  #else
    float up = inverseTransformDirection( facing, viewMatrix ).y;
  #endif
  float whole = 0.0;
  #ifdef HS_BLANKET
    whole = 1.0;
  #endif
  #ifdef HS_THIN
    if ( HS_THIN < 0.0 ) whole = 1.0 - smoothstep( 0.8, 2.4, - HS_THIN / px );
  #endif
  #ifdef HS_WIRE
    // From afar a twig and the snow on it are one color (kit/surface.ts > WIRE_GLSL)
    float fine = 1.0 - smoothstep( 2.0, 6.0, vWire.z / px );
    whole = fine;
  #endif
  // Not its underside; the lower edge of a panel on a steep roof leans over too
  bool shows = up > - 0.75;
  if ( shows ) up = max( up, 0.95 * whole );
  #ifdef HS_LEAF
    // The light falls on a cap of snow, not on each leaf in it
    whole = 0.8;
  #endif
  if ( shows ) facing = normalize( mix( facing, ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz, whole ) );
  float rain = hsWet;
  #ifdef HS_PATH
    // Somebody has cleared it: below the snow that stayed it is wet
    rain = max( hsWet, 0.7 * smoothstep( 0.1, 0.5, hsSnow ) );
  #endif
  if ( up > 0.2 && vHsWorld.y > textureLod( hsSky, ( vHsWorld.xz - hsSkyBox.xy ) * hsSkyBox.zw, 0.0 ).r + hsSkyRise ) {
    // Each layer of the noise lies at its own angle, or its squares would show in the patches
    float a = hsNoise( vHsWorld.xz, 0.6, px );
    float b = hsNoise( mat2( 0.8, 0.6, -0.6, 0.8 ) * vHsWorld.xz + 7.0, 2.7, px );
    float c = hsNoise( mat2( 0.5, -0.866, 0.866, 0.5 ) * vHsWorld.xz + 3.0, 15.0, px );
    #ifdef HS_LEAF
      // Softly down the crown: with a sharp edge neighboring leaves would be white and green. Seen from below it has none
      float lay = smoothstep( 0.0, 0.8, hsSnow * 1.7 - 0.7 * ( 1.0 - 0.5 * a - 0.5 * b ) ) * smoothstep( 0.1, 0.9, up ) * smoothstep( - 0.25, 0.05, inverseTransformDirection( normalize( vViewPosition ), viewMatrix ).y );
    #elif defined( HS_PATH )
      float lay = 0.8 * min( hsSnow * 3.0, 1.0 ) * smoothstep( 0.4, 0.95, 0.65 * a + 0.22 * b + 0.13 * c ) * smoothstep( 0.3, 0.8, up );
    #else
      float lay = smoothstep( 0.0, 0.3, hsSnow * 1.7 * smoothstep( 0.3, 0.8, up ) - 0.7 * ( 1.0 - 0.35 * a - 0.35 * b - 0.3 * c ) );
    #endif
    #ifdef HS_THIN
      if ( HS_THIN > 0.0 ) lay *= smoothstep( 0.8, 2.4, HS_THIN / px );
    #endif
    #ifdef HS_WIRE
      lay *= mix( 1.0, 0.88 * smoothstep( - 0.1, 0.5, vWire.y ), fine );
    #endif
    float damp = rain * smoothstep( 0.55, 0.95, up ) * ( 1.0 - lay );
    float pool = damp * smoothstep( 0.55, 0.62, 0.65 * a + 0.35 * b ) * step( 0.99, up ) * step( roughnessFactor, 0.97 );
    diffuseColor.rgb *= 1.0 - 0.3 * damp - 0.2 * pool;
    roughnessFactor = mix( mix( roughnessFactor, roughnessFactor * 0.6, damp ), 0.06, pool );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.87, 0.905, 0.955 ) * ( 0.95 + 0.1 * a ), lay );
    roughnessFactor = mix( roughnessFactor, 0.92, lay );
    metalnessFactor *= 1.0 - lay;
    normal = normalize( mix( normal, facing, max( lay * 0.8, pool ) ) + lay * 0.12 * ( viewMatrix * vec4( b - 0.5, 0.0, c - 0.5, 0.0 ) ).xyz );
  }
}
#endif
`

/**
 * The heat map: a room with all that stands in it looks as if it were made of clay in the color of its value, a little lighter
 * or darker as each thing is. Everything else loses its colors (FRAG_GRAY), so only the map has any; people and pets stay as
 * they are (HS_ALIVE).
 */
const FRAG_HEAT = /* glsl */ `
float hsTint = 0.0;
#ifndef HS_ALIVE
if ( hsHeatOn > 0.0 && vHsWorld.y > - 0.3 && vHsWorld.y < 2.75 ) {
  // A wall belongs to the room it faces
  vec2 at = vHsWorld.xz + 0.04 * inverseTransformDirection( normal, viewMatrix ).xz;
  vec4 room = texture2D( hsHeatMap, ( at - hsHeatBox.xy ) * hsHeatBox.zw );
  hsTint = hsHeatOn * step( 0.5, room.a );
  diffuseColor.rgb = mix( diffuseColor.rgb, room.rgb * ( 0.74 + 0.36 * smoothstep( 0.0, 0.7, dot( diffuseColor.rgb, HS_LUMA ) ) ), hsTint * 0.92 );
  metalnessFactor *= 1.0 - hsTint;
  roughnessFactor = mix( roughnessFactor, 0.9, hsTint );
}
#endif
#include <lights_physical_fragment>`
const FRAG_GRAY = /* glsl */ `
#ifndef HS_ALIVE
if ( hsHeatOn > 0.0 ) {
  float drain = 0.9 * ( hsHeatOn - hsTint );
  #define HS_DRAIN( c, k ) c = mix( c, vec3( dot( c, HS_LUMA ) ), k )
  HS_DRAIN( reflectedLight.directDiffuse, drain );
  HS_DRAIN( reflectedLight.indirectDiffuse, drain );
  HS_DRAIN( reflectedLight.directSpecular, drain );
  HS_DRAIN( reflectedLight.indirectSpecular, drain );
  HS_DRAIN( totalEmissiveRadiance, 0.9 * hsHeatOn );
}
#endif`

const FRAG_MAIN = /* glsl */ `
vec3 hsN = inverseTransformDirection( normal, viewMatrix );
float hsLit = hsOpen( hsN );
reflectedLight.indirectDiffuse *= hsLit;
reflectedLight.indirectSpecular *= hsLit;
// Sunlight comes from one side: it reaches most of what the sky light does not
reflectedLight.directDiffuse *= mix( 1.0, hsLit, 0.45 );
if ( hsCount > 0 ) {
  vec3 hsV = inverseTransformDirection( normalize( vViewPosition ), viewMatrix );
  vec3 hsIrr = vec3( 0.0 );
  vec3 hsSpec = vec3( 0.0 );
  float hsA2 = max( pow4( material.roughness ), 0.0008 );
  bool hsShiny = hsGloss > 0.0 && material.roughness < 0.78;
  for ( int i = 0; i < ${HS_MAX}; i ++ ) {
    if ( i >= hsCount ) break;
    vec4 bx = hsAt( 8, i );
    if ( vHsWorld.x < bx.x || vHsWorld.x > bx.z || vHsWorld.z < bx.y || vHsWorld.z > bx.w ) continue;
    // Within the floor in height too: does not light the roof or the floors above and below
    vec4 yr = hsAt( 9, i );
    if ( vHsWorld.y < yr.x || vHsWorld.y > yr.y ) continue;
    vec4 rcs[ ${HS_RECTS} ];
    bool hsIn = false;
    int hsParts = int( yr.z );
    for ( int r = 0; r < ${HS_RECTS}; r ++ ) {
      if ( r >= hsParts ) break;
      vec4 rc = hsAt( 2 + r, i );
      rcs[ r ] = rc;
      if ( vHsWorld.x > rc.x && vHsWorld.x < rc.z && vHsWorld.z > rc.y && vHsWorld.z < rc.w ) hsIn = true;
    }
    if ( ! hsIn ) continue;
    vec4 P = hsAt( 0, i );
    vec4 Cl = hsAt( 1, i );
    // Light through a door: the ray from the source to the surface must cross the door plane inside the opening.
    vec4 Pt = hsAt( 6, i );
    float vis = 1.0;
    if ( Pt.w > 0.5 ) {
      bool hz = Pt.w < 1.5;
      float pa = hz ? P.z : P.x;
      float fa = hz ? vHsWorld.z : vHsWorld.x;
      if ( abs( fa - pa ) < 1e-4 ) continue;
      float t = ( Pt.x - pa ) / ( fa - pa );
      if ( t <= 0.0 || t >= 1.0 ) continue;
      vec3 X = P.xyz + t * ( vHsWorld - P.xyz );
      float al = hz ? X.x : X.z;
      vis = smoothstep( Pt.y, Pt.y + 0.06, al ) * ( 1.0 - smoothstep( Pt.z - 0.06, Pt.z, al ) ) * ( 1.0 - smoothstep( 2.1, 2.2, X.y ) );
      if ( vis <= 0.0 ) continue;
    }
    // Kind: 0 point, 1 spot, 2 ceiling strip, 3 line, 4 daylight, 5 out of a window; +10 for light through a door (no
    // in-room bounce term)
    float sp = step( 9.5, Cl.w );
    float ty = Cl.w - 10.0 * sp;
    // For a line light the source is the strip's point nearest to the surface; for daylight within the opening's rectangle (in height too)
    vec3 Ps = P.xyz;
    vec4 ax = hsAt( 7, i );
    if ( ty > 2.5 ) {
      Ps = P.xyz + ax.xyz * clamp( dot( vHsWorld - P.xyz, ax.xyz ), - ax.w, ax.w );
      if ( ty > 3.5 ) Ps.y = P.y + clamp( vHsWorld.y - P.y, Pt.w, - Pt.w );
    }
    // In a multi-part (L, T, U) room light cannot turn a corner (otherwise the other arm of an L is as bright as the part
    // with the lamp). The segment from the source to the surface is intersected with the part boxes (per box the span
    // of the segment inside it); the part that starts at the source and stays inside without a break is found. The
    // shadow darkens smoothly with the length behind the corner; at its darkest only the bounce remains (20%).
    // Not for door spill and ceiling strips.
    if ( hsParts > 1 && sp < 0.5 && ( ty < 1.5 || ty > 2.5 ) ) {
      vec2 o = Ps.xz;
      vec2 dv = vHsWorld.xz - o;
      vec2 dd = vec2( abs( dv.x ) < 1e-5 ? 1e-5 : dv.x, abs( dv.y ) < 1e-5 ? 1e-5 : dv.y );
      float ta[ ${HS_RECTS} ];
      float tb[ ${HS_RECTS} ];
      for ( int r = 0; r < ${HS_RECTS}; r ++ ) {
        ta[ r ] = 2.0;
        tb[ r ] = -1.0;
        if ( r >= hsParts ) continue;
        vec4 rc = rcs[ r ] + vec4( -0.03, -0.03, 0.03, 0.03 );
        vec2 t0 = ( rc.xy - o ) / dd;
        vec2 t1 = ( rc.zw - o ) / dd;
        vec2 lo = min( t0, t1 );
        vec2 hi = max( t0, t1 );
        ta[ r ] = max( max( lo.x, lo.y ), 0.0 );
        tb[ r ] = min( min( hi.x, hi.y ), 1.0 );
      }
      float reach = 0.0;
      for ( int pass = 0; pass < ${HS_RECTS}; pass ++ ) {
        for ( int r = 0; r < ${HS_RECTS}; r ++ ) {
          if ( ta[ r ] <= reach + 1e-3 && tb[ r ] > reach ) reach = tb[ r ];
        }
      }
      float hidden = ( 1.0 - clamp( reach, 0.0, 1.0 ) ) * length( dv );
      vis *= mix( 1.0, 0.2, smoothstep( 0.0, 0.6, hidden ) );
    }
    vec3 Lv = Ps - vHsWorld;
    float d = length( Lv );
    vec3 l = Lv / max( d, 1e-4 );
    float nl = clamp( dot( hsN, l ), 0.0, 1.0 );
    float win = pow2( clamp( 1.0 - pow4( d / P.w ), 0.0, 1.0 ) );
    float k;
    // direct: the part that also makes a highlight on a glossy surface
    float direct = 0.0;
    if ( ty > 3.5 ) {
      // daylight: spreads from the opening into the room (normal Pt.xyz); bright in front, fading deeper, a little even bounce
      float emit = clamp( dot( Pt.xyz, - l ), 0.0, 1.0 );
      direct = win * emit * ( 0.9 / ( 1.0 + 0.3 * d * d ) + 0.8 / ( 1.0 + 4.0 * d * d ) );
      k = win * 0.1 * step( ty, 4.5 ) + direct * ( 0.2 + 0.8 * nl );
    } else if ( ty < 0.5 || ty > 2.5 ) {
      // point and line: a bright pool around the source (near field, ~1 m) + a soft falloff spreading into the room + a
      // little even bounce. The light looks like it comes from the source, and the room still fills.
      direct = win * ( 0.62 / ( 1.0 + 0.12 * d * d ) + 1.1 / ( 1.0 + 3.0 * d * d ) );
      k = win * 0.11 * ( 1.0 - sp ) + direct * ( 0.25 * ( 1.0 - sp ) + 0.75 * nl );
    } else if ( ty < 1.5 ) {
      // recessed spot: downward cone; cosines of the outer and inner edge in ax.xy (Item.beam, spotCone) and a little bounce
      direct = win / ( 1.0 + 0.2 * d * d ) * smoothstep( ax.x, ax.y, l.y );
      k = direct * nl + 0.1 * win / ( 1.0 + 0.2 * d * d );
    } else {
      // ceiling strip: room sized, top down; upper walls bright, upward faces (floor, table) even
      float up = clamp( hsN.y, 0.0, 1.0 );
      float wall = 1.0 - abs( hsN.y );
      float h = clamp( vHsWorld.y / 2.5, 0.0, 1.0 );
      k = 0.22 + 0.5 * up + wall * ( 0.15 + 0.85 * h * h );
    }
    hsIrr += Cl.rgb * k * vis;
    // Highlight (GGX with a cheap visibility term): lamps mirrored softly in a polished floor, metal and glass
    if ( hsShiny && direct > 0.004 && nl > 0.0 ) {
      vec3 hh = normalize( l + hsV );
      float nh = clamp( dot( hsN, hh ), 0.0, 1.0 );
      float lh = clamp( dot( l, hh ), 0.0, 1.0 );
      float q = nh * nh * ( hsA2 - 1.0 ) + 1.0;
      hsSpec += Cl.rgb * ( vis * direct * nl * min( hsA2 / ( q * q * max( 0.1, lh * lh ) * ( material.roughness * 4.0 + 2.0 ) ), 12.0 ) );
    }
  }
  // The eye gets used to a bright room: many lamps together, or one close by, do not burn it out
  float hsTop = max( hsIrr.r, max( hsIrr.g, hsIrr.b ) );
  if ( hsTop > 2.2 ) hsIrr *= ( 4.0 - 1.8 * exp( ( 2.2 - hsTop ) / 1.8 ) ) / hsTop;
  // Contact shadows hold back the lamps too
  hsIrr *= mix( 1.0, hsLit, 0.85 );
  // Metal mirrors the lit room around it: half of the light stays as a diffuse share, or steel would be black at night
  reflectedLight.directDiffuse += hsIrr * BRDF_Lambert( material.diffuseColor ) * ( 1.0 - 0.5 * material.metalness );
  reflectedLight.directSpecular += hsSpec * material.specularColorBlended * hsGloss * RECIPROCAL_PI;
}
if ( hsTint > 0.0 ) {
  // A color of the map means the same by day, at night and under a warm lamp: light and shade only model the shapes
  float lit = dot( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, HS_LUMA ) / max( dot( material.diffuseColor, HS_LUMA ), 0.004 );
  reflectedLight.directDiffuse = mix( reflectedLight.directDiffuse, material.diffuseColor * ( 0.62 + 0.55 * lit / ( lit + 0.7 ) ), hsTint );
  reflectedLight.indirectDiffuse *= 1.0 - hsTint;
  reflectedLight.directSpecular *= 1.0 - 0.9 * hsTint;
  reflectedLight.indirectSpecular *= 1.0 - 0.9 * hsTint;
}`

/**
 * Adds room lights to all standard materials (once, when the module loads). The uniforms are shared objects: every
 * material sees the same arrays; when lights change only the arrays are updated.
 */
THREE.MeshStandardMaterial.prototype.onBeforeCompile = function (shader) {
  Object.assign(shader.uniforms, hsUniforms)
  shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>${VERT_DECL}`).replace('#include <worldpos_vertex>', `#include <worldpos_vertex>${VERT_MAIN}`)
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>${FRAG_DECL}`).replace('#include <lights_physical_fragment>', FRAG_LITTER + FRAG_WEATHER + FRAG_HEAT).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>${FRAG_MAIN}${FRAG_GRAY}`)
}

/** Room lights, contact shadows, the weather, the heat map and the seasons are turned off while drawing thumbnails (objects at the origin could fall inside a room). */
export function withoutRoomLights(fn: () => void) {
  const off = [hsUniforms.hsCount, hsContact.hsAoOn, hsOutside.hsSnow, hsOutside.hsWet, hsOutside.hsRain, hsHeat.hsHeatOn, hsGarden.hsLitterOn, hsGarden.hsLawnOn]
  const were = off.map((u) => u.value)
  for (const u of off) u.value = 0
  try {
    fn()
  } finally {
    off.forEach((u, i) => (u.value = were[i]))
  }
}

export interface RoomLight {
  /** Which lamp (or door, window) the light belongs to: it fades from its last color when that changes */
  key?: string
  pos: [number, number, number]
  range: number
  color: THREE.Color
  /** 0 point, 1 recessed spot, 2 ceiling strip, 3 line (LED strip), 4 daylight (window, exterior door) */
  type: 0 | 1 | 2 | 3 | 4
  /** Area the light is confined to (the room's rectangles); unlimited when empty */
  rects: Rect[]
  /** Light passing through a door into the next room: the door opening (plane and span) */
  portal?: { horizontal: boolean; line: number; a0: number; a1: number }
  /** Line light (kind 3) and daylight (kind 4): world direction and half length of the strip / opening */
  axis?: [number, number, number, number]
  /** Daylight (kind 4): the opening's normal facing the room and half its height */
  normal?: [number, number, number]
  halfH?: number
  /** Light out of a window at night (kind 4 turned outwards): no even bounce, or the wall around the window would light up */
  out?: boolean
  /** Alarm light (red in every room while the alarm is triggered; AlarmFlash pulses it) */
  alarm?: boolean
  /**
   * Height range (local to the active floor): an indoor light stays between floor and ceiling (clipped only horizontally,
   * a room light would also light the roof above the room, the upper floor in walk mode and the lower floor in view
   * mode). Unlimited when missing.
   */
  y?: [number, number]
}

/** Whether the door is open: by its door sensor or curtain if there is one, else open unless locked (an interior door is a passage). */
function doorOpen(door: Item, entities: Record<string, HassEntity>) {
  // A doorless wall opening is always a passage
  if (isWallOpening(door)) return true
  const bound = bindingsOf(door)
    .map((id) => entities[id])
    .filter((e): e is HassEntity => Boolean(e))
  const contacts = bound.filter((e) => e.entity_id.startsWith('cover.') || (e.entity_id.startsWith('binary_sensor.') && ['door', 'window', 'opening', 'garage_door'].includes(deviceClass(e))))
  if (contacts.length) return contacts.some((e) => isActive(e))
  return !bound.some((e) => e.entity_id.startsWith('lock.') && e.state === 'locked')
}

/** Light source of each lamp kind: local position on the item, range ('room': room diagonal), power, kind. */
const SPEC: Partial<Record<ItemKind, { at: [number, number, number]; range: number | 'room'; power: number; type: 0 | 1 | 2 | 3; half?: number }>> = {
  pendant: { at: [0, 1.85, 0], range: 'room', power: 3.6, type: 0 },
  // Floor lamps and sconces light the room more
  floorLamp: { at: [0, 1.5, 0], range: 8, power: 4.6, type: 0 },
  deskLamp: { at: [0, 0.27, 0.1], range: 2.6, power: 1.3, type: 0 },
  wallLight: { at: [0, 1.98, 0.2], range: 8, power: 5, type: 0 },
  // LED strips are stronger (otherwise counter and bedroom LEDs look far too dim). half: of the default 2 m; a strip with
  // its own length (Item.len) lights along all of it
  ledStrip: { at: [0, 0, 0.05], range: 4, power: 2.4, type: 3, half: 1 },
  mirrorLight: { at: [0, 1.9, 0.15], range: 3.5, power: 1.8, type: 0 },
  downlight: { at: [0, 2.55, 0], range: 4.2, power: 3.4, type: 1 },
  utilityLight: { at: [0, 2.5, 0], range: 5, power: 3.2, type: 3, half: 0.6 },
  ceilingStrip: { at: [0, 2.5, 0], range: 99, power: 1.6, type: 2 },
  // A ceiling light lights the whole room like a chandelier, a track spot its surroundings, a table lamp what is near (kit/smart.tsx)
  ceilingLight: { at: [0, 2.45, 0], range: 'room', power: 3.6, type: 0 },
  trackLight: { at: [0, 2.3, 0.1], range: 5, power: 3, type: 0 },
  tableLamp: { at: [0, 0.4, 0], range: 3, power: 1.6, type: 0 },
  // A garden lamp lights its surroundings (kit/outdoor.tsx)
  gardenLight: { at: [0, 0.95, 0], range: 6, power: 2.6, type: 0 },
  // Street lamp (kit/street.tsx): high up, wide; position per model in STREET_LAMP
  streetLamp: { at: [0, 3.84, 1.02], range: 11, power: 9, type: 0 },
  nightLight: { at: [0, 0.27, 0.05], range: 1.8, power: 0.7, type: 0 },
  floodlight: { at: [0, 2.4, 0.3], range: 8, power: 6, type: 0 },
  lightPanels: { at: [0, 1.62, 0.1], range: 3, power: 1.6, type: 0 },
  neonSign: { at: [0, 1.7, 0.08], range: 2.4, power: 1.1, type: 0 },
  candles: { at: [0, 0.2, 0], range: 1.8, power: 0.6, type: 0 },
  woodStove: { at: [0, 0.45, 0.35], range: 4.5, power: 2.4, type: 0 },
  sauna: { at: [0, 1.6, 0], range: 2.2, power: 1.4, type: 0 },
  alarmClock: { at: [0, 0.09, 0], range: 1.6, power: 0.6, type: 0 },
  christmasTree: { at: [0, 1.0, 0], range: 3, power: 1.6, type: 0 },
  patioHeater: { at: [0, 2.0, 0], range: 3.5, power: 2.6, type: 0 },
  firePit: { at: [0, 0.4, 0], range: 4, power: 2.8, type: 0 },
}

/**
 * Light that a device gives besides its main job: the lamp of a hood or carport, the grow light of an indoor garden, the
 * fire in an oven, the screen of an arcade machine. by 'lamp': the bound light (else the device itself when it is on),
 * 'work': while it works (ha/derive.ts > isWorking), 'on': while it is on. color: when the entity has none of its own.
 */
const BUILT_IN: Partial<Record<ItemKind, { by: 'lamp' | 'work' | 'on'; at: [number, number, number]; range: number; power: number; type: 0 | 1; color: string }>> = {
  rangeHood: { by: 'lamp', at: [0, 1.68, 0], range: 2.6, power: 2.6, type: 1, color: '#ffe2b8' },
  cookerHood: { by: 'lamp', at: [0, 1.62, 0.05], range: 2.6, power: 2.6, type: 1, color: '#ffe2b8' },
  carport: { by: 'lamp', at: [0, 2.2, 0], range: 7, power: 4, type: 0, color: '#ffdcae' },
  stairs: { by: 'lamp', at: [0, 1.4, 0.3], range: 3.4, power: 1.1, type: 0, color: '#ffd9a8' },
  smartGarden: { by: 'lamp', at: [0, 0.36, 0.05], range: 1.7, power: 0.9, type: 0, color: '#ffe6f4' },
  pool: { by: 'lamp', at: [0, 0.35, 0], range: 6, power: 1.1, type: 0, color: '#8fd8ff' },
  hotTub: { by: 'lamp', at: [0, 1.05, 0], range: 3, power: 0.7, type: 0, color: '#8fd8ff' },
  aquarium: { by: 'lamp', at: [0, 1.15, 0.1], range: 2.4, power: 0.9, type: 0, color: '#bfe6ff' },
  laserProjector: { by: 'on', at: [0, 1.05, 0.3], range: 4.6, power: 1.5, type: 0, color: '#cfdcff' },
  arcade: { by: 'on', at: [0, 1.3, 0.4], range: 2.4, power: 0.8, type: 0, color: '#c59bff' },
  pixelClock: { by: 'on', at: [0, 0.05, 0.08], range: 1, power: 0.35, type: 0, color: '#ffd9a0' },
  pizzaOven: { by: 'work', at: [0, 1, 0.6], range: 3, power: 1.8, type: 0, color: '#ff8a3c' },
  infraredPanel: { by: 'work', at: [0, 1.3, 0.2], range: 3, power: 0.8, type: 0, color: '#ff7a3a' },
}

/**
 * Local positions of the street lamp lenses (same as kit/street.tsx > STREET_LAMP_LIGHTS): single arm, double arm,
 * classic lantern. The light falls on the room below the lens (the arm reaches over the road); if the pole stands in a
 * different room, that room gets a weaker light too.
 */
const STREET_LAMP: Record<string, [number, number, number][]> = {
  single: [[0, 3.84, 1.02]],
  double: [
    [0, 3.84, 1.02],
    [0, 3.84, -1.02],
  ],
  classic: [[0, 3.25, 0]],
}

const _c = new THREE.Color()

/**
 * Cone of a recessed spot (the beam spread is adjustable): Item.beam is the full cone angle (degrees, default 90). The
 * outer edge is half the angle, the inner (fully bright) edge 55% of that; their cosines go to the shader (hsAxis.xy).
 */
export function spotCone(beam = BEAM.def): [number, number, number, number] {
  const outer = (Math.min(BEAM.max, Math.max(BEAM.min, beam)) / 2) * (Math.PI / 180)
  return [Math.cos(outer), Math.cos(outer * 0.55), 0, 0]
}

/** Sky in walk mode: daylight level (0-1), direction towards the sun and strength of the direct sun (0-1; scene/sun.ts). */
export interface SkyLight {
  level: number
  sun: [number, number, number]
  strength: number
}

/** Light passing the window covering (0-1): covering type in Item.variant, openness from the linked shade motor (kit/devices.tsx > Shade). */
function shadePass(win: Item, entities: Record<string, HassEntity>) {
  const type = win.variant ?? 'curtain'
  if (type === 'none') return 1
  const cover = bindingsOf(win)
    .map((id) => entities[id])
    .find((e) => e?.entity_id.startsWith('cover.') && !isSashMotor(e))
  const at = Number(cover?.attributes.current_position)
  const pos = cover ? (Number.isFinite(at) ? at : cover.state === 'open' ? 100 : 0) / 100 : type === 'curtain' ? 0.9 : type === 'roller' ? 0.75 : 0
  const t = Number(cover?.attributes.current_tilt_position)
  const tilt = Number.isFinite(t) ? t / 100 : 1
  if (type === 'curtain') return 0.12 + 0.88 * pos
  if (type === 'roller') return 0.08 + 0.92 * pos
  // On the outside: open while nothing drives them; a roller shutter shuts tight, slats of hinged shutters let a little in
  if (type === 'shutter') return cover ? pos : 1
  if (type === 'hinged') return cover ? 0.12 + 0.88 * pos : 1
  if (type === 'louver') return cover ? pos + (1 - pos) * (0.03 + 0.75 * tilt) : 1
  // venetian blind: passes between horizontal slats; zebra blind: through the sheer stripes
  if (type === 'blinds') return pos + (1 - pos) * (0.05 + 0.7 * tilt)
  return pos + (1 - pos) * (0.3 + 0.4 * tilt)
}

/** Whether an exterior door or garage door is open: by its door sensor / cover if any; else closed (like kit/devices.tsx > doorState). */
function outerOpen(door: Item, entities: Record<string, HassEntity>) {
  return bindingsOf(door)
    .map((id) => entities[id])
    .some((e) => Boolean(e) && (e!.entity_id.startsWith('cover.') || (e!.entity_id.startsWith('binary_sensor.') && ['door', 'window', 'opening', 'garage_door'].includes(deviceClass(e)))) && isActive(e!))
}

/** Room diagonal + 1 m (at least 5): range of lights that fill the room */
function roomReach(rects: Rect[]) {
  const xs = rects.flatMap((q) => [q.x, q.x + q.w])
  const zs = rects.flatMap((q) => [q.z, q.z + q.d])
  return Math.max(5, Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) + 1)
}

/**
 * Daylight (kind 4, walk mode): windows facing outside (no room or an outdoor area), sliding glass doors and open exterior doors, into the
 * indoor room. Power: sky level x opening area x what passes the covering; when the sun hits that side, the bounce of the
 * patch falling inside is added.
 */
function daylightLights(level: Level, entities: Record<string, HassEntity>, sky: SkyLight): (RoomLight & { power: number })[] {
  const out: (RoomLight & { power: number })[] = []
  for (const it of level.items) {
    if (it.kind !== 'window' && it.kind !== 'door' && it.kind !== 'garageDoor') continue
    const a = apertureOf(it)
    const { front, back } = doorSides(it, level.rooms)
    if (!a || !front || isOutdoor(front) || (back && !isOutdoor(back))) continue
    // A sliding glass door lets daylight in like a window, a little less while it is shut; a wall opening is always open
    const pass = it.kind === 'window' ? shadePass(it, entities) : isWallOpening(it) || outerOpen(it, entities) ? 1 : isSlidingDoor(it) ? 0.85 : 0
    if (pass <= 0) continue
    // Towards the room: the item's front (local +z)
    const inX = a.horizontal ? 0 : Math.sign(Math.sin(it.rot))
    const inZ = a.horizontal ? Math.sign(Math.cos(it.rot)) : 0
    const hh = (a.y1 - a.y0) / 2
    const face = WALL_T / 2 + 0.02
    const pos: [number, number, number] = a.horizontal ? [a.along, a.y0 + hh, a.line + inZ * face] : [a.line + inX * face, a.y0 + hh, a.along]
    const rects = rectsOf(front)
    const area = Math.max(0.5, Math.min(2.6, (2 * a.half * (a.y1 - a.y0)) / 1.44))
    // If the sun is on the outer side of this wall a sun patch falls inside: its bounce lights the room as well (warm color)
    const sunIn = Math.max(0, -(sky.sun[0] * inX + sky.sun[2] * inZ)) * sky.strength
    const base = WINDOW_POWER * sky.level * area * pass
    const color = SKY_TINT.clone().multiplyScalar(base).add(SUN_TINT.clone().multiplyScalar(base * 1.8 * sunIn))
    out.push({ key: `day:${it.id}`, pos, range: roomReach(rects), type: 4, rects, axis: a.horizontal ? [1, 0, 0, a.half] : [0, 0, 1, a.half], normal: [inX, 0, inZ], halfH: hh, color, power: color.r + color.g + color.b })
  }
  return out
}

/** Many lamps in one room make more light, but not as many times as much: levels off towards the average brightness cap */
const soften = (c: THREE.Color, cap: number) => {
  const s = (c.r + c.g + c.b) / 3
  return s > 0 ? c.multiplyScalar((cap * (1 - Math.exp(-s / cap))) / s) : c
}

/** An opening of the house (window, glass door, open outer door) seen from outside at night */
interface Opening {
  it: Item
  a: NonNullable<ReturnType<typeof apertureOf>>
  /** How much light comes through: the shade, the glass */
  pass: number
  /** Summed color of the lamps in the room behind it */
  color: THREE.Color
  /** Away from the house */
  nx: number
  nz: number
}
function openingsOf(level: Level, entities: Record<string, HassEntity>, lamps: RoomLight[]): Opening[] {
  const inner = lamps.filter((l) => l.type !== 4 && !l.portal)
  return level.items.flatMap((it) => {
    if (it.kind !== 'window' && it.kind !== 'door' && it.kind !== 'garageDoor') return []
    const side = exteriorSide(it, level.rooms)
    const a = side && apertureOf(it)
    if (!a) return []
    const pass = it.kind === 'window' ? shadePass(it, entities) : isWallOpening(it) || outerOpen(it, entities) ? 1 : isSlidingDoor(it) ? 0.85 : 0
    const at = besideDoor(it, side, 0.4)
    const from = inner.filter((l) => l.rects.some((r) => at.x > r.x && at.x < r.x + r.w && at.z > r.z && at.z < r.z + r.d))
    const o = besideDoor(it, -side, 0.4)
    return [{ it, a, pass, color: from.reduce((c, l) => c.add(l.color), new THREE.Color(0, 0, 0)), nx: a.horizontal ? 0 : Math.sign(o.x - a.line), nz: a.horizontal ? Math.sign(o.z - a.line) : 0 }]
  })
}

/** Light out of a window at night: how far it reaches (m) and its strength against the lamps of the room */
const GLOW_REACH = 5.5
const GLOW_POWER = 1.35
const MAX_GLOW = 10
/**
 * At night a lit room shines out of its windows (and glass doors, open outer doors) onto the ground in front of the house:
 * one light per opening in the summed color of the room's lamps, spreading outwards like daylight does inwards (kind 4).
 */
function windowGlow(level: Level, entities: Record<string, HassEntity>, lamps: RoomLight[]): (RoomLight & { power: number })[] {
  const out: (RoomLight & { power: number })[] = []
  for (const { it, a, pass, color, nx, nz } of openingsOf(level, entities, lamps)) {
    if (pass < 0.05 || color.r + color.g + color.b <= 0) continue
    const face = WALL_T / 2 + 0.02
    const hh = (a.y1 - a.y0) / 2
    const pos: [number, number, number] = a.horizontal ? [a.along, a.y0 + hh, a.line + nz * face] : [a.line + nx * face, a.y0 + hh, a.along]
    const rects = outdoorRegion(level, pos[0] + nx * GLOW_REACH * 0.5, pos[2] + nz * GLOW_REACH * 0.5, GLOW_REACH, true)
    if (!rects.length) continue
    const area = Math.max(0.35, Math.min(1.6, (2 * a.half * (a.y1 - a.y0)) / 1.44))
    soften(color, 2.6).multiplyScalar(pass * area * GLOW_POWER)
    out.push({ key: `glow:${it.id}`, pos, range: GLOW_REACH, type: 4, out: true, rects, color, axis: a.horizontal ? [1, 0, 0, a.half] : [0, 0, 1, a.half], normal: [nx, 0, nz], halfH: hh, power: color.r + color.g + color.b })
  }
  return out
}

/** The hue of the lamps at full strength, darker only for a dim light (0 to 1 in every channel, so it keeps its color) */
const hueOf = (c: THREE.Color) => {
  const max = Math.max(c.r, c.g, c.b)
  return max > 0 ? c.multiplyScalar((1 - Math.exp(-max / 0.6)) / max) : c
}

/** A pane of glass in the outer wall, seen from outside (scene/LitWindows.tsx) */
export interface Pane {
  id: string
  /** Middle (local to its floor), width and height, heading of its outer side (radians) */
  at: [number, number, number]
  w: number
  h: number
  turn: number
  /** What shines through it: black while the room behind it is dark */
  color: THREE.Color
}
/** The windows and glass doors of a floor with the light of the rooms behind them; lamps: the floor's lights */
export function litWindows(level: Level, entities: Record<string, HassEntity>, lamps: RoomLight[]): Pane[] {
  return openingsOf(level, entities, lamps)
    .filter(({ it }) => it.kind === 'window' || isSlidingDoor(it))
    .map(({ it, a, pass, color, nx, nz }) => {
      // Behind the sashes, in front of the shade: their frames stay dark against it
      const line = a.line - (nx + nz) * 0.055
      return {
        id: it.id,
        at: a.horizontal ? [a.along, (a.y0 + a.y1) / 2, line] : [line, (a.y0 + a.y1) / 2, a.along],
        w: 2 * a.half - 0.06,
        h: a.y1 - a.y0 - 0.06,
        turn: Math.atan2(nx, nz),
        color: hueOf(color).multiplyScalar(Math.min(1, pass * 1.15)),
      }
    })
}

/**
 * Area of an outdoor light: outside there are no walls, so the light falls on all open areas within its range (road,
 * crosswalk, sidewalk, grass, garden), not just the one the lamp stands on; the inside of the house stays behind its
 * walls. The intersection of the open areas with the range square is merged into the largest rectangles on a small grid
 * (the shader takes HS_RECTS rectangles per light; the largest ones).
 */
function outdoorRegion(level: Level, cx: number, cz: number, range: number, open = false, street?: boolean): Rect[] {
  const x0 = cx - range
  const x1 = cx + range
  const z0 = cz - range
  const z1 = cz + range
  // open: everything around that is not indoors (the light of a wall light outside the house, with no garden under it)
  const parts = level.rooms
    // street: in a flat only the street (a street lamp) or only the flat's balconies and terraces (a balcony lamp) count
    .filter((r) => (open ? !isOutdoor(r) : isOutdoor(r) && (street == null || isStreetRoom(r) === street)))
    .flatMap(rectsOf)
    .map((q) => ({ a: Math.max(q.x, x0), b: Math.min(q.x + q.w, x1), c: Math.max(q.z, z0), d: Math.min(q.z + q.d, z1) }))
    .filter((q) => q.b - q.a > 0.05 && q.d - q.c > 0.05)
  if (!parts.length && !open) return []
  const xs = [...new Set([...(open ? [x0, x1] : []), ...parts.flatMap((q) => [q.a, q.b])])].sort((a, b) => a - b)
  const zs = [...new Set([...(open ? [z0, z1] : []), ...parts.flatMap((q) => [q.c, q.d])])].sort((a, b) => a - b)
  const nx = xs.length - 1
  const nz = zs.length - 1
  const inside = (i: number, j: number) => {
    const x = (xs[i] + xs[i + 1]) / 2
    const z = (zs[j] + zs[j + 1]) / 2
    const covered = parts.some((q) => x > q.a && x < q.b && z > q.c && z < q.d)
    return open ? !covered : covered
  }
  const used = new Uint8Array(nx * nz)
  const free = (i: number, j: number) => i < nx && j < nz && !used[j * nx + i] && inside(i, j)
  const out: Rect[] = []
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      if (!free(i, j)) continue
      let i2 = i
      while (free(i2 + 1, j)) i2++
      let j2 = j
      while (j2 + 1 < nz && Array.from({ length: i2 - i + 1 }, (_, k) => free(i + k, j2 + 1)).every(Boolean)) j2++
      for (let jj = j; jj <= j2; jj++) for (let ii = i; ii <= i2; ii++) used[jj * nx + ii] = 1
      out.push({ x: xs[i], z: zs[j], w: xs[i2 + 1] - xs[i], d: zs[j2 + 1] - zs[j] })
    }
  return out.sort((p, q) => q.w * q.d - p.w * p.d).slice(0, HS_RECTS)
}

/**
 * Room light list from the plan's lamps that are on (the HS_MAX brightest). With sky (walk mode, daytime) windows and open
 * exterior doors give daylight. street: how far below the level its street is drawn (m; a flat, model/apartment.ts): lamps
 * standing on the street (onStreet) shine from down there, on the street only, with their height range lowered too. dusk: how
 * much of their strength at night the lamps have, between day (0) and night (1).
 */
export function computeRoomLights(level: Level, entities: Record<string, HassEntity>, night: boolean, sky?: SkyLight, street = 0, local: Record<string, true> = {}, dusk = night ? 1 : 0): RoomLight[] {
  // drop: how far below the level the light is (m)
  const out: (RoomLight & { power: number; drop?: number })[] = []
  const dropOf = (it: Item) => (street && onStreet(level.rooms, it) ? street : 0)
  const f = THREE.MathUtils.lerp(sky ? FPS_DAY_FACTOR : DAY_FACTOR, 1, dusk)
  const place = (it: Item, at: [number, number, number]): [number, number, number] => {
    const c = Math.cos(it.rot)
    const s = Math.sin(it.rot)
    const y = it.y ?? DEFAULT_Y[it.kind] ?? 0
    return [it.x + at[0] * c + at[2] * s, y + at[1], it.z - at[0] * s + at[2] * c]
  }
  const roomOf = (x: number, z: number) => roomAt(level.rooms, x, z)
  // Rooms joined by a wall left out or a half wall (model/walls.ts) are one space: a lamp lights them too, as far as the shader's
  // rectangles per light allow (in plan order).
  const spaces = new Map<string, Rect[]>()
  // Lights per item so far (a double street lamp has two): part of the light's key
  const heads = new Map<string, number>()
  const space = (room: Room) => {
    let rects = spaces.get(room.id)
    if (!rects) {
      rects = rectsOf(room)
      const joined = room.open?.length || room.half?.length || level.rooms.some((r) => r.open?.includes(room.id) || r.half?.includes(room.id))
      for (const o of joined ? openNeighbors(room, level.rooms) : []) {
        const more = rectsOf(o)
        if (rects.length + more.length <= HS_RECTS) rects = [...rects, ...more]
      }
      spaces.set(room.id, rects)
    }
    return rects
  }
  const push = (it: Item, at: [number, number, number], range: number | 'room', power: number, type: 0 | 1 | 2 | 3, color: THREE.Color, half = 0) => {
    const pos = place(it, at)
    const drop = dropOf(it)
    // A line light runs along the item's local x axis; for a spot the cone edges (beam angle)
    const axis: [number, number, number, number] | undefined = type === 3 ? [Math.cos(it.rot), 0, -Math.sin(it.rot), half] : type === 1 ? spotCone(it.beam) : undefined
    const room = roomOf(type === 2 ? it.x : pos[0], type === 2 ? it.z : pos[2])
    let rects = room ? rectsOf(room) : []
    let r = typeof range === 'number' ? range : 6
    if (range === 'room' && room) r = roomReach(rects)
    if (room && !isOutdoor(room)) rects = space(room)
    // Outdoors: all open areas within range (road, crosswalk, sidewalk...). If the fixture is above no room (a lamp whose
    // arm points away from the road) the open area the item stands on decides; otherwise the light would leak into the house.
    const base = room ?? roomOf(it.x, it.z)
    if (it.kind === 'wallLight' && !roomOf(it.x, it.z)) {
      // A wall light on the outside of a house wall with no garden under it lights what is around, never the house
      rects = outdoorRegion(level, pos[0], pos[2], r, true)
      if (!rects.length) return
    } else if (base && isOutdoor(base)) rects = outdoorRegion(level, pos[0], pos[2], r, false, street ? drop > 0 : undefined)
    // The item's light intensity factor (Item.intensity, 10%-300% on the card)
    const p = power * (it.intensity ?? 1)
    pos[1] -= drop
    const n = (heads.get(it.id) ?? 0) + 1
    heads.set(it.id, n)
    out.push({ key: `${it.id}:${n}`, pos, range: r, type, rects, axis, color: color.clone().multiplyScalar(p * f), power: p * color.r + p * color.g + p * color.b, drop })
  }

  for (const it of level.items) {
    // An unbound item switched on here has a local entity (model/localDevices.ts)
    // A lamp that stands for its camera or its sensor: the light beside it counts (model/bindings.ts > itemLightIds)
    const id = (isLightKind(it.kind) && itemLightIds(it)[0]) || it.entityId
    const e = id ? entities[id] : localEntity(it, local)
    const spec = SPEC[it.kind]
    if (spec) {
      // A street lamp or a solar garden light without a linked entity turns on by itself at night
      const solar = it.kind === 'gardenLight' && it.powerSource === 'solar' && !it.entityId && night
      const auto = (it.kind === 'streetLamp' && !it.entityId && night) || solar
      if (!auto && (!e || !isActive(e) || e.entity_id.startsWith('camera.'))) continue
      const level = auto ? 1 : lightLevel(e)
      if (level <= 0) continue
      // A recessed spot set to all directions (Item.variant 'omni') lights the whole room like a chandelier
      if (it.kind === 'downlight' && it.variant === 'omni') push(it, [0, 2.5, 0], 'room', 3.2, 0, _c.set(lightColor(e)).multiplyScalar(level))
      else if (it.kind === 'streetLamp') {
        _c.set(auto ? STREET_LAMP_AUTO : lightColor(e)).multiplyScalar(level)
        // One light per fixture lens; it lights all open areas within range (the pole's sidewalk, the road, the crosswalk)
        for (const at of STREET_LAMP[it.variant ?? 'single'] ?? STREET_LAMP.single) push(it, at, spec.range, spec.power, 0, _c)
      } else if (it.kind === 'gardenLight') {
        // The light sits in the lamp, which rises and spreads with the fixture's size (the contemporary one's head reaches forward)
        const lamp = gardenLightDimensions(it.variant)
        const k = gardenLightScale(it.variant, it.len, it.len2)
        push(it, [0, lamp.lightY * k.y, it.variant === 'contemporary' ? 0.07 * k.xz : 0], spec.range, spec.power, spec.type, _c.set(solar ? SOLAR_LIGHT : lightColor(e)).multiplyScalar(level))
      } else if (it.kind === 'christmasTree') {
        // The tree scales with its height (Item.len): the light rises to its middle, a big outdoor tree reaches further and shines brighter
        const k = treeScale(it.len)
        push(it, [0, spec.at[1] * k, 0], (spec.range as number) * Math.max(0.7, k), spec.power * Math.max(0.6, Math.sqrt(k)), 0, _c.set(lightColor(e)).multiplyScalar(level))
      } else {
        // An LED strip and a utility light shine along their length
        const half = it.kind === 'utilityLight' ? (it.len ?? 1.2) / 2 : it.kind === 'ledStrip' && it.len ? it.len / 2 : spec.half
        push(it, spec.at, spec.range, spec.power, spec.type, _c.set(lightColor(e)).multiplyScalar(level), half)
      }

      continue
    }
    const own = BUILT_IN[it.kind]
    if (own) {
      const all = [e, ...(it.extras ?? []).map((id) => entities[id])].filter((x): x is HassEntity => Boolean(x))
      const lamp = own.by === 'lamp' ? all.find((x) => x.entity_id.startsWith('light.')) ?? (it.kind === 'stairs' ? all.find((x) => x.entity_id.startsWith('switch.')) : undefined) : undefined
      // The lamp of an aquarium is only a bound light: its filter or temperature sensor does not light it
      const lit = lamp ? isActive(lamp) : own.by === 'work' ? isWorking(all) : !['aquarium', 'stairs'].includes(it.kind) && !!e && !e.entity_id.startsWith('sensor.') && isActive(e)
      const src = lamp ?? (e?.entity_id.startsWith('light.') ? e : undefined)
      if (lit) push(it, own.at, own.range, own.power, own.type, _c.set(src?.attributes.rgb_color || src?.attributes.color_temp_kelvin ? lightColor(src) : own.color).multiplyScalar(src ? Math.max(0.3, lightLevel(src)) : 1))
      continue
    }
    // A kitchen: the LED strip below its wall cabinets onto the worktop, or in the plinth of every row onto the floor (source chosen on
    // the card, or the bound light), and the lamp of a hood built into it
    if (it.kind === 'kitchenCounter' || it.kind === 'wallCabinet') {
      const lamps = itemLightIds(it)
      const strip = it.led && it.led !== 'none' ? ledSource(it) : undefined
      for (const id of lamps) {
        const src = entities[id]
        if (!src || !isActive(src)) continue
        const color = _c.set(lightColor(src)).multiplyScalar(Math.max(0.4, lightLevel(src) || 1))
        const turned = (p: Place): Item => ({ ...it, x: it.x + p.x * Math.cos(it.rot) + p.z * Math.sin(it.rot), z: it.z - p.x * Math.sin(it.rot) + p.z * Math.cos(it.rot), rot: it.rot + p.turn })
        if (id === strip) for (const s of stripsOf(level.items, it)) push(turned(s), [0, s.y, 0], 3.2, 2.3, 3, color, s.half)
        else for (const h of hoodsOf(level.items, it)) push(turned(h), [0, h.y, 0], 2.6, 2.6, 1, color)
      }
      continue
    }
    // Bottom strip of the mirror cabinet: a line light towards the sink
    if (it.kind === 'mirrorCabinet' && e && isActive(e) && (e.entity_id.startsWith('light.') || e.entity_id.startsWith('switch.'))) {
      push(it, [0, 1.12, 0.06], 2, 0.9, 3, _c.set(lightColor(e)).multiplyScalar(Math.max(0.4, lightLevel(e) || 1)), 0.28)
      continue
    }
    // Headboard light: the strip in front of the headboard washes the wall behind
    if (it.kind === 'bed') {
      const mode = ledOf(it)
      const id = mode === 'strip' || mode === 'back' ? ledSource(it) : undefined
      const src = id ? entities[id] : undefined
      if (src && isActive(src)) {
        const strip = mode === 'strip'
        push(it, strip ? [0, 0.9, -0.88] : [0, 1.0, -1.0], strip ? 3.8 : 3.2, strip ? 2.5 : 2.3, 3, _c.set(lightColor(src)).multiplyScalar(Math.max(0.35, lightLevel(src))), strip ? 0.78 : 0.75)
      }
      continue
    }
    // Ring light of the diffuser: soft colored light from the base of the body onto its surroundings (table, side table, floor)
    if (it.kind === 'diffuser' && ledOf(it) === 'strip') {
      const id = ledSource(it)
      const src = id ? entities[id] : undefined
      if (src && isActive(src)) push(it, [0, 0.066, 0], 2.2, 0.7, 0, _c.set(lightColor(src)).multiplyScalar(Math.max(0.35, lightLevel(src))))
      continue
    }
    // Decorative string lights: a line light at 2.05 m between two poles (length Item.len)
    if (it.kind === 'stringLights') {
      if (e && isActive(e)) push(it, [0, 2.05, 0], 4, 2.2, 3, _c.set(lightColor(e)).multiplyScalar(Math.max(0.35, lightLevel(e))), (it.len ?? 3) / 2)
      continue
    }
    // Light kit of the ceiling fan: from below the motor into the whole room, like a chandelier
    if (it.kind === 'ceilingFan') {
      const id = ledOf(it) === 'under' ? ledSource(it) : undefined
      const src = id ? entities[id] : undefined
      if (src && isActive(src)) push(it, [0, 2.15, 0], 'room', 3.4, 0, _c.set(lightColor(src)).multiplyScalar(Math.max(0.35, lightLevel(src))))
      continue
    }
    // TV backlight: the linked light (or the TV when on) gently lights the wall and its surroundings
    if (it.kind === 'tv' && ledOf(it) === 'back') {
      const id = ledSource(it)
      const light = id ? entities[id] : undefined
      const panelY = it.variant === 'wall' ? 1.3 : 0.56
      if (light ? isActive(light) : e && isActive(e)) push(it, [0, panelY, -0.05], 2.2, 0.9, 0, _c.set(light ? lightColor(light) : '#8f7cff'))
    }
  }
  // Through open interior doors into the next room: same source, the neighbor's rectangles, the door opening. Lights from
  // the same room through the same door are merged into one (three hallway spots pass the door as one light): the list stays short.
  const spills = new Map<string, RoomLight & { power: number; drop?: number }>()
  const doors = level.items.filter((d) => d.kind === 'door')
  for (const l of out) {
    if (!l.rects.length) continue
    const home = roomAt(level.rooms, l.rects[0].x + l.rects[0].w / 2, l.rects[0].z + l.rects[0].d / 2)
    if (!home) continue
    for (const d of doors) {
      const sides = doorSides(d, level.rooms)
      if (!sides.front || !sides.back) continue
      const other = sides.front.id === home.id ? sides.back : sides.back.id === home.id ? sides.front : null
      const a = apertureOf(d)
      if (!other || !a || !doorOpen(d, entities)) continue
      // In a flat the street is far below: no light between it and the flat through a door
      if (street && ((l.drop ?? 0) > 0) !== isStreetRoom(other)) continue
      // A ceiling strip (room sized) passes the door like a point light from the room's ceiling.
      const fill = l.type === 2
      const s: RoomLight & { power: number; drop?: number } = {
        ...l,
        key: `${d.id}>${other.id}`,
        type: fill || l.type === 3 ? 0 : l.type,
        // a spot passes the door with its own cone too
        axis: l.type === 1 ? l.axis : undefined,
        range: fill ? 7 : Math.max(l.range, 4),
        color: fill ? l.color.clone().multiplyScalar(1.4) : l.color,
        rects: rectsOf(other),
        // The portal tracks the aperture width (including resized hinged doors), less frame clearance.
        portal: { horizontal: a.horizontal, line: a.line, a0: a.along - (a.half - 0.04), a1: a.along + (a.half - 0.04) },
        power: l.power * 0.5,
      }
      const key = `${d.id}>${other.id}`
      const prev = spills.get(key)
      if (!prev) {
        spills.set(key, s)
        continue
      }
      // Power weighted average position, colors summed (a new color, the source's color untouched), the longest range.
      const w = prev.power + s.power
      prev.pos = [0, 1, 2].map((k) => (prev.pos[k] * prev.power + s.pos[k] * s.power) / w) as [number, number, number]
      prev.color = prev.color.clone().add(s.color)
      prev.range = Math.max(prev.range, s.range)
      if (prev.type !== s.type) {
        prev.type = 0
        prev.axis = undefined
      }
      prev.power = w
    }
  }
  /*
   * The shader takes at most HS_MAX lights. First the rooms' own lights (strongest first), door spill fills the remaining
   * slots. With one list sorted by power, three hallway spots spilling through doors pushed a desk lamp (power 1.3) off the
   * list: the bulb looked lit but no light fell on the desk.
   */
  // Alarm triggered (a visible alarm all over the house): a room sized red light in every room, first in the list (lamps
  // and spill take the remaining slots). The pulse is in AlarmFlash (pulseAlarmLights).
  const alarm: (RoomLight & { drop?: number })[] = alarmTriggered(entities)
    ? level.rooms.slice(0, HS_MAX).map((room) => {
        const rects = rectsOf(room)
        const c = rects.reduce((a, q) => [a[0] + q.x + q.w / 2, a[1] + q.z + q.d / 2], [0, 0]).map((v) => v / rects.length)
        const drop = street && isStreetRoom(room) ? street : 0
        return { key: `alarm:${room.id}`, pos: [c[0], 2.4 - drop, c[1]] as [number, number, number], range: 99, type: 2 as const, rects, color: new THREE.Color(ALARM_RED).multiplyScalar(2.2), alarm: true, drop }
      })
    : []
  const own = out.sort((a, b) => b.power - a.power).slice(0, HS_MAX - alarm.length)
  // Daylight after the lamps, before door spill
  const day = (sky && sky.level > 0.01 ? daylightLights(level, entities, sky) : []).sort((a, b) => b.power - a.power).slice(0, HS_MAX - alarm.length - own.length)
  const through = [...spills.values()].sort((a, b) => b.power - a.power).slice(0, HS_MAX - alarm.length - own.length - day.length)
  // Out of the windows last, into the free slots
  const glow = night && !street ? windowGlow(level, entities, own).sort((a, b) => b.power - a.power).slice(0, Math.min(MAX_GLOW, HS_MAX - alarm.length - own.length - through.length)) : []
  // Indoor light stays within its floor; outdoor light (street lamp, garden) is unlimited upwards (it falls on the roof). On
  // a flat's street the range is that far lower.
  const all: (RoomLight & { drop?: number })[] = [...alarm, ...own, ...day, ...through, ...glow]
  for (const l of all) {
    if (l.key?.startsWith('glow:')) {
      // On the ground outside (a floor or more below an upper floor), not on the roof
      l.y = [-0.6 - Math.max(0, level.elevation ?? 0) * 3, WALL_H - 0.2]
      continue
    }
    const r = roomOf(l.pos[0], l.pos[2])
    const indoor = l.type === 4 || l.alarm || (r ? !isOutdoor(r) : false)
    const d = l.drop ?? 0
    l.y = indoor ? [-0.05 - d, WALL_H + 0.05 - d] : [-0.6 - d, 1e5]
    delete l.drop
  }
  return all
}

/**
 * Lights of a floor that is not the open one: seen at night through the windows of the closed house, and below an open upper
 * floor. One light per lit room (all its lamps together: nobody looks at them from close by), what stands outdoors, and the
 * glow of the windows on the ground. dy: how far the floor is above the open one (m); street: as in computeRoomLights.
 */
export function floorLights(level: Level, entities: Record<string, HassEntity>, dy: number, street: number, local?: Record<string, true>, dusk?: number): RoomLight[] {
  const rooms = new Map<string, { light: RoomLight; sum: number }>()
  const out: RoomLight[] = []
  for (const l of computeRoomLights(level, entities, true, undefined, street, local, dusk)) {
    // Light through an inner door cannot be told apart from out there
    if (l.portal) continue
    const light: RoomLight = { ...l, key: `${level.id}/${l.key}`, pos: [l.pos[0], l.pos[1] + dy, l.pos[2]], y: l.y && [l.y[0] + dy, l.y[1] + dy] }
    const q = l.rects[0]
    const room = q && !l.alarm && l.type !== 4 ? roomAt(level.rooms, q.x + q.w / 2, q.z + q.d / 2) : undefined
    if (!room || isOutdoor(room)) {
      out.push(light)
      continue
    }
    const sum = l.color.r + l.color.g + l.color.b
    const one = rooms.get(room.id)
    if (!one) {
      rooms.set(room.id, { light, sum })
      out.push(light)
      continue
    }
    const k = sum / (one.sum + sum || 1)
    one.light.pos = [0, 1, 2].map((i) => one.light.pos[i] * (1 - k) + light.pos[i] * k) as [number, number, number]
    one.light.color = one.light.color.clone().add(l.color)
    one.light.range = Math.max(one.light.range, l.range, roomReach(l.rects))
    one.light.type = 0
    one.light.axis = undefined
    one.sum += sum
  }
  return out
}

/** The open floor's lights with those of the other floors in one list: lamps before light through doors and glow, as many as the shader takes */
export function addFloorLights(open: RoomLight[], others: RoomLight[]): RoomLight[] {
  const minor = (l: RoomLight) => Boolean(l.portal) || l.type === 4
  const all = [...open.filter((l) => !minor(l)), ...others.filter((l) => !minor(l)), ...open.filter(minor), ...others.filter(minor)]
  return all.slice(0, HS_MAX)
}

const ALARM_RED = '#ff2a2a'
/** Whether an alarm in the home is triggered (alarm_control_panel 'triggered'). */
export const alarmTriggered = (entities: Record<string, HassEntity>) => ofDomain(entities, 'alarm_control_panel').some((e) => e.state === 'triggered')

/** Rows of the light texture: the light, its color now and the color it fades to; gone: switched off, fading out */
interface Row {
  key: string
  light: RoomLight
  now: THREE.Color
  to: THREE.Color
  gone: boolean
}
let rows: Row[] = []
const BLACK = new THREE.Color(0, 0, 0)

/** Pulses the alarm lights: k 0-1 (AlarmFlash, every frame). */
export function pulseAlarmLights(k: number) {
  rows.forEach((r, i) => {
    if (r.light.alarm && !r.gone) put(i, 1, r.to.r * k, r.to.g * k, r.to.b * k, kindOf(r.light))
  })
  hsTex.needsUpdate = true
}

/** Last written light list (tests and debugging: window.__homescape.roomLights()). */
let last: RoomLight[] = []
// energy: unclipped channel sum of the color (the hex color clips at 1; for comparing light intensity)
export const lastRoomLights = () =>
  last.map((l) => ({ pos: l.pos, range: l.range, type: l.type, color: l.color.getHexString(), energy: +(l.color.r + l.color.g + l.color.b).toFixed(4), cone: l.type === 1 && l.axis ? [l.axis[0], l.axis[1]] : null, alarm: Boolean(l.alarm), rects: l.rects, portal: l.portal ?? null, y: l.y ?? null }))

/**
 * Whether the outside of this edge of the part is another part of the same room (L, T, U union). The room mask is pulled
 * 1 cm in from the edges (so the outer face of the wall stays unlit); pulled in at a joint edge too, it would leave an
 * unlit 2 cm strip between two parts, a line across the floor, ceiling and walls in the middle of an L hallway.
 */
function joined(rects: Rect[], q: Rect, side: 'l' | 'r' | 't' | 'b') {
  return rects.some((o) => {
    if (o === q) return false
    if (side === 'l' || side === 'r') {
      const x = side === 'l' ? q.x - 0.02 : q.x + q.w + 0.02
      return x > o.x && x < o.x + o.w && Math.min(q.z + q.d, o.z + o.d) - Math.max(q.z, o.z) > 0.05
    }
    const z = side === 't' ? q.z - 0.02 : q.z + q.d + 0.02
    return z > o.z && z < o.z + o.d && Math.min(q.x + q.w, o.x + o.w) - Math.max(q.x, o.x) > 0.05
  })
}

const kindOf = (l: RoomLight) => (l.out ? 5 : l.type + (l.portal ? 10 : 0))

/** Writes a light into its row (everything except its color, which fades: writeColor) */
function writeRow(i: number, l: RoomLight) {
  put(i, 0, l.pos[0], l.pos[1], l.pos[2], l.range)
  const box = [1e5, 1e5, -1e5, -1e5]
  const n = l.rects.length ? Math.min(HS_RECTS, l.rects.length) : 1
  for (let r = 0; r < HS_RECTS; r++) {
    const q = l.rects[r]
    // 1 cm in from the room boundary: the outer faces of the walls (exactly on the boundary) stay unlit. On an edge
    // adjoining another part of the same room it is not pulled in but extends 5 mm: parts overlap at the joint, no unlit line.
    const pad = (side: 'l' | 'r' | 't' | 'b') => (joined(l.rects, q, side) ? -0.005 : 0.01)
    const v = q ? [q.x + pad('l'), q.z + pad('t'), q.x + q.w - pad('r'), q.z + q.d - pad('b')] : r === 0 ? [-1e5, -1e5, 1e5, 1e5] : [1, 1, 0, 0]
    put(i, 2 + r, v[0], v[1], v[2], v[3])
    if (r >= n) continue
    box[0] = Math.min(box[0], v[0])
    box[1] = Math.min(box[1], v[1])
    box[2] = Math.max(box[2], v[2])
    box[3] = Math.max(box[3], v[3])
  }
  const pt = l.portal
  if (l.type === 4 && l.normal) put(i, 6, l.normal[0], l.normal[1], l.normal[2], -(l.halfH ?? 0.6))
  else put(i, 6, pt?.line ?? 0, pt?.a0 ?? 0, pt?.a1 ?? 0, pt ? (pt.horizontal ? 1 : 2) : 0)
  const ax = l.axis ?? [1, 0, 0, 0]
  put(i, 7, ax[0], ax[1], ax[2], ax[3])
  put(i, 8, box[0], box[1], box[2], box[3])
  put(i, 9, l.y?.[0] ?? -1e5, l.y?.[1] ?? 1e5, n, 0)
}
const writeColor = (i: number, r: Row) => put(i, 1, r.now.r, r.now.g, r.now.b, kindOf(r.light))

function writeRows() {
  rows.forEach((r, i) => {
    writeRow(i, r.light)
    writeColor(i, r)
  })
  hsUniforms.hsCount.value = rows.length
  hsTex.needsUpdate = true
}

/** Whether two lists of lights or panes shine the same */
export function sameLight(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  const x = a as Record<string, unknown>
  const y = b as Record<string, unknown>
  const keys = Object.keys(x)
  return keys.length === Object.keys(y).length && keys.every((k) => sameLight(x[k], y[k]))
}

/**
 * Writes the light list into the shader's texture. A lamp that was just switched on starts dark, one that was switched off
 * stays in the list until it is dark (when there is room for it): stepRoomLights fades them. fade false: at once.
 * false when the list says the same as the last one: nothing has to be drawn for it.
 */
export function setRoomLights(list: RoomLight[], fade = true) {
  if (fade && sameLight(last, list)) return false
  last = list
  const before = new Map(rows.map((r) => [r.key, r]))
  const next: Row[] = list.map((light, i) => {
    const key = light.key ?? `#${i}`
    const prev = before.get(key)
    before.delete(key)
    const now = !fade || light.alarm ? light.color.clone() : (prev?.now ?? BLACK).clone()
    return { key, light, now, to: light.color, gone: false }
  })
  if (fade)
    for (const r of before.values()) {
      if (next.length >= HS_MAX || r.light.alarm) break
      next.push({ ...r, to: BLACK, gone: true })
    }
  rows = next
  writeRows()
  return true
}

/** One frame of the fade; true while a light is still changing (the caller requests the next frame). */
export function stepRoomLights(dt: number) {
  let moving = false
  let changed = false
  const k = 1 - Math.exp(-Math.min(dt, 0.1) * 9)
  rows.forEach((r, i) => {
    if (r.now.equals(r.to) || r.light.alarm) return
    changed = true
    r.now.lerp(r.to, k)
    if (Math.abs(r.now.r - r.to.r) + Math.abs(r.now.g - r.to.g) + Math.abs(r.now.b - r.to.b) < 0.006) r.now.copy(r.to)
    else moving = true
    writeColor(i, r)
  })
  if (!changed) return false
  hsTex.needsUpdate = true
  if (!moving && rows.some((r) => r.gone)) {
    rows = rows.filter((r) => !r.gone)
    writeRows()
  }
  return moving
}
