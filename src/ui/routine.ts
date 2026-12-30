import { useMemo } from 'react'
import { create } from 'zustand'
import { alarmAction, type AlarmService, lockCommand, moveCovers, playerOff, setHvacMode, switchLights, toggle, vacuumCommand } from '@/ha/actions'
import { isOfThisHome } from '@/ha/demoSource'
import { deviceClass, domainOf, friendlyName, isActive, isUnavailable } from '@/ha/derive'
import { ofDomain } from '@/ha/states'
import { useHa } from '@/ha/store'
import type { Entities, HaRegistry, HassEntity } from '@/ha/types'
import { t } from '@/i18n'
import { isApartment } from '@/model/apartment'
import { bindingsOf, homeAlarm } from '@/model/bindings'
import { VEHICLES } from '@/model/deviceParts'
import { kindFor, rolesOf } from '@/model/generate'
import { useLayout } from '@/model/layoutStore'
import { BY_DEFAULT, contactOf, type Device, devicesOf, exitSensor, isSettled, type RoutineId, saysNothing, type TaskId, TASKS, waitsFor } from '@/model/routines'
import type { ItemKind, Level } from '@/model/types'
import { alarmModes } from './AlarmControl'
import { usePin } from './pin'
import { useSaver } from './saverState'
import { isWall, useTablet } from './tablet'
import { useScenes } from './useHelpers'
import { itemsOf } from './useHome'

/*
 * "Leaving" and "Good night" at work: which tasks this device does (kept here, not in the home), their commands, and
 * whether the home has followed. On a tablet on the wall the front door, the light in the hall and the alarm wait until
 * whoever pressed the button is out: until the contact of the door says that it was opened and closed again, else for a
 * minute. The window is ui/RoutineDialog.tsx, the rules are in model/routines.ts.
 */

/* ---------- what this device was told ---------- */

interface Choice {
  /** Tasks switched on or off by hand; the others follow BY_DEFAULT */
  on: Partial<Record<TaskId, boolean>>
  /** Devices that stay as they are (the lamp of the aquarium) */
  skip: string[]
  /** A scene or script of Home Assistant that runs too */
  also: string | null
}
const KEY = 'homescape-routines'
const EMPTY: Choice = { on: {}, skip: [], also: null }

function read(): Record<RoutineId, Choice> {
  const clean = (v: Partial<Choice> | undefined): Choice => ({
    on: Object.fromEntries(TASKS.flatMap((k) => (typeof v?.on?.[k] === 'boolean' ? [[k, v.on[k]]] : []))),
    skip: Array.isArray(v?.skip) ? v.skip.filter((id) => typeof id === 'string') : [],
    also: typeof v?.also === 'string' ? v.also : null,
  })
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<RoutineId, Partial<Choice>>>
    return { leave: clean(v.leave), night: clean(v.night) }
  } catch {
    return { leave: EMPTY, night: EMPTY }
  }
}

/* ---------- a run ---------- */

interface Step {
  task: TaskId
  id: string
  kind?: ItemKind
  /** Not before whoever leaves is out */
  waits: boolean
  /** Contact of the door a lock belongs to: the bolt stays in while the door is open */
  door?: string | null
  /** When its command went out (ms); 0: not yet */
  sent: number
}
interface Run {
  id: RoutineId
  steps: Step[]
  alarm?: { state: string; service: AlarmService; code?: string }
  /** Waiting for the front door (its contact), at the latest until `at` */
  exit: { at: number; door: string | null; opened: boolean } | null
  over: boolean
}

interface RoutineState {
  open: RoutineId | null
  choice: Record<RoutineId, Choice>
  run: Run | null
  /** Goes on while something runs, for the countdown and what does not answer */
  now: number
  /** When "Good night" was pressed here last: the clock is dark from then on (ui/Saver.tsx) */
  slept: number
}
export const useRoutine = create<RoutineState>()(() => ({ open: null, choice: read(), run: null, now: 0, slept: 0 }))

export const openRoutine = (id: RoutineId) => useRoutine.setState((s) => (s.run && !s.run.over ? { open: s.run.id } : { open: id, run: null }))

