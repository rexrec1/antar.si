import { type PastDay, type PastRow, tidy } from '@/model/pastDay'
import { deviceClass, domainOf, num } from './derive'
import { sourceOf } from './store'
import type { Entities, HaSource, HassEntity } from './types'

/*
 * What the devices of the home did on a day, read from Home Assistant's recorder for the house log (ui/logState.ts). Only
 * reading. It is asked for in small parts, what tells most first: a home runs on a small computer or on the tablet itself.
 * What is measured (the air of the rooms, the power of a machine) comes from the statistics, a few numbers an hour.
 */

/** What the picture needs besides the state; everything else stays as it is now */
const KEPT: Record<string, string[]> = {
  light: ['brightness', 'color_mode', 'rgb_color', 'hs_color', 'xy_color', 'color_temp_kelvin', 'color_temp', 'effect'],
  cover: ['current_position', 'current_tilt_position'],
  climate: ['hvac_action', 'temperature', 'current_temperature', 'target_temp_high', 'target_temp_low', 'fan_mode'],
  water_heater: ['temperature', 'current_temperature'],
  humidifier: ['humidity', 'current_humidity'],
  fan: ['percentage', 'oscillating'],
  media_player: ['media_title', 'media_artist', 'volume_level', 'source', 'is_volume_muted'],
  weather: ['temperature', 'wind_speed', 'wind_bearing', 'cloud_coverage'],
  event: ['event_type'],
}
/** Devices in one question, and questions on their way at the same time */
const SIZE = 50
const AT_ONCE = 2
const HOUR = 3_600_000
const MIN = 60_000

type Row = { s?: string; lu?: number; a?: Record<string, unknown>; state?: string; last_updated?: string; attributes?: Record<string, unknown> }
type Stat = { start: number | string; mean?: number | null }
const timeOf = (v: number | string | undefined) => (typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(String(v)))
const pick = (a: Record<string, unknown> | undefined, keys: string[]) => (a ? Object.fromEntries(keys.flatMap((k) => (k in a ? [[k, a[k]]] : []))) : undefined)

type Way = 'moments' | 'looks' | 'covers' | 'air' | 'power'
const isNumber = (e: HassEntity) => domainOf(e.entity_id) === 'sensor' && num(e.state) != null
function wayOf(e: HassEntity): Way {
  const d = domainOf(e.entity_id)
  if (isNumber(e)) return deviceClass(e) === 'power' ? 'power' : 'air'
  return d === 'cover' ? 'covers' : KEPT[d] ? 'looks' : 'moments'
}

async function states(source: HaSource, ids: string[], start: number, end: number, way: Way): Promise<[string, PastRow[]][]> {
  const attributes = way === 'looks' || way === 'covers'
  const answer = await source.message!<Record<string, Row[]> | null>({
    type: 'history/history_during_period',
    start_time: new Date(start).toISOString(),
    end_time: new Date(end).toISOString(),
    entity_ids: ids,
    minimal_response: !attributes,
    no_attributes: !attributes,
    // A cover on its way tells its position; a player would tell every second how far it is
    significant_changes_only: way === 'looks',
  })
  return Object.entries(answer ?? {}).map(([id, rows]) => {
    const keys = KEPT[domainOf(id)] ?? []
    return [id, tidy(rows.map((r) => ({ t: Math.max(start, timeOf(r.lu ?? r.last_updated)), s: r.s ?? r.state ?? 'unknown', ...(attributes ? { a: pick(r.a ?? r.attributes, keys) } : {}) })).filter((r) => Number.isFinite(r.t)))]
  })
}

const rounded = (e: HassEntity, v: number) => String(deviceClass(e) === 'temperature' ? Math.round(v * 10) / 10 : deviceClass(e) === 'power' && v < 20 ? Math.round(v * 10) / 10 : Math.round(v))

