import { placeOf, sunAt } from '@/scene/sun'
import { deviceClass, domainOf, friendlyName } from './derive'
import type { Entities, HassEntity } from './types'

/*
 * A made-up day of the sample homes, for the house log and the charts of the demo source (ha/demoAnswers.ts): the family
 * gets up, leaves and comes home, and the doors, locks, lamps, motion sensors, players and the alarm go with it, so one
 * thing fits the other. The same day looks the same every time; today ends with the states the home has now.
 */

export interface DemoRow {
  t: number
  s: string
  a?: Record<string, unknown>
}
type Span = [from: number, to: number]
type Use = 'bath' | 'bed' | 'kitchen' | 'living' | 'office' | 'hall' | 'garage' | 'laundry' | 'kids' | 'outside'

const MIN = 60_000
const OPENED = Date.now()

const seedOf = (s: string) => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
/** A repeatable number (0-1) for a text */
const dice = (s: string) => {
  let x = seedOf(s)
  x = Math.imul(x ^ (x >>> 15), 2246822519)
  x = Math.imul(x ^ (x >>> 13), 3266489917)
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}

/** Which kind of room a device of the sample homes stands in, by its id */
const USES: [Use, RegExp][] = [
  ['outside', /porch|garden|deck|pool|patio|street|path|yard|outdoor|gate|flood|carport/],
  ['garage', /garage/],
  ['laundry', /laundry/],
  ['bath', /bath|ensuite|half_bath|toilet|mirror/],
  ['kids', /ethan|mia|bonus|gym/],
  ['bed', /bedroom|master|closet/],
  ['kitchen', /kitchen|pantry|dining/],
  ['office', /office|study/],
  ['living', /living|family|christmas/],
  ['hall', /foyer|hall|entrance|entry|stairs/],
]
const roomUse = (e: HassEntity): Use | null => USES.find(([, re]) => re.test(e.entity_id))?.[0] ?? null

/** Sunrise and sunset (minutes after midnight) in the middle of Europe, as the light of the 3D home knows them (scene/sun.ts) */
function sunTimes(day: number): Span {
  const place = placeOf(undefined, day)
  const at = (m: number) => sunAt(day + m * MIN, place).elevation > -0.833
  const light = Array.from({ length: 1440 }, (_, m) => m).filter(at)
  return light.length ? [light[0], light[light.length - 1] + 1] : [720, 721]
}

/** What the family does on a day: everything else follows from it */
interface Story {
  day: number
  /** When each person is out */
  out: Map<string, Span[]>
  /** Someone goes out or comes in, on foot or by car */
  passes: { t: number; car: boolean }[]
  /** Nobody is at home */
  empty: Span[]
  /** Where people are, by the kind of room */
  stays: { use: Use; from: number; to: number }[]
  sun: Span
}

const told = new Map<string, Story>()

