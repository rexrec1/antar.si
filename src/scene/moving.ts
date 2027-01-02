import { useHa } from '@/ha/store'
import { t } from '@/i18n'
import { ON_FACADE, sizeOf, CATALOG } from '@/model/catalog'
import { carryPatches, containerOf, interiorOf, shelfAt, toLocal } from '@/model/containers'
import { isAperture, rectBounds, rectsOf, shiftRoom, snap, wallSnap } from '@/model/geometry'
import { besideKitchen } from '@/model/kitchen'
import { activeLevel, useLayout } from '@/model/layoutStore'
import { usePlacement } from '@/model/placement'
import { edgePatch, edgeValue, type Edge } from '@/model/resize'
import { APPLIANCE_STACK, checkItem, FREE_SNAP, FREESTANDING, isWallMounted, magnetEdge, magnetRoom, mountRange, overlapsRoom, snapsToWall, STACKABLE, surfaceAt, wallTop } from '@/model/rules'
import { stairsWallRuns } from '@/model/stairs'
import { checkMount, mountY } from '@/ui/mount'

/*
 * Moving what already stands in the plan, by the rules of its kind: the mouse drags it (ItemNode, RoomMesh), a finger carries
 * it (carry.ts). Both call checkpoint() once before the first step. No three import.
 */

/**
 * Moves an item of the open floor to a place on it: on a 5 cm grid, against the wall, onto what stands below. Whether it may
 * stay there is in usePlacement.moving (its outline turns red when not); settleItem decides about it in the end.
 */
export function moveItemTo(id: string, toX: number, toZ: number) {
  const level = activeLevel(useLayout.getState())
  const item = level?.items.find((i) => i.id === id)
  if (!level || !item) return
  let x = snap(toX, 0.05)
  let z = snap(toZ, 0.05)
  let rot = item.rot
  let onWall = true
  let y: number | undefined
  // A wall mounted item keeps its height while moved and always snaps to a wall.
  const mounted = isWallMounted(item.kind, item.variant, item.mount)
  if (STACKABLE.includes(item.kind) && !mounted) y = surfaceAt(level.items, x, z, id)?.y ?? shelfAt(level.items, x, z, item.kind, id)
  if (snapsToWall(item.kind, item.mount) && (y == null || mounted)) {
    const near = FREESTANDING.includes(item.kind) ? FREE_SNAP : 0.6
    const w = wallSnap(level.rooms, x, z, CATALOG[item.kind].size[1], near, sizeOf(item.kind, item.len)[0], isAperture(item.kind), item.mount === 'wall', wallTop(item), stairsWallRuns(level.items), ON_FACADE.includes(item.kind))
    if (w) ({ x, z, rot } = w)
    else onWall = false
    ;({ x, z } = besideKitchen(level.items, { ...item, x, z, rot }, id))
  }
  // Appliance stack: after snapping to the wall it climbs onto a machine below it, if there is one.
  if (APPLIANCE_STACK.includes(item.kind)) y = surfaceAt(level.items, x, z, id, APPLIANCE_STACK)?.y
  // A TV on a stand climbs onto the unit/table below it after snapping to the wall; a wall mounted TV stays hung above the floor.
  if ((item.kind === 'tv' || item.kind === 'laserProjector') && !mounted) y = surfaceAt(level.items, x, z, id)?.y
  if (mounted) y = item.y
  // An item inside a cabinet stays in its compartment while dragged inside the cabinet (does not climb on top)
  const box = !mounted ? containerOf(level.items, item) : null
  if (box) {
    const { lx, lz } = toLocal(box.box, x, z)
    const [bw, bd] = sizeOf(box.box.kind, box.box.len)
    if (Math.abs(lx) < bw / 2 - 0.03 && Math.abs(lz) < bd / 2) y = item.y
  }
  const chk = checkItem(level, { kind: item.kind, x, z, rot, y, swing: item.swing, len: item.len, len2: item.len2, variant: item.variant, mount: item.mount, walls: item.walls, kitchen: item.kitchen }, id, onWall)
  usePlacement.getState().setMoving({ id, ok: chk.ok, reason: chk.reason })
  if (x === item.x && z === item.z && rot === item.rot && y === item.y) return
  // Moving a cabinet carries its contents along (their local positions are kept)
  if (interiorOf(item)) for (const c of carryPatches(level.items, item, { x, z, rot })) useLayout.getState().updateItem(c.id, c.patch, false)
  useLayout.getState().updateItem(id, { x, z, rot, y }, false)
}

