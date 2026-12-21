import { Billboard } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { deviceClass, domainOf, isActive, lightColor, lightLevel, num } from '@/ha/derive'
import { isSocketEntity, SOCKET_DOMAINS, socketCount } from '@/model/bindings'
import { isSashSensor, sashesOpen } from '@/model/sashes'
import { BEAM, consoleModel, hingedDoorWidth, OPENING_DOOR_H, OPENING_FULL_H, STRIP_PITCH, STRIP_WALL_Y, stripWidth, WALL_OPENING, WINDOW_BOTTOM, windowSize } from '@/model/catalog'
import { APERTURE_INSET, inRoom, roomAt, WALL_CUT_H, WALL_H, WALL_IN, WALL_INNER_H, wallRuns, HALF_WALL_H, type Side } from '@/model/geometry'
import { roofView } from '../camera'
import { activeLevel, useLayout } from '@/model/layoutStore'
import type { Room } from '@/model/types'
import { useView } from '../camera'
import { doorKey, useDoorTraffic } from '../doorTraffic'
import { markShadows } from '../frame'
import { Airflow, Glow, Mist, MusicNotes, Ripple, Spin, StripGlow, useAmbient, useEased, useLitMaterial, useWhole, Wash } from './effects'
import { C } from './palette'
import { bandGlowTexture, glowTexture, siriTexture, softRectTexture, woodGrainTexture } from './textures'
import { Sconce } from './lamps'
import { Ball, Box, Cyl, mat, ring, Shape, shape } from './primitives'
import { pane } from './surface'
import { gainOf, monitorOn, type Visual } from './visual'
import { useFilm } from './film'
import { useScreen } from './screens'

/*
 * Lights, devices, sensors, doors and windows. All built in code, all showing their state.
 * Local convention: origin at the base center on the floor, front at +z, wall items have their back at -z.
 * Exception ledStrip: its origin is the strip itself (the height comes from ItemNode).
 */

type P = { v: Visual }
const DIM = '#9aa0b8'

/* ---------- lights ---------- */

/** Wall light: an indoor sconce (kit/lamps.tsx) or a lantern, gooseneck, up/down light or bulkhead for an outside wall (Item.variant) */
export function WallLight({ v }: P) {
  return (v.opts.variant ?? 'indoor') === 'indoor' ? <Sconce v={v} /> : <OutdoorWallLight v={v} />
}

/** Outdoor wall light: a traditional, modern or farmhouse lantern, a gooseneck, an up/down sconce or a bulkhead. */
function OutdoorWallLight({ v }: P) {
  const bulb = useLitMaterial(C.white, v.on, v.color, v.level, 1.2)
  const variant = v.opts.variant ?? 'traditional'
  const frame = v.opts.body ?? '#26282c'
  const glass = pane('#dce8ed', 0.12)
  const lantern = variant === 'traditional' || variant === 'modern' || variant === 'farmhouse'
  return (
    <group position={[0, 2.0, 0]}>
      {/* Plate on the wall */}
      <Box size={[0.12, 0.23, 0.025]} position={[0, 0, -0.125]} color={frame} radius={0.008} />
      {lantern && (
        <group>
          {/* Arm, base, four corner posts and glass on three sides around the bulb */}
          <Box size={[0.045, 0.045, 0.1]} position={[0, 0.12, -0.075]} color={frame} />
          <Box size={[0.2, 0.025, 0.18]} position={[0, -0.18, 0.02]} color={frame} />
          {[-1, 1].flatMap((x) => [-1, 1].map((z) => <Box key={`${x}${z}`} size={[0.015, 0.34, 0.015]} position={[x * 0.09, -0.005, 0.02 + z * 0.08]} color={frame} />))}
          <Box size={[0.18, 0.32, 0.005]} position={[0, -0.005, 0.1]} material={glass} shadow={false} />
          {[-1, 1].map((s) => (
            <Box key={s} size={[0.005, 0.32, 0.16]} position={[s * 0.09, -0.005, 0.02]} material={glass} shadow={false} />
          ))}
          <Cyl r={0.045} h={0.06} position={[0, -0.12, 0.02]} color={frame} />
          <Ball r={0.055} position={[0, -0.015, 0.02]} material={bulb} shadow={false} />
          {/* Roof: peaked (traditional), flat (modern) or a broad cap (farmhouse) */}
          {variant === 'traditional' && <Cyl r={0.155} rTop={0.018} h={0.085} segments={4} rotation={[0, Math.PI / 4, 0]} position={[0, 0.215, 0.02]} color={frame} />}
          {variant === 'modern' && <Box size={[0.21, 0.035, 0.19]} position={[0, 0.185, 0.02]} color={frame} radius={0.005} />}
          {variant === 'farmhouse' && <Cyl r={0.125} rTop={0.05} h={0.075} position={[0, 0.205, 0]} color={frame} />}
        </group>
      )}
      {/* Gooseneck: an arm out of the wall bending down into a shade */}
      {variant === 'gooseneck' && (
        <group>
          <Cyl r={0.018} h={0.13} rotation={[Math.PI / 2, 0, 0]} position={[0, 0.16, -0.06]} color={frame} />
          <Ball r={0.025} position={[0, 0.16, 0.005]} color={frame} />
          <Cyl r={0.018} h={0.1} position={[0, 0.11, 0.005]} color={frame} />
          <Cyl r={0.12} rTop={0.04} h={0.09} position={[0, 0.025, 0.005]} color={frame} />
          <Ball r={0.048} position={[0, -0.04, 0.005]} material={bulb} shadow={false} />
        </group>
      )}
      {/* Up/down sconce: a cylinder glowing at both ends */}
      {variant === 'upDown' && (
        <group>
          <Cyl r={0.08} h={0.34} position={[0, 0, 0.015]} color={frame} />
          {[-1, 1].map((s) => (
            <Cyl key={s} r={0.065} h={0.013} position={[0, s * 0.175, 0.015]} material={bulb} shadow={false} />
          ))}
        </group>
      )}
      {/* Bulkhead: a rounded box with a glowing lens behind two bars */}
      {variant === 'bulkhead' && (
        <group>
          <Box size={[0.3, 0.21, 0.11]} position={[0, 0, -0.05]} color={frame} radius={0.025} />
          <Box size={[0.265, 0.175, 0.045]} position={[0, 0, 0.025]} material={bulb} radius={0.025} shadow={false} />
          {[-1, 1].map((s) => (
            <Box key={s} size={[0.014, 0.175, 0.014]} position={[s * 0.055, 0, 0.055]} color={frame} />
          ))}
        </group>
      )}
    </group>
  )
}

/**
 * Wall LED strip (2 m): the strip itself glows continuously, its light spreads down and up the wall (wall face at local
 * z -0.11). The line light that lights the room along the strip is in roomLights.ts.
 */
export function LedStrip({ v }: P) {
  const strip = useLitMaterial(C.steel, v.on, v.color, v.level, 2.2)
  // Length from the card (Item.len, catalog RESIZABLE); the glow on the wall reaches 10 cm past each end
  const L = v.opts.len ?? 2
  return (
    <group>
      <Box size={[L, 0.035, 0.035]} position={[0, 0, -0.06]} material={strip} shadow={false} />
      {v.on && (
        <>
          <StripGlow length={L} width={0.08} position={[0, 0, -0.05]} color={v.color} opacity={v.level * (v.night ? 0.9 : 0.45)} />
          <Wash length={L + 0.2} depth={0.7} position={[0, -0.35, -0.105]} color={v.color} opacity={v.level * (v.night ? 0.55 : 0.25)} />
          <Wash length={L + 0.2} depth={0.5} position={[0, 0.25, -0.105]} rotation={[0, 0, Math.PI]} color={v.color} opacity={v.level * (v.night ? 0.45 : 0.2)} />
        </>
      )}
    </group>
  )
}

/**
 * Utility light on the ceiling (a garage or a workshop): fluorescent tubes, an LED batten or LED shop tubes; Item.len is the
 * fixture's length (local x), Item.cover an optional frosted panel, wraparound diffuser or louvered grid.
 */
export function UtilityLight({ v }: P) {
  const length = Math.max(0.6, Math.min(2.4, v.opts.len ?? 1.2))
  const variant = v.opts.variant ?? 'fluorescent2'
  const cover = v.opts.cover ?? 'none'
  const isBatten = variant === 'ledBatten'
  const count = isBatten ? 1 : variant.endsWith('4') ? 4 : variant.endsWith('1') ? 1 : 2
  const housingColor = v.unavailable ? '#9aa0b8' : '#e8e9eb'
  const lens = useLitMaterial('#c8cbd0', v.on, v.color, v.level, variant.startsWith('led') ? 2.8 : 2.0)
  const housingWidth = isBatten ? 0.13 : count === 4 ? 0.34 : 0.24
  const tubeLength = Math.max(0.35, length - 0.14)
  // Diffuser: milky plastic when off, glowing softly when on
  const coverMaterial = useMemo(() => {
    const lit = v.on && v.level > 0
    return new THREE.MeshStandardMaterial({ color: lit ? v.color : '#eef0f2', emissive: lit ? v.color : '#000000', emissiveIntensity: lit ? v.level * 0.75 : 0, transparent: true, opacity: 0.86, roughness: 0.65, metalness: 0, side: THREE.DoubleSide })
  }, [v.on, v.level, v.color])
  useEffect(() => () => coverMaterial.dispose(), [coverMaterial])
  // Tubes spread evenly across the fixture's width
  const spacing = count === 4 ? 0.075 : 0.09
  const tubes = Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * spacing)
  const bars = Math.max(3, Math.ceil(length / 0.12))
  return (
    <group>
      {/* Metal housing against the ceiling, with its end caps */}
      <Box size={[length, 0.055, housingWidth]} position={[0, 2.555, 0]} color={housingColor} />
      {[-1, 1].map((s) => (
        <Box key={s} size={[0.045, 0.085, housingWidth]} position={[s * (length / 2 - 0.025), 2.54, 0]} color="#c5c8cc" />
      ))}
      {isBatten ? (
        // LED batten: one continuous diffuser
        <Box size={[tubeLength, 0.025, 0.095]} position={[0, 2.515, 0]} material={lens} shadow={false} />
      ) : (
        tubes.map((z, i) => (
          <group key={i}>
            <Cyl r={0.023} h={tubeLength} rotation={[0, 0, Math.PI / 2]} position={[0, 2.505, z]} material={lens} shadow={false} />
            {/* The tube's two holders */}
            {[-1, 1].map((s) => (
              <Box key={s} size={[0.045, 0.045, 0.058]} position={[(s * tubeLength) / 2, 2.51, z]} color="#858b92" />
            ))}
          </group>
        ))
      )}
      {/* Flat frosted panel */}
      {cover === 'frosted' && <Box size={[length - 0.045, 0.022, housingWidth - 0.015]} position={[0, 2.465, 0]} material={coverMaterial} shadow={false} />}
      {/* Wraparound diffuser: the underside and two side walls */}
      {cover === 'wrap' && (
        <group>
          <Box size={[length - 0.05, 0.022, housingWidth + 0.035]} position={[0, 2.445, 0]} material={coverMaterial} shadow={false} />
          {[-1, 1].map((s) => (
            <Box key={s} size={[length - 0.05, 0.075, 0.022]} position={[0, 2.49, (s * (housingWidth + 0.02)) / 2]} material={coverMaterial} shadow={false} />
          ))}
        </group>
      )}
      {/* Louvered grid: rails along the fixture (a middle one for four tubes) and crossbars */}
      {cover === 'louver' && (
        <group>
          {(count === 4 ? [-1, 0, 1] : [-1, 1]).map((s) => (
            <Box key={`rail-${s}`} size={[length - 0.045, 0.035, 0.018]} position={[0, 2.465, (s * housingWidth) / 2]} color="#d3d5d8" shadow={false} />
          ))}
          {Array.from({ length: bars }, (_, i) => -length / 2 + 0.05 + (i * (length - 0.1)) / (bars - 1)).map((x, i) => (
            <Box key={`bar-${i}`} size={[0.018, 0.035, housingWidth]} position={[x, 2.465, 0]} color="#d3d5d8" shadow={false} />
          ))}
        </group>
      )}
    </group>
  )
}

