import { sizeOf } from './catalog'
import { apertureOf, besideDoor, bounds, frontDoor, isOutdoor, isStreetSurface, rectsOf, type Side, wallRuns } from './geometry'
import { findPath, isFree, type PetGrid } from './pets'
import { footprints, layerOf } from './rules'
import type { Item, ItemKind, Level, Rect } from './types'
import type { WasteBin, WasteKind } from './waste'

/*
 * Where the bins of a waste collection stand around the house: against its wall near the front door until somebody has put
 * them out, then at the edge of the street, and the way between the two around fences, cars and beds. A wheelie bin of the
 * plan in the right color is the bin itself, others are added for the occasion. Pure geometry; drawn by scene/WasteBins.tsx.
 */

export interface BinPlace {
  x: number
  z: number
  rot: number
}
export interface BinPlan extends WasteBin {
  /** The wheelie bin of the plan that is meant */
  item: string | null
  home: BinPlace
  street: BinPlace
  /** From home to the street */
  way: { x: number; z: number }[]
}

/** Colors of the bins that are added, and of those in the plan that are taken for a kind (catalog.ts > wheelieBin) */
export const BIN_COLOR: Record<WasteKind, string> = { mixed: '#5d6274', packaging: '#e6b52e', paper: '#3d6fd6', bio: '#7a5236', glass: '#3e8e62', other: '#5d6274' }
const OWN: Record<WasteKind, string[]> = { mixed: ['#5d6274'], packaging: ['#e6b52e'], paper: ['#3d6fd6'], bio: ['#7a5236', '#3e8e62'], glass: ['#3e8e62'], other: [] }

/** From one bin to the next in a row, and from the middle of a bin to the outer line of a wall or the edge of the street */
const ROW = 0.74
const OFF = 0.56
const CELL = 0.2
/** Bins pass open gates, and stand on nothing that lies on the ground */
const PASS: ItemKind[] = ['gate', 'drivewayGate', 'barrier', 'sprinkler', 'lawnMower', 'steppingStones', 'manhole', 'speedBump', 'petToy', 'cat', 'dog', 'stringLights', 'gardenLight']
/** Farther than this no street belongs to the house (m) */
const FAR = 32

/** Open ground around the house: what a bin 62 cm wide can be rolled over. Unlike the grid of the people it goes on beyond the plan */
function groundGrid(level: Level, skip: string[]): PetGrid {
  const b = bounds(level.rooms)
  const more = 7
  const x0 = b.minX - more
  const z0 = b.minZ - more
  const nx = Math.ceil((b.maxX - b.minX + 2 * more) / CELL)
  const nz = Math.ceil((b.maxZ - b.minZ + 2 * more) / CELL)
  const walk = new Uint8Array(nx * nz).fill(2)
  const block = (r: Rect, by: number) => {
    const i0 = Math.max(0, Math.ceil((r.x - by - x0) / CELL - 0.5))
    const i1 = Math.min(nx - 1, Math.floor((r.x + r.w + by - x0) / CELL - 0.5))
    const j0 = Math.max(0, Math.ceil((r.z - by - z0) / CELL - 0.5))
    const j1 = Math.min(nz - 1, Math.floor((r.z + r.d + by - z0) / CELL - 0.5))
    for (let j = j0; j <= j1; j++) walk.fill(0, j * nx + i0, j * nx + i1 + 1)
  }
  for (const r of level.rooms) {
    // A terrace or a porch has steps and railings
    const by = !isOutdoor(r) ? 0.42 : r.type === 'terrace' || r.type === 'balcony' ? 0.2 : r.floor === 'water' ? 0.2 : null
    if (by != null) for (const q of rectsOf(r)) block(q, by)
  }
  for (const it of level.items) {
    if (skip.includes(it.id) || PASS.includes(it.kind) || layerOf(it.kind, it.y, it.variant, it.mount) !== 'floor') continue
    for (const f of footprints(it)) block({ x: f.minX, z: f.minZ, w: f.maxX - f.minX, d: f.maxZ - f.minZ }, 0.3)
  }
  return { x0, z0, cell: CELL, nx, nz, walk, room: new Int16Array(nx * nz).fill(-1), rooms: level.rooms }
}

