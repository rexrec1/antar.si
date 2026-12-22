import { demoAnswer, demoEvent, type DemoTodo, demoTodos } from './demoAnswers'
import { DEMO_STEPS, demoValue, runsSteps } from './demoHelpers'
import { demoNeighbor, demoTitle } from './demoMedia'
import { spanClock, spanOf, timerNow } from './timerTime'
import type { Entities, HaMessage, HaSnapshot, HaSource, HassEntity } from './types'

/*
 * Demo source: starts with the states of the snapshot, applies service calls locally the way HA would and now and then
 * triggers sensors so the scene looks alive. It never touches a real home.
 */

type Data = Record<string, unknown>

const ON_OFF_DOMAINS = ['light', 'switch', 'fan', 'humidifier', 'input_boolean']
/** So long a speaker says a message */
const SPEECH_MS = 5000

function ids(data: Data): string[] {
  const v = data.entity_id
  return Array.isArray(v) ? (v as string[]) : typeof v === 'string' ? [v] : []
}

/*
 * Entities of the sample homes (demo/demoHomes.ts, the American house): present in the demo source only while that home is
 * open, so they do not crowd the "not connected devices" list and the counters of other homes. They come first in the list:
 * the first alarm and the first weather are the sample home's. The live source never sees them.
 */
let extras: HassEntity[] = []
let extraSet = new Set<string>()
const extraHooks = new Set<() => void>()

/** Puts the sample home's entities into the demo source or removes them (empty list); existing ones keep their state. */
export function setDemoExtras(list: HassEntity[]) {
  extras = list
  extraSet = new Set(list.map((e) => e.entity_id))
  extraHooks.forEach((fn) => fn())
}

/** Whether the sample home's entities are present (for the local simulation layer on a live connection; ha/store.ts) */
export const hasDemoExtras = () => extras.length > 0
/** Whether the entity belongs to the sample home */
export const isDemoExtra = (id: string) => extraSet.has(id)
/** Whether it is a thing of the open home: while the sample home is open only its own, never those of the connected Home Assistant */
export const isOfThisHome = (id: string) => !hasDemoExtras() || isDemoExtra(id)
/** Another object whenever isOfThisHome answers differently (a part of ha/states.ts > keep) */
export const homeMark = () => extraSet

/** Notifies when the sample home's entities change (ha/store.ts); returns an unsubscribe function */
export function onDemoExtras(fn: () => void) {
  extraHooks.add(fn)
  return () => {
    extraHooks.delete(fn)
  }
}

