import { create } from 'zustand'
import { keep, sameList, sameRecords } from '@/ha/states'
import { useHa } from '@/ha/store'
import type { Entities, HaRegistry } from '@/ha/types'
import { alertStates, attentionOf, byWeight, type HomeAlert } from '@/model/attention'
import { bindingsOf, boundStates } from '@/model/bindings'
import { ownsItem } from '@/model/geometry'
import { rolesOf } from '@/model/generate'
import { useLayout } from '@/model/layoutStore'
import type { Level } from '@/model/types'
import type { WasteDay } from '@/model/waste'
import { useMachines } from './machines'
import { useTablet } from './tablet'
import { useClock } from './useClock'
import { missedOf, useVisits, type Visit } from './visitors'
import { useWaste } from './waste'

/*
 * The alerts of the home for the interface (model/attention.ts), without the ones put off on this device: "Remind me
 * tomorrow" hides an alert for a day, unless its cause goes away and comes back (then it is a new one). Machines that have
 * finished and wait to be emptied (ui/machines.ts) stand among them, and whoever rang while nobody went to the door (ui/visitors.ts).
 */

const KEY = 'homescape-alerts-later'
const DAY = 24 * 3_600_000

function read(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>
    return Object.fromEntries(Object.entries(v).filter((x): x is [string, number] => typeof x[1] === 'number' && x[1] > Date.now()))
  } catch {
    return {}
  }
}
/** Alert id to the moment it shows again */
export const useLater = create<{ until: Record<string, number>; later: (id: string) => void }>((set, get) => ({
  until: read(),
  later: (id) => {
    const until = { ...get().until, [id]: Date.now() + DAY }
    try {
      localStorage.setItem(KEY, JSON.stringify(until))
    } catch {
      /* storage unavailable: valid for this session only */
    }
    set({ until })
  },
}))

const NONE: HomeAlert[] = []

/** Washing machine, dryer, dishwasher or 3D printer that has finished */
function finishedMachines(levels: Level[], entities: Entities, done: Record<string, number>): HomeAlert[] {
  if (!Object.keys(done).length) return NONE
  return levels.flatMap((level3d) =>
    level3d.items.flatMap((item): HomeAlert[] => {
      const at = done[item.id]
      const entity = at ? bindingsOf(item).map((id) => entities[id]).find(Boolean) : undefined
      return entity ? [{ id: `done:${item.id}:${at}`, kind: 'done', level: 'note', entity, at, item, level3d, room: level3d.rooms.find((r) => ownsItem(r, item, level3d.rooms)) }] : []
    }),
  )
}

const alertsOf = keep(
  (levels: Level[] | undefined, entities: Entities, registry: HaRegistry | null, now: number, until: Record<string, number>, done: Record<string, number> | null, waste: WasteDay | null, missed: Visit[]) => [levels, ...alertStates(entities), boundStates(entities, levels), rolesOf(registry, entities), now, until, done, waste, missed],
  (levels, entities, registry, now, until, done, waste, missed) => {
    if (!levels) return NONE
    const roles = rolesOf(registry, entities)
    const alerts = attentionOf(levels, entities, now, (id) => Boolean(roles.get(id)?.carried)).filter((a) => a.level === 'danger' || !((until[a.id] ?? 0) > now))
    const says = waste && entities[waste.entity]
    if (says) alerts.push({ id: `waste:${waste.key}`, kind: 'waste', level: 'note', entity: says })
    const [last] = missed
    const bell = last && (entities[last.bell] ?? entities[last.camera])
    if (bell) alerts.push({ id: `visitor:${last.id}`, kind: 'visitor', level: 'note', entity: bell, at: last.at, visit: last.id, picture: last.thumb, count: missed.length })
    return done || says || bell ? [...alerts, ...(done ? finishedMachines(levels, entities, done) : [])].sort(byWeight) : alerts
  },
  sameRecords,
)

/** The same list as long as it holds the same visitors */
const missedNow = keep((visits: Visit[], now: number) => [visits, now], missedOf, sameList)

/** What needs a look: danger first. Dangers cannot be put off. */
export function useAttention(): HomeAlert[] {
  const levels = useLayout((s) => s.layout?.levels)
  const until = useLater((s) => s.until)
  const done = useMachines((s) => s.done)
  const tellMachines = useTablet((s) => s.machines)
  // Bins to be put out this evening (ui/waste.ts)
  const tellWaste = useTablet((s) => s.waste)
  const waste = useWaste((s) => (s.due && !s.isOut ? s.next : null))
  // Something becomes "open for too long" without a state change: looked at every minute
  const now = Math.floor(useClock().getTime() / 60_000) * 60_000
  const visits = useVisits()
  const missed = missedNow(visits, now)
  return useHa((s) => alertsOf(levels, s.live, s.registry, now, until, tellMachines ? done : null, tellWaste ? waste : null, missed))
}
