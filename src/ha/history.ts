import { useEffect, useState } from 'react'
import { deviceClass, domainOf, isUnavailable, num } from './derive'
import { sourceOf, useHa } from './store'
import type { HassEntity } from './types'

/*
 * What an entity did in the last day, week or month, read from Home Assistant's recorder:
 * - a number that is measured (temperature, power): its long-term statistics when it has them (averages of 5 minutes or an
 *   hour, so a power meter that reports every second stays light for a tablet), else its state changes
 * - a number that adds up (energy, water): how much came together per hour or day
 * - everything else (doors, motion, locks, lights): its states and when they changed
 * Everything here only reads.
 */

export type Range = 'day' | 'week' | 'month'
export type HistoryForm = 'line' | 'bars' | 'states'

export interface Point {
  t: number
  v: number
}
export interface Span {
  from: number
  to: number
  state: string
}
export interface History {
  form: HistoryForm
  start: number
  end: number
  points: Point[]
  /** Bars: the width of one in time */
  step: number
  spans: Span[]
}

const HOUR = 3_600_000
const LENGTH: Record<Range, number> = { day: 24 * HOUR, week: 7 * 24 * HOUR, month: 30 * 24 * HOUR }

/** Texts and moments: their history says nothing */
const NO_HISTORY = ['camera', 'scene', 'script', 'button', 'input_button', 'event', 'image', 'update', 'todo', 'calendar', 'conversation', 'tts', 'stt', 'sun', 'zone', 'automation', 'input_text', 'text', 'date', 'time', 'datetime', 'input_datetime', 'weather', 'timer']

/** How an entity's past is drawn; null: not at all */
export function historyForm(e: HassEntity | undefined): HistoryForm | null {
  if (!e) return null
  const d = domainOf(e.entity_id)
  if (NO_HISTORY.includes(d)) return null
  if (['sensor', 'number', 'input_number', 'counter'].includes(d)) {
    if (deviceClass(e) === 'timestamp' || deviceClass(e) === 'date') return null
    const numeric = num(e.state) != null || typeof e.attributes.unit_of_measurement === 'string' || typeof e.attributes.state_class === 'string'
    if (!numeric) return 'states'
    return /^total/.test(String(e.attributes.state_class ?? '')) ? 'bars' : 'line'
  }
  return 'states'
}

/** Ranges that exist: the recorder keeps states for about ten days, statistics for good */
export const rangesOf = (e: HassEntity): Range[] => (typeof e.attributes.state_class === 'string' ? ['day', 'week', 'month'] : ['day', 'week'])

type Row = { s?: string; lu?: number; lc?: number; state?: string; last_changed?: string; last_updated?: string }
type Stat = { start: number | string; end?: number | string; mean?: number | null; state?: number | null; change?: number | null; sum?: number | null }

const timeOf = (v: number | string | undefined) => (typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(String(v)))

async function states(e: HassEntity, start: number, end: number): Promise<{ t: number; s: string }[]> {
  const answer = await sourceOf(e.entity_id)?.message?.<Record<string, Row[]>>({
    type: 'history/history_during_period',
    start_time: new Date(start).toISOString(),
    end_time: new Date(end).toISOString(),
    entity_ids: [e.entity_id],
    minimal_response: true,
    no_attributes: true,
    significant_changes_only: false,
  })
  return (answer?.[e.entity_id] ?? []).map((r) => ({ t: Math.max(start, timeOf(r.lc ?? r.lu ?? r.last_changed ?? r.last_updated)), s: r.s ?? r.state ?? 'unknown' })).filter((r) => Number.isFinite(r.t))
}