/** Where nothing may stand in the way: in front of doors, garage doors and gates */
function keepClear(level: Level): Rect[] {
  const out: Rect[] = []
  for (const it of level.items) {
    const a = it.kind === 'window' ? null : apertureOf(it)
    if (a) {
      const deep = it.kind === 'garageDoor' ? 4.5 : 1.3
      const [half, d] = [a.half + 0.4, deep]
      out.push(a.horizontal ? { x: a.along - half, z: a.line - d, w: 2 * half, d: 2 * d } : { x: a.line - d, z: a.along - half, w: 2 * d, d: 2 * half })
    } else if (it.kind === 'gate' || it.kind === 'drivewayGate') {
      const r = sizeOf(it.kind, it.len, it.len2)[0] / 2 + 0.4
      out.push({ x: it.x - r, z: it.z - r, w: 2 * r, d: 2 * r })
    }
  }
  return out
}

const inside = (r: Rect, x: number, z: number) => x > r.x && x < r.x + r.w && z > r.z && z < r.z + r.d
const TURN: Record<Side, number> = { front: 0, back: Math.PI, right: Math.PI / 2, left: -Math.PI / 2 }

interface Line {
  /** Middle of the first place, and the step to the next ones */
  at: (k: number) => { x: number; z: number }
  count: number
  rot: number
}
/** So many places next to each other, as near as they can be: near(p) is the smaller the better */
function rowOf(lines: Line[], n: number, free: (x: number, z: number, line: Line) => boolean, near: (p: { x: number; z: number }) => number): BinPlace[] | null {
  let best: BinPlace[] | null = null
  let least = Infinity
  // Places are 5 cm apart, so a row fits wherever there is room for it
  const step = Math.round(ROW / 0.05)
  for (const line of lines) {
    const open = Array.from({ length: line.count }, (_, k) => free(line.at(k).x, line.at(k).z, line))
    for (let k = 0; k + (n - 1) * step < line.count; k++) {
      let ok = true
      for (let i = 0; ok && i < n; i++) ok = open[k + i * step]
      if (!ok) continue
      const score = near(line.at(k + ((n - 1) * step) / 2))
      if (score >= least) continue
      least = score
      best = Array.from({ length: n }, (_, i) => ({ ...line.at(k + i * step), rot: line.rot }))
    }
  }
  return best
}

const between = (a: number, b: number) => Math.max(0, Math.floor((b - a) / 0.05) + 1)

/** Outside along the walls of the house */
function wallLines(level: Level): Line[] {
  const out: Line[] = []
  for (const r of level.rooms) {
    if (isOutdoor(r)) continue
    for (const w of wallRuns(r, level.rooms)) {
      if (w.interior) continue
      const off = w.side === 'front' || w.side === 'right' ? OFF : -OFF
      const from = w.a0 + 0.36
      out.push({ at: (k) => (w.horizontal ? { x: from + k * 0.05, z: w.line + off } : { x: w.line + off, z: from + k * 0.05 }), count: between(from, w.a1 - 0.36), rot: TURN[w.side] })
    }
  }
  return out
}

