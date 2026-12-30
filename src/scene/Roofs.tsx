import { useCursor } from '@react-three/drei'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { isActive } from '@/ha/derive'
import { useHa } from '@/ha/store'
import { isApartment } from '@/model/apartment'
import { isOutdoor } from '@/model/geometry'
import { producing } from '@/model/energy'
import { solarOf } from '@/model/houseLook'
import { activeLevel, FLOOR_H, useLayout } from '@/model/layoutStore'
import type { FestiveColor } from '@/model/festive'
import type { Level } from '@/model/types'
import { useHouseLook } from '@/ui/useHouseLook'
import { cameraApi, roofView, useView } from './camera'
import { addWhole } from './cameraFeed'
import { enterRoom, houseClosed } from './enterRoom'
import { BulbString } from './Festive'
import { along, bulbs, icicles, noBulbs } from './festiveLights'
import { moveLid } from './floors'
import { lessMotion, markShadows } from './frame'
import { Mist, useAmbient } from './kit/effects'
import { newSolarMaterial } from './kit/solar'
import { roofMaterial, setEaves, setFestive } from './kit/surface'
import { CHIMNEY_KINDS, roofGeometry, type RoofGeo } from './roof'
import { solarGeometry } from './roofSolar'
import { useFestive } from './useFestive'
import { weatherLight } from './weatherState'
import { useLog } from '@/ui/logState'

/*
 * Roof display: homes have roofs, yet the inside stays visible. The shape is in scene/roof.ts, style and color come with
 * the plan (model/houseLook.ts). The setting is in the floor menu (`useView.roof`):
 * - Auto (default): in view mode the roof shows while looking at the whole home from afar; when zooming in (the camera
 *   comes closer than the size of the home), focusing a room, selecting something, in edit mode and in the plan view, the
 *   roof lifts and fades (like the lid of a dollhouse) and comes down when zooming out. Exposed roofs of the floors below
 *   the active floor (a single storey garage next to a two storey home) follow the same rule.
 *   From afar the house is complete, whichever floor is open: the floors above the open one belong to the lid. They fly off
 *   upwards with their roofs (floors.ts > moveLid) and land again, so the way back is a finished house.
 * - Always: the closed house from every distance in view mode. Off: no roof.
 * - In edit mode the house closes while its exterior is being chosen (Inspector > HouseExterior).
 * Solar panels (Layout.look.solar, scene/roofSolar.ts) belong to the roof: they lift and fade with it, and shine while Home
 * Assistant's solar sensors say they produce.
 * In first person walk mode all floors and their roofs are drawn (the ceiling covers from inside).
 * A press on a roof that is down opens the room below it (scene/enterRoom.ts); it never reaches the items inside.
 */

const SOFFIT = '#e8e6e1'
/** Gravel of a flat roof */
const GRAVEL = '#b4b2ac'
const noRay = () => {}
/** Only a roof that is down catches the pointer */
function closedRay(this: THREE.Mesh, raycaster: THREE.Raycaster, hits: THREE.Intersection[]) {
  if (houseClosed() && (roofView.alpha[this.userData.levelId as string] ?? 0) > 0.5) THREE.Mesh.prototype.raycast.call(this, raycaster, hits)
}
const stop = (e: ThreeEvent<PointerEvent>) => e.stopPropagation()
const SNOW = new THREE.Color('#e9eef4')
/** Snow cover (scene/Weather.tsx > weatherLight.snow): the roof turns white (kit/surface.ts > roofMaterial), and its edges with it: a dark line beside it would be thinner than a pixel from afar and flicker */
const snowOn = { value: 0 }
const tint = new THREE.Color()

/** What shapes the roof: indoor rooms of the floors and fireplaces (not rebuilt while an item is dragged) */
function sigOf(levels: Level[]) {
  return JSON.stringify(
    levels.map((l) => [
      l.id,
      l.elevation ?? 0,
      l.rooms.filter((r) => !isOutdoor(r)).map((r) => [r.x, r.z, r.w, r.d, r.parts ?? null]),
      l.items.filter((i) => CHIMNEY_KINDS.includes(i.kind)).map((i) => [i.id, i.x, i.z]),
    ]),
  )
}

interface Entry {
  id: string
  elevation: number
  geo: RoofGeo
  /** Solar panels on it */
  panels: THREE.BufferGeometry | null
  cells: THREE.MeshStandardMaterial
  /** Roof surface, soffit and fascia (or parapet), ridge caps (or coping), gutter, chimney */
  top: THREE.MeshStandardMaterial
  trim: THREE.MeshStandardMaterial
  caps: THREE.MeshStandardMaterial
  gutter: THREE.MeshStandardMaterial
  stack: THREE.MeshStandardMaterial
  /** All of them with their colors without snow, and how white they turn */
  all: { m: THREE.MeshStandardMaterial; color: string; snow: number }[]
}

