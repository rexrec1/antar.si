import type { Group } from 'three'
import { isApartment } from '@/model/apartment'
import { FLOOR_H } from '@/model/layoutStore'
import type { Layout, Level } from '@/model/types'

/*
 * Which floors are drawn. The open floor stands at height 0, the others a floor height above or below it.
 * - Below: in view mode while "show lower floors below" is on; a basement counts as underground.
 * - Above: the closed house. From afar the home has all its floors and the roof on top, whichever floor is open. They stay
 *   in the scene and lift off together with the roof when the home opens (Roofs.tsx), so opening it rebuilds nothing. Not
 *   while the roof is hidden (they go when they have flown off with it), in a flat, and above an open basement.
 * - All of them in first person walk mode.
 */

const elevation = (l: Level) => l.elevation ?? 0
/** Height of a floor while `open` is the open one (m) */
export const floorY = (l: Level, open: Level) => (elevation(l) - elevation(open)) * FLOOR_H

/** Floors above the open one: part of the closed house */
export const lidOf = (layout: Layout, open: Level, roof: 'auto' | 'on' | 'off') =>
  roof === 'off' || elevation(open) < 0 || isApartment(layout) ? [] : layout.levels.filter((l) => elevation(l) > elevation(open))

/** Floors below the open one */
export const floorsBelow = (layout: Layout, open: Level) => layout.levels.filter((l) => elevation(l) >= 0 && elevation(l) < elevation(open))

/* ---------- the lid ---------- */

interface Storey {
  group: Group
  y: number
  /** Above the open floor: moves and hides with the lid */
  above: boolean
}
const storeys = new Set<Storey>()
/** down: 0 lifted off and hidden, 1 in place; rise: how far it is lifted now (m) */
const lid = { down: 0, rise: 0 }

function place(s: Storey) {
  s.group.visible = !s.above || lid.down > 0
  // Hidden it waits in its place: a camera on that floor looks from there (CameraFeeds.tsx)
  s.group.position.y = s.y + (s.above && lid.down > 0 ? lid.rise : 0)
}

/** Registers the group of a floor and puts it in its place (Scene.tsx > Storey) */
export function addStorey(s: Storey) {
  storeys.add(s)
  place(s)
  return () => {
    storeys.delete(s)
  }
}

/** How far the floors above the open one are lifted now (m) */
export const lidRise = () => lid.rise

/** Moves the floors above the open one (Roofs.tsx, together with their roofs) */
export function moveLid(down: number, rise: number) {
  lid.down = down
  lid.rise = rise
  storeys.forEach(place)
}