/** Moves an item up or down on its wall, within what its kind allows; like moveItemTo it only says whether it may hang there */
export function moveHeightTo(id: string, to: number) {
  const item = activeLevel(useLayout.getState())?.items.find((i) => i.id === id)
  if (!item) return
  const { min, max } = mountRange(item.kind, item.variant, item.len2)
  const y = Math.round(Math.min(max, Math.max(min, to)) * 100) / 100
  if (y === mountY(item)) return
  const chk = checkMount(item, y)
  usePlacement.getState().setMoving({ id, ok: chk.ok, reason: chk.reason })
  useLayout.getState().updateItem(id, { y }, false)
}

/** The item was let go: where it may not stand (or hang: height) it goes back to where it was (the last checkpoint) and says why */
export function settleItem(id: string, height = false) {
  const m = usePlacement.getState().moving
  if (m?.id === id && !m.ok) {
    useLayout.getState().revertCheckpoint()
    useHa.setState({
      notice: height
        ? t('Not possible at this height: {reason}. The item went back to its previous height.', { reason: m.reason ?? t('invalid') })
        : t('Cannot place it here: {reason}. The item went back to where it was.', { reason: m.reason ?? t('invalid spot') }),
    })
  }
  usePlacement.getState().setMoving(null)
}

/** Back left corner of a room with all its parts */
export function roomCorner(id: string) {
  const room = activeLevel(useLayout.getState())?.rooms.find((r) => r.id === id)
  if (!room) return null
  const b = rectBounds(rectsOf(room))
  return { x: b.minX, z: b.minZ }
}

/**
 * Moves a room with all its parts and items: its corner goes from where it was (from) as far as the pointer went, on a 25 cm
 * grid and against the neighbors. False when another room is in the way; it then stays where it is.
 */
export function moveRoomTo(id: string, from: { x: number; z: number }, dx: number, dz: number) {
  const level = activeLevel(useLayout.getState())
  const room = level?.rooms.find((r) => r.id === id)
  if (!level || !room) return true
  const b = rectBounds(rectsOf(room))
  // The room's bounding box snaps to neighbors; all parts shift by the same amount.
  const to = magnetRoom({ x: from.x + snap(dx, 0.25), z: from.z + snap(dz, 0.25), w: b.maxX - b.minX, d: b.maxZ - b.minZ }, level.rooms, id)
  const [sx, sz] = [to.x - b.minX, to.z - b.minZ]
  if (!sx && !sz) return true
  if (overlapsRoom(rectsOf(shiftRoom(room, sx, sz)), level.rooms, id)) return false
  useLayout.getState().moveRoom(id, sx, sz)
  return true
}

/** The smallest size of a room, and of one of its parts (a narrow arm of a hallway) */
export const MIN_ROOM = 1
export const MIN_PART = 0.5

/** Where a side of a room (part -1) or of one of its parts is: x of the left and right one, z of the back and front one */
export function edgeOf(id: string, part: number, edge: Edge) {
  const room = activeLevel(useLayout.getState())?.rooms.find((r) => r.id === id)
  const r = part < 0 ? room : room?.parts?.[part]
  return r ? edgeValue(r, edge) : null
}

/**
 * Moves a side of a room (part -1) or of one of its parts to `to`, on a 25 cm grid and against the neighbors; items near that wall
 * go along (model/resize.ts). first: called once before the plan changes. False when another room is in the way.
 */
export function moveEdgeTo(id: string, part: number, edge: Edge, to: number, first?: () => void) {
  const level = activeLevel(useLayout.getState())
  const room = level?.rooms.find((r) => r.id === id)
  const rect = part < 0 ? room : room?.parts?.[part]
  if (!level || !room || !rect) return true
  const v = magnetEdge(snap(to, 0.25), level.rooms, edge === 'back' || edge === 'front' ? 'z' : 'x', id)
  const next = { ...rect, ...edgePatch(rect, edge, v) }
  const min = part < 0 ? MIN_ROOM : MIN_PART
  if (next.w < min || next.d < min || v === edgeValue(rect, edge)) return true
  const whole = part < 0 ? { ...room, x: next.x, z: next.z, w: next.w, d: next.d } : { ...room, parts: room.parts!.map((p, i) => (i === part ? next : p)) }
  if (overlapsRoom(rectsOf(whole), level.rooms, id)) return false
  first?.()
  useLayout.getState().resizeEdge(id, part, edge, v, false)
  return true
}
