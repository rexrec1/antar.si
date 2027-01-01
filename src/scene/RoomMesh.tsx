import { useFrame, useThree, type ThreeElements, type ThreeEvent } from '@react-three/fiber'
import { memo, useContext, useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { HALF_WALL_H, inRoom, isOutdoor, rectBounds, rectsOf, runOpenings, shiftRoom, snap, WALL_CUT_H, WALL_H, WALL_IN, WALL_INNER_H, WALL_T, wallKey, wallRuns, type Opening, type Side, type WallRun } from '@/model/geometry'
import { useHa } from '@/ha/store'
import { t } from '@/i18n'
import { activeLevel, FLOOR_H, useLayout } from '@/model/layoutStore'
import { usePlacement } from '@/model/placement'
import { magnetRoom, overlapsRoom } from '@/model/rules'
import type { FloorMaterial, Layout, Level, Rect, Room } from '@/model/types'
import { isApartment, isStreetRoom } from '@/model/apartment'
import { accentRooms } from '@/model/houseLook'
import { cameraApi, cameraKey, DRAG_PX, roofView, useView } from './camera'
import { closedHouse, enterRoom, houseClosed, pointAtHouse } from './enterRoom'
import { addWhole } from './cameraFeed'
import type { Strand } from './festiveLights'
import { markShadows } from './frame'
import { useAmbient, WholeCtx } from './kit/effects'
import { asUnit, BatchCtx, type Unit } from './kit/batch'
import { RailLights } from './kit/festive'
import { DEEPER, deeper, EARLY, ORDER } from './kit/layers'
import { C } from './kit/palette'
import { mat, rng } from './kit/primitives'
import { floorMaterial, floorSlab, innerSeed, outerSeed, PATH, setWhole, type WallEnd } from './kit/surface'
import { markedFloor } from './kit/textures'
import { usePond } from './kit/pond'
import { roadSub, roadTexture, type NetPiece, type RoadTexture } from './kit/roads'
import { StairwellRail } from './kit/outdoor'
import { rockGeometry } from './kit/street'
import { ceilingHoles, railEdges, stairwellsOf, subtractRects, type Stairwell } from '@/model/stairwell'

/*
 * Room: a floor slab per part + wall runs along the outline of the union (geometry.ts > wallRuns).
 * Wall height: interior walls low (like a floor plan), exterior walls facing the camera cut, far exterior walls full
 * height. Recomputed every frame as the camera turns.
 */

const unitBox = new THREE.BoxGeometry(1, 1, 1)
// Walls and railings are drawn through the batch (kit/batch.ts)
unitBox.userData.unit = { shape: 'box', dim: [0.5, 0.5, 0.5, 0] } satisfies Unit
/**
 * One room's half of a wall between two rooms, along x with the other half behind it (-z). It has no face there: nobody sees
 * it, and its upper edge showed as a dotted light line along the middle of the wall top. Its two ends are a little smaller
 * than its cross section: walls overlap where they meet, and an end as large as the wall showed as a thin line on the wall
 * next to it, whose face lies in the same plane. Like the ends of outer walls they lie deeper too (kit/surface.ts > END_GLSL).
 */
const wallHalfBox = (() => {
  const g = new THREE.BoxGeometry(1, 1, 1)
  const pos = g.attributes.position as THREE.BufferAttribute
  const normal = g.attributes.normal as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) if (Math.abs(normal.getX(i)) > 0.5) pos.setXYZ(i, pos.getX(i), pos.getY(i) * 0.999, pos.getZ(i) * 0.94)
  g.setIndex(Array.from(g.index!.array).filter((v) => normal.getZ(v) > -0.5))
  return asUnit('wallHalf', g)
})()
/** Turn of the half wall for the room's side the wall is on: its local +z faces the room */
const HALF_TURN: Record<Side, number> = { back: 0, front: Math.PI, left: Math.PI / 2, right: -Math.PI / 2 }
const NORMAL: Record<Side, [number, number]> = { back: [0, -1], front: [0, 1], left: [-1, 0], right: [1, 0] }
const OUT: Record<Side, number> = { back: -1, front: 1, left: -1, right: 1 }
const UP = new THREE.Vector3(0, 1, 0)
const plane = new THREE.Plane(UP, 0)
const hit = new THREE.Vector3()

/** Wall piece: [a0, a1] along the wall, [y0, y1] in height (between, below and above the openings). */
interface Piece {
  a0: number
  a1: number
  y0: number
  y1: number
}

/** Height of the base under the exterior walls on the ground floor: down to the ground under the floor slab */
const BASE_H = 0.14
/** The base and the wall between two floors lap over the walls by 5 mm; this far behind their faces, in one plane both would show as a dotted line (m) */
const BAND_BACK = 0.002
/** The wall between two floors stands this far in front of them, open above and below (m): behind them, the dark top of the lower wall showed as a line */
const BAND_OUT = 0.0015
/** The pieces above and below an opening reach this far into the wall beside it: edges that only touch let single pixels of the background through */
const LAP = 0.004
/** The two halves of a wall between rooms reach this far over its middle (m): halves that only touch let a dotted light line through along the top */
const SEAM = 0.002

function pieces(s0: number, s1: number, openings: Opening[]): Piece[] {
  const out: Piece[] = []
  let cursor = s0
  for (const op of [...openings].sort((a, b) => a.a0 - b.a0)) {
    const o0 = Math.max(op.a0, s0)
    const o1 = Math.min(op.a1, s1)
    if (o1 - o0 < 0.01) continue
    if (o0 > cursor) out.push({ a0: cursor, a1: o0, y0: 0, y1: WALL_H })
    const l0 = Math.max(s0, o0 - LAP)
    const l1 = Math.min(s1, o1 + LAP)
    if (op.y0 > 0) out.push({ a0: l0, a1: l1, y0: 0, y1: op.y0 })
    if (op.y1 < WALL_H) out.push({ a0: l0, a1: l1, y0: op.y1, y1: WALL_H })
    cursor = Math.max(cursor, o1)
  }
  if (s1 - cursor > 0.001) out.push({ a0: cursor, a1: s1, y0: 0, y1: WALL_H })
  return out
}