function whiten(entries: Entry[], snow: number) {
  snowOn.value = snow * 0.95
  for (const en of entries) for (const { m, color, snow: k } of en.all) if (k) m.color.set(color).lerp(SNOW, snow * k)
}

const ease = (x: number) => x * x * (3 - 2 * x)
/** How far the floors above the open one are lifted: they leave the picture, seen from a camera d meters away */
const riseOf = (a: number, d: number) => (1 - a) ** 2 * (4 + 0.45 * d)
const fade = (en: Entry, opacity: number) => {
  for (const { m } of en.all) m.opacity = opacity
}
const shade = (hex: string, k: number) => `#${tint.set(hex).multiplyScalar(k).getHexString()}`

/** A chimney: plastered stack, a dark cover on short legs, and smoke while the fire below burns */
function Chimney({ c, en }: { c: RoofGeo['chimneys'][number]; en: Entry }) {
  const entityId = useLayout((s) => s.layout?.levels.find((l) => l.id === en.id)?.items.find((i) => i.id === c.id)?.entityId)
  const lit = useHa((s) => (entityId ? isActive(s.entities[entityId]) : false))
  const h = c.y1 - 0.16 - c.y0
  return (
    <group position={[c.x, 0, c.z]}>
      <mesh position-y={c.y0 + h / 2} material={en.stack} castShadow receiveShadow raycast={noRay}>
        <boxGeometry args={[0.52, h, 0.52]} />
      </mesh>
      <mesh position-y={c.y1 - 0.145} material={en.gutter} castShadow raycast={noRay}>
        <boxGeometry args={[0.62, 0.04, 0.62]} />
      </mesh>
      <mesh position-y={c.y1 - 0.07} material={en.gutter} raycast={noRay}>
        <boxGeometry args={[0.3, 0.12, 0.3]} />
      </mesh>
      <mesh position-y={c.y1 - 0.01} material={en.gutter} castShadow raycast={noRay}>
        <boxGeometry args={[0.66, 0.035, 0.66]} />
      </mesh>
      <Mist active={lit} y={c.y1 + 0.1} size={2.6} color="#c9ccd2" />
    </group>
  )
}

/** Strings of lights on one roof: icicles under the eaves (or a row of colored bulbs), and a row along every ridge and hip */
function RoofLights({ geo, color, fade }: { geo: RoofGeo; color: FestiveColor; fade: () => number }) {
  const at = useMemo(() => {
    const o = noBulbs()
    if (color === 'color') along(o, geo.strings.eaves, 0.24, 0.34)
    else icicles(o, geo.strings.eaves, 0.2)
    return along(o, geo.strings.ridges, 0.3, color === 'color' ? 0.34 : 0.28)
  }, [geo, color])
  return <BulbString at={at} color={color} fade={fade} />
}

