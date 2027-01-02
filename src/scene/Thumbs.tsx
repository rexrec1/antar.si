import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { CATALOG, isLightKind, ITEM_PRESETS, PLACED_AS } from '@/model/catalog'
import { wallRuns } from '@/model/geometry'
import { presetRects, ROOM_PRESETS, roomPicture, type RoomPreset } from '@/model/placement'
import { useThumbs } from '@/ui/thumbStore'
import type { FloorMaterial, ItemKind, Rect } from '@/model/types'
import { makeEnvironment } from './environment'
import { GapCtx } from './kit/cabinet'
import { WholeCtx } from './kit/effects'
import { C } from './kit/palette'
import { Box } from './kit/primitives'
import { KIT } from './kit/registry'
import { SeasonsCtx } from './kit/garden'
import { floorMaterial, floorSlab } from './kit/surface'
import { markedFloor } from './kit/textures'
import { OFF_VISUAL, type Visual } from './kit/visual'
import { GroundEdging, PondTop, Railing, shoreOf } from './RoomMesh'
import { withoutRoomLights } from './roomLights'
import './tone'

/*
 * Images of the cards in the bottom bar: the REAL 3D model of each item is drawn in turn on a small offscreen canvas and
 * stored as PNG. Once per session, in the background: the cards on the screen first, then the others (four frames each).
 */

/**
 * Thumbnail of the outdoor ground cards (road, sidewalk, pond...): a slab with the ground's own texture. Sized per
 * ground so the road's center line, the crosswalk stripes and the parking bays show.
 */
const GROUND_THUMB: Partial<Record<FloorMaterial, [number, number]>> = { road: [6, 5], sidewalk: [3, 2], crosswalk: [2.5, 5], parking: [6, 5.5], gravel: [2.4, 1.8], water: [2.4, 1.8], grass: [2.4, 1.8], concrete: [2.4, 1.8] }

/** The cards of rooms, by the key of their picture (grounds of the same kind share one) */
const ROOMS = new Map(ROOM_PRESETS.map((p) => [roomPicture(p), p]))
const KEYS: string[] = [...ROOMS.keys(), ...(Object.keys(CATALOG) as ItemKind[]), ...ITEM_PRESETS.map((p) => `preset:${p.id}`)]
const KNOWN = new Set(KEYS)
/** Radius (m) up to which a room looks as small as it is: a small room fills less of its card than a large one */
const ROOM_RADIUS = 3
const DIR = new THREE.Vector3(0.95, 0.8, 1.35).normalize()
/** What lies flat in the ceiling shows its face only from below; a downlight is framed without its cone of light, beside which it is a dot */
const BELOW = new THREE.Vector3(0.6, -1, 0.9).normalize()
const fromBelow = (key: string) => ['downlight', 'ceilingAc', 'ceilingSpeaker', 'accessPoint', 'smokeDetector'].includes(key)

/** The next picture to make: of a card on the screen, else in the order of the catalog */
function nextKey() {
  const { urls, first } = useThumbs.getState()
  const missing = (k: string) => KNOWN.has(k) && !(k in urls)
  return first.find(missing) ?? KEYS.find(missing)
}

function thumbVisual(kind: ItemKind): Visual {
  // Lamps (including those in other groups, such as garden lamps and string lights) and devices with screens look on in thumbnails
  const lit = isLightKind(kind) || kind === 'tv' || kind === 'laserProjector' || kind === 'monitor' || kind === 'console'
  return { ...OFF_VISUAL, bound: true, on: lit, level: lit ? 0.9 : 0, state: lit ? 'on' : 'off', domain: lit ? 'light' : '', opts: PLACED_AS[kind] ?? {} }
}