/** How far a wall is drawn beyond an end of its run, and how it is cut there */
interface End {
  ext: number
  cut: WallEnd
}
/** A wall run and the openings in it (passed to RoomMesh as a text signature); ends: its start and its end */
type RunData = WallRun & { openings: Opening[]; ends?: [End, End] }
const PLAIN: [End, End] = [
  { ext: LAP, cut: 0 },
  { ext: LAP, cut: 0 },
]

/** How far the end of a wall that reaches the face of another one stays behind it (m): in one plane they would flicker */
const BEHIND = 0.005
/**
 * The end of a wall. Where it goes on in a straight line, or ends at another room's wall, the two only have to touch (LAP).
 * At an outer corner and at a corner that points into the room it fills the corner: two outer walls meet there at 45 degrees
 * like the sides of a picture frame; other walls end just behind the face of the one they meet.
 */
function endOf(run: WallRun, end: 0 | 1, me: Room, indoor: Room[], runs: WallRun[]): End {
  const a = end ? run.a1 : run.a0
  const b = a + (end ? 0.08 : -0.08)
  const at = (o: number) => indoor.find((r) => (run.horizontal ? inRoom(r, b, run.line + o) : inRoom(r, run.line + o, b)))
  const p = at(-0.06)
  const q = at(0.06)
  if (p !== q || (p ? p.id !== me.id : run.interior)) return PLAIN[end]
  const near = (u: number, v: number) => Math.abs(u - v) < 0.01
  const meets = !run.interior && runs.some((o) => !o.interior && o.horizontal !== run.horizontal && Boolean(o.half) === Boolean(run.half) && near(o.line, a) && (near(o.a0, run.line) || near(o.a1, run.line)))
  return meets ? { ext: WALL_IN, cut: p ? 2 : 1 } : { ext: WALL_IN - BEHIND, cut: 0 }
}

/**
 * A wall stops clicks and hover: objects behind a visible wall cannot be selected. R3F only dispatches the ray among
 * objects with listeners; a wall without one could not get in the way, so the click went through to the item behind. With
 * the select tool the frontmost wall stops the event; the room drawing and area selection tools let it through. Does not
 * affect a captured drag (pointer capture): R3F still delivers to the captured object.
 */
const stopAtWall = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
  if (useLayout.getState().tool === 'select') e.stopPropagation()
}
const WALL_EVENTS = {
  onPointerDown: stopAtWall,
  onPointerMove: stopAtWall,
  onPointerOver: (e: ThreeEvent<PointerEvent>) => {
    stopAtWall(e)
    pointAtHouse(true)
  },
  onPointerOut: () => pointAtHouse(false),
  onClick: stopAtWall,
  onDoubleClick: stopAtWall,
}

/**
 * Edit mode with the select tool: a click on a wall, a railing or the guide of a wall left out selects that wall
 * (Inspector > WallEdit: leave it out or put it back). key: the wall's Room.open key (geometry.ts > wallKey).
 */
const pickWall = (e: ThreeEvent<MouseEvent>, roomId: string, key: string) => {
  const s = useLayout.getState()
  if (s.tool === 'select') e.stopPropagation()
  if (houseClosed()) return enterRoom(e)
  if (s.mode !== 'edit' || s.tool !== 'select' || e.delta > DRAG_PX || cameraKey() || usePlacement.getState().target) return
  s.select({ type: 'wall', id: roomId, wall: key })
}
const pickedWallMat = mat(C.brandLight)

/** Outer walls that do not stand at their full height now (kit/surface.ts > sfWhole) */
const cutWalls = new Set<object>()

/** Cuts the wall pieces at height h */
function raise(parts: Piece[], meshes: (THREE.Mesh | null)[], h: number) {
  parts.forEach((p, i) => {
    const m = meshes[i]
    if (!m) return
    const top = Math.min(p.y1, h)
    m.visible = top - p.y0 > 0.005
    m.scale.y = Math.max(0.001, top - p.y0)
    m.position.y = (p.y0 + top) / 2
  })
}

/**
 * Wall height: all low in the plan view; an interior wall, depending on the setting, full height (not cut while the camera
 * turns, hides what is behind; default) or low (floor plan); an exterior wall is cut when facing the camera, else full.
 */
