import { homeMark, isOfThisHome } from '@/ha/demoSource'
import { friendlyName, isUnavailable } from '@/ha/derive'
import { helperOrder, HELPERS } from '@/ha/helpers'
import { keep, ofDomain } from '@/ha/states'
import { useHa } from '@/ha/store'
import type { Entities, HaRegistry, HassEntity } from '@/ha/types'
import { bindingsOf } from '@/model/bindings'
import { useLayout } from '@/model/layoutStore'
import type { Level } from '@/model/types'

export interface Helpers {
  /** By room (id): those in the Home Assistant area of a room of the plan */
  rooms: Map<string, HassEntity[]>
  /** All the others */
  home: HassEntity[]
  automations: HassEntity[]
}

/** Scenes and scripts of the home, in the order of Home Assistant and without those hidden there */
export const useScenes = () => useHa((s) => scenesOf(s.entities, s.registry))
const scenesOf = keep(
  (entities: Entities, registry: HaRegistry | null) => [ofDomain(entities, 'scene'), ofDomain(entities, 'script'), registry, homeMark()],
  (entities, registry): HassEntity[] => {
    const skip = new Set(registry?.skip)
    return Object.values(entities).filter((e) => /^(scene|script)\./.test(e.entity_id) && isOfThisHome(e.entity_id) && !isUnavailable(e) && !skip.has(e.entity_id))
  },
)

/** Helpers (ha/helpers.ts) and automations of the home. What is hidden in Home Assistant or bound to an item of the plan is left out. */
export function useHelpers(): Helpers {
  const levels = useLayout((s) => s.layout?.levels)
  return useHa((s) => helpersOf(levels, s.entities, s.registry))
}
const helpersOf = keep(
  (levels: Level[] | undefined, entities: Entities, registry: HaRegistry | null) => [levels, registry, homeMark(), ofDomain(entities, 'automation'), ...HELPERS.map((d) => ofDomain(entities, d))],
  (levels, entities, registry) => {
    const out: Helpers = { rooms: new Map(), home: [], automations: [] }
    const taken = new Set([...(registry?.skip ?? []), ...(levels ?? []).flatMap((l) => l.items.flatMap(bindingsOf))])
    const here = (e: HassEntity) => e.state !== 'unavailable' && !taken.has(e.entity_id) && isOfThisHome(e.entity_id)
    const roomOf = new Map<string, string>()
    for (const l of levels ?? []) for (const r of l.rooms) if (r.areaId && !roomOf.has(r.areaId)) roomOf.set(r.areaId, r.id)
    for (const e of HELPERS.flatMap((d) => ofDomain(entities, d)).filter(here)) {
      const room = roomOf.get(registry?.entityArea[e.entity_id] ?? '')
      if (!room) out.home.push(e)
      else if (out.rooms.has(room)) out.rooms.get(room)!.push(e)
      else out.rooms.set(room, [e])
    }
    out.home.sort(helperOrder)
    out.rooms.forEach((list) => list.sort(helperOrder))
    out.automations = ofDomain(entities, 'automation')
      .filter(here)
      .sort((a, b) => friendlyName(a).localeCompare(friendlyName(b)))
    return out
  },
)
