import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { play } from '@/audio/engine'
import { useWeather } from '@/ha/weather'
import { bounds, isOutdoor, rectsOf, WALL_H } from '@/model/geometry'
import { activeLevel, useLayout } from '@/model/layoutStore'
import { isApartment } from '@/model/apartment'
import type { Layout, Level, RoofStyle } from '@/model/types'
import { useHouseLook } from '@/ui/useHouseLook'
import { roofView, useView } from './camera'
import { floorY, lidRise } from './floors'
import { useAmbient } from './kit/effects'
import { AHEAD_GLSL } from './kit/surface'
import { drawSky, setOutside } from './outside'
import { ROOF_MAX, ROOF_PITCH } from './roof'
import { useNight } from './useNight'
import { weatherDebug, weatherLight } from './weatherState'

/*
 * Weather in the scene (ha/weather.ts):
 * - Precipitation: rain streaks (dense in a downpour), snowflakes (swaying down), sleet (wet flakes, smaller and faster:
 *   streaks in front of all that white would only flicker), hail (short, white, fast). Each kind is a
 *   single draw call: drop positions come from a seed, the fall and the wind drift are computed on the GPU (the CPU moves
 *   nothing per frame). The area is the plot plus 8 m around it (in walk mode the same size around the camera), 14 m high.
 *   No rain indoors: a drop over the interior stops at the roof surface of the top floor there (on a hip roof the height
 *   rises from the eaves inwards, on a concrete roof it is the slab); when the roof lifts (looking inside) the drops over
 *   the house fade out and it only rains outside. Drops right in front of the camera fade too (so they do not cover the screen). Drops are at
 *   least 1.5-2 px wide so the rain shows from afar. Wind tilts the precipitation. Lite mode draws no precipitation.
 * - Clouds and fog live in Lights and FogRange (weatherLight), snow cover and wetness on the ground, the roofs and everything
 *   under the open sky (outside.ts); not in edit mode and the plan view, where the surfaces of the garden have to be told apart.
 * - Lightning (thunder, thunderstorm): every 6-28 s two or three short flashes (ambient light and sky); the thunder follows
 *   0.7-2.2 s after the flash.
 * Changing weather blends in over 2-3 s.
 */

/** Where drops start (m); higher over a house with many floors */
const TOP = 14
const MARGIN = 8
const CELL = 0.5
/**
 * A large lot is seen from farther away, and there a drop keeps its size on the screen: above this area (m²) fewer fall on each
 * m², or thousands of moving dots would hide the home
 */
const LOT = 900
/** In walk mode they fall around the camera, this far across (m) */
const AROUND = 44
/** Lift of the hip roof above the wall top (about roof.ts > LIFT) */
const ROOF_LIFT = 0.16