function storyOf(day: number, persons: HassEntity[], garage: boolean, now: number): Story {
  const today = now >= day && now < day + 86_400_000
  const key = `${day}|${today ? Math.floor(now / (5 * MIN)) : ''}|${persons.map((p) => `${p.entity_id}${today ? p.state : ''}`).join()}`
  const had = told.get(key)
  if (had) return had
  const at = (minutes: number) => day + Math.round(minutes * 60) * 1000
  const weekend = [0, 6].includes(new Date(day).getDay())
  const out = new Map<string, Span[]>()
  persons.forEach((p, i) => {
    const r = (what: string) => dice(`${p.entity_id}|${day}|${what}`)
    const trips: Span[] = weekend ? [[at(635 + r('a') * 25), at(785 + r('b') * 30)]] : [[at(448 + i * 11 + r('a') * 14), at((i > 1 ? 855 : 955) + i * 23 + r('b') * 28)]]
    if (!weekend && i === 0 && r('c') > 0.45) trips.push([at(1105 + r('d') * 10), at(1180 + r('e') * 25)])
    if (today) {
      // The day goes on as it is: who is at home now has come back, who is not has left
      const past = trips.filter(([from]) => from < now - 8 * MIN)
      const last = past[past.length - 1]
      if (p.state === 'home') {
        if (last && last[1] > now) last[1] = Math.max(last[0] + 5 * MIN, now - (18 + r('f') * 25) * MIN)
      } else if (!last || last[1] < now) past.push([Math.max(last ? last[1] + 5 * MIN : day, now - (35 + r('g') * 60) * MIN), Infinity])
      else last[1] = Infinity
      out.set(p.entity_id, past)
    } else out.set(p.entity_id, trips)
  })
  const trips = [...out.values()].flat()
  // Grown-ups take the car, where there is a garage
  const passes = [...out].flatMap(([, list], i) => list.flatMap(([a, b]) => [a, b].filter(Number.isFinite).map((t) => ({ t, car: garage && i < 2 })))).sort((a, b) => a.t - b.t)
  const home = (t: number) => !persons.length || [...out.values()].some((list) => !list.some(([a, b]) => t >= a && t < b))
  const edges = [...new Set(trips.flat().filter(Number.isFinite))].sort((a, b) => a - b)
  const empty: Span[] = []
  edges.forEach((t, i) => {
    if (home(t + 1000)) return
    const last = empty[empty.length - 1]
    const to = edges[i + 1] ?? (today ? now : day + 86_400_000)
    if (last && last[1] === t) last[1] = to
    else empty.push([t, to])
  })
  const base: [Use, number, number][] = weekend
    ? [['bath', 480, 505], ['kitchen', 500, 570], ['living', 575, 625], ['kitchen', 800, 850], ['living', 860, 960], ['kids', 870, 1000], ['garage', 965, 1000], ['kitchen', 1040, 1130], ['living', 1140, 1345], ['bath', 1345, 1370], ['bed', 1370, 1392]]
    : [['bath', 384, 412], ['kids', 395, 420], ['kitchen', 408, 456], ['office', 525, 712], ['kitchen', 724, 765], ['office', 780, 938], ['kids', 990, 1060], ['kitchen', 1035, 1125], ['kids', 1130, 1210], ['living', 1140, 1335], ['laundry', 1022, 1028], ['bath', 1262, 1278], ['bath', 1335, 1360], ['bed', 1360, 1382]]
  const stays: Story['stays'] = [{ use: 'bath', from: at(163), to: at(167) }]
  for (const [use, a, b] of base) {
    const shift = (dice(`${use}|${a}|${day}`) - 0.5) * 12
    stays.push({ use, from: at(a + shift), to: at(b + shift) })
  }
  for (const p of passes) stays.push({ use: 'hall', from: p.t - 60_000, to: p.t + 90_000 })
  const story: Story = { day, out, passes, empty, sun: sunTimes(day).map(at) as Span, stays: stays.filter((s) => home(s.from) && home((s.from + s.to) / 2)) }
  if (told.size > 40) told.clear()
  told.set(key, story)
  return story
}

/** Alternating states: `on` during the spans, `off` else */
function turns(day: number, spans: Span[], on: string, off: string, a?: Record<string, unknown>): DemoRow[] {
  const rows: DemoRow[] = [{ t: day, s: off }]
  for (const [from, to] of [...spans].sort((x, y) => x[0] - y[0])) {
    const last = rows[rows.length - 1]
    if (last.t >= from && rows.length > 1) {
      // It goes on: the end moves
      if (to > last.t) last.t = to
      continue
    }
    rows.push({ t: from, s: on, a }, { t: to, s: off })
  }
  return rows
}

/** Motion comes and goes while someone is in a room */
function moves(id: string, stays: Story['stays']): Span[] {
  const out: Span[] = []
  stays.forEach((s, k) => {
    let t = s.from + dice(`${id}|${k}`) * MIN
    for (let i = 0; t < s.to && i < 80; i++) {
      const on = (1.5 + dice(`${id}|${k}|${i}|on`) * 6) * MIN
      out.push([t, Math.min(s.to, t + on)])
      t += on + (1 + dice(`${id}|${k}|${i}|off`) * 5) * MIN
    }
  })
  return out
}

