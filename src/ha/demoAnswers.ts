import { t, tc } from '@/i18n'
import { deviceClass, domainOf, friendlyName, num } from './derive'
import { demoFolder, demoLibrary, demoPhoto } from './demoMedia'
import type { Entities, HaMessage, HassEntity } from './types'

/*
 * What the demo source answers when it is asked like a Home Assistant: the history of an entity, the weather forecast,
 * messages, a to-do list, a calendar, something to play (demoMedia.ts). Nothing here was measured: it is worked out from the present state, the same on every
 * look, so the charts and cards can be tried before anything is connected. The charts say "Sample data" then.
 */

const HOUR = 3_600_000
const DAY = 24 * HOUR

const seedOf = (s: string) => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
/** Repeatable random numbers (0-1) */
const randomOf = (seed: number) => {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let x = Math.imul(a ^ (a >>> 15), 1 | a)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}
/** The same number for the same moment, smooth between the hours */
function drift(seed: number, time: number, hours: number) {
  const x = time / (hours * HOUR)
  const i = Math.floor(x)
  const at = (n: number) => randomOf(seed ^ Math.imul(n | 0, 2654435761))()
  const f = x - i
  const k = f * f * (3 - 2 * f)
  return (at(i) * (1 - k) + at(i + 1) * k) * 2 - 1
}

/** How values move over a day: swing around the present value, hour of the highest one, small changes */
const DAY_CURVE: Record<string, { swing: number; top: number; noise: number; min?: number; max?: number }> = {
  temperature: { swing: 1.1, top: 17, noise: 0.35 },
  humidity: { swing: 3.5, top: 7, noise: 2.5, min: 5, max: 98 },
  carbon_dioxide: { swing: 160, top: 22, noise: 90, min: 410 },
  illuminance: { swing: 300, top: 13, noise: 60, min: 0 },
  pressure: { swing: 1, top: 9, noise: 3 },
  moisture: { swing: 1, top: 9, noise: 2, min: 1, max: 100 },
  pm25: { swing: 3, top: 20, noise: 4, min: 1 },
}
const hourOf = (time: number) => {
  const d = new Date(time)
  return d.getHours() + d.getMinutes() / 60
}
const wave = (time: number, top: number) => Math.cos(((hourOf(time) - top) / 24) * Math.PI * 2)

/** A number at a moment; ends at the present value */
function valueAt(e: HassEntity, now: number, time: number, end: number): number {
  const dc = deviceClass(e)
  const seed = seedOf(e.entity_id)
  const back = (end - time) / DAY
  if (dc === 'battery') return Math.min(100, now + back * 1.4)
  if (/^total/.test(String(e.attributes.state_class ?? '')) || dc === 'energy') return now - back * (3 + (seed % 90) / 10)
  if (dc === 'power') {
    const name = `${friendlyName(e)} ${e.entity_id}`.toLowerCase()
    if (/solar|pv/.test(name)) return Math.max(0, Math.sin(((hourOf(time) - 6.5) / 11) * Math.PI)) * 3400 * (0.75 + 0.25 * drift(seed, time, 0.7))
    const busy = drift(seed, time, 1.6)
    return Math.max(2, Math.max(60, now) * (0.55 + 0.35 * drift(seed ^ 7, time, 0.6)) + (busy > 0.45 ? Math.max(500, now) * busy * 1.6 : 0))
  }
  const c = DAY_CURVE[dc] ?? { swing: Math.abs(now) * 0.05, top: 15, noise: Math.abs(now) * 0.04 }
  const outside = /outdoor|outside|garden|porch|balcon|terrace|pool|weather/.test(e.entity_id) && dc === 'temperature' ? 4 : 1
  const v = now + c.swing * outside * (wave(time, c.top) - wave(end, c.top)) + c.noise * outside * (drift(seed, time, 2.2) - drift(seed, end, 2.2))
  return Math.min(c.max ?? Infinity, Math.max(c.min ?? -Infinity, v))
}

