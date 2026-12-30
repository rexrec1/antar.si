import type { Entities, HassEntity } from '@/ha/types'

/*
 * One day of the home as Home Assistant's recorder remembers it (ha/past.ts reads it): the moments at which each device
 * changed. The house log lists what happened (model/houseLog.ts), and the 3D home goes back to any moment of it (statesAt).
 */

/** A device changed: its state from then on, and those of its attributes that were asked for */
export interface PastRow {
  t: number
  s: string
  a?: Record<string, unknown>
}
export interface PastDay {
  /** Midnight, and the midnight after it (ms) */
  start: number
  end: number
  rows: Map<string, PastRow[]>
}

const MIN = 60_000
const SILENT = ['unavailable', 'unknown']
/** Home Assistant started again, a device was out of reach for a moment (ms): what it was before goes on */
const GAP = 10 * MIN

const sameParts = (a: PastRow['a'], b: PastRow['a']) => a === b || JSON.stringify(a) === JSON.stringify(b)

/** Rows in their order, without repetitions and short silences */
export function tidy(rows: PastRow[]): PastRow[] {
  const all = [...rows].sort((a, b) => a.t - b.t)
  const out: PastRow[] = []
  all.forEach((r, i) => {
    const before = out[out.length - 1]
    if (before && SILENT.includes(r.s) && !SILENT.includes(before.s)) {
      const back = all.findIndex((x, k) => k > i && !SILENT.includes(x.s))
      if (back > 0 && all[back].t - r.t < GAP) return
    }
    if (before && before.s === r.s && sameParts(before.a, r.a)) return
    out.push(r)
  })
  return out
}

/** Which row counts at a moment; -1: nothing is known yet */
export function rowAt(rows: PastRow[], t: number): number {
  let lo = 0
  let hi = rows.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (rows[mid].t <= t) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}

/** States already made: a device that did not change between two moments stays the same object, so nothing of it is drawn again */
export interface Made {
  of: Map<string, { rows: PastRow[]; i: number; e: HassEntity }>
  last: Entities
}
export const nothingMade = (): Made => ({ of: new Map(), last: {} })

/** The devices of a day as they were at a moment (the same object while nothing changed). now: the present, which names them and tells what the past leaves out */
export function statesAt(day: PastDay, t: number, now: Entities, made: Made): Entities {
  const out: Entities = {}
  let count = 0
  let same = true
  for (const [id, rows] of day.rows) {
    const is = now[id]
    if (!is) continue
    count++
    const i = rowAt(rows, t)
    const had = made.of.get(id)
    if (had?.i === i && had.rows === rows) {
      out[id] = had.e
      same &&= made.last[id] === had.e
      continue
    }
    same = false
    const row = rows[i]
    // Attributes move too: the state is as old as the first row that has it
    let k = i
    while (k > 0 && rows[k - 1].s === row.s) k--
    const since = new Date(row ? rows[k].t : day.start).toISOString()
    const e: HassEntity = { ...is, state: row?.s ?? 'unknown', attributes: row?.a ? { ...is.attributes, ...row.a } : is.attributes, last_changed: since, last_updated: since }
    made.of.set(id, { rows, i, e })
    out[id] = e
  }
  if (same && Object.keys(made.last).length === count) return made.last
  return (made.last = out)
}
