import { t, tc } from '@/i18n'
import { CATALOG, OPTIONS, sizeOf, windowSize, WINDOW_BOTTOM } from './catalog'
import type { Compartment } from './containers'
import { counterSink, islandParts, SINK_W, SLOT_W } from './counter'
import { roomAt } from './geometry'
import type { Item, ItemKind, Kitchen, Room } from './types'

/*
 * Kitchens out of elements. A counter and an island are rows of sections under one worktop (Item.kitchen.base): cabinets with
 * doors or drawers, a sink, a hob, an oven, a dishwasher... Above a counter hangs one wall cabinet per section (Kitchen.wall).
 * L and U counters have a row along each side wall too. A single element is a counter with one section, so elements stand next
 * to each other and next to a whole counter without a seam. Plans from before have no sections: doors, and the sink where it
 * was (model/counter.ts). Pure geometry; drawn by scene/kit/kitchen.tsx, chosen on the card in ui/KitchenEdit.tsx.
 * Left and right are those of somebody standing in front of it, which are its own -x and +x.
 */

export type BaseUnit = 'doors' | 'drawers' | 'sink' | 'hob' | 'range' | 'oven' | 'dishwasher' | 'wine' | 'open' | 'rack' | 'bins' | 'gap'
export type WallUnit = 'door' | 'glass' | 'shelf' | 'hood' | 'chimney' | 'none'

export const BASE_UNITS: [BaseUnit, string][] = [
  ['doors', tc('cabinet', 'Doors')],
  ['drawers', t('Drawers')],
  ['sink', t('Sink')],
  ['hob', t('Hob')],
  ['range', t('Hob and oven')],
  ['oven', t('Oven')],
  ['dishwasher', t('Dishwasher')],
  ['wine', t('Wine fridge')],
  ['open', t('Open shelves')],
  ['rack', t('Bottle rack')],
  ['bins', t('Waste bins')],
  ['gap', t('Free space')],
]
export const WALL_UNITS: [WallUnit, string][] = [
  ['door', tc('cabinet', 'Doors')],
  ['glass', t('Glass doors')],
  ['shelf', t('Open shelves')],
  ['hood', t('Built-in hood')],
  ['chimney', t('Chimney hood')],
  ['none', t('Nothing')],
]

/** Depth of the cabinets (m): the row along a side wall starts that far from the corner */
export const UNIT_D = 0.6
/** How wide a section is by itself (m). Machines and the sink stay that wide, the others share what is left of the length. */
const WIDTH: Record<BaseUnit, number> = { doors: 0.6, drawers: 0.6, sink: 0.6, hob: 0.6, range: 0.6, oven: 0.6, dishwasher: 0.6, wine: 0.4, open: 0.4, rack: 0.3, bins: 0.45, gap: 0.6 }
const SOFT: BaseUnit[] = ['doors', 'drawers', 'open', 'bins', 'gap']
const isBase = (k: string): k is BaseUnit => Object.hasOwn(WIDTH, k)
const isWall = (k: string): k is WallUnit => WALL_UNITS.some(([u]) => u === k)

export interface Section<T = BaseUnit> {
  type: T
  /** Middle and width along its row (m) */
  x: number
  w: number
}

/** Sections next to each other from a to b: the machines keep their width, the others stretch; where that gets too narrow all shrink alike */
export function layUnits(units: string[], a: number, b: number): Section[] {
  const types = units.map((k): BaseUnit => (isBase(k) ? k : 'doors'))
  const own = (k: BaseUnit) => WIDTH[k]
  const all = types.reduce((s, k) => s + own(k), 0)
  const firm = types.reduce((s, k) => s + (SOFT.includes(k) ? 0 : own(k)), 0)
  const soft = all - firm
  const stretch = soft > 0 ? (b - a - firm) / soft : 0
  let x = a
  return types.map((type) => {
    const w = stretch < 0.5 ? (own(type) * (b - a)) / all : SOFT.includes(type) ? own(type) * stretch : own(type)
    x += w
    return { type, x: x - w / 2, w }
  })
}

/** How wide a section may get before it takes another one beside it (m); alone in its row it may be wider */
const WIDEST: Record<BaseUnit, number> = { doors: 0.95, drawers: 0.95, sink: 1, hob: 1, range: 0.75, oven: 0.75, dishwasher: 0.75, wine: 0.6, open: 0.95, rack: 0.45, bins: 0.6, gap: 0.95 }

/** No section gets narrower than this part of its own width */
const NARROW = 0.66

/** A section and the wall cabinet above it (none in an arm or an island) */
interface Stack {
  base: string
  wall?: string
}
/**
 * The same row for another length: what stretches gets another neighbor when it would be too wide, and goes when it would be too
 * narrow; machines go last. atStart: the row's free end is its first section (the arm along the left wall).
 */
