import { useHa } from '@/ha/store'
import { bindingsOf } from '@/model/bindings'
import { cookerBelow } from '@/model/kitchen'
import { entitiesInside, unitState } from '@/model/kitchenMachines'
import { activeLevel, useLayout } from '@/model/layoutStore'
import type { Visual } from './visual'

/** Whether something cooks below a hood that has no entity of its own: it goes along with the cooker, its light on and the steam rising into it */
export function useCooks(v: Visual): boolean {
  const at = v.bound ? undefined : v.at
  const below = useLayout((s) => {
    const lv = at && (s.layout?.levels.find((l) => l.id === at.level) ?? activeLevel(s))
    return lv ? cookerBelow(lv.items, at!.x, at!.z) : undefined
  })
  return useHa((s) => {
    if (!below) return false
    return unitState(entitiesInside(below, ['stove'], bindingsOf(below).flatMap((id) => s.entities[id] ?? []))).on
  })
}
