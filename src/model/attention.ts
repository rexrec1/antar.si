import { deviceClass, domainOf, isActive, isUnavailable, num } from '@/ha/derive'
import { ofClass, ofDomain } from '@/ha/states'
import type { Entities, HassEntity } from '@/ha/types'
import { bindingsOf } from './bindings'
import { CATALOG } from './catalog'
import { isOutdoor, ownsItem } from './geometry'
import { PLANT_KINDS, thirstOf } from './plants'
import type { Item, ItemKind, Level, Room } from './types'

/*
 * What needs a look in the home right now, worked out from the states: water where none should be, smoke and gas, a jammed
 * lock, batteries that run out, a window open while the room is being heated or cooled, a garage door left open, a plant
 * that wants water, a robot that is stuck, devices that do not answer. Shown by ui/Attention.tsx and on the clock.
 */

export type AlertKind = 'leak' | 'smoke' | 'gas' | 'co' | 'safety' | 'tamper' | 'jammed' | 'stuck' | 'problem' | 'battery' | 'heating' | 'cooling' | 'open' | 'thirsty' | 'update' | 'offline' | 'done' | 'waste' | 'visitor'
/** danger: act now; warn: soon; note: nothing is wrong, but something waits for you; info: good to know (not counted on the chip) */
export type AlertLevel = 'danger' | 'warn' | 'note' | 'info'

export interface HomeAlert {
  /** Stays the same while the cause lasts */
  id: string
  kind: AlertKind
  level: AlertLevel
  entity: HassEntity
  /** The item it is bound to, when it is in the plan */
  item?: Item
  room?: Room
  level3d?: Level
  /** When it began, if not with the state of the entity */
  at?: number
  /** Who rang while nobody was there: the newest of them (ui/visitors.ts), a small picture, and how many there were */
  visit?: string
  picture?: string
  count?: number
}

/** A battery under this wants a new one or a charge (%) */
export const LOW_BATTERY = 15
/** A door to the outside open for longer than this is forgotten; a window next to a running heater sooner (ms) */
const LEFT_OPEN = 45 * 60_000
const WHILE_HEATING = 10 * 60_000

const DANGER: Record<string, AlertKind> = { moisture: 'leak', smoke: 'smoke', gas: 'gas', carbon_monoxide: 'co', safety: 'safety', tamper: 'tamper' }
const OUTER: ItemKind[] = ['garageDoor', 'gate', 'drivewayGate', 'door']
const OPEN_CLASS = ['door', 'window', 'opening', 'garage_door', 'garage', 'gate']

const ORDER: AlertLevel[] = ['danger', 'warn', 'note', 'info']

/** Since when an entity has its state */
export const sinceOf = (e: HassEntity) => Date.parse(e.last_changed ?? '') || Date.now()

/** What an entity's own state says is wrong: water, smoke, a jammed lock, an empty battery... null when nothing is */
export function troubleOf(e: HassEntity): { kind: AlertKind; level: AlertLevel } | null {
  const d = domainOf(e.entity_id)
  const dc = deviceClass(e)
  if (d === 'binary_sensor') {
    if (e.state !== 'on') return null
    if (DANGER[dc]) return { kind: DANGER[dc], level: dc === 'tamper' ? 'warn' : 'danger' }
    return dc === 'battery' || dc === 'problem' ? { kind: dc, level: 'warn' } : null
  }
  if (d === 'sensor') {
    const n = dc === 'battery' && String(e.attributes.unit_of_measurement ?? '%') === '%' ? num(e.state) : null
    return n != null && n <= LOW_BATTERY ? { kind: 'battery', level: 'warn' } : null
  }
  if (d === 'lock') return e.state === 'jammed' ? { kind: 'jammed', level: 'danger' } : null
  if (d === 'vacuum' || d === 'lawn_mower') return e.state === 'error' ? { kind: 'stuck', level: 'warn' } : null
  return null
}