function Wall({ run, interior, plan, innerFull, shut, fps, roomId, picked, accent, paint }: { run: RunData; interior: boolean; plan: boolean; innerFull: boolean; shut?: ReturnType<typeof closedHouse>; fps?: boolean; roomId: string; picked: boolean; accent: boolean; paint?: string }) {
  const refs = useRef<(THREE.Mesh | null)[]>([])
  const batch = useContext(BatchCtx)
  const whole = useContext(WholeCtx)
  const h = useRef(WALL_H)
  const { horizontal, side, line, a0, a1, cx, cz, openings } = run
  // The wall is centered on the room boundary: an exterior wall has full thickness (half of it outside), a shared interior
  // wall only this room's half (the neighbor draws the other half, together one wall). The ends reach a little further, so
  // corners close (endOf).
  const thick = interior ? WALL_IN + SEAM : WALL_T
  const fixed = interior ? line - OUT[side] * ((WALL_IN - SEAM) / 2) : line
  const [{ ext: ext0, cut: cut0 }, { ext: ext1, cut: cut1 }] = run.ends ?? PLAIN
  const parts = useMemo(() => pieces(a0 - ext0, a1 + ext1, openings), [a0, a1, ext0, ext1, openings])
  // The outer face of an exterior wall is the facade; at a corner of the house it is cut to fit the next wall. Ends beside an
  // opening are not drawn: nobody sees them, but seen from the side they shone through as a thin line (kit/surface.ts)
  const looks = useMemo(
    () =>
      parts.map((p) => {
        const [start, end] = [p.a0 > a0 - ext0, p.a1 < a1 + ext1]
        const turned = side === 'front' || side === 'left'
        return { ...EARLY, seed: interior ? innerSeed(turned ? end : start, turned ? start : end) : outerSeed(side, accent, start ? 3 : cut0, end ? 3 : cut1) }
      }),
    [parts, interior, side, accent, a0, a1, ext0, ext1, cut0, cut1],
  )
  const invalidate = useThree((s) => s.invalidate)
  const settled = useRef(false)
  // Re-layout when the pieces, the interior/exterior state or the height (half wall) change (on-demand rendering does not
  // draw a frame by itself).
  const half = Boolean(run.half)
  useEffect(() => {
    settled.current = false
    invalidate()
  }, [parts, interior, half, plan, innerFull, invalidate])
  useEffect(
    () => () => {
      cutWalls.delete(refs)
      setWhole(!cutWalls.size)
    },
    [],
  )
  // A camera in the home sees the wall whole, also while it is cut here (scene/CameraFeeds.tsx)
  useEffect(() => {
    const back = () => raise(parts, refs.current, h.current)
    return addWhole(() => {
      raise(parts, refs.current, half ? HALF_WALL_H : WALL_H)
      return back
    })
  }, [parts, half])

  useFrame((state, dt) => {
    const { camera } = state
    let target = WALL_H
    // In first person walk mode all walls are full height (no cut or low walls)
    if (whole || useView.getState().fps || roofView.covered) target = WALL_H
    else if (plan) target = WALL_INNER_H
    else if (interior) target = innerFull ? WALL_H : WALL_INNER_H
    else {
      const dx = camera.position.x - cx
      const dz = camera.position.z - cz
      const l = Math.hypot(dx, dz) || 1
      const [nx, nz] = NORMAL[side]
      if ((nx * dx + nz * dz) / l > 0.2) target = WALL_CUT_H
    }
    // A half wall (Room.half) never rises above its own top, in the walk too
    if (run.half) target = Math.min(target, HALF_WALL_H)
    const d = target - h.current
    if (Math.abs(d) < 0.001 && settled.current) return
    h.current = Math.abs(d) < 0.001 ? target : h.current + d * Math.min(1, dt * 8)
    settled.current = h.current === target
    if (!interior && h.current < (run.half ? HALF_WALL_H : WALL_H)) cutWalls.add(refs)
    else cutWalls.delete(refs)
    setWhole(!cutWalls.size)
    // Update the shadows too while the height changes; request frames until done.
    markShadows(1)
    if (!settled.current) state.invalidate()
    raise(parts, refs.current, h.current)
  })

  return (
    <group>
      {parts.map((p, i) => {
        const mid = (p.a0 + p.a1) / 2
        const len = p.a1 - p.a0
        return (
          <mesh
            // The batch reads the look once (kit/batch.ts)
            key={`${p.a0.toFixed(3)}-${p.y0}-${looks[i].seed ?? ''}`}
            ref={(m) => {
              refs.current[i] = m
              return batch?.add(m)
            }}
            userData={looks[i]}
            geometry={interior ? wallHalfBox : unitBox}
            material={picked ? pickedWallMat : wallMat(paint, fps)}
            position={horizontal ? [mid, (p.y0 + p.y1) / 2, fixed] : [fixed, (p.y0 + p.y1) / 2, mid]}
            rotation-y={interior ? HALF_TURN[side] : 0}
            scale={interior || horizontal ? [len, p.y1 - p.y0, thick] : [thick, p.y1 - p.y0, len]}
            castShadow
            receiveShadow
            {...(shut ?? { ...WALL_EVENTS, onClick: (e: ThreeEvent<MouseEvent>) => pickWall(e, roomId, wallKey(run)) })}
          />
        )
      })}
    </group>
  )
}

/**
 * Balcony and terrace railing (outdoor): 1 m high along the edges facing open space, steel posts, a top rail and frosted
 * glass panels. No railing on the edge facing the house (the house wall is there).
 */
const RAIL_H = 1
/** Ceiling in first person walk mode: only visible from below (does not block the bird's eye camera). */
const ceilingMat = new THREE.MeshStandardMaterial({ color: '#fbfbff', side: THREE.FrontSide, roughness: 0.9 })
/**
 * Ceiling that blocks the sun in walk mode (sunlight only enters through windows and doors) without light leaking at the
 * corners:
 * - The ceiling's shadow is cast by an invisible thick block above it (ROOF_T, out to the outer faces of the walls), not
 *   by the paper-thin plane. With the plane as caster, caster and receiver had the same depth where the wall meets the
 *   ceiling, and the shadow bias let light leak through as a jagged line. The block's top is 30 cm higher: outside the bias.
 * - Walls enter the shadow map with both faces (the sun-facing outer face is recorded): this removes the vertical line
 *   leaking at a corner where two walls meet, which had the same depth as the other wall's inner face.
 * The block only casts shadows: it writes no color or depth and is not clickable.
 */
const ROOF_T = 0.3
const roofShadowMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide })
const walkWalls = new Map<string, THREE.MeshStandardMaterial>()
/** The painted walls of a room (Room.paint); in walk mode they enter the shadow map with both faces */
function wallMat(paint: string = C.wall, walk = false) {
  const m = mat(paint, { roughness: 0.92, finish: 'wall' })
  if (!walk) return m
  let w = walkWalls.get(paint)
  if (!w) {
    w = m.clone()
    w.shadowSide = THREE.DoubleSide
    walkWalls.set(paint, w)
  }
  return w
}
const noRaycast = () => null
const railGlass = new THREE.MeshStandardMaterial({ color: '#cfe6ff', transparent: true, opacity: 0.28, roughness: 0.1, depthWrite: false })
/** Where a garland hangs on a railing: along the outer side of its handrail */
const railStrand = ({ horizontal, line, a0, a1, side }: RunData): Strand => {
  const at = line + OUT[side] * 0.045
  const p = (a: number): Strand['a'] => (horizontal ? [a, RAIL_H, at] : [at, RAIL_H, a])
  return { a: p(a0), b: p(a1) }
}
export function Railing({ run, pick, picked }: { run: RunData; pick?: (e: ThreeEvent<MouseEvent>) => void; picked?: boolean }) {
  const steel = picked ? pickedWallMat : mat(C.inkSoft)
  const { horizontal, line, a0, a1 } = run
  const len = a1 - a0
  const n = Math.max(1, Math.round(len / 1.2))
  const at = (a: number, y: number): [number, number, number] => (horizontal ? [a, y, line] : [line, y, a])
  const along = (l: number, h: number, t: number): [number, number, number] => (horizontal ? [l, h, t] : [t, h, l])
  return (
    <group onClick={pick}>
      <mesh geometry={unitBox} material={steel} position={at((a0 + a1) / 2, RAIL_H)} scale={along(len, 0.05, 0.06)} castShadow />
      <mesh geometry={unitBox} material={railGlass} position={at((a0 + a1) / 2, RAIL_H / 2 + 0.03)} scale={along(len - 0.04, RAIL_H - 0.12, 0.015)} renderOrder={2} />
      {Array.from({ length: n + 1 }, (_, i) => (
        <mesh key={i} geometry={unitBox} material={steel} position={at(a0 + (len * i) / n, RAIL_H / 2)} scale={along(0.04, RAIL_H, 0.04)} castShadow />
      ))}
    </group>
  )
}