const VERT = /* glsl */ `
uniform float uTime;
uniform float uTop;
uniform float uBottom;
uniform float uSpeed;
uniform float uLen;
uniform float uWidth;
uniform float uDensity;
uniform float uRoof;
uniform float uKind;
uniform vec2 uWind;
uniform vec4 uRegion;
uniform vec4 uFloorBox;
uniform sampler2D uFloor;
attribute vec4 aSeed;
varying float vAlpha;
varying vec2 vUv;
void main() {
  vUv = position.xy;
  if ( aSeed.w > uDensity ) {
    gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
    vAlpha = 0.0;
    return;
  }
  // Falls from the top to the ground; the height below (roof, wall top) is read from a texture at the drop's current
  // position, so a drop the wind carries over the house ends on the roof. uBottom: the ground (below 0 under a flat high
  // in a building, apartment mode)
  float h = uTop - uBottom + 0.2;
  float fall = uSpeed * ( 0.85 + 0.3 * fract( aSeed.z * 7.13 ) );
  float y = uTop - mod( uTime * fall + aSeed.z * h, h );
  float age = ( uTop - y ) / fall;
  vec2 drift = uWind * age;
  float sway = uKind > 0.5 ? sin( uTime * 1.7 + aSeed.z * 40.0 ) * 0.25 : 0.0;
  // The area is a window: drops stay put in the world, and when the window moves (with the camera in walk mode) they only wrap from one edge to the other
  vec3 c = vec3( uRegion.x + mod( aSeed.x * uRegion.z + drift.x + sway - uRegion.x, uRegion.z ), y, uRegion.y + mod( aSeed.y * uRegion.w + drift.y - uRegion.y, uRegion.w ) );
  vec2 fl = texture2D( uFloor, ( c.xz - uFloorBox.xy ) / uFloorBox.zw ).rg;
  float floorY = mix( fl.x, fl.y, uRoof );
  // In view space: distance from depth, width in the screen plane (cameraPosition is not used: some drivers leave it empty)
  vec4 mv = viewMatrix * vec4( c, 1.0 );
  float dist = max( 0.5, - mv.z );
  if ( uKind < 0.5 ) {
    // Streak along the fall, its width perpendicular on screen (a thin line from the side and from above)
    vec3 dir = normalize( vec3( uWind.x, -fall, uWind.y ) );
    vec3 dv = ( viewMatrix * vec4( dir, 0.0 ) ).xyz;
    vec2 sv = length( dv.xy ) > 1e-4 ? normalize( vec2( - dv.y, dv.x ) ) : vec2( 1.0, 0.0 );
    float w = max( uWidth, dist * 0.0011 );
    float l = max( uLen, dist * 0.01 );
    mv.xyz += - dv * position.y * l + vec3( sv * position.x * w, 0.0 );
  } else {
    mv.xy += position.xy * max( uWidth, dist * 0.0026 );
  }
  vAlpha = smoothstep( 0.0, 0.3, y - floorY ) * smoothstep( 0.0, 1.5, uTop - y );
  // With the roof lifted the drops over the house fade (the interior stays visible, it does not look like rain indoors); so do the ones at the camera
  vAlpha *= mix( 1.0, uRoof, step( uBottom + 0.01, fl.y ) ) * smoothstep( 2.0, 6.0, dist );
  gl_Position = projectionMatrix * mv;
  ${AHEAD_GLSL}
}`

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uKind;
varying float vAlpha;
varying vec2 vUv;
void main() {
  float a;
  if ( uKind < 0.5 ) a = ( 1.0 - abs( vUv.x ) * 2.0 ) * smoothstep( 0.0, 0.25, vUv.y ) * ( 1.0 - smoothstep( 0.65, 1.0, vUv.y ) );
  else a = 1.0 - smoothstep( 0.55, 1.0, length( vUv ) * 2.0 );
  if ( a * vAlpha < 0.01 ) discard;
  gl_FragColor = vec4( uColor, a * vAlpha * uOpacity );
  #include <colorspace_fragment>
}`

/** Seeded pseudo random (drops in the same place on every load) */
function lcg(seed: number) {
  let s = seed
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff
    return s / 0x7fffffff
  }
}

type Kind = 'rain' | 'snow' | 'sleet' | 'hail'
/** Per kind: drops per m², maximum count, fall speed (m/s), length and width (m), flake or streak */
const KIND: Record<Kind, { perM2: number; cap: number; speed: number; len: number; width: number; flake: boolean }> = {
  rain: { perM2: 4, cap: 16_000, speed: 9, len: 0.5, width: 0.012, flake: false },
  snow: { perM2: 2.2, cap: 10_000, speed: 1.1, len: 0, width: 0.05, flake: true },
  sleet: { perM2: 2.2, cap: 10_000, speed: 1.8, len: 0, width: 0.035, flake: true },
  hail: { perM2: 0.8, cap: 4_000, speed: 13, len: 0.07, width: 0.022, flake: false },
}

/** A floor and its height over the open one */
interface Storey {
  level: Level
  y: number
}
/** The floors of the house that rain falls on (a basement is under the ground; in a flat the open floor) */
function storeysOf(layout: Layout | null, open: Level | null): Storey[] {
  if (!layout || !open) return []
  const all = isApartment(layout) || (open.elevation ?? 0) < 0 ? [open] : layout.levels.filter((l) => (l.elevation ?? 0) >= 0)
  return all.map((level) => ({ level, y: floorY(level, open) })).sort((a, b) => a.y - b.y)
}

/**
 * Precipitation area and, for every 0.5 m of it, the height where drops over the interior stop: open, with the roof (and the
 * floors above the open one) lifted, the top of the walls; closed, the roof of the highest floor there. A hip roof rises
 * with the chessboard distance to its edge (as in roof.ts). NaN: no interior there, drops fall on to the ground.
 */
function regionOf(floors: Storey[], style: RoofStyle) {
  const rooms = floors.flatMap((f) => f.level.rooms)
  const all = rooms.length ? bounds(rooms) : { minX: -6, maxX: 6, minZ: -6, maxZ: 6 }
  const minX = all.minX - MARGIN
  const minZ = all.minZ - MARGIN
  const nx = Math.ceil((all.maxX - all.minX + MARGIN * 2) / CELL)
  const nz = Math.ceil((all.maxZ - all.minZ + MARGIN * 2) / CELL)
  const open = new Float32Array(nx * nz).fill(NaN)
  const closed = new Float32Array(nx * nz).fill(NaN)
  // From the top floor down: a floor has a roof where none is above it
  for (const { level, y } of [...floors].reverse()) {
    const indoor = level.rooms.filter((r) => !isOutdoor(r)).flatMap(rectsOf)
    const dist = new Float32Array(nx * nz)
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i
        const x = minX + (i + 0.5) * CELL
        const z = minZ + (j + 0.5) * CELL
        if (!indoor.some((q) => x > q.x && x < q.x + q.w && z > q.z && z < q.z + q.d)) continue
        if (y <= 0 && Number.isNaN(open[k])) open[k] = y + WALL_H + 0.05
        if (Number.isNaN(closed[k])) dist[k] = 1e6
      }
    const at = (i: number, j: number) => (i < 0 || j < 0 || i >= nx || j >= nz ? 0 : dist[j * nx + i])
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i
        if (dist[k]) dist[k] = Math.min(dist[k], at(i - 1, j) + 1, at(i - 1, j - 1) + 1, at(i, j - 1) + 1, at(i + 1, j - 1) + 1)
      }
    for (let j = nz - 1; j >= 0; j--)
      for (let i = nx - 1; i >= 0; i--) {
        const k = j * nx + i
        if (dist[k]) dist[k] = Math.min(dist[k], at(i + 1, j) + 1, at(i + 1, j + 1) + 1, at(i, j + 1) + 1, at(i - 1, j + 1) + 1)
      }
    dist.forEach((dc, k) => {
      if (dc) closed[k] = y + WALL_H + (style === 'concrete' ? 0.25 : ROOF_LIFT + ROOF_PITCH * Math.min((dc - 0.5) * CELL, ROOF_MAX / ROOF_PITCH) + 0.05)
    })
  }
  const top = Math.max(TOP, (floors.at(-1)?.y ?? 0) + WALL_H + ROOF_MAX + 5)
  return { minX, minZ, w: nx * CELL, d: nz * CELL, nx, nz, open, closed, top }
}
type Region = ReturnType<typeof regionOf>

/** Ground height texture (per cell): R roof lifted, G roof down; both the ground (bottom) outdoors */
function floorTexture(region: Region, bottom: number) {
  const data = new Float32Array(region.nx * region.nz * 2)
  for (let k = 0; k < region.nx * region.nz; k++) {
    const closed = region.closed[k]
    data[k * 2 + 1] = Number.isNaN(closed) ? bottom : closed
    data[k * 2] = Number.isNaN(region.open[k]) ? bottom : region.open[k]
  }
  const t = new THREE.DataTexture(data, region.nx, region.nz, THREE.RGFormat, THREE.FloatType)
  t.minFilter = t.magFilter = THREE.NearestFilter
  t.needsUpdate = true
  return t
}

function Precip({ kind, density, region, wind, night, bottom }: { kind: Kind; density: number; region: Region; wind: [number, number]; night: boolean; bottom: number }) {
  const k = KIND[kind]
  // Under a flat (and below an upper floor) the fall is longer: as many more drops, so the rain stays as dense (within the cap)
  const area = region.w * region.d
  const n = Math.min(k.cap, Math.round(Math.sqrt(area * Math.min(area, LOT)) * k.perM2 * ((region.top - bottom) / TOP)))
  const geo = useMemo(() => {
    const base = new THREE.PlaneGeometry(1, 1)
    if (!k.flake) base.translate(0, 0.5, 0)
    const g = new THREE.InstancedBufferGeometry()
    g.index = base.index
    g.setAttribute('position', base.getAttribute('position'))
    const seed = new Float32Array(n * 4)
    const rnd = lcg(1234567 + n)
    for (let i = 0; i < n * 4; i++) seed[i] = rnd()
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4))
    g.instanceCount = n
    return g
  }, [n, k.flake])
  useEffect(() => () => geo.dispose(), [geo])
  const floorTex = useMemo(() => floorTexture(region, bottom), [region, bottom])
  useEffect(() => () => floorTex.dispose(), [floorTex])
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uTop: { value: region.top },
          uBottom: { value: 0 },
          uSpeed: { value: k.speed },
          uLen: { value: k.len },
          uWidth: { value: k.width },
          uDensity: { value: 0 },
          uRoof: { value: 1 },
          uKind: { value: k.flake ? 1 : 0 },
          uWind: { value: new THREE.Vector2() },
          uRegion: { value: new THREE.Vector4() },
          uFloorBox: { value: new THREE.Vector4() },
          uFloor: { value: null },
          uColor: { value: new THREE.Color() },
          uOpacity: { value: 1 },
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [k],
  )
  useEffect(() => () => mat.dispose(), [mat])
  useFrame(({ clock, camera }) => {
    // In walk mode the area surrounds the camera (rain in every direction), from above it surrounds the house
    const [w, d] = useView.getState().fps ? [Math.min(region.w, AROUND), Math.min(region.d, AROUND)] : [region.w, region.d]
    const area = useView.getState().fps ? [camera.position.x - w / 2, camera.position.z - d / 2, w, d] : [region.minX, region.minZ, w, d]
    drive(mat, { time: clock.elapsedTime, density, roof: roofView.lid, wind, region, area, kind, night, floor: floorTex, bottom })
  })
  useEffect(() => {
    const count = kind === 'sleet' ? 'snow' : kind
    weatherDebug[count] = Math.round(n * density)
    return () => {
      weatherDebug[count] = 0
    }
  }, [kind, n, density])
  return <mesh geometry={geo} material={mat} frustumCulled={false} renderOrder={12} raycast={() => {}} />
}

/** Uploads the frame's values to the GPU */
function drive(mat: THREE.ShaderMaterial, o: { time: number; density: number; roof: number; wind: [number, number]; region: Region; area: number[]; kind: Kind; night: boolean; floor: THREE.DataTexture; bottom: number }) {
  const u = mat.uniforms
  u.uBottom.value = o.bottom
  u.uTop.value = o.region.top
  u.uFloor.value = o.floor
  u.uTime.value = o.time % LOOP
  u.uDensity.value = o.density
  u.uRoof.value = o.roof
  u.uWind.value.set(o.wind[0], o.wind[1])
  u.uRegion.value.fromArray(o.area)
  u.uFloorBox.value.set(o.region.minX, o.region.minZ, o.region.w, o.region.d)
  u.uColor.value.set(o.kind === 'rain' ? (o.night ? '#8ea2c8' : '#c5d3e8') : o.kind === 'hail' || o.kind === 'sleet' ? '#eef3f8' : '#ffffff')
  u.uOpacity.value = o.kind === 'rain' ? (o.night ? 0.45 : 0.6) : o.kind === 'sleet' ? 0.8 : 0.95
}

/** The clock of the drops starts over after an hour (s): on a wall tablet that runs for days its numbers get too large for the GPU, and the drops would jump */
const LOOP = 3600

const step = (cur: number, to: number, rate: number) => (Math.abs(to - cur) < 0.002 ? to : cur + (to - cur) * Math.min(1, rate))

/** ground: height of the ground plane (below 0 under an open upper floor and under a flat) */
export function Weather({ ground: bottom }: { ground: number }) {
  const invalidate = useThree((s) => s.invalidate)
  const weather = useWeather()
  const level = useLayout((s) => activeLevel(s))
  const { roof: style } = useHouseLook()
  const lite = useView((s) => s.lite)
  const night = useNight()
  // The area is rebuilt only when rooms change (not on every frame while an item is dragged)
  const roomsSig = useLayout((s) => JSON.stringify(storeysOf(s.layout, activeLevel(s)).map((f) => [f.y, f.level.rooms.map((r) => [r.x, r.z, r.w, r.d, r.parts ?? null, isOutdoor(r)])])))
  const region = useMemo(
    () => (level ? regionOf(storeysOf(useLayout.getState().layout, level), style) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roomsSig, level?.id, style],
  )
  useEffect(() => {
    if (level) drawSky(storeysOf(useLayout.getState().layout, level))
    invalidate()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomsSig, level?.id, invalidate])
  const f = weather.fx
  const wet = f.rain > 0 || f.snow > 0 || f.hail > 0
  const sleet = f.rain > 0 && f.snow > 0
  useAmbient(wet || f.lightning)
  // Wind speed from the weather (rain drifts 0-5 m/s); direction from Home Assistant's wind_bearing relative to the plan's north (else from the north-west)
  const up = useLayout((s) => s.layout?.up ?? 0)
  const toward = weather.windBearing == null ? [0.87, 0.49] : [-Math.sin(((weather.windBearing - up) * Math.PI) / 180), Math.cos(((weather.windBearing - up) * Math.PI) / 180)]
  const wx = f.wind * 5 * toward[0]
  const wz = f.wind * 5 * toward[1]
  const wind = useMemo<[number, number]>(() => [wx, wz], [wx, wz])
  const flash = useRef({ next: 0, t0: -1 })
  const amb = useRef<THREE.AmbientLight>(null)

  useEffect(() => {
    weatherDebug.sky = weather.sky
    weatherDebug.preview = weather.preview
    weatherDebug.wind = f.wind
    weatherDebug.windVec = wind
    weatherDebug.drawn = wet && !lite
    if (!wet || lite) weatherDebug.rain = weatherDebug.snow = weatherDebug.hail = 0
    invalidate()
  }, [weather, f.wind, wind, wet, lite, invalidate])

  useFrame((state, delta) => {
    // Light and ground follow the weather in real time even where frames are slow
    const dt = Math.min(delta, 0.5)
    const L = weatherLight
    // A frame is requested only for a visible change (wetness and snow cover change slowly)
    const seen = () => `${L.cloud.toFixed(3)},${L.fog.toFixed(3)},${L.snow.toFixed(2)},${L.wet.toFixed(2)},${L.flash.toFixed(2)}`
    const before = seen()
    L.cloud = step(L.cloud, f.cloud, dt * 0.6)
    L.fog = step(L.fog, f.fog, dt * 0.6)
    L.rain = step(L.rain, f.rain, dt * 0.6)
    // Snow cover builds up over 90 s and melts over 2 min; wetness comes in 20 s and dries in 1 min
    L.snow = Math.max(0, Math.min(1, L.snow + (f.snow > 0 ? (dt / 90) * f.snow : -dt / 120)))
    L.wet = Math.max(0, Math.min(1, L.wet + (f.rain > 0 ? (dt / 20) * f.rain : -dt / 60)))
    const plain = useLayout.getState().mode === 'edit' || useView.getState().plan
    setOutside(plain ? 0 : L.snow, plain ? 0 : L.wet, plain || lite ? 0 : L.rain, lidRise())
    // Lightning: two or three short flashes; the thunder a little later
    const now = state.clock.elapsedTime
    const fl = flash.current
    if (f.lightning) {
      if (!fl.next) fl.next = now + 3 + Math.random() * 6
      if (now > fl.next) {
        fl.t0 = now
        fl.next = now + (weather.sky === 'storm' ? 6 + Math.random() * 14 : 10 + Math.random() * 18)
        weatherDebug.flashes += 1
        weatherDebug.brightest = 0
        const b = region ? { x: region.minX - 25, z: region.minZ - 25 } : { x: -30, z: -30 }
        window.setTimeout(() => play('thunder', { x: b.x, y: 20, z: b.z }, { bus: 'nature', ref: 40 }), 700 + Math.random() * 1500)
      }
    } else fl.next = 0
    const a = fl.t0 < 0 ? 1 : now - fl.t0
    L.flash = a < 0.55 ? Math.max(0, 1 - Math.abs(a - 0.03) / 0.06, 0.7 - Math.abs(a - 0.18) / 0.07, 0.85 - Math.abs(a - 0.4) / 0.09) : 0
    weatherDebug.brightest = Math.max(weatherDebug.brightest, L.flash)
    if (amb.current) amb.current.intensity = L.flash * (night ? 2.2 : 1.6)
    if (before !== seen()) state.invalidate()
  })

  return (
    <>
      <ambientLight ref={amb} color="#e3e9ff" intensity={0} />
      {region && level && !lite && f.rain > 0 && !sleet && <Precip kind="rain" density={f.rain} region={region} wind={wind} night={night} bottom={bottom} />}
      {region && level && !lite && f.snow > 0 && <Precip key={sleet ? 'sleet' : 'snow'} kind={sleet ? 'sleet' : 'snow'} density={Math.min(1, f.snow + f.rain)} region={region} wind={[wind[0] * 0.35, wind[1] * 0.35]} night={night} bottom={bottom} />}
      {region && level && !lite && f.hail > 0 && <Precip kind="hail" density={f.hail} region={region} wind={wind} night={night} bottom={bottom} />}
    </>
  )
}
