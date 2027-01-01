import { deviceClass, domainOf, isRunning, num, saysFinished } from '@/ha/derive'
import type { Entities, HassEntity } from '@/ha/types'
import { troubleOf } from './attention'
import { bindingsOf } from './bindings'
import { RINGING, type Seen, seenOf } from './cameras'
import { isLightKind } from './catalog'
import { machineOf, REST } from './machines'
import type { PastDay, PastRow } from './pastDay'
import type { Item, ItemKind, Level, Room } from './types'

/*
 * What happened in the home on a day, from the changes its devices went through (model/pastDay.ts): who came home and who
 * left, which doors and windows were opened and for how long, who rang, what the cameras saw, locks and the alarm, lights,
 * machines and motion. Pure; the words for it are in ui/logText.ts.
 */

export type LogKind = 'people' | 'openings' | 'visits' | 'security' | 'lights' | 'devices' | 'motion'
export const LOG_KINDS: LogKind[] = ['people', 'openings', 'visits', 'security', 'lights', 'devices', 'motion']
/** What the list shows by itself; lights, devices and motion would bury it */
export const MAIN_KINDS: LogKind[] = ['people', 'openings', 'visits', 'security']

export type LogWhat = 'came' | 'left' | 'opened' | 'rang' | Seen | 'unlocked' | 'alarm' | 'triggered' | 'leak' | 'smoke' | 'gas' | 'co' | 'safety' | 'jammed' | 'on' | 'played' | 'worked' | 'state' | 'motion'

export interface LogEntry {
  key: string
  at: number
  /** When it was over; null: it still is, or it was only a moment (now) */
  until: number | null
  /** Over in a moment: a ring, a new mode */
  brief?: boolean
  kind: LogKind
  what: LogWhat
  /** The devices it is about: lamps switched together are one entry */
  ids: string[]
  /** The state it went into, for the entries that say it in Home Assistant's words */
  state?: string
  danger?: boolean
  /** Part of something bigger that stands in the list anyway: a lock that was opened for a door */
  minor?: boolean
  item?: Item
  level?: Level
  room?: Room
}

export interface LogPlace {
  item?: Item
  level?: Level
  room?: Room
}

const MIN = 60_000
const SILENT = ['unavailable', 'unknown']
/** Things that open in a wall or a fence; the door of a fridge is no door of the home */
const WAYS: ItemKind[] = ['door', 'window', 'garageDoor', 'gate', 'drivewayGate', 'barrier']
const DOOR_CLASSES = ['door', 'garage_door', 'opening', 'window']
const COVER_CLASSES = ['door', 'garage', 'gate', 'window']
const MOTION_CLASSES = ['motion', 'occupancy', 'presence', 'moving']

interface Span {
  from: number
  to: number | null
}

/** The stretches during which a device was in one of the wanted states; shorter breaks than `gap` do not end one */
function spansOf(rows: PastRow[], is: (row: PastRow) => boolean, gap = 0): Span[] {
  const out: Span[] = []
  rows.forEach((r, i) => {
    if (!is(r)) return
    const to = rows[i + 1]?.t ?? null
    const last = out[out.length - 1]
    if (last && last.to != null && r.t - last.to <= gap) last.to = to
    else out.push({ from: r.t, to })
  })
  return out
}

/** Runs of a machine by the power it drew: next to nothing for `rest` ends one, a short one was none */
function runsOf(rows: PastRow[], works: (v: number) => boolean, rest: number): Span[] {
  return spansOf(rows, (r) => num(r.s) != null && works(Number(r.s)), rest).filter((s) => (s.to ?? Infinity) - s.from >= 10 * MIN)
}

export interface LogInput {
  day: PastDay
  /** The devices as they are now: their names and classes */
  entities: Entities
  /** Where a device is in the plan */
  place: (id: string) => LogPlace
  /** Whether a device is the button of a door (ui/doorbell.ts) */
  rings: (id: string) => boolean
}

