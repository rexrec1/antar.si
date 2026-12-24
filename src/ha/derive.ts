import { currentLang, formatNumber, t, tn } from '@/i18n'
import { momentOf, rangeOf } from './helpers'
import { fullName } from './names'
import type { HassEntity } from './types'
import { haWord, wordOf } from './words'

/* Pure helpers that derive visuals and text from an entity state. Used by both the scene and the UI. */

export const domainOf = (entityId: string) => entityId.split('.')[0]

export function num(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}

export function friendlyName(e?: HassEntity) {
  const n = e?.attributes.friendly_name
  return typeof n === 'string' ? fullName(e!.entity_id, n.trim()) : (e?.entity_id ?? '')
}

export function isUnavailable(e?: HassEntity) {
  if (!e || e.state === 'unavailable') return true
  // A scene or button that has not run yet has no state
  return e.state === 'unknown' && !['scene', 'button', 'input_button'].includes(domainOf(e.entity_id))
}

/** Is the device "running / on / triggered"? */
export function isActive(e?: HassEntity): boolean {
  if (!e || isUnavailable(e)) return false
  switch (domainOf(e.entity_id)) {
    case 'media_player':
      return !['off', 'standby'].includes(e.state)
    case 'climate':
      return e.state !== 'off'
    case 'cover':
      return e.state === 'open' || e.state === 'opening'
    case 'lock':
      return e.state === 'unlocked' || e.state === 'open'
    case 'alarm_control_panel':
      return e.state !== 'disarmed'
    case 'vacuum':
      return e.state === 'cleaning' || e.state === 'returning'
    case 'lawn_mower':
      return e.state === 'mowing' || e.state === 'returning'
    case 'valve':
      return e.state === 'open' || e.state === 'opening'
    case 'water_heater':
      return e.state !== 'off'
    case 'camera':
      return e.state === 'recording' || e.state === 'streaming'
    case 'device_tracker':
    case 'person':
      return e.state === 'home'
    case 'sensor':
      return true
    default:
      return e.state === 'on'
  }
}

/** Power of a sensor in watts; null when it has no value */
export function watts(e: HassEntity): number | null {
  const n = num(e.state)
  if (n == null) return null
  const unit = String(e.attributes.unit_of_measurement ?? 'W')
  return unit === 'kW' ? n * 1000 : unit === 'MW' ? n * 1e6 : unit === 'mW' ? n / 1000 : n
}

/** Whether a car or a battery is being charged: a charging contact, the state in words, the power that flows, else the switch */
export function isCharging(all: HassEntity[]) {
  const contact = all.find((e) => domainOf(e.entity_id) === 'binary_sensor' && deviceClass(e) === 'battery_charging')
  if (contact) return isActive(contact)
  const power = all.find((e) => domainOf(e.entity_id) === 'sensor' && deviceClass(e) === 'power' && num(e.state) != null)
  if (power) return watts(power)! > 50
  const words = all.filter((e) => domainOf(e.entity_id) === 'sensor' && !isUnavailable(e) && num(e.state) == null)
  if (words.length) return words.some((e) => /^(ev |car |vehicle )?charging\b/i.test(e.state.replaceAll('_', ' ')))
  return all.some((e) => domainOf(e.entity_id) !== 'sensor' && isActive(e))
}

/**
 * Whether a device is running: isActive always counts sensors as on (so the card shows a value); here a power sensor
 * above 8 W or a current above 0.05 A means running, other sensors (battery, temperature) do not count. A binary sensor
 * of class "running", "power", "plug" or "moving" means running when on.
 */
