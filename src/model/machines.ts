import { deviceClass, domainOf, isBusy, isUnavailable, saysFinished, tellsWork } from '@/ha/derive'
import type { Entities, HassEntity } from '@/ha/types'
import { bindingsOf } from './bindings'
import { builtIn } from './kitchen'
import { entitiesInside } from './kitchenMachines'
import type { Item } from './types'

/*
 * Machines that work for an hour or two and then wait for someone: washing machine, dryer, dishwasher, 3D printer. Once one
 * has finished, the home says so (ui/machines.ts) until somebody opens it, starts it again or says that it is emptied. A
 * machine that reports its state in words tells it itself; one on a plug with a power meter has finished when it draws next
 * to nothing for a while after a real run (it also rests between two turns of the drum).
 */

const MIN = 60_000
/** A shorter stretch of work was no wash: somebody switched it on and off, or the plug measured a moment (ms) */
const REAL_RUN = 10 * MIN
/** Nobody needs to be told after this time (ms) */
const WAITS = 12 * 60 * MIN

type Machine = 'washer' | 'dryer' | 'dishwasher' | 'printer'
/** How long next to no power means the end, not a rest (ms): a dishwasher dries for a while without drawing any */
export const REST: Record<Machine, number> = { washer: 5 * MIN, dryer: 5 * MIN, dishwasher: 15 * MIN, printer: 5 * MIN }
/** A machine that tells its state in words or by a contact does not rest: a moment is enough against a flicker (ms) */
const FLICKER = 1 * MIN

export function machineOf(item: Item): Machine | null {
  switch (item.kind) {
    case 'washer':
    case 'dryer':
    case 'dishwasher':
      return item.kind
    case 'printer':
      return item.variant === '3d' ? 'printer' : null
    case 'kitchenCounter':
    case 'kitchenIsland':
      return builtIn(item).includes('dishwasher') ? 'dishwasher' : null
    default:
      return null
  }
}

/** What belongs to the machine of an item: everything bound to it; of a kitchen only what the dishwasher in it has */
export const machineParts = (item: Item, entities: Entities): HassEntity[] => entitiesInside(item, ['dishwasher'], bindingsOf(item).flatMap((id) => entities[id] ?? []))

/** One run of a machine */
export interface Cycle {
  /** When the work began, and the last moment it was seen at work */
  from: number
  last: number
  /** When it had finished; missing: it still works */
  end?: number
  /** It was opened or emptied, or too long ago */
  over?: boolean
  /** Its state in words went on to something else since the end */
  left?: boolean
}

/** What the entities of a machine tell right now */
export interface Sight {
  /** null: nothing tells (a plug alone, no connection) */
  busy: boolean | null
  /** Since when its state in words says that it has finished */
  finished: number | null
  /** When its door was last opened or closed */
  door: number | null
  /** How long it may stand still during a run */
  rest: number
  /** Everything it is made of answers */
  whole?: boolean
}

const since = (e: HassEntity) => Date.parse(e.last_changed ?? '') || 0
const isPower = (e: HassEntity) => domainOf(e.entity_id) === 'sensor' && deviceClass(e) === 'power' && !isUnavailable(e)

export function sightOf(machine: Machine, all: HassEntity[]): Sight {
  const said = all.filter(saysFinished).map(since)
  const doors = all.filter((e) => domainOf(e.entity_id) === 'binary_sensor' && ['door', 'opening'].includes(deviceClass(e)) && !isUnavailable(e)).map(since)
  return {
    busy: tellsWork(all) ? isBusy(all) : null,
    finished: said.length ? Math.max(...said) : null,
    door: doors.length ? Math.max(...doors) : null,
    rest: all.some(isPower) ? REST[machine] : FLICKER,
    whole: !all.some(isUnavailable),
  }
}

/** A finished run is over once the door was used after it, or half a day has passed */
const waiting = (c: Cycle, s: Pick<Sight, 'door'>, now: number): Cycle => (c.over || (now - c.end! < WAITS && !(s.door != null && s.door > c.end! + MIN / 2)) ? c : { ...c, over: true })

/**
 * The run of a machine after another look at it; the same object when nothing changed. watched: the last look was a moment
 * ago, no run can have been missed since. Then a "finished" that is only back (Home Assistant started again, the connection
 * was lost) is the old one, although its time is new.
 */
export function stepCycle(was: Cycle | undefined, s: Sight, now: number, watched = true): Cycle | undefined {
  if (s.finished != null) {
    if (was?.end != null && (was.end >= s.finished - MIN || (watched && !was.left))) return waiting(was, s, now)
    return waiting({ from: Math.min(was && was.end == null ? was.from : s.finished, s.finished), last: s.finished, end: s.finished }, s, now)
  }
  if (s.busy == null) return was
  if (s.busy) return was && was.end == null ? { ...was, last: now } : { from: now, last: now }
  if (!was) return undefined
  if (was.end != null) return waiting(s.whole && !was.left ? { ...was, left: true } : was, s, now)
  if (now - was.last < s.rest) return was
  return was.last - was.from >= REAL_RUN ? waiting({ ...was, end: was.last }, s, now) : undefined
}

/** The last run in the past of a power sensor: what the app did not see because it was not open */
export function pastCycle(points: { t: number; v: number }[], works: (v: number) => boolean, rest: number, now: number): Cycle | undefined {
  let c: Cycle | undefined
  points.forEach((p, i) => {
    const until = points[i + 1]?.t ?? now
    const sight = { finished: null, door: null, rest }
    if (works(p.v)) c = { ...stepCycle(c, { ...sight, busy: true }, p.t)!, last: until }
    else c = stepCycle(c, { ...sight, busy: false }, until)
  })
  return c
}