/** A piece of floor: its real surface on top, white sides */
function Slab({ floor, rect, shore }: { floor: FloorMaterial; rect: Rect; shore?: string }) {
  const surface = shore ? null : floorMaterial(floor)
  const tex = useMemo(() => (shore ? null : markedFloor(floor, rect.w, rect.d, null)), [floor, rect, shore])
  useEffect(() => () => tex?.dispose(), [tex])
  const slab = useMemo(() => floorSlab(rect, 0, 0, !surface && !shore), [rect, surface, shore])
  useEffect(() => () => slab.dispose(), [slab])
  return (
    <mesh position={[rect.x + rect.w / 2, -0.06, rect.z + rect.d / 2]} geometry={slab}>
      <meshStandardMaterial attach="material-0" color={C.white} />
      {shore ? <PondTop shore={shore} /> : surface ? <primitive object={surface} attach="material-1" /> : <meshStandardMaterial attach="material-1" map={tex} roughness={0.85} />}
    </mesh>
  )
}

/** A room the way its card places it: its size and floor, the walls towards the camera cut, a balcony or a terrace with its railing. */
function MiniRoom({ preset }: { preset: RoomPreset }) {
  const [rects, runs] = useMemo(() => {
    const [main, ...parts] = presetRects(preset, 0)
    return [[main, ...parts], wallRuns({ id: 'thumb', name: '', floor: 'wood', ...main, parts, type: preset.type }, [])]
  }, [preset])
  const railing = preset.type === 'balcony' || preset.type === 'terrace'
  return (
    <group>
      {rects.map((r, i) => (
        <Slab key={i} rect={r} floor={preset.floor ?? 'wood'} />
      ))}
      {runs.map((run, i) => {
        if (railing) return <Railing key={i} run={{ ...run, openings: [] }} />
        const h = run.side === 'back' || run.side === 'left' ? 1 : 0.18
        const [mid, len] = [(run.a0 + run.a1) / 2, run.a1 - run.a0 + 0.1]
        return <Box key={i} size={run.horizontal ? [len, h, 0.1] : [0.1, h, len]} position={run.horizontal ? [mid, h / 2, run.line] : [run.line, h / 2, mid]} color={C.wall} />
      })}
    </group>
  )
}

/** Ground slab: the floor on top, white sides; a curb in front of the sidewalk, stones around the pond. */
function MiniGround({ floor }: { floor: FloorMaterial }) {
  const [w, d] = GROUND_THUMB[floor] ?? [2.4, 1.8]
  const rect = useMemo(() => ({ x: -w / 2, z: -d / 2, w, d }), [w, d])
  const runs = useMemo(() => {
    const all = wallRuns({ id: 'thumb', name: '', floor, ...rect, type: 'garden' }, [])
    return floor === 'sidewalk' ? all.filter((r) => r.side === 'front') : all
  }, [floor, rect])
  return (
    <group>
      <Slab floor={floor} rect={rect} shore={floor === 'water' ? shoreOf(runs, { x: 0, z: 0 }) : undefined} />
      {(floor === 'sidewalk' || floor === 'water') && <GroundEdging runs={runs} floor={floor} />}
    </group>
  )
}

/** Something one sees: not hidden, and no invisible area that only takes presses */
const visibleChain = (o: THREE.Object3D) => {
  if (((o as THREE.Mesh).material as THREE.Material | undefined)?.opacity === 0) return false
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false
  return true
}

