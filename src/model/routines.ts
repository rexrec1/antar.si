import { deviceClass, domainOf, isActive, isBusy, isUnavailable, num, tellsWork } from '@/ha/derive'
import { WAY_IN, WAY_ITEMS } from '@/ha/guard'
import type { Entities, HassEntity } from '@/ha/types'
import { bindingsOf, itemLightIds } from './bindings'
import { VEHICLES } from './deviceParts'
import { builtIn } from './kitchen'
import { entitiesInside } from './kitchenMachines'
import { type RoomUse, roomUseOf } from './generate'
import { doorSides, frontDoor, isOutdoor, roomAt } from './geometry'
import type { Item, ItemKind, Level, Room } from './types'

/*
 * "Leaving" and "Good night" (ui/routine.ts, ui/RoutineDialog.tsx): what is still to be done in the home before everyone
 * goes. Pure: which task a device belongs to, what the home still needs, what waits until whoever leaves is out.
 */

export type RoutineId = 'leave' | 'night'
/**
 * In the order they are shown. apart: lamps that stay on unless asked for (where people sleep, or outside when leaving);
 * also: a scene or script of Home Assistant the user added; the alarm last, when everything is closed.
 */
export const TASKS = ['lights', 'apart', 'players', 'cooling', 'windows', 'garage', 'locks', 'blinds', 'robots', 'also', 'alarm'] as const
export type TaskId = (typeof TASKS)[number]

/** What a routine does until the user chooses otherwise. Leaving does not close the garage: someone may be driving out of it. */
export const BY_DEFAULT: Record<RoutineId, TaskId[]> = {
  leave: ['lights', 'players', 'cooling', 'windows', 'locks', 'also', 'alarm'],
  night: ['lights', 'players', 'windows', 'garage', 'locks', 'blinds', 'also', 'alarm'],
}

/** A device a routine sees to, and where it is; without an item: it is not in the plan */
export interface Device {
  e: HassEntity
  item?: Item
  room?: Room
}

/** Fans people sit in front of; the ones that air a bathroom or a kitchen run for a reason */
const FANS: ItemKind[] = ['fan', 'deskFan', 'wallFan', 'ceilingFan']
const AIRING: ItemKind[] = ['exhaustFan', 'ventilation', 'rangeHood', 'cookerHood', 'kitchenCounter', 'wallCabinet', 'airPurifier', 'heatPump']
const COOLING = ['cool', 'dry', 'fan_only']

/** The task a device belongs to; item: what it is bound to in the plan */
function taskOf(e: HassEntity, routine: RoutineId, item?: Item): TaskId | null {
  // Whoever leaves may be about to drive the car, warmed up already; at night it is only locked
  if (item && VEHICLES.includes(item.kind)) return routine === 'night' && domainOf(e.entity_id) === 'lock' ? 'locks' : null
  // A night light is there for the night
  if (item && itemLightIds(item).includes(e.entity_id)) return item.kind === 'nightLight' && routine === 'night' ? null : 'lights'
  switch (domainOf(e.entity_id)) {
    case 'media_player':
      // Not the tablet this runs on
      return item?.kind === 'wallPanel' ? null : 'players'
    case 'climate':
      return 'cooling'
    case 'fan':
      return item && AIRING.includes(item.kind) ? null : 'cooling'
    case 'switch':
      return item && FANS.includes(item.kind) && item.entityId === e.entity_id ? 'cooling' : null
    case 'lock':
      return 'locks'
    case 'cover': {
      const c = deviceClass(e)
      const can = num(e.attributes.supported_features)
      if (can != null && !(can & 2)) return null
      if (WAY_IN.includes(c) || (item && WAY_ITEMS.includes(item.kind))) return 'garage'
      return c === 'window' ? 'windows' : c === 'damper' ? null : 'blinds'
    }
    case 'vacuum':
      // Home Assistant calls a self-cleaning litter box a vacuum too, and a stick vacuum needs a hand
      return item && item.kind !== 'robotVacuum' ? null : 'robots'
    default:
      return null
  }
}

/** Rooms people sleep in: named so, or with a bed */
const sleepsIn = (use: RoomUse, items: Item[]) => use === 'bedroom' || use === 'kids' || items.some((it) => it.kind === 'bed' || it.kind === 'crib')

/** The task of a device in this routine; null: it is left alone */
function part(task: TaskId, routine: RoutineId, bedroom: boolean, outdoor: boolean): TaskId | null {
  if (routine === 'leave') return task === 'lights' && outdoor ? 'apart' : task
  // At night: a fan or a quiet radio may go on, the window over the bed too
  if (task === 'cooling' || task === 'robots') return null
  if (!bedroom) return task
  return task === 'lights' ? 'apart' : task === 'players' || task === 'windows' ? null : task
}

/** The items of a room (ui/useHome.ts keeps them until the floor changes) */
type ItemsIn = (level: Level, roomId: string) => Item[]

