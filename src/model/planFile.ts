import { CATALOG } from './catalog'
import { STORE_VERSION } from './layoutStore'
import type { FloorMaterial, Gender, HouseLook, Kitchen, Layout, RoofStyle, RoomType, WasteKind } from './types'
import { keyDay } from './wasteRounds'

/*
 * Reading a plan file (ha/planSync.ts > importPlanFile) before anything reaches the store. A file is either all homes
 * (exportHomes: `kind: 'homescape-homes'`) or one plan (exportLayout: a Layout, with `schema` since files carry it).
 * The check goes as deep as rendering needs: arrays where the scene maps, finite numbers where it builds geometry, known
 * item kinds and floor materials where it looks them up. A file that fails it never replaces the plan.
 */

export interface FileHome {
  id: string
  name: string
  layout: Layout | null
}
/** What a file holds; schema is null when the file does not say (older files) */
export type PlanFile =
  | { kind: 'homes'; schema: number | null; homes: FileHome[] }
  | { kind: 'plan'; schema: number | null; layout: Layout }
  | { kind: 'newer' }
  | { kind: 'invalid' }

// Records keyed by the union types: adding a floor material or a room type without listing it here is a type error
const FLOORS: Record<FloorMaterial, true> = {
  wood: true,
  tile: true,
  carpet: true,
  concrete: true,
  grass: true,
  deck: true,
  paving: true,
  road: true,
  sidewalk: true,
  crosswalk: true,
  parking: true,
  gravel: true,
  water: true,
  herringbone: true,
  walnut: true,
  marble: true,
  terrazzo: true,
  slate: true,
}
const ROOM_TYPES: Record<RoomType, true> = { room: true, garage: true, balcony: true, terrace: true, garden: true }
/** Optional item fields read as numbers and as text */
const ITEM_NUMBERS = ['y', 'len', 'len2', 'intensity', 'beam', 'tilt', 'mountYaw'] as const
const ITEM_TEXTS = [
  'name',
  'hinge',
  'swing',
  'walls',
  'drawers',
  'top',
  'body',
  'fedAt',
  'shape',
  'variant',
  'cover',
  'mountSurface',
  'mountTargetId',
  'mountPoint',
  'mountSide',
  'led',
  'ledEntity',
  'mount',
  'sink',
  'dishwasher',
  'group',
  'powerSource',
  'bed',
] as const

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const optNum = (v: unknown) => v === undefined || num(v)
const optText = (v: unknown) => v === undefined || typeof v === 'string'
const texts = (v: unknown) => v === undefined || (Array.isArray(v) && v.every((s) => typeof s === 'string'))
const has = (rec: object, key: unknown) => typeof key === 'string' && Object.hasOwn(rec, key)

const optColor = (v: unknown) => v === undefined || (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v))

const rect = (r: unknown) => isObj(r) && num(r.x) && num(r.z) && num(r.w) && num(r.d) && r.w > 0 && r.d > 0

function room(r: unknown) {
  if (!rect(r)) return false
  const o = r as Obj
  return (
    typeof o.id === 'string' &&
    typeof o.name === 'string' &&
    has(FLOORS, o.floor) &&
    (o.type === undefined || has(ROOM_TYPES, o.type)) &&
    (o.areaId == null || typeof o.areaId === 'string') &&
    (o.parts === undefined || (Array.isArray(o.parts) && o.parts.every(rect))) &&
    texts(o.open) &&
    texts(o.half) &&
    optColor(o.paint)
  )
}

const FRONTS: Record<NonNullable<Kitchen['front']>, true> = { flat: true, gloss: true, handle: true, shaker: true }
const METALS: Record<NonNullable<Kitchen['metal']>, true> = { black: true, steel: true, brass: true }
/** Item.kitchen: lists of sections (an unknown one is drawn as doors) and the look of the fronts */
const kitchen = (k: unknown) => k == null || (isObj(k) && texts(k.base) && texts(k.wall) && texts(k.left) && texts(k.right) && known(FRONTS, k.front) && known(METALS, k.metal) && optColor(k.upper))

function item(i: unknown) {
  if (!isObj(i) || typeof i.id !== 'string' || !has(CATALOG, i.kind) || !num(i.x) || !num(i.z) || !num(i.rot)) return false
  if (!(i.entityId == null || typeof i.entityId === 'string') || !texts(i.extras)) return false
  return ITEM_NUMBERS.every((k) => optNum(i[k])) && ITEM_TEXTS.every((k) => optText(i[k])) && kitchen(i.kitchen)
}

const level = (l: unknown) =>
  isObj(l) && typeof l.id === 'string' && typeof l.name === 'string' && optNum(l.elevation) && Array.isArray(l.rooms) && l.rooms.every(room) && Array.isArray(l.items) && l.items.every(item)

