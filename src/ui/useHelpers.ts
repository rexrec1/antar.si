import { useMemo } from 'react'
import { isOfThisHome } from '@/ha/demoSource'
import { friendlyName, isUnavailable } from '@/ha/derive'
import { helperOrder, isHelper } from '@/ha/helpers'
import { useHa } from '@/ha/store'
import type { HassEntity } from '@/ha/types'
import { bindingsOf } from '@/model/bindings'
import { useLayout } from '@/model/layoutStore'

export interface Helpers {
  /** By room (id): those in the Home Assistant area of a room of the plan */
  rooms: Map<string, HassEntity[]>
  /** All the others */
  home: HassEntity[]
  automations: HassEntity[]
}

/** Scenes and scripts of the home, in the order of Home Assistant and without those hidden there */
export function useScenes(): HassEntity[] {
  const entities = useHa((s) => s.entities)
  const registry = useHa((s) => s.registry)
  return useMemo(() => {
    const skip = new Set(registry?.skip)
    return Object.values(entities).filter((e) => /^(scene|script)\./.test(e.entity_id) && isOfThisHome(e.entity_id) && !isUnavailable(e) && !skip.has(e.entity_id))
  }, [entities, registry])
}

/** Helpers (ha/helpers.ts) and automations of the home. What is hidden in Home Assistant or bound to an item of the plan is left out. */
export function useHelpers(): Helpers {
  const layout = useLayout((s) => s.layout)
  const entities = useHa((s) => s.entities)
  const registry = useHa((s) => s.registry)
  return useMemo(() => {
    const out: Helpers = { rooms: new Map(), home: [], automations: [] }
    const levels = layout?.levels ?? []
    const taken = new Set([...(registry?.skip ?? []), ...levels.flatMap((l) => l.items.flatMap(bindingsOf))])
    const roomOf = new Map<string, string>()
    for (const l of levels) for (const r of l.rooms) if (r.areaId && !roomOf.has(r.areaId)) roomOf.set(r.areaId, r.id)
    for (const e of Object.values(entities)) {
      if (e.state === 'unavailable' || taken.has(e.entity_id) || !isOfThisHome(e.entity_id)) continue
      if (e.entity_id.startsWith('automation.')) out.automations.push(e)
      if (!isHelper(e)) continue
      const room = roomOf.get(registry?.entityArea[e.entity_id] ?? '')
      if (room) out.rooms.set(room, [...(out.rooms.get(room) ?? []), e])
      else out.home.push(e)
    }
    out.home.sort(helperOrder)
    out.rooms.forEach((list) => list.sort(helperOrder))
    out.automations.sort((a, b) => friendlyName(a).localeCompare(friendlyName(b)))
    return out
  }, [layout, entities, registry])
}
