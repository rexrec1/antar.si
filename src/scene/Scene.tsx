import './onePass'
import { CameraControls, CameraControlsImpl } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import { SoundScape } from '@/audio/SoundScape'
import { useHa } from '@/ha/store'
import { boundStates, boundThings } from '@/model/bindings'
import { activeLevel, FLOOR_H, useLayout } from '@/model/layoutStore'
import { localEntity, useLocalDevices } from '@/model/localDevices'
import { usePlacement } from '@/model/placement'
import type { Entities, HassEntity } from '@/ha/types'
import type { Item, Layout, Level, Room } from '@/model/types'
import { rectsOf } from '@/model/geometry'
import { setGridHoles } from '@/model/pets'
import { stairwellsOf } from '@/model/stairwell'
import { useResting } from '@/ui/saverState'
import { useHouseLook } from '@/ui/useHouseLook'
import { SunClock, useSunlight } from '@/ui/useSunlight'
import { cameraApi, FOV, useView } from './camera'
import { addWhole } from './cameraFeed'
import { Caller } from './Caller'
import { CameraFeeds } from './CameraFeeds'
import { CameraRig } from './CameraRig'
import { Carrier } from './Carrier'
import { Ground, RoomHandles } from './EditLayer'
import { ApartmentFacade } from './Apartment'
import { dropFloors, isApartment, isStreetRoom, streetFloors } from '@/model/apartment'
import { HomeFlight } from './HomeFlight'
import { QuickAnchor } from './QuickAnchor'
import { ItemNode } from './ItemNode'
import { addStorey, floorsBelow, floorY, lidOf } from './floors'
import { ShownCtx, WholeCtx } from './kit/effects'
import { C } from './kit/palette'
import { advanceSurface, setFacade, wallCap } from './kit/surface'
import { contactKey, drawContact } from './contact'
import './tone'
import { pixels, resolutionOf, STEPS, useAuto } from './quality'
import { QualityWatch } from './QualityWatch'
import { LabelProjector } from './LabelProjector'
import { Ghost } from './Ghost'
import { loadAgain, watchGraphics } from './graphicsLoss'
import { AMBIENT_FPS, ambientActive, ambientCount, markShadows, slowAmbientActive, registerInvalidate, sceneRef, takeShadowFrame } from './frame'
import { perf } from './perf'
import { AlarmFlash } from './AlarmFlash'
import { EnvironmentMix } from './environment'
import { setGroundGlow } from './ground'
import { BY_NIGHT, darkness, DAY, Look, lookFor, NIGHT, shownLook } from './daylight'
import { drawOwnSamples, noOwnSamples, ownSamples } from './ownSamples'
import { FestiveClock } from './Festive'
import { Fireworks } from './Fireworks'
import { FpsControls } from './FpsControls'
import { Garden } from './Garden'
import { ACTIVE_LEVEL, useFps } from './fps'
import { People } from './People'
import { Pets } from './Pets'
import { setShadowTaps, softnessFor } from './shadows'
import { StreetLife } from './StreetLife'
import { BatchLayer, batchRef } from './BatchLayer'
import { LitWindows, usePanes } from './LitWindows'
import { addFloorLights, alarmTriggered, computeRoomLights, floorLights, litWindows, sameLight, setLampGloss, setRoomLights, stepRoomLights } from './roomLights'
import { RoomMesh } from './RoomMesh'
import { HeatLayer } from './HeatLayer'
import { Roofs } from './Roofs'
import { daylight, lightDebug, sunDirection, sunOf, sunStrength, sunWarmth, type RealSun, type SunPos } from './sun'
import { useNight } from './useNight'
import { useWeak } from './useWeak'
import { WasteBins } from './WasteBins'
import { Weather } from './Weather'
import { weatherLight } from './weatherState'

// A floor plan picture under the plan (model/referencePlan.ts): only in edit mode, so the import loads only there
const ReferencePlanLayer = lazy(() => import('./ReferencePlan').then((m) => ({ default: m.ReferencePlanLayer })))

setShadowTaps(9)

// Stairwells on upper floors are blocked in the walking grid of people and pets (model/pets.ts, model/stairwell.ts)
setGridHoles((level) => stairwellsOf(useLayout.getState().layout?.levels ?? [], level).map((w) => w.r))

/*
 * Performance:
 * - frameloop="demand": the idle scene is never drawn; it is drawn on camera moves, changes or animations.
 * - The shadow map only when the scene changes (ShadowManager), not while the camera turns.
 * - Resolution by what the device manages, while the camera moves too (quality.ts, Resolution).
 * - Recordings (tools/promo-x.mjs) set `homescape-capture` in local storage: that many pixels per CSS pixel all the time, no drop while moving.
 * - Ambient animations at 24 fps (AmbientTicker).
 * - Lite mode: no shadows, no ambient animations, 1x resolution.
 * - Lamps are room lights (roomLights.ts), not three.js point lights: cheap in numbers and they do not pass through walls.
 */

/** Registers R3F's invalidate so the UI (labels) and the frame.ts helpers can request frames. */
function FrameRegistrar() {
  const invalidate = useThree((s) => s.invalidate)
  const scene = useThree((s) => s.scene)
  useEffect(() => {
    registerInvalidate(invalidate)
    sceneRef.scene = scene
    return () => {
      registerInvalidate(null)
      sceneRef.scene = null
    }
  }, [invalidate, scene])
  return null
}

/** The size of a shadow map only counts when it is made: throw the old one away */
function newShadowMap(light: THREE.DirectionalLight) {
  light.shadow.map?.dispose()
  light.shadow.map = null
}