function choose(id: RoutineId, patch: Partial<Choice>) {
  useRoutine.setState((s) => ({ choice: { ...s.choice, [id]: { ...s.choice[id], ...patch } } }))
  try {
    localStorage.setItem(KEY, JSON.stringify(useRoutine.getState().choice))
  } catch {
    /* storage unavailable: valid for this session only */
  }
}
export const setTask = (id: RoutineId, task: TaskId, on: boolean) => choose(id, { on: { ...useRoutine.getState().choice[id].on, [task]: on } })
export const setAlso = (id: RoutineId, also: string | null) => choose(id, { also })
export function setSkipped(id: RoutineId, entity: string, skip: boolean) {
  const now = useRoutine.getState().choice[id].skip.filter((x) => x !== entity)
  choose(id, { skip: skip ? [...now, entity] : now })
}

/* ---------- what there is to do ---------- */

export interface Job {
  task: TaskId
  on: boolean
  /** Devices that are not yet where they should be, without the ones that are left out */
  todo: Device[]
  /** Left out by hand and not where they would be */
  skipped: Device[]
}
export interface Plan {
  jobs: Job[]
  alarm?: { e: HassEntity; state: string; service: AlarmService; label: string; needsCode: boolean }
}

/** The mode a panel is set to: the nearest one it has */
const MODE: Record<RoutineId, string[]> = { leave: ['armed_away', 'armed_vacation', 'armed_home'], night: ['armed_night', 'armed_home'] }

function planOf(id: RoutineId, levels: Level[], entities: Entities, registry: HaRegistry | null, choice: Choice): Plan {
  // While the sample home is open only its own devices, never the doors of the connected Home Assistant
  const here = Object.values(entities).filter((e) => isOfThisHome(e.entity_id))
  const roles = rolesOf(registry, entities)
  const bound = new Set(levels.flatMap((l) => l.items.flatMap(bindingsOf)))
  // The lock of a car (a part of its tracker) that is not in the plan: like the one of a car that is (model/routines.ts > taskOf)
  const drives = (e: HassEntity) => {
    const role = roles.get(e.entity_id)
    const kind = (role?.of ? roles.get(role.of)?.kind : role?.kind) ?? kindFor(e)
    return Boolean(kind && VEHICLES.includes(kind))
  }
  // Not what somebody hid in Home Assistant, nor a setting that calls itself a lock (the child lock of a thermostat)
  const skip = new Set(registry?.skip)
  const others = here.filter((e) => ['lock', 'cover'].includes(domainOf(e.entity_id)) && !bound.has(e.entity_id) && !skip.has(e.entity_id) && roles.get(e.entity_id)?.as !== 'setting' && !(drives(e) && (id === 'leave' || domainOf(e.entity_id) !== 'lock')))
  const devices = devicesOf(id, levels, entities, itemsOf, others)
  const found = homeAlarm(entities, levels)
  const panel = found && isOfThisHome(found.entity_id) ? found : undefined
  const modes = panel && !isUnavailable(panel) ? alarmModes(panel) : []
  const mode = MODE[id].map((state) => modes.find((m) => m.state === state)).find(Boolean)
  if (panel && mode) devices.alarm = [{ e: panel }]
  const also = choice.also ? entities[choice.also] : undefined
  if (also && !isUnavailable(also)) devices.also = [{ e: also }]
  const jobs = TASKS.flatMap((task): Job[] => {
    const list = devices[task]
    if (!list) return []
    const left = list.filter((d) => !isSettled(task, d.e, d.item?.kind, mode?.state))
    const leftOut = (d: Device) => choice.skip.includes(d.e.entity_id)
    return [{ task, on: choice.on[task] ?? BY_DEFAULT[id].includes(task), todo: left.filter((d) => !leftOut(d)), skipped: left.filter(leftOut) }]
  })
  return { jobs, alarm: panel && mode ? { e: panel, state: mode.state, service: mode.service, label: mode.label, needsCode: Boolean(panel.attributes.code_format) && panel.attributes.code_arm_required !== false } : undefined }
}

const NO_LEVELS: Level[] = []
export function useRoutinePlan(id: RoutineId): Plan {
  const levels = useLayout((s) => s.layout?.levels) ?? NO_LEVELS
  const entities = useHa((s) => s.live)
  const registry = useHa((s) => s.registry)
  const choice = useRoutine((s) => s.choice[id])
  return useMemo(() => planOf(id, levels, entities, registry, choice), [id, levels, entities, registry, choice])
}

/** Scenes and scripts a routine can run too */
export const useExtras = () => {
  const scenes = useScenes()
  return useMemo(() => [...scenes].sort((a, b) => friendlyName(a).localeCompare(friendlyName(b))), [scenes])
}