/** Numbers of a day: the averages of the statistics, for the air of the rooms with a value every quarter of an hour in between */
async function numbers(source: HaSource, list: HassEntity[], start: number, end: number, way: Way): Promise<[string, PastRow[]][]> {
  const kept = list.filter((e) => typeof e.attributes.state_class === 'string')
  const step = way === 'power' ? HOUR / 12 : HOUR
  const answer = kept.length
    ? await source.message!<Record<string, Stat[]> | null>({
        type: 'recorder/statistics_during_period',
        // An hour more, so there is a value from midnight on
        start_time: new Date(start - (way === 'air' ? HOUR : 0)).toISOString(),
        end_time: new Date(end).toISOString(),
        statistic_ids: kept.map((e) => e.entity_id),
        period: way === 'power' ? '5minute' : 'hour',
        types: ['mean'],
      }).catch(() => null)
    : null
  const out: [string, PastRow[]][] = []
  const rest: HassEntity[] = []
  for (const e of list) {
    const points = (answer?.[e.entity_id] ?? []).flatMap((r) => (typeof r.mean === 'number' ? [{ t: timeOf(r.start), v: r.mean }] : []))
    if (!points.length) {
      rest.push(e)
      continue
    }
    const rows: PastRow[] = []
    if (way === 'power') for (const p of points) rows.push({ t: p.t, s: rounded(e, p.v) })
    else
      points.forEach((p, i) => {
        // The average of an hour belongs to its middle
        const next = points[i + 1]
        const mid = p.t + step / 2
        rows.push({ t: mid, s: rounded(e, p.v) })
        if (next && next.t - p.t === step) for (let k = 1; k < 4; k++) rows.push({ t: mid + (k * step) / 4, s: rounded(e, p.v + ((next.v - p.v) * k) / 4) })
      })
    out.push([e.entity_id, fromStart(tidy(rows), start)])
  }
  // Without statistics: the readings themselves, one in five minutes is enough
  if (rest.length)
    for (const [id, rows] of await states(source, rest.map((e) => e.entity_id), start, end, 'moments')) {
      const thin: PastRow[] = []
      for (const r of rows) if (num(r.s) == null || !thin.length || r.t - thin[thin.length - 1].t >= 5 * MIN) thin.push(r)
      out.push([id, thin])
    }
  return out
}

/** The first value counts from midnight on */
function fromStart(rows: PastRow[], start: number): PastRow[] {
  const i = rows.findLastIndex((r) => r.t <= start)
  const cut = i > 0 ? rows.slice(i) : rows
  return cut.length ? [{ ...cut[0], t: start }, ...cut.slice(1)] : cut
}

/**
 * Reads a day. ids: whose, the ones that tell most first; got: called with what is known so far, again and again. Fails when
 * Home Assistant answers nothing at all.
 */
export async function loadDay(ids: string[], entities: Entities, start: number, end: number, got: (day: PastDay) => void, ended: () => boolean): Promise<void> {
  const until = Math.min(end, Date.now())
  const rows = new Map<string, PastRow[]>()
  const parts: { source: HaSource; way: Way; list: HassEntity[] }[] = []
  for (const id of ids) {
    const e = entities[id]
    // The sample home has devices of its own beside those of a connected Home Assistant
    const source = sourceOf(id)
    if (!e || !source?.message) continue
    const way = wayOf(e)
    const open = parts.find((p) => p.way === way && p.source === source && p.list.length < SIZE)
    if (open) open.list.push(e)
    else parts.push({ source, way, list: [e] })
  }
  if (!parts.length) throw new Error('no history')
  let failed = 0
  let error: unknown = null
  const work = async () => {
    for (let part = parts.shift(); part && !ended(); part = parts.shift()) {
      const { source, way, list } = part
      try {
        const answer = way === 'air' || way === 'power' ? await numbers(source, list, start, until, way) : await states(source, list.map((e) => e.entity_id), start, until, way)
        for (const [id, r] of answer) if (r.length) rows.set(id, r)
        if (!ended()) got({ start, end, rows: new Map(rows) })
      } catch (err) {
        failed++
        error = err
      }
    }
  }
  const all = parts.length
  await Promise.all(Array.from({ length: AT_ONCE }, work))
  if (failed === all) throw error
}
