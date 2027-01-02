import { create } from 'zustand'
import { homeMark, isOfThisHome } from '@/ha/demoSource'
import { deviceClass, domainOf, num } from '@/ha/derive'
import { loadDay } from '@/ha/past'
import { useShownTime } from '@/ha/shownTime'
import { ofDomain } from '@/ha/states'
import { useHa } from '@/ha/store'
import type { Entities, HaRegistry, HassEntity } from '@/ha/types'
import { weatherEntity } from '@/ha/weather'
import { troubleOf } from '@/model/attention'
import { bindingsOf } from '@/model/bindings'
import { seenOf } from '@/model/cameras'
import { roomOf } from '@/model/geometry'
import { rolesOf } from '@/model/generate'
import { type LogEntry, type LogKind, logOf, type LogPlace, MAIN_KINDS } from '@/model/houseLog'
import { activeHomeId, useLayout } from '@/model/layoutStore'
import { machineOf, machineParts } from '@/model/machines'
import { nothingMade, type PastDay, statesAt } from '@/model/pastDay'
import type { Level } from '@/model/types'
import { useView } from '@/scene/camera'
import { useCameras } from './cameraState'
import { isRing } from './doorbell'
import { useQuick } from './quickState'
import { useSaver } from './saverState'
import { usePanel } from './panelState'
import { visitOf, visitsHere } from './visitors'

/*
 * The house log: what happened at home on a day (ui/LogPanel.tsx) and a slider that takes the 3D home back to any moment
 * of it (ui/LogBar.tsx). The day is read from Home Assistant's recorder (ha/past.ts, read only). While a moment of the past
 * is shown every device looks as it did then (ha/store.ts > showPast), nothing can be switched, and whatever watches and
 * reminds goes on with the present. It ends by itself when someone rings or something dangerous happens.
 */

export const DAY_MS = 24 * 3_600_000
const MIN = 60_000
/** Home Assistant's recorder keeps ten days unless it was told otherwise */
export const DAYS_BACK = 9
export const SPEEDS = [1, 2, 4]

export const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0)
/** The midnight n days later; days are not always 24 hours long */
export const dayAfter = (day: number, n: number) => {
  const d = new Date(day)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime()
}

export type LogFilter = 'main' | LogKind

interface LogState {
  open: boolean
  /** Midnight of the day that is shown */
  day: number
  data: PastDay | null
  /** What happened on it, newest first */
  entries: LogEntry[]
  status: 'loading' | 'ready' | 'failed'
  filter: LogFilter
  playing: boolean
  speed: number
}

export const useLog = create<LogState>()(() => ({ open: false, day: midnight(Date.now()), data: null, entries: [], status: 'loading', filter: 'main', playing: false, speed: 1 }))

/** Whether the 3D home shows a moment of the past */
export const useInPast = () => useShownTime((s) => s.at !== null)

/** What the list and the ticks on the slider show */
export const inFilter = (x: LogEntry, filter: LogFilter) => (filter === 'main' ? MAIN_KINDS.includes(x.kind) && !x.minor : x.kind === filter)

/* ---------- whose past is asked for ---------- */

const CONTACTS = ['door', 'garage_door', 'opening', 'window']
const MOTION = ['motion', 'occupancy', 'presence', 'moving']
const WAYS = ['door', 'garage', 'gate', 'window']
const AIR = ['temperature', 'humidity', 'carbon_dioxide']
/** Bound devices whose past the picture shows */
const SHOWN = 'light switch input_boolean cover lock climate media_player vacuum lawn_mower fan humidifier water_heater valve siren alarm_control_panel binary_sensor event person device_tracker remote'.split(' ')