/** Downlight: small ring in the ceiling; when on, the lens glows and a faint light cone falls downward. */
export function Downlight({ v }: P) {
  const lens = useLitMaterial(C.offWhite, v.on, v.color, v.level, 2)
  const cone = useMemo(
    // The beam fades as the angle widens (light spreads) and gets stronger when narrow
    () => new THREE.MeshBasicMaterial({ color: v.color, transparent: true, opacity: 0.07 * v.level * (v.night ? 1.6 : 1) * Math.min(1.4, Math.pow(BEAM.def / (v.opts.beam ?? BEAM.def), 0.8)), depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    [v.color, v.level, v.night, v.opts.beam],
  )
  return (
    <group>
      <Cyl r={0.075} h={0.02} position={[0, 2.59, 0]} color={C.white} segments={20} shadow={false} />
      <Cyl r={0.05} h={0.012} position={[0, 2.576, 0]} material={lens} segments={20} shadow={false} />
      {/* The visible beam widens with the beam angle (Item.beam; 0.7 m base at 90°). No beam when set to omnidirectional. */}
      {v.on && v.opts.variant !== 'omni' && (
        <mesh position={[0, 1.3, 0]} material={cone} renderOrder={9}>
          <coneGeometry args={[2.5 * Math.tan(((v.opts.beam ?? BEAM.def) / 2) * 0.35 * (Math.PI / 180)), 2.5, 24, 1, true]} />
        </mesh>
      )}
    </group>
  )
}

/** Direction a wall faces out of the room (wallRuns side): the strip is pulled the opposite way, into the room. */
const OUT_SIDE: Record<Side, number> = { back: -1, front: 1, left: -1, right: 1 }
/** Distance of the strip from the inner wall face, and its height below the ceiling */
const STRIP_IN = WALL_IN + 0.035
const STRIP_Y = WALL_H - 0.08

/** Strip segments: along each wall run of the room, joined at corners (shorter at outer corners, longer at inner ones). */
function stripSegments(room: Room, rooms: Room[]) {
  return wallRuns(room, rooms).map((r) => {
    const fixed = r.line - OUT_SIDE[r.side] * STRIP_IN
    const end = (a: number, dir: number) => {
      const probe = a + dir * (STRIP_IN + 0.02)
      const inside = r.horizontal ? inRoom(room, probe, fixed) : inRoom(room, fixed, probe)
      return a + dir * (inside ? STRIP_IN : -STRIP_IN)
    }
    const a0 = end(r.a0, -1)
    const a1 = end(r.a1, 1)
    return { horizontal: r.horizontal, fixed, a0, a1, side: r.side, interior: r.interior }
  })
}

/**
 * Ceiling LED strip: runs along ALL walls of its room just below the ceiling (follows L, T and U shaped rooms too and
 * adapts by itself when the room is resized). The light that lights the room from above is in roomLights.ts (kind 2).
 * The strip on a lowered wall is hidden (outer wall facing the camera, low interior wall, plan view) so it does not float.
 * In the placement ghost and in thumbnails the room is unknown, so a len × len2 rectangle is drawn.
 */
export function CeilingStrip({ v }: P) {
  const rooms = useLayout((s) => activeLevel(s)?.rooms)
  const at = v.at
  const room = at && rooms ? roomAt(rooms, at.x, at.z) : undefined
  const segs = useMemo(() => (room && rooms ? stripSegments(room, rooms) : null), [room, rooms])
  const strip = useLitMaterial(C.offWhite, v.on, v.color, v.level, 2.4)
  const parts = useRef<(THREE.Group | null)[]>([])
  useFrame(({ camera, invalidate }) => {
    if (!segs) return
    const { plan, innerWalls } = useView.getState()
    let changed = false
    segs.forEach((g, i) => {
      const grp = parts.current[i]
      if (!grp) return
      let show = !plan
      if (show && g.interior) show = innerWalls === 'full'
      else if (show) {
        const mid = (g.a0 + g.a1) / 2
        const dx = camera.position.x - (g.horizontal ? mid : g.fixed)
        const dz = camera.position.z - (g.horizontal ? g.fixed : mid)
        const out = OUT_SIDE[g.side]
        show = ((g.horizontal ? 0 : out * dx) + (g.horizontal ? out * dz : 0)) / (Math.hypot(dx, dz) || 1) <= 0.2
      }
      if (grp.visible !== show) {
        grp.visible = show
        changed = true
      }
    })
    if (changed) invalidate()
  })
  const t = 0.035
  if (segs && at) {
    return (
      <group rotation-y={-at.rot}>
        <group position={[-at.x, 0, -at.z]}>
          {segs.map((g, i) => {
            const len = g.a1 - g.a0
            const mid = (g.a0 + g.a1) / 2
            // The wall face is 3.5 cm behind the strip; the light spreads down from there.
            const face = g.fixed + OUT_SIDE[g.side] * 0.031
            return (
              <group
                key={i}
                ref={(el) => {
                  parts.current[i] = el
                }}
              >
                <Box size={g.horizontal ? [len, t, t] : [t, t, len]} position={g.horizontal ? [mid, STRIP_Y, g.fixed] : [g.fixed, STRIP_Y, mid]} material={strip} shadow={false} />
                {v.on && (
                  <>
                    <StripGlow
                      length={len}
                      width={0.06}
                      position={g.horizontal ? [mid, STRIP_Y, g.fixed] : [g.fixed, STRIP_Y, mid]}
                      rotation={g.horizontal ? [0, 0, 0] : [0, Math.PI / 2, 0]}
                      color={v.color}
                      opacity={v.level * (v.night ? 0.85 : 0.4)}
                    />
                    <Wash
                      length={len}
                      depth={1.3}
                      position={g.horizontal ? [mid, STRIP_Y - 0.65, face] : [face, STRIP_Y - 0.65, mid]}
                      rotation={g.horizontal ? [0, 0, 0] : [0, Math.PI / 2, 0]}
                      color={v.color}
                      opacity={v.level * (v.night ? 0.5 : 0.22)}
                    />
                  </>
                )}
              </group>
            )
          })}
        </group>
      </group>
    )
  }
  const W = v.opts.len ?? 3
  const D = v.opts.len2 ?? 3
  return (
    <group>
      <Box size={[W, t, t]} position={[0, STRIP_Y, -D / 2]} material={strip} shadow={false} />
      <Box size={[W, t, t]} position={[0, STRIP_Y, D / 2]} material={strip} shadow={false} />
      <Box size={[t, t, D]} position={[-W / 2, STRIP_Y, 0]} material={strip} shadow={false} />
      <Box size={[t, t, D]} position={[W / 2, STRIP_Y, 0]} material={strip} shadow={false} />
    </group>
  )
}

/* ---------- devices ---------- */

/** Panel center height (m): above the stand base for a TV on a stand, above the floor for a wall TV. */
const TV_STAND_Y = 0.56
const TV_WALL_Y = 1.3

/**
 * Television (its unit is a separate item, kit/furniture.tsx > TvUnit). Placement from Item.variant:
 * "On a unit / table" ('stand'): on a stand, the item height (item.y) comes from the surface below;
 * "On the wall" ('wall'): wall mounted, panel center 1.3 m above the floor. Panel at local z -0.08 (close to the wall face).
 */
export function Tv({ v }: P) {
  const wall = v.opts.variant === 'wall'
  const py = wall ? TV_WALL_Y : TV_STAND_Y
  const tv = tvScreenOf(v)
  // A film plays on the screen when on (kit/film.ts); the frame freezes when paused
  const screen = useFilm(tv.on, tv.paused, mat(C.screenOff, { roughness: 0.1 }), Math.abs((v.at?.x ?? 0) * 3.1 + (v.at?.z ?? 0) * 1.7))
  const back = backlightOf(v, tv.on)
  return (
    <group>
      {wall ? (
        <Box size={[0.36, 0.26, 0.03]} position={[0, py, -0.12]} color={C.inkSoft} shadow={false} />
      ) : (
        <>
          <Box size={[0.42, 0.01, 0.2]} position={[0, 0.005, -0.05]} color={C.ink} radius={0.004} />
          <Box size={[0.09, 0.18, 0.018]} position={[0, 0.09, -0.1]} color={C.ink} radius={0.004} />
        </>
      )}
      {/* a thin panel with the electronics in a flat box behind it */}
      <Box size={[0.8, 0.34, 0.03]} position={[0, py - 0.14, -0.1]} color={C.inkSoft} radius={0.012} shadow={false} />
      <Box size={[1.42, 0.82, 0.024]} position={[0, py, -0.073]} color={C.ink} radius={0.008} />
      <Box size={[1.4, 0.788, 0.004]} position={[0, py + 0.006, -0.0605]} material={screen} shadow={false} />
      {back && <TvBacklight {...back} night={v.night} y={py} />}
    </group>
  )
}

/** Entity domains that drive the screen: media player, remote, plug. */
const TV_DOMAINS = ['media_player', 'remote', 'switch']

/**
 * Whether the screen is on and playing: on if any bound TV entity, main or related, is on (so a backlight as the main
 * entity with the TV remote as a related one still shows the screen on). With only a light bound the screen stays off
 * (the light is the backlight).
 */
function tvScreenOf(v: Visual) {
  const self = v.bound && TV_DOMAINS.includes(v.domain)
  const ents = v.related.filter((e) => TV_DOMAINS.includes(domainOf(e.entity_id)))
  if (!self && !ents.length) return { on: v.bound && v.domain !== 'light' && v.on, paused: false }
  const playing = (self && v.state === 'playing') || ents.some((e) => e.state === 'playing')
  return {
    on: (self && v.on) || ents.some(isActive),
    // Paused (and no other entity playing): the film freezes
    paused: !playing && ((self && v.state === 'paused') || ents.some((e) => e.state === 'paused')),
  }
}

/** TV backlight colors without a bound light: like Ambilight, blue on the left and purple on the right. */
const AMBI: [string, string] = ['#5d76ff', '#c07cff']

/**
 * Which entity lights the TV backlight: the first light bound to the TV (related or main), else the TV itself.
 * None when the option is explicitly "None", or unset with no light bound (same rule as bindings.ts > ledOf).
 */
function backlightOf(v: Visual, screenOn: boolean) {
  // Backlight entity picked on the card; if none is picked, the first light bound to the TV
  const picked = v.opts.ledEntity ? v.related.find((e) => e.entity_id === v.opts.ledEntity) : undefined
  const light = picked ?? v.related.find((e) => domainOf(e.entity_id) === 'light')
  const selfLight = v.domain === 'light'
  const mode = v.opts.led ?? (light || selfLight ? 'back' : 'none')
  if (mode !== 'back') return null
  if (light) {
    const c = lightColor(light)
    return { on: isActive(light), level: Math.max(0.35, lightLevel(light)) * gainOf(v), c1: c, c2: c }
  }
  if (selfLight) return { on: v.on, level: Math.max(0.35 * gainOf(v), v.level), c1: v.color, c2: v.color }
  return { on: screenOn, level: 0.9 * gainOf(v), c1: AMBI[0], c2: AMBI[1] }
}

/**
 * Soft halo on the wall behind the TV (2 cm behind the panel) and an LED strip on the panel edge.
 * The halo belongs to the TV, not the wall: even when the wall facing the camera is cut away it does not float, it glows around the TV.
 */
function TvBacklight({ on, level, c1, c2, night, y }: { on: boolean; level: number; c1: string; c2: string; night: boolean; y: number }) {
  const strip = useLitMaterial(C.steel, on, c1, level, 2.2)
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(2.5, 1.65)
    const a = new THREE.Color(c1)
    const b = new THREE.Color(c2)
    const pos = g.attributes.position
    const cols = new Float32Array(pos.count * 3)
    for (let i = 0; i < pos.count; i++) (pos.getX(i) < 0 ? a : b).toArray(cols, i * 3)
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3))
    return g
  }, [c1, c2])
  useEffect(() => () => geo.dispose(), [geo])
  const tex = useMemo(() => softRectTexture(), [])
  return (
    <group position={[0, y, -0.115]}>
      <Box size={[1.36, 0.016, 0.016]} position={[0, 0.39, 0]} material={strip} shadow={false} />
      <Box size={[1.36, 0.016, 0.016]} position={[0, -0.39, 0]} material={strip} shadow={false} />
      <Box size={[0.016, 0.76, 0.016]} position={[-0.69, 0, 0]} material={strip} shadow={false} />
      <Box size={[0.016, 0.76, 0.016]} position={[0.69, 0, 0]} material={strip} shadow={false} />
      {on && (
        <mesh geometry={geo} position={[0, 0, -0.01]} renderOrder={8}>
          <meshBasicMaterial map={tex} vertexColors transparent opacity={level * (night ? 1 : 0.55)} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} side={THREE.DoubleSide} />
        </mesh>
      )}
    </group>
  )
}

/**
 * PlayStation 5 Slim body, centered at the origin and standing upright: black center body, white covers on both sides (a
 * thin line between the upper and lower parts), light strips on both front edges (blue when on). Front at +z.
 */
function Ps5Body({ led }: { led: THREE.Material }) {
  return (
    <group>
      <Box size={[0.064, 0.355, 0.27]} color="#1c1e26" radius={0.012} />
      {[-1, 1].map((sx) => (
        <group key={sx} position={[sx * 0.04, 0, 0]}>
          <Box size={[0.016, 0.36, 0.29]} color="#f4f5f8" radius={0.008} />
          <Box size={[0.0168, 0.004, 0.292]} position={[0, 0.045, 0]} rotation={[0.12, 0, 0]} color="#2a2c34" shadow={false} />
          <Box size={[0.003, 0.33, 0.004]} position={[-sx * 0.009, 0, 0.137]} material={led} shadow={false} />
        </group>
      ))}
    </group>
  )
}

/**
 * Xbox Series S body, centered at the origin and standing upright: white box (6.5 × 27.5 × 15.1 cm), large black vent
 * circle on the side (-x), light gray perforated top, Xbox button (glows white when on) and USB on the front (+z).
 */
function XboxBody({ led }: { led: THREE.Material }) {
  return (
    <group>
      <Box size={[0.065, 0.275, 0.151]} color="#f6f7f9" radius={0.006} />
      <Cyl r={0.058} h={0.002} position={[-0.0331, 0.02, 0]} rotation={[0, 0, Math.PI / 2]} color="#17181d" segments={40} shadow={false} />
      <Box size={[0.058, 0.002, 0.142]} position={[0, 0.1376, 0]} color="#dfe1e7" shadow={false} />
      <Cyl r={0.0075} h={0.002} position={[0, 0.112, 0.0761]} rotation={[Math.PI / 2, 0, 0]} material={led} segments={20} shadow={false} />
      <Box size={[0.006, 0.011, 0.002]} position={[0, -0.112, 0.0761]} color="#2a2c34" shadow={false} />
      <Cyl r={0.0025} h={0.002} position={[0, -0.09, 0.0761]} rotation={[Math.PI / 2, 0, 0]} color="#c9ccd6" segments={10} shadow={false} />
    </group>
  )
}

