import * as THREE from 'three'
import { dropFloors } from '@/model/apartment'
import { rectsOf, runOpenings, wallRuns, WALL_T } from '@/model/geometry'
import { layerOf, localFootprints } from '@/model/rules'
import type { Item, ItemKind, Layout, Level } from '@/model/types'
import { hsContact } from './roomLights'

/*
 * Contact shadows: where furniture meets the floor and where walls meet floor and each other, less light arrives. The sun's
 * shadow map only knows hard sunlight and the lamps throw no shadows, so without this everything seems to float. The plan
 * is drawn from above into a small picture (red: walls, green: things standing on the floor, both blurred), and every
 * standard material looks up how closed in it is (roomLights.ts > FRAG_MAIN). It is drawn again only when rooms or items
 * change; it costs one texture lookup, in lite mode too. Only the active floor has one.
 */

/** Pixels per meter; a large lot gets fewer so the picture stays within MAX_PX */
const PX = 12
const MAX_PX = 720
/** Room for the shadow outside of the walls (m) */
const MARGIN = 1.2

/** On legs or thin: light gets under it */
const LIGHT: Partial<Record<ItemKind, number>> = {
  diningTable: 0.4, coffeeTable: 0.5, roundTable: 0.45, desk: 0.4, chair: 0.55, officeChair: 0.45, gamingChair: 0.5, barStool: 0.4, outdoorTable: 0.4, picnicTable: 0.45, lounger: 0.6, bench: 0.55,
  swing: 0.25, slide: 0.3, trampoline: 0.5, crib: 0.55, clothesRack: 0.3, ironingBoard: 0.35, treadmill: 0.8, rowingMachine: 0.45, exerciseBike: 0.45, bicycle: 0.35, motorcycle: 0.6, bikeRack: 0.35, hammock: 0.3,
  fence: 0.6, gate: 0.4, busStop: 0.3, pergola: 0.12, greenhouse: 0.35, whiteboard: 0.35, chevalMirror: 0.4, piano: 0.75, bed: 0.85, sofa: 0.9, armchair: 0.85, car: 0.95, grill: 0.55, solarPanel: 0.4,
}
/** Only a foot or stem stands on the ground: its radius (m) */
const STEM: Partial<Record<ItemKind, number>> = {
  tree: 0.24, streetTree: 0.24, floorLamp: 0.15, streetLamp: 0.16, utilityPole: 0.18, gardenLight: 0.1, trafficSign: 0.07, parasol: 0.28, birdBath: 0.2, birdFeeder: 0.1, weatherStation: 0.12, coatRack: 0.18, patioHeater: 0.24,
  outdoorShower: 0.14, stringLights: 0.05, mailbox: 0.12, bollard: 0.1, flagpole: 0.16, windTurbine: 0.3, satelliteDish: 0.24,
}
/** Round ones */
const ROUND: ItemKind[] = ['roundTable', 'pouf', 'plant', 'trampoline', 'hotTub', 'fountain', 'planter', 'trashBin', 'bush', 'column', 'christmasTree', 'petBowl', 'barStool', 'gamingChair', 'officeChair', 'bufferTank', 'well', 'snowman']
/** Flat on the ground, sunk in, moving about or with nothing on the floor */
const NONE: ItemKind[] = ['door', 'window', 'garageDoor', 'cat', 'dog', 'robotVacuum', 'lawnMower', 'manhole', 'speedBump', 'steppingStones', 'pool', 'parkingSensor', 'sprinkler', 'skylight', 'sandbox', 'ledStrip', 'petToy', 'bathScale']

/** What the picture depends on, as text (Scene.tsx draws it again when this changes) */
export function contactKey(layout: Layout | null, level: Level | null) {
  if (!layout || !level) return ''
  const it = level.items.map((i) => (NONE.includes(i.kind) && i.kind !== 'door' && i.kind !== 'garageDoor' ? 0 : [i.kind, i.x, i.z, i.rot, i.len, i.len2, i.y, i.variant, i.mount]))
  return JSON.stringify([level.id, layout.apartment?.floor, level.rooms.map((r) => [r.x, r.z, r.w, r.d, r.parts, r.type, r.open, r.half]), it])
}

interface Pic {
  nx: number
  nz: number
  px: number
  x0: number
  z0: number
}

/** Fills a rotated rectangle or ellipse into the picture (soft edges, the stronger value wins) */
function stamp(a: Float32Array, p: Pic, at: { x: number; z: number; rot: number }, r: { cx: number; cz: number; w: number; d: number }, round: boolean, k: number) {
  const c = Math.cos(at.rot)
  const s = Math.sin(at.rot)
  const wx = at.x + r.cx * c + r.cz * s
  const wz = at.z - r.cx * s + r.cz * c
  const hw = r.w / 2
  const hd = r.d / 2
  const ex = Math.abs(hw * c) + Math.abs(hd * s) + 1 / p.px
  const ez = Math.abs(hw * s) + Math.abs(hd * c) + 1 / p.px
  const i0 = Math.max(0, Math.floor((wx - ex - p.x0) * p.px))
  const i1 = Math.min(p.nx - 1, Math.ceil((wx + ex - p.x0) * p.px))
  const j0 = Math.max(0, Math.floor((wz - ez - p.z0) * p.px))
  const j1 = Math.min(p.nz - 1, Math.ceil((wz + ez - p.z0) * p.px))
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const dx = (i + 0.5) / p.px + p.x0 - wx
      const dz = (j + 0.5) / p.px + p.z0 - wz
      const lx = Math.abs(dx * c - dz * s)
      const lz = Math.abs(dx * s + dz * c)
      const inside = round ? (1 - Math.hypot(lx / hw, lz / hd)) * Math.min(hw, hd) : Math.min(hw - lx, hd - lz)
      const v = Math.min(1, Math.max(0, inside * p.px + 0.5)) * k
      if (v > a[j * p.nx + i]) a[j * p.nx + i] = v
    }
}

