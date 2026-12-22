import { create } from 'zustand'
import { deviceClass, domainOf, isRunning, isUnavailable } from '@/ha/derive'
import { loadHistory } from '@/ha/history'
import { isSimulated, useHa } from '@/ha/store'
import type { Entities, HassEntity } from '@/ha/types'
import { t } from '@/i18n'
import { bindingsOf } from '@/model/bindings'
import { type Cycle, machineOf, pastCycle, sightOf, stepCycle } from '@/model/machines'
import { useLayout } from '@/model/layoutStore'
import type { Item } from '@/model/types'
import { itemName } from './Bindings'
import { useTablet } from './tablet'

/*
 * Watches the washing machine, the dryer, the dishwasher and the 3D printer of the home (model/machines.ts) and remembers
 * which of them has finished and waits for someone: shown as an alert (ui/useAttention.ts), on the clock, on its card and
 * on the machine itself in the 3D home. What happened before the app was opened is read from Home Assistant's history.
 * "Emptied" belongs to this device; opening the machine's door (when it has a contact) or a new run ends it everywhere.
 */

interface MachinesState {
  /** Item id of a machine that waits to be emptied, and when it had finished */
  done: Record<string, number>
  /** The machine that finished just now, while the app was watching */
  latest: { id: string; at: number } | null
}
export const useMachines = create<MachinesState>(() => ({ done: {}, latest: null }))

const KEY = 'homescape-machines'
const MIN = 60_000
/** A run older than this is forgotten (ms) */
const FORGET = 48 * 60 * MIN
/** With a longer break between two looks a whole run may have been missed (ms) */
const BREAK = 10 * MIN

type Kept = { at: number; cycles: Record<string, Cycle> }
function read(): Kept {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Kept>
    const ok = (c: Partial<Cycle> | null): c is Cycle => c != null && Number.isFinite(c.from) && Number.isFinite(c.last) && (c.end === undefined || Number.isFinite(c.end)) && Date.now() - c.last! < FORGET
    return { at: Number(v.at) || 0, cycles: Object.fromEntries(Object.entries(v.cycles ?? {}).filter(([, c]) => ok(c))) }
  } catch {
    return { at: 0, cycles: {} }
  }
}
let { at: lookedAt, cycles } = read()
let savedAt = 0
function save(now: number) {
  savedAt = now
  try {
    localStorage.setItem(KEY, JSON.stringify({ at: now, cycles } satisfies Kept))
  } catch {
    /* storage unavailable: valid for this session only */
  }
}

/** Added to the clock by the checks: a wash takes longer than they may */
let ahead = 0
const clock = () => Date.now() + ahead

const machines = () => (useLayout.getState().layout?.levels ?? []).flatMap((l) => l.items).filter((it) => machineOf(it) && bindingsOf(it).length > 0)
const entitiesOf = (item: Item, entities: Entities) => bindingsOf(item).flatMap((id) => (entities[id] ? [entities[id]] : []))

/** A look at every machine. tell: what has just finished is said out loud */
function look(tell: boolean) {
  const { entities } = useHa.getState()
  const now = clock()
  const watched = now - lookedAt < BREAK
  let news = false
  let latest: MachinesState['latest'] = null
  for (const item of machines()) {
    const all = entitiesOf(item, entities)
    if (!all.length) continue
    const was = cycles[item.id]
    const sight = sightOf(machineOf(item)!, all)
    const is = stepCycle(was, sight, now, watched)
    if (is === was) continue
    cycles = Object.fromEntries([...Object.entries(cycles).filter(([id]) => id !== item.id), ...(is ? [[item.id, is] as const] : [])])
    if (!was || was.end !== is?.end || was.over !== is?.over) news = true
    // Not what was found late, when a tablet wakes up or another home is opened
    if (tell && is?.end != null && !is.over && was?.end !== is.end && now - is.end < sight.rest + 2 * MIN) latest = { id: item.id, at: is.end }
  }
  lookedAt = now
  if (news) publish()
  if (news || now - savedAt > MIN) save(now)
  if (!latest) return
  useMachines.setState({ latest })
  const item = machines().find((it) => it.id === latest.id)
  if (item && useTablet.getState().machines) useHa.setState({ notice: t('{name} has finished', { name: machineName(item, entities) }) })
}

function publish() {
  const done = Object.fromEntries(Object.entries(cycles).flatMap(([id, c]) => (c.end != null && !c.over ? [[id, c.end]] : [])))
  const now = useMachines.getState().done
  if (Object.keys(done).length !== Object.keys(now).length || Object.keys(done).some((id) => done[id] !== now[id])) useMachines.setState({ done })
}

/** The dishwasher in a kitchen island is called by what it is */
export function machineName(item: Item, entities: Entities) {
  if (item.kind === 'kitchenIsland') return t('Dishwasher')
  return itemName(item, item.entityId ? entities[item.entityId] : undefined)
}

/** Somebody took care of it */
export function emptied(id: string) {
  const c = cycles[id]
  if (!c) return
  cycles = { ...cycles, [id]: { ...c, over: true } }
  publish()
  save(clock())
}

/** Machines whose past was asked for on this connection */
const asked = new Set<string>()

/** Reads the last day of a machine's power sensor: a run that ended, or began, before the app was opened */
async function lookBack(item: Item, power: HassEntity) {
  const { source } = useHa.getState()
  const past = await loadHistory(power, 'day').catch(() => null)
  if (useHa.getState().source !== source || !past?.points.length) return
  const works = (v: number) => isRunning({ ...power, state: String(v) })
  const found = pastCycle(past.points, works, sightOf(machineOf(item)!, [power]).rest, clock())
  if (!found) return
  const known = cycles[item.id]
  // What this device knows already (emptied, still counting) stays, unless the history has a later end or an earlier start
  if (!known || (found.end ?? 0) > (known.end ?? known.last) + 10 * MIN) cycles = { ...cycles, [item.id]: found }
  else if (known.end == null && found.end == null && found.from < known.from) cycles = { ...cycles, [item.id]: { ...known, from: found.from } }
  look(false)
  publish()
  save(clock())
}

/** Follows the machines as long as the app is open (App) */
export function startMachines() {
  let seen: unknown = null
  const check = () => {
    const { source, entities } = useHa.getState()
    if (!source || !Object.keys(entities).length || !useLayout.getState().layout) return
    // The first look at a connection says nothing out loud: it finds what was there before
    const first = seen !== source
    seen = source
    if (first) asked.clear()
    look(!first)
    if (source.kind !== 'live') return
    // Also a machine that came later: the plan of another device, one bound a moment ago
    for (const item of machines()) {
      const power = asked.has(item.id) ? undefined : entitiesOf(item, entities).find((e) => domainOf(e.entity_id) === 'sensor' && deviceClass(e) === 'power' && !isUnavailable(e))
      if (!power || isSimulated(power.entity_id)) continue
      asked.add(item.id)
      void lookBack(item, power)
    }
  }
  const offHa = useHa.subscribe((s, p) => {
    if (s.entities === p.entities) return
    if (seen !== s.source || machines().some((it) => bindingsOf(it).some((id) => s.entities[id] !== p.entities[id]))) check()
  })
  const offPlan = useLayout.subscribe((s, p) => {
    if (s.layout?.levels !== p.layout?.levels) check()
  })
  const timer = setInterval(check, MIN / 2)
  check()
  publish()
  return () => {
    offHa()
    offPlan()
    clearInterval(timer)
  }
}

/** For the checks: as if this many more minutes had passed */
export function machinesLater(minutes: number) {
  ahead += minutes * MIN
  look(true)
  return cycles
}