/**
 * Game console: PlayStation or Xbox, vertical or horizontal. Item.variant `${brand}-${pose}` (catalog.ts > consoleModel).
 * A vertical PlayStation stands on a round chrome base; horizontally the body lies on its side (PlayStation on small feet,
 * Xbox with the vent on top). When on, the PlayStation light strip glows blue and the Xbox button white.
 */
export function Console({ v }: P) {
  const { brand, pose } = consoleModel(v.opts.variant)
  const ps = brand === 'ps5'
  const led = useLitMaterial(ps ? '#3a3f55' : '#d6d9e2', v.on, ps ? '#4d7dff' : '#ffffff', 1, 2.4)
  const Body = ps ? Ps5Body : XboxBody
  if (pose === 'v') {
    return (
      <group>
        {ps && <Cyl r={0.055} h={0.008} position={[0, 0.004, 0]} material={mat('#c9ccd4', { metalness: 0.6, roughness: 0.3 })} segments={32} />}
        <group position={[0, ps ? 0.008 + 0.18 : 0.002 + 0.1375, 0]}>
          <Body led={led} />
        </group>
      </group>
    )
  }
  // Horizontal: the vertical body turns around z. PlayStation 9.6 cm thick (small feet), Xbox 6.5 cm (vent on top).
  return (
    <group>
      {ps &&
        [-0.13, 0.13].flatMap((x) => [-0.1, 0.1].map((z) => <Cyl key={`${x}${z}`} r={0.01} h={0.006} position={[x, 0.003, z]} color="#2a2c34" segments={10} shadow={false} />))}
      <group position={[0, ps ? 0.006 + 0.048 : 0.002 + 0.0325, 0]} rotation={[0, 0, ps ? Math.PI / 2 : -Math.PI / 2]}>
        <Body led={led} />
      </group>
    </group>
  )
}

export function Monitor({ v }: P) {
  // When on, a blurry desktop: editor and browser windows, scrolling lines (kit/screens.ts)
  const screen = useScreen(monitorOn(v), 1, mat(C.screenOff, { roughness: 0.1 }), Math.abs((v.at?.x ?? 0) * 3.1 + (v.at?.z ?? 0) * 1.7))
  const alu = mat('#c9cbce', { metalness: 0.45, roughness: 0.35 })
  return (
    <group>
      <Box size={[0.24, 0.008, 0.17]} position={[0, 0.004, -0.01]} material={alu} radius={0.003} />
      <Box size={[0.045, 0.3, 0.012]} position={[0, 0.155, -0.055]} material={alu} radius={0.004} />
      <Box size={[0.3, 0.16, 0.024]} position={[0, 0.38, -0.035]} material={alu} radius={0.01} shadow={false} />
      <Box size={[0.66, 0.385, 0.018]} position={[0, 0.38, -0.014]} color={C.ink} radius={0.006} />
      <Box size={[0.645, 0.368, 0.004]} position={[0, 0.381, -0.0045]} material={screen} shadow={false} />
    </group>
  )
}

/** Wall-mounted air conditioner: the flap opens while it runs, air streams out, the light shows heating or cooling */
export function AcUnit({ v }: P) {
  const heating = v.state === 'heat' || v.attrs.hvac_action === 'heating'
  const body = mat(v.unavailable ? DIM : C.white, { roughness: 0.42 })
  const led = useLitMaterial('#d9dade', v.on, heating ? C.heat : C.cool, 1, 2)
  const flap = useRef<THREE.Group>(null)
  useFollow(
    v.on ? 1 : 0,
    (f) => {
      if (flap.current) flap.current.rotation.x = 0.25 + f * 0.85
    },
    'ac',
  )
  return (
    <group>
      <Box size={[1, 0.29, 0.2]} position={[0, 2.18, -0.04]} material={body} radius={0.045} />
      {/* front panel seam, outlet and its flap */}
      <Box size={[0.9, 0.003, 0.012]} position={[0, 2.108, 0.056]} color="#c9cacc" shadow={false} />
      <Box size={[0.84, 0.045, 0.05]} position={[0, 2.055, 0.03]} color="#3a3d43" radius={0.012} shadow={false} />
      <group ref={flap} position={[0, 2.075, 0.058]}>
        <Box size={[0.84, 0.007, 0.055]} position={[0, -0.022, 0]} rotation={[Math.PI / 2, 0, 0]} material={body} shadow={false} />
      </group>
      <Box size={[0.05, 0.008, 0.006]} position={[0.4, 2.16, 0.059]} material={led} shadow={false} />
      <Airflow active={v.on} color={heating ? C.heat : C.cool} y={2.02} />
    </group>
  )
}

/** Panel radiator: a flat ribbed front, a grille on top and a thermostat valve; warm while it heats */
export function Radiator({ v }: P) {
  const heating = v.on && (v.attrs.hvac_action === 'heating' || v.domain === 'switch' || v.attrs.hvac_action == null)
  const front = useLitMaterial(v.unavailable ? DIM : C.white, heating, '#ffb48c', 0.35, 0.45)
  const led = useLitMaterial('#c9cacc', v.bound && !v.unavailable, heating ? C.heat : '#cfe0ff', heating ? 1 : 0.3, 2)
  return (
    <group>
      <Box size={[0.94, 0.6, 0.05]} position={[0, 0.45, 0.005]} material={front} radius={0.012} />
      {Array.from({ length: 13 }, (_, i) => (
        <Box key={i} size={[0.03, 0.54, 0.008]} position={[-0.42 + i * 0.07, 0.45, 0.032]} material={front} radius={0.003} shadow={false} />
      ))}
      {Array.from({ length: 19 }, (_, i) => (
        <Box key={i} size={[0.03, 0.006, 0.07]} position={[-0.432 + i * 0.048, 0.756, -0.002]} color="#d3d4d6" shadow={false} />
      ))}
      {/* valve with its thermostat head, pipes down to the floor */}
      <Cyl r={0.009} h={0.14} position={[0.45, 0.09, 0]} color="#c9cacc" segments={12} shadow={false} />
      <Cyl r={0.009} h={0.14} position={[0.41, 0.09, 0]} color="#c9cacc" segments={12} shadow={false} />
      <Cyl r={0.024} h={0.07} position={[0.49, 0.68, 0.01]} rotation={[0, 0, Math.PI / 2]} color={C.white} segments={24} shadow={false} />
      <Cyl r={0.0245} h={0.006} position={[0.505, 0.68, 0.01]} rotation={[0, 0, Math.PI / 2]} material={led} segments={24} shadow={false} />
      {heating && <Glow position={[0, 0.5, 0.25]} color={C.heat} opacity={v.night ? 0.5 : 0.2} size={1.3} />}
    </group>
  )
}

/** Diffuser body: lower bowl and upper dome are separate lathe profiles; the seam between them (the widest point) holds the strip. */
const DIF_SEAM = 0.066
const DIF_R = 0.0905
let difGeos: { lower: THREE.LatheGeometry; upper: THREE.LatheGeometry } | null = null
function diffuserBody() {
  if (difGeos) return difGeos
  // Lower bowl: 6 cm radius at the bottom, widest at the seam (9 cm)
  const lower = [new THREE.Vector2(0, 0.008)]
  for (let i = 0; i <= 12; i++) {
    const t = i / 12
    lower.push(new THREE.Vector2(0.06 + (DIF_R - 0.06) * Math.sin((t * Math.PI) / 2), 0.008 + t * (DIF_SEAM - 0.008)))
  }
  // Upper dome: narrows like an onion into a thin neck, small lip and mist hole at the mouth
  const upper: THREE.Vector2[] = []
  for (let i = 0; i <= 22; i++) {
    const t = i / 22
    upper.push(new THREE.Vector2(0.016 + (DIF_R - 0.016) * Math.pow(Math.cos((t * Math.PI) / 2), 1.7), DIF_SEAM + t * 0.108))
  }
  upper.push(new THREE.Vector2(0.0135, 0.177), new THREE.Vector2(0.0098, 0.1765), new THREE.Vector2(0.009, 0.168), new THREE.Vector2(0, 0.166))
  difGeos = { lower: new THREE.LatheGeometry(lower, 48), upper: new THREE.LatheGeometry(upper, 48) }
  return difGeos
}
/** Position of the front buttons: on the lower bowl surface (4 cm high) and its slope there */
const DIF_BTN_Y = 0.04
const DIF_BTN_T = (DIF_BTN_Y - 0.008) / (DIF_SEAM - 0.008)
const DIF_BTN_R = 0.06 + (DIF_R - 0.06) * Math.sin((DIF_BTN_T * Math.PI) / 2)
const DIF_BTN_TILT = Math.atan(((DIF_R - 0.06) * Math.cos((DIF_BTN_T * Math.PI) / 2) * (Math.PI / 2)) / (DIF_SEAM - 0.008))

/**
 * Entity that drives the diffuser ring light (Item.led 'strip'): the one picked on the card, else the first light bound
 * to the diffuser, else the diffuser itself if it is a light. With the option on but no light, the strip stays dark.
 */
function diffuserLight(v: Visual) {
  const picked = v.opts.ledEntity ? v.related.find((e) => e.entity_id === v.opts.ledEntity) : undefined
  const light = picked ?? v.related.find((e) => domainOf(e.entity_id) === 'light')
  const selfLight = v.bound && v.domain === 'light'
  const mode = v.opts.led ?? (light || selfLight ? 'strip' : 'none')
  if (mode !== 'strip') return null
  if (light) return { on: isActive(light), level: Math.max(0.35, lightLevel(light)) * gainOf(v), color: lightColor(light) }
  if (selfLight) return { on: v.on, level: Math.max(0.35 * gainOf(v), v.level), color: v.color }
  return { on: false, level: 0, color: C.mint }
}

/**
 * Diffuser (ultrasonic, wood grain): onion shaped body, wood grain (Item.body: light wood, dark wood; plain when white),
 * a light strip at its widest point (the seam between lower bowl and upper dome), two buttons at the front, three feet,
 * mist from the narrow mouth when on.
 * Light option (Item.led 'strip', "Light: None / Ring strip" on the card): the strip glows in the light's color with a
 * soft band halo around it and a pool of light on the surface below, the mist takes on that color, and it lights the room
 * softly (roomLights.ts). Without the strip ("None") the seam is just a thin line.
 */
export function Diffuser({ v }: P) {
  const color = v.opts.body ?? '#d9a066'
  const wood = color !== '#f4f2ee'
  const shell = useMemo(() => new THREE.MeshStandardMaterial({ color: v.unavailable ? DIM : color, map: wood ? woodGrainTexture() : null, roughness: 0.38 }), [color, wood, v.unavailable])
  useEffect(() => () => shell.dispose(), [shell])
  const dark = useMemo(() => `#${new THREE.Color(color).multiplyScalar(0.62).getHexString()}`, [color])
  const g = diffuserBody()
  const led = diffuserLight(v)
  const lit = Boolean(led?.on)
  const strip = useLitMaterial('#f3efe6', lit, led?.color ?? C.mint, led?.level ?? 0, 2.4)
  const band = useMemo(() => bandGlowTexture(), [])
  const pool = useMemo(() => glowTexture(), [])
  const k = (led?.level ?? 0) * (v.night ? 1 : 0.55)
  // The mist takes on the light color but stays close to white (a saturated color looks like paint, not mist).
  const ledColor = led?.color
  const mistColor = useMemo(() => (lit && ledColor ? `#${new THREE.Color(ledColor).lerp(new THREE.Color('#ffffff'), 0.45).getHexString()}` : undefined), [lit, ledColor])
  return (
    <group>
      {[Math.PI / 2, (Math.PI * 7) / 6, (Math.PI * 11) / 6].map((a) => (
        <Cyl key={a} r={0.009} h={0.008} position={[Math.cos(a) * 0.045, 0.004, Math.sin(a) * 0.045]} color={dark} segments={12} shadow={false} />
      ))}
      <mesh geometry={g.lower} material={shell} castShadow receiveShadow />
      <mesh geometry={g.upper} material={shell} castShadow receiveShadow />
      {/* two front buttons (light, mist): tilted to the bowl's slope */}
      {[-1, 1].map((sx) => (
        <Box key={sx} size={[0.026, 0.011, 0.004]} position={[sx * 0.0145, DIF_BTN_Y, DIF_BTN_R - 0.0012]} rotation={[DIF_BTN_TILT, 0, 0]} color={dark} radius={0.002} shadow={false} />
      ))}
      {led ? (
        <>
          <mesh position={[0, DIF_SEAM, 0]} material={strip}>
            <cylinderGeometry args={[DIF_R + 0.0004, DIF_R + 0.0004, 0.005, 48, 1, true]} />
          </mesh>
          {lit && (
            <>
              <mesh position={[0, DIF_SEAM, 0]} renderOrder={10}>
                <cylinderGeometry args={[DIF_R + 0.0025, DIF_R + 0.0025, 0.035, 48, 1, true]} />
                <meshBasicMaterial map={band} color={led.color} transparent opacity={0.85 * k} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} side={THREE.DoubleSide} />
              </mesh>
              <mesh position={[0, 0.003, 0]} rotation-x={-Math.PI / 2} renderOrder={9}>
                <planeGeometry args={[0.46, 0.46]} />
                <meshBasicMaterial map={pool} color={led.color} transparent opacity={0.75 * k} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
              </mesh>
            </>
          )}
        </>
      ) : (
        <mesh position={[0, DIF_SEAM, 0]}>
          <cylinderGeometry args={[DIF_R + 0.0003, DIF_R + 0.0003, 0.0015, 48, 1, true]} />
          <meshStandardMaterial color={dark} roughness={0.6} />
        </mesh>
      )}
      <Mist active={v.on} y={0.18} color={mistColor} size={0.55} />
    </group>
  )
}