/** Everything that happened, newest first */
export function logOf({ day, entities, place, rings }: LogInput): LogEntry[] {
  const out: LogEntry[] = []
  const machines = new Map<string, Item>()
  for (const [id, all] of day.rows) {
    const e = entities[id]
    // Out of reach, a device is as it was before; only a lamp or a plug without its power is off
    const rows = all.filter((r) => !SILENT.includes(r.s))
    if (!e || !rows.length) continue
    const d = domainOf(id)
    const dc = deviceClass(e)
    const at = place(id)
    // What was already so at midnight, or when the first is heard of a device (Home Assistant started, it is new), did not
    // happen then
    const add = (kind: LogKind, what: LogWhat, span: Span, more: Partial<LogEntry> = {}, since = rows[0].t) => {
      if (span.from <= Math.max(day.start, since)) return
      out.push({ key: `${id}|${span.from}|${what}`, at: span.from, until: span.to, kind, what, ids: [id], ...at, ...more })
    }
    const spans = (kind: LogKind, what: LogWhat, is: (r: PastRow) => boolean, gap = 0, more: Partial<LogEntry> = {}, of = rows) => spansOf(of, is, gap).forEach((s) => add(kind, what, s, more))
    const on = (r: PastRow) => r.s === 'on'
    if (at.item && machineOf(at.item)) {
      machines.set(at.item.id, at.item)
      continue
    }
    if (d === 'person') {
      rows.forEach((r, i) => {
        const was = rows[i - 1]
        if (!was || (was.s === 'home') === (r.s === 'home')) return
        const back = rows.slice(i + 1).find((x) => (x.s === 'home') !== (r.s === 'home'))
        add('people', r.s === 'home' ? 'came' : 'left', { from: r.t, to: back?.t ?? null })
      })
    } else if (rings(id) || ((d === 'binary_sensor' || d === 'event') && seenOf(e))) {
      const what = rings(id) ? 'rang' : seenOf(e)!
      // The state of an event or a button is the moment it happened
      if (d === 'sensor') spans('visits', what, (r) => RINGING.test(r.s), 0, { until: null, brief: true })
      else if (d !== 'binary_sensor') for (const when of new Set(rows.map((r) => Date.parse(r.s)))) add('visits', what, { from: when, to: null }, { brief: true }, 0)
      else if (what === 'rang') spans('visits', what, on, 0, { until: null, brief: true })
      else spans('visits', what, on, 3 * MIN)
    } else if (d === 'binary_sensor' && troubleOf({ ...e, state: 'on' })?.level === 'danger') {
      spans('security', troubleOf({ ...e, state: 'on' })!.kind as LogWhat, on, MIN, { danger: true })
    } else if (d === 'binary_sensor' && DOOR_CLASSES.includes(dc)) {
      spans(at.item && !WAYS.includes(at.item.kind) ? 'devices' : 'openings', 'opened', on, 5000)
    } else if (d === 'cover' && COVER_CLASSES.includes(dc)) {
      spans(at.item && !WAYS.includes(at.item.kind) ? 'devices' : 'openings', 'opened', (r) => ['open', 'opening', 'closing'].includes(r.s), 5000)
    } else if (d === 'lock') {
      spans('security', 'unlocked', (r) => ['unlocked', 'open', 'opening', 'unlocking'].includes(r.s), 5000)
      spans('security', 'jammed', (r) => r.s === 'jammed', 0, { danger: true })
    } else if (d === 'alarm_control_panel') {
      const modes = rows.filter((r) => !['arming', 'pending', 'disarming'].includes(r.s))
      modes.forEach((r, i) => {
        if (!i || modes[i - 1].s === r.s) return
        add('security', r.s === 'triggered' ? 'triggered' : 'alarm', { from: r.t, to: modes[i + 1]?.t ?? null }, { state: r.s, danger: r.s === 'triggered', brief: r.s === 'disarmed' })
      })
    } else if (d === 'binary_sensor' && MOTION_CLASSES.includes(dc)) {
      spans('motion', 'motion', on, 5 * MIN)
    } else if (d === 'light' || (at.item && d === 'switch' && isLightKind(at.item.kind))) {
      spans('lights', 'on', on, 5000, {}, all)
    } else if (d === 'media_player') {
      spans('devices', 'played', (r) => ['playing', 'on', 'buffering'].includes(r.s), 5 * MIN)
    } else if (d === 'vacuum' || d === 'lawn_mower') {
      const works = d === 'vacuum' ? 'cleaning' : 'mowing'
      spans('devices', 'state', (r) => r.s === works, 5 * MIN, { state: works })
    } else if (['switch', 'fan', 'humidifier', 'siren', 'remote'].includes(d)) {
      spans('devices', 'on', on, 5000, {}, all)
    } else if (d === 'climate' || d === 'water_heater') {
      rows.forEach((r, i) => i && rows[i - 1].s !== r.s && add('devices', 'state', { from: r.t, to: rows.slice(i + 1).find((x) => x.s !== r.s)?.t ?? null }, { state: r.s }))
    }
  }
  for (const item of machines.values()) {
    const run = runOf(item, day, entities)
    if (run) for (const s of run.spans) if (s.from > day.start) out.push({ key: `${item.id}|${s.from}`, at: s.from, until: s.to, kind: 'devices', what: 'worked', ids: [run.id], ...place(run.id) })
  }
  const all = together(out)
  const doors = all.filter((x) => x.what === 'opened')
  for (const x of all)
    if (x.what === 'unlocked' && x.until != null && x.until - x.at < 10 * MIN) x.minor = doors.some((o) => (o.item === x.item || (o.room && o.room === x.room)) && o.at > x.at - 30_000 && o.at < x.until! + 30_000)
  return all.sort((a, b) => b.at - a.at)
}