interface AlertPlace {
  item: Item
  level3d: Level
  room?: Room
}
const known = new WeakMap<Level[], { places: Map<string, AlertPlace>; climates: Map<string, string[]>; plants: Item[] }>()
/** What stands in the plan, kept until the plan changes: where each bound entity is, the climate entities of each room (id), the plants */
function planOf(levels: Level[]) {
  const had = known.get(levels)
  if (had) return had
  const places = new Map<string, AlertPlace>()
  const climates = new Map<string, string[]>()
  const plants: Item[] = []
  for (const level3d of levels) {
    const roomOf = (it: Item) => level3d.rooms.find((r) => ownsItem(r, it, level3d.rooms))
    for (const item of level3d.items) {
      const ids = bindingsOf(item)
      if (!ids.length) continue
      const room = roomOf(item)
      for (const id of ids) if (!places.has(id)) places.set(id, { item, level3d, room })
      const climate = ids.filter((id) => domainOf(id) === 'climate')
      if (climate.length && room) climates.set(room.id, [...climate, ...(climates.get(room.id) ?? [])])
      if (PLANT_KINDS.includes(item.kind)) plants.push(item)
    }
  }
  const plan = { places, climates, plants }
  known.set(levels, plan)
  return plan
}

/** Everything whose own state can say that something is wrong (troubleOf), what may stand open, and updates */
export const alertStates = (entities: Entities) => [ofDomain(entities, 'binary_sensor'), ofClass(entities, 'sensor', 'battery'), ...['lock', 'vacuum', 'lawn_mower', 'cover', 'update'].map((d) => ofDomain(entities, d))]

/** carried: phones and watches (model/deviceParts.ts), whose batteries are no matter of the home */
export function attentionOf(levels: Level[], entities: Entities, now = Date.now(), carried: (id: string) => boolean = () => false): HomeAlert[] {
  const out: HomeAlert[] = []
  const { places, climates, plants } = planOf(levels)
  const add = (kind: AlertKind, level: AlertLevel, entity: HassEntity) => out.push({ id: `${kind}:${entity.entity_id}`, kind, level, entity, ...places.get(entity.entity_id) })

  const open: HassEntity[] = []
  for (const list of alertStates(entities))
    for (const e of list) {
      const d = domainOf(e.entity_id)
      if (carried(e.entity_id)) continue
      const trouble = troubleOf(e)
      if (trouble) add(trouble.kind, trouble.level, e)
      else if ((d === 'cover' || d === 'binary_sensor') && OPEN_CLASS.includes(deviceClass(e)) && isActive(e)) open.push(e)
      else if (d === 'update' && e.state === 'on' && !e.attributes.skipped_version) add('update', 'info', e)
    }

  for (const e of open) {
    const place = places.get(e.entity_id)
    const age = now - sinceOf(e)
    const climate = place?.room && !isOutdoor(place.room) ? climates.get(place.room.id)?.map((id) => entities[id]).find(Boolean) : undefined
    const action = String(climate?.attributes.hvac_action ?? '')
    const doing = climate ? (action ? (action === 'heating' ? 'heating' : action === 'cooling' ? 'cooling' : null) : climate.state === 'heat' ? 'heating' : climate.state === 'cool' ? 'cooling' : null) : null
    if (doing && age > WHILE_HEATING) add(doing, 'warn', e)
    // Windows may stay open all day; a garage, a gate or a door does so by mistake
    else if (age > LEFT_OPEN && (place ? OUTER.includes(place.item.kind) : ['garage_door', 'garage', 'gate'].includes(deviceClass(e)))) add('open', 'warn', e)
  }

  // Plants: one alert for a pot, whatever sensors stand in it
  for (const item of plants) {
    const own = bindingsOf(item).map((id) => entities[id]).filter((e): e is HassEntity => Boolean(e))
    if (own.length && thirstOf(own)?.thirsty) add('thirsty', 'warn', own[0])
  }
  // Devices of the plan that Home Assistant cannot reach
  for (const [id] of places) {
    const e = entities[id]
    if (e && e.state === 'unavailable') add('offline', 'info', e)
  }
  return out.sort(byWeight)
}

/** What matters most first, then the newest */
export const byWeight = (a: HomeAlert, b: HomeAlert) => ORDER.indexOf(a.level) - ORDER.indexOf(b.level) || (b.at ?? sinceOf(b.entity)) - (a.at ?? sinceOf(a.entity))

/** Name of the thing an alert is about: the user's name of the item, else the kind when the entity is the item itself */
export const alertItemName = (a: HomeAlert) => (a.item ? (a.item.name ?? CATALOG[a.item.kind].label) : null)

/** Percent of a battery alert, when known */
export const batteryPercent = (e: HassEntity) => (isUnavailable(e) ? null : num(e.state))