/** The other state of a device, and how long (minutes) each lasts */
function otherState(e: HassEntity): { off: string; on: string; offFor: number; onFor: number } {
  const d = domainOf(e.entity_id)
  const dc = deviceClass(e)
  if (d === 'lock') return { off: 'locked', on: 'unlocked', offFor: 300, onFor: 12 }
  if (d === 'cover' || d === 'valve') return { off: 'closed', on: 'open', offFor: 500, onFor: 420 }
  if (d === 'media_player') return { off: e.state === 'playing' ? 'off' : e.state, on: 'playing', offFor: 360, onFor: 110 }
  if (d === 'climate') return { off: 'off', on: e.state === 'off' ? 'heat' : e.state, offFor: 260, onFor: 380 }
  if (d === 'vacuum') return { off: 'docked', on: 'cleaning', offFor: 1300, onFor: 55 }
  if (d === 'person' || d === 'device_tracker') return { off: 'home', on: 'not_home', offFor: 800, onFor: 420 }
  if (d === 'alarm_control_panel') return { off: 'disarmed', on: 'armed_night', offFor: 960, onFor: 460 }
  if (['motion', 'occupancy', 'presence'].includes(dc)) return { off: 'off', on: 'on', offFor: 70, onFor: 6 }
  if (['door', 'garage_door', 'opening'].includes(dc)) return { off: 'off', on: 'on', offFor: 190, onFor: 5 }
  if (dc === 'window') return { off: 'off', on: 'on', offFor: 560, onFor: 45 }
  if (['smoke', 'gas', 'carbon_monoxide', 'moisture', 'problem', 'tamper', 'safety'].includes(dc)) return { off: 'off', on: 'on', offFor: 1e7, onFor: 1 }
  return { off: 'off', on: 'on', offFor: 420, onFor: 130 }
}

type Row = { s: string; lu: number }

function historyOf(e: HassEntity, start: number, end: number): Row[] {
  const now = domainOf(e.entity_id) === 'sensor' || domainOf(e.entity_id) === 'number' || domainOf(e.entity_id) === 'input_number' ? num(e.state) : null
  if (now != null) {
    const digits = Math.abs(now) < 10 ? 100 : 10
    const step = (end - start) / 240
    return Array.from({ length: 241 }, (_, i) => {
      const time = start + i * step
      return { s: String(Math.round(valueAt(e, now, time, end) * digits) / digits), lu: time / 1000 }
    })
  }
  // States: the present one since it changed, before that the two take turns
  const { off, on, offFor, onFor } = otherState(e)
  const random = randomOf(seedOf(e.entity_id))
  const rows: Row[] = []
  let time = Math.min(end - 60_000, e.last_changed ? Date.parse(e.last_changed) : end - 40 * 60_000)
  let s = e.state
  while (time > start && rows.length < 400) {
    rows.push({ s, lu: time / 1000 })
    s = s === on ? off : on
    time -= (s === on ? onFor : offFor) * (0.4 + 1.2 * random()) * 60_000
  }
  rows.push({ s, lu: start / 1000 })
  return rows.reverse()
}

/** Meters of the sample home's energy dashboard: kWh in a day, and how they spread over its hours */
const SUN_HOURS = (h: number) => Math.max(0, Math.sin(((h - 6.5) / 11) * Math.PI))
const METERS: [RegExp, number, (h: number) => number][] = [
  [/solar/, 31, SUN_HOURS],
  [/battery_charged/, 9, (h) => SUN_HOURS(h) * (h < 13 ? 1 : 0.2)],
  [/battery_given/, 8, (h) => (h < 6 ? 0.7 : h > 17 ? 1 : 0)],
  [/grid_sold/, 7, (h) => SUN_HOURS(h) * (h > 11 ? 1 : 0.15)],
  [/grid_bought/, 11, (h) => (h < 7 ? 0.8 : h > 19 ? 1 : 0.12)],
]
/** kWh of a meter in the hour that starts at a time; null: not one of them */
function meterHour(e: HassEntity, time: number): number | null {
  const m = deviceClass(e) === 'energy' && METERS.find(([name]) => name.test(e.entity_id))
  if (!m) return null
  const [, day, shape] = m
  const whole = Array.from({ length: 24 }, (_, h) => shape(h + 0.5)).reduce((a, b) => a + b, 0)
  return (day * shape(hourOf(time) + 0.5) * (1 + 0.25 * drift(seedOf(e.entity_id), time, 2))) / whole
}