/* ---------- the commands ---------- */

/** Waiting for whoever leaves: without a contact on the door, with one that sees nobody go, and at night for the light where the tablet hangs (s) */
const EXIT_S = 60
const EXIT_SENSOR_S = 300
const NIGHT_S = 45
/** The latch of a door that has just closed needs a moment (ms) */
const LATCH_MS = 1500
/** How long a device may take to follow (ms); blinds and doors move for a while */
const ANSWER_MS = 15_000
const MOVE_MS = 60_000
const MOVES: TaskId[] = ['windows', 'garage', 'blinds']
/** The alarm comes after these */
const SHUT: TaskId[] = ['windows', 'garage', 'locks']

function send(due: Step[], run: Run) {
  const { live: entities } = useHa.getState()
  const ids = (...tasks: TaskId[]) => due.filter((s) => tasks.includes(s.task)).map((s) => s.id)
  const each = (task: TaskId, fn: (e: HassEntity) => unknown) => ids(task).forEach((id) => entities[id] && void fn(entities[id]))
  const lamps = ids('lights', 'apart')
  if (lamps.length) switchLights(lamps, false)
  each('players', playerOff)
  each('cooling', (e) => (domainOf(e.entity_id) === 'climate' ? setHvacMode(e, 'off') : switchLights([e.entity_id], false)))
  const shut = ids(...MOVES)
  if (shut.length) void moveCovers(shut, 'close_cover')
  each('locks', (e) => lockCommand(e, 'lock'))
  each('robots', (e) => vacuumCommand(e, 'start'))
  each('also', toggle)
  each('alarm', (e) => run.alarm && alarmAction(e, run.alarm.service, run.alarm.code))
}

/** done: the device is where it should be (or never says so); late: it did not follow; busy: on its way; waits: its command has not gone out yet */
export type StepState = 'waits' | 'busy' | 'done' | 'late'
function stepState(s: Step, run: Run, entities: Entities, now: number): StepState {
  if (!s.sent) return 'waits'
  const e = entities[s.id]
  if (saysNothing(s.task, e) || (e && !isUnavailable(e) && isSettled(s.task, e, s.kind, run.alarm?.state))) return 'done'
  return now - s.sent > (MOVES.includes(s.task) ? MOVE_MS : ANSWER_MS) ? 'late' : 'busy'
}

/** How far a task is, and which of its devices do not answer */
export function progressOf(task: TaskId, run: Run, entities: Entities, now: number): { state: StepState; late: string[] } | null {
  const steps = run.steps.filter((s) => s.task === task)
  if (!steps.length) return null
  const states = steps.map((s) => stepState(s, run, entities, now))
  const late = steps.filter((_, i) => states[i] === 'late').map((s) => s.id)
  return { state: states.includes('busy') ? 'busy' : states.includes('waits') ? 'waits' : late.length ? 'late' : 'done', late }
}

/** A lock whose door stands open */
const ajar = (s: Step, entities: Entities) => Boolean(s.door && isActive(entities[s.door]))
/** A lock waits for nothing but its own open door */
export const waitsForDoor = (run: Run, entities: Entities) => run.steps.some((s) => !s.sent && !(s.waits && run.exit) && ajar(s, entities))

let timer: ReturnType<typeof setInterval> | undefined
function look() {
  const { run, open } = useRoutine.getState()
  if (!run || run.over) return clearInterval(timer)
  const { live: entities } = useHa.getState()
  const now = Date.now()
  let exit = run.exit
  // A contact that does not answer for a moment says nothing: the door may stand open
  if (exit?.door && !isUnavailable(entities[exit.door])) {
    if (isActive(entities[exit.door])) exit = { ...exit, opened: true, at: now + EXIT_SENSOR_S * 1000 }
    else if (exit.opened) exit = { at: now + LATCH_MS, door: null, opened: false }
  }
  if (exit && now >= exit.at) exit = null
  const finished = (s: Step) => ['done', 'late'].includes(stepState(s, run, entities, now))
  const due = run.steps.filter((s) => !s.sent && !(s.waits && exit) && !ajar(s, entities) && (s.task !== 'alarm' || run.steps.every((x) => !SHUT.includes(x.task) || finished(x))))
  if (due.length) send(due, run)
  const steps = due.length ? run.steps.map((s) => (due.includes(s) ? { ...s, sent: now } : s)) : run.steps
  const next = { ...run, steps, exit }
  const states = steps.map((s) => stepState(s, next, entities, now))
  next.over = states.every((x) => x === 'done' || x === 'late')
  // The code is not kept longer than it is needed
  if (next.over && next.alarm) next.alarm = { ...next.alarm, code: undefined }
  useRoutine.setState({ run: next, now })
  if (!next.over) return
  clearInterval(timer)
  const late = steps.filter((_, i) => states[i] === 'late').map((s) => s.id)
  if (!open && late.length) useHa.setState({ notice: t('Does not answer: {names}', { names: namesOf(late, entities) }) })
}