function fitRow(row: Stack[], length: number, atStart = false): Stack[] {
  let out = [...row]
  const widths = () => layUnits(out.map((s) => s.base), 0, length)
  const count = (k: string) => out.filter((s) => s.base === k).length
  const tooWide = () => {
    const now = widths()
    if (now.length === 1) return now[0].w > (WIDEST[now[0].type] >= 0.95 ? 1.25 : WIDEST[now[0].type])
    return now.some((s) => s.w > WIDEST[s.type])
  }
  while (out.length < 12 && tooWide()) {
    const next = atStart ? out[0] : out.at(-1)!
    // A bar of free places or a row of shelves goes on as it is, everything else gets cabinets with doors and drawers in turn
    const same = (next.base === 'gap' || next.base === 'open') && out.every((s) => s.base === next.base)
    const one: Stack = { base: same ? next.base : count('drawers') < count('doors') ? 'drawers' : 'doors', ...(next.wall == null ? {} : { wall: next.wall === 'hood' || next.wall === 'chimney' ? 'door' : next.wall }) }
    out = atStart ? [one, ...out] : [...out, one]
  }
  while (out.length > 1) {
    const now = widths()
    if (now.every((s) => s.w >= WIDTH[s.type] * NARROW)) break
    const order = now.map((s, i) => ({ i, soft: SOFT.includes(s.type) ? 0 : 1 })).sort((p, q) => p.soft - q.soft || (atStart ? p.i - q.i : q.i - p.i))
    out = out.filter((_, i) => i !== order[0].i)
  }
  return out
}
export const fitUnits = (units: string[], length: number, atStart = false) => fitRow(units.map((base) => ({ base })), length, atStart).map((s) => s.base)

/** How long a row of these sections is by itself (m) */
export const ownLength = (units: string[]) => units.reduce((s, k) => s + (isBase(k) ? WIDTH[k] : 0.6), 0)

export type RunId = 'base' | 'left' | 'right'
/** A row of sections: its middle in the item's frame, how it is turned (about y), its length, and its sections along its own x (fronts to its +z) */
export interface Run {
  id: RunId
  x: number
  z: number
  turn: number
  len: number
  /** Whether its left or its right end runs into a corner: a blind part of UNIT_D there belongs to the main row */
  corner: { left: boolean; right: boolean }
  sections: Section[]
}

type Piece = Pick<Item, 'kind' | 'len' | 'len2' | 'variant' | 'kitchen' | 'sink' | 'dishwasher'>

/** Doors about half a meter wide from a to b */
const doorsOver = (a: number, b: number): Section[] => {
  const n = b - a < 0.1 ? 0 : Math.max(1, Math.round((b - a) / 0.5))
  return Array.from({ length: n }, (_, i) => ({ type: 'doors' as const, x: a + ((b - a) / n) * (i + 0.5), w: (b - a) / n }))
}
/** A row without sections of its own: doors, and machines at fixed places; what is left beside one of them and too narrow for a door belongs to it */
function rowAround(a: number, b: number, fixed: Section[]): Section[] {
  const out: Section[] = []
  let from = a
  for (const [i, f] of [...fixed].sort((p, q) => p.x - q.x).entries()) {
    let [f0, f1] = [f.x - f.w / 2, f.x + f.w / 2]
    if (f0 - from < 0.25) f0 = from
    else out.push(...doorsOver(from, f0))
    if (i === fixed.length - 1 && b - f1 < 0.25) f1 = b
    out.push({ ...f, x: (f0 + f1) / 2, w: f1 - f0 })
    from = f1
  }
  return [...out, ...doorsOver(from, b)]
}

export const hasLeftArm = (variant?: string) => variant === 'lLeft' || variant === 'u'
export const hasRightArm = (variant?: string) => variant === 'lRight' || variant === 'u'
/** Length of an arm of an L or U counter, from the back wall (Item.len2) */
export const armLength = (len2?: number) => Math.max(UNIT_D + 0.2, len2 ?? 1.8)

/** The rows of a counter, an island or a sink cabinet. sinkAt: where the sink of a counter without sections is (model/counter.ts > counterSink) */
export function runsOf(it: Piece, sinkAt: number | null = null): Run[] {
  const L = it.len ?? CATALOG[it.kind].size[0]
  const k = it.kitchen
  const straight = { left: false, right: false }
  if (it.kind === 'kitchenIsland') {
    const D = Math.max(UNIT_D, it.len2 ?? CATALOG.kitchenIsland.size[1])
    const { sink, dish } = islandParts(L, it.sink, it.dishwasher)
    const fixed: Section[] = [...(sink == null ? [] : [{ type: 'sink' as const, x: sink, w: SLOT_W }]), ...(dish == null ? [] : [{ type: 'dishwasher' as const, x: dish, w: SLOT_W }])]
    return [{ id: 'base', x: 0, z: D / 2 - UNIT_D / 2, turn: 0, len: L, corner: straight, sections: k?.base?.length ? layUnits(k.base, -L / 2, L / 2) : rowAround(-L / 2, L / 2, fixed) }]
  }
  if (it.kind === 'sink') return [{ id: 'base', x: 0, z: 0, turn: 0, len: L, corner: straight, sections: [{ type: 'sink', x: 0, w: L }] }]
  const corner = { left: hasLeftArm(it.variant), right: hasRightArm(it.variant) }
  const [a, b] = [-L / 2 + (corner.left ? UNIT_D : 0), L / 2 - (corner.right ? UNIT_D : 0)]
  const main = k?.base?.length ? layUnits(k.base, a, b) : rowAround(a, b, sinkAt == null ? [] : [{ type: 'sink', x: sinkAt, w: Math.max(SLOT_W, SINK_W) }])
  const out: Run[] = [{ id: 'base', x: 0, z: 0, turn: 0, len: L, corner, sections: main }]
  const arm = armLength(it.len2) - UNIT_D
  for (const side of ['left', 'right'] as const) {
    if (!corner[side]) continue
    const s = side === 'right' ? 1 : -1
    const units = k?.[side]
    out.push({ id: side, x: s * (L / 2 - UNIT_D / 2), z: UNIT_D / 2 + arm / 2, turn: (-s * Math.PI) / 2, len: arm, corner: straight, sections: units?.length ? layUnits(units, -arm / 2, arm / 2) : doorsOver(-arm / 2, arm / 2) })
  }
  return out
}