/** Every device a routine could see to, by task. others: devices that are not in the plan, of which only the ways into the house count. */
export function devicesOf(routine: RoutineId, levels: Level[], entities: Entities, itemsIn: ItemsIn, others: HassEntity[]): Partial<Record<TaskId, Device[]>> {
  const out: Partial<Record<TaskId, Device[]>> = {}
  const seen = new Set<string>()
  const add = (task: TaskId | null, d: Device) => {
    if (!task || seen.has(d.e.entity_id)) return
    // A lamp without power is off anyway; a lock that does not answer has to be looked at
    if (isUnavailable(d.e) && !['locks', 'garage', 'windows'].includes(task)) return
    seen.add(d.e.entity_id)
    ;(out[task] ??= []).push(d)
  }
  for (const level of levels) {
    const at = new Map<Item, { room: Room; bedroom: boolean }>()
    for (const room of level.rooms) {
      const items = itemsIn(level, room.id)
      const place = { room, bedroom: sleepsIn(roomUseOf(room.name), items) }
      for (const it of items) at.set(it, place)
    }
    for (const item of level.items) {
      const place = at.get(item)
      for (const id of bindingsOf(item)) {
        const e = entities[id]
        const task = e && taskOf(e, routine, item)
        // A lamp on the outer face of a house wall belongs to the room behind it, but it shines outside
        if (task) add(part(task, routine, Boolean(place?.bedroom), Boolean(place && (isOutdoor(place.room) || !roomAt(level.rooms, item.x, item.z)))), { e, item, room: place?.room })
      }
    }
  }
  for (const e of others) {
    const task = taskOf(e, routine)
    if (task === 'locks' || task === 'garage') add(task, { e })
  }
  return out
}

/** Nothing (more) to do for this device; kind: the item it is bound to; alarm: the state its panel should have */
export function isSettled(task: TaskId, e: HassEntity, kind?: ItemKind, alarm?: string) {
  switch (task) {
    case 'lights':
    case 'apart':
      return !isActive(e)
    case 'players':
      // A television without a picture is still on; a speaker that waits is quiet
      return kind === 'tv' || kind === 'projector' || kind === 'laserProjector' || deviceClass(e) === 'tv' ? !isActive(e) : !['playing', 'buffering', 'on'].includes(e.state)
    case 'cooling':
      return domainOf(e.entity_id) === 'climate' ? !COOLING.includes(e.state) : !isActive(e)
    case 'locks':
      return e.state === 'locked'
    case 'robots':
      return e.state === 'cleaning'
    case 'alarm':
      return e.state === alarm || e.state === 'arming' || e.state === 'armed_vacation'
    case 'blinds':
      return e.state === 'closed' || e.state === 'closing' || num(e.attributes.current_position) === 0
    case 'windows':
    case 'garage':
      return e.state === 'closed' || num(e.attributes.current_position) === 0
    case 'also':
      return false
  }
}

/** Whether the house is shut depends on these: one that does not say what it did has to be looked at */
const SURE: TaskId[] = ['windows', 'garage', 'locks', 'alarm']
/** Radio blinds and scenes: Home Assistant never hears back from them */
export const saysNothing = (task: TaskId, e?: HassEntity) => task === 'also' || (e?.state === 'unknown' && !SURE.includes(task))

/* ---------- on a tablet by the door ---------- */

/** The door people leave by, on the floor that has one: the ground floor first */
export function wayOut(levels: Level[], stairwell: boolean) {
  for (const level of [...levels].sort((a, b) => Math.abs(a.elevation ?? 0) - Math.abs(b.elevation ?? 0))) {
    const way = frontDoor(level.items, level.rooms, stairwell)
    if (!way) continue
    const { front, back } = doorSides(way.door, level.rooms)
    return { door: way.door, hall: way.side > 0 ? front : back }
  }
  return null
}

/**
 * What waits until whoever pressed the button on the wall is out of the house: the lock of the front door (every lock when
 * it is not known which one that is), the garage they may drive out of, the light in the hall and the alarm. At night the
 * light where the tablet hangs stays on for a moment.
 */
export function waitsFor(routine: RoutineId, levels: Level[], itemsIn: ItemsIn, stairwell: boolean): (task: TaskId, d: Device) => boolean {
  if (routine === 'night') {
    const here = new Set(levels.flatMap((l) => l.rooms.filter((r) => itemsIn(l, r.id).some((it) => it.kind === 'wallPanel')).map((r) => r.id)))
    return (task, d) => task === 'lights' && Boolean(d.room && here.has(d.room.id))
  }
  const way = wayOut(levels, stairwell)
  const own = way ? bindingsOf(way.door).filter((id) => domainOf(id) === 'lock') : []
  return (task, d) => {
    if (task === 'alarm' || task === 'garage') return true
    if (task === 'locks') return !own.length || own.includes(d.e.entity_id)
    return task === 'lights' && Boolean(way?.hall) && d.room?.id === way!.hall!.id
  }
}

/** The contact that tells whether a door is open */
export const contactOf = (door: Item, entities: Entities) => bindingsOf(door).find((id) => domainOf(id) === 'binary_sensor' && ['door', 'opening'].includes(deviceClass(entities[id])) && !isUnavailable(entities[id])) ?? null

/** The contact of the front door: it tells when whoever leaves is out */
export function exitSensor(levels: Level[], entities: Entities, stairwell: boolean) {
  const way = wayOut(levels, stairwell)
  return way && contactOf(way.door, entities)
}

/* ---------- worth a word before going ---------- */

/** Things that get hot */
const HOT: ItemKind[] = ['stove', 'oven', 'kettle', 'coffeeMachine', 'airFryer', 'toaster', 'multicooker', 'microwave', 'heater', 'patioHeater', 'ironingBoard', 'grill', 'pizzaOven', 'firePit', 'sauna']

/** Whether something hot is on: by its power or state when it has one, else by its switch */
export function isHot(item: Item, entities: Entities) {
  const inside = builtIn(item).filter((k) => k === 'stove' || k === 'oven')
  if (!HOT.includes(item.kind) && !inside.length) return false
  // Of a counter only what belongs to the hob and the oven in it
  const all = entitiesInside(item, inside, bindingsOf(item).flatMap((id) => entities[id] ?? [])).filter((e) => !isUnavailable(e))
  return tellsWork(all) ? isBusy(all) : all.some((e) => !['sensor', 'binary_sensor'].includes(domainOf(e.entity_id)) && isActive(e))
}