/** The day of one device; null: it stays as it is */
function rowsOf(e: HassEntity, s: Story): DemoRow[] | null {
  const id = e.entity_id
  const d = domainOf(id)
  const dc = deviceClass(e)
  const use = roomUse(e)
  const { day } = s
  const at = (minutes: number) => day + minutes * MIN
  const r = (what: string) => dice(`${id}|${day}|${what}`)
  const mine = s.stays.filter((x) => x.use === use)
  const [rise, set] = s.sun
  const night = (t: number) => t < rise + 15 * MIN || t > set - 20 * MIN
  const name = `${id} ${friendlyName(e)}`.toLowerCase()
  const awake = !s.empty.some(([a, b]) => at(1110) > a && at(1110) < b)
  if (id === 'sun.sun') return turns(day, [[rise, set]], 'above_horizon', 'below_horizon')
  if (d === 'person') return turns(day, s.out.get(id) ?? [], 'not_home', 'home')
  if (d === 'device_tracker') {
    const trips = [...s.out.values()][/sedan/.test(id) ? 1 : 0]
    return /suv|sedan|car/.test(id) && trips ? turns(day, trips, 'not_home', 'home') : null
  }
  if (d === 'alarm_control_panel') {
    const rows: DemoRow[] = [{ t: day, s: 'armed_night' }, { t: at(381 + r('up') * 4), s: 'disarmed' }]
    for (const [a, b] of s.empty) if (b - a > 20 * MIN) rows.push({ t: a + 50_000, s: 'armed_away' }, { t: b + 25_000, s: 'disarmed' })
    rows.push({ t: at(1388 + r('down') * 12), s: 'armed_night' })
    return rows.sort((a, b) => a.t - b.t)
  }
  // The bell: a parcel before noon, a neighbor in the evening
  const post = at(672 + dice(`post|${day}`) * 25)
  const visit = at(1098 + dice(`visit|${day}`) * 15)
  if (/doorbell_press|intercom/.test(id) && d === 'event') {
    const list = [post, ...(awake && dice(`v|${day}`) > 0.4 ? [visit] : [])]
    return [{ t: day, s: new Date(day - 9.4 * 3_600_000).toISOString() }, ...list.map((t) => ({ t, s: new Date(t).toISOString(), a: { event_type: 'ring' } }))]
  }
  const opensTo = (t: number) => !s.empty.some(([a, b]) => t > a && t < b)
  const entry: Span[] = [
    ...s.passes.filter((p) => !p.car).map((p): Span => [p.t - 8000, p.t + (6 + r(`${p.t}`) * 20) * 1000]),
    ...[post, ...(awake && dice(`v|${day}`) > 0.4 ? [visit] : [])].filter(opensTo).map((t, i): Span => [t + 24_000, t + (70 + i * 90) * 1000]),
  ]
  const driving = s.passes.filter((p) => p.car)
  if (d === 'binary_sensor') {
    if (['motion', 'occupancy', 'presence'].includes(dc)) return use && !/parcel|bird|bay/.test(id) ? turns(day, moves(id, mine), 'on', 'off') : null
    if (dc === 'connectivity') return /_pc$/.test(id) ? turns(day, mine.filter((x) => x.to - x.from > 30 * MIN).map((x) => [x.from, x.to]), 'on', 'off') : null
    if (['door', 'opening', 'garage_door'].includes(dc)) {
      if (/front_door|entrance|entry_door|apartment/.test(id)) return turns(day, entry, 'on', 'off')
      if (/garage_entry/.test(id)) return turns(day, driving.map((p): Span => [p.t - 20_000, p.t + 4000]), 'on', 'off')
      if (/patio|back_door/.test(id)) return turns(day, [at(412), at(1031), at(1176), at(1318)].map((t, i): Span => [t + r(`${i}`) * 14 * MIN, t + r(`${i}`) * 14 * MIN + (35 + r(`${i}l`) * 260) * 1000]).filter(([a]) => opensTo(a)), 'on', 'off')
      if (/gate/.test(id)) return turns(day, s.passes.filter((p) => !p.car).map((p): Span => [p.t + 30_000, p.t + 40_000]), 'on', 'off')
      if (/freezer|fridge/.test(id)) return turns(day, [at(1046), at(1101)].filter(opensTo).map((t): Span => [t, t + 25_000]), 'on', 'off')
      return null
    }
    if (dc === 'window') {
      const [a, b] = use === 'kitchen' ? [1082, 1118] : [428, 451]
      return opensTo(at(a)) ? turns(day, [[at(a + r('w') * 8), at(b + r('x') * 8)]], 'on', 'off') : null
    }
    return null
  }
  if (d === 'lock') {
    if (!/front_door|entrance/.test(id)) return null
    return turns(day, entry.map(([a, b]): Span => [a - 7000, b + 35_000]), 'unlocked', 'locked')
  }
  if (d === 'cover') {
    if (dc === 'garage') return /right/.test(id) ? null : turns(day, driving.map((p): Span => [p.t - 70_000, p.t + (80 + r(`${p.t}`) * 60) * 1000]), 'open', 'closed')
    if (dc === 'gate' && /drive/.test(id)) return turns(day, driving.map((p): Span => [p.t - 100_000, p.t + 60_000]), 'open', 'closed')
    if (['blind', 'curtain', 'shade', 'shutter'].includes(dc)) return turns(day, [[Math.max(at(428), rise - 20 * MIN), Math.min(set + 25 * MIN, at(1330))]], 'open', 'closed').map((x) => ({ ...x, a: { current_position: x.s === 'open' ? 100 : 0 } }))
    return null
  }
  const lamp = d === 'light' || (d === 'switch' && /lamp|light|led|headboard|mirror/.test(id))
  if (lamp) {
    const a = d === 'light' ? { brightness: 120 + Math.round(r('b') * 130) } : undefined
    if (/fridge|aquarium|fishbowl|street|night_light|clock/.test(id)) return null
    if (/christmas/.test(id)) return turns(day, [[at(985), at(1340)]], 'on', 'off')
    if (use === 'outside') return turns(day, [[set + 10 * MIN, at(1375)]], 'on', 'off', a)
    // Not every lamp of a room each time, and none by day where there is a window
    const inside = ['bath', 'hall', 'laundry'].includes(use ?? '')
    const lit = mine.flatMap((x, i): Span[] => {
      if (dice(`${id}|${day}|${i}`) > (inside ? 0.8 : 0.62)) return []
      const from = Math.max(x.from + 15_000 + dice(`${id}|${i}`) * 25_000, !inside && x.to > set && x.from < set ? set - 20 * MIN : 0)
      return inside || night(from) ? [[from, x.to + dice(`${id}|${i}|z`) * 2 * MIN]] : []
    })
    return turns(day, lit, 'on', 'off', a)
  }
  if (d === 'media_player') {
    const tv = dc === 'tv' || /tv|projector|soundbar|streamer|receiver/.test(name)
    const wanted = tv ? (use === 'living' && !/projector/.test(id) ? ['living'] : []) : /kitchen/.test(id) ? ['kitchen'] : []
    const spans = s.stays.filter((x) => wanted.includes(x.use) && x.to - x.from > 25 * MIN).map((x): Span => [x.from + (4 + r('m') * 12) * MIN, x.to - 6 * MIN])
    return spans.length ? turns(day, spans, 'playing', tv ? 'off' : 'idle') : null
  }
  if (d === 'vacuum') {
    if (/stick/.test(id)) return null
    const [from, to] = [...s.empty].sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0] ?? [at(640), at(760)]
    const start = from + 22 * MIN
    return to - start < 60 * MIN ? null : [{ t: day, s: 'docked' }, { t: start, s: 'cleaning' }, { t: start + 47 * MIN, s: 'returning' }, { t: start + 50 * MIN, s: 'docked' }]
  }
  if (d === 'switch') {
    if (/coffee/.test(id)) return turns(day, mine.filter((x) => x.from < at(600)).map((x): Span => [x.from + 2 * MIN, x.from + 26 * MIN]), 'on', 'off')
    if (/kettle/.test(id)) return turns(day, mine.map((x): Span => [x.from + 9 * MIN, x.from + 13 * MIN]), 'on', 'off')
    if (/monitor/.test(id)) return turns(day, mine.filter((x) => x.to - x.from > 30 * MIN).map((x) => [x.from, x.to]), 'on', 'off')
    return null
  }
  if (d === 'weather') {
    if (dice(`sky|${day}`) < 0.35) return null
    const wet = day + (780 + dice(`wet|${day}`) * 90) * MIN
    return [{ t: day, s: 'partlycloudy' }, { t: wet - 70 * MIN, s: 'cloudy' }, { t: wet, s: 'rainy' }, { t: wet + 75 * MIN, s: 'partlycloudy' }]
  }
  return null
}