export function Roofs() {
  const sig = useLayout((s) => (s.layout ? sigOf(s.layout.levels) : ''))
  // Roof and facade of the home (House exterior in the edit card; the style is in the floor menu too)
  const { roof: style, roofColor, facade } = useHouseLook()
  const solar = useLayout((s) => solarOf(s.layout))
  const up = useLayout((s) => s.layout?.up ?? 0)
  const sunny = useHa((s) => solar !== 'none' && producing(s.entities))
  const geos = useMemo(() => {
    const levels = (useLayout.getState().layout?.levels ?? []).filter((l) => (l.elevation ?? 0) >= 0)
    return levels.flatMap((l) => {
      const e = l.elevation ?? 0
      const geo = roofGeometry(
        l,
        levels.filter((o) => (o.elevation ?? 0) > e),
        style,
      )
      return geo ? [{ id: l.id, elevation: e, geo, panels: solarGeometry(geo, solar, up) }] : []
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, style, solar, up])
  useEffect(
    () => () => {
      for (const { geo, panels } of geos) for (const g of [geo.top, geo.trim, geo.caps, geo.gutter, panels]) g?.dispose()
    },
    [geos],
  )
  const entries = useMemo<Entry[]>(
    () =>
      geos.map((g) => {
        const flat = style === 'concrete'
        const plain = (color: string, roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness, transparent: true, side: THREE.DoubleSide })
        const base = flat ? GRAVEL : roofColor
        const dark = shade(roofColor, 0.62)
        const top = roofMaterial(style, base, snowOn)
        const trim = plain(flat ? facade : SOFFIT, 0.88)
        // Never from above: on a slope seen at a flat angle its light underside came through the tiles in single pixels
        trim.side = THREE.FrontSide
        const caps = plain(flat ? dark : shade(roofColor, 0.86), style === 'tile' ? 0.62 : 0.45, style === 'tile' ? 0 : 0.4)
        const gutter = plain(dark, 0.45, 0.4)
        // Their far side is in shade: it came through along the far edges of the roof and lined them with dark dots
        for (const m of [caps, gutter]) Object.assign(m, { side: THREE.FrontSide, shadowSide: THREE.DoubleSide })
        const stack = plain(facade, 0.9)
        const cells = newSolarMaterial(sunny)
        cells.transparent = true
        const all = [
          { m: cells, color: '#ffffff', snow: 0 },
          { m: top, color: base, snow: 0 },
          { m: trim, color: flat ? facade : SOFFIT, snow: 0 },
          { m: caps, color: `#${caps.color.getHexString()}`, snow: 0.95 },
          { m: gutter, color: dark, snow: 0.85 },
          { m: stack, color: facade, snow: 0.15 },
        ]
        return { ...g, cells, top, trim, caps, gutter, stack, all }
      }),
    [geos, style, roofColor, facade, sunny],
  )
  useEffect(
    () => () => {
      for (const e of entries) for (const { m } of e.all) m.dispose()
    },
    [entries],
  )

  const level = useLayout((s) => activeLevel(s))
  const mode = useLayout((s) => s.mode)
  const selected = useLayout((s) => Boolean(s.selection))
  const pref = useView((s) => s.roof)
  const plan = useView((s) => s.plan)
  const fps = useView((s) => s.fps)
  const lower = useView((s) => s.lowerFloors)
  const exterior = useView((s) => s.exterior)
  // The heat map and the house log are about what is under the roof
  const heat = useView((s) => s.heat !== null)
  const log = useLog((s) => s.open)
  const focus = useView((s) => s.focus)
  // A flat (apartment mode) has no roof: the roofs stay lifted and hidden, the walls are never "covered"
  const flat = useLayout((s) => isApartment(s.layout))
  const festive = useFestive()
  const e0 = level?.elevation ?? 0
  useAmbient(sunny && !flat && pref !== 'off' && mode === 'view' && !plan && (fps || (focus.kind === 'house' && !selected)), true)
  const [over, setOver] = useState(false)
  useCursor(over)
  const groups = useRef(new Map<string, THREE.Group>())
  /** How far the lid is down (null: not known yet, it starts where it belongs) */
  const lid = useRef<number | null>(null)
  const near = useRef(false)
  const snowShown = useRef<{ entries: Entry[]; snow: number } | null>(null)
  const festiveShown = useRef('')

  // A camera in the home sees the house with its roof on, also while it is lifted here (scene/CameraFeeds.tsx)
  const hidden = flat || (pref === 'off' && !exterior)
  useEffect(
    () =>
      addWhole(() => {
        const undo: (() => void)[] = []
        for (const en of entries) {
          const g = groups.current.get(en.id)
          if (!g || hidden || e0 < 0) continue
          const was = { visible: g.visible, y: g.position.y, opacity: en.top.opacity }
          g.visible = true
          g.position.y = (en.elevation - e0) * FLOOR_H
          fade(en, 1)
          undo.push(() => {
            g.visible = was.visible
            g.position.y = was.y
            fade(en, was.opacity)
          })
        }
        return () => undo.forEach((fn) => fn())
      }),
    [entries, hidden, e0],
  )

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1)
    let changing = false
    let covered = false
    // One nearness for the whole home (diagonal of the largest roof): all roofs lift and come down together
    const diag = Math.max(0, ...entries.map((en) => Math.hypot(en.geo.box.maxX - en.geo.box.minX, en.geo.box.maxZ - en.geo.box.minZ)))
    // Lifts when approaching the home: from slightly outside the home's diagonal
    const limit = Math.max(12, diag)
    const d = cameraApi.distance() ?? Infinity
    near.current = near.current ? d < limit * 1.15 : d < limit
    // Closed: in the walk; in view mode when set so, else from afar (threshold: the home's diagonal; 15% hysteresis on the
    // way back, so it does not flicker); in edit mode while the exterior is being chosen. Not above an open basement: the
    // ground lies over it
    const far = (focus.kind === 'house' && focus.sky) || (!heat && !log && (pref === 'on' || (pref === 'auto' && !plan && focus.kind === 'house' && !selected && !near.current)))
    const want = !flat && entries.length > 0 && (fps || (e0 >= 0 && (mode === 'view' ? far : exterior && !plan)))
    if (useView.getState().closed !== want) useView.setState({ closed: want })
    const tall = !fps && entries.some((en) => en.elevation > e0)
    const a0 = lid.current
    const goal = want ? 1 : 0
    // At once on the first frame and for people who asked for less motion
    const a = a0 == null || (a0 !== goal && lessMotion()) ? goal : Math.max(0, Math.min(1, a0 + (want ? 1 : -1) * dt * (tall ? 1.8 : 2.5)))
    if (a0 !== a) changing = true
    lid.current = a
    roofView.lid = a
    if (useView.getState().lidGone !== (a === 0)) useView.setState({ lidGone: a === 0 })
    const rise = !tall || a <= 0 || a >= 1 ? 0 : riseOf(a, Math.min(d, 90))
    moveLid(a, rise)
    for (const en of entries) {
      const g = groups.current.get(en.id)
      if (!g) continue
      const above = en.elevation > e0
      // Whether this floor is drawn (same rule as Scene > Levels)
      const k = fps || en.elevation === e0 || above || lower ? a : 0
      roofView.alpha[en.id] = k
      g.visible = k > 0.01
      // Roofs of the open floor and the ones below fade as they lift; those above fly off with their floor
      g.position.y = (en.elevation - e0) * FLOOR_H + (above && !fps ? rise : (1 - ease(k)) * 2.5)
      fade(en, above && !fps ? 1 : ease(k))
      if (k > 0.5) covered = true
    }
    // Festive lights shine on the wall below them and up at the soffit (or the parapet they hang on)
    const lit = festive && !flat ? ease(a) * bulbs.power.value ** 2 : 0
    if (festiveShown.current !== `${festive} ${lit.toFixed(3)}` || snowShown.current?.entries !== entries) {
      festiveShown.current = `${festive} ${lit.toFixed(3)}`
      tint.set(festive === 'cold' ? '#c9dcff' : festive === 'warm' ? '#ffb35c' : '#ffffff')
      setFestive(tint, lit * 0.62, festive === 'color')
      for (const en of entries) en.trim.emissive.copy(tint).multiplyScalar(lit * (festive === 'color' ? 0.12 : 0.2))
      changing = true
    }
    // The eaves shade the top of the walls below them: those of the top floor
    setEaves(style === 'concrete' ? 0 : ease(a), (Math.max(e0, ...entries.map((en) => en.elevation)) - e0) * FLOOR_H + 1)
    const snow = Math.round(weatherLight.snow * 200) / 200
    if (snowShown.current?.entries !== entries || snowShown.current.snow !== snow) {
      snowShown.current = { entries, snow }
      whiten(entries, snow)
      changing = true
    }
    // While the roof is down the walls are full height (the home looks closed); once it lifts, walls facing the camera are cut again
    if (covered !== roofView.covered) {
      roofView.covered = covered
      changing = true
    }
    if (changing) {
      markShadows(1)
      state.invalidate()
    }
  })

  return (
    <>
      {entries.map((en) => (
        <group
          key={en.id}
          ref={(g) => {
            if (g) groups.current.set(en.id, g)
            else groups.current.delete(en.id)
          }}
          visible={false}
        >
          <mesh
            geometry={en.geo.top}
            material={en.top}
            castShadow
            receiveShadow
            raycast={closedRay}
            userData={{ levelId: en.id }}
            onPointerDown={stop}
            onPointerMove={stop}
            onPointerOver={(e) => {
              stop(e)
              setOver(true)
            }}
            onPointerOut={() => setOver(false)}
            onClick={(e) => {
              e.stopPropagation()
              enterRoom(e, en.id)
            }}
          />
          <mesh geometry={en.geo.trim} material={en.trim} castShadow receiveShadow={style === 'concrete'} raycast={noRay} />
          <mesh geometry={en.geo.caps} material={en.caps} castShadow raycast={noRay} />
          {en.panels && <mesh geometry={en.panels} material={en.cells} castShadow receiveShadow raycast={noRay} />}
          {style !== 'concrete' && <mesh geometry={en.geo.gutter} material={en.gutter} castShadow raycast={noRay} />}
          {en.geo.chimneys.map((c) => (
            <Chimney key={c.id} c={c} en={en} />
          ))}
          {festive && <RoofLights geo={en.geo} color={festive} fade={() => en.top.opacity} />}
        </group>
      ))}
    </>
  )
}
