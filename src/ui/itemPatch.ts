import { activeLevel, useLayout } from '@/model/layoutStore'
import { checkItem, type Check } from '@/model/rules'
import type { Item } from '@/model/types'

/** Whether an item of the open floor may change like this: its place, size and shape by the rules (model/rules.ts) */
export function checkPatch(item: Item, patch: Partial<Item>): Check {
  const level = activeLevel(useLayout.getState())
  if (!level) return { ok: false }
  const n = { ...item, ...patch }
  return checkItem(level, { kind: n.kind, x: n.x, z: n.z, rot: n.rot, y: n.y, len: n.len, len2: n.len2, variant: n.variant, mount: n.mount, swing: n.swing, walls: n.walls, kitchen: n.kitchen }, item.id)
}

/** Another length with one end staying where it is (left and right as seen from the front); null: both ends move */
export function lengthPatch(item: Item, from: number, to: number, keep: 'left' | 'right' | null): Partial<Item> {
  const by = keep ? ((to - from) / 2) * (keep === 'left' ? 1 : -1) : 0
  return { len: to, ...(by ? { x: item.x + by * Math.cos(item.rot), z: item.z - by * Math.sin(item.rot) } : {}) }
}

/** The end of a piece of furniture along a wall that has to stay: where it stands against something. null: neither, or both */
export function endToKeep(item: Item, len: number): 'left' | 'right' | null {
  const grows = (keep: 'left' | 'right') => checkPatch(item, lengthPatch(item, len, len + 0.06, keep)).ok
  const [toRight, toLeft] = [grows('left'), grows('right')]
  return toRight === toLeft ? null : toRight ? 'left' : 'right'
}
