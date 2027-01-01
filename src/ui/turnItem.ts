import { moveWithContents } from '@/model/containers'
import { activeLevel, useLayout } from '@/model/layoutStore'

/** Turns an item of the open floor by so many degrees (one undo step); what lies in a cabinet turns with it (model/containers.ts) */
export function turnItem(id: string, deg: number) {
  const s = useLayout.getState()
  const level = activeLevel(s)
  const item = level?.items.find((i) => i.id === id)
  if (!level || !item) return
  moveWithContents(level.items, id, { rot: item.rot + (deg * Math.PI) / 180 }).forEach((m, i) => s.updateItem(m.id, m.patch, i === 0))
}
