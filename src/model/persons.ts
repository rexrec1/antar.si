import { ofDomain } from '@/ha/states'
import type { Entities, HaRegistry, HassEntity } from '@/ha/types'
import { keyName } from '@/ha/words'
import { currentLang } from '@/i18n'
import { MAX_RESIDENTS, personName, residentsOf } from './residents'
import type { Household, Layout, Level, Resident } from './types'

/*
 * Home Assistant's people (person.*) in the home: everyone Home Assistant knows is added to the household by itself, with
 * their name, shown while they are at home and, when a presence sensor follows them (Bermuda, ESPresense), in the room they
 * are in. Pure helpers for the people plan (scene/People.tsx), the People panel and the Dashboard.
 *
 * Nothing is written to the plan until the user edits the household: the added people are worked out from the entities on
 * every device, so a plan is never changed (or synced) only because it was opened.
 */

/** Lower case, without accents, separators as spaces: "Living room", "living_room" and "LIVING-ROOM" are the same place */
const norm = (s: string) =>
  s
    .toLocaleLowerCase(currentLang())
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\u0131/g, 'i')
    .replace(/[_\-./]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** The person entities, hidden ones left out, in a stable order (their place in the household, and their look, depend on it) */
export const personEntities = (entities: Entities, registry?: HaRegistry | null): HassEntity[] =>
  ofDomain(entities, 'person')
    .filter((e) => !registry?.skip.includes(e.entity_id))
    .sort((a, b) => (a.entity_id < b.entity_id ? -1 : 1))

/** Name of a person: the friendly name, else the readable part of the entity id */
export function nameOfPerson(e: HassEntity) {
  const name = e.attributes.friendly_name
  if (typeof name === 'string' && name.trim()) return name.trim()
  const id = e.entity_id.slice('person.'.length).replace(/_/g, ' ')
  return id.charAt(0).toLocaleUpperCase(currentLang()) + id.slice(1)
}

/** Out of the home: in another zone or simply away. An unknown state (no device tracker) counts as at home. */
export const isAway = (e: HassEntity | undefined) => Boolean(e) && !['home', 'unknown', 'unavailable'].includes(e!.state)

/** The Home Assistant zone they are in while away ("Work"); null when it is none */
export const zoneOf = (e: HassEntity | undefined) => (e && isAway(e) && e.state !== 'not_home' ? e.state : null)

/** A name nobody typed: empty or the default "Person 2" (in the current language or in English) */
const isPlaceholder = (name: string) => {
  const n = name.trim()
  return !n || Array.from({ length: MAX_RESIDENTS }, (_, k) => k + 1).some((k) => n === personName(k) || n === `Person ${k}`)
}

/** The person's whole name or their first name */
const sameName = (e: HassEntity, name: string) => {
  const own = norm(name)
  const full = norm(nameOfPerson(e))
  return Boolean(own) && (own === full || own === full.split(' ')[0])
}

/**
 * The household with Home Assistant's people in it (at most MAX_RESIDENTS). Without a household in the plan it is the
 * people of Home Assistant, else `count` default people (model/residents.ts). With one, its people come first: someone with
 * the same name as a person is that person, a default "Person 2" takes the place of the next one, and the rest are added
 * after them. Persons the user removed (Household.ignored) stay out.
 */
export function householdOf(household: Household | undefined, count: number, persons: HassEntity[]): Resident[] {
  const own = household?.people.slice(0, MAX_RESIDENTS)
  const free = persons.filter((p) => !household?.ignored?.includes(p.entity_id) && !own?.some((r) => r.entity === p.entity_id))
  // The look (woman or man) is not known to Home Assistant: they alternate, and the People panel changes it
  const added = (p: HassEntity, k: number): Resident => ({ id: p.entity_id, name: nameOfPerson(p), gender: k % 2 ? 'male' : 'female', entity: p.entity_id })
  if (!own) return free.length ? free.slice(0, MAX_RESIDENTS).map(added) : residentsOf(null, count)
  const named = own.map((r) => {
    const k = r.entity ? -1 : free.findIndex((p) => sameName(p, r.name))
    return k < 0 ? r : { ...r, entity: free.splice(k, 1)[0].entity_id }
  })
  const filled = named.map((r) => {
    if (r.entity || !free.length || !isPlaceholder(r.name)) return r
    const p = free.shift()!
    return { ...r, name: nameOfPerson(p), entity: p.entity_id }
  })
  return [...filled, ...free.map((p, k) => added(p, filled.length + k))].slice(0, MAX_RESIDENTS)
}

/** Where someone of the household is, as Home Assistant sees them (planPeople reads it; model/people.ts) */
export interface PersonPlace {
  /** Not at home */
  away?: boolean
  /** The room on the open floor a presence sensor sees them in */
  roomId?: string
  /** A presence sensor sees them on another floor */
  elsewhere?: boolean
}

/** The end of an id that says which room something is in: sensor.ana_phone_area (Bermuda), sensor.ana_room (ESPresense) */
const ROOM_SENSOR = /_(area|room|location|lokacija|obmocje|soba|prostor|zone)(_\d+)?$/
const namesRoom = (id: string) => ROOM_SENSOR.test(id) || ROOM_SENSOR.test(`_${keyName(id)}`)

/**
 * Sensors that may name the room a person is in: those on the devices of their trackers (person.* > device_trackers), and
 * those named after the person or their trackers. Which of them do is decided by their state (roomOfPerson).
 */
export function roomSensors(person: HassEntity, entities: Entities, registry?: HaRegistry | null): string[] {
  const list = person.attributes.device_trackers
  const trackers = Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : []
  const devices = new Set(trackers.flatMap((id) => registry?.entityDevice?.[id] ?? []))
  const stems = [person.entity_id.slice('person.'.length), ...trackers.map((id) => id.slice(id.indexOf('.') + 1).replace(/_(ble|bermuda)?_?tracker$/, ''))].filter((s) => s.length > 1)
  const out: string[] = []
  for (const id in entities) {
    if (!id.startsWith('sensor.')) continue
    const device = registry?.entityDevice?.[id]
    if (device && devices.has(device)) out.push(id)
    else if (namesRoom(id) && stems.some((s) => id.startsWith(`sensor.${s}_`))) out.push(id)
  }
  // The clearest name first
  return out.sort((a, b) => Number(namesRoom(b)) - Number(namesRoom(a)))
}

/** The room (and its floor) one of the sensors names, by the room's name or its Home Assistant area; null when none does */
export function roomOfPerson(sensors: string[], entities: Entities, layout: Pick<Layout, 'levels'> | null | undefined, registry?: HaRegistry | null) {
  for (const id of sensors) {
    const state = entities[id]?.state
    if (!state || ['unknown', 'unavailable', 'not_home', 'none'].includes(state)) continue
    const at = norm(state)
    const area = registry?.areas.find((a) => norm(a.name) === at || norm(a.area_id) === at)?.area_id
    for (const level of layout?.levels ?? []) {
      const room = level.rooms.find((r) => norm(r.name) === at || (r.areaId && (r.areaId === area || norm(r.areaId) === at)))
      if (room) return { room, level }
    }
  }
  return null
}

/** Where each person of the household is, by index (undefined: someone Home Assistant does not follow) */
export function placesOf(people: Resident[], sensors: Record<string, string[]>, entities: Entities, layout: Pick<Layout, 'levels'> | null | undefined, level: Level | null | undefined, registry?: HaRegistry | null): (PersonPlace | undefined)[] {
  return people.map((p) => {
    const e = p.entity ? entities[p.entity] : undefined
    if (!e) return undefined
    if (isAway(e)) return { away: true }
    const at = roomOfPerson(sensors[e.entity_id] ?? [], entities, layout, registry)
    if (!at) return {}
    return at.level.id === level?.id ? { roomId: at.room.id } : { elsewhere: true }
  })
}