/** The shadow map is redrawn only on request, not every frame. */
function ShadowManager() {
  const get = useThree((s) => s.get)
  useEffect(() => {
    const { shadowMap } = get().gl
    shadowMap.autoUpdate = false
    markShadows(12) // while items settle on startup
    // Refresh the shadows when the plan, theme, floor or HA states change.
    const offLayout = useLayout.subscribe((s, p) => {
      if (s.layout !== p.layout || s.theme !== p.theme || s.levelId !== p.levelId) markShadows(3)
    })
    // (a number a sensor measures moves nothing)
    const things = (entities: Entities) => boundThings(entities, useLayout.getState().layout?.levels)
    let before = things(useHa.getState().entities)
    const offHa = useHa.subscribe((s, p) => {
      if (s.entities === p.entities) return
      const now = things(s.entities)
      if (now !== before) markShadows(2)
      before = now
    })
    const offView = useView.subscribe((s, p) => {
      if (s.plan !== p.plan) markShadows(3)
    })
    return () => {
      offLayout()
      offHa()
      offView()
      shadowMap.autoUpdate = true
    }
  }, [get])
  useFrame(({ gl }) => {
    if (!takeShadowFrame()) return
    gl.shadowMap.needsUpdate = true
    perf.shadowUpdates += 1
  })
  return null
}

/**
 * While an ambient animation runs (AC, diffuser, motion wave...) requests AMBIENT_FPS frames per second (half as many on a
 * weak device); not while the tab is hidden.
 */
function AmbientTicker() {
  const invalidate = useThree((s) => s.invalidate)
  const weak = useWeak()
  useEffect(() => setLampGloss(weak ? 0 : 1), [weak])
  useEffect(() => {
    let tick = 0
    const t = setInterval(() => {
      tick += 1
      if (document.hidden) return
      // Every tick when a fast animation runs, every second tick when only slow ones (fish) do.
      if (ambientActive() || (slowAmbientActive() && tick % 2 === 0)) invalidate()
    }, (weak ? 2000 : 1000) / AMBIENT_FPS)
    return () => clearInterval(t)
  }, [invalidate, weak])
  // Water, leaves and the sheen of solar panels move with every frame that is drawn
  useFrame((_, dt) => advanceSurface(Math.min(dt, 0.1)))
  return null
}

/** Updates the counters on every drawn frame (values of the previous frame; info is reset on every render). */
function PerfProbe() {
  useFrame(({ gl }) => {
    perf.frames += 1
    perf.calls = gl.info.render.calls
    perf.triangles = gl.info.render.triangles
    perf.geometries = gl.info.memory.geometries
    perf.textures = gl.info.memory.textures
    perf.programs = gl.info.programs?.length ?? 0
    perf.ambient = ambientCount()
    perf.batched = batchRef.batch?.stats().batched ?? 0
  })
  return null
}

function ReadyFlag() {
  const frames = useRef(0)
  useFrame(({ invalidate }) => {
    if (frames.current > 4) return
    frames.current += 1
    if (frames.current === 4) document.body.dataset.ready = '1'
    else invalidate()
  })
  return null
}

/**
 * Real sun in walk mode (the ceiling blocks the sun from above, so it comes through windows and doors at the sun's
 * angle): skylight (hemisphere) dim inside, bright outside (the eye adapts); the sun is orange when low; warm light
 * bounced from the floor of the home.
 */
const REAL = {
  hemiSky: '#dfe8ff',
  hemiGround: '#b9b0a3',
  indoor: 0.6,
  outdoor: 1,
  sunLow: '#ffb26e',
  sunHigh: '#fff4e6',
  sunI: 3,
  skyTop: '#78a2de',
  horizon: '#dfe7f2',
  horizonWarm: '#f1cfae',
  /** Studio environment in the walk: reflections stay, its light gives way to the real sky */
  env: 0.16,
}
/**
 * Distance of the sun light from the center of the home in walk mode: at least 45 m, 10 m more than the floor's radius.
 * If the light sat inside the floor, walls and ceilings on its sun side would be in front of the shadow camera and cast
 * no shadow, so sun leaked into closed rooms (with a large garden or a spread out plan).
 */
/** In overcast weather the sky (background and fog color) shifts towards this color; it flashes white for a moment on lightning */
const OVERCAST = { day: '#b9bfcc', night: '#1b2033', flash: '#dfe5ff' }
const sunDist = (r: number) => Math.max(45, r + 10)
const _a = new THREE.Color()
const _b = new THREE.Color()
const _d = new THREE.Color()
const _r = new THREE.Color()
const mixColor = (out: THREE.Color, a: string, b: string, t: number) => out.copy(_a.set(a)).lerp(_b.set(b), t)
const _v = new THREE.Vector3()
const _w = new THREE.Vector3()
/** Depth a shadow has to be behind what throws it, as a share of the depth the shadow camera covers */
const SHADOW_BIAS = -0.0004

/** Where a low sun stands; null in even light, which the heat map has at any hour: its colors say how warm a room is */
function useLowSun() {
  const pos = useSunlight((s) => s.pos)
  const heat = useView((s) => s.heat !== null)
  return heat ? null : pos
}

/**
 * Real sun in walk mode: HA sun.sun (by the clock without it), by the plan orientation (Layout.up), or the chosen morning or
 * evening. With the day theme selected after sunset, an afternoon sun. null outside walk mode (the bird's eye view keeps a
 * bright sun in front of the home while it is high: daylight.ts).
 */
function useRealSun(): RealSun | null {
  const fps = useView((s) => s.fps)
  const theme = useLayout((s) => s.theme)
  const low = useSunlight((s) => s.pos)
  const up = useLayout((s) => s.layout?.up ?? 0)
  const sunE = useHa((s) => s.entities['sun.sun'])
  // Computed from the clock when sun.sun gives no azimuth: refreshed every minute
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!fps) return
    const id = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(id)
  }, [fps])
  return useMemo(() => {
    if (!fps) return null
    let pos: SunPos = low ?? sunOf(sunE, now)
    if (theme === 'day' && !low && pos.elevation < 8) pos = { azimuth: 215, elevation: 38 }
    return { pos, dir: sunDirection(pos, up), level: daylight(pos.elevation), strength: sunStrength(pos.elevation), warmth: sunWarmth(pos.elevation) }
  }, [fps, theme, up, low, sunE, now])
}

/**
 * Center of the home (all its floors above the ground) and the radius covering it at any sun angle: the shadow camera fits
 * to it. The same whichever floor is open, so opening another one changes neither the light nor its shadows.
 */