const fanSpeed = (v: Visual) => (v.on ? 6 + (Number(v.attrs.percentage ?? 60) / 100) * 14 : 0)

/** Fan head: motor, blades (spinning when on), a wire guard. Front at +z. */
function FanHead({ speed, scale = 1 }: { speed: number; scale?: number }) {
  return (
    <group scale={scale}>
      <Cyl r={0.055} rTop={0.045} h={0.13} position={[0, 0, -0.01]} rotation={[Math.PI / 2, 0, 0]} color={C.white} segments={32} />
      <Spin speed={speed}>
        {[0, 1, 2, 3, 4].map((i) => (
          <group key={i} rotation-z={(i * 2 * Math.PI) / 5}>
            <Box size={[0.11, 0.24, 0.006]} position={[0.02, 0.17, 0.08]} rotation={[0, 0.42, -0.12]} color="#d4d6d9" radius={0.003} shadow={false} />
          </group>
        ))}
        <Cyl r={0.05} h={0.05} position={[0, 0, 0.09]} rotation={[Math.PI / 2, 0, 0]} color={C.white} segments={32} shadow={false} />
      </Spin>
      <Shape g={ring(0.33, 0.008, 56)} position={[0, 0, 0.08]} color={C.ink} />
      {[0.12, 0.2, 0.27].map((r) => (
        <Shape key={r} g={ring(r, 0.0025, 48, 5)} position={[0, 0, 0.135]} color={C.ink} shadow={false} />
      ))}
      {Array.from({ length: 8 }, (_, i) => (
        <group key={i} rotation-z={(i / 8) * Math.PI}>
          <Box size={[0.004, 0.62, 0.004]} position={[0, 0, 0.133]} color={C.ink} shadow={false} />
        </group>
      ))}
    </group>
  )
}

export function Fan({ v }: P) {
  return (
    <group>
      <Cyl r={0.2} h={0.04} position={[0, 0.02, 0]} color={C.ink} />
      <Cyl r={0.025} h={1.05} position={[0, 0.55, 0]} color={C.ink} />
      <group position={[0, 1.15, 0.05]}>
        <FanHead speed={fanSpeed(v)} />
      </group>
    </group>
  )
}

/** Wall fan: mount near the ceiling, head tilted slightly down. */
export function WallFan({ v }: P) {
  return (
    <group>
      <Box size={[0.12, 0.16, 0.03]} position={[0, 2.15, -0.135]} color={C.white} radius={0.01} />
      <Box size={[0.04, 0.04, 0.14]} position={[0, 2.15, -0.06]} color={C.white} />
      <group position={[0, 2.08, 0.04]} rotation={[0.35, 0, 0]}>
        <FanHead speed={fanSpeed(v)} scale={0.62} />
      </group>
    </group>
  )
}

/** Desk fan: round base, short neck, small head. */
export function DeskFan({ v }: P) {
  return (
    <group>
      <Cyl r={0.085} h={0.02} position={[0, 0.01, 0]} color={C.white} segments={24} />
      <Cyl r={0.012} h={0.14} position={[0, 0.09, 0]} color={C.white} segments={10} />
      <group position={[0, 0.24, 0.01]}>
        <FanHead speed={fanSpeed(v)} scale={0.36} />
      </group>
    </group>
  )
}

/**
 * Ceiling fan motor: the main entity if it is a fan or switch, otherwise (main entity is a light) the first bound fan or
 * switch. Spin speed (rad/s) follows the fan percentage; medium speed for a switch or a fan without percentage.
 */
function ceilingFanSpeed(v: Visual) {
  const own = v.domain === 'fan' || v.domain === 'switch'
  const e = own ? undefined : v.related.find((x) => ['fan', 'switch'].includes(domainOf(x.entity_id)))
  const on = own ? v.on : Boolean(e && isActive(e))
  if (!on) return 0
  const pct = Number((own ? v.attrs.percentage : e?.attributes.percentage) ?? 60)
  return 1.6 + (Math.min(100, Math.max(0, pct)) / 100) * 7
}

/** Ceiling fan light kit (Item.led 'under'): the one picked on the card, else the first bound light, else the main entity if it is a light. */
function ceilingFanLight(v: Visual) {
  const picked = v.opts.ledEntity ? v.related.find((e) => e.entity_id === v.opts.ledEntity) : undefined
  const light = picked ?? v.related.find((e) => domainOf(e.entity_id) === 'light')
  const selfLight = v.bound && v.domain === 'light'
  const mode = v.opts.led ?? (light || selfLight ? 'under' : 'none')
  if (mode !== 'under') return null
  if (light) return { on: isActive(light), level: Math.max(0.35, lightLevel(light)) * gainOf(v), color: lightColor(light) }
  if (selfLight) return { on: v.on, level: Math.max(0.35 * gainOf(v), v.level), color: v.color }
  return { on: false, level: 0, color: '#ffd29a' }
}

const WOOD_BLADES = ['#c9a27a', '#7a5236']

/**
 * Ceiling fan: canopy, downrod, motor housing, 3-5 blades (Item.variant; diameter Item.len, 0.8-1.6 m); when on the
 * blades spin with a translucent motion blur disc below them. With a light kit (Item.led 'under') the opal bowl under the
 * motor glows in the light's color and lights the room like a chandelier (roomLights.ts).
 */
export function CeilingFan({ v }: P) {
  const R = (v.opts.len ?? 1.3) / 2
  const n = Math.min(5, Math.max(3, Number(v.opts.variant) || 3))
  const bladeColor = v.opts.top ?? '#c9a27a'
  const body = v.unavailable ? DIM : (v.opts.body ?? '#f4f4f6')
  const speed = ceilingFanSpeed(v)
  const led = ceilingFanLight(v)
  const bowl = useLitMaterial('#f6f3ec', Boolean(led?.on), led?.color ?? '#ffd29a', led?.level ?? 0, 1.4)
  const wood = WOOD_BLADES.includes(bladeColor)
  const blade = useMemo(() => new THREE.MeshStandardMaterial({ color: bladeColor, map: wood ? woodGrainTexture() : null, roughness: 0.55 }), [bladeColor, wood])
  useEffect(() => () => blade.dispose(), [blade])
  const len = R - 0.2
  const y = 2.27
  return (
    <group>
      <Cyl r={0.06} rTop={0.08} h={0.05} position={[0, WALL_H - 0.025, 0]} color={body} shadow={false} />
      <Cyl r={0.013} h={0.18} position={[0, 2.48, 0]} color={body} shadow={false} />
      <Cyl r={0.15} rTop={0.12} h={0.11} position={[0, 2.335, 0]} color={body} />
      <Cyl r={0.12} rTop={0.15} h={0.05} position={[0, 2.255, 0]} color={body} />
      <Spin speed={speed} axis="y">
        {Array.from({ length: n }, (_, i) => (
          <group key={i} rotation-y={(i * Math.PI * 2) / n}>
            <Box size={[0.17, 0.012, 0.03]} position={[0.17, y + 0.004, 0]} color={C.steel} shadow={false} />
            <Box size={[len, 0.012, 0.14]} position={[0.2 + len / 2, y, 0]} rotation-x={0.12} material={blade} />
          </group>
        ))}
      </Spin>
      {speed > 0 && (
        <mesh position-y={y - 0.012} rotation-x={-Math.PI / 2} renderOrder={5} userData={{ selectionAid: true }} raycast={() => null}>
          <ringGeometry args={[0.16, R, 48]} />
          <meshBasicMaterial color={bladeColor} transparent opacity={Math.min(0.22, speed * 0.025)} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      )}
      {led ? (
        <>
          <Cyl r={0.135} h={0.012} position={[0, 2.226, 0]} color={body} shadow={false} />
          <Ball r={0.13} position={[0, 2.215, 0]} scale={[1, 0.5, 1]} material={bowl} shadow={false} />
        </>
      ) : (
        <Ball r={0.06} position={[0, 2.226, 0]} scale={[1, 0.6, 1]} color={body} shadow={false} />
      )}
    </group>
  )
}

/** HomePod bodies (lathe profiles), built once per model. */
const podGeo = new Map<string, THREE.LatheGeometry>()
function podBody(mini: boolean) {
  const key = mini ? 'mini' : 'full'
  let g = podGeo.get(key)
  if (g) return g
  const pts: THREE.Vector2[] = [new THREE.Vector2(0, 0)]
  if (mini) {
    // 9.8 cm diameter, 8.4 cm tall: a squashed sphere cut flat at the top and bottom.
    const a = 0.049
    const b = 0.055
    const c = 0.042
    const t0 = Math.asin(c / b)
    for (let i = 0; i <= 24; i++) {
      const t = -t0 + (2 * t0 * i) / 24
      pts.push(new THREE.Vector2(a * Math.cos(t), c + b * Math.sin(t)))
    }
    pts.push(new THREE.Vector2(0, 2 * c))
  } else {
    // 14.2 cm diameter, 16.8 cm tall: a cylinder with soft edges and a small recessed base.
    const R = 0.071
    const y0 = 0.006
    const y1 = 0.168
    const rb = 0.03
    const rt = 0.024
    pts.push(new THREE.Vector2(0.04, 0))
    for (let i = 0; i <= 8; i++) {
      const t = -Math.PI / 2 + ((Math.PI / 2) * i) / 8
      pts.push(new THREE.Vector2(R - rb + rb * Math.cos(t), y0 + rb + rb * Math.sin(t)))
    }
    for (let i = 0; i <= 8; i++) {
      const t = ((Math.PI / 2) * i) / 8
      pts.push(new THREE.Vector2(R - rt + rt * Math.cos(t), y1 - rt + rt * Math.sin(t)))
    }
    pts.push(new THREE.Vector2(0, y1))
  }
  g = new THREE.LatheGeometry(pts, 48)
  podGeo.set(key, g)
  return g
}

/** Whether a color is light (on light top glass the colored wave uses normal blending instead of additive, else it washes out to white). */
const isLightHex = (hex: string) => {
  const n = parseInt(hex.replace('#', ''), 16)
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 150
}

/**
 * HomePod (Item.variant: mini or full) and its colors (Item.body). Fabric covered body with a touch glass surface on top.
 * While playing (media_player "playing") music notes rise from it (effects.tsx > MusicNotes; not when muted), two colored
 * waves spin in opposite directions on the surface and pulse with the volume; + and - signs appear. When paused the wave
 * stays faintly; off/idle the surface is dark.
 */
export function HomePod({ v }: P) {
  const mini = (v.opts.variant ?? 'mini') === 'mini'
  const color = v.opts.body ?? '#efeeea'
  const light = isLightHex(color)
  const playing = v.state === 'playing'
  const paused = v.state === 'paused'
  const muted = v.attrs.is_volume_muted === true
  const vol = Math.min(1, Math.max(0, Number(v.attrs.volume_level ?? 0.5)))
  const H = mini ? 0.084 : 0.168
  const rGlass = mini ? 0.027 : 0.043
  const level = playing ? (muted ? 0.4 : 0.6 + vol * 0.4) : paused ? 0.3 : 0
  const texA = useMemo(() => siriTexture(0), [])
  const texB = useMemo(() => siriTexture(1), [])
  const a = useRef<THREE.Mesh>(null)
  const b = useRef<THREE.Mesh>(null)
  const wave = useRef<THREE.Group>(null)
  const invalidate = useThree((s) => s.invalidate)
  useAmbient(playing)
  useEffect(() => invalidate(), [level, invalidate])
  useFrame(({ clock }) => {
    if (!playing || !a.current || !b.current || !wave.current) return
    const t = clock.elapsedTime
    a.current.rotation.z = t * 0.7
    b.current.rotation.z = -t * 1.05
    const amp = muted ? 0.015 : 0.03 + vol * 0.07
    wave.current.scale.setScalar(1 + amp * Math.sin(t * 2.3) + amp * 0.6 * Math.sin(t * 3.9 + 1.3))
  })
  const blend = light ? THREE.NormalBlending : THREE.AdditiveBlending
  // The top glass follows the body color, a bit darker and glossy (frosted white on white, black on midnight, blue on blue).
  const glassHex = useMemo(() => `#${new THREE.Color(color).multiplyScalar(light ? 0.86 : 0.6).getHexString()}`, [color, light])
  const glass = mat(v.unavailable ? DIM : glassHex, { roughness: 0.2 })
  return (
    <group>
      <mesh geometry={podBody(mini)} material={mat(v.unavailable ? DIM : color, { roughness: 0.95 })} castShadow receiveShadow />
      <MusicNotes active={playing && !muted} y={H + 0.05} size={mini ? 0.12 : 0.14} speed={0.8 + vol * 0.5} />
      <group position={[0, H + 0.0006, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <mesh material={glass} receiveShadow>
          <circleGeometry args={[rGlass, 40]} />
        </mesh>
        {level > 0 && (
          <group ref={wave} position={[0, 0, 0.0004]}>
            <mesh ref={a} renderOrder={11} userData={{ selectionAid: true }}>
              <circleGeometry args={[rGlass * 0.94, 40]} />
              <meshBasicMaterial map={texA} transparent opacity={level} depthWrite={false} blending={blend} toneMapped={false} />
            </mesh>
            <mesh ref={b} position={[0, 0, 0.0003]} renderOrder={12} userData={{ selectionAid: true }}>
              <circleGeometry args={[rGlass * 0.8, 40]} />
              <meshBasicMaterial map={texB} transparent opacity={level * 0.75} depthWrite={false} blending={blend} toneMapped={false} />
            </mesh>
          </group>
        )}
        {playing &&
          [-1, 1].map((side) => (
            <group key={side} position={[0, side * rGlass * 0.72, 0.0009]}>
              <mesh renderOrder={13} userData={{ selectionAid: true }}>
                <planeGeometry args={[rGlass * 0.22, rGlass * 0.05]} />
                <meshBasicMaterial color={light ? '#8a8b92' : '#e8e8ee'} toneMapped={false} />
              </mesh>
              {side > 0 && (
                <mesh renderOrder={13} userData={{ selectionAid: true }}>
                  <planeGeometry args={[rGlass * 0.05, rGlass * 0.22]} />
                  <meshBasicMaterial color={light ? '#8a8b92' : '#e8e8ee'} toneMapped={false} />
                </mesh>
              )}
            </group>
          ))}
      </group>
    </group>
  )
}

/** Smart plug in its socket; a ring of light while on */
export function Plug({ v }: P) {
  const led = useLitMaterial('#c9cacc', v.on, C.ok, 1, 2.2)
  return (
    <group>
      <Box size={[0.13, 0.13, 0.012]} position={[0, 0.32, -0.054]} color={C.white} radius={0.005} />
      <Cyl r={0.044} rTop={0.04} h={0.055} position={[0, 0.32, -0.022]} rotation={[Math.PI / 2, 0, 0]} color={C.white} segments={40} />
      <Shape g={ring(0.036, 0.003, 44)} position={[0, 0.32, 0.006]} material={led} shadow={false} />
      {v.on && <Glow position={[0, 0.32, 0.03]} color={C.ok} opacity={v.night ? 0.6 : 0.25} size={0.22} />}
    </group>
  )
}

/** Power strip cable: leaves the right end and curls backward (same for every strip, built once). */
let cableGeo: THREE.TubeGeometry | null = null
function stripCable() {
  cableGeo ??= new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.02, 0), new THREE.Vector3(0.06, 0.007, -0.01), new THREE.Vector3(0.12, 0.006, -0.08), new THREE.Vector3(0.14, 0.006, -0.22)]),
    16,
    0.0045,
    6,
  )
  return cableGeo
}