/** Beside the street, on the ground of the house: along the edges of roads, sidewalks and parking lots. The lids open toward it */
function streetLines(level: Level): Line[] {
  return level.rooms.filter(isStreetSurface).flatMap((r) =>
    rectsOf(r).flatMap((q): Line[] => {
      const x = q.x + 0.36
      const z = q.z + 0.36
      const [nx, nz] = [between(x, q.x + q.w - 0.36), between(z, q.z + q.d - 0.36)]
      return [
        { at: (k) => ({ x: x + k * 0.05, z: q.z - OFF }), count: nx, rot: TURN.front },
        { at: (k) => ({ x: x + k * 0.05, z: q.z + q.d + OFF }), count: nx, rot: TURN.back },
        { at: (k) => ({ x: q.x - OFF, z: z + k * 0.05 }), count: nz, rot: TURN.right },
        { at: (k) => ({ x: q.x + q.w + OFF, z: z + k * 0.05 }), count: nz, rot: TURN.left },
      ]
    }),
  )
}

/** Straight ahead of a place, across the way: rows at these distances */
function rowsAhead(from: { x: number; z: number }, dir: { x: number; z: number }, distances: number[]): Line[] {
  const rot = Math.atan2(dir.x, dir.z)
  const start = { x: from.x - dir.z * 8, z: from.z + dir.x * 8 }
  return distances.map((d) => ({ at: (k) => ({ x: start.x + dir.x * d + dir.z * k * 0.05, z: start.z + dir.z * d - dir.x * k * 0.05 }), count: 320, rot }))
}
/** How far it is from a place to the end of the driveway or lawn it lies on; null: it lies on open ground */
function toEnd(level: Level, p: { x: number; z: number }, dir: { x: number; z: number }) {
  const q = level.rooms.filter((r) => isOutdoor(r) && r.type === 'garden').flatMap(rectsOf).find((r) => inside(r, p.x, p.z))
  if (!q) return null
  return dir.x > 0 ? q.x + q.w - p.x : dir.x < 0 ? p.x - q.x : dir.z > 0 ? q.z + q.d - p.z : p.z - q.z
}

/** The direction something faces, along one of the axes */
function straight(rot: number) {
  const [x, z] = [Math.sin(rot), Math.cos(rot)]
  return Math.abs(x) > Math.abs(z) ? { x: Math.sign(x), z: 0 } : { x: 0, z: Math.sign(z) }
}

const known = new WeakMap<Level, Map<string, BinPlan[]>>()

/** Places of these bins around the house on its ground floor; without a house there are none */
export function planBins(level: Level, bins: WasteBin[]): BinPlan[] {
  const key = JSON.stringify(bins)
  const had = known.get(level)?.get(key)
  if (had) return had
  const plan = place(level, bins)
  if (!known.has(level)) known.set(level, new Map())
  known.get(level)!.set(key, plan)
  return plan
}