function homeCircle(layout: Layout | null, open: Level | null) {
  const levels = (layout?.levels ?? []).filter((l) => l.id === open?.id || (l.elevation ?? 0) >= 0)
  const rs = levels.flatMap((l) => l.rooms.flatMap(rectsOf))
  if (!rs.length) return { x: 0, z: 0, r: 16 }
  const minX = Math.min(...rs.map((q) => q.x))
  const maxX = Math.max(...rs.map((q) => q.x + q.w))
  const minZ = Math.min(...rs.map((q) => q.z))
  const maxZ = Math.max(...rs.map((q) => q.z + q.d))
  const floors = Math.max(0, ...levels.filter((l) => l.rooms.length).map((l) => l.elevation ?? 0))
  return { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, r: Math.hypot(maxX - minX, maxZ - minZ) / 2 + 3 + floors * 1.5 }
}
const useHomeCircle = () => {
  const layout = useLayout((s) => s.layout)
  const level = useLayout((s) => activeLevel(s))
  return useMemo(() => homeCircle(layout, level), [layout, level])
}

/** Two looks closer than this are the same to the eye: the sun that moves on by a minute needs no transition */
const CLOSE = 0.03
/** The shadows are drawn again when the light has turned by so much (the length of the difference of two directions: 0.15 degrees) */
const TURNED = 0.0026

/**
 * A single light rig (no separate lights for night and day): with two rigs, switching from night to day did not remove
 * the old rig cleanly and the scene stayed gray and dim. What it shows is a look (daylight.ts): even daylight, a low sun,
 * dusk or night, with the color and direction of the light, the sky and the background. A new one blends in within 0.6 s;
 * frames and shadow updates are requested until it is there. In walk mode (real) the sun is at its true angle and aims at the
 * center of the home, the shadow camera covers the home; ceilings cast shadows, so the sun only enters through windows and doors.
 */
