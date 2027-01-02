import { useHa } from '@/ha/store'
import { t } from '@/i18n'
import { activeLevel, useLayout } from '@/model/layoutStore'
import { checkItem, isWallMounted, overlapsRoom } from '@/model/rules'
import { carryPatches, interiorOf } from '@/model/containers'
import { rectsOf, shiftRoom } from '@/model/geometry'
import type { Item, Level } from '@/model/types'
import { mountY, nudgeAlongWall, setMountY } from './mount'

/*
 * Small steps of what is selected in edit mode, where a pointer is too coarse: the arrow keys, and the arrows on the card of a
 * narrow screen (ui/NudgePad.tsx). dx to the right of the plan, dz towards its front; something on a wall stays on it: dx along
 * the wall, dz down. A step into a place where the item may not stand is not taken, unless it already stands in such a one.
 */

const STEP = 0.05
const ROOM_STEP = 0.25

const allowed = (level: Level, it: Item) =>
  checkItem(level, { kind: it.kind, x: it.x, z: it.z, rot: it.rot, y: it.y, swing: it.swing, len: it.len, len2: it.len2, variant: it.variant, mount: it.mount, walls: it.walls, kitchen: it.kitchen }, it.id)

export function nudge(dx: number, dz: number, far = false) {
  const s = useLayout.getState()
  const level = activeLevel(s)
  const sel = s.selection
  if (!level || s.mode !== 'edit' || !sel) return
  if (sel.type === 'room') {
    const room = level.rooms.find((r) => r.id === sel.id)
    if (!room) return
    if (overlapsRoom(rectsOf(shiftRoom(room, dx * ROOM_STEP, dz * ROOM_STEP)), level.rooms, room.id)) return useHa.setState({ notice: t('Rooms cannot overlap.') })
    s.checkpoint()
    return s.moveRoom(sel.id, dx * ROOM_STEP, dz * ROOM_STEP)
  }
  const item = sel.type === 'item' ? level.items.find((i) => i.id === sel.id) : undefined
  if (!item) return
  const step = far ? 0.25 : STEP
  // A wall-mounted item stays on its wall: along it, or up and down (ui/mount.ts, goes through the rules)
  if (isWallMounted(item.kind, item.variant, item.mount)) return dz ? void setMountY(item, mountY(item) - dz * step) : nudgeAlongWall(item, dx * step)
  const next = { ...item, x: Math.round((item.x + dx * step) * 1000) / 1000, z: Math.round((item.z + dz * step) * 1000) / 1000 }
  const chk = allowed(level, next)
  if (!chk.ok && allowed(level, item).ok) return useHa.setState({ notice: t("Can't slide it here: {reason}", { reason: chk.reason ?? '' }) })
  const inside = interiorOf(item) ? carryPatches(level.items, item, next) : []
  s.updateItem(item.id, { x: next.x, z: next.z })
  for (const c of inside) s.updateItem(c.id, c.patch, false)
}