/** What tells the work of a machine best: its state in words, else its power */
function runOf(item: Item, day: PastDay, entities: Entities): { id: string; spans: Span[] } | null {
  const all = bindingsOf(item).flatMap((id) => (entities[id] && day.rows.has(id) ? [entities[id]] : []))
  const rows = (e: HassEntity) => day.rows.get(e.entity_id)!
  const power = all.find((e) => domainOf(e.entity_id) === 'sensor' && deviceClass(e) === 'power' && rows(e).length > 1)
  if (power) return { id: power.entity_id, spans: runsOf(rows(power), (v) => isRunning({ ...power, state: String(v) }), REST[machineOf(item)!]) }
  const words = all.find((e) => domainOf(e.entity_id) === 'sensor' && num(e.state) == null)
  // A state in words: from the moment it left its rest until it says that it is done
  if (words) return { id: words.entity_id, spans: runsInWords(words, rows(words)) }
  return null
}

const RESTS = /^(off|idle|ready|standby|stopped|none|unknown|unavailable|inactive|power_?off)$/i
function runsInWords(e: HassEntity, rows: PastRow[]): Span[] {
  const ends = (r: PastRow) => RESTS.test(r.s) || saysFinished({ ...e, state: r.s })
  return spansOf(rows, (r) => !ends(r)).filter((s) => (s.to ?? Infinity) - s.from >= 10 * MIN)
}

/** Entries that are one event for whoever reads them */
function together(all: LogEntry[]): LogEntry[] {
  const out: LogEntry[] = []
  for (const a of [...all].sort((x, y) => x.at - y.at)) {
    const twin = out.findLast((b) => isOne(b, a))
    if (!twin) {
      out.push({ ...a })
      continue
    }
    twin.ids = [...new Set([...twin.ids, ...a.ids])]
    // The longer of the two tells when it was over
    if (twin.until != null && !twin.brief) twin.until = a.until == null ? null : Math.max(twin.until, a.until)
  }
  return out
}

/** Lamps of a room switched at once, a garage door and its contact, a bell pressed twice or heard by two sensors */
function isOne(b: LogEntry, a: LogEntry): boolean {
  if (b.kind !== a.kind || b.what !== a.what) return false
  const near = a.at - b.at
  if (a.kind === 'lights') return near <= 4000 && Boolean(a.room) && a.room === b.room
  if (a.what === 'rang') return near <= 20_000
  if (a.kind === 'openings') return near <= 90_000 && Boolean(a.item) && a.item === b.item && !a.ids.some((id) => b.ids.includes(id))
  if (a.kind === 'motion') return Boolean(a.room) && a.room === b.room && (b.until == null || a.at - b.until <= 5 * MIN)
  if (a.kind === 'visits') return near <= 60_000 && (a.item ? a.item === b.item : a.ids[0] === b.ids[0])
  return false
}