function Lights({ night, shadows, real }: { night: boolean; shadows: boolean; real: RealSun | null }) {
  const hemi = useRef<THREE.HemisphereLight>(null)
  const sun = useRef<THREE.DirectionalLight>(null)
  const get = useThree((s) => s.get)
  const invalidate = useThree((s) => s.invalidate)
  const bounds = useHomeCircle()
  const indoor = useFps((s) => s.indoor)
  const low = useLowSun()
  const up = useLayout((s) => s.layout?.up ?? 0)
  const look = shownLook
  const aim = useMemo(() => new Look(), [])
  // Walk mode blend (0 bird's eye, 1 walk) and being indoors (eye adaptation)
  const f = useRef(real ? 1 : 0)
  const ind = useRef(1)
  const first = useRef(true)
  // What the look to aim at was worked out from
  const aimed = useRef('')
  const shown = useRef('')
  // Direction of the light when the shadows were last drawn
  const cast = useRef(new THREE.Vector3())
  // Last real sun used (while leaving walk mode, until the blend finishes)
  const lastReal = useRef<RealSun | null>(null)
  // What the shadow camera last fit to: it refits when the plan grows or shrinks and when the sun sinks
  const wide = useRef('')
  // Finer shadows in High quality, a smaller shadow map on small graphics chips
  const fine = useView((v) => v.quality) === 'high'
  const weak = useWeak()
  const mapSize = fine ? 4096 : weak ? 1024 : 2048
  useEffect(() => {
    if (sun.current) newShadowMap(sun.current)
    wide.current = ''
    markShadows(3)
  }, [mapSize])
  const envs = useRef<EnvironmentMix | null>(null)
  useEffect(() => {
    const made = new EnvironmentMix(get().gl)
    envs.current = made
    shown.current = ''
    invalidate()
    return () => {
      envs.current = null
      get().scene.environment = null
      made.dispose()
    }
  }, [get, invalidate])
  useEffect(() => {
    const { scene } = get()
    scene.background = new THREE.Color()
    scene.fog = new THREE.Fog('#000000', 45, 130)
    shown.current = ''
    cast.current.set(0, 0, 0)
    invalidate()
    return () => {
      scene.background = null
      scene.fog = null
    }
  }, [get, invalidate])
  useEffect(() => {
    shown.current = ''
    cast.current.set(0, 0, 0)
    invalidate()
  }, [night, real, indoor, bounds, invalidate])
  useEffect(() => invalidate(), [low, up, invalidate])
  useFrame((state, dt) => {
    // The time since the last frame is long after a rest: a transition still takes its time
    const k = Math.min(1, Math.min(dt, 0.1) * 6)
    const step = (cur: number, to: number) => (Math.abs(to - cur) < 0.003 ? to : cur + (to - cur) * k)
    f.current = step(f.current, real ? 1 : 0)
    ind.current = step(ind.current, indoor ? 1 : 0)
    // Weather (scene/Weather.tsx writes it smoothly): clouds dim the sun and gray the sky; lightning flashes the sky white for a moment
    const W = weatherLight
    const wanted = `${night},${low?.elevation},${low?.azimuth},${up},${low ? W.cloud.toFixed(2) : 0}`
    if (aimed.current !== wanted) {
      aimed.current = wanted
      lookFor(aim, low, night, up, W.cloud)
    }
    const way = first.current ? 0 : look.from(aim)
    if (way < CLOSE) look.copy(aim)
    else look.lerp(aim, k)
    first.current = false
    const moving = way >= CLOSE || f.current !== (real ? 1 : 0) || ind.current !== (indoor ? 1 : 0)
    const flare = Math.max(...W.flare)
    const sig = `${wanted},${f.current},${ind.current},${W.cloud.toFixed(3)},${W.fog.toFixed(3)},${W.flash.toFixed(2)},${flare.toFixed(3)}`
    if (!moving && shown.current === sig) return
    shown.current = moving ? '' : sig
    const t = look.dark
    const g = f.current
    if (real) lastReal.current = real
    const R = lastReal.current
    perf.skyBlend = t
    // Between the light of the bird's eye view and the real sky of walk mode (g); the real one goes with the night as well (t)
    const realHemi = R ? THREE.MathUtils.lerp(REAL.outdoor, REAL.indoor, ind.current) * (0.3 + 0.7 * R.level) : DAY.hemi
    if (hemi.current) {
      hemi.current.color.copy(look.hemiSky).lerp(mixColor(_d, REAL.hemiSky, NIGHT.hemiSky, t), g)
      hemi.current.groundColor.copy(look.hemiGround).lerp(mixColor(_d, REAL.hemiGround, NIGHT.hemiGround, t), g)
      hemi.current.intensity = THREE.MathUtils.lerp(look.hemi, THREE.MathUtils.lerp(realHemi, NIGHT.hemi, t), g) * (1 - 0.15 * W.cloud)
      if (flare > 0) {
        // A firework: its color comes from above on top of the light of the sky
        const was = hemi.current.intensity
        const all = was + flare
        hemi.current.color.multiplyScalar(was / all).add(_a.setRGB(W.flare[0] / all, W.flare[1] / all, W.flare[2] / all))
        hemi.current.groundColor.multiplyScalar(was / all)
        hemi.current.intensity = all
      }
    }
    // The light follows the home, so its shadows fall the same way wherever the plan was drawn
    const cx = bounds.x
    const cz = bounds.z
    // The studio environment (scene/environment.ts) goes along with the look
    if (envs.current) {
      state.scene.environment = envs.current.texture(look.mix, look.dir)
      state.scene.environmentIntensity = THREE.MathUtils.lerp(look.env, THREE.MathUtils.lerp(REAL.env, NIGHT.env, t), g) * (1 - 0.25 * W.cloud * (1 - t))
    }
    if (sun.current) {
      const realCol = R ? mixColor(_r, REAL.sunLow, REAL.sunHigh, R.warmth) : _r.set(DAY.sun)
      sun.current.color.copy(look.sun).lerp(realCol.lerp(_a.set(NIGHT.sun), t), g)
      sun.current.intensity = THREE.MathUtils.lerp(look.sunI, THREE.MathUtils.lerp(REAL.sunI * (R?.strength ?? 1), NIGHT.sunI, t), g) * (1 - 0.7 * W.cloud)
      const r = bounds.r
      const far = sunDist(r)
      _v.copy(look.dir)
      if (R && g > 0) _v.lerp(_w.set(...R.dir).lerp(BY_NIGHT, t), g)
      _v.normalize()
      sun.current.position.set(cx + _v.x * far, _v.y * far, cz + _v.z * far)
      sun.current.target.position.set(cx, 0, cz)
      sun.current.target.updateMatrixWorld()
      // The shadow camera covers the home from any angle, so its map is as sharp as the home allows; the shadows of a low sun
      // go on behind it, as far as the ground is lit (scene/ground.ts)
      const reach = g > 0.5 ? 0 : Math.round(Math.min(r + 12, Math.max(0, r / Math.max(0.1, Math.tan(Math.asin(_v.y))) - r)))
      const fit = `${g > 0.5},${r},${reach}`
      if (wide.current !== fit) {
        wide.current = fit
        const { shadow } = sun.current
        const cam = shadow.camera
        cam.left = cam.bottom = -r
        cam.right = cam.top = r
        cam.near = 1
        cam.far = far + r + 10 + reach
        cam.updateProjectionMatrix()
        shadow.radius = softnessFor(2 * r, shadow.mapSize.x)
        shadow.bias = (SHADOW_BIAS * (far + r + 9)) / (cam.far - 1)
        lightDebug.reach = cam.far
      }
      if (_v.distanceTo(cast.current) > TURNED) {
        cast.current.copy(_v)
        markShadows(1)
      }
      lightDebug.sunDir = _v.toArray()
      lightDebug.sunColor = sun.current.color.toArray()
      lightDebug.sunI = sun.current.intensity
    }
    mixColor(wallCap.value, C.wallTop, C.wallTopNight, t)
    lightDebug.hemiI = hemi.current?.intensity ?? 0
    lightDebug.dark = t
    lightDebug.fps = g
    lightDebug.indoor = ind.current
    const { scene } = state
    // Horizon color in walk mode (lower edge of the sky dome): the distant ground blends into the horizon through the fog
    const horizon = R ? mixColor(_r, REAL.horizonWarm, REAL.horizon, R.warmth).multiplyScalar(skyShare(R.level) ** 2.2) : _r.set(DAY.bg)
    const bg = _d.copy(look.bg).lerp(horizon.lerp(_a.set(NIGHT.bg), t), g)
    bg.lerp(mixColor(_r, OVERCAST.day, OVERCAST.night, t), Math.min(1, W.cloud * 0.6 + W.fog * 0.4))
    if (W.flash > 0) bg.lerp(_a.set(OVERCAST.flash), W.flash * 0.55)
    if (flare > 0) bg.lerp(_a.setRGB(...W.flare), 0.022)
    if (scene.background instanceof THREE.Color) scene.background.copy(bg)
    if (scene.fog) scene.fog.color.copy(bg)
    setGroundGlow(look.dir, look.glow, look.cool)
    lightDebug.background = bg.toArray()
    if (moving) state.invalidate()
  })
  return (
    <>
      <hemisphereLight ref={hemi} />
      <directionalLight
        ref={sun}
        castShadow={shadows}
        shadow-mapSize={[mapSize, mapSize]}
        shadow-bias={SHADOW_BIAS}
        shadow-normalBias={0.03}
      />
      {real && (!night || low) && <SkyDome sun={real} dark={darkness(low, night)} at={bounds} />}
      {real && (!night || low) && real.pos.elevation > -1 && <SunDisc dir={real.dir} at={bounds} warmth={real.warmth} />}
    </>
  )
}

/**
 * In the bird's eye view the fog range scales with the camera's distance to its target. A fixed 45-130 m suits a small
 * home (seen from 26-30 m on desktop), but a large home seen from 87 m was half fogged and pale, and its plan view
 * (142 m) showed little more than labels. When the camera is closer to the target than `ref` (32 m) the range stays as is
 * (a small home is unchanged); farther away it grows in proportion, so the area around the target never fogs. The far
 * limit ends before the camera's far plane: the ground edge and the clipping line disappear in the fog. No fog in the
 * plan view (top down): the ground has the same depth everywhere and fog would only wash it out. Walk mode keeps the
 * fixed range (horizon).
 *
 * Foggy weather: the surroundings sink into it, the home does not. Its range follows the camera's distance as well, so a large
 * house seen from far away stands in the same light haze as a small one seen from nearby.
 */