/** Watts of the washing machine, the dryer and the dishwasher over a day; null: not one of them */
export function demoWatts(id: string, t: number): number | null {
  const run = /dishwasher_power/.test(id) ? [1212, 1318] : /washer_power/.test(id) ? [1026, 1118] : /dryer_power/.test(id) ? [1124, 1196] : null
  if (!run) return null
  const day = new Date(t).setHours(0, 0, 0, 0)
  const shift = (dice(`${id}|${day}`) - 0.5) * 16
  const m = (t - day) / MIN - shift
  if (m < run[0] || m > run[1]) return 1.2
  const part = (m - run[0]) / (run[1] - run[0])
  return part < 0.28 ? 1950 : 260 + 180 * dice(`${id}|${Math.floor(m / 7)}`) + (part > 0.86 ? 300 : 0)
}

/** The changes of a device between two moments, ending in the state it has now; the first row is the state at the start */
export function demoStates(e: HassEntity, entities: Entities, start: number, end: number, now = Date.now()): DemoRow[] {
  // The large sample home has its own family, and a garage
  const mine = e.entity_id.includes('.us_')
  const persons = Object.values(entities).filter((p) => p.entity_id.startsWith('person.') && p.entity_id.includes('.us_') === mine)
  const rows: DemoRow[] = []
  for (let day = new Date(start).setHours(0, 0, 0, 0); day < end; day = new Date(day).setDate(new Date(day).getDate() + 1)) rows.push(...(rowsOf(e, storyOf(day, persons, mine, now)) ?? [{ t: day, s: e.state }]))
  // Today ends with the state it has now. What was switched since the page was opened is known; before that the story stands,
  // and where it ends otherwise the last change lies a little back
  if (end > now - 2 * MIN) {
    const changed = Date.parse(e.last_changed ?? '')
    const real = changed > OPENED
    const till = (t: number) => rows.filter((x) => x.t < t)
    const same = (list: DemoRow[]) => list[list.length - 1]?.s === e.state
    let today = till(real ? changed : now)
    if (!same(today) && (real || !/^\d{4}-/.test(e.state))) {
      const known = real ? changed : now - (9 + dice(e.entity_id) * 26) * MIN
      today = till(known)
      if (!same(today)) today.push({ t: known, s: e.state })
    }
    rows.splice(0, rows.length, ...today)
  }
  const first = rows.findLast((x) => x.t <= start)
  const inside = rows.filter((x, i) => x.t > start && x.t < Math.min(end, now) && x.s !== (rows[i - 1]?.s ?? ''))
  return [{ ...(first ?? { s: rows[0]?.s ?? e.state }), t: start }, ...inside]
}