/** The order in which they are asked for: what tells most first. null: not at all */
function rankOf(e: HassEntity, bound: boolean, machine: boolean, inRoom: boolean, ring: () => boolean): number | null {
  const id = e.entity_id
  const d = domainOf(id)
  const dc = deviceClass(e)
  if (id === 'sun.sun' || ['person', 'alarm_control_panel', 'lock'].includes(d)) return 0
  if (d === 'binary_sensor') {
    if (CONTACTS.includes(dc) || seenOf(e) || troubleOf({ ...e, state: 'on' })?.level === 'danger') return 0
    if (MOTION.includes(dc)) return bound || inRoom ? 1 : null
    return ring() ? 0 : bound ? 2 : null
  }
  if (d === 'event' || d === 'button' || d === 'input_button') return ring() || seenOf(e) ? 0 : bound && d === 'event' ? 2 : null
  if (d === 'cover') return WAYS.includes(dc) ? 0 : bound ? 1 : null
  if (d === 'light') return bound || inRoom ? 1 : null
  if (d === 'sensor') {
    if (num(e.state) != null) return dc === 'power' ? (machine ? 2 : null) : AIR.includes(dc) && (bound || inRoom) ? 3 : null
    return ring() ? 0 : machine ? 2 : null
  }
  return bound && SHOWN.includes(d) ? 1 : null
}

function followed(levels: Level[], registry: HaRegistry | null, entities: Entities): string[] {
  const items = levels.flatMap((l) => l.items)
  const bound = new Set(items.flatMap(bindingsOf))
  // Of a kitchen only what belongs to the dishwasher in it
  const machines = new Set(items.filter((i) => machineOf(i)).flatMap((i) => machineParts(i, entities)).map((e) => e.entity_id))
  const areas = new Set(levels.flatMap((l) => l.rooms.flatMap((r) => (r.areaId ? [r.areaId] : []))))
  const hidden = new Set(registry?.skip)
  const roles = rolesOf(registry, entities)
  const out: { id: string; rank: number }[] = []
  for (const e of Object.values(entities)) {
    const id = e.entity_id
    if (!isOfThisHome(id) && id !== 'sun.sun') continue
    const here = bound.has(id)
    if (!here && (hidden.has(id) || roles.get(id)?.as === 'setting' || roles.get(id)?.carried)) continue
    const rank = rankOf(e, here, machines.has(id), areas.has(registry?.entityArea[id] ?? ''), () => isRing(id, entities, items))
    if (rank != null) out.push({ id, rank })
  }
  const sky = weatherEntity(entities)?.entity_id
  if (sky && isOfThisHome(sky)) out.push({ id: sky, rank: 1 })
  return out.sort((a, b) => a.rank - b.rank).map((x) => x.id)
}

/** Where a device is: at its item, else in the room of its area */
function placer(levels: Level[], registry: HaRegistry | null): (id: string) => LogPlace {
  const things = new Map<string, LogPlace>()
  const areas = new Map<string, LogPlace>()
  for (const level of levels) {
    for (const item of level.items) for (const id of bindingsOf(item)) if (!things.has(id)) things.set(id, { item, level, room: roomOf(level.rooms, item) })
    for (const room of level.rooms) if (room.areaId && !areas.has(room.areaId)) areas.set(room.areaId, { level, room })
  }
  return (id) => things.get(id) ?? areas.get(registry?.entityArea[id] ?? '') ?? {}
}

function entriesOf(day: PastDay): LogEntry[] {
  const { live: entities, registry } = useHa.getState()
  const levels = useLayout.getState().layout?.levels ?? []
  const items = levels.flatMap((l) => l.items)
  const place = placer(levels, registry)
  const entries = logOf({ day, entities, place, rings: (id) => isRing(id, entities, items) })
  // Whoever was seen at the door stands in the list, also when Home Assistant does not keep the bell
  const visits = visitsHere().filter((v) => v.at > day.start && v.at < day.end && !entries.some((x) => visitOf(x, [v])))
  if (!visits.length) return entries
  const more = visits.map((v): LogEntry => ({ key: `visit|${v.id}`, at: v.at, until: null, brief: true, kind: 'visits', what: 'rang', ids: [v.bell], ...place(v.bell) }))
  return [...entries, ...more].sort((a, b) => b.at - a.at)
}

/* ---------- a day ---------- */

/** Days that were read while the log is open */
const read = new Map<number, PastDay>()
let made = nothingMade()
/** What the picture shows now; null: the present */
let shown: Entities | null = null
let turn = 0