/** Hourly or daily sums and averages like Home Assistant's long-term statistics */
function statisticsOf(e: HassEntity, start: number, end: number, period: string) {
  const now = num(e.state)
  if (now == null) return []
  const step = period === '5minute' ? HOUR / 12 : period === 'day' ? DAY : HOUR
  const from = period === 'day' ? new Date(start).setHours(0, 0, 0, 0) : Math.floor(start / step) * step
  const rows = []
  for (let time = from; time < end; time += step) {
    const a = valueAt(e, now, time, end)
    const b = valueAt(e, now, Math.min(end, time + step), end)
    // Totals grow faster by day than at night
    const meter = period === 'hour' ? meterHour(e, time) : null
    const share = 0.35 + Math.max(0, wave(time + step / 2, 18)) * 1.2 + 0.25 * drift(seedOf(e.entity_id) ^ 11, time, 3)
    rows.push({ start: time, end: time + step, mean: (a + b) / 2, change: meter != null ? meter * Math.min(1, (end - time) / step) : Math.max(0, (b - a) * (period === 'day' ? 0.8 + 0.4 * drift(seedOf(e.entity_id), time, 24) : share)) })
  }
  return rows
}

const DAYS_AHEAD = 7
/** A week that starts with the present weather */
function forecastOf(e: HassEntity, type: string) {
  const temp = num(e.attributes.temperature) ?? 18
  const seed = seedOf(e.entity_id)
  const skies = ['sunny', 'partlycloudy', 'partlycloudy', 'cloudy', 'rainy', 'partlycloudy', 'sunny', 'cloudy']
  if (type === 'hourly')
    return Array.from({ length: 24 }, (_, i) => {
      const time = Math.ceil(Date.now() / HOUR) * HOUR + i * HOUR
      const sky = i < 5 ? e.state : skies[(seed + Math.floor(i / 6)) % skies.length]
      const night = hourOf(time) < 7 || hourOf(time) >= 20
      return {
        datetime: new Date(time).toISOString(),
        condition: sky === 'sunny' && night ? 'clear-night' : sky,
        temperature: Math.round(temp + 4 * (wave(time, 15) - wave(Date.now(), 15)) * 0.8),
        precipitation_probability: sky === 'rainy' ? 70 : sky === 'cloudy' ? 20 : 5,
      }
    })
  const noon = new Date().setHours(12, 0, 0, 0)
  return Array.from({ length: DAYS_AHEAD }, (_, i) => {
    const sky = i ? skies[(seed + i * 3) % skies.length] : e.state === 'clear-night' ? 'sunny' : e.state
    const high = Math.round(temp + 2 + 3 * drift(seed, noon + i * DAY, 30))
    return {
      datetime: new Date(noon + i * DAY).toISOString(),
      condition: sky,
      temperature: high,
      templow: high - 6 - (((seed >> 3) + i) % 4),
      precipitation_probability: sky === 'rainy' ? 75 : sky === 'cloudy' ? 25 : 5,
    }
  })
}

export interface DemoTodo {
  uid: string
  summary: string
  status: 'needs_action' | 'completed'
}
/** Things on a list nobody touched yet */
export const demoTodos = (): DemoTodo[] => [
  { uid: 'a', summary: t('Milk'), status: 'needs_action' },
  { uid: 'b', summary: t('Bread'), status: 'needs_action' },
  { uid: 'c', summary: t('Dishwasher tablets'), status: 'needs_action' },
  { uid: 'd', summary: t('Coffee'), status: 'completed' },
]

/** The hour of today's call: in the evening, and still to come for whoever opens the page late */
const CALL = Math.min(23, Math.max(18, new Date().getHours() + 2))

/** Events of the next days */
function eventsOf(start: number) {
  const at = (day: number, hour: number, minute = 0) => new Date(new Date(start).setHours(hour, minute, 0, 0) + day * DAY).toISOString()
  return [
    { start: at(0, CALL), end: at(0, CALL, 30), summary: t('Call with grandma') },
    { start: at(1, 9, 30), end: at(1, 10, 15), summary: t('Dentist') },
    { start: at(1, 17, 0), end: at(1, 18, 30), summary: t('Football practice') },
    { start: at(3, 19, 0), end: at(3, 22, 0), summary: t('Dinner with friends') },
  ]
}