async function statistics(e: HassEntity, start: number, end: number, period: '5minute' | 'hour' | 'day', type: 'mean' | 'change'): Promise<Point[]> {
  const answer = await sourceOf(e.entity_id)?.message?.<Record<string, Stat[]>>({
    type: 'recorder/statistics_during_period',
    start_time: new Date(start).toISOString(),
    end_time: new Date(end).toISOString(),
    statistic_ids: [e.entity_id],
    period,
    types: [type],
  })
  return (answer?.[e.entity_id] ?? []).flatMap((r) => {
    const v = r[type]
    return typeof v === 'number' ? [{ t: timeOf(r.start), v }] : []
  })
}

/** At most this many points on a line: more than a tablet has pixels for says nothing more */
const MOST = 300
function thin(points: Point[]): Point[] {
  if (points.length <= MOST) return points
  const size = points.length / MOST
  return Array.from({ length: MOST }, (_, i) => {
    const part = points.slice(Math.floor(i * size), Math.max(Math.floor(i * size) + 1, Math.floor((i + 1) * size)))
    return { t: part[Math.floor(part.length / 2)].t, v: part.reduce((a, p) => a + p.v, 0) / part.length }
  })
}

export async function loadHistory(e: HassEntity, range: Range): Promise<History> {
  const form = historyForm(e) ?? 'states'
  const end = Date.now()
  // Bars stand on whole hours and days
  const start = form === 'bars' && range !== 'day' ? new Date(end - LENGTH[range] + 24 * HOUR).setHours(0, 0, 0, 0) : form === 'bars' ? Math.ceil((end - LENGTH.day) / HOUR) * HOUR : end - LENGTH[range]
  const base = { form, start, end, points: [], spans: [], step: range === 'day' ? HOUR : 24 * HOUR }
  if (form === 'bars') return { ...base, points: await statistics(e, start, end, range === 'day' ? 'hour' : 'day', 'change') }
  if (form === 'line') {
    let points: Point[] = []
    if (typeof e.attributes.state_class === 'string') points = await statistics(e, start, end, range === 'day' ? '5minute' : 'hour', 'mean').catch(() => [])
    if (points.length < 2) points = thin((await states(e, start, end)).flatMap(({ t, s }) => (num(s) != null ? [{ t, v: Number(s) }] : [])))
    const now = num(e.state)
    if (now != null) points = [...points, { t: end, v: now }]
    return { ...base, points }
  }
  const rows = await states(e, start, end)
  const spans = rows.map((r, i): Span => ({ from: r.t, to: rows[i + 1]?.t ?? end, state: r.s }))
  // Repeated states (an attribute changed) are one span
  const joined: Span[] = []
  for (const s of spans) {
    const last = joined[joined.length - 1]
    if (last && last.state === s.state) last.to = s.to
    else if (s.to > s.from) joined.push({ ...s })
  }
  return { ...base, spans: joined }
}

const kept = new Map<string, { at: number; got: History }>()
const FRESH = 60_000

/** History of an entity; keeps the last picture while a new range loads */
export function useHistory(e: HassEntity, range: Range) {
  const id = e.entity_id
  const connection = useHa((s) => s.source)
  const [got, setGot] = useState<{ key: string; history: History } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const key = `${id}|${range}`
  // A state that changes (not a number that drifts) is drawn anew
  const change = historyForm(e) === 'states' ? e.state : ''
  const dead = isUnavailable(e)
  useEffect(() => {
    let ended = false
    const hit = kept.get(`${key}|${change}`)
    const load = hit && Date.now() - hit.at < FRESH ? Promise.resolve(hit.got) : loadHistory(useHa.getState().entities[id] ?? e, range)
    load.then(
      (history) => {
        if (kept.size > 40) kept.clear()
        kept.set(`${key}|${change}`, { at: Date.now(), got: history })
        if (ended) return
        setGot({ key, history })
        setFailed(null)
      },
      () => !ended && setFailed(key),
    )
    return () => {
      ended = true
    }
    // The entity object changes with every reading: the id says which one it is
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [key, change, connection, dead])
  const same = got?.key.startsWith(`${id}|`) ? got : null
  return { history: same?.history ?? null, loading: got?.key !== key && failed !== key, failed: failed === key }
}