/** Outline of the selected room: a thin brand blue line along the wall runs (correct for L shapes too). */
function Outline({ runs }: { runs: RunData[] }) {
  const m = mat(C.brand)
  const t = 0.05
  return (
    <group>
      {runs.map((r, i) => {
        const fixed = r.line - OUT[r.side] * (t / 2)
        const mid = (r.a0 + r.a1) / 2
        const len = r.a1 - r.a0
        return (
          <mesh
            key={i}
            material={m}
            geometry={unitBox}
            position={r.horizontal ? [mid, 0.02, fixed] : [fixed, 0.02, mid]}
            scale={r.horizontal ? [len, 0.02, t] : [t, 0.02, len]}
          />
        )
      })}
    </group>
  )
}

/**
 * Guide of a wall left out (Room.open), edit mode only: a dashed brand line on the floor along the room boundary, so the
 * line between two open rooms stays visible. A click selects it (and the wall can be put back).
 */
const guideMat = mat(C.brandLight)
const guideHitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
function OpenGuide({ run, roomId, picked }: { run: WallRun; roomId: string; picked: boolean }) {
  const { horizontal, line, a0, a1 } = run
  const len = a1 - a0
  const n = Math.max(1, Math.round(len / 0.3))
  const step = len / n
  const at = (a: number, y: number): [number, number, number] => (horizontal ? [a, y, line] : [line, y, a])
  const along = (l: number, h: number, t: number): [number, number, number] => (horizontal ? [l, h, t] : [t, h, l])
  return (
    <group onClick={(e) => pickWall(e, roomId, wallKey(run))}>
      {Array.from({ length: n }, (_, i) => (
        <mesh key={i} geometry={unitBox} material={picked ? pickedWallMat : guideMat} position={at(a0 + step * (i + 0.5), 0.03)} scale={along(step * 0.6, picked ? 0.06 : 0.03, picked ? 0.1 : 0.06)} />
      ))}
      <mesh geometry={unitBox} material={guideHitMat} position={at((a0 + a1) / 2, 0.05)} scale={along(len, 0.1, 0.2)} />
    </group>
  )
}

/*
 * Edges of outdoor grounds (to model the outside, like the front of a house): a concrete curb on sidewalk edges facing a
 * road, grass, gravel, water or open space (7 cm above the ground, 15 cm wide); none on edges facing a neighbor with the
 * same ground, the house, a terrace or concrete. The sidewalk surface is not raised: items stand on the ground (y 0), and a
 * raised sidewalk would bury lamps and benches. A pond is 4 cm below the ground (water surface) with round stones along
 * its edge (except edges joining another pond); a glint layer drifts slowly over the water.
 */
const CURB_W = 0.15
const CURB_H = 0.07
const CURB_FACING: FloorMaterial[] = ['road', 'crosswalk', 'parking', 'grass', 'gravel', 'water']
const WATER_Y = -0.04
const curbMat = mat('#eceef4', { roughness: 0.9 })
const rimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 })
const RIM_STONES = ['#a9a59c', '#97938a', '#bdb7aa', '#8b867c', '#b0a898']

/** Leaves out the triangles that lie deeper than y altogether: a stone on the shore stands halfway in the water */
function above(g: THREE.BufferGeometry, y: number) {
  const { index, attributes } = g
  if (!index) return
  const keep: number[] = []
  for (let i = 0; i < index.count; i += 3) {
    const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
    if (t.some((k) => attributes.position.getY(k) > y)) keep.push(...t)
  }
  g.setIndex(keep)
}

/** Pond edge stones: a flat, irregular stone every ~25 cm along each run (one merged geometry, vertex colors). */
function pondRimGeometry(runs: WallRun[]) {
  const rocks = [11, 12, 13, 14, 15].map((seed) => rockGeometry(seed, 2))
  const parts: THREE.BufferGeometry[] = []
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const e = new THREE.Euler()
  const col = new THREE.Color()
  for (const r of runs) {
    const len = r.a1 - r.a0
    const n = Math.max(2, Math.ceil(len / 0.23))
    const rnd = rng(Math.round((r.line * 7 + r.a0 * 13) * 100) + 5)
    for (let i = 0; i <= n; i++) {
      const a = r.a0 + (len * i) / n + (i % n ? (rnd() - 0.5) * 0.06 : 0)
      const inset = r.line - OUT[r.side] * (0.03 + rnd() * 0.06)
      const rad = 0.1 + rnd() * rnd() * 0.09
      const g = rocks[Math.floor(rnd() * rocks.length)].clone()
      m.compose(new THREE.Vector3(r.horizontal ? a : inset, 0.005, r.horizontal ? inset : a), q.setFromEuler(e.set(rnd() * 0.3, rnd() * 6, rnd() * 0.3)), new THREE.Vector3(rad * (1 + rnd() * 0.4), rad * 0.62, rad))
      g.applyMatrix4(m)
      above(g, WATER_Y)
      col.set(RIM_STONES[Math.floor(rnd() * RIM_STONES.length)])
      const c = new Float32Array(g.attributes.position.count * 3)
      for (let k = 0; k < c.length; k += 3) c.set([col.r, col.g, col.b], k)
      g.setAttribute('color', new THREE.BufferAttribute(c, 3))
      parts.push(g)
    }
  }
  for (const g of rocks) g.dispose()
  const out = parts.length ? mergeGeometries(parts, false) : new THREE.BufferGeometry()
  for (const g of parts) g.dispose()
  return out
}

