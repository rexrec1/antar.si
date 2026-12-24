import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { isOutdoor, rectsOf, WALL_IN, wallRuns, type Side, type WallRun } from '@/model/geometry'
import { activeLevel, FLOOR_H, useLayout } from '@/model/layoutStore'
import { streetFloors } from '@/model/apartment'
import type { Level } from '@/model/types'
import { useHouseLook } from '@/ui/useHouseLook'
import { useView } from './camera'
import { KEPT } from './graphicsLoss'
import { rng } from './kit/primitives'
import { useNight } from './useNight'

/*
 * The building under a flat (apartment mode, model/apartment.ts): a facade in the home's facade color with a tall window
 * per bay and floor, a few of them lit at night, drops from the outer face of the flat's exterior walls down to the street, so the flat does not float and a balcony looks down
 * a real height. Only the outline of the indoor rooms of the lowest drawn floor (balconies stick out of the building).
 * One plane per side of that outline with a repeating texture (four floors and bays): a few meshes, nothing per frame, not
 * clickable.
 */

/** Test and debug (tools/apartment-check.mjs): how many facade sides are drawn and how tall they are */
export const facadeDebug = { sides: 0, height: 0 }

const BAY = 1.6
const OUT: Record<Side, [number, number]> = { back: [0, -1], front: [0, 1], left: [-1, 0], right: [1, 0] }
const ROT: Record<Side, number> = { back: Math.PI, front: 0, left: -Math.PI / 2, right: Math.PI / 2 }
const noRay = () => null

/** Bays and floors in one texture, and the pixels each takes */
const TILES = 4
const PX = 128
const tiles = new Map<string, { map: THREE.CanvasTexture; glow: THREE.CanvasTexture }>()

const texture = (draw: (g: CanvasRenderingContext2D) => void) => {
  const c = document.createElement('canvas')
  c.width = c.height = TILES * PX
  draw(c.getContext('2d', KEPT)!)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 4
  return t
}

/** The facade in this color and its lit windows at night (drawn once per color, shared by every side) */
function facadeTiles(color: string) {
  let t = tiles.get(color)
  if (t) return t
  const shade = (k: number) => `#${new THREE.Color(color).multiplyScalar(k).getHexString()}`
  const each = (fn: (x: number, y: number, r: () => number) => void) => {
    const r = rng(11)
    for (let i = 0; i < TILES * TILES; i++) fn((i % TILES) * PX, Math.floor(i / TILES) * PX, r)
  }
  const map = texture((g) => {
    g.fillStyle = color
    g.fillRect(0, 0, TILES * PX, TILES * PX)
    each((x, y, r) => {
      // Slab line at the floor, a dark frame, glass in two sashes, the sill
      g.fillStyle = shade(0.72)
      g.fillRect(x, y + 121, PX, 3)
      g.fillStyle = '#2b2e33'
      g.fillRect(x + 28, y + 22, 72, 86)
      const curtain = r() < 0.45
      for (const [gx, w] of [[31, 31], [66, 31]]) {
        g.fillStyle = curtain ? '#b9bcbd' : '#5d6a76'
        g.fillRect(x + gx, y + 25, w, 80)
        g.fillStyle = curtain ? '#a9acad' : '#74828f'
        g.fillRect(x + gx, y + 25, w, 26)
      }
      g.fillStyle = shade(0.82)
      g.fillRect(x + 24, y + 108, 80, 4)
    })
  })
  const glow = texture((g) => {
    g.fillStyle = '#000000'
    g.fillRect(0, 0, TILES * PX, TILES * PX)
    each((x, y, r) => {
      const lit = r() < 0.38
      const tone = ['#ffcf92', '#ffe0b8', '#ffc27a', '#dfe8ff'][Math.floor(r() * 4)]
      if (!lit) return
      g.fillStyle = tone
      g.fillRect(x + 31, y + 25, 31, 80)
      g.fillRect(x + 66, y + 25, 31, 80)
    })
  })
  t = { map, glow }
  tiles.set(color, t)
  return t
}