export function isRunning(e?: HassEntity) {
  if (!e) return false
  const d = domainOf(e.entity_id)
  if (d === 'sensor') {
    const v = Number(e.state)
    const dc = deviceClass(e)
    if (!Number.isFinite(v)) return false
    return dc === 'power' ? watts(e)! > 8 : dc === 'current' ? v > 0.05 : false
  }
  if (d === 'binary_sensor') return RUN_CLASSES.includes(deviceClass(e) ?? '') && e.state === 'on'
  return isActive(e)
}
const RUN_CLASSES = ['running', 'power', 'plug', 'moving', 'heat', 'sound', 'vibration']
/** A state in words without its spaces and dashes: "End of cycle" is "end_of_cycle" */
const inWords = (e: HassEntity) => e.state.trim().replace(/[\s-]+/g, '_')
/** What machines call being at work: Home Connect, Miele, LG, Samsung, Electrolux, Whirlpool, 3D printers... */
const AT_WORK =
  /^(run|running|in_use|program_running|active|on|((main|pre)_?)?wash(ing)?|rins(e|ing)|spin(ning)?|dry(ing)?|soak(ing)?|steam(ing)?|detecting|weight_sensing|cool(ing)?_?down|air_wash|refresh(ing)?|heating|preheating|cooking|baking|printing|(running|cycle)_(maincycle|filling|rinsing|sensing|soaking|spinning|washing))$/i
const FINISHED = /^(finish(ed)?|done|completed?|ended|end|end_of_cycle|program(me)?_(ended|finished)|cycle_(complete|finished))$/i

/** Whether a sensor says in words that its machine has finished ("finished", "program_ended", "end") */
export const saysFinished = (e: HassEntity) => domainOf(e.entity_id) === 'sensor' && num(e.state) == null && FINISHED.test(inWords(e))

/**
 * A plugged-in machine at work (washer, dryer, dishwasher, stick vacuum): a plug that is on does not mean it runs (for a
 * vacuum it is the charger). With a power sensor, above 8 W; else the machine's own state ("run", "washing" as in Home
 * Connect; "cleaning" for a vacuum).
 */
export function isBusy(all: HassEntity[]) {
  const power = all.find((e) => domainOf(e.entity_id) === 'sensor' && deviceClass(e) === 'power' && Number.isFinite(Number(e.state)))
  if (power) return isRunning(power)
  return all.some((e) => {
    const d = domainOf(e.entity_id)
    if (d === 'vacuum') return e.state === 'cleaning'
    if (d === 'select') return /^(run|running|start|on)$/i.test(e.state)
    if (d === 'sensor' || d === 'binary_sensor') return isRunning(e) || (d === 'sensor' && AT_WORK.test(inWords(e)))
    return false
  })
}

/** Whether one of the entities tells if the machine runs (a power sensor, a state in words, a "running" contact), not only its plug */
export const tellsWork = (all: HassEntity[]) =>
  all.some((e) => {
    const d = domainOf(e.entity_id)
    if (d === 'binary_sensor') return RUN_CLASSES.includes(deviceClass(e) ?? '')
    if (d === 'vacuum' || d === 'select') return true
    return d === 'sensor' && !isUnavailable(e) && (deviceClass(e) === 'power' || !Number.isFinite(Number(e.state)))
  })

/**
 * Whether a heating, cooling or pumping device works at the moment: its power sensor if one is bound, else what the climate
 * device says it does (hvac_action; a thermostat that is on but idle does not work), else whether anything bound to it is on.
 */
export function isWorking(all: HassEntity[]) {
  const power = all.find((e) => domainOf(e.entity_id) === 'sensor' && deviceClass(e) === 'power')
  if (power) return isRunning(power)
  const action = all.map((e) => e.attributes.hvac_action ?? e.attributes.action).find((a) => typeof a === 'string')
  return action ? !['idle', 'off'].includes(action as string) : all.some(isRunning)
}

/** Light intensity 0-1 (0 when off). 1 when on without brightness info. */
export function lightLevel(e?: HassEntity) {
  if (!isActive(e)) return 0
  const b = num(e!.attributes.brightness)
  return b == null ? 1 : Math.max(0.12, b / 255)
}

function hex(r: number, g: number, b: number) {
  const c = (v: number) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')
  return `#${c(r)}${c(g)}${c(b)}`
}

/**
 * White light from candle to daylight as somebody in the room sees it: the eye gets used to the light of lamps, so 2700 K is
 * a soft warm white and not the orange that a camera set to daylight would show.
 */
const WHITES: [kelvin: number, r: number, g: number, b: number][] = [
  [1800, 255, 184, 104],
  [2200, 255, 199, 129],
  [2700, 255, 214, 158],
  [3500, 255, 228, 191],
  [4500, 255, 241, 221],
  [6500, 255, 255, 255],
  [9000, 220, 232, 255],
]
export function kelvinToHex(k: number) {
  const i = WHITES.findIndex(([at]) => at >= k)
  if (i <= 0) return hex(...(WHITES[i ? WHITES.length - 1 : 0].slice(1) as [number, number, number]))
  const [a, b] = [WHITES[i - 1], WHITES[i]]
  const t = (k - a[0]) / (b[0] - a[0])
  return hex(a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t)
}