export function createDemoSource(snapshot: HaSnapshot): HaSource {
  let entities: Entities = Object.fromEntries(
    snapshot.entities.map(({ entity_id, state, attributes, last_changed }) => [entity_id, { entity_id, state, attributes, last_changed }]),
  )
  const listeners = new Set<(e: Entities) => void>()
  const emit = () => listeners.forEach((l) => l(entities))
  // Sample home entities first (they keep their state), then the others; entities dropped from the list are removed
  let extraIds = new Set<string>()
  const applyExtras = () => {
    const next: Entities = {}
    for (const e of extras) next[e.entity_id] = entities[e.entity_id] ?? { ...e }
    for (const [id, e] of Object.entries(entities)) if (!extraIds.has(id) && !(id in next)) next[id] = e
    extraIds = new Set(extras.map((e) => e.entity_id))
    entities = next
  }
  applyExtras()
  const onExtras = () => {
    applyExtras()
    emit()
  }
  extraHooks.add(onExtras)

  const patch = (id: string, state?: string, attrs?: Data) => {
    const prev = entities[id]
    if (!prev) return
    const next: HassEntity = {
      ...prev,
      state: state ?? prev.state,
      attributes: { ...prev.attributes, ...(attrs ?? {}) },
      last_changed: state && state !== prev.state ? new Date().toISOString() : prev.last_changed,
    }
    entities = { ...entities, [id]: next }
  }

  /** Items of the to-do lists (ui/Agenda.tsx) */
  const lists = new Map<string, DemoTodo[]>()
  const todos = (id: string) => {
    let list = lists.get(id)
    if (!list) lists.set(id, (list = demoTodos()))
    return list
  }
  const applyTodo = (id: string, service: string, data: Data) => {
    const list = todos(id)
    const is = (x: DemoTodo) => (Array.isArray(data.item) ? data.item : [data.item]).some((i) => i === x.uid || i === x.summary)
    const next =
      service === 'add_item'
        ? [...list, { uid: `${Date.now()}`, summary: String(data.item), status: 'needs_action' as const }]
        : service === 'remove_item'
          ? list.filter((x) => !is(x))
          : service === 'remove_completed_items'
            ? list.filter((x) => x.status !== 'completed')
            : list.map((x) => (is(x) ? { ...x, summary: String(data.rename ?? x.summary), status: (data.status ?? x.status) as DemoTodo['status'] } : x))
    lists.set(id, next)
    patch(id, String(next.filter((x) => x.status === 'needs_action').length))
  }

  /** Timers count here as they would in Home Assistant */
  const bells = new Map<string, ReturnType<typeof setTimeout>>()
  const applyTimer = (id: string, service: string, data: Data) => {
    const x = timerNow(entities[id])
    clearTimeout(bells.get(id))
    if (service === 'start') {
      const ms = spanOf(data.duration) ?? (x.state === 'idle' ? x.whole : x.left)
      patch(id, 'active', { finishes_at: new Date(Date.now() + ms).toISOString(), remaining: spanClock(ms), ...(data.duration ? { duration: data.duration } : {}) })
      bells.set(
        id,
        setTimeout(() => {
          patch(id, 'idle')
          emit()
        }, ms),
      )
    } else if (service === 'pause' && x.state === 'active') patch(id, 'paused', { finishes_at: null, remaining: spanClock(x.left) })
    else if (service === 'cancel' || service === 'finish') patch(id, 'idle', { finishes_at: null, remaining: null })
  }

  /** A spoken message: the speaker says it and goes on with what it did before */
  const before = new Map<string, HassEntity>()
  const speak = (id: string, message: string) => {
    const e = entities[id]
    if (!e) return
    const plays = id.startsWith('media_player.')
    if (!before.has(id)) {
      before.set(id, e)
      timers.push(
        setTimeout(() => {
          before.delete(id)
          patch(id, e.state, plays ? { media_title: e.attributes.media_title, media_artist: e.attributes.media_artist } : undefined)
          emit()
        }, SPEECH_MS),
      )
    }
    patch(id, plays ? 'playing' : 'responding', plays ? { media_title: message, media_artist: null } : undefined)
  }

  /** A machine on a plug: its power meter and its state in words follow the plug */
  const drawn = new Map<string, string>()
  const follow = (id: string) => {
    if (!id.startsWith('switch.')) return
    const name = id.slice('switch.'.length)
    const on = entities[id]?.state === 'on'
    const meter = entities[`sensor.${name}_power`]
    if (meter) {
      if (Number(meter.state) > 8) drawn.set(id, meter.state)
      patch(meter.entity_id, on ? (drawn.get(id) ?? '340') : '0')
    }
    patch(`sensor.${name}_state`, on ? 'run' : 'off')
  }

  const apply = (domain: string, service: string, data: Data) => {
    carryOut(domain, service, data)
    emit()
  }
  const carryOut = (domain: string, service: string, data: Data) => {
    for (const id of domain === 'todo' ? ids(data) : []) if (entities[id]) applyTodo(id, service, data)
    for (const id of domain === 'todo' ? [] : ids(data)) {
      const e = entities[id]
      if (!e) continue
      const d = id.split('.')[0]
      if (service === 'announce' || service === 'speak') {
        const speakers = d === 'tts' ? ids({ entity_id: data.media_player_entity_id }) : [id]
        speakers.forEach((x) => speak(x, String(data.message)))
        continue
      }
      if (runsSteps(d, service)) {
        for (const [target, command, more] of DEMO_STEPS[id] ?? []) carryOut(target.split('.')[0], command, { entity_id: target, ...more })
        const now = new Date().toISOString()
        if (d === 'automation' || d === 'script') patch(id, undefined, { last_triggered: now })
        else patch(id, now)
        continue
      }
      const value = demoValue(e, service, data)
      if (service === 'toggle') {
        if (d === 'media_player') patch(id, e.state === 'off' ? 'on' : 'off')
        else if (d === 'cover' || d === 'valve') patch(id, e.state === 'open' ? 'closed' : 'open', { current_position: e.state === 'open' ? 0 : 100 })
        else patch(id, e.state === 'on' ? 'off' : 'on')
      } else if (service === 'turn_on') {
        const attrs: Data = {}
        if (typeof data.brightness_pct === 'number') attrs.brightness = Math.round((data.brightness_pct as number) * 2.55)
        else if (d === 'light' && e.attributes.brightness == null) attrs.brightness = 255
        if (Array.isArray(data.rgb_color)) Object.assign(attrs, { rgb_color: data.rgb_color, color_mode: 'rgb' })
        if (typeof data.color_temp_kelvin === 'number') Object.assign(attrs, { color_temp_kelvin: data.color_temp_kelvin, color_mode: 'color_temp', rgb_color: null })
        // A color picked by hand ends the running effect
        if (e.attributes.effect_list) attrs.effect = data.effect ?? (attrs.color_mode ? null : (e.attributes.effect ?? null))
        // A water heater turned on switches to its operating mode (eco); everything else to "on"
        patch(id, d === 'water_heater' ? 'eco' : 'on', attrs)
      } else if (service === 'turn_off') {
        patch(id, 'off')
      } else if (domain === 'media_player' && service === 'media_play_pause') {
        patch(id, e.state === 'playing' ? 'paused' : 'playing', e.attributes.volume_level == null ? { volume_level: 0.4 } : undefined)
      } else if (domain === 'media_player' && service === 'media_play') {
        patch(id, 'playing')
      } else if (domain === 'media_player' && service === 'volume_set') {
        patch(id, undefined, { volume_level: Number(data.volume_level) })
      } else if (domain === 'media_player' && (service === 'volume_up' || service === 'volume_down')) {
        const v = Number(e.attributes.volume_level ?? 0.4) + (service === 'volume_up' ? 0.05 : -0.05)
        patch(id, undefined, e.attributes.volume_level == null ? {} : { volume_level: Math.round(Math.min(1, Math.max(0, v)) * 100) / 100 })
      } else if (domain === 'media_player' && ['play_media', 'media_next_track', 'media_previous_track'].includes(service)) {
        const what = service === 'play_media' ? demoTitle(String(data.media_content_id)) : demoNeighbor(e.attributes.media_title, service === 'media_next_track' ? 1 : -1)
        patch(id, 'playing', { media_title: what?.title ?? String(data.media_content_id), media_artist: null, app_name: null, entity_picture: what?.thumbnail ?? null, media_position: null, media_duration: null })
      } else if (domain === 'media_player' && (service === 'join' || service === 'unjoin')) {
        const group = (x: string) => (entities[x]?.attributes.group_members as string[] | undefined) ?? [x]
        const members = [...new Set([...group(id), ...(service === 'join' ? ((data.group_members as string[]) ?? []) : [])])].filter((x) => service === 'join' || x !== id)
        const { media_title, media_artist, entity_picture } = e.attributes
        for (const x of members) patch(x, service === 'join' ? e.state : undefined, { group_members: members.length > 1 ? members : null, ...(service === 'join' ? { media_title, media_artist, entity_picture } : {}) })
        if (service === 'unjoin') patch(id, 'idle', { group_members: null })
      } else if (domain === 'media_player' && service === 'media_seek') {
        patch(id, undefined, { media_position: Number(data.seek_position), media_position_updated_at: new Date().toISOString() })
      } else if (domain === 'climate' && service === 'set_hvac_mode') {
        const mode = String(data.hvac_mode)
        patch(id, mode, { hvac_action: mode === 'off' ? 'off' : mode === 'cool' ? 'cooling' : 'heating' })
      } else if (domain === 'climate' && service === 'set_temperature') {
        if (data.target_temp_low != null) patch(id, undefined, { target_temp_low: data.target_temp_low, target_temp_high: data.target_temp_high })
        else {
          // When heating, it heats if the target is above the room temperature, else idles (demo)
          const cur = Number(e.attributes.current_temperature)
          const t = Number(data.temperature)
          const act = e.state === 'heat' ? (t > cur ? 'heating' : 'idle') : e.state === 'cool' ? (t < cur ? 'cooling' : 'idle') : e.attributes.hvac_action
          patch(id, undefined, { temperature: t, hvac_action: act })
        }
      } else if (domain === 'climate' && (service === 'set_fan_mode' || service === 'set_swing_mode' || service === 'set_preset_mode')) {
        const key = service.replace('set_', '')
        patch(id, undefined, { [key]: data[key] })
      } else if (domain === 'cover') {
        if (service === 'open_cover') patch(id, 'open', { current_position: 100 })
        if (service === 'close_cover') patch(id, 'closed', { current_position: 0 })
        if (service === 'set_cover_position') {
          const p = Number(data.position)
          patch(id, p > 0 ? 'open' : 'closed', { current_position: p })
        }
        if (service === 'set_cover_tilt_position') patch(id, undefined, { current_tilt_position: Number(data.tilt_position) })
      } else if (domain === 'lock') {
        patch(id, service === 'lock' ? 'locked' : service === 'open' ? 'open' : 'unlocked')
      } else if (domain === 'alarm_control_panel') {
        const map: Record<string, string> = { alarm_arm_away: 'armed_away', alarm_arm_home: 'armed_home', alarm_arm_night: 'armed_night', alarm_arm_vacation: 'armed_vacation', alarm_arm_custom_bypass: 'armed_custom_bypass', alarm_disarm: 'disarmed', alarm_trigger: 'triggered' }
        if (map[service]) patch(id, map[service])
      } else if (domain === 'vacuum') {
        const map: Record<string, string> = { start: 'cleaning', clean_area: 'cleaning', pause: 'paused', return_to_base: 'docked', stop: 'idle' }
        if (map[service]) patch(id, map[service])
        // One room is soon done
        if (service === 'clean_area') timers.push(setTimeout(() => entities[id]?.state === 'cleaning' && (patch(id, 'docked'), emit()), 180_000))
        if (service === 'set_fan_speed') patch(id, undefined, { fan_speed: data.fan_speed })
      } else if (domain === 'humidifier' && service === 'set_mode') {
        patch(id, undefined, { mode: data.mode })
      } else if (domain === 'fan' && service === 'set_percentage') {
        patch(id, Number(data.percentage) > 0 ? 'on' : 'off', { percentage: data.percentage })
      } else if (domain === 'fan' && service === 'oscillate') {
        patch(id, undefined, { oscillating: Boolean(data.oscillating) })
      } else if (domain === 'fan' && service === 'set_direction') {
        patch(id, undefined, { direction: data.direction })
      } else if (domain === 'fan' && service === 'set_preset_mode') {
        patch(id, 'on', { preset_mode: data.preset_mode })
      } else if (domain === 'humidifier' && service === 'set_humidity') {
        patch(id, undefined, { humidity: Number(data.humidity) })
      } else if (domain === 'lawn_mower') {
        const map: Record<string, string> = { start_mowing: 'mowing', pause: 'paused', dock: 'docked' }
        if (map[service]) patch(id, map[service])
      } else if (domain === 'timer') {
        applyTimer(id, service, data)
      } else if (domain === 'valve') {
        if (service === 'open_valve') patch(id, 'open', { current_position: 100 })
        if (service === 'close_valve') patch(id, 'closed', { current_position: 0 })
        if (service === 'set_valve_position') patch(id, Number(data.position) > 0 ? 'open' : 'closed', { current_position: Number(data.position) })
      } else if (domain === 'water_heater') {
        if (service === 'set_temperature') patch(id, undefined, { temperature: Number(data.temperature) })
        if (service === 'set_operation_mode') patch(id, String(data.operation_mode))
      } else if (domain === 'media_player' && (service === 'media_next_track' || service === 'media_previous_track')) {
        patch(id, 'playing')
      } else if (domain === 'media_player' && service === 'volume_mute') {
        patch(id, undefined, { is_volume_muted: Boolean(data.is_volume_muted) })
      } else if (domain === 'media_player' && service === 'select_source') {
        patch(id, undefined, { source: data.source })
      } else if (value != null) {
        patch(id, value)
      } else if (service === 'select_option') {
        patch(id, String(data.option))
      } else if (ON_OFF_DOMAINS.includes(d)) {
        // unknown service: ignore
      }
      follow(id)
    }
  }

  // Now and then (about every two minutes) one of the people goes out or comes home; somebody always stays. Not in automated
  // browsers: the tests count the people.
  const comeAndGo = () => {
    if (document.hidden || navigator.webdriver || Math.random() > 0.11) return false
    const people = Object.values(entities).filter((e) => e.entity_id.startsWith('person.'))
    const e = people[Math.floor(Math.random() * people.length)]
    if (!e || (e.state === 'home' && people.filter((p) => p.state === 'home').length < 2)) return false
    patch(e.entity_id, e.state === 'home' ? 'not_home' : 'home')
    emit()
    return true
  }
  // Keep the scene alive: now and then a motion/occupancy or door sensor turns "on" briefly (the sample home's too).
  const timers: ReturnType<typeof setTimeout>[] = []
  const pulse = setInterval(() => {
    if (comeAndGo()) return
    const lively = Object.values(entities).filter((e) => {
      const dc = e.attributes.device_class
      return e.entity_id.startsWith('binary_sensor.') && (dc === 'motion' || dc === 'occupancy' || dc === 'door' || dc === 'opening')
    })
    if (!lively.length || document.hidden) return
    const e = lively[Math.floor(Math.random() * lively.length)]
    if (entities[e.entity_id]?.state === 'unavailable') return
    patch(e.entity_id, 'on')
    emit()
    timers.push(
      setTimeout(() => {
        // Changed meanwhile (a test, someone who set it): it stays as it is
        if (entities[e.entity_id]?.state !== 'on') return
        patch(e.entity_id, 'off')
        emit()
      }, 5000),
    )
  }, 14000)

  return {
    kind: 'demo',
    label: 'Demo',
    subscribe(cb) {
      listeners.add(cb)
      cb(entities)
      return () => listeners.delete(cb)
    },
    async callService(domain, service, data) {
      apply(domain, service, data)
    },
    inject(e) {
      entities = { ...entities, [e.entity_id]: e }
      emit()
    },
    async message<T>(msg: HaMessage) {
      const answer = demoAnswer(msg, entities, todos)
      if (answer === undefined) throw new Error(`Unknown command: ${msg.type}`)
      return answer as T
    },
    async listen<T>(msg: HaMessage, cb: (event: T) => void) {
      const event = demoEvent(msg, entities, hasDemoExtras())
      if (event === undefined) throw new Error(`Unknown command: ${msg.type}`)
      const timer = setTimeout(() => cb(event as T), 0)
      return () => clearTimeout(timer)
    },
    async registry() {
      return {
        areas: snapshot.areas,
        entityArea: Object.fromEntries(snapshot.entities.map((e) => [e.entity_id, e.area_id])),
        skip: [],
        entityModel: Object.fromEntries(snapshot.entities.flatMap((e) => (e.device_model ? [[e.entity_id, e.device_model]] : []))),
      }
    },
    close() {
      clearInterval(pulse)
      timers.forEach(clearTimeout)
      listeners.clear()
      extraHooks.delete(onExtras)
    },
  }
}