/**
 * Power strip (2-5 sockets, Item.variant): horizontal body, grounded sockets on top, lit master switch on the right, cable
 * going back. A small LED next to each socket: switch bindings map to socket 1, 2, ... in order (bindings.ts > socketLabel);
 * with a single switch bound all follow it, with none bound they follow the item state.
 */
export function PowerStrip({ v }: P) {
  const n = socketCount(v.opts)
  const W = stripWidth(n)
  const outs: boolean[] = []
  if (v.bound && SOCKET_DOMAINS.includes(v.domain)) outs.push(v.on)
  for (const e of v.related) if (isSocketEntity(e.entity_id)) outs.push(isActive(e))
  const socketOn = (i: number) => (outs.length === 0 ? v.on : outs.length === 1 ? outs[0] : Boolean(outs[i]))
  const anyOn = Array.from({ length: n }, (_, i) => socketOn(i)).some(Boolean)
  const ledOn = useLitMaterial('#8d93ae', true, C.ok, 1, 2.5)
  const ledOff = useLitMaterial('#8d93ae', false, C.ok)
  const rocker = useLitMaterial('#e3e5ef', anyOn, '#ff6a4a', 1, 1.4)
  const H = 0.042
  const x0 = -W / 2 + 0.02 + STRIP_PITCH / 2
  // On the wall (Item.mount 'wall'): body vertical, sockets face forward (+z), back on the wall (local z -0.04), center at
  // STRIP_WALL_Y above the floor (+ Item.y offset); the cable drops from the bottom right. Same parts as lying flat, turned 90° on x.
  const wall = v.opts.mount === 'wall'
  const off = wall ? (v.at?.y ?? 0) : 0
  const body = (
    <>
      <Box size={[W, H, 0.075]} position={[0, H / 2, 0]} color={C.white} radius={0.012} />
      {Array.from({ length: n }, (_, i) => (
        <group key={i} position={[x0 + i * STRIP_PITCH, H, 0]}>
          <Cyl r={0.024} h={0.004} position={[0, 0.001, -0.004]} color="#e6e8f2" segments={20} shadow={false} />
          <Cyl r={0.0045} h={0.003} position={[-0.0095, 0.002, -0.004]} color={C.ink} segments={8} shadow={false} />
          <Cyl r={0.0045} h={0.003} position={[0.0095, 0.002, -0.004]} color={C.ink} segments={8} shadow={false} />
          <Box size={[0.008, 0.002, 0.004]} position={[0, 0.003, -0.026]} color={C.steel} shadow={false} />
          <Box size={[0.008, 0.002, 0.004]} position={[0, 0.003, 0.018]} color={C.steel} shadow={false} />
          <Box size={[0.008, 0.003, 0.006]} position={[0.026, 0.002, 0.028]} material={socketOn(i) ? ledOn : ledOff} shadow={false} />
        </group>
      ))}
      <Box size={[0.032, 0.014, 0.042]} position={[W / 2 - 0.032, H + 0.006, 0]} material={rocker} radius={0.004} shadow={false} />
      {anyOn && v.night && <Glow position={[W / 2 - 0.032, H + 0.04, 0]} color="#ff6a4a" opacity={0.5} size={0.16} />}
    </>
  )
  if (wall) {
    const top = STRIP_WALL_Y - 0.03
    const len = top + off
    return (
      <group>
        <group position={[0, STRIP_WALL_Y, -0.04]} rotation-x={Math.PI / 2}>
          {body}
        </group>
        <Cyl r={0.0045} h={len} position={[W / 2 - 0.015, top - len / 2, -0.03]} color={C.white} segments={8} />
      </group>
    )
  }
  return (
    <group>
      {body}
      <mesh geometry={stripCable()} position={[W / 2, 0, 0]} castShadow>
        <meshStandardMaterial color={C.white} roughness={0.6} />
      </mesh>
    </group>
  )
}

/** Glass touch switch: a line of light, warm while on */
export function WallSwitch({ v }: P) {
  const led = useLitMaterial('#9da3ad', v.on, C.sun, 1, 2.2)
  return (
    <group>
      <Box size={[0.088, 0.088, 0.012]} position={[0, 1.2, -0.063]} material={mat(C.white, { roughness: 0.12 })} radius={0.006} />
      <Box size={[0.036, 0.004, 0.003]} position={[0, 1.18, -0.0565]} material={led} shadow={false} />
      {v.on && v.night && <Glow position={[0, 1.18, -0.04]} color={C.sun} opacity={0.4} size={0.14} />}
    </group>
  )
}

const DOCK = new THREE.Vector3(0, 0, 0.22)

/** Robot vacuum and its dock: roams while it cleans (round body, bumper, laser turret, a light), returns and docks otherwise */
export function RobotVacuum({ v }: P) {
  const body = useRef<THREE.Group>(null)
  const brush = useRef<THREE.Group>(null)
  const invalidate = useThree((s) => s.invalidate)
  const led = useLitMaterial('#c9cacc', v.bound && !v.unavailable, v.state === 'error' ? C.alarm : v.on ? C.ok : '#cfe0ff', v.on ? 1 : 0.35, 2.2)
  useAmbient(v.on)
  useEffect(() => invalidate(), [v.on, invalidate])
  useFrame((state) => {
    const g = body.current
    if (!g) return
    if (v.on) {
      const t = state.clock.elapsedTime * 0.5
      g.position.set(Math.sin(t) * 0.8, 0, Math.cos(t * 0.7) * 0.6 + 0.6)
      g.rotation.y = t
      if (brush.current) brush.current.rotation.y = -t * 18
      markShadows(1)
    } else if (g.position.distanceToSquared(DOCK) > 1e-5) {
      // Returning to the dock: request frames until it arrives.
      g.position.lerp(DOCK, 0.1)
      markShadows(1)
      state.invalidate()
    }
  })
  return (
    <group>
      <Box size={[0.3, 0.34, 0.13]} position={[0, 0.17, -0.06]} color={C.white} radius={0.03} />
      <Box size={[0.24, 0.1, 0.02]} position={[0, 0.075, 0.0]} color={C.ink} radius={0.008} shadow={false} />
      <Box size={[0.3, 0.012, 0.2]} position={[0, 0.006, 0.06]} color={C.ink} radius={0.005} />
      <group ref={body} position={[0, 0, 0.22]}>
        <Cyl r={0.172} h={0.045} position={[0, 0.04, 0]} color={C.ink} segments={48} />
        <Cyl r={0.17} rTop={0.166} h={0.028} position={[0, 0.074, 0]} color={C.white} segments={48} />
        <Cyl r={0.045} h={0.022} position={[0, 0.098, -0.03]} color={C.ink} segments={32} />
        <Cyl r={0.046} h={0.004} position={[0, 0.111, -0.03]} color={C.white} segments={32} shadow={false} />
        <Box size={[0.05, 0.003, 0.012]} position={[0, 0.0895, 0.09]} material={led} radius={0.001} shadow={false} />
        <group ref={brush} position={[0.12, 0.012, 0.11]}>
          {[0, 1, 2].map((i) => (
            <group key={i} rotation-y={(i * 2 * Math.PI) / 3}>
              <Box size={[0.07, 0.003, 0.006]} position={[0.035, 0, 0]} color="#8f9299" shadow={false} />
            </group>
          ))}
        </group>
      </group>
    </group>
  )
}

/** Battery and bolt shapes (charging badge): horizontal battery frame, its tip, three filled bars, a bolt. Built once. */
let chargeGeos: { frame: THREE.ShapeGeometry; bars: THREE.ShapeGeometry; bolt: THREE.ShapeGeometry } | null = null
function chargeGeometries() {
  if (chargeGeos) return chargeGeos
  const rect = (x0: number, y0: number, x1: number, y1: number) => new THREE.Shape().moveTo(x0, y0).lineTo(x1, y0).lineTo(x1, y1).lineTo(x0, y1).closePath()
  const outer = rect(-0.5, -0.28, 0.5, 0.28)
  outer.holes.push(rect(-0.43, -0.21, 0.43, 0.21))
  const bars = [0, 1, 2].map((i) => rect(-0.38 + i * 0.27, -0.16, -0.38 + i * 0.27 + 0.22, 0.16))
  const bolt = new THREE.Shape().moveTo(0.07, 0.34).lineTo(-0.16, -0.03).lineTo(-0.01, -0.03).lineTo(-0.08, -0.34).lineTo(0.16, 0.05).lineTo(0.01, 0.05).closePath()
  chargeGeos = { frame: new THREE.ShapeGeometry([outer, rect(0.5, -0.11, 0.58, 0.11)]), bars: new THREE.ShapeGeometry(bars), bolt: new THREE.ShapeGeometry(bolt) }
  return chargeGeos
}

/**
 * Charging badge: a green battery with filled bars and a white bolt above the item, facing the camera. Static (requests
 * no frames), excluded from the selection box.
 */
function ChargeBadge({ y }: { y: number }) {
  const g = chargeGeometries()
  return (
    <Billboard position={[0, y, 0]}>
      <group scale={0.17}>
        <mesh geometry={g.frame} renderOrder={12} userData={{ selectionAid: true }}>
          <meshBasicMaterial color="#2fbf71" toneMapped={false} />
        </mesh>
        <mesh geometry={g.bars} position-z={0.001} renderOrder={12} userData={{ selectionAid: true }}>
          <meshBasicMaterial color="#2fbf71" toneMapped={false} />
        </mesh>
        <mesh geometry={g.bolt} position-z={0.002} renderOrder={13} userData={{ selectionAid: true }}>
          <meshBasicMaterial color="#ffffff" toneMapped={false} />
        </mesh>
      </group>
    </Billboard>
  )
}

/**
 * Cordless stick vacuum on its floor dock (typically bound to the charger plug): base plate, post against the wall, hanger
 * on top; the vacuum hangs on it: floor head and brush, tube (Item.body color), clear dust bin and cyclone, motor head,
 * handle, battery. While charging (bound plug on, or the vacuum docked and charging) the hanger light is blue. While the
 * vacuum entity is cleaning, the vacuum is not shown on the dock. Back at -z (wall).
 */