const WARM = '#ffd29a'

/** Visible color of the light. */
export function lightColor(e?: HassEntity) {
  if (!e) return WARM
  const rgb = e.attributes.rgb_color
  if (Array.isArray(rgb) && rgb.length >= 3 && e.attributes.color_mode !== 'color_temp') return hex(Number(rgb[0]), Number(rgb[1]), Number(rgb[2]))
  const k = num(e.attributes.color_temp_kelvin)
  if (k) return kelvinToHex(k)
  return WARM
}

const LABELS: Record<string, Record<string, string>> = {
  media_player: { off: t('Off'), on: t('On'), playing: t('Playing'), paused: t('Paused'), idle: t('Idle'), standby: t('Standby'), buffering: t('Buffering') },
  climate: { off: t('Off'), heat: t('Heat'), cool: t('Cool'), heat_cool: t('Auto'), auto: t('Auto'), dry: t('Dry'), fan_only: t('Fan') },
  cover: { open: t('Open'), closed: t('Closed'), opening: t('Opening'), closing: t('Closing') },
  lock: { locked: t('Locked'), unlocked: t('Unlocked'), jammed: t('Jammed'), locking: t('Locking'), unlocking: t('Unlocking'), open: t('Open') },
  alarm_control_panel: {
    disarmed: t('Disarmed'),
    armed_away: t('Armed away'),
    armed_home: t('Armed home'),
    armed_night: t('Armed night'),
    armed_vacation: t('Armed vacation'),
    armed_custom_bypass: t('Armed custom'),
    arming: t('Arming'),
    pending: t('Pending'),
    triggered: t('Alarm triggered'),
  },
  vacuum: { cleaning: t('Cleaning'), docked: t('Docked'), returning: t('Returning to dock'), idle: t('Idle'), paused: t('Paused'), error: t('Error') },
  timer: { active: t('Running'), idle: t('Ready'), paused: t('Paused') },
  lawn_mower: { mowing: t('Mowing'), docked: t('Docked'), returning: t('Returning to dock'), paused: t('Paused'), error: t('Error') },
  valve: { open: t('Open'), closed: t('Closed'), opening: t('Opening'), closing: t('Closing') },
  water_heater: { off: t('Off'), eco: t('Eco'), electric: t('Electric'), gas: t('Gas'), heat_pump: t('Heat pump'), high_demand: t('High demand'), performance: t('Performance') },
  camera: { idle: t('Idle'), recording: t('Recording'), streaming: t('Live') },
  assist_satellite: { idle: t('Idle'), listening: t('Listening'), processing: t('Processing'), responding: t('Responding') },
  device_tracker: { home: t('At home'), not_home: t('Away') },
  person: { home: t('At home'), not_home: t('Away') },
  update: { on: t('Update available'), off: t('Up to date') },
  calendar: { on: t('Event now'), off: t('No event') },
  plant: { ok: t('Healthy'), problem: t('Needs care') },
}

const OPEN_CLOSED: [string, string] = [t('Open'), t('Closed')]
const ON_OFF: [string, string] = [t('On'), t('Off')]
const BINARY: Record<string, [string, string]> = {
  door: OPEN_CLOSED,
  garage_door: OPEN_CLOSED,
  opening: OPEN_CLOSED,
  window: OPEN_CLOSED,
  motion: [t('Motion detected'), t('No motion')],
  occupancy: [t('Occupied'), t('Unoccupied')],
  presence: [t('Occupied'), t('Unoccupied')],
  vibration: [t('Vibration detected'), t('No vibration')],
  smoke: [t('Smoke detected'), t('All clear')],
  gas: [t('Gas detected'), t('All clear')],
  carbon_monoxide: [t('CO detected'), t('All clear')],
  moisture: [t('Water detected'), t('No water')],
  connectivity: [t('Connected'), t('Disconnected')],
  battery_charging: [t('Charging'), t('Not charging')],
  plug: [t('Plugged in'), t('Unplugged')],
  problem: [t('Problem detected'), t('No problem')],
  safety: [t('Unsafe'), t('Safe')],
  tamper: [t('Tampered'), t('Intact')],
  light: [t('Light detected'), t('No light')],
  power: [t('Powered'), t('No power')],
  sound: [t('Sound detected'), t('No sound')],
  running: [t('Running'), t('Stopped')],
}