/** The rows of an item of the plan */
export const kitchenRuns = (items: Item[], it: Item) => runsOf(it, it.kitchen?.base?.length ? null : counterSink(items, it))

/** Where the sink of the main row is along the item's x; null without one */
export function sinkOf(items: Item[], it: Item): number | null {
  if (!it.kitchen?.base?.length) return counterSink(items, it)
  return kitchenRuns(items, it)[0].sections.find((s) => s.type === 'sink')?.x ?? null
}

/** A point of a row in the item's frame */
export const fromRun = (r: Run, x: number, z: number) => ({ x: r.x + x * Math.cos(r.turn) + z * Math.sin(r.turn), z: r.z - x * Math.sin(r.turn) + z * Math.cos(r.turn) })

/* ---------- above the counter ---------- */

/** A stretch of the wall above a counter where something else is: a window, a wall cabinet or a hood of its own */
export interface Taken {
  a: number
  b: number
  window?: boolean
}
const COOKS: string[] = ['hob', 'range']
/** What hangs above a section when nothing is chosen: a hood where one cooks, doors elsewhere */
export const wallUnitAbove = (base: string): WallUnit => (COOKS.includes(base) ? 'hood' : 'door')

/** The wall cabinets of a counter: one above each section, and over the corner of an L. Where something else hangs or a window is there is none. */
export function wallSections(it: Piece, main: Run, taken: Taken[] = []): Section<WallUnit>[] {
  const chosen = it.kitchen?.wall
  const out = main.sections.map((s, i): Section<WallUnit> => ({ x: s.x, w: s.w, type: chosen?.[i] && isWall(chosen[i]) ? (chosen[i] as WallUnit) : chosen?.length ? 'none' : wallUnitAbove(s.type) }))
  const over = (n?: Section<WallUnit>): WallUnit => (n?.type === 'door' || n?.type === 'glass' ? 'door' : 'none')
  if (main.corner.left) out.unshift({ x: -main.len / 2 + UNIT_D / 2, w: UNIT_D, type: over(out[0]) })
  if (main.corner.right) out.push({ x: main.len / 2 - UNIT_D / 2, w: UNIT_D, type: over(out.at(-1)) })
  return out.map((s) => (taken.some((k) => k.a < s.x + s.w / 2 - 0.03 && k.b > s.x - s.w / 2 + 0.03) ? { ...s, type: 'none' } : s))
}

/** Sections of a wall cabinet (wallCabinet) */
export function cabinetSections(it: Piece): Section<WallUnit>[] {
  const L = it.len ?? CATALOG.wallCabinet.size[0]
  const units = it.kitchen?.wall?.filter(isWall)
  const n = units?.length || Math.max(1, Math.round(L / 0.6))
  return Array.from({ length: n }, (_, i) => ({ type: units?.[i] ?? 'door', x: -L / 2 + (L / n) * (i + 0.5), w: L / n }))
}
/** The same number of sections for another width of a wall cabinet */
export function fitWall(units: string[], length: number): string[] {
  const n = Math.max(1, Math.round(length / 0.6))
  return Array.from({ length: length / units.length > 0.95 || length / units.length < 0.35 ? n : units.length }, (_, i) => units[Math.min(i, units.length - 1)])
}

/** Bottom and height of wall cabinets (m): the usual ones, or up to the ceiling (wallCabinet, Item.variant 'high') */
export const WALL_UNIT_Y = 1.65
export const wallUnitHeight = (variant?: string) => (variant === 'high' ? 0.9 : 0.6)

/** What takes the wall behind a counter above its worktop, along the counter's x */
export function wallTaken(items: Item[], c: Item): Taken[] {
  const L = sizeOf(c.kind, c.len)[0]
  const [cs, sn] = [Math.cos(c.rot), Math.sin(c.rot)]
  const out: Taken[] = []
  for (const it of items) {
    const window = it.kind === 'window'
    if (!window && it.kind !== 'wallCabinet' && it.kind !== 'cookerHood') continue
    const [dx, dz] = [it.x - c.x, it.z - c.z]
    const x = dx * cs - dz * sn
    const z = dx * sn + dz * cs
    const turned = Math.abs(Math.sin(it.rot - c.rot))
    // On the wall right behind it; a window is set into the wall from either side
    if (turned > 0.1 || z > 0.05 || z < -0.75 || (!window && Math.cos(it.rot - c.rot) < 0)) continue
    const size = window ? windowSize(it) : null
    if (size && (WINDOW_BOTTOM + (it.y ?? 0) > 2.2 || WINDOW_BOTTOM + (it.y ?? 0) + size.h < 1.35)) continue
    const half = (size?.w ?? sizeOf(it.kind, it.len)[0]) / 2
    if (x + half > -L / 2 && x - half < L / 2) out.push({ a: x - half, b: x + half, ...(window ? { window } : {}) })
  }
  return out
}

