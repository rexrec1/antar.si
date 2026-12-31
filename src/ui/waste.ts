import { create } from 'zustand'
import { type AgendaEvent, agendaName, readEvents } from '@/ha/agenda'
import { hasDemoExtras, homeMark, isOfThisHome } from '@/ha/demoSource'
import { countOf, ofDomain, sameList } from '@/ha/states'
import { isSimulated, useHa } from '@/ha/store'
import type { HaSource } from '@/ha/types'
import { t, tc } from '@/i18n'
import { useLayout } from '@/model/layoutStore'
import { AHEAD, collectionDays, isPickup, maySay, nextCollection, OWN, type WasteBin, type WasteDay, type WasteSources } from '@/model/waste'
import { guarded } from './pin'
import { useTablet } from './tablet'

/*
 * Follows the days of waste collection (model/waste.ts) while the app is open: those entered in the app, which belong to the
 * plan (Layout.waste, ui/WasteDialog.tsx), and those of Home Assistant: reads its calendars now and then and listens to the
 * sensors that tell a day. The evening before, until somebody says "Bins are out", it is an alert
 * (ui/useAttention.ts), a line on the clock and the bins stand in front of the house (scene/WasteBins.tsx). What was said,
 * and a calendar picked by hand, belong to the user in Home Assistant (user data), so the phone and the tablet agree.
 */

const KEY = 'homescape-waste'
const MIN = 60_000
/** The calendars are read again this often, and soon after one of them changed */
const AGAIN = 30 * MIN
const SOON = 4000

interface Kept {
  /** Day whose bins stand outside already */
  out: string | null
  /** The calendar the user picked; null: found by what is in them */
  calendar: string | null
}

interface WasteState extends Kept {
  days: WasteDay[]
  next: WasteDay | null
  /** It is time to put the bins of the next day out */
  due: boolean
  /** They are out */
  isOut: boolean
  /** The list of the chip is open: also a press on a bin in the 3D home opens it */
  open: boolean
  /** The window in which the days are entered is open (ui/WasteDialog.tsx) */
  plan: boolean
  /** Home Assistant has been asked: no days now means that there are none */
  asked: boolean
  /** The home's card may suggest entering the days (WasteDialog.tsx > WasteHint) */
  hint: boolean
}
const HINT_KEY = 'homescape-waste-hint'