const FOG = { near: 45, far: 130, ref: 32 }
/**
 * Foggy weather: where it begins and where nothing is left, by the camera's distance to its target; behind: at least so many
 * meters after the target. home: how far into the range the home stands at most (0.24: 15% of it is fog); on a lot so large
 * that the far plane cuts the range short, the fog begins later instead. walk: the range in walk mode (m)
 */
const MIST = { near: 0.55, far: 2.4, behind: 45, home: 0.24, walk: [6, 60] }
function FogRange() {
  useFrame(({ scene, camera, controls }) => {
    const fog = scene.fog
    if (!(fog instanceof THREE.Fog)) return
    const { plan, fps } = useView.getState()
    const clip = (camera as THREE.PerspectiveCamera).far
    let [near, far] = MIST.walk
    if (fps) {
      fog.near = FOG.near
      fog.far = FOG.far
    } else if (plan) {
      // Depth never passes the far plane: the fog is invisible (it is not removed; removing it recompiles every material)
      fog.near = clip * 2
      fog.far = clip * 3
    } else {
      const d = (controls as unknown as CameraControlsImpl | null)?.distance ?? 0
      const s = Math.max(1, d / FOG.ref)
      fog.far = Math.min(FOG.far * s, clip * 0.92)
      fog.near = Math.min(FOG.near * s, fog.far * 0.9)
      far = Math.min(Math.max(d * MIST.far, d + MIST.behind), clip * 0.92)
      near = Math.max(d * MIST.near, (d - far * MIST.home) / (1 - MIST.home))
    }
    const wf = weatherLight.fog
    if (wf > 0 && !plan) {
      fog.near += (near - fog.near) * wf
      fog.far += (far - fog.far) * wf
    }
    lightDebug.fog = [fog.near, fog.far]
  })
  return null
}

/**
 * Sky dome in walk mode: blue at the zenith, light at the horizon (warm when the sun is low), a glow around the sun;
 * below the horizon it fades to the ground color. Not in the bird's eye view (the flat background color stays). No fog or
 * tone mapping, writes no depth, drawn first.
 */