/* ---------- changing it ---------- */

/** Kinds made of sections that can be chosen */
export const HAS_UNITS: ItemKind[] = ['kitchenCounter', 'kitchenIsland', 'wallCabinet']
/** What an item is made of, as lists from left to right: chosen on the card, or what an older plan shows */
export interface Units {
  base: string[]
  wall: string[]
  left: string[]
  right: string[]
}
export function unitsOf(items: Item[], it: Item): Units {
  if (it.kind === 'wallCabinet') return { base: [], wall: cabinetSections(it).map((s) => s.type), left: [], right: [] }
  const runs = kitchenRuns(items, it)
  const of = (id: RunId): string[] => runs.find((r) => r.id === id)?.sections.map((s) => s.type) ?? []
  const base = of('base')
  const chosen = it.kitchen?.wall
  const wall = base.map((k, i) => (chosen?.length ? (isWall(chosen[i] ?? '') ? chosen[i] : 'none') : wallUnitAbove(k)))
  return { base, wall: it.kind === 'kitchenCounter' ? wall : [], left: of('left'), right: of('right') }
}
/** One section: its row, its place in it from the left, and whether the wall cabinet above it is meant */
export interface PickedSection {
  row: RunId
  i: number
  up: boolean
}
/** The section at a point of an item, in its own frame; null beside them (a corner) */
export function sectionAt(items: Item[], it: Item, x: number, y: number, z: number): PickedSection | null {
  const find = (all: Section<string>[], at: number) => all.findIndex((s) => Math.abs(at - s.x) <= s.w / 2)
  if (it.kind === 'wallCabinet') {
    const i = find(cabinetSections(it), x)
    return i < 0 ? null : { row: 'base', i, up: true }
  }
  const runs = kitchenRuns(items, it)
  const up = it.kind === 'kitchenCounter' && y > 1.45
  for (const r of up ? runs.slice(0, 1) : runs) {
    const [dx, dz] = [x - r.x, z - r.z]
    const along = dx * Math.cos(r.turn) - dz * Math.sin(r.turn)
    const across = dx * Math.sin(r.turn) + dz * Math.cos(r.turn)
    if (Math.abs(across) > UNIT_D / 2 + 0.06) continue
    const i = find(r.sections, along)
    if (i >= 0) return { row: r.id, i, up }
  }
  return null
}
/** What opens of a section: its doors, of drawers the top one (the units of kitchenInterior and scene/kit/kitchen.tsx) */
export function unitOf(items: Item[], it: Item, p: PickedSection): string {
  if (p.up) return `w${p.i}`
  const type = kitchenRuns(items, it).find((r) => r.id === p.row)?.sections[p.i]?.type
  return `${{ base: 'b', left: 'l', right: 'r' }[p.row]}${p.i}${type === 'drawers' ? ':2' : type === 'hob' ? ':1' : ''}`
}
/** The section a door or drawer belongs to */
export const sectionOfUnit = (unit: string): PickedSection => ({ row: unit[0] === 'l' ? 'left' : unit[0] === 'r' ? 'right' : 'base', i: parseInt(unit.slice(1)), up: unit[0] === 'w' })
/** What has a door or a drawer, and where the fronts of three drawers meet (scene/kit/kitchen.tsx) */
const OPENING: string[] = ['doors', 'drawers', 'sink', 'hob', 'range', 'oven', 'dishwasher', 'bins', 'door', 'glass']
const DRAWER_EDGES = [0.361, 0.645]
/** What opens where one presses: the doors of that section, of its drawers the one at that height; null where nothing does */
export function unitAt(items: Item[], it: Item, x: number, y: number, z: number): string | null {
  const p = sectionAt(items, it, x, y, z)
  if (!p) return null
  if (p.up) {
    const s = (it.kind === 'wallCabinet' ? cabinetSections(it) : wallSections(it, kitchenRuns(items, it)[0], wallTaken(items, it)))[p.i]
    return s && OPENING.includes(s.type) ? `w${p.i}` : null
  }
  const type = kitchenRuns(items, it).find((r) => r.id === p.row)?.sections[p.i]?.type
  if (!type || !OPENING.includes(type)) return null
  const unit = `${{ base: 'b', left: 'l', right: 'r' }[p.row]}${p.i}`
  const row = DRAWER_EDGES.filter((e) => y > e).length
  return type === 'drawers' ? `${unit}:${row}` : type === 'hob' ? `${unit}:${Math.min(1, row)}` : unit
}
/** The space a section takes, in the item's frame: middle, size (along its row, up, deep) and how it is turned */
export function sectionBox(items: Item[], it: Item, p: PickedSection): { x: number; y: number; z: number; size: [number, number, number]; turn: number } | null {
  const h = wallUnitHeight(it.kind === 'wallCabinet' ? it.variant : undefined)
  if (it.kind === 'wallCabinet') {
    const s = cabinetSections(it)[p.i]
    return s ? { x: s.x, y: WALL_UNIT_Y + h / 2 + (it.y ?? 0), z: 0, size: [s.w, h, 0.38], turn: 0 } : null
  }
  const r = kitchenRuns(items, it).find((k) => k.id === p.row)
  const s = r?.sections[p.i]
  if (!r || !s) return null
  if (p.up) return { x: s.x, y: WALL_UNIT_Y + h / 2, z: -0.13, size: [s.w, h, 0.38], turn: 0 }
  return { ...fromRun(r, s.x, 0), y: 0.455, size: [s.w, 0.91, UNIT_D + 0.04], turn: r.turn }
}