async function load(day: number) {
  const mine = ++turn
  const known = read.get(day)
  useLog.setState({ day, data: known ?? null, entries: known ? entriesOf(known) : [], status: known && day !== midnight(Date.now()) ? 'ready' : 'loading' })
  if (known && day !== midnight(Date.now())) return
  const { live, registry } = useHa.getState()
  const levels = useLayout.getState().layout?.levels ?? []
  const old = () => mine !== turn
  try {
    await loadDay(
      followed(levels, registry, live),
      live,
      day,
      dayAfter(day, 1),
      (data) => {
        read.set(day, data)
        useLog.setState({ data, entries: entriesOf(data) })
        const { at } = useShownTime.getState()
        if (at != null) show(at, false)
      },
      old,
    )
    if (!old()) useLog.setState({ status: 'ready' })
  } catch {
    if (!old()) useLog.setState({ status: 'failed' })
  }
}

/** Reads the day again */
export const retryLog = () => void load(useLog.getState().day)

/** Another day; a moment of the past stays at its time of day */
export function showDay(day: number) {
  pause()
  const { at } = useShownTime.getState()
  const today = midnight(Date.now())
  const to = Math.min(today, Math.max(dayAfter(today, -DAYS_BACK), day))
  const time = new Date(at ?? Date.now())
  const then = new Date(to)
  then.setHours(time.getHours(), time.getMinutes())
  void load(to)
  if (to === today && (at == null || then.getTime() >= Date.now() - MIN)) toNow()
  else show(then.getTime(), true)
}

/* ---------- a moment ---------- */

/** The last moment that can be shown */
export const lastMoment = (day: number) => Math.min(dayAfter(day, 1) - 1000, Date.now())

function show(t: number, jump: boolean) {
  const { data, day, playing } = useLog.getState()
  const at = Math.max(day, Math.min(lastMoment(day), t))
  useShownTime.setState((s) => ({ at, film: playing, jump: jump ? s.jump + 1 : s.jump }))
  const past = data ? statesAt(data, at, useHa.getState().live, made) : null
  if (past === shown) return
  shown = past
  useHa.getState().showPast(past)
}

/** Takes the home to a moment; everything is at once as it was then */
export function seek(t: number) {
  pause()
  show(t, true)
}

/** Back to the present */
export function toNow() {
  pause()
  if (useShownTime.getState().at == null) return
  useShownTime.setState((s) => ({ at: null, film: false, jump: s.jump + 1 }))
  shown = null
  useHa.getState().showPast(null)
  const today = midnight(Date.now())
  if (useLog.getState().open && useLog.getState().day !== today) void load(today)
}

/** The moments that count while the day runs by, in their order */
const marks = (): number[] => {
  const { entries, filter } = useLog.getState()
  return entries
    .filter((x) => inFilter(x, filter))
    .map((x) => x.at)
    .reverse()
}

/** From one event to the next (-1: the one before) */
export function step(way: 1 | -1) {
  const at = useShownTime.getState().at ?? Date.now()
  const all = marks()
  // The one that is being looked at does not count
  const to = way > 0 ? all.find((t) => t > at + 500) : all.findLast((t) => t < at - 5000)
  if (to != null) seek(to + 900)
  else if (way > 0) toNow()
}

/* ---------- the day as a film ---------- */

const TICK = 125
/** An event stands still for a moment (ms); one that follows it closely for less */
const HOLD = 1700
const HOLD_NEXT = 800
const CLOSE = 2 * MIN
/** It hurries through the quiet hours (minutes of the day in a second) and slows down where something happens */
const FASTEST = 35
const paceOf = (gap: number) => Math.min((FASTEST * MIN) / 1000, (gap + 45_000) / 550)

let ticker = 0
export function pause() {
  clearInterval(ticker)
  if (useLog.getState().playing) useLog.setState({ playing: false })
  if (useShownTime.getState().film) useShownTime.setState({ film: false })
}

export function play() {
  const { day } = useLog.getState()
  const from = useShownTime.getState().at
  const first = marks()[0]
  useLog.setState({ playing: true })
  // From the present or the end of the day it starts over, a little before the first event
  if (from == null || from >= lastMoment(day) - MIN) show(first != null ? first - 10 * MIN : day, true)
  else show(from, false)
  let before = performance.now()
  let hold = 0
  let held = 0
  clearInterval(ticker)
  ticker = window.setInterval(() => {
    const now = performance.now()
    const speed = useLog.getState().speed
    const real = Math.min(400, now - before) * speed
    before = now
    const at = useShownTime.getState().at
    if (at == null) return pause()
    if (hold > 0) return void (hold -= real)
    const all = marks()
    const next = all.find((t) => t > at)
    const last = all.findLast((t) => t <= at)
    const to = at + real * paceOf(Math.min(next != null ? next - at : Infinity, last != null ? (at - last) * 1.5 : Infinity))
    if (next != null && to >= next) {
      hold = next - held < CLOSE ? HOLD_NEXT : HOLD
      held = next
      return show(next + 900, false)
    }
    const end = lastMoment(useLog.getState().day)
    if (to < end) return show(to, false)
    // Today has caught up with the present; another day is over
    if (useLog.getState().day === midnight(Date.now())) toNow()
    else {
      show(end, false)
      pause()
    }
  }, TICK)
}