export function StickVacuum({ v }: P) {
  const color = v.opts.body ?? '#c8323c'
  const vacState = v.domain === 'vacuum' ? v.state : (v.related.find((e) => domainOf(e.entity_id) === 'vacuum')?.state ?? '')
  const away = vacState === 'cleaning' || vacState === 'returning'
  const plug = v.domain === 'switch' ? v.on : v.related.some((e) => domainOf(e.entity_id) === 'switch' && isActive(e))
  const charging = !away && (plug || vacState === 'docked' || vacState === 'charging')
  const led = useLitMaterial('#5a5f70', charging, '#3d8bff', 1, 2.6)
  const dock = '#3a3d47'
  const dark = '#24262d'
  const nickel = '#b8bcc8'
  const bin = mat('#dbe4f0', { roughness: 0.08, opacity: 0.5 })
  return (
    <group>
      {/* dock */}
      <Box size={[0.26, 0.018, 0.24]} position={[0, 0.009, 0]} color={dock} radius={0.008} />
      <Box size={[0.06, 1.12, 0.035]} position={[0, 0.56, -0.115]} color={dock} radius={0.01} />
      <Box size={[0.11, 0.05, 0.09]} position={[0, 1.09, -0.075]} color={dock} radius={0.012} />
      <Cyl r={0.02} h={0.09} position={[0.055, 0.72, -0.1]} color={dark} segments={16} />
      <Ball r={0.0065} position={[0, 1.1, -0.029]} material={led} shadow={false} />
      {charging && <ChargeBadge y={1.32} />}
      {!away && (
        <group position={[0, 0, -0.01]}>
          {/* floor head and brush */}
          <Box size={[0.25, 0.045, 0.1]} position={[0, 0.042, 0.04]} color={dark} radius={0.018} />
          <Cyl r={0.024} h={0.23} position={[0, 0.036, 0.086]} rotation={[0, 0, Math.PI / 2]} color={color} segments={16} />
          <Box size={[0.05, 0.05, 0.05]} position={[0, 0.085, 0.0]} color={nickel} radius={0.012} />
          {/* tube */}
          <Cyl r={0.016} h={0.7} position={[0, 0.46, -0.012]} color={color} segments={16} />
          {/* bin, cyclone, motor */}
          <Cyl r={0.05} h={0.2} position={[0, 0.91, 0.01]} material={bin} segments={28} shadow={false} />
          <Cyl r={0.028} h={0.19} position={[0, 0.91, 0.01]} color={nickel} segments={20} />
          <Cyl r={0.044} h={0.09} position={[0, 1.055, 0.01]} color={nickel} segments={28} />
          <Cyl r={0.03} h={0.022} position={[0, 1.11, 0.01]} color={color} segments={24} />
          {/* handle and battery */}
          <Box size={[0.032, 0.17, 0.035]} position={[0, 0.99, -0.07]} rotation={[-0.25, 0, 0]} color={dark} radius={0.01} />
          <Box size={[0.055, 0.085, 0.05]} position={[0, 0.87, -0.065]} color={dark} radius={0.012} />
        </group>
      )}
    </group>
  )
}

/** Alarm panel: a black glass keypad on the wall; the ring shows the state (green disarmed, red armed, amber in between) */
export function AlarmPanel({ v }: P) {
  const color = v.state === 'disarmed' ? C.ok : v.state === 'triggered' ? C.alarm : v.state.startsWith('armed') ? C.alarm : C.warn
  const live = v.bound && !v.unavailable
  const light = useLitMaterial('#5a5d64', live, color, 0.8, 1.8)
  const key = useLitMaterial('#3b3e46', live, '#e9ecf5', 0.4, 0.5)
  const triggered = v.state === 'triggered'
  const halo = useRef<THREE.Group>(null)
  useAmbient(triggered)
  useFrame(({ clock }) => {
    if (triggered && halo.current) halo.current.scale.setScalar(0.8 + 0.3 * Math.sin(clock.elapsedTime * 6))
  })
  return (
    <group>
      <Box size={[0.2, 0.28, 0.016]} position={[0, 1.45, -0.066]} color={C.white} radius={0.008} />
      <Box size={[0.188, 0.268, 0.004]} position={[0, 1.45, -0.0565]} material={mat('#101116', { roughness: 0.08 })} radius={0.002} shadow={false} />
      <Shape g={ring(0.034, 0.0035, 44)} position={[0, 1.52, -0.054]} material={light} shadow={false} />
      <Box size={[0.016, 0.014, 0.002]} position={[0, 1.516, -0.054]} material={light} radius={0.001} shadow={false} />
      <Shape g={ring(0.0055, 0.0015, 20, 6)} position={[0, 1.525, -0.054]} material={light} shadow={false} />
      {[0, 1, 2, 3].map((r) =>
        [0, 1, 2].map((c) => <Cyl key={`${r}${c}`} r={0.006} h={0.002} position={[-0.045 + c * 0.045, 1.455 - r * 0.034, -0.054]} rotation={[Math.PI / 2, 0, 0]} material={key} segments={16} shadow={false} />),
      )}
      {triggered && (
        <group ref={halo} position={[0, 1.5, 0.1]}>
          <Glow position={[0, 0, 0]} color={C.alarm} opacity={0.8} size={0.9} />
        </group>
      )}
    </group>
  )
}

/* ---------- sensors ---------- */

export function MotionSensor({ v }: P) {
  const lens = useLitMaterial('#e4e6ea', v.on, C.cool, 0.7, 1.6)
  return (
    <group>
      <Box size={[0.062, 0.09, 0.035]} position={[0, 2.25, -0.065]} color={C.white} radius={0.014} />
      <Ball r={0.024} detail={3} position={[0, 2.238, -0.05]} scale={[1, 1.15, 0.8]} material={lens} shadow={false} />
      <Ripple active={v.on} color={C.cool} at={[0, 0.03, 1.1]} />
    </group>
  )
}

export function TempSensor({ v }: P) {
  const screen = useLitMaterial('#d9dcd8', v.bound && !v.unavailable, '#dfe7ea', 0.3, 0.4)
  return (
    <group>
      <Cyl r={0.045} h={0.014} position={[0, 1.4, -0.068]} rotation={[Math.PI / 2, 0, 0]} color={C.white} segments={40} />
      <Cyl r={0.036} h={0.003} position={[0, 1.4, -0.0605]} rotation={[Math.PI / 2, 0, 0]} material={screen} segments={36} shadow={false} />
      {/* digits on the display */}
      {[-0.014, 0.002].map((x) => (
        <Box key={x} size={[0.009, 0.018, 0.001]} position={[x, 1.402, -0.0585]} color={C.ink} shadow={false} />
      ))}
      <Ball r={0.0022} position={[0.014, 1.41, -0.0585]} color={C.ink} shadow={false} />
    </group>
  )
}

export function VibrationSensor({ v }: P) {
  const g = useRef<THREE.Group>(null)
  useAmbient(v.on)
  useFrame(({ clock }) => {
    if (g.current) g.current.rotation.z = v.on ? Math.sin(clock.elapsedTime * 40) * 0.12 : 0
  })
  return (
    <group ref={g}>
      <Cyl r={0.04} h={0.02} position={[0, 0.01, 0]} color={C.white} />
      <Ball r={0.008} position={[0, 0.025, 0]} color={v.on ? C.warn : C.steel} shadow={false} />
    </group>
  )
}

/* ---------- doors and windows: they sit inside the wall, the wall opens for them ---------- */

/*
 * Local layout (APERTURE_INSET = 0.21): the item origin is in front of the inner wall face;
 * the room edge (border between two rooms) is at z = -0.21; the wall is centered on it: -0.26..-0.16 (inner face -0.16).
 * The frame sits on the border and covers the wall from both sides.
 */
const EDGE_Z = -APERTURE_INSET
const FULL_H = 2.23
const _p = new THREE.Vector3()
const _d = new THREE.Vector3()

/** How tall the wall around a door/window is: low for interior walls and in plan view, cut on outer walls facing the camera. */
function useWallHeight(ref: React.RefObject<THREE.Group | null>, interior: boolean, apply: (h: number) => void) {
  const h = useRef(FULL_H)
  const invalidate = useThree((s) => s.invalidate)
  const innerFull = useView((s) => s.innerWalls === 'full')
  useEffect(() => invalidate(), [interior, innerFull, invalidate])
  useWhole(h, FULL_H, apply)
  useFrame((state, dt) => {
    const { camera } = state
    const g = ref.current
    if (!g) return
    let target = FULL_H
    // Full height in walk mode and while the roof is down (same as RoomMesh > Wall; otherwise the wall is full height but
    // the window stays at the cut height and disappears)
    if (useView.getState().fps || roofView.covered) target = FULL_H
    else if (useView.getState().plan) target = WALL_INNER_H
    else if (interior) target = innerFull ? FULL_H : WALL_INNER_H
    else {
      g.getWorldPosition(_p)
      g.getWorldDirection(_d) // local +z: into the room; the outer normal is the opposite
      const dx = camera.position.x - _p.x
      const dz = camera.position.z - _p.z
      if ((-_d.x * dx - _d.z * dz) / (Math.hypot(dx, dz) || 1) > 0.2) target = WALL_CUT_H
    }
    const d = target - h.current
    if (Math.abs(d) < 0.001) return
    h.current += d * Math.min(1, dt * 8)
    apply(h.current)
    // Request frames and shadows until the transition ends (on demand rendering).
    markShadows(1)
    state.invalidate()
  })
}

/**
 * Flips the leaf to its hinge side (x mirror) and swing direction (z mirror about the wall line).
 * three draws negative scale correctly (face winding and shadows fix themselves).
 */
function Mirror({ x, z, children }: { x: boolean; z: boolean; children: React.ReactNode }) {
  return (
    <group scale-x={x ? -1 : 1}>
      <group position-z={EDGE_Z} scale-z={z ? -1 : 1}>
        <group position-z={-EDGE_Z}>{children}</group>
      </group>
    </group>
  )
}

/**
 * Quarter circle on the floor from the hinge toward the swing direction (floor plan mark). Filled for doors;
 * outline only for windows, so it does not look like a door and stays visible when the wall is low.
 */
function SwingArc({ at, r, strong, outline = false }: { at: [number, number, number]; r: number; strong: boolean; outline?: boolean }) {
  return (
    <group position={at} rotation-x={-Math.PI / 2}>
      <mesh renderOrder={2} userData={{ selectionAid: true }}>
        <ringGeometry args={[r, r + (outline ? 0.018 : 0.025), 40, 1, -Math.PI / 2, Math.PI / 2]} />
        <meshBasicMaterial color={C.brand} transparent opacity={strong ? 0.6 : 0.45} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
      {!outline && (
        <mesh renderOrder={1} userData={{ selectionAid: true }}>
          <circleGeometry args={[r, 40, -Math.PI / 2, Math.PI / 2]} />
          <meshBasicMaterial color={C.brand} transparent opacity={strong ? 0.12 : 0.07} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
        </mesh>
      )}
    </group>
  )
}

/** Door state from the main and related entities: whether the door sensor / cover is open, lock state. */
function doorState(v: Visual) {
  const contacts = v.related.filter((e) => {
    const d = domainOf(e.entity_id)
    return d === 'cover' || (d === 'binary_sensor' && ['door', 'window', 'opening', 'garage_door'].includes(deviceClass(e)))
  })
  const mainContact = v.domain === 'binary_sensor' || v.domain === 'cover'
  const lock = v.domain === 'lock' ? v.state : v.related.find((e) => domainOf(e.entity_id) === 'lock')?.state
  const hasContact = mainContact || contacts.length > 0
  const sensedOpen = (mainContact && v.on) || contacts.some((e) => isActive(e))
  // Without a sensor: an interior door is drawn open (passage), an exterior door closed; closed when locked.
  const open = hasContact ? sensedOpen : lock === 'locked' ? false : v.interior
  return { open, sensedOpen, lock }
}

/** Door: hinged (a leaf with a swing arc), a sliding glass door (Item.variant 'sliding') or a doorless wall opening ('opening'). */
export function Door({ v }: P) {
  if (v.opts.variant === 'opening') return <WallOpening v={v} />
  return v.opts.variant === 'sliding' ? <SlidingDoor v={v} /> : <HingedDoor v={v} />
}

const openingAid = new THREE.MeshBasicMaterial({ color: C.brand, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false })
const openingHit = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
const unitCube = new THREE.BoxGeometry(1, 1, 1)

/**
 * Doorless wall opening (Item.variant 'opening'): a passage cut into the wall (geometry.ts > apertureOf), always open. A
 * white casing on the reveal: both jambs and, below the ceiling, the head; Item.len wide and Item.len2 high (a full-height
 * opening has no head, no wall is left above it). Nothing on the floor. In edit mode a dashed line across the passage and
 * an invisible pane in it mark it, so it can be found and clicked even when the wall is low. Cut with its wall like a door.
 */
function WallOpening({ v }: P) {
  const root = useRef<THREE.Group>(null)
  const tall = useRef<THREE.Group>(null)
  const W = v.opts.len ?? WALL_OPENING.def
  const H = Math.min(OPENING_FULL_H, v.opts.len2 ?? OPENING_DOOR_H)
  const half = H <= HALF_WALL_H + 0.005
  const full = H >= OPENING_FULL_H - 0.005 || half
  useWallHeight(root, v.interior, (h) => {
    // Standing walls: the whole casing; a low or cut wall takes the casing down with it
    const top = h >= FULL_H - 0.001 ? H : Math.min(H, h)
    if (tall.current) tall.current.scale.y = Math.max(0.01, top / H)
  })
  const dashes = Math.max(2, Math.round(W / 0.2))
  const step = W / dashes
  return (
    <group ref={root}>
      <group ref={tall}>
        <Box size={[0.04, H, 0.13]} position={[-W / 2, H / 2, EDGE_Z]} color={C.white} />
        <Box size={[0.04, H, 0.13]} position={[W / 2, H / 2, EDGE_Z]} color={C.white} />
        {!full && <Box size={[W + 0.04, 0.04, 0.13]} position={[0, H - 0.02, EDGE_Z]} color={C.white} />}
        {v.edit && (
          <mesh geometry={unitCube} material={openingHit} position={[0, H / 2, EDGE_Z]} scale={[W - 0.06, H, 0.1]} userData={{ selectionAid: true }} />
        )}
      </group>
      {v.edit &&
        Array.from({ length: dashes }, (_, i) => (
          <mesh key={i} geometry={unitCube} material={openingAid} position={[-W / 2 + step * (i + 0.5), 0.012, EDGE_Z]} scale={[step * 0.55, 0.01, 0.06]} renderOrder={3} userData={{ selectionAid: true }} />
        ))}
    </group>
  )
}