/** Days of the two weeks the bins of the sample home are emptied on, always the same ones */
const DEMO_WASTE: [number, string][] = [
  [2, tc('waste', 'Packaging')],
  [2, tc('waste', 'Paper')],
  [5, tc('waste', 'Organic waste')],
  [9, tc('waste', 'Mixed waste')],
  [12, tc('waste', 'Organic waste')],
  [12, tc('waste', 'Glass')],
]
function collectionsOf(start: number) {
  const d0 = new Date(start)
  const day = (k: number) => new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + k)
  const text = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return Array.from({ length: 45 }, (_, k) => k).flatMap((k) => {
    const at = Math.round(Date.UTC(day(k).getFullYear(), day(k).getMonth(), day(k).getDate()) / DAY) % 14
    return DEMO_WASTE.filter(([n]) => n === at).map(([, summary]) => ({ start: text(day(k)), end: text(day(k + 1)), summary }))
  })
}

/** The energy dashboard of the sample home */
const DEMO_METERS = [
  { type: 'solar', stat_energy_from: 'sensor.us_solar_energy' },
  { type: 'grid', flow_from: [{ stat_energy_from: 'sensor.us_grid_bought' }], flow_to: [{ stat_energy_to: 'sensor.us_grid_sold' }] },
  { type: 'battery', stat_energy_from: 'sensor.us_battery_given', stat_energy_to: 'sensor.us_battery_charged' },
]

/** Answer of the demo source to a WebSocket command; undefined: it does not know it */
export function demoAnswer(msg: HaMessage, entities: Entities, todos: (id: string) => DemoTodo[]): unknown {
  const ids = Array.isArray(msg.entity_ids) ? (msg.entity_ids as string[]) : Array.isArray(msg.statistic_ids) ? (msg.statistic_ids as string[]) : []
  const start = Date.parse(String(msg.start_time ?? ''))
  const end = msg.end_time ? Date.parse(String(msg.end_time)) : Date.now()
  const known = ids.filter((id) => entities[id])
  if (msg.type === 'history/history_during_period') return Object.fromEntries(known.map((id) => [id, historyOf(entities[id], start, end)]))
  if (msg.type === 'recorder/statistics_during_period') return Object.fromEntries(known.map((id) => [id, statisticsOf(entities[id], start, end, String(msg.period))]))
  if (msg.type === 'energy/get_prefs') return { energy_sources: entities['sensor.us_solar_energy'] ? DEMO_METERS : [] }
  if (msg.type === 'todo/item/list') return { items: todos(String(msg.entity_id)) }
  if (msg.type === 'call_service' && msg.domain === 'calendar') {
    const id = (msg.target as { entity_id?: string } | undefined)?.entity_id
    return { response: id ? { [id]: { events: id.endsWith('_waste') ? collectionsOf(Date.now()) : eventsOf(Date.now()) } } : {} }
  }
  if (msg.type === 'media_player/browse_media') return demoLibrary(msg.media_content_id as string | undefined)
  if (msg.type === 'media_source/browse_media') return demoFolder(String(msg.media_content_id ?? ''))
  if (msg.type === 'media_source/resolve_media') {
    const url = demoPhoto(String(msg.media_content_id))
    return url && { url, mime_type: 'image/svg+xml' }
  }
  if (msg.type === 'tts/engine/list') return { providers: Object.keys(entities).flatMap((id) => (id.startsWith('tts.') ? [{ engine_id: id, supported_languages: [String(msg.language)] }] : [])) }
  if (msg.type === 'conversation/process') return { conversation_id: null, response: { response_type: 'query_answer', speech: { plain: { speech: t('This is the sample home. Connect your Home Assistant and Assist answers here.') } } } }
  return undefined
}

/** First event of a subscription at the demo source; undefined: it does not know it */
export function demoEvent(msg: HaMessage, entities: Entities, sampleHome: boolean): unknown {
  if (msg.type === 'weather/subscribe_forecast') {
    const e = entities[String(msg.entity_id)]
    return e ? { type: msg.forecast_type, forecast: forecastOf(e, String(msg.forecast_type)) } : undefined
  }
  if (msg.type === 'persistent_notification/subscribe')
    return {
      type: 'current',
      notifications: sampleHome
        ? { laundry: { notification_id: 'laundry', title: t('Laundry room'), message: t('The washing machine is done.'), created_at: new Date(Date.now() - 12 * 60_000).toISOString() } }
        : {},
    }
  return undefined
}