/** What to store for them; a sink or dishwasher of a plan from before is a section from now on */
export function withUnits(it: Item, u: Units): Partial<Item> {
  const { base: _b, wall: _w, left: _l, right: _r, ...look } = it.kitchen ?? {}
  if (it.kind === 'wallCabinet') return { kitchen: { ...look, wall: u.wall } }
  return { sink: undefined, dishwasher: undefined, kitchen: { ...look, base: u.base, ...(it.kind === 'kitchenCounter' ? { wall: u.wall } : {}), ...(u.left.length ? { left: u.left } : {}), ...(u.right.length ? { right: u.right } : {}) } }
}

/** Another type for one section. The wall cabinet above goes along while it is the one that belongs there: a hood over a hob, doors elsewhere. */
export function changeUnit(u: Units, row: RunId, i: number, type: string): Units {
  const next = { ...u, [row]: u[row].map((k, n) => (n === i ? type : k)) }
  if (row === 'base' && u.wall[i] === wallUnitAbove(u.base[i])) next.wall = u.wall.map((k, n) => (n === i ? wallUnitAbove(type) : k))
  return next
}
const without = (all: string[], i: number) => all.filter((_, n) => n !== i)
const swapped = (all: string[], i: number, k: number) => all.map((v, n) => (n === i ? all[k] : n === k ? all[i] : v))
export const dropUnit = (u: Units, row: RunId, i: number): Units => ({ ...u, [row]: without(u[row], i), ...(row === 'base' ? { wall: without(u.wall, i) } : {}) })
export const swapUnits = (u: Units, row: RunId, i: number, k: number): Units => ({ ...u, [row]: swapped(u[row], i, k), ...(row === 'base' && u.wall.length ? { wall: swapped(u.wall, i, k) } : {}) })
/** Another section at place i of a row; above it what its neighbor has */
export function putUnit(u: Units, row: RunId, i: number, type: string): Units {
  const put = (all: string[], k: string) => [...all.slice(0, i), k, ...all.slice(i)]
  const beside = u.wall[Math.min(i, u.wall.length - 1)]
  return { ...u, [row]: put(u[row], type), ...(row === 'base' && u.wall.length ? { wall: put(u.wall, beside === 'hood' || beside === 'chimney' ? 'door' : beside) } : {}) }
}

/** The sections for another size or shape: a corner takes its part of the main row, an arm that changes sides is mirrored. atStart: its left end is the one that moves. */
export function fitted(it: Item, u: Units, size: Partial<Pick<Item, 'len' | 'len2' | 'variant'>>, atStart = false): Units {
  const next = { ...it, ...size }
  const L = next.len ?? CATALOG[it.kind].size[0]
  if (it.kind === 'wallCabinet') return { ...u, wall: fitWall(u.wall, L) }
  const counter = it.kind === 'kitchenCounter'
  const [l, r] = [counter && hasLeftArm(next.variant), counter && hasRightArm(next.variant)]
  const main = fitRow(u.base.map((base, i) => ({ base, wall: u.wall[i] })), L - (Number(l) + Number(r)) * UNIT_D, l === r ? atStart : r)
  const arm = armLength(next.len2) - UNIT_D
  const side = (mine: string[], other: string[], others: boolean, start: boolean) => fitUnits(mine.length ? mine : other.length && !others ? [...other].reverse() : ['doors'], arm, start)
  return { base: main.map((s) => s.base), wall: counter ? main.map((s) => s.wall ?? 'none') : [], left: l ? side(u.left, u.right, r, true) : [], right: r ? side(u.right, u.left, l, false) : [] }
}
/** Shortest counter of a shape (m): its corners and a narrow section */
export const minLength = (variant?: string) => Math.round(((Number(hasLeftArm(variant)) + Number(hasRightArm(variant))) * UNIT_D + (hasLeftArm(variant) || hasRightArm(variant) ? 0.4 : 0.3)) * 100) / 100
/** Whether every section has room in a row of this length */
export const roomFor = (units: string[], length: number) => layUnits(units, 0, length).every((s) => s.w >= WIDTH[s.type] * NARROW)

/* ---------- its machines ---------- */

const MACHINES: Partial<Record<string, ItemKind[]>> = { hob: ['stove'], range: ['stove', 'oven'], oven: ['oven'], dishwasher: ['dishwasher'], wine: ['wineFridge'], hood: ['cookerHood'], chimney: ['cookerHood'] }

/** Kinds of machines built into a counter, an island or a wall cabinet */
export function builtIn(it: Piece): ItemKind[] {
  if (it.kind === 'wallCabinet') return [...new Set(cabinetSections(it).flatMap((s) => MACHINES[s.type] ?? []))]
  if (it.kind !== 'kitchenCounter' && it.kind !== 'kitchenIsland') return []
  const runs = runsOf(it)
  const above = it.kind === 'kitchenCounter' ? wallSections(it, runs[0]) : []
  return [...new Set([...runs.flatMap((r) => r.sections), ...above].flatMap((s) => MACHINES[s.type] ?? []))]
}