/**
 * Sidewalk curb or pond stones along the given edge runs (runs are drawn towards the inside of the room). The build bar
 * thumbnail uses it too.
 */
export function GroundEdging({ runs, floor }: { runs: WallRun[]; floor: FloorMaterial }) {
  const stones = useMemo(() => (floor === 'water' ? pondRimGeometry(runs) : null), [floor, runs])
  useEffect(() => () => stones?.dispose(), [stones])
  if (stones) return <mesh geometry={stones} material={rimMat} castShadow receiveShadow raycast={noRaycast} />
  return (
    <group>
      {runs.map((r, i) => {
        const fixed = r.line - OUT[r.side] * (CURB_W / 2)
        const mid = (r.a0 + r.a1) / 2
        const len = r.a1 - r.a0
        return (
          <mesh
            key={i}
            geometry={unitBox}
            material={curbMat}
            position={r.horizontal ? [mid, CURB_H / 2, fixed] : [fixed, CURB_H / 2, mid]}
            scale={r.horizontal ? [len, CURB_H, CURB_W] : [CURB_W, CURB_H, len]}
            castShadow
            receiveShadow
            raycast={noRaycast}
          />
        )
      })}
    </group>
  )
}

/** Keeps the water moving (kit/pond.ts) while a pond is on the active floor */
function WaterMotion({ still }: { still: boolean }) {
  useAmbient(!still, true)
  return null
}

/** Road grounds whose traffic flow connects: road and crosswalk. */
const ROADWAY: FloorMaterial[] = ['road', 'crosswalk']

/**
 * Traffic direction of a road part: x when its left or right edge connects (at least 0.9 m) to another road or crosswalk
 * part, z when its front or back edge does; null when both or neither (the long side wins). A short in-between road
 * part (the 5 × 7 m on the other side of the crosswalk) is thus drawn in the same direction as the main road.
 */
function roadFlow(r: Rect, others: Rect[]): 'x' | 'z' | null {
  let x = false
  let z = false
  for (const o of others) {
    const zOver = Math.min(r.z + r.d, o.z + o.d) - Math.max(r.z, o.z)
    const xOver = Math.min(r.x + r.w, o.x + o.w) - Math.max(r.x, o.x)
    if (zOver > 0.9 && (Math.abs(o.x + o.w - r.x) < 0.02 || Math.abs(r.x + r.w - o.x) < 0.02)) x = true
    if (xOver > 0.9 && (Math.abs(o.z + o.d - r.z) < 0.02 || Math.abs(r.z + r.d - o.z) < 0.02)) z = true
  }
  return x === z ? null : x ? 'x' : 'z'
}

/** A sub-region of the whole part's texture (the pieces around a stairwell continue the pattern without shifting) */
function subTex(t: THREE.Texture, full: Rect, r: Rect) {
  const rx = t.repeat.x
  const ry = t.repeat.y
  t.offset.set(t.offset.x + ((r.x - full.x) / full.w) * rx, t.offset.y + ((full.z + full.d - r.z - r.d) / full.d) * ry)
  t.repeat.set((r.w / full.w) * rx, (r.d / full.d) * ry)
  return t
}

/** A part that overlaps an earlier one of its room lies a millimeter higher (they would z-fight); parts that only touch lie in one plane, or the side of the higher one would show as a line */
function liftsOf(rects: Rect[]) {
  const lifts: number[] = []
  const inside = (a: number, w: number, b: number, v: number) => Math.min(a + w, b + v) - Math.max(a, b) > 0.001
  rects.forEach((r, i) => lifts.push(Math.max(0, ...rects.slice(0, i).map((q, j) => (inside(r.x, r.w, q.x, q.w) && inside(r.z, r.d, q.z, q.d) ? lifts[j] + 1 : 0)))))
  return lifts
}

/** The sides of a slab: seen edge on they count as lying deeper, or single pixels of them come through the floor next to them */
const slabSide = deeper(new THREE.MeshStandardMaterial({ color: C.concrete, roughness: 0.8 }), DEEPER.side)
// Under snow the edge of a lawn goes over into the ground: from afar its gray side was a line of flickering dashes
slabSide.defines = { ...slabSide.defines, HS_BLANKET: '' }
/** The top of a pond (kit/pond.ts) */
export function PondTop({ shore }: { shore: string }) {
  return <primitive object={usePond(shore)} attach="material-1" />
}
/** Edge runs as lines, in meters from a corner */
export const shoreOf = (runs: WallRun[], origin: { x: number; z: number }) =>
  JSON.stringify(runs.map((r) => (r.horizontal ? [r.a0 - origin.x, r.line - origin.z, r.a1 - origin.x, r.line - origin.z] : [r.line - origin.x, r.a0 - origin.z, r.line - origin.x, r.a1 - origin.z])))

/** Floor slab of a part. lift: how many parts lie under it; full: the whole part when split by a hole */
function Floor({ rect, full, origin, floor, index, lift, handlers, still, flow, road, shore }: { rect: Rect; full?: Rect; origin: Rect; floor: Room['floor']; index: number; lift: number; handlers: ThreeElements['mesh']; still: boolean; flow?: 'x' | 'z' | null; road?: RoadTexture | null; shore?: string }) {
  // Road, crosswalk and parking: a canvas texture with the markings; on a road it comes from the room's road network canvas
  // (kit/roads.ts), of which the part samples its own region. Every other floor is drawn by a shader (kit/surface.ts)
  const water = floor === 'water'
  const surface = water ? null : floorMaterial(floor)
  const tex = useMemo(
    () => {
      if (surface || water) return null
      if (road) return roadSub(road, rect)
      const whole = markedFloor(floor, (full ?? rect).w, (full ?? rect).d, flow ?? null)
      return whole && full ? subTex(whole, full, rect) : whole
    },
    [surface, water, road, floor, rect, full, flow],
  )
  useEffect(() => () => tex?.dispose(), [tex])
  const { x, z, w, d } = rect
  const ox = x - origin.x
  const oz = z - origin.z
  // By size and place in the room: moving the room does not rebuild it
  const drawn = !surface && !water
  const slab = useMemo(() => floorSlab({ x: ox, z: oz, w, d }, 0, 0, drawn), [ox, oz, w, d, drawn])
  useEffect(() => () => slab.dispose(), [slab])
  const top = (water ? WATER_Y : 0) + lift * 0.001
  return (
    <>
      <mesh position={[x + w / 2, top - 0.06, z + d / 2]} geometry={slab} receiveShadow renderOrder={ORDER.floor} {...handlers}>
        <primitive object={slabSide} attach="material-0" />
        {water ? <PondTop shore={shore ?? '[]'} /> : surface ? <primitive object={surface} attach="material-1" /> : <meshStandardMaterial attach="material-1" map={tex} roughness={0.85} defines={PATH} polygonOffset polygonOffsetFactor={DEEPER.floor} polygonOffsetUnits={DEEPER.floor} />}
      </mesh>
      {water && index === 0 && <WaterMotion still={still} />}
    </>
  )
}

