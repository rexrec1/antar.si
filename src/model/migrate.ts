import { CATALOG } from './catalog'
import { backOnWall } from './geometry'
import { uid } from './ids'
import { checkItem } from './rules'
import type { Item, Level } from './types'

/*
 * Item migrations of saved plans (used by the layoutStore persist migrate). Others: bindings.ts > foldTvBacklights
 * (version 2), geometry.ts > settleWallItems (version 3).
 */

/**
 * Version 4: the TV and the TV unit became separate items. Before, 'tv' was one piece with its unit (no placement
 * variant). Every old TV becomes a TV unit at the same spot (1.8 m, the old length) with a standing TV on top; the TV's
 * bindings and settings stay on the TV. The unit moves 4 cm toward the wall so it rests against the new inner face.
 */
export function splitTvUnits(items: Item[]): Item[] {
  const out: Item[] = []
  for (const it of items) {
    if (it.kind !== 'tv' || it.variant) {
      out.push(it)
      continue
    }
    const back = 0.04
    out.push({ id: uid('it'), kind: 'tvUnit', x: it.x - Math.sin(it.rot) * back, z: it.z - Math.cos(it.rot) * back, rot: it.rot, len: 1.8 })
    out.push({ ...it, variant: 'stand', y: 0.5 })
  }
  return out
}

/**
 * Version 11: the hood became an item of its own. Before, every cooker was drawn with one above it: it gets that hood as an item,
 * where there is none yet and nothing else hangs there. Its id follows from the cooker's: every device that brings the same plan up to
 * date has to end with the same one (ha/planSync.ts compares them).
 */
export function hoodsOverCookers(level: Level): Item[] {
  const items = [...level.items]
  for (const it of level.items) {
    if (it.kind !== 'stove' || level.items.some((o) => (o.kind === 'rangeHood' || o.kind === 'cookerHood') && Math.hypot(o.x - it.x, o.z - it.z) < 0.6)) continue
    const wall = backOnWall(level.rooms, it)
    const back = wall ? (CATALOG.stove.size[1] - CATALOG.cookerHood.size[1]) / 2 : 0
    const hood: Item = { id: `${it.id}-hood`, kind: wall ? 'cookerHood' : 'rangeHood', x: it.x - Math.sin(it.rot) * back, z: it.z - Math.cos(it.rot) * back, rot: it.rot, ...(wall ? { len: 0.75 } : {}) }
    if (checkItem({ ...level, items }, hood).ok) items.push(hood)
  }
  return items
}