/** Words for a cooker hood (names and ids of entities, lower case) */
export const HOOD = /davlumbaz|aspirator(?!e)|\bhood\b|rangehood|cookerhood|dunstabzug|(abzugs|dunst|insel|kamin|wand|decken|einbau)haube|campana (extractora|de (la )?(cocina|isla|pared))|\bhotte\b|\bcappa\b|(afzuig|wasem|eiland|schouw|inbouw)kap\b|\bokapu?\b|\bcoifa\b|exaustor de cozinha|\bnap[aeo]\b|вытяжк|(レンジ|アイランド|キッチン)フード|후드|油烟机|चिमनी|हुड/

/** Whether a bound light is the lamp of the hood built into it, by its id */
const isHoodLamp = (id: string, present: ItemKind[]) => present.includes('cookerHood') && id.startsWith('light.') && HOOD.test(id.slice(6).replace(/_/g, ' '))

/**
 * Which of the bound entities lights the strip below the wall cabinets or in the plinth: the one picked on the card, else a light that
 * is not the hood's, else the main entity when it is a plug and no machine is built in that it could belong to.
 */
export function stripLamp(ids: string[], present: ItemKind[], picked?: string): string | undefined {
  if (picked && ids.includes(picked)) return picked
  return ids.find((id) => id.startsWith('light.') && !isHoodLamp(id, present)) ?? (present.every((k) => k === 'cookerHood') && /^(switch|input_boolean)\./.test(ids[0] ?? '') ? ids[0] : undefined)
}
/** The lamp of a hood built into it */
export const hoodLamp = (ids: string[], present: ItemKind[]) => ids.find((id) => isHoodLamp(id, present))

/** A place on a kitchen item in its own frame, and which way it is turned */
export interface Place {
  x: number
  y: number
  z: number
  turn: number
}
/** Where its LED strips are: below the wall cabinets or in the plinth of every row; half: half their length */
export function stripsOf(items: Item[], it: Item): (Place & { half: number })[] {
  if (!it.led || it.led === 'none') return []
  if (it.led === 'plinth') return kitchenRuns(items, it).map((r) => ({ ...fromRun(r, 0, 0.3), y: 0.05, turn: r.turn, half: r.len / 2 - 0.02 }))
  const above = (it.kind === 'wallCabinet' ? cabinetSections(it) : wallSections(it, kitchenRuns(items, it)[0], wallTaken(items, it))).filter((s) => s.type === 'door' || s.type === 'glass' || s.type === 'shelf')
  if (!above.length) return []
  const [a, b] = [Math.min(...above.map((s) => s.x - s.w / 2)), Math.max(...above.map((s) => s.x + s.w / 2))]
  return [{ x: (a + b) / 2, y: 1.6, z: 0.02, turn: 0, half: (b - a) / 2 - 0.02 }]
}
/** Where hoods are built into its wall cabinets */
export function hoodsOf(items: Item[], it: Item): Place[] {
  const above = it.kind === 'wallCabinet' ? cabinetSections(it) : it.kind === 'kitchenCounter' ? wallSections(it, kitchenRuns(items, it)[0], wallTaken(items, it)) : []
  return above.filter((s) => s.type === 'hood' || s.type === 'chimney').map((s) => ({ x: s.x, y: 1.66, z: 0.05, turn: 0 }))
}

/** The cooker, or the counter or island with a hob, right below a hood at (x, z) */
export function cookerBelow(items: Item[], x: number, z: number): Item | undefined {
  const near = (px: number, pz: number) => Math.hypot(px - x, pz - z) < 0.6
  return items.find((it) => {
    if (it.kind === 'stove') return near(it.x, it.z)
    if (it.kind !== 'kitchenCounter' && it.kind !== 'kitchenIsland') return false
    if (!builtIn(it).includes('stove')) return false
    const [cs, sn] = [Math.cos(it.rot), Math.sin(it.rot)]
    return kitchenRuns(items, it).some((r) => r.sections.some((s) => (s.type === 'hob' || s.type === 'range') && near(...(({ x: lx, z: lz }) => [it.x + lx * cs + lz * sn, it.z - lx * sn + lz * cs] as [number, number])(fromRun(r, s.x, 0)))))
  })
}

/* ---------- one look for the whole kitchen ---------- */

/** Kinds with cabinet fronts, and those that also have a worktop */
export const KITCHEN_LOOK: ItemKind[] = ['kitchenCounter', 'kitchenIsland', 'tallCabinet', 'wallCabinet', 'sink', 'dishwasher', 'oven']
const WITH_TOP: ItemKind[] = ['kitchenCounter', 'kitchenIsland', 'sink', 'dishwasher', 'oven']

/** Colors of the worktop, the fronts and the wall cabinets, and how the fronts look: only what the kind it was taken from has */
export type KitchenLook = Partial<Pick<Item, 'top' | 'body'> & Pick<Kitchen, 'front' | 'metal' | 'upper'>>