/** Buttons, scenes, events and some sensors have a moment as their state: how long ago it was, or when it will be */
function momentLabel(iso: string) {
  const at = new Date(iso)
  const ahead = at.getTime() - Date.now()
  if (ahead <= 0) return relativeTime(iso)
  const near = at.toDateString() === new Date().toDateString()
  return at.toLocaleString(currentLang(), near ? { hour: 'numeric', minute: '2-digit' } : ahead < 6 * 86_400_000 ? { weekday: 'short', hour: 'numeric', minute: '2-digit' } : { day: 'numeric', month: 'short' })
}

/** A day, a time of day or both, set by hand (ha/helpers.ts) */
function setMomentLabel(e: HassEntity) {
  const { date, time } = momentOf(e)
  if (!date && !time) return wordOf(e)
  const at = new Date(`${date || '2000-01-01'}T${time || '00:00'}`)
  return at.toLocaleString(currentLang(), {
    ...(date ? ({ weekday: 'short', day: 'numeric', month: 'short' } as const) : {}),
    ...(date && at.getFullYear() !== new Date().getFullYear() ? ({ year: 'numeric' } as const) : {}),
    ...(time ? ({ hour: 'numeric', minute: '2-digit' } as const) : {}),
  })
}

/** State shown to the user, in the current language */
export function stateLabel(e?: HassEntity) {
  if (!e) return t('Not connected')
  if (e.state === 'unavailable') return t('Unavailable')
  if (e.state === 'unknown') return isUnavailable(e) ? t('Unknown') : t('Has not run yet')
  const d = domainOf(e.entity_id)
  if (['input_datetime', 'datetime', 'date', 'time'].includes(d)) return setMomentLabel(e)
  if (/^\d{4}-\d\d-\d\dT\d/.test(e.state)) return momentLabel(e.state)
  if (['number', 'input_number', 'counter'].includes(d) && num(e.state) != null) {
    const { digits, unit } = rangeOf(e)
    return `${formatNumber(num(e.state), digits)}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`
  }
  // A schedule says until when it stays as it is
  if (d === 'schedule' && typeof e.attributes.next_event === 'string') {
    const time = momentLabel(e.attributes.next_event)
    return e.state === 'on' ? t('On until {time}', { time }) : t('Off until {time}', { time })
  }
  if (d === 'sensor') {
    const unit = typeof e.attributes.unit_of_measurement === 'string' ? e.attributes.unit_of_measurement : ''
    const n = num(e.state)
    return n == null ? wordOf(e) : `${formatNumber(n, 1)}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`
  }
  if (d === 'binary_sensor') {
    const pair = BINARY[String(e.attributes.device_class)] ?? ON_OFF
    return haWord(e) ?? (e.state === 'on' ? pair[0] : pair[1])
  }
  // A to-do list's state is the number of open items
  if (d === 'todo') {
    const n = num(e.state)
    if (n != null) return tn(n, '{count} open item', '{count} open items')
  }
  return LABELS[d]?.[e.state] ?? (e.state === 'on' ? ON_OFF[0] : e.state === 'off' ? ON_OFF[1] : wordOf(e))
}

/** Like "3 min ago" */
export function relativeTime(iso?: string) {
  if (!iso) return ''
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 45) return t('just now')
  if (s < 3600) return tn(Math.round(s / 60), '{count} min ago', '{count} min ago')
  if (s < 86400) return tn(Math.round(s / 3600), '{count} h ago', '{count} h ago')
  return tn(Math.round(s / 86400), '{count} day ago', '{count} days ago')
}

export function colorModes(e?: HassEntity): string[] {
  const m = e?.attributes.supported_color_modes
  return Array.isArray(m) ? (m as string[]) : []
}