const readKept = (v: unknown): Kept => {
  const k = v as Partial<Kept> | null
  return { out: typeof k?.out === 'string' ? k.out : null, calendar: typeof k?.calendar === 'string' ? k.calendar : null }
}
function readHere(): Kept {
  try {
    return readKept(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return readKept(null)
  }
}

const readHint = () => {
  try {
    return localStorage.getItem(HINT_KEY) !== '0'
  } catch {
    return true
  }
}

export const useWaste = create<WasteState>(() => ({ days: [], next: null, due: false, isOut: false, open: false, plan: false, asked: false, hint: readHint(), ...readHere() }))

/** Opens the window with the days; a device with a PIN asks for it first */
export const planWaste = () => guarded(() => useWaste.setState({ plan: true, open: false }))

/** A press on the bins in the 3D home, or on the tag above them: the list of the chip, which may have to come into the picture first */
export function openWaste() {
  document.getElementById('kpi-waste')?.scrollIntoView({ block: 'nearest', inline: 'center' })
  useWaste.setState({ open: true })
}

/** The suggestion to enter the days goes for good on this device */
export function forgetWasteHint() {
  useWaste.setState({ hint: false })
  try {
    localStorage.setItem(HINT_KEY, '0')
  } catch {
    /* storage unavailable: valid for this session only */
  }
}

/** Name of a bin: its kind, or what Home Assistant calls it */
export function binName(b: WasteBin) {
  if (b.label) return b.label
  switch (b.kind) {
    case 'mixed':
      return tc('waste', 'Mixed waste')
    case 'packaging':
      return tc('waste', 'Packaging')
    case 'paper':
      return tc('waste', 'Paper')
    case 'bio':
      return tc('waste', 'Organic waste')
    case 'glass':
      return tc('waste', 'Glass')
    default:
      return t('Waste collection')
  }
}
export const binNames = (d: WasteDay) => d.bins.map(binName).join(', ')

/** Added to the clock by the checks */
let ahead = 0
const clock = () => Date.now() + ahead
export const wasteClock = clock

let events: AgendaEvent[] = []
let calendars: string[] = []
let sensors: string[] = []
/** Said in the sample home: nothing of it reaches Home Assistant */
let sample: string | null = null

const source = (): Pick<WasteSources, 'nameOf' | 'ofWaste' | 'only'> => {
  const { live: entities, registry } = useHa.getState()
  const { calendar } = useWaste.getState()
  return { nameOf: agendaName, ofWaste: (id) => Boolean(registry?.waste?.includes(id)), only: calendar && entities[calendar] && isOfThisHome(calendar) ? calendar : null }
}
/** The events of a list that are no collections: those stand in a place of their own */
export const besideWaste = (list: AgendaEvent[]) => {
  const from = source()
  return list.filter((e) => !isPickup(e, from))
}

const unreal = (d: WasteDay) => useHa.getState().source?.kind === 'demo' || (d.entity === OWN ? hasDemoExtras() : isSimulated(d.entity))

/** Works out what stands on the screen; tell: the evening has just come */
function publish(tell = false) {
  const { live: entities } = useHa.getState()
  const was = useWaste.getState()
  const now = clock()
  const days = collectionDays({ ...source(), rounds: useLayout.getState().layout?.waste, events, sensors: sensors.flatMap((id) => (entities[id] ? [entities[id]] : [])), now })
  const { next, due } = nextCollection(days, now)
  const isOut = next != null && (unreal(next) ? sample : was.out) === next.key
  const same = JSON.stringify(days) === JSON.stringify(was.days)
  if (same && next?.key === was.next?.key && due === was.due && isOut === was.isOut) return
  useWaste.setState({ days: same ? was.days : days, next, due, isOut })
  if (tell && next && due && !was.due && !isOut && was.next?.key === next.key && useTablet.getState().waste) useHa.setState({ notice: t('Put the bins out: {bins}', { bins: binNames(next) }) })
}

/** Somebody says that the bins of the next collection are out, or takes it back */
export function binsOut(out: boolean) {
  const { next, calendar } = useWaste.getState()
  if (!next) return
  if (unreal(next)) sample = out ? next.key : null
  else keep({ out: out ? next.key : null, calendar })
  publish()
}

/** Reads the days of collection from this calendar alone; null: from whatever speaks of them */
export function pickWasteCalendar(calendar: string | null) {
  keep({ out: useWaste.getState().out, calendar })
  publish()
}

function keep(kept: Kept) {
  useWaste.setState(kept)
  try {
    localStorage.setItem(KEY, JSON.stringify(kept))
  } catch {
    /* storage unavailable: valid for this session only */
  }
  // Without a connection it counts on this device
  void useHa.getState().source?.userData?.set(KEY, kept).catch(() => {})
}

/** Follows the days as long as the app is open (App) */
export function startWaste() {
  let connection: HaSource | null = null
  let count = -1
  let home: unknown = null
  let round = 0
  let soon: ReturnType<typeof setTimeout> | undefined
  let endKept: (() => void) | null = null

  const load = async () => {
    const mine = ++round
    const all = await Promise.all(calendars.map((id) => readEvents(id, AHEAD).catch(() => null)))
    // Home Assistant is starting: what was read before still holds
    if (mine !== round || (calendars.length && all.every((list) => !list))) return
    events = all.flatMap((list) => list ?? [])
    publish()
    useWaste.setState({ asked: true })
  }
  const later = () => {
    clearTimeout(soon)
    soon = setTimeout(() => void load(), SOON)
  }
  /** Looks which entities may tell a day; again when some came or went */
  const find = () => {
    const { live: entities, registry } = useHa.getState()
    const skip = new Set(registry?.skip)
    const of = new Set(registry?.waste)
    const here = (id: string) => !skip.has(id) && isOfThisHome(id)
    count = countOf(entities)
    home = homeMark()
    sensors = ofDomain(entities, 'sensor').flatMap((e) => (here(e.entity_id) && maySay(e, of.has(e.entity_id), clock()) ? [e.entity_id] : []))
    const list = ofDomain(entities, 'calendar').flatMap((e) => (here(e.entity_id) ? [e.entity_id] : [])).sort()
    if (sameList(list, calendars)) {
      publish()
      return useWaste.setState({ asked: useWaste.getState().asked || !list.length })
    }
    calendars = list
    events = events.filter((e) => list.includes(e.calendar))
    void load()
    publish()
  }
  /** What was said on another device */
  const followKept = (at: HaSource | null) => {
    endKept?.()
    endKept = null
    const user = at?.userData
    if (!user) return
    const take = (v: unknown) => {
      if (useHa.getState().source !== at || v == null) return
      useWaste.setState(readKept(v))
      publish()
    }
    void user.get(KEY).then(take, () => {})
    void user.subscribe(KEY, take).then(
      (end) => {
        if (useHa.getState().source === at) endKept = end
        else end?.()
      },
      () => {},
    )
  }

  const off = useHa.subscribe((s, p) => {
    if (s.source !== connection) {
      connection = s.source
      followKept(connection)
      count = -1
      calendars = []
      events = []
    }
    if (s.live === p.live && s.registry === p.registry) return
    // Another home was opened, or something came or went
    if (countOf(s.live) !== count || s.registry !== p.registry || homeMark() !== home) return find()
    if (sensors.some((id) => s.live[id] !== p.live[id])) publish()
    if (calendars.some((id) => s.live[id] !== p.live[id])) later()
  })
  const offPlan = useLayout.subscribe((s, p) => {
    if (s.layout?.waste !== p.layout?.waste) publish()
  })
  const timer = setInterval(() => publish(true), MIN / 2)
  const slow = setInterval(() => (find(), void load()), AGAIN)
  connection = useHa.getState().source
  followKept(connection)
  find()
  return () => {
    off()
    offPlan()
    clearInterval(timer)
    clearInterval(slow)
    clearTimeout(soon)
    endKept?.()
  }
}

/** For the checks: as if it were this moment, or so many ms later (null: the real time again) */
export function wasteAt(at: number | null) {
  const was = ahead
  ahead = at == null ? 0 : at - Date.now()
  publish(was !== ahead)
  // Whatever says "tomorrow" looks at the clock again
  const { next } = useWaste.getState()
  if (was !== ahead) useWaste.setState({ next: next && { ...next } })
  return useWaste.getState()
}