export function lookOfKitchen(it: Pick<Item, 'kind' | 'kitchen' | 'top' | 'body'>): KitchenLook {
  const own = OPTIONS[it.kind]
  const style = { front: it.kitchen?.front, metal: it.kitchen?.metal }
  if (it.kind === 'wallCabinet') return { upper: it.body ?? own?.bodyDef, ...style }
  // A built-in dishwasher has the color of the cabinets
  const body = it.body ?? own?.bodyBy?.built?.def ?? own?.bodyDef
  return { body, ...style, ...(WITH_TOP.includes(it.kind) ? { top: it.top ?? own?.topDef } : {}), ...(it.kind === 'kitchenCounter' ? { upper: it.kitchen?.upper ?? it.body ?? OPTIONS.wallCabinet?.bodyDef } : {}) }
}

/** What changes on an item to go with a look: only what its kind has */
export function inLook(it: Pick<Item, 'kind' | 'kitchen' | 'variant'>, look: KitchenLook): Partial<Item> {
  if (!KITCHEN_LOOK.includes(it.kind) || (it.kind === 'dishwasher' && it.variant !== 'built')) return {}
  const counter = it.kind === 'kitchenCounter'
  const kitchen: Kitchen = { ...it.kitchen, front: look.front, metal: look.metal, ...(counter && look.upper ? { upper: look.upper } : {}) }
  const body = it.kind === 'wallCabinet' ? (look.upper ?? look.body) : look.body
  return { kitchen, ...(body ? { body } : {}), ...(WITH_TOP.includes(it.kind) && look.top ? { top: look.top } : {}) }
}

/** The look of the kitchen a new piece is put into: of the nearest one in the same room; null in a room without one */
export function kitchenLookAt(rooms: Room[], items: Item[], x: number, z: number): KitchenLook | null {
  const room = roomAt(rooms, x, z)
  const far = (i: Item) => Math.hypot(i.x - x, i.z - z)
  const near = items.filter((i) => KITCHEN_LOOK.includes(i.kind) && room && roomAt(rooms, i.x, i.z) === room).sort((a, b) => far(a) - far(b))
  // Those with a worktop first: they know both colors
  const best = near.find((i) => WITH_TOP.includes(i.kind)) ?? near[0]
  return best ? lookOfKitchen(best) : null
}

/* ---------- side by side ---------- */

/** What stands in a row along the wall of a kitchen */
const ROW: ItemKind[] = ['kitchenCounter', 'tallCabinet', 'sink', 'stove', 'oven', 'dishwasher', 'fridge', 'wineFridge', 'freezer', 'washer', 'dryer']
/** What hangs above it */
const ABOVE: ItemKind[] = ['wallCabinet', 'cookerHood']
/** How near an edge pulls (m) */
const PULL = 0.12

/**
 * Kitchen furniture sticks to its neighbors: side by side along a wall, its end at the front of what stands along the next wall, a wall
 * cabinet above the edges of what is below and a hood above the middle of the hob. Where the piece goes instead of (x, z).
 */
export function besideKitchen(items: Item[], it: Piece & { x: number; z: number; rot: number }, ignoreId?: string): { x: number; z: number } {
  const above = ABOVE.includes(it.kind)
  if (!above && !ROW.includes(it.kind)) return { x: it.x, z: it.z }
  const [cs, sn] = [Math.cos(it.rot), Math.sin(it.rot)]
  const [w, d] = sizeOf(it.kind, it.len)
  const moved = (by: number) => ({ x: it.x + by * cs, z: it.z - by * sn })
  if (it.kind === 'cookerHood') {
    const hobs = items.flatMap((o) => (o.kind === 'stove' ? [{ o, x: 0 }] : o.kind === 'kitchenCounter' ? kitchenRuns(items, o)[0].sections.filter((s) => COOKS.includes(s.type)).map((s) => ({ o, x: s.x })) : []))
    for (const { o, x } of hobs) {
      const [dx, dz] = [o.x + x * Math.cos(o.rot) - it.x, o.z - x * Math.sin(o.rot) - it.z]
      const at = dx * cs - dz * sn
      if (Math.abs(at) < 0.3 && Math.abs(dx * sn + dz * cs) < 0.5 && Math.cos(o.rot - it.rot) > 0.99) return moved(at)
    }
  }
  let best = PULL
  let shift = 0
  const pull = (by: number) => {
    if (Math.abs(by) >= Math.abs(best)) return
    best = Math.abs(by)
    shift = by
  }
  for (const o of items) {
    const up = ABOVE.includes(o.kind)
    if (o.id === ignoreId || (!up && !ROW.includes(o.kind)) || (up && !above)) continue
    const [ow, od] = sizeOf(o.kind, o.len)
    // The other piece in the frame of this one
    const [dx, dz] = [o.x - it.x, o.z - it.z]
    const lx = dx * cs - dz * sn
    const lz = dx * sn + dz * cs
    const turn = Math.atan2(Math.sin(o.rot - it.rot), Math.cos(o.rot - it.rot))
    if (Math.abs(turn) < 0.02) {
      // Against the same wall: their backs in one line
      if (Math.abs(lz - od / 2 + d / 2) > 0.1) continue
      const [a, b] = [lx - ow / 2, lx + ow / 2]
      if (up === above) {
        pull(b + w / 2)
        pull(a - w / 2)
      } else {
        // Above something: edge over edge, or over the edge of a section
        for (const c of [a, b, ...(o.kind === 'kitchenCounter' ? kitchenRuns(items, o)[0].sections.flatMap((s) => [lx + s.x - s.w / 2, lx + s.x + s.w / 2]) : [])]) {
          pull(c + w / 2)
          pull(c - w / 2)
        }
      }
    } else if (up === above && Math.abs(Math.abs(turn) - Math.PI / 2) < 0.02) {
      // Along the next wall: this one's end touches its front (which looks along this one's x)
      const s = Math.sign(Math.sin(turn))
      const front = lx + (s * od) / 2
      if (Math.abs(lz) < ow / 2 + d / 2 + 0.1) pull(front + (s * w) / 2)
    }
  }
  return moved(shift)
}