export const supportsBrightness = (e?: HassEntity) => colorModes(e).some((m) => m !== 'onoff')
export const supportsColor = (e?: HassEntity) => colorModes(e).some((m) => ['rgb', 'rgbw', 'rgbww', 'hs', 'xy'].includes(m))
export const supportsColorTemp = (e?: HassEntity) => colorModes(e).includes('color_temp')

/* ---------- role: what an entity means on an item (read from Home Assistant, the user does not classify it) ---------- */

const DC_LABEL: Record<string, string> = {
  temperature: t('Temperature'),
  humidity: t('Humidity'),
  power: t('Power'),
  energy: t('Energy'),
  battery: t('Battery'),
  illuminance: t('Light level'),
  carbon_dioxide: 'CO₂',
  pm25: 'PM2.5',
  voltage: t('Voltage'),
  current: t('Electric current'),
  pressure: t('Pressure'),
  door: t('Door'),
  window: t('Window'),
  opening: t('Contact'),
  garage_door: t('Garage door'),
  motion: t('Motion'),
  occupancy: t('Occupancy'),
  presence: t('Presence'),
  vibration: t('Vibration'),
  moisture: t('Water leak'),
  smoke: t('Smoke'),
  gas: t('Gas'),
  plug: t('Plug'),
  connectivity: t('Connectivity'),
  conductivity: t('Soil nutrients'),
  doorbell: t('Doorbell'),
  timestamp: t('Time'),
}

const DOMAIN_LABEL: Record<string, string> = {
  light: t('Light'),
  switch: t('Switch'),
  climate: t('Climate'),
  media_player: t('Media'),
  cover: t('Cover'),
  lock: t('Lock'),
  fan: t('Fan'),
  humidifier: t('Humidifier'),
  vacuum: t('Vacuum'),
  camera: t('Camera'),
  alarm_control_panel: t('Alarm'),
  sensor: t('Sensor'),
  binary_sensor: t('Sensor'),
  input_boolean: t('Helper'),
  input_select: t('Selection'),
  input_number: t('Number'),
  input_text: t('Text'),
  text: t('Text'),
  counter: t('Counter'),
  schedule: t('Schedule'),
  date: t('Date'),
  time: t('Time'),
  datetime: t('Date and time'),
  group: t('Group'),
  button: t('Button'),
  input_button: t('Button'),
  scene: t('Scene'),
  script: t('Script'),
  automation: t('Automation'),
  number: t('Number'),
  select: t('Selection'),
  person: t('Person'),
  device_tracker: t('Location'),
  assist_satellite: t('Voice assistant'),
  update: t('Update'),
  todo: t('To-do list'),
  calendar: t('Calendar'),
  image: t('Image'),
  weather: t('Weather'),
  remote: t('Remote'),
  siren: t('Siren'),
  valve: t('Valve'),
  water_heater: t('Water heater'),
  plant: t('Plant'),
  lawn_mower: t('Lawn mower'),
  event: t('Last event'),
  timer: t('Timer'),
}

/** Name of the entity's kind: the device_class first (Temperature, Humidity, Power...), else the domain */
export function roleLabel(e?: HassEntity) {
  if (!e) return ''
  const dc = String(e.attributes.device_class ?? '')
  // A binary sensor of this class reports water where none should be, a sensor how wet the soil is
  if (dc === 'moisture' && domainOf(e.entity_id) === 'sensor') return t('Soil moisture')
  const d = domainOf(e.entity_id)
  if (d === 'input_datetime') return e.attributes.has_date === false ? t('Time') : e.attributes.has_time === false ? t('Date') : t('Date and time')
  return DC_LABEL[dc] ?? DOMAIN_LABEL[d] ?? d
}

/** Is it a read-only value (sensor, binary sensor, weather, person...)? */
export function isReading(e?: HassEntity) {
  if (!e) return false
  return ['sensor', 'binary_sensor', 'weather', 'person', 'device_tracker', 'sun', 'number', 'select', 'input_number', 'input_select', 'input_text', 'text', 'date', 'time', 'datetime', 'input_datetime', 'counter', 'schedule', 'update', 'event', 'assist_satellite', 'todo', 'calendar', 'image', 'plant'].includes(domainOf(e.entity_id))
}

export const deviceClass = (e?: HassEntity) => String(e?.attributes.device_class ?? '')
