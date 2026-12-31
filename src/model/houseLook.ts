import { msg } from '@/i18n'
import { doorSides, frontDoor, isOutdoor } from './geometry'
import type { HouseLook, Layout, Level, RoofStyle } from './types'

/*
 * How the house looks from outside (Layout.look): roof style and color, facade, cladding at the entrance. Saved with the
 * plan, so every tablet and phone shows the same house. Everything is optional; without a choice the house gets a white
 * facade, an anthracite roof and wood at the entrance. Drawn by scene/Roofs.tsx and the wall finish (kit/surface.ts).
 * Inside every room has the color of its own walls (Room.paint, scene/RoomMesh.tsx).
 */

/** Roofs: tiled hip roof, the same shape in standing seam metal, flat roof with a parapet */
export const ROOF_STYLES: [RoofStyle, string][] = [
  ['tile', msg('Tiled')],
  ['metal', msg('Metal')],
  ['concrete', msg('Flat roof')],
]
export const ROOF_COLORS: [string, string][] = [
  [msg('Anthracite'), '#41454b'],
  [msg('Terracotta'), '#a4583e'],
  [msg('Brown'), '#6d4c3a'],
  [msg('Gray'), '#868a8e'],
  [msg('Green'), '#4d6052'],
  [msg('Sand'), '#b9a789'],
]
export const FACADE_COLORS: [string, string][] = [
  [msg('White'), '#f1efea'],
  [msg('Cream'), '#eadfca'],
  [msg('Sand'), '#d6c3a4'],
  [msg('Yellow'), '#e9d293'],
  [msg('Light gray'), '#c9cbcc'],
  [msg('Gray'), '#94989c'],
  [msg('Anthracite'), '#4a4e54'],
  [msg('Sage'), '#a9b5a0'],
  [msg('Blue gray'), '#93a5b3'],
  [msg('Terracotta'), '#cd8d6e'],
]
/** Paint of a room's walls (Room.paint): the first one is the white of a room without a choice (kit/palette.ts > C.wall) */
export const WALL_COLORS: [string, string][] = [
  [msg('White'), '#f2efe9'],
  [msg('Linen'), '#e5dac6'],
  [msg('Sand'), '#d5c09f'],
  [msg('Yellow'), '#e6cd8c'],
  [msg('Terracotta'), '#c88a6f'],
  [msg('Pink'), '#e2c0b7'],
  [msg('Sage'), '#a9b79f'],
  [msg('Olive'), '#7e8662'],
  [msg('Dusty blue'), '#a2b6c5'],
  [msg('Navy'), '#40526b'],
  [msg('Light gray'), '#c5c8ca'],
  [msg('Graphite'), '#5b6067'],
]
export type Accent = NonNullable<HouseLook['accent']>
/** Cladding of the walls around the front door and of a garage */
export const ACCENTS: [Accent, string][] = [
  ['none', msg('None')],
  ['wood', msg('Wood')],
  ['stone', msg('Stone')],
  ['panel', msg('Panels')],
]

export type Solar = NonNullable<HouseLook['solar']>
/** Solar panels on the roof (scene/roofSolar.ts) */
export const SOLAR: [Solar, string][] = [
  ['none', msg('None')],
  ['sun', msg('Sunny side')],
  ['all', msg('All sides')],
]
/** Panels on the roof: as chosen; without a choice a home with an inverter but no panels in the garden has them on the roof */
export function solarOf(layout: Layout | null | undefined): Solar {
  if (!layout) return 'none'
  if (layout.look?.solar) return layout.look.solar
  const has = (kind: string) => layout.levels.some((l) => l.items.some((i) => i.kind === kind))
  return has('solarInverter') && !has('solarPanel') ? 'sun' : 'none'
}

export const DEFAULT_LOOK = { roof: 'tile', roofColor: ROOF_COLORS[0][1], facade: FACADE_COLORS[0][1], accent: 'wood' } satisfies HouseLook

/** The look with everything filled in; roof: the style this browser remembered before plans had a look (camera.ts > roofStyle) */
export const lookOf = (look: HouseLook | undefined, roof?: RoofStyle): Required<Omit<HouseLook, 'solar' | 'festive' | 'festiveColor' | 'garden'>> => ({ ...DEFAULT_LOOK, ...(roof ? { roof } : {}), ...look })

const accents = new WeakMap<Level, string[]>()
/** Rooms whose outer walls get the cladding: the one behind the front door and garages (worked out once per plan change) */
export function accentRooms(level: Level): string[] {
  let ids = accents.get(level)
  if (!ids) {
    ids = findAccents(level)
    accents.set(level, ids)
  }
  return ids
}
function findAccents(level: Level): string[] {
  const inside = level.rooms.filter((r) => !isOutdoor(r))
  const out = new Set(inside.filter((r) => r.type === 'garage').map((r) => r.id))
  if ((level.elevation ?? 0) === 0) {
    const f = frontDoor(level.items, level.rooms)
    // Its indoor side (a door may have been placed from the porch)
    const { front, back } = f ? doorSides(f.door, level.rooms) : { front: undefined, back: undefined }
    const room = f && f.side > 0 ? front : back
    if (room) out.add(room.id)
  }
  return [...out]
}