/** Anthracite aluminium of window frames, sliding doors and the front door */
const ALU = C.entry
/** Glass of windows and glass doors */
const GLASS = pane()

/** One panel of a sliding glass door: glass in a thin aluminium frame, w wide and h high, standing on the floor. */
function SlidePane({ w, h, alu }: { w: number; h: number; alu: THREE.Material }) {
  return (
    <group>
      <Box size={[w - 0.06, h - 0.06, 0.012]} position={[0, h / 2, 0]} material={GLASS} shadow={false} />
      <Box size={[w, 0.05, 0.03]} position={[0, 0.025, 0]} material={alu} />
      <Box size={[w, 0.05, 0.03]} position={[0, h - 0.025, 0]} material={alu} />
      <Box size={[0.05, h, 0.03]} position={[-w / 2 + 0.025, h / 2, 0]} material={alu} />
      <Box size={[0.05, h, 0.03]} position={[w / 2 - 0.025, h / 2, 0]} material={alu} />
    </group>
  )
}

/**
 * Sliding glass door (patio door, GitHub issue #6): a thin dark aluminium frame as wide as the door (Item.len) and two
 * glass panels on two tracks in the wall. The panel on the opening side (Item.hinge, seen from inside the room) slides
 * over the fixed one when the door is open: its door sensor or cover, or someone passing (same rule as a hinged door).
 * No swing arc. Cut with its wall like any door (useWallHeight).
 */
function SlidingDoor({ v }: P) {
  const root = useRef<THREE.Group>(null)
  const tall = useRef<THREE.Group>(null)
  const moving = useRef<THREE.Group>(null)
  const { open, sensedOpen } = doorState(v)
  const passing = useDoorTraffic((s) => (v.at ? Boolean(s.open[doorKey(v.at.x, v.at.z)]) : false))
  const W = v.opts.len ?? 1.8
  const H = 2.16
  // Each panel covers half the opening plus a 4 cm overlap; open, the moving one lies over the fixed one
  const pw = W / 2 + 0.02
  useFollow(
    open || passing ? 1 : 0,
    (f) => {
      if (moving.current) moving.current.position.x = -W / 4 + f * (W / 2 - 0.06)
    },
    W,
  )
  useWallHeight(root, v.interior, (h) => {
    if (tall.current) tall.current.scale.y = Math.max(0.02, h / FULL_H)
  })
  const alu = mat(ALU)
  return (
    <group ref={root}>
      <group ref={tall}>
        <Box size={[0.05, H + 0.05, 0.15]} position={[-W / 2, (H + 0.05) / 2, EDGE_Z]} material={alu} />
        <Box size={[0.05, H + 0.05, 0.15]} position={[W / 2, (H + 0.05) / 2, EDGE_Z]} material={alu} />
        <Box size={[W + 0.05, 0.05, 0.15]} position={[0, H + 0.025, EDGE_Z]} material={alu} />
        <Mirror x={v.hingeRight} z={false}>
          {/* fixed panel on the far side (outer track), the moving one on the opening side (inner track, toward the room) */}
          <group position={[W / 4, 0, EDGE_Z - 0.03]}>
            <SlidePane w={pw} h={H} alu={alu} />
          </group>
          <group ref={moving} position={[-W / 4, 0, EDGE_Z + 0.03]}>
            <SlidePane w={pw} h={H} alu={alu} />
            <Box size={[0.016, 0.42, 0.022]} position={[-pw / 2 + 0.03, 1.05, 0.026]} color={C.ink} radius={0.004} shadow={false} />
          </group>
        </Mirror>
      </group>
      {/* track in the floor between the two rooms (or in front of the house) */}
      <Box size={[W, 0.01, v.interior ? 0.14 : 0.18]} position={[0, 0.005, EDGE_Z]} material={alu} shadow={false} />
      {sensedOpen && <OpenLight w={W - 0.1} />}
    </group>
  )
}

/** Amber light on the floor in front of a door its sensor reports open */
function OpenLight({ w }: { w: number }) {
  return <Wash length={w} depth={1} position={[0, 0.012, EDGE_Z + WALL_IN + 0.5]} rotation={[-Math.PI / 2, 0, 0]} color={C.sun} opacity={0.55} />
}

/**
 * Hinged door: inside the home a flush leaf (oak unless Item.body says otherwise) with a slim black lever on both sides,
 * in a white casing; the front door anthracite with a strip of glass and a long bar outside. A bound lock shows as a round
 * smart lock above the lever, its ring in the color of the lock's state.
 */
function HingedDoor({ v }: P) {
  // The cutout and collision rules use the same rough opening width; keep jamb thickness fixed.
  const width = hingedDoorWidth(v.opts.len), leafWidth = width - 0.08, half = leafWidth / 2
  // No swing arc (floor plan mark) in walk mode
  const fps = useView((s) => s.fps)
  const root = useRef<THREE.Group>(null)
  const tall = useRef<THREE.Group>(null)
  const { open, sensedOpen, lock } = doorState(v)
  // A person, pet or the walk mode player passing by opens the door (scene/doorTraffic.ts; does not touch HA)
  const passing = useDoorTraffic((s) => (v.at ? Boolean(s.open[doorKey(v.at.x, v.at.z)]) : false))
  const leaf = useEased(open || passing ? -Math.PI / 2 + 0.08 : 0)
  const lockLight = useLitMaterial('#8d8f93', Boolean(lock), lock === 'locked' ? C.alarm : lock === 'jammed' ? C.warn : C.ok, 1, 2)
  useWallHeight(root, v.interior, (h) => {
    if (tall.current) tall.current.scale.y = Math.max(0.02, h / FULL_H)
  })
  const front = !v.interior
  const color = v.opts.body ?? (front ? ALU : '#dcb98c')
  const frame = front ? color : C.white
  // Outside in the leaf's own frame (Mirror turns it around when the door opens outward)
  const out = v.swingOut ? 1 : -1
  const hx = leafWidth - 0.065
  return (
    <group ref={root}>
      <group ref={tall}>
        <Box size={[0.07, 2.2, 0.13]} position={[-width / 2 - 0.005, 1.1, EDGE_Z]} color={frame} />
        <Box size={[0.07, 2.2, 0.13]} position={[width / 2 + 0.005, 1.1, EDGE_Z]} color={frame} />
        <Box size={[width + 0.08, 0.07, 0.13]} position={[0, 2.185, EDGE_Z]} color={frame} />
        <Mirror x={v.hingeRight} z={v.swingOut}>
          <group ref={leaf} position={[-half, 0, LEAF_Z]}>
            {front ? (
              <>
                {/* two solid parts with the glass strip between them */}
                <Box size={[leafWidth - 0.33, 2.13, 0.055]} position={[(leafWidth - 0.33) / 2, 1.07, 0]} color={color} />
                <Box size={[0.21, 2.13, 0.055]} position={[leafWidth - 0.105, 1.07, 0]} color={color} />
                <Box size={[0.12, 0.3, 0.055]} position={[leafWidth - 0.27, 0.155, 0]} color={color} />
                <Box size={[0.12, 0.25, 0.055]} position={[leafWidth - 0.27, 2.01, 0]} color={color} />
                <Box size={[0.12, 1.58, 0.014]} position={[leafWidth - 0.27, 1.095, 0]} material={FROSTED} shadow={false} />
                <Cyl r={0.013} h={1.1} position={[hx - 0.035, 1.1, out * 0.075]} color={C.steel} segments={18} />
                {[0.68, 1.52].map((y) => (
                  <Cyl key={y} r={0.008} h={0.05} position={[hx - 0.035, y, out * 0.05]} rotation={[Math.PI / 2, 0, 0]} color={C.steel} segments={12} shadow={false} />
                ))}
                <Lever x={hx} side={-out} />
              </>
            ) : (
              <>
                <Box size={[leafWidth, 2.13, 0.04]} position={[half, 1.07, 0]} color={color} />
                <Lever x={hx} side={1} />
                <Lever x={hx} side={-1} />
              </>
            )}
            {lock &&
              [-1, 1].map((s) => (
                <group key={s} position={[hx, 1.18, s * 0.034]}>
                  <Cyl r={0.032} h={0.022} rotation={[Math.PI / 2, 0, 0]} color={C.ink} segments={32} shadow={false} />
                  <Shape g={ring(0.024, 0.0028, 32)} position={[0, 0, s * 0.012]} material={lockLight} shadow={false} />
                </group>
              ))}
          </group>
        </Mirror>
      </group>
      {/* threshold: between the floors of the two rooms */}
      <Box size={[leafWidth, 0.008, v.interior ? 0.1 : 0.16]} position={[0, 0.004, EDGE_Z]} color={front ? C.steel : C.inkSoft} shadow={false} />
      <Mirror x={v.hingeRight} z={v.swingOut}>
        {/* Swing arc (floor plan mark): always on interior doors, on all doors in edit mode. */}
        {(v.interior || v.edit) && !fps && <SwingArc at={[-half, 0.012, LEAF_Z]} r={leafWidth - 0.02} strong={v.edit} />}
        {sensedOpen && <OpenLight w={leafWidth - 0.02} />}
      </Mirror>
    </group>
  )
}

/** The leaf hangs flush with the inner face of its frame */
const LEAF_Z = -APERTURE_INSET + 0.04
const FROSTED = pane('#e2ebef', 0.62, 0.35)

/** Lever handle at x on one side of a leaf (side 1 or -1 along z), pointing back to the hinge */
function Lever({ x, side }: { x: number; side: number }) {
  return (
    <group position={[x, 1.03, side * 0.024]}>
      <Cyl r={0.024} h={0.008} rotation={[Math.PI / 2, 0, 0]} color={C.ink} segments={28} shadow={false} />
      <Cyl r={0.008} h={0.045} position={[0, 0, side * 0.022]} rotation={[Math.PI / 2, 0, 0]} color={C.ink} segments={14} shadow={false} />
      <Box size={[0.125, 0.017, 0.012]} position={[-0.054, 0, side * 0.044]} color={C.ink} radius={0.005} shadow={false} />
    </group>
  )
}

/** Window covering motor bound to the window (cover; main or related): opening % (current_position) and slat tilt % (current_tilt_position). */
function coverOf(v: Visual) {
  const e = v.domain === 'cover' ? { state: v.state, attributes: v.attrs } : v.related.find((x) => domainOf(x.entity_id) === 'cover')
  if (!e) return null
  const st = e.state
  const pos = num(e.attributes.current_position) ?? (st === 'open' || st === 'opening' ? 100 : st === 'closing' ? 50 : 0)
  return { pos: Math.min(100, Math.max(0, pos)), tilt: num(e.attributes.current_tilt_position) }
}

/** Whether the window sash is open: from a bound window/opening sensor (a cover motor does not open the sash). */
function sashOpen(v: Visual) {
  const contact = (dc: string) => dc === '' || ['window', 'opening', 'door'].includes(dc)
  if (v.domain === 'binary_sensor' && v.on && contact(String(v.attrs.device_class ?? ''))) return true
  return v.related.some((e) => domainOf(e.entity_id) === 'binary_sensor' && contact(deviceClass(e)) && isActive(e))
}

/** Open states of a window's sash sensors in binding order (main entity first), for a double window's two sashes */
function sashStates(v: Visual) {
  const contact = (dc: string) => dc === '' || ['window', 'opening', 'door'].includes(dc)
  const main = v.domain === 'binary_sensor' && contact(String(v.attrs.device_class ?? '')) ? [v.on] : []
  return [...main, ...v.related.filter(isSashSensor).map((e) => isActive(e))]
}

/** Eases toward a value and calls apply on each step (while a cover opens or closes); requests frames until done. */
function useFollow(target: number, apply: (v: number) => void, reset: unknown) {
  const cur = useRef<number | null>(null)
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    cur.current = null
    invalidate()
  }, [reset, invalidate])
  useEffect(() => invalidate(), [target, invalidate])
  useFrame((state, dt) => {
    if (cur.current === null) {
      cur.current = target
      apply(target)
      return
    }
    const d = target - cur.current
    if (Math.abs(d) < 0.002) {
      if (cur.current !== target) {
        cur.current = target
        apply(target)
      }
      return
    }
    cur.current += d * Math.min(1, dt * 4)
    apply(cur.current)
    markShadows(1)
    state.invalidate()
  })
}

/** Band pitch of a zebra blind (one opaque + sheer pair); slat pitch of venetian blinds */
const ZEBRA_PITCH = 0.1
const SLAT_PITCH = 0.07

/** Curtain cloth, 1 x 1 m: soft folds, a little uneven, deeper toward the hem; scaled to its size (gathered: narrower and deeper) */
const curtain = () =>
  shape('curtain', () => {
    const FOLDS = 7
    const N = FOLDS * 8
    const ROWS = 5
    const g = new THREE.PlaneGeometry(1, 1, N, ROWS)
    const p = g.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) + 0.5
      const t = 0.5 - p.getY(i)
      const phase = u * FOLDS * Math.PI * 2 + 0.7 * Math.sin(u * 9.1 + 1.3)
      const depth = (0.022 + 0.014 * t) * (1 + 0.28 * Math.sin(u * 23 + 0.5))
      p.setZ(i, Math.sin(phase + 0.35 * t * Math.sin(u * 13)) * depth)
    }
    g.deleteAttribute('uv')
    g.computeVertexNormals()
    return g
  })