/* ---------- what fits inside ---------- */

const B = { z0: -0.27, z1: 0.26 }
const W = { z0: -0.29, z1: 0.02 }
const shelves = (unit: string, w: typeof W = W): Compartment[] => [
  { label: t('Wall cabinet'), y: WALL_UNIT_Y + 0.02, h: 0.26, ...w, unit },
  { label: t('Wall cabinet shelf'), y: WALL_UNIT_Y + 0.31, h: 0.26, ...w, unit },
]

/** Floors of the three drawers of a section, from the bottom (m) */
export const DRAWER_Y = [0.105, 0.375, 0.665]
function insideOf(s: Section, unit: string, zc: number): Compartment[] {
  const at = { x0: s.x - s.w / 2, x1: s.x + s.w / 2, z0: zc + B.z0, z1: zc + B.z1 }
  const drawer = (k: number, label: string, h: number): Compartment => ({ label, y: DRAWER_Y[k], h, ...at, unit: `${unit}:${k}`, drawer: true })
  switch (s.type) {
    case 'doors':
    case 'open':
      return [
        { label: t('Base cabinet'), y: 0.098, h: 0.33, ...at, unit },
        { label: t('Base cabinet shelf'), y: 0.46, h: 0.34, ...at, unit },
      ]
    case 'sink':
      return [{ label: t('Base cabinet'), y: 0.098, h: 0.5, ...at, unit }]
    case 'drawers':
      return [drawer(0, t('Bottom drawer'), 0.2), drawer(1, t('Middle drawer'), 0.2), drawer(2, t('Top drawer'), 0.13)]
    case 'hob':
      return [drawer(0, t('Bottom drawer'), 0.2), drawer(1, t('Middle drawer'), 0.2)]
    case 'gap':
      // On the floor: a washing machine, a bin, a stool
      return [{ label: t('Below the worktop'), y: 0, h: 0.86, ...at, z0: zc - 0.3, z1: zc + 0.3, unit }]
    default:
      return []
  }
}

/**
 * Compartments of a piece of a kitchen, each with the section it belongs to (unit: b0, b1... below, w0... above; a drawer b1:2).
 * Only the main row holds things: what stands in an arm is turned. A counter without sections has the four it always had.
 */
export function kitchenInterior(it: Piece): Compartment[] {
  if (it.kind === 'wallCabinet') {
    const z = { z0: -0.16, z1: 0.14 }
    return cabinetSections(it).flatMap((s, i) => {
      if (s.type !== 'door' && s.type !== 'glass' && s.type !== 'shelf') return []
      const at = { ...z, x0: s.x - s.w / 2, x1: s.x + s.w / 2, unit: `w${i}` }
      const all = [...shelves(`w${i}`), ...(wallUnitHeight(it.variant) > 0.8 ? [{ label: t('Top shelf'), y: WALL_UNIT_Y + 0.61, h: 0.26, ...z }] : [])]
      return all.map((c) => ({ ...c, ...at }))
    })
  }
  if (it.kind === 'kitchenCounter' && !it.kitchen?.base?.length)
    return [
      { label: t('Base cabinet'), y: 0.08, h: 0.34, ...B, unit: 'b' },
      { label: t('Base cabinet shelf'), y: 0.46, h: 0.34, ...B, unit: 'b' },
      ...shelves('w'),
    ]
  const main = runsOf(it)[0]
  const below = main.sections.flatMap((s, i) => insideOf(s, `b${i}`, main.z))
  if (it.kind !== 'kitchenCounter') return below
  return [...below, ...wallSections(it, main).flatMap((s, i) => (s.type === 'door' || s.type === 'glass' || s.type === 'shelf' ? shelves(`w${i}`).map((c) => ({ ...c, x0: s.x - s.w / 2, x1: s.x + s.w / 2 })) : []))]
}

/* ---------- the floor it takes ---------- */

/** Things low enough to stand below a worktop: their height is about CATALOG.labelY less a hand */
const LOW = 1.1
export const goesBelow = (kind: ItemKind, y?: number) => CATALOG[kind].labelY <= LOW && (y == null || y < 0.05)

/** Free places below the worktop, in the item's frame: middle and size */
export function gapsOf(it: Piece): { cx: number; cz: number; w: number; d: number }[] {
  if (it.kind !== 'kitchenCounter' && it.kind !== 'kitchenIsland') return []
  const k = it.kitchen
  if (![...(k?.base ?? []), ...(k?.left ?? []), ...(k?.right ?? [])].includes('gap')) return []
  return runsOf(it).flatMap((r) =>
    r.sections
      .filter((s) => s.type === 'gap')
      .map((s) => {
        const c = fromRun(r, s.x, 0)
        return r.turn ? { cx: c.x, cz: c.z, w: UNIT_D + 0.02, d: s.w } : { cx: c.x, cz: c.z, w: s.w, d: UNIT_D + 0.02 }
      }),
  )
}