function dashboard(d: unknown) {
  if (d == null) return true
  if (!isObj(d) || !texts(d.order) || !texts(d.hidden) || !texts(d.favorites)) return false
  return d.rows === undefined || (isObj(d.rows) && Object.values(d.rows).every((r) => isObj(r) && texts(r.order) && texts(r.hidden)))
}

const GENDERS: Record<Gender, true> = { female: true, male: true }
/** Layout.household: people with an id, a name, a known gender and optionally an age, a bed id and a person entity; removed person entities */
function household(h: unknown) {
  if (h == null) return true
  if (!isObj(h) || !Array.isArray(h.people) || !texts(h.ignored)) return false
  return h.people.every((p) => isObj(p) && typeof p.id === 'string' && typeof p.name === 'string' && has(GENDERS, p.gender) && optText(p.age) && optText(p.bed) && optText(p.entity))
}

const ROOFS: Record<RoofStyle, true> = { tile: true, metal: true, concrete: true }
const SOLAR: Record<NonNullable<HouseLook['solar']>, true> = { none: true, sun: true, all: true }
const ACCENTS: Record<NonNullable<HouseLook['accent']>, true> = { none: true, wood: true, stone: true, panel: true }
const FESTIVE: Record<NonNullable<HouseLook['festive']>, true> = { auto: true, on: true, off: true }
const FESTIVE_COLOR: Record<NonNullable<HouseLook['festiveColor']>, true> = { warm: true, cold: true, color: true }
const GARDEN: Record<NonNullable<HouseLook['garden']>, true> = { auto: true, spring: true, summer: true, autumn: true, winter: true }
const known = (list: object, v: unknown) => v === undefined || has(list, v)
/** Layout.look: known roof style, cladding, solar panels, festive lights and season of the garden, colors as #rrggbb */
const look = (l: unknown) =>
  l == null ||
  (isObj(l) &&
    known(ROOFS, l.roof) &&
    known(ACCENTS, l.accent) &&
    known(SOLAR, l.solar) &&
    known(FESTIVE, l.festive) &&
    known(FESTIVE_COLOR, l.festiveColor) &&
    known(GARDEN, l.garden) &&
    optColor(l.roofColor) &&
    optColor(l.facade))

const WASTE: Record<WasteKind, true> = { mixed: true, packaging: true, paper: true, bio: true, glass: true, other: true }
/** Layout.waste: known kinds, real days, a rhythm in weeks or by the month */
const waste = (w: unknown) =>
  w == null ||
  (Array.isArray(w) &&
    w.every((r) => isObj(r) && typeof r.id === 'string' && has(WASTE, r.kind) && typeof r.from === 'string' && !Number.isNaN(keyDay(r.from)) && (r.every === 'month' || (num(r.every) && Number.isInteger(r.every) && r.every >= 0)) && texts(r.skip) && optText(r.name)))

/** A plan the scene can draw (Layout version 1) */
export function isPlan(v: unknown): v is Layout {
  if (!isObj(v) || v.version !== 1 || !Array.isArray(v.levels) || !v.levels.length || !v.levels.every(level)) return false
  return dashboard(v.dashboard) && optNum(v.up) && (v.apartment == null || (isObj(v.apartment) && num(v.apartment.floor))) && household(v.household) && look(v.look) && waste(v.waste)
}

/** A plan from a newer Moj dom 3D: a higher Layout version */
const newerPlan = (v: unknown) => isObj(v) && typeof v.version === 'number' && v.version > 1

/** Reads parsed JSON from a plan file. Checks the format first, so a file from a newer version says so. */
export function readPlanFile(data: unknown): PlanFile {
  if (!isObj(data)) return { kind: 'invalid' }
  const schema = data.schema
  if (schema !== undefined && !(Number.isInteger(schema) && (schema as number) >= 0)) return { kind: 'invalid' }
  if (typeof schema === 'number' && schema > STORE_VERSION) return { kind: 'newer' }
  const known = typeof schema === 'number' ? schema : null
  if (data.kind === 'homescape-homes') {
    if (!Array.isArray(data.homes) || !data.homes.length) return { kind: 'invalid' }
    const homes: FileHome[] = []
    for (const h of data.homes) {
      if (!isObj(h) || typeof h.id !== 'string' || typeof h.name !== 'string') return { kind: 'invalid' }
      if (newerPlan(h.layout)) return { kind: 'newer' }
      if (h.layout != null && !isPlan(h.layout)) return { kind: 'invalid' }
      homes.push({ id: h.id, name: h.name, layout: (h.layout as Layout | undefined) ?? null })
    }
    return { kind: 'homes', schema: known, homes }
  }
  if (data.kind !== undefined) return { kind: 'invalid' }
  if (newerPlan(data)) return { kind: 'newer' }
  if (!isPlan(data)) return { kind: 'invalid' }
  // `schema` describes the file, not the plan: it is not stored with it
  const { schema: _, ...layout } = data
  return { kind: 'plan', schema: known, layout: layout as unknown as Layout }
}