function CurtainPanel({ fabric, h }: { fabric: string; h: number }) {
  return <Shape g={curtain()} scale={[1, h, 1]} material={mat(fabric, { double: true, roughness: 0.95, finish: 'fabric' })} />
}
const darker = (hex: string, k = 0.82) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`

/**
 * Window covering. Type from Item.variant: 'curtain' (gathers to both sides), 'roller' (comes down from the top), 'blinds'
 * venetian blinds (slats come down, their angle turns), 'none'. Opening from the bound cover motor's current_position (100
 * fully open); without one, the type's default. Color from Item.body.
 * 'zebra' zebra blind: comes down like a roller; opaque bands on a sheer base, current_tilt_position sets the band alignment
 * (100 aligned: bands half covered, the outside shows through the sheer gaps; 0: the bands cover the sheer).
 * Sizes from the window: width W, bottom edge B, top edge T; curtains do not touch the floor (height offset yoff).
 */
function Shade({ v, W, B, T, yoff }: P & { W: number; B: number; T: number; yoff: number }) {
  const type = v.opts.variant ?? 'curtain'
  const cover = coverOf(v)
  const fabric = v.opts.body ?? C.linen
  const fold = useMemo(() => darker(fabric), [fabric])
  const open = cover ? cover.pos / 100 : type === 'curtain' ? 0.9 : type === 'roller' ? 0.75 : 0
  const tilt = cover?.tilt != null ? cover.tilt / 100 : 1
  const left = useRef<THREE.Group>(null)
  const right = useRef<THREE.Group>(null)
  const roll = useRef<THREE.Group>(null)
  const bar = useRef<THREE.Group>(null)
  const slats = useRef<(THREE.Group | null)[]>([])
  const bands = useRef<(THREE.Group | null)[]>([])
  const IH = T - B - 0.07
  const nZebra = Math.max(1, Math.floor(IH / ZEBRA_PITCH))
  const nSlats = Math.max(4, Math.round(IH / SLAT_PITCH))
  const anchor = W / 2 + 0.1
  const reset = `${type}-${W}-${T - B}`

  useFollow(
    open,
    (f) => {
      if (type === 'curtain') {
        // Closed, the two panels meet in the middle; open, they gather at the sides (attached to the rod ends).
        const ow = 0.12 + 0.035 * W
        const w = ow + (1 - f) * (W / 2 + 0.12 - ow)
        for (const [g, x] of [
          [left.current, -anchor + w / 2],
          [right.current, anchor - w / 2],
        ] as const) {
          if (!g) continue
          g.scale.set(w, 1, 0.75 + 0.5 * f)
          g.position.x = x
        }
      } else if (type === 'roller' || type === 'zebra') {
        const h = 0.05 + (1 - f) * (IH - 0.05)
        if (roll.current) {
          roll.current.scale.y = h
          roll.current.position.y = T - h / 2
        }
        if (bar.current) bar.current.position.y = T - h
        // Zebra: bands appear as the fabric comes down (the rolled up ones are hidden)
        bands.current.forEach((m, i) => {
          if (m) m.visible = (i + 1) * ZEBRA_PITCH <= h + 0.02
        })
      } else if (type === 'blinds') {
        // Open (100): slats stack at the top; closed: spread over the window height.
        slats.current.forEach((m, i) => {
          if (!m) return
          m.position.y = T - 0.02 - (i + 0.5) * (IH / nSlats) * (1 - f) - i * 0.005 * f
        })
      }
    },
    reset,
  )
  useFollow(
    tilt,
    (t) => {
      // Zebra: band thickness follows the alignment (half: sheer gaps open; full: closed)
      if (type === 'zebra') {
        bands.current.forEach((m) => {
          if (m) m.scale.y = 0.5 + 0.5 * (1 - t)
        })
        return
      }
      if (type !== 'blinds') return
      // HA tilt 100: slats horizontal (light passes); 0: vertical, closed.
      slats.current.forEach((m) => {
        if (m) m.rotation.x = (1 - t) * 1.35
      })
    },
    reset,
  )

  if (type === 'none') return null
  if (type === 'curtain') {
    // Rod 10 cm above the top edge; panels from below the rod to 23 cm below the sill (2 cm above the floor for a floor-to-ceiling window)
    const top = T + 0.095
    const bottom = Math.max(B - 0.23, 0.02 - yoff)
    const ph = top - bottom
    const cy = (top + bottom) / 2
    return (
      <group>
        <Cyl r={0.008} h={W + 0.42} position={[0, T + 0.1, 0.0]} rotation={[0, 0, Math.PI / 2]} color={C.ink} segments={12} shadow={false} />
        {[-1, 1].map((s) => (
          <group key={s} position={[s * (W / 2 + 0.21), T + 0.1, 0]}>
            <Ball r={0.015} color={C.ink} shadow={false} />
            <Box size={[0.01, 0.01, 0.14]} position={[-s * 0.03, 0, -0.07]} color={C.ink} shadow={false} />
          </group>
        ))}
        <group ref={left} position={[-anchor + 0.3, cy, 0]}>
          <CurtainPanel fabric={fabric} h={ph} />
        </group>
        <group ref={right} position={[anchor - 0.3, cy, 0]}>
          <CurtainPanel fabric={fabric} h={ph} />
        </group>
      </group>
    )
  }
  // Roller and blinds sit on the inner side of the glass, near the inner wall face.
  // They cast shadows: a closed roller blocks the sun, blind slats throw striped sunlight (walk mode).
  const z = EDGE_Z + WALL_IN + 0.025
  const hem = (
    <group ref={bar} position={[0, B + 0.05, z]}>
      <Box size={[W - 0.02, 0.02, 0.016]} color={fold} radius={0.004} />
    </group>
  )
  if (type === 'zebra')
    return (
      <group>
        <Box size={[W + 0.03, 0.07, 0.07]} position={[0, T + 0.02, z]} color={C.white} radius={0.012} shadow={false} />
        <group ref={roll} position={[0, T - 0.5, z]}>
          <mesh renderOrder={2}>
            <boxGeometry args={[W - 0.04, 1, 0.004]} />
            <meshStandardMaterial color="#ffffff" transparent opacity={0.4} depthWrite={false} roughness={0.8} />
          </mesh>
        </group>
        {Array.from({ length: nZebra }, (_, i) => (
          <group
            key={i}
            ref={(m) => {
              bands.current[i] = m
            }}
            position={[0, T - (i + 0.5) * ZEBRA_PITCH, z + 0.004]}
          >
            <Box size={[W - 0.04, ZEBRA_PITCH, 0.004]} color={fabric} />
          </group>
        ))}
        {hem}
      </group>
    )
  if (type === 'roller')
    return (
      <group>
        <Box size={[W + 0.03, 0.07, 0.07]} position={[0, T + 0.02, z]} color={C.white} radius={0.012} shadow={false} />
        <group ref={roll} position={[0, T - 0.5, z]}>
          <Box size={[W - 0.04, 1, 0.005]} position={[0, 0, 0]} color={fabric} />
        </group>
        {hem}
      </group>
    )
  return (
    <group>
      <Box size={[W - 0.02, 0.04, 0.045]} position={[0, T - 0.01, z]} color={C.white} radius={0.006} shadow={false} />
      {Array.from({ length: nSlats }, (_, i) => (
        <group
          key={i}
          ref={(m) => {
            slats.current[i] = m
          }}
          position={[0, T - 0.1, z]}
        >
          <Box size={[W - 0.08, 0.004, 0.05]} material={mat(fabric, { roughness: 0.45, finish: 'plain' })} />
        </group>
      ))}
    </group>
  )
}

/** One sash: glass in a slim frame, w wide, hung at its left edge (x 0); handle at the other */
function Sash({ w, h, y, color, handle = true }: { w: number; h: number; y: number; color: string; handle?: boolean }) {
  const F = 0.042
  return (
    <group position={[0, y, 0]}>
      <Box size={[w - F, h - F, 0.02]} position={[w / 2, 0, 0]} material={GLASS} shadow={false} />
      <Box size={[w, F, 0.045]} position={[w / 2, h / 2 - F / 2, 0]} color={color} shadow={false} />
      <Box size={[w, F, 0.045]} position={[w / 2, -h / 2 + F / 2, 0]} color={color} shadow={false} />
      <Box size={[F, h, 0.045]} position={[F / 2, 0, 0]} color={color} shadow={false} />
      <Box size={[F, h, 0.045]} position={[w - F / 2, 0, 0]} color={color} shadow={false} />
      {handle && (
        <group position={[w - F / 2, -h * 0.06, 0.03]}>
          <Box size={[0.022, 0.05, 0.012]} color={C.steel} radius={0.004} shadow={false} />
          <Box size={[0.016, 0.11, 0.012]} position={[0, -0.045, 0.016]} color={C.steel} radius={0.004} shadow={false} />
        </group>
      )}
    </group>
  )
}

/**
 * Window with adjustable size: width W (Item.len, default 1.2), height H (Item.len2, 1.2), bottom edge 0.9 m (moved up or
 * down by Item.y; 8 cm above the floor for a floor-to-ceiling window). The wall opening has the same size (geometry.ts >
 * apertureOf). Slim frames (Item.top, anthracite by default) around clear glass; a sill only when the bottom edge is more
 * than 30 cm above the floor.
 */
export function Window({ v }: P) {
  const root = useRef<THREE.Group>(null)
  const full = useRef<THREE.Group>(null)
  const glyph = useRef<THREE.Mesh>(null)
  const { w: W, h: H } = windowSize(v.opts)
  const B = WINDOW_BOTTOM
  const T = B + H
  const yoff = v.at?.y ?? 0
  const gw = W - 0.06
  const gh = H - 0.06
  const frame = v.opts.top ?? ALU
  // The sash opens into the room by default (negative rotation toward local +z, into the room); only with a window sensor.
  // A fixed window (Item.fixed) never opens: one pane in the frame, no sash, no swing arc.
  // A double window (Item.double) has two sashes hinged at the outer edges, each following its own sensor (model/sashes.ts).
  const dbl = !v.fixed && Boolean(v.double)
  const [openL, openR] = dbl ? sashesOpen(sashStates(v)) : [false, false]
  const sash = useEased(!v.fixed && !dbl && sashOpen(v) ? -0.5 : 0)
  const sashL = useEased(openL ? -0.5 : 0)
  const sashR = useEased(openR ? -0.5 : 0)
  // Each sash of a double window: half the glass, less the gap in the middle
  const hw = gw / 2 - 0.002
  // With a low wall the window is hidden; a thin line on top of the low wall stands in for it (floor plan mark).
  useWallHeight(root, v.interior, (h) => {
    const low = h < 1.2
    if (full.current) full.current.visible = !low
    if (glyph.current) {
      glyph.current.visible = low
      glyph.current.position.y = h + 0.012 - yoff
    }
  })
  return (
    <group ref={root}>
      <group ref={full}>
        {/* frame: around the opening, inside the wall */}
        <Box size={[W + 0.03, 0.045, 0.13]} position={[0, B + 0.008, EDGE_Z]} color={frame} />
        <Box size={[W + 0.03, 0.045, 0.13]} position={[0, T - 0.008, EDGE_Z]} color={frame} />
        <Box size={[0.045, H, 0.13]} position={[-W / 2 + 0.008, B + H / 2, EDGE_Z]} color={frame} />
        <Box size={[0.045, H, 0.13]} position={[W / 2 - 0.008, B + H / 2, EDGE_Z]} color={frame} />
        {v.fixed ? (
          <Box size={[gw, gh, 0.02]} position={[0, B + H / 2, EDGE_Z + 0.02]} material={GLASS} shadow={false} />
        ) : dbl ? (
          /* left sash (local -x) and its mirror image on the right, both hinged at the frame and meeting in the middle */
          [false, true].map((right) => (
            <Mirror key={String(right)} x={right} z={v.swingOut}>
              <group ref={right ? sashR : sashL} position={[-gw / 2, 0, EDGE_Z + 0.03]}>
                <Sash w={hw} h={gh} y={B + H / 2} color={frame} handle={right} />
              </group>
            </Mirror>
          ))
        ) : (
          <Mirror x={v.hingeRight} z={v.swingOut}>
            <group ref={sash} position={[-gw / 2, 0, EDGE_Z + 0.03]}>
              <Sash w={gw} h={gh} y={B + H / 2} color={frame} />
            </group>
          </Mirror>
        )}
        {B + yoff > 0.3 && <Box size={[W + 0.12, 0.03, 0.17]} position={[0, B - 0.03, EDGE_Z + WALL_IN + 0.065]} color={C.worktop} radius={0.004} />}
        <Shade v={v} W={W} B={B} T={T} yoff={yoff} />
      </group>
      {/* Sash swing direction in edit mode: outline arc on the floor (visible when the wall is low too); none on a fixed
          window, two on a double window */}
      {v.edit && !v.fixed && !dbl && (
        <Mirror x={v.hingeRight} z={v.swingOut}>
          <SwingArc at={[-gw / 2, 0.014 - yoff, EDGE_Z + 0.04]} r={gw - 0.04} strong outline />
        </Mirror>
      )}
      {v.edit &&
        dbl &&
        [false, true].map((right) => (
          <Mirror key={String(right)} x={right} z={v.swingOut}>
            <SwingArc at={[-gw / 2, 0.014 - yoff, EDGE_Z + 0.04]} r={hw - 0.02} strong outline />
          </Mirror>
        ))}
      <mesh ref={glyph} position={[0, WALL_INNER_H + 0.012 - yoff, EDGE_Z]} visible={false} material={GLYPH}>
        <boxGeometry args={[W - 0.04, 0.024, 0.05]} />
      </mesh>
    </group>
  )
}
/** The window line on top of a low wall */
const GLYPH = mat('#a9cbdc', { emissive: '#7fb2cc', emissiveIntensity: 0.25, roughness: 0.3 })