/** Rooms a room's walls and railings are worked out against: a flat's balcony or terrace ends at the street rooms, far below */
const wallNeighbors = (l: Level, me: Room, layout: Layout | null) =>
  (me.type === 'balcony' || me.type === 'terrace') && isApartment(layout) ? l.rooms.filter((r) => !isStreetRoom(r)) : l.rooms

/**
 * With level the room is drawn statically (floors above and below the active floor, Scene > Levels): that floor's walls, no
 * selection, and clicks only as part of the closed house. drop: how far below its floor it is drawn (a flat's street, Scene > Levels), for the drag plane.
 */
export const RoomMesh = memo(function RoomMesh({ room, level: fixed, still: stillProp, drop = 0 }: { room: Room; rooms: Room[]; level?: Level; still?: boolean; drop?: number }) {
  // Inactive floor (Scene > Levels): not clickable or selectable; the component stays the same so a floor change does not rebuild it
  const still = stillProp ?? Boolean(fixed)
  const selected = useLayout((s) => !still && ((s.selection?.type === 'room' && s.selection.id === room.id) || Boolean(s.multi?.rooms.includes(room.id))))
  const plan = useView((s) => s.plan)
  const innerFull = useView((s) => s.innerWalls === 'full')
  const fps = useView((s) => s.fps)
  // In first person walk mode indoor rooms get a ceiling; not over the stairs (stairwell)
  const stairwell = useLayout((s) => (fixed ?? activeLevel(s))?.items.some((it) => it.kind === 'stairs' && inRoom(room, it.x, it.z)) ?? false)
  // Stairwells (model/stairwell.ts): the hole that stairs on the floor below open in this room's floor; the hole that
  // stairs in this room open in the ceiling (the ceiling is open there in walk mode)
  const wellSig = useLayout((s) => {
    const l = fixed ?? activeLevel(s)
    if (!l || !s.layout) return '[]'
    const mine = rectsOf(room)
    const hit = (r: Rect) => mine.some((q) => r.x < q.x + q.w && r.x + r.w > q.x && r.z < q.z + q.d && r.z + r.d > q.z)
    return JSON.stringify(stairwellsOf(s.layout.levels, l).filter((w) => hit(w.r)))
  })
  const wells = useMemo(() => JSON.parse(wellSig) as Stairwell[], [wellSig])
  // Whether a floor is below: a band between floors under the exterior walls (the lower floor's wall ends at 2.6 m, the
  // upper floor starts at 2.8 m, which left a visible gap)
  const stacked = useLayout((s) => {
    const l = fixed ?? activeLevel(s)
    const e = l?.elevation ?? 0
    return e > 0 && Boolean(s.layout?.levels.some((o) => (o.elevation ?? 0) === e - 1))
  })
  // A flat stands on the building below it (scene/Apartment.tsx), not on the ground
  const flat = useLayout((s) => isApartment(s.layout))
  const ceilSig = useLayout((s) => (stairwell ? JSON.stringify(ceilingHoles(fixed ?? activeLevel(s)!)) : '[]'))
  const ceilHoles = useMemo(() => JSON.parse(ceilSig) as Rect[], [ceilSig])
  // Wall runs and openings are selected by text signature: walls are not rebuilt while other items are dragged.
  const sig = useLayout((s) => {
    const l = fixed ?? activeLevel(s)
    if (!l) return '[]'
    const me = l.rooms.find((r) => r.id === room.id) ?? room
    const indoor = l.rooms.filter((r) => !isOutdoor(r))
    const all = wallRuns(me, wallNeighbors(l, me, s.layout), 'walls', true)
    return JSON.stringify(all.map((r) => ({ ...r, openings: runOpenings(r, l.items), ends: [endOf(r, 0, me, indoor, all), endOf(r, 1, me, indoor, all)] })))
  })
  const runs = useMemo(() => JSON.parse(sig) as RunData[], [sig])
  // Cladding on the outside (model/houseLook.ts): around the front door and on a garage
  const accent = useLayout((s) => {
    const l = fixed ?? activeLevel(s)
    return l ? accentRooms(l).includes(room.id) : false
  })
  // The selected wall (Inspector > WallEdit) as this room's key of it: the wall between two rooms lights up on both sides
  const picked = useLayout((s) => {
    const w = s.selection
    if (still || s.mode !== 'edit' || w?.type !== 'wall') return ''
    return w.id === room.id ? w.wall : w.wall === room.id ? w.id : ''
  })
  const editing = useLayout((s) => !still && s.mode === 'edit')
  // Walls left out, as guides in edit mode; the wall between two indoor rooms is drawn by one of them
  const openSig = useLayout((s) => {
    const l = fixed ?? activeLevel(s)
    if (still || s.mode !== 'edit' || !l) return '[]'
    const me = l.rooms.find((r) => r.id === room.id) ?? room
    const mine = (r: WallRun) => !r.neighbor || me.id < r.neighbor || isOutdoor(l.rooms.find((o) => o.id === r.neighbor) ?? me)
    return JSON.stringify(wallRuns(me, wallNeighbors(l, me, s.layout), 'open', true).filter(mine))
  })
  const openRuns = useMemo(() => JSON.parse(openSig) as WallRun[], [openSig])
  const rects = useMemo(() => rectsOf(room), [room])
  const kind = room.type ?? 'room'
  const outdoor = isOutdoor(room)
  // Edges for sidewalk curbs and pond stones: the curb on edges facing a road, grass, water or open space; for a pond all
  // edges except those joining another pond (by text signature: not rebuilt while an item is dragged)
  const edging = outdoor && (room.floor === 'sidewalk' || room.floor === 'water') ? room.floor : null
  const edgeSig = useLayout((s) => {
    if (!edging) return '[]'
    const l = fixed ?? activeLevel(s)
    if (!l) return '[]'
    const me = l.rooms.find((r) => r.id === room.id) ?? room
    const quiet = l.rooms.filter((o) => o.id !== me.id && (edging === 'water' ? o.floor === 'water' : !(isOutdoor(o) && CURB_FACING.includes(o.floor))))
    return JSON.stringify(wallRuns(me, [me, ...quiet]))
  })
  const edgeRuns = useMemo(() => JSON.parse(edgeSig) as WallRun[], [edgeSig])
  const shore = useMemo(() => (room.floor === 'water' ? shoreOf(edgeRuns, rects[0]) : undefined), [room.floor, edgeRuns, rects])
  // Traffic direction of every road and crosswalk part (from neighboring road parts; parts of the same room count too)
  const flowSig = useLayout((s) => {
    if (!ROADWAY.includes(room.floor)) return ''
    const l = fixed ?? activeLevel(s)
    const me = l?.rooms.find((r) => r.id === room.id) ?? room
    const mine = rectsOf(me)
    const others = (l?.rooms ?? []).filter((o) => o.id !== me.id && ROADWAY.includes(o.floor)).flatMap(rectsOf)
    return mine.map((r, i) => roadFlow(r, [...others, ...mine.filter((_, j) => j !== i)]) ?? '-').join(',')
  })
  const flows = flowSig ? flowSig.split(',').map((f) => (f === '-' ? null : (f as 'x' | 'z'))) : []
  // Road: markings are drawn for the whole road network at once (L, T, junction; kit/roads.ts). Network: this room's parts
  // and the other road and crosswalk rooms (by text signature: not redrawn while an item is dragged)
  const netSig = useLayout((s) => {
    if (room.floor !== 'road') return ''
    const l = fixed ?? activeLevel(s)
    const me = l?.rooms.find((r) => r.id === room.id) ?? room
    const pieces: NetPiece[] = [
      ...rectsOf(me).map((r) => ({ r, kind: 'road' as const })),
      ...(l?.rooms ?? []).filter((o) => o.id !== me.id && ROADWAY.includes(o.floor)).flatMap((o) => rectsOf(o).map((r) => ({ r, kind: o.floor === 'road' ? ('road' as const) : ('crosswalk' as const) }))),
    ]
    return JSON.stringify({ mine: rectsOf(me), pieces })
  })
  const road = useMemo(() => {
    if (!netSig) return null
    const { mine, pieces } = JSON.parse(netSig) as { mine: Rect[]; pieces: NetPiece[] }
    return roadTexture(mine, pieces)
  }, [netSig])
  useEffect(() => () => road?.tex.dispose(), [road])
  // The selection line of an outdoor area follows all edges (its runs are only the edges facing open space)
  // (an indoor room with walls left out too: the outline does not break at the open walls)
  const edges = useMemo(() => (outdoor || room.open?.length ? wallRuns(room, [], 'edges').map((r) => ({ ...r, openings: [] })) : null), [outdoor, room])
  const drag = useRef<{ x: number; z: number; bx: number; bz: number; sx: number; sy: number; started: boolean; blocked: boolean } | null>(null)
  const batch = useContext(BatchCtx)

  /*
   * A room can be dragged (with all its parts) only when it is ALREADY SELECTED and in edit mode.
   * Dragging on the floor of an unselected room rotates the camera; clicking selects the room.
   * While moving, the edges snap to neighboring rooms (magnet); it cannot overlap another room.
   */
  const onDown = (e: ThreeEvent<PointerEvent>) => {
    const s = useLayout.getState()
    if (s.mode !== 'edit' || s.tool !== 'select' || e.button !== 0 || cameraKey() || usePlacement.getState().target) return
    if (!(s.selection?.type === 'room' && s.selection.id === room.id) || !e.ray.intersectPlane(plane.set(UP, drop), hit)) return
    e.stopPropagation()
    const b = rectBounds(rectsOf(room))
    drag.current = { x: hit.x, z: hit.z, bx: b.minX, bz: b.minZ, sx: e.nativeEvent.clientX, sy: e.nativeEvent.clientY, started: false, blocked: false }
    ;(e.target as unknown as Element).setPointerCapture(e.pointerId)
    cameraApi.setEnabled(false)
  }
  const onMove = (e: ThreeEvent<PointerEvent>) => {
    const d = drag.current
    if (!d || !e.ray.intersectPlane(plane.set(UP, drop), hit)) return
    if (!d.started) {
      if (Math.hypot(e.nativeEvent.clientX - d.sx, e.nativeEvent.clientY - d.sy) < DRAG_PX) return
      d.started = true
      useLayout.getState().checkpoint()
    }
    const level = activeLevel(useLayout.getState())
    const cur = level?.rooms.find((r) => r.id === room.id)
    if (!level || !cur) return
    // The room's bounding box snaps to neighbors; all parts shift by the same amount.
    const b = rectBounds(rectsOf(cur))
    const box = { x: d.bx + snap(hit.x - d.x, 0.25), z: d.bz + snap(hit.z - d.z, 0.25), w: b.maxX - b.minX, d: b.maxZ - b.minZ }
    const cand = magnetRoom(box, level.rooms, cur.id)
    const dx = cand.x - b.minX
    const dz = cand.z - b.minZ
    if (!dx && !dz) return
    if (overlapsRoom(rectsOf(shiftRoom(cur, dx, dz)), level.rooms, cur.id)) {
      if (!d.blocked) useHa.setState({ notice: t('Rooms cannot overlap.') })
      d.blocked = true
      return
    }
    useLayout.getState().moveRoom(cur.id, dx, dz)
  }
  const onUp = (e: ThreeEvent<PointerEvent>) => {
    if (!drag.current) return
    drag.current = null
    ;(e.target as unknown as Element).releasePointerCapture(e.pointerId)
    cameraApi.setEnabled(true)
  }
  // Another floor takes the pointer only as part of the closed house (scene/enterRoom.ts)
  const levelId = fixed?.id
  const shut = useMemo(() => (still && levelId ? closedHouse(levelId) : undefined), [still, levelId])
  const handlers: ThreeElements['mesh'] = shut ?? {
    onPointerDown: onDown,
    onPointerMove: onMove,
    onPointerUp: onUp,
    onClick: (e) => {
      const s = useLayout.getState()
      if (s.tool !== 'select' || e.delta > DRAG_PX || cameraKey() || usePlacement.getState().target) return
      e.stopPropagation()
      s.select({ type: 'room', id: room.id })
    },
    onDoubleClick: (e) => {
      e.stopPropagation()
      useView.getState().request({ kind: 'room', id: room.id })
    },
  }

  // As drawn: the slabs of a road reach over small gaps between its parts
  const lifts = liftsOf(rects.map((r, i) => road?.rects[i] ?? r))
  return (
    <group>
      {rects.map((r, i) => {
        const pieces = wells.length && !road ? subtractRects(r, wells.map((w) => w.r)) : null
        if (!pieces || (pieces.length === 1 && pieces[0].w === r.w && pieces[0].d === r.d))
          return <Floor key={i} rect={road?.rects[i] ?? r} origin={rects[0]} floor={room.floor} index={i} lift={lifts[i]} handlers={handlers} still={still} flow={flows[i]} road={road} shore={shore} />
        return pieces.map((p, k) => <Floor key={`${i}-${k}`} rect={p} full={r} origin={rects[0]} floor={room.floor} index={i} lift={lifts[i]} handlers={handlers} still={still} flow={flows[i]} road={null} shore={shore} />)
      })}
      {/* Stairwell railing (except the arrival end and edges along a wall) */}
      {wells
        .filter((w) => inRoom(room, w.r.x + w.r.w / 2, w.r.z + w.r.d / 2))
        .map((w) => (
          <StairwellRail key={w.id} edges={railEdges(w, rects)} />
        ))}
      {edging && edgeRuns.length > 0 && <GroundEdging runs={edgeRuns} floor={edging} />}
      {!outdoor &&
        runs.map((r) => (
          // Its own key as an interior or exterior wall and with or without cladding: the batch reads the look once
          <Wall key={`${r.side}${r.line.toFixed(3)}${r.a0.toFixed(3)}${r.interior ? 'i' : accent ? 'a' : ''}`} run={r} interior={r.interior} plan={plan} innerFull={innerFull} shut={shut} fps={fps && !still} roomId={room.id} picked={Boolean(picked) && wallKey(r) === picked} accent={accent} paint={room.paint} />
        ))}
      {openRuns.map((r) => (
        <OpenGuide key={`o${r.side}${r.line.toFixed(3)}${r.a0.toFixed(3)}`} run={r} roomId={room.id} picked={Boolean(picked) && wallKey(r) === picked} />
      ))}
      {/* Upper floors: the wall between the floors. On the ground: the base of the house under the exterior walls */}
      {(stacked || !flat) &&
        !outdoor &&
        runs
          .filter((r) => !r.interior && !(stacked && r.half))
          .map((r) => {
            const [start, end] = r.ends ?? PLAIN
            const back = stacked ? -BAND_OUT : BAND_BACK
            const a0 = r.a0 - start.ext + (start.cut ? back : 0)
            const a1 = r.a1 + end.ext - (end.cut ? back : 0)
            const mid = (a0 + a1) / 2
            const band = stacked ? FLOOR_H - WALL_H + 0.01 : BASE_H
            const thick = WALL_T - 2 * back
            return (
              <mesh
                key={`b${r.side}${r.line.toFixed(3)}${r.a0.toFixed(3)}${start.cut}${end.cut}`}
                ref={batch?.add}
                userData={{ ...EARLY, seed: outerSeed(r.side, false, start.cut, end.cut, stacked) }}
                geometry={unitBox}
                material={mat(C.wall)}
                position={r.horizontal ? [mid, -band / 2 + 0.005, r.line] : [r.line, -band / 2 + 0.005, mid]}
                scale={r.horizontal ? [a1 - a0, band, thick] : [thick, band, a1 - a0]}
                castShadow
                receiveShadow
                {...(shut ?? WALL_EVENTS)}
              />
            )
          })}
      {(kind === 'balcony' || kind === 'terrace') &&
        runs.map((r) => (
          <group key={`${r.side}${r.line.toFixed(3)}${r.a0.toFixed(3)}`}>
            <Railing run={r} pick={editing ? (e) => pickWall(e, room.id, wallKey(r)) : undefined} picked={Boolean(picked) && wallKey(r) === picked} />
            <RailLights {...railStrand(r)} />
          </group>
        ))}
      {selected && <Outline runs={edges ?? runs} />}
      {fps &&
        !outdoor &&
        rects.flatMap((r, i) =>
          // Parts overhang by 2 cm (onto the wall): no hairline gap between two ceiling parts in an L room; the ceiling is
          // open above the stairs (stairwell)
          (ceilHoles.length ? subtractRects(r, ceilHoles) : [r]).map((q, k) => {
            const grow = q === r ? 0.04 : 0
            return (
              <mesh key={`c${i}-${k}`} position={[q.x + q.w / 2, WALL_H + 0.001 * i, q.z + q.d / 2]} rotation-x={Math.PI / 2} material={ceilingMat}>
                <planeGeometry args={[q.w + grow, q.d + grow]} />
              </mesh>
            )
          }),
        )}
      {/* No sun from above in the stairwell either (the upper floor and the roof block it): the block is there too */}
      {fps &&
        !outdoor &&
        rects.map((r, i) => (
          <mesh key={`s${i}`} geometry={unitBox} material={roofShadowMat} position={[r.x + r.w / 2, WALL_H + ROOF_T / 2, r.z + r.d / 2]} scale={[r.w + WALL_T, ROOF_T, r.d + WALL_T]} castShadow raycast={noRaycast} />
        ))}
    </group>
  )
})