/** The lowest floor drawn at the moment (same rule as Scene > Levels) */
function lowestDrawn(levels: Level[], active: Level, lower: boolean, fps: boolean) {
  const e0 = active.elevation ?? 0
  const shown = levels.filter((l) => {
    const e = l.elevation ?? 0
    return l.id === active.id || fps || (lower && e < e0 && e >= 0)
  })
  return shown.reduce((a, l) => ((l.elevation ?? 0) < (a.elevation ?? 0) ? l : a), active)
}

export function ApartmentFacade() {
  const layout = useLayout((s) => s.layout)
  const active = useLayout((s) => activeLevel(s))
  const lower = useView((s) => s.lowerFloors)
  const fps = useView((s) => s.fps)
  const base = active && layout ? lowestDrawn(layout.levels, active, lower, fps) : null
  const floors = layout && base ? streetFloors(layout, base) : 0
  // Top of the facade: the lowest drawn floor's level relative to the active floor (drawn at y = 0)
  const top = base && active ? ((base.elevation ?? 0) - (active.elevation ?? 0)) * FLOOR_H : 0
  const rooms = base?.rooms
  const sides = useMemo(() => {
    if (!rooms || floors <= 0) return []
    const rects = rooms.filter((r) => !isOutdoor(r)).flatMap(rectsOf)
    if (!rects.length) return []
    // One room made of all indoor rectangles: its edges are the outline of the building (joints between rooms vanish)
    const [main, ...parts] = rects
    return wallRuns({ id: 'building', name: '', floor: 'concrete', ...main, parts }, [], 'edges')
  }, [rooms, floors])
  const height = floors * FLOOR_H
  const color = useHouseLook().facade
  const night = useNight()
  const planes = useMemo(() => sides.map((run, i) => facadePlane(run, height, color, i)), [sides, height, color])
  useEffect(() => planes.forEach((p) => lightUp(p.mat, night)), [planes, night])
  useEffect(() => {
    facadeDebug.sides = planes.length
    facadeDebug.height = planes.length ? height : 0
  }, [planes, height])
  useEffect(
    () => () => {
      facadeDebug.sides = 0
      facadeDebug.height = 0
      for (const p of planes) {
        p.geo.dispose()
        p.mat.dispose()
        p.map.dispose()
        p.glow.dispose()
      }
    },
    [planes],
  )
  if (!planes.length) return null
  return (
    <group position-y={top}>
      {planes.map((p, i) => (
        <mesh key={i} geometry={p.geo} material={p.mat} position={p.at} rotation-y={p.rot} castShadow receiveShadow raycast={noRay} />
      ))}
    </group>
  )
}

/** The lit windows of the neighbors */
const lightUp = (m: THREE.MeshStandardMaterial, night: boolean) => void (m.emissiveIntensity = night ? 0.85 : 0)

function facadePlane(run: WallRun, height: number, color: string, i: number) {
  const len = run.a1 - run.a0 + 2 * WALL_IN
  const [ox, oz] = OUT[run.side]
  const mid = (run.a0 + run.a1) / 2
  const line = run.line + (run.horizontal ? oz : ox) * WALL_IN
  const at: [number, number, number] = run.horizontal ? [mid, -height / 2, line] : [line, -height / 2, mid]
  const geo = new THREE.PlaneGeometry(len, height)
  const own = (t: THREE.CanvasTexture) => {
    const c = t.clone()
    c.repeat.set(Math.max(1, Math.round(len / BAY)) / TILES, height / FLOOR_H / TILES)
    // Another part of the texture on every side
    c.offset.x = i / TILES
    c.needsUpdate = true
    return c
  }
  const t = facadeTiles(color)
  const map = own(t.map)
  const glow = own(t.glow)
  const mat = new THREE.MeshStandardMaterial({ map, emissiveMap: glow, emissive: '#ffffff', emissiveIntensity: 0, roughness: 0.9 })
  return { geo, mat, map, glow, at, rot: ROT[run.side] }
}