function place(level: Level, bins: WasteBin[]): BinPlan[] {
  if (!level.rooms.some((r) => !isOutdoor(r)) || !bins.length) return []
  // The bins the plan has already
  const own: (Item | null)[] = []
  for (const b of bins) {
    const color = (it: Item) => OWN[b.kind].indexOf((it.body ?? BIN_COLOR.mixed).toLowerCase())
    own.push(
      level.items
        .filter((it) => it.kind === 'wheelieBin' && !own.includes(it) && color(it) >= 0)
        .sort((x, y) => color(x) - color(y))[0] ?? null,
    )
  }
  const g = groundGrid(level, own.flatMap((it) => (it ? [it.id] : [])))
  const clear = keepClear(level)
  const front = frontDoor(level.items, level.rooms)
  const house = bounds(level.rooms.filter((r) => !isOutdoor(r)))
  const door = front ? besideDoor(front.door, -front.side, 0.6) : { x: (house.minX + house.maxX) / 2, z: house.maxZ + 0.6 }
  const out = straight(front ? front.door.rot + (front.side > 0 ? Math.PI : 0) : 0)
  const street = level.rooms.filter(isStreetSurface).flatMap(rectsOf)
  // A little more room to stand than to roll past
  const roomy = (x: number, z: number) => [-0.08, 0.08].every((d) => isFree(g, x + d, z, true) && isFree(g, x, z + d, true))
  const stands = (x: number, z: number) => roomy(x, z) && !clear.some((r) => inside(r, x, z)) && !street.some((r) => inside(r, x, z))
  const far = (p: { x: number; z: number }, q: { x: number; z: number }) => Math.hypot(p.x - q.x, p.z - q.z)

  // At the house: those that are added stand in a row by the wall; where the walls have no room, in the open
  const added = own.filter((it) => !it).length
  // The home is mostly seen from the front right: behind it nobody would find them
  const hidden = (p: { x: number; z: number }) => (p.z < house.minZ || p.x < house.minX ? 5 : 0)
  const row = added
    ? (rowOf(wallLines(level), added, stands, (p) => far(p, door) + hidden(p)) ??
      rowOf(rowsAhead(door, out, [1.2, 2, 3, 4]), added, stands, (p) => far(p, door)) ??
      Array.from({ length: added }, (_, i) => ({ x: door.x + out.z * (1.4 + i * ROW) + out.x, z: door.z - out.x * (1.4 + i * ROW) + out.z, rot: Math.atan2(out.x, out.z) })))
    : []
  let taken = 0
  const homes = own.map((it): BinPlace => (it ? { x: it.x, z: it.z, rot: it.rot } : row[taken++]))

  // At the street: the nearest edge of it that no fence cuts off; without one at the end of the driveway, or a few steps ahead
  const start = { x: homes.reduce((a, p) => a + p.x, 0) / homes.length, z: homes.reduce((a, p) => a + p.z, 0) / homes.length }
  const ahead = row.length ? straight(row[0].rot) : out
  const end = toEnd(level, start, ahead)
  const reach = (x: number, z: number, line: Line) => {
    // Nothing stands between the bin and the street
    const on = OFF - 0.1
    return stands(x, z) && isFree(g, x + Math.sin(line.rot) * on, z + Math.cos(line.rot) * on, true)
  }
  const near = (p: { x: number; z: number }) => far(p, start) + far(p, door) * 0.4
  /** The point straight ahead of the bins that is as far away */
  const along = (p: { x: number; z: number }) => (ahead.x ? { x: p.x, z: start.z } : { x: start.x, z: p.z })
  const options = [
    () => (street.length ? rowOf(streetLines(level), bins.length, reach, (p) => (far(p, door) > FAR ? Infinity : near(p))) : null),
    () => (end != null && end > 3 ? rowOf(rowsAhead(start, ahead, [0.55, 0.9, 1.5, 2.5].map((d) => Math.min(end, 16) - d)), bins.length, stands, (p) => -0.7 * far(p, start) + far(p, along(p))) : null),
    () => rowOf(rowsAhead(start, ahead, [4, 3.5, 5, 3, 6, 2.5, 7]), bins.length, stands, (p) => Math.abs(far(start, along(p)) - 4) + far(p, along(p))),
  ]
  for (const option of options) {
    const found = option()
    if (!found) continue
    // In the order they stand in at the house, or they would cross each other's way
    const across = (p: BinPlace) => p.x * Math.cos(found[0].rot) - p.z * Math.sin(found[0].rot)
    const order = homes.map((_, i) => i).sort((i, j) => across(homes[i]) - across(homes[j]))
    const sorted = [...found].sort((p, q) => across(p) - across(q))
    const ends = homes.map((_, i) => sorted[order.indexOf(i)])
    const ways = homes.map((h, i) => findPath(g, h, ends[i], true, { close: true }))
    if (ways.some((w) => !w) && option !== options[options.length - 1]) continue
    return bins.map((bin, i) => ({ ...bin, item: own[i]?.id ?? null, home: homes[i], street: ends[i], way: [...(ways[i] ?? []).slice(0, -1), { x: ends[i].x, z: ends[i].z }] }))
  }
  // No room anywhere: they stay where they are
  return bins.map((bin, i) => ({ ...bin, item: own[i]?.id ?? null, home: homes[i], street: homes[i], way: [] }))
}