function Capture() {
  const [key, setKey] = useState(() => nextKey() ?? KEYS[0])
  const group = useRef<THREE.Group>(null)
  const frame = useRef(0)

  useFrame(({ gl, scene, camera }) => {
    frame.current += 1
    const g = group.current
    if (!g) return
    if (frame.current === 2) {
      // Bounding box from visible meshes only (halos and hidden effects excluded).
      const box = new THREE.Box3()
      g.updateWorldMatrix(true, true)
      g.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && visibleChain(o) && !(fromBelow(key) && o.userData.selectionAid)) box.expandByObject(o, true)
      })
      const center = box.getCenter(new THREE.Vector3())
      const own = box.getSize(new THREE.Vector3()).length() / 2
      const radius = key.startsWith('room:') ? Math.max(own, (own + ROOM_RADIUS) / 2) : Math.max(own, 0.15)
      const cam = camera as THREE.PerspectiveCamera
      const dist = (radius / Math.sin((cam.fov * Math.PI) / 360)) * 1.02
      cam.position.copy(center).addScaledVector(fromBelow(key) ? BELOW : DIR, dist)
      cam.near = dist / 50
      cam.far = dist * 10
      cam.lookAt(center)
      cam.updateProjectionMatrix()
    }
    if (frame.current === 4) {
      withoutRoomLights(() => {
        gl.render(scene, camera)
        useThumbs.getState().set(key, gl.domElement.toDataURL('image/png'))
      })
      frame.current = 0
      const next = nextKey()
      if (next) setKey(next)
      else useThumbs.getState().finish()
    }
  })

  // Preset card: the kind's component with the card's settings (height of a full-height window) and the height offset
  const preset = key.startsWith('preset:') ? ITEM_PRESETS.find((p) => `preset:${p.id}` === key) : undefined
  const kind = (preset?.kind ?? key) as ItemKind
  const ground = key.startsWith('floor:') ? (key.slice(6) as FloorMaterial) : null
  const room = ground ? undefined : ROOMS.get(key)
  const Comp = ground || room ? null : KIT[kind]
  const v = !Comp ? null : preset ? { ...thumbVisual(kind), opts: { ...preset.extra }, at: { x: 0, z: 0, rot: 0, y: preset.extra.y }, fixed: Boolean(preset.extra.fixed), double: Boolean(preset.extra.double) } : thumbVisual(kind)
  return (
    <>
      {/* The side of a ceiling device that the light from above does not reach */}
      <directionalLight position={[2, -4, 3.5]} intensity={fromBelow(key) ? 1.8 : 0} />
      <group ref={group}>
        {Comp && v ? (
          <group position-y={preset?.extra.y ?? 0}>
            <Comp key={key} v={v} />
          </group>
        ) : ground ? (
          <MiniGround key={key} floor={ground} />
        ) : (
          room && <MiniRoom key={key} preset={room} />
        )}
      </group>
    </>
  )
}

/** The studio the home stands in by day (scene/environment.ts): without it steel has nothing to mirror and is a dark gray */
function Studio() {
  const gl = useThree((s) => s.gl)
  const get = useThree((s) => s.get)
  useEffect(() => {
    const env = makeEnvironment(gl, 'day', 64)
    const { scene } = get()
    scene.environment = env.texture
    scene.environmentIntensity = 0.42
    return () => {
      scene.environment = null
      env.dispose()
    }
  }, [gl, get])
  return null
}

/** Runs offscreen and removes itself when done (frees the WebGL context). */
export default function ThumbnailFactory() {
  const done = useThumbs((s) => s.done)
  if (done) return null
  return (
    <div aria-hidden style={{ position: 'fixed', left: -10000, top: 0, width: 160, height: 160, pointerEvents: 'none' }}>
      <Canvas
        dpr={2}
        frameloop="always"
        camera={{ fov: 30, position: [3, 3, 4] }}
        gl={{ preserveDrawingBuffer: true, alpha: true, antialias: true }}
        onCreated={({ gl }) => {
          gl.setClearColor(0x000000, 0)
          gl.toneMapping = THREE.NeutralToneMapping
        }}
      >
        <Studio />
        <hemisphereLight args={['#ffffff', '#c6cbea', 0.55]} />
        <directionalLight position={[3, 5, 4]} intensity={1.9} />
        <SeasonsCtx value={false}>
          <GapCtx value={0.006}>
            {/* (the plan view, or a wall that is cut away in the home, is no business of theirs) */}
            <WholeCtx value>
              <Capture />
            </WholeCtx>
          </GapCtx>
        </SeasonsCtx>
      </Canvas>
    </div>
  )
}
