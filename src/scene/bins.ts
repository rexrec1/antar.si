import type { Object3D } from 'three'
import { create } from 'zustand'
import { containerOf, contentsOf, toLocal } from '@/model/containers'
import { HAS_UNITS, unitAt } from '@/model/kitchen'
import { activeLevel, useLayout } from '@/model/layoutStore'
import type { Item } from '@/model/types'

/*
 * Openness of cabinet doors (items can be placed inside cabinets, drawers and anything that opens; model/containers.ts).
 * In edit mode a cabinet stays open when it holds items or when it or an item inside it is selected (the inside is visible,
 * items can be moved). In view mode it is closed; clicking the door opens it, clicking again closes it (not on hover;
 * pressBin; in walk mode a click with the crosshair or E). A linked device inside (such as a boiler) is reachable
 * while the cabinet is open. Of a kitchen (model/kitchen.ts) only the door or the drawer opens that was pressed.
 */

interface BinState {
  /** Cabinets opened by a click in view mode; of a kitchen the doors and drawers that are open (units of kitchenInterior) */
  open: Record<string, true | string[]>
  /** unit: one door or drawer of a kitchen; without it the whole cabinet */
  toggle: (id: string, unit?: string) => void
  close: (id: string) => void
}

/** Tests and debugging: last openness of the cabinets (written by ItemNode) */
export const binsDebug: Record<string, boolean> = {}

export const useBins = create<BinState>((set, get) => ({
  open: {},
  toggle: (id, unit) => {
    const { [id]: now, ...rest } = get().open
    if (!unit) return set({ open: now ? rest : { ...rest, [id]: true } })
    const units = Array.isArray(now) ? now : []
    const next = units.includes(unit) ? units.filter((u) => u !== unit) : [...units, unit]
    set({ open: next.length ? { ...rest, [id]: next } : rest })
  },
  close: (id) => {
    if (!get().open[id]) return
    const rest = { ...get().open }
    delete rest[id]
    set({ open: rest })
  },
}))

type Point = { x: number; y: number; z: number }
/** The door or drawer a pressed part belongs to (kit/kitchen.tsx): an open one stands out of its row, where its place tells nothing any more */
export function opensOf(part?: Object3D | null): string | undefined {
  for (let p = part; p && p.userData.itemId == null; p = p.parent) if (typeof p.userData.opens === 'string') return p.userData.opens
  return undefined
}
/** The door or drawer of a kitchen at a point in the world; null: nothing opens there, undefined: the item opens as a whole */
function unitOn(it: Item, at?: Point, part?: Object3D | null): string | null | undefined {
  if (!HAS_UNITS.includes(it.kind)) return undefined
  const unit = opensOf(part)
  if (unit) return unit
  const items = activeLevel(useLayout.getState())?.items
  if (!at || !items) return null
  const { lx, lz } = toLocal(it, at.x, at.z)
  return unitAt(items, it, lx, at.y, lz)
}
/** A press on a cabinet: opens it or closes it again. part: what was pressed of it */
export function pressBin(it: Item, at?: Point, part?: Object3D | null) {
  const unit = unitOn(it, at, part)
  if (unit !== null) useBins.getState().toggle(it.id, unit)
}
/** Whether what one points at is open; null where nothing opens */
export function binOpenAt(it: Item, at?: Point, part?: Object3D | null): boolean | null {
  const unit = unitOn(it, at, part)
  const now = useBins.getState().open[it.id]
  return unit === null ? null : unit === undefined || now === true ? Boolean(now) : Boolean(now?.includes(unit))
}

/** Whether cabinet (id) is open now: in edit mode when it holds items or it / an item inside is selected, in view mode when clicked open. unit: that door or drawer of it */
export function useBinOpen(boxId: string | null, unit = '') {
  const edit = useLayout((s) => s.mode === 'edit')
  const hot = useBins((s) => {
    const now = boxId ? s.open[boxId] : undefined
    return now === true || Boolean(now && (!unit || now.includes(unit)))
  })
  const selected = useLayout((s) => {
    if (!boxId || s.selection?.type !== 'item') return false
    if (s.selection.id === boxId) return s.mode === 'edit'
    const lv = activeLevel(s)
    const it = lv?.items.find((i) => i.id === s.selection!.id)
    return Boolean(lv && it && containerOf(lv.items, it)?.box.id === boxId)
  })
  const filled = useLayout((s) => {
    if (!boxId || s.mode !== 'edit') return false
    const lv = activeLevel(s)
    const box = lv?.items.find((i) => i.id === boxId)
    return Boolean(lv && box && contentsOf(lv.items, box).length)
  })
  if (!boxId) return false
  return edit ? filled || selected : hot || selected
}