export const namesOf = (ids: string[], entities: Entities) => ids.map((id) => (entities[id] ? friendlyName(entities[id]) : id)).join(', ')

/** Starts the routine with the tasks that are on */
export function startRoutine(id: RoutineId, code?: string) {
  const { layout } = useLayout.getState()
  const { live: entities, registry } = useHa.getState()
  if (!layout) return
  const levels = layout.levels
  const plan = planOf(id, levels, entities, registry, useRoutine.getState().choice[id])
  // On the wall only: whoever presses it on a phone is on the way already
  const waits = isWall(useTablet.getState()) ? waitsFor(id, levels, itemsOf, isApartment(layout)) : () => false
  const steps = plan.jobs.flatMap((j) => (j.on ? j.todo.map((d): Step => ({ task: j.task, id: d.e.entity_id, kind: d.item?.kind, waits: waits(j.task, d), door: j.task === 'locks' && d.item ? contactOf(d.item, entities) : null, sent: 0 })) : []))
  const door = id === 'leave' ? exitSensor(levels, entities, isApartment(layout)) : null
  const now = Date.now()
  const exit = steps.some((s) => s.waits) ? { at: now + (id === 'night' ? NIGHT_S : door ? EXIT_SENSOR_S : EXIT_S) * 1000, door, opened: false } : null
  const alarm = plan.alarm && { state: plan.alarm.state, service: plan.alarm.service, code: plan.alarm.needsCode ? code : undefined }
  useRoutine.setState({ run: { id, steps, alarm, exit, over: false }, now, slept: id === 'night' ? now : 0 })
  clearInterval(timer)
  timer = setInterval(look, 500)
  look()
}

/** The rest goes out now */
export function goOn() {
  useRoutine.setState((s) => (s.run ? { run: { ...s.run, exit: null } } : {}))
  look()
}

/** Closes the window. What still waits for a door does not happen then: whoever stays at home must not be locked in with the alarm set. */
export function closeRoutine() {
  const { run } = useRoutine.getState()
  const { live: entities } = useHa.getState()
  if (run && !run.over && (run.exit || waitsForDoor(run, entities))) {
    clearInterval(timer)
    useRoutine.setState({ run: null, slept: 0 })
    useHa.setState({ notice: t('Stopped. What was still waiting stays as it is.') })
  }
  useRoutine.setState({ open: null })
}

/** Everything went well: the window closes by itself, and after "Good night" the tablet on the wall goes dark */
export function finishRoutine() {
  const { run } = useRoutine.getState()
  useRoutine.setState({ open: null, run: null })
  if (run?.id !== 'night' || !isWall(useTablet.getState())) return
  useSaver.getState().start()
  usePin.getState().lock()
}

/** "Good night" was said this evening: 9 hours at most, so an afternoon nap does not leave the clock dark for long */
export function saidGoodNight(slept: number, now: number) {
  const h = new Date(now).getHours()
  return slept > 0 && now - slept < 9 * 3_600_000 && (h >= 19 || h < 7)
}

/** Open doors and windows that nothing here can close, also the ones that are not in the plan */
export const strayOpenings = (entities: Entities, registry: HaRegistry | null, bound: Set<string>) => {
  const roles = rolesOf(registry, entities)
  const skip = new Set(registry?.skip)
  return ofDomain(entities, 'binary_sensor').filter((e) => isOfThisHome(e.entity_id) && ['door', 'window', 'opening', 'garage_door'].includes(deviceClass(e)) && e.state === 'on' && !bound.has(e.entity_id) && !skip.has(e.entity_id) && (roles.get(e.entity_id)?.as ?? 'thing') === 'thing')
}