/** Box blur along one direction (running sum); three of them come close to a Gaussian */
function blur(a: Float32Array, n: number, stride: number, lines: number, step: number, r: number, tmp: Float32Array) {
  for (let l = 0; l < lines; l++) {
    const o = l * step
    let sum = 0
    for (let i = -r; i <= r; i++) sum += i >= 0 && i < n ? a[o + i * stride] : 0
    for (let i = 0; i < n; i++) {
      tmp[i] = sum / (2 * r + 1)
      sum += (i + r + 1 < n ? a[o + (i + r + 1) * stride] : 0) - (i - r >= 0 ? a[o + (i - r) * stride] : 0)
    }
    for (let i = 0; i < n; i++) a[o + i * stride] = tmp[i]
  }
}

let tex: THREE.DataTexture | null = null

/** Draws the contact shadows of the floor and hands them to the materials */
export function drawContact(layout: Layout | null, level: Level | null) {
  const rects = layout && level ? level.rooms.filter((r) => dropFloors(layout, level, r) === 0).flatMap(rectsOf) : []
  if (!layout || !level || !rects.length) {
    hsContact.hsAoOn.value = 0
    return
  }
  const minX = Math.min(...rects.map((r) => r.x)) - MARGIN
  const minZ = Math.min(...rects.map((r) => r.z)) - MARGIN
  const w = Math.max(...rects.map((r) => r.x + r.w)) + MARGIN - minX
  const d = Math.max(...rects.map((r) => r.z + r.d)) + MARGIN - minZ
  const px = Math.min(PX, MAX_PX / Math.max(w, d))
  const p: Pic = { nx: Math.ceil(w * px), nz: Math.ceil(d * px), px, x0: minX, z0: minZ }
  const walls = new Float32Array(p.nx * p.nz)
  const things = new Float32Array(p.nx * p.nz)
  const here = { x: 0, z: 0, rot: 0 }
  for (const room of level.rooms) {
    if (dropFloors(layout, level, room) || room.type === 'garden') continue
    const outside = room.type === 'balcony' || room.type === 'terrace'
    for (const run of wallRuns(room, level.rooms)) {
      // A doorway has no wall to lean on; a window has one below it
      const gaps = runOpenings(run, level.items).filter((o) => o.y0 < 0.3).sort((a, b) => a.a0 - b.a0)
      let from = run.a0 - WALL_T / 2
      for (const g of [...gaps, { a0: run.a1 + WALL_T / 2, a1: 0 }]) {
        const len = g.a0 - from
        const mid = from + len / 2
        if (len > 0.01) stamp(walls, p, here, run.horizontal ? { cx: mid, cz: run.line, w: len, d: WALL_T } : { cx: run.line, cz: mid, w: WALL_T, d: len }, false, outside ? 0.35 : 1)
        from = g.a1
      }
    }
  }
  for (const it of level.items) {
    if (NONE.includes(it.kind) || layerOf(it.kind, it.y, it.variant, it.mount) !== 'floor' || dropFloors(layout, level, it)) continue
    const stem = STEM[it.kind]
    if (stem) stamp(things, p, it, { cx: 0, cz: 0, w: stem * 2, d: stem * 2 }, true, 0.8)
    else for (const r of localFootprints(it as Item)) stamp(things, p, it, r, ROUND.includes(it.kind), LIGHT[it.kind] ?? 1)
  }
  const tmp = new Float32Array(Math.max(p.nx, p.nz))
  // About 20 cm soft along walls, 13 cm around furniture
  const soft = (a: Float32Array, meters: number, times: number) => {
    const r = Math.max(1, Math.round(meters * px))
    for (let k = 0; k < times; k++) {
      blur(a, p.nx, 1, p.nz, p.nx, r, tmp)
      blur(a, p.nz, p.nx, p.nx, 1, r, tmp)
    }
  }
  soft(walls, 0.17, 3)
  soft(things, 0.09, 3)
  const data = new Uint8Array(p.nx * p.nz * 4)
  for (let i = 0; i < walls.length; i++) {
    // A wall is thin: blurred, its line keeps only part of its strength
    data[i * 4] = Math.min(255, walls[i] * 255 * 2.4)
    data[i * 4 + 1] = Math.min(255, things[i] * 255)
    data[i * 4 + 3] = 255
  }
  tex?.dispose()
  tex = new THREE.DataTexture(data, p.nx, p.nz, THREE.RGBAFormat)
  tex.magFilter = tex.minFilter = THREE.LinearFilter
  tex.needsUpdate = true
  hsContact.hsAo.value = tex
  hsContact.hsAoBox.value.set(p.x0, p.z0, px / p.nx, px / p.nz)
  hsContact.hsAoOn.value = 1
}