/* ---------- open and closed ---------- */

let stops: (() => void)[] = []
let soon = 0

/** The present goes on while the log is open: what changes comes onto today's list */
function follow(live: Entities, before: Entities) {
  const { data, day } = useLog.getState()
  if (!data || day !== midnight(Date.now())) return
  let news = false
  for (const [id, rows] of data.rows) {
    const e = live[id]
    const last = rows[rows.length - 1]
    if (!e || e === before[id] || e.state === last?.s) continue
    // What is measured comes with the statistics
    if (domainOf(id) === 'sensor' && num(e.state) != null && Date.now() - last.t < 5 * MIN) continue
    rows.push({ t: Math.max((last?.t ?? 0) + 1, Math.min(Date.now(), Date.parse(e.last_changed ?? '') || Date.now())), s: e.state })
    news = true
  }
  if (!news || soon) return
  soon = window.setTimeout(() => {
    soon = 0
    const { open, data: now } = useLog.getState()
    if (open && now) useLog.setState({ entries: entriesOf(now) })
  }, 700)
}

/** Something that must not be missed over the past */
const danger = (live: Entities) => ofDomain(live, 'alarm_control_panel').some((e) => e.state === 'triggered') || ofDomain(live, 'binary_sensor').some((e) => e.state === 'on' && troubleOf(e)?.level === 'danger')

export function openLog() {
  const L = useLayout.getState()
  if (useLog.getState().open || L.mode !== 'view' || !L.layout) return
  const view = useView.getState()
  if (view.fps) view.setFps(false)
  if (view.dashboard) view.setDashboard(false)
  useQuick.getState().dismiss()
  usePanel.getState().setOpen(true)
  document.documentElement.toggleAttribute('data-log', true)
  useLog.setState({ open: true, filter: 'main' })
  void load(midnight(Date.now()))
  const home = activeHomeId(L)
  const mark = homeMark()
  stops = [
    useHa.subscribe((s, p) => {
      if (s.source !== p.source || homeMark() !== mark) return closeLog()
      if (s.live === p.live) return
      if (danger(s.live) && !danger(p.live)) return closeLog()
      follow(s.live, p.live)
    }),
    useLayout.subscribe((s, p) => {
      if (s.mode !== 'view' || !s.layout || activeHomeId(s) !== home) return closeLog()
      const { data } = useLog.getState()
      if (s.layout !== p.layout && data) useLog.setState({ entries: entriesOf(data) })
    }),
    useView.subscribe((s) => (s.fps || s.dashboard) && closeLog()),
    // A ring opens the picture of the door
    useCameras.subscribe((s, p) => s.view && s.view !== p.view && closeLog()),
    useSaver.subscribe((s) => s.on && closeLog()),
  ]
}

export function closeLog() {
  if (!useLog.getState().open) return
  stops.forEach((stop) => stop())
  stops = []
  clearTimeout(soon)
  soon = 0
  turn++
  document.documentElement.toggleAttribute('data-log', false)
  useLog.setState({ open: false })
  toNow()
  read.clear()
  made = nothingMade()
  useLog.setState({ data: null, entries: [], day: midnight(Date.now()), status: 'loading' })
}

export const toggleLog = () => (useLog.getState().open ? closeLog() : openLog())

/** Shows where and when it was: its floor and its room, at that moment */
export function goTo(x: LogEntry) {
  const L = useLayout.getState()
  if (x.level && x.level.id !== L.levelId) L.setLevel(x.level.id)
  seek(x.at + 900)
  useView.getState().request(x.room ? { kind: 'room', id: x.room.id } : { kind: 'house' })
}