const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize( position );
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`
const SKY_FRAG = /* glsl */ `
uniform vec3 top;
uniform vec3 horizon;
uniform vec3 ground;
uniform vec3 sunDir;
uniform vec3 sunCol;
uniform vec3 grey;
uniform float cover;
varying vec3 vDir;
void main() {
  vec3 d = normalize( vDir );
  vec3 c = d.y > 0.0 ? mix( horizon, top, pow( d.y, 0.55 ) ) : mix( horizon, ground, min( 1.0, - d.y * 5.0 ) );
  float s = max( dot( d, sunDir ), 0.0 );
  c += sunCol * ( pow( s, 48.0 ) * 0.5 + pow( s, 5.0 ) * 0.12 ) * ( 1.0 - cover );
  if ( d.y > 0.0 ) c = mix( c, grey, cover );
  gl_FragColor = vec4( c, 1.0 );
}`
const srgb = (hex: string) => new THREE.Color(hex).convertLinearToSRGB()
/** How bright the sky of the walk is at a level of daylight (sun.ts > daylight), as a share of its full color on the screen */
const skyShare = (level: number) => 0.35 + 0.65 * level
function SkyDome({ sun, dark, at }: { sun: RealSun; dark: number; at: { x: number; z: number } }) {
  const invalidate = useThree((s) => s.invalidate)
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        uniforms: {
          top: { value: new THREE.Color() },
          horizon: { value: new THREE.Color() },
          ground: { value: new THREE.Color() },
          sunDir: { value: new THREE.Vector3() },
          sunCol: { value: new THREE.Color() },
          grey: { value: new THREE.Color() },
          cover: { value: 0 },
        },
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    [],
  )
  useEffect(() => () => material.dispose(), [material])
  useEffect(() => {
    const u = material.uniforms
    // The sky brightens with daylight, darkens at twilight and ends in the color of the night
    const k = skyShare(sun.level)
    const end = srgb(NIGHT.bg)
    u.top.value.copy(srgb(REAL.skyTop)).multiplyScalar(k).lerp(end, dark)
    u.horizon.value.copy(srgb(REAL.horizonWarm).lerp(srgb(REAL.horizon), sun.warmth)).multiplyScalar(k).lerp(end, dark)
    u.ground.value.copy(srgb('#a7ae98')).multiplyScalar(k).lerp(end, dark)
    u.sunDir.value.set(...sun.dir)
    u.sunCol.value.copy(srgb('#fff1d6')).multiplyScalar(sun.strength)
    u.grey.value.copy(srgb(OVERCAST.day)).multiplyScalar(k).lerp(srgb(OVERCAST.night), dark)
    invalidate()
  }, [material, sun, dark, invalidate])
  // In cloudy weather the sky turns gray and the sun glow fades (the weather changes smoothly: every frame)
  useFrame(() => cover(material, weatherLight.cloud * 0.85 + weatherLight.fog * 0.15))
  return (
    <mesh position={[at.x, 0, at.z]} material={material} renderOrder={-10} frustumCulled={false} raycast={() => null}>
      <sphereGeometry args={[240, 32, 16]} />
    </mesh>
  )
}

function cover(m: THREE.ShaderMaterial, v: number) {
  m.uniforms.cover.value = Math.min(1, v)
}

/** The sun in the sky in walk mode: a bright disc seen through windows and outdoors (no fog or tone mapping). */
function SunDisc({ dir, at, warmth }: { dir: [number, number, number]; at: { x: number; z: number }; warmth: number }) {
  const color = useMemo(() => mixColor(new THREE.Color(), '#ffc58a', '#fffaf0', warmth), [warmth])
  const ref = useRef<THREE.Mesh>(null)
  // The sun is hidden in overcast weather
  useFrame(() => {
    if (ref.current) ref.current.visible = weatherLight.cloud < 0.6
  })
  return (
    <mesh ref={ref} position={[at.x + dir[0] * 180, dir[1] * 180, at.z + dir[2] * 180]} raycast={() => null}>
      <sphereGeometry args={[3.2, 24, 12]} />
      <meshBasicMaterial color={color} fog={false} toneMapped={false} />
    </mesh>
  )
}

/** Computes the room lights from the lamps that are on (when the plan, HA state or day/night changes); daylight too in walk mode. */
function RoomLightSync({ night, real }: { night: boolean; real: RealSun | null }) {
  const level = useLayout((s) => activeLevel(s))
  const layout = useLayout((s) => s.layout)
  // The other floors that are in the picture: at night their lamps shine too
  const closed = useView((s) => s.closed)
  const lower = useView((s) => s.lowerFloors)
  const roof = useView((s) => (s.exterior ? 'on' : s.roof))
  const fps = useView((s) => s.fps)
  // A flat's street lamps and garden lights are down on the street (model/apartment.ts)
  const street = useLayout((s) => streetFloors(s.layout, activeLevel(s)) * FLOOR_H)
  // Only what is in the plan shines, or lets light through (and the alarm)
  const bound = useHa((s) => boundStates(s.entities, layout?.levels))
  const alarm = useHa((s) => alarmTriggered(s.entities))
  // Unbound items switched on here (model/localDevices.ts)
  const local = useLocalDevices((s) => s.on)
  // Lamps show early in the evening, long before it is dark
  const low = useLowSun()
  const dusk = Math.sqrt(darkness(low, night))
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    const { entities } = useHa.getState()
    const sky = real && (!night || low) ? { level: real.level, sun: real.dir, strength: real.strength } : undefined
    const main = level ? computeRoomLights(level, entities, night, sky, street, local, dusk) : []
    const others = !night || !layout || !level ? [] : [...(closed || fps ? lidOf(layout, level, fps ? 'on' : roof) : []), ...(lower || fps ? floorsBelow(layout, level) : [])]
    const lights = others.map((l) => floorLights(l, entities, floorY(l, level!), streetFloors(layout, l) * FLOOR_H, local, dusk))
    let fresh = setRoomLights(others.length ? addFloorLights(main, lights.flat()) : main)
    // Seen from outside the windows show where a light is on. A floor that is just lifted off keeps its own until it is gone
    if (night && level) {
      const { of } = usePanes.getState()
      const panes = { ...of, ...Object.fromEntries(others.map((l, i) => [l.id, litWindows(l, entities, lights[i])])), [level.id]: litWindows(level, entities, main) }
      if (!sameLight(of, panes)) {
        usePanes.setState({ of: panes })
        fresh = true
      }
    }
    if (fresh) invalidate()
  }, [level, layout, closed, lower, roof, fps, bound, alarm, night, real, low, dusk, street, local, invalidate])
  // Lamps fade on and off instead of jumping
  useFrame((state, dt) => {
    if (stepRoomLights(dt)) state.invalidate()
  })
  return null
}

/** Contact shadows of the active floor: drawn again when rooms or items change (scene/contact.ts), while dragging at most every 90 ms */
function ContactSync() {
  const key = useLayout((s) => contactKey(s.layout, activeLevel(s)))
  const invalidate = useThree((s) => s.invalidate)
  const last = useRef(0)
  useEffect(() => {
    const draw = () => {
      last.current = performance.now()
      const s = useLayout.getState()
      drawContact(s.layout, activeLevel(s))
      invalidate()
    }
    const wait = last.current + 90 - performance.now()
    if (wait <= 0) return draw()
    const t = setTimeout(draw, wait)
    return () => clearTimeout(t)
  }, [key, invalidate])
  return null
}

const NONE: HassEntity[] = []
/** Extra linked entities; a constant empty array for items without extras (so Visual is not recomputed). */
const relatedOf = (it: Item, entities: Record<string, HassEntity>) =>
  it.extras?.length ? it.extras.map((id) => entities[id]).filter((e): e is HassEntity => Boolean(e)) : NONE

/**
 * One floor. The floors above the open one belong to the closed house: Roofs.tsx lifts them off together with the roof
 * (floors.ts > moveLid) and they wait hidden, in their place, while the home is open.
 */
function Storey({ levelId, y, above, active, children }: { levelId: string; y: number; above: boolean; active: boolean; children: ReactNode }) {
  const ref = useRef<THREE.Group>(null)
  const closed = useView((s) => s.closed)
  useLayoutEffect(() => (ref.current ? addStorey({ group: ref.current, y, above }) : undefined), [y, above])
  // A camera in the home sees the house with all its floors, also while they are lifted off (scene/CameraFeeds.tsx)
  useEffect(() => {
    if (!above) return
    return addWhole(() => {
      const g = ref.current
      if (!g) return () => {}
      const was = { visible: g.visible, y: g.position.y }
      g.visible = true
      g.position.y = y
      return () => {
        g.visible = was.visible
        g.position.y = was.y
      }
    })
  }, [y, above])
  return (
    <group ref={ref} name={active ? ACTIVE_LEVEL : undefined}>
      <WholeCtx.Provider value={above}>
        <ShownCtx.Provider value={!above || closed}>{children}</ShownCtx.Provider>
      </WholeCtx.Provider>
      <LitWindows levelId={levelId} />
    </group>
  )
}

/**
 * Floors (floors.ts): the active floor at y = 0, the others a floor height below or above it: in view mode the ones below
 * (when the setting is on) and, as part of the closed house, the ones above; a basement counts as underground. In first
 * person walk mode all floors (from outside the two storey home with its roof, the upper floor through the stairwell).
 * Every floor is drawn with the same components (RoomMesh, ItemNode); an inactive one only gets the `still` flag: a floor
 * change (on the stairs in walk mode) rebuilds nothing, only the group heights and the flag change (drawing lower floors
 * with separate components rebuilt hundreds of items on every switch and froze walk mode). The active floor's group is
 * named `level-active` (aiming in walk mode only looks at it).
 * A flat's street (model/apartment.ts > dropFloors): street rooms sit in the `street` group at street level, items standing
 * on them are lowered by their own `drop` (an item dragged off the street is not remounted, which would end the drag). In a
 * house the drop is 0, so switching House / Apartment or the building floor only moves them.
 */
function Levels({ night }: { night: boolean }) {
  const layout = useLayout((s) => s.layout)
  const level = useLayout((s) => activeLevel(s))
  const lower = useView((s) => s.lowerFloors)
  // A roof that is being hidden takes the floors above the open one with it: they are drawn until they have flown off
  const roof = useView((s) => (s.exterior ? 'on' : s.roof === 'off' && !s.lidGone ? 'auto' : s.roof))
  const fps = useView((s) => s.fps)
  // Drawn again when something in the plan changes, not with every reading of the home
  useHa((s) => boundStates(s.entities, layout?.levels))
  const { entities } = useHa.getState()
  const local = useLocalDevices((s) => s.on)
  if (!layout || !level) return null
  const lid = lidOf(layout, level, roof)
  const below = lower ? floorsBelow(layout, level) : []
  const shown = layout.levels.filter((l) => l.id === level.id || fps || lid.includes(l) || below.includes(l))
  return (
    <>
      {shown.map((l) => {
        const active = l.id === level.id
        const street = streetFloors(layout, l) * FLOOR_H
        const room = (r: Room) => <RoomMesh key={r.id} room={r} rooms={l.rooms} level={active ? undefined : l} still={!active} drop={dropFloors(layout, l, r) * FLOOR_H} />
        return (
          <Storey key={l.id} levelId={l.id} y={floorY(l, level)} above={!fps && lid.includes(l)} active={active}>
            {l.rooms.filter((r) => !isStreetRoom(r)).map(room)}
            <group name="street" position-y={-street}>
              {l.rooms.filter(isStreetRoom).map(room)}
            </group>
            {l.items.map((it) => (
              <ItemNode
                key={it.id}
                item={it}
                entity={it.entityId ? entities[it.entityId] : localEntity(it, local)}
                related={relatedOf(it, entities)}
                night={night}
                levelId={l.id}
                still={!active}
                drop={street && dropFloors(layout, l, it) * FLOOR_H}
              />
            ))}
          </Storey>
        )
      })}
    </>
  )
}

/** Facade color and cladding of the home for the outer faces of its walls (kit/surface.ts); ground: height of the ground plane */
function FacadeSync({ ground }: { ground: number }) {
  const { facade, accent } = useHouseLook()
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    setFacade(facade, accent, ground)
    invalidate()
  }, [facade, accent, ground, invalidate])
  return null
}

function Contents() {
  const level = useLayout((s) => activeLevel(s))
  const night = useNight()
  const lite = useView((s) => s.lite)
  const real = useRealSun()
  // On an upper floor the ground plane drops to the ground floor level (so lower floors show); a flat's street is always
  // its height in the building below (model/apartment.ts)
  const lower = useView((s) => s.lowerFloors)
  const fps = useView((s) => s.fps)
  const flat = useLayout((s) => streetFloors(s.layout, activeLevel(s)))
  const apartment = useLayout((s) => isApartment(s.layout))
  const groundY = apartment ? -flat * FLOOR_H : lower || fps ? -Math.max(0, level?.elevation ?? 0) * FLOOR_H : 0
  const edit = useLayout((s) => s.mode === 'edit')
  const bounds = useHomeCircle()

  if (!level) return null
  return (
    <>
      <Lights night={night} shadows={!lite} real={real} />
      <FogRange />
      <Weather ground={groundY} />
      <Fireworks ground={groundY} />
      <RoomLightSync night={night} real={real} />
      <ContactSync />
      <SunClock />
      <FestiveClock />
      <Garden />
      <AlarmFlash />
      <People />
      <Pets />
      <StreetLife />
      <Caller />
      <WasteBins />
      <SoundScape />
      <Ground y={groundY} at={bounds} />
      <FacadeSync ground={groundY} />
      {apartment && <ApartmentFacade />}
      <Levels night={night} />
      {edit && (
        <Suspense fallback={null}>
          <ReferencePlanLayer />
        </Suspense>
      )}
      <Roofs />
      <HeatLayer />
      <CameraFeeds />
      <RoomHandles />
      <Ghost />
    </>
  )
}

/** The cursor turns into a crosshair while drawing a room or placing. */
function ToolGuard() {
  const tool = useLayout((s) => s.tool)
  const mode = useLayout((s) => s.mode)
  const placing = usePlacement((s) => Boolean(s.target))
  useEffect(() => {
    document.body.style.cursor = placing || (mode === 'edit' && tool !== 'select') ? 'crosshair' : ''
  }, [tool, mode, placing])
  return null
}

/*
 * Game-like controls: left drag rotates or pans (left drag setting, camera.ts > mapButtons; panning moves like a map in
 * the ground plane), right or middle drag does the other, the wheel zooms towards the cursor. Space + left drag pans.
 * While placing or drawing a room the left button belongs to the scene; the camera only uses the right button and the
 * wheel. Touch: one finger acts like the left button, two fingers zoom and do the rest.
 */
/**
 * Must sit inside the Canvas, AFTER CameraRig: applies the mapping once the controls are registered.
 * (An effect outside the Canvas runs before the children mount and the mapping is never applied.)
 */
function ButtonMap() {
  const c = useThree((s) => s.controls)
  const gl = useThree((s) => s.gl)
  const panKey = useView((s) => s.panKey)
  const rotateKey = useView((s) => s.rotateKey)
  const leftDrag = useView((s) => s.leftDrag)
  const placing = usePlacement((s) => Boolean(s.target))
  const drawing = useLayout((s) => s.mode === 'edit' && s.tool !== 'select')
  useEffect(() => {
    // Space always pans; ⌥/⇧ rotates (while placing ⇧ means "place repeatedly", so they must not mix).
    const left = panKey ? 'pan' : rotateKey && !placing ? 'rotate' : placing || drawing ? 'none' : leftDrag
    cameraApi.mapButtons(left, leftDrag, CameraControlsImpl.ACTION)
  }, [c, panKey, rotateKey, leftDrag, placing, drawing])

  // Trackpad: a two-finger horizontal swipe rotates (vertical scroll and pinch zoom).
  useEffect(() => {
    const el = gl.domElement
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) < 1 || Math.abs(e.deltaX) < Math.abs(e.deltaY) * 1.2) return
      cameraApi.rotateBy(-e.deltaX * 0.006)
    }
    el.addEventListener('wheel', onWheel, { passive: true })
    return () => el.removeEventListener('wheel', onWheel)
  }, [gl])
  return null
}

/** Recording a video (local storage `homescape-capture`: pixels per CSS pixel): sharp frames matter, the frame rate does not */
const CAPTURE = (() => {
  try {
    return Number(localStorage.getItem('homescape-capture')) || 0
  } catch {
    return 0
  }
})()

/** three.js also finds what is hidden (`visible`): the window of a wall that is cut away would take the press meant for what stands behind it */
const onlyShown = (hits: THREE.Intersection[]) =>
  hits.filter(({ object }) => {
    for (let o: THREE.Object3D | null = object; o; o = o.parent) if (!o.visible) return false
    return true
  })

/** Time of the scene's animations; it goes on after the scene has rested (R3F sets it back to 0 then) */
let sceneTime = 0
function keepTime(clock: THREE.Clock) {
  if (clock.elapsedTime + 0.5 < sceneTime) clock.elapsedTime += sceneTime
  sceneTime = clock.elapsedTime
}
function ClockKeeper() {
  useFrame(({ clock }) => keepTime(clock), -1000)
  return null
}

/** The resolution of the canvas as it is now; 0 before its first frame */
const drawn = { dpr: 0 }

/**
 * How many device pixels are drawn per CSS pixel: while the camera moves (its controls then call regress()) as many as the
 * device manages, which on most is the same as at rest (quality.ts). A canvas that gets another size is empty until something
 * is drawn into it, so it changes in the frame that is drawn right after, never in between: the whole home would flash.
 */
function Resolution({ rest, moving }: { rest: number; moving: number }) {
  const want = useThree((s) => s.performance.current) < 1 ? moving : rest
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [want, invalidate])
  useFrame(({ viewport, setDpr }) => {
    if (viewport.dpr === want) return
    drawn.dpr = want
    setDpr(want)
  })
  return null
}

/** Graphics taken away twice within this time (ms), and so many times in all */
const AGAIN = 3 * 60_000
const MOST = 8

export default function Scene() {
  const plan = useView((s) => s.plan)
  const sky = useView((s) => s.focus.kind === 'house' && Boolean(s.focus.sky))
  const lite = useView((s) => s.lite)
  // In first person walk mode the orbit camera is removed and FpsControls drives the camera
  const fps = useView((s) => s.fps)
  const quality = useView((s) => s.quality)
  const step = useAuto((s) => s.step)
  const [rest, moving] = CAPTURE ? [CAPTURE, CAPTURE] : resolutionOf(lite ? 'lite' : quality, step).map(pixels)
  // The graphics memory was taken away and is back (scene/graphicsLoss.ts): the scene is built again
  const [round, setRound] = useState(0)
  const lost = useRef({ at: -AGAIN, times: 0 })
  const back = () => {
    const l = lost.current
    const now = performance.now()
    // Again after a short time: the device has too little of it for this picture
    if (useView.getState().quality === 'auto' && now - l.at < AGAIN) useAuto.getState().setStep(Math.min(STEPS.length, (useAuto.getState().step ?? 1) + 2))
    l.at = now
    l.times += 1
    // The shapes all scenes share still know the ones before, which takes some memory: once in a while the page starts anew
    if (l.times < MOST || useLayout.getState().mode !== 'view' || !loadAgain()) setRound((n) => n + 1)
  }
  // Under the clock of a wall tablet (ui/Saver.tsx) nothing is drawn; the home is up to date again before the clock is gone
  const resting = useResting()
  useEffect(() => {
    if (resting) return
    const again = [40, 260].map((ms) => setTimeout(() => markShadows(3), ms))
    return () => again.forEach(clearTimeout)
  }, [resting])

  return (
    <Canvas
      // Lite mode changes the shadow setting, so the canvas is rebuilt (materials are recompiled).
      key={`${lite ? 'lite' : 'full'} ${round}`}
      // Smooth edges by the browser, or by the picture the home is drawn into (ownSamples.ts)
      gl={{ antialias: !ownSamples.on }}
      frameloop={resting ? 'never' : 'demand'}
      shadows={lite ? false : 'percentage'}
      // What is drawn right now, or the canvas would change it at once when it renders again (Resolution)
      dpr={drawn.dpr || rest}
      // Below 1 as long as the camera moves (Resolution)
      performance={{ min: 0.5, debounce: 250 }}
      camera={{ position: [12, 16, 15], fov: FOV, near: 0.3, far: 400 }}
      onCreated={({ gl, setEvents }) => {
        gl.toneMapping = THREE.NeutralToneMapping
        gl.toneMappingExposure = 1
        setEvents({ filter: onlyShown })
        watchGraphics(gl.domElement, back)
        if (ownSamples.on)
          drawOwnSamples(gl, () => {
            noOwnSamples()
            setRound((n) => n + 1)
          })
      }}
    >
      <ClockKeeper />
      <BatchLayer>
        <Contents />
      </BatchLayer>
      {!fps && (
        <CameraControls
          makeDefault
          minDistance={3}
          maxDistance={90}
          minPolarAngle={plan ? 0 : 0.25}
          maxPolarAngle={plan ? 0.02 : sky ? 1.45 : 1.25}
          azimuthRotateSpeed={0.6}
          polarRotateSpeed={0.6}
          smoothTime={0.45}
          dollyToCursor
          regress={!CAPTURE}
        />
      )}
      <FpsControls />
      <Resolution rest={rest} moving={moving} />
      <FrameRegistrar />
      {!lite && <ShadowManager />}
      <AmbientTicker />
      <CameraRig />
      <HomeFlight />
      <QuickAnchor />
      <ButtonMap />
      <Carrier />
      <LabelProjector />
      <ToolGuard />
      <ReadyFlag />
      <PerfProbe />
      <QualityWatch />
    </Canvas>
  )
}
