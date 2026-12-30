import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { homeMark, isOfThisHome } from '@/ha/demoSource'
import { deviceClass, domainOf, isActive } from '@/ha/derive'
import { keep, ofClass, ofDomain, sameList, sameRecords } from '@/ha/states'
import { useHa } from '@/ha/store'
import type { Entities, HaRegistry, HassEntity } from '@/ha/types'
import { airOf, averageTemp, ownersOf } from '@/model/air'
import { bindingsOf, boundStates, homeAlarm, itemLightIds } from '@/model/bindings'
import { isLightKind, isWallOpening } from '@/model/catalog'
import { energyNow, powerSensors } from '@/model/energy'
import { isOutdoor, ownsItem } from '@/model/geometry'
import { activeLevel, useLayout } from '@/model/layoutStore'
import { formatNumber } from '@/i18n'
import { rolesOf } from '@/model/generate'
import type { Item, ItemKind, Level, Room } from '@/model/types'

/* Derived home data the UI needs: room statistics, counters */

export interface RoomStats {
  temp: number | null
  humidity: number | null
  /** Carbon dioxide (ppm) */
  co2: number | null
  lightsOn: number
  lights: number
  lightEntities: HassEntity[]
}

const byRoom = new WeakMap<Level, Map<string, Item[]>>()
/** The items of each room of a floor (geometry.ts > ownsItem), kept until the floor changes: device states change far more often */
export function itemsOf(level: Level, roomId: string): Item[] {
  let map = byRoom.get(level)
  if (!map) byRoom.set(level, (map = new Map(level.rooms.map((r) => [r.id, level.items.filter((it) => ownsItem(r, it, level.rooms))]))))
  return map.get(roomId) ?? []
}

/** The entities bound to an item, the main one first; drawn again only when one of them changes */
export const useBound = (item: Item) => useHa(useShallow((s) => bindingsOf(item).flatMap((id) => s.entities[id] ?? [])))

/** What each entity is to its device (model/deviceParts.ts): settings and parts of a device are no things of the home */
export const useRoles = () => useHa((s) => rolesOf(s.registry, s.entities))

/** Item and floor of every entity bound in the plan */
export function useItemOf(): Map<string, { item: Item; level: Level }> {
  const levels = useLayout((s) => s.layout?.levels)
  return useMemo(() => new Map((levels ?? []).flatMap((level) => level.items.flatMap((item) => bindingsOf(item).map((id) => [id, { item, level }] as const)))), [levels])
}

/** Everything that may tell the air of a room */
const airLists = (entities: Entities) => [
  ...['temperature', 'humidity', 'carbon_dioxide'].map((what) => ofClass(entities, 'sensor', what)),
  ofDomain(entities, 'climate'),
  ofDomain(entities, 'humidifier'),
]
/** The entities of each Home Assistant area that may tell the air of a room (model/air.ts > airOf), without what a device says about its own electronics */
const airByArea = keep(
  (registry: HaRegistry | null, entities: Entities) => [registry, rolesOf(registry, entities), ...airLists(entities)],
  (registry, entities) => {
    const byArea = new Map<string, HassEntity[]>()
    const roles = rolesOf(registry, entities)
    for (const list of airLists(entities))
      for (const e of list) {
        const area = registry?.entityArea[e.entity_id]
        if (!area || roles.get(e.entity_id)?.as === 'setting') continue
        const same = byArea.get(area)
        if (same) same.push(e)
        else byArea.set(area, [e])
      }
    return byArea
  },
)

/** Temperature, humidity and carbon dioxide of a room: from the sensors bound to its items (main and extras) and those in its HA area (model/air.ts says which ones tell the room's air) */
export function roomAir(room: Room, level: Level, entities: Record<string, HassEntity>, areaEnts: HassEntity[]) {
  const bound = itemsOf(level, room.id).flatMap(bindingsOf).map((id) => entities[id]).filter((e): e is HassEntity => Boolean(e))
  const pool = [...new Set([...areaEnts, ...bound])]
  const owners = ownersOf(level.items)
  const air = (what: Parameters<typeof airOf>[1]) => airOf(pool, what, owners, isOutdoor(room))
  return { temp: air('temperature'), humidity: air('humidity'), co2: air('carbon_dioxide') }
}

const sameStats = (a: RoomStats, b: RoomStats) => a.temp === b.temp && a.humidity === b.humidity && a.co2 === b.co2 && sameList(a.lightEntities, b.lightEntities)

const statsOf = keep(
  (level: Level | null, registry: HaRegistry | null, entities: Entities) => [level, airByArea(registry, entities), boundStates(entities, level)],
  (level, registry, entities): Record<string, RoomStats> => {
    const out: Record<string, RoomStats> = {}
    if (!level) return out
    const byArea = airByArea(registry, entities)
    for (const r of level.rooms) {
      // Lamps and lights bound to items (headboard, counter LED, TV backlight...)
      const lightEntities = [...new Set(itemsOf(level, r.id).flatMap(itemLightIds))].map((id) => entities[id]).filter((e): e is HassEntity => Boolean(e))
      out[r.id] = {
        ...roomAir(r, level, entities, (r.areaId && byArea.get(r.areaId)) || []),
        lights: lightEntities.length,
        lightsOn: lightEntities.filter(isActive).length,
        lightEntities,
      }
    }
    return out
  },
  (a, b) => sameList(Object.keys(a), Object.keys(b)) && Object.keys(a).every((id) => sameStats(a[id], b[id])),
)

/** The rooms of the open floor by id; the same object until one of them reads differently */
export function useRoomStats(): Record<string, RoomStats> {
  const level = useLayout((s) => activeLevel(s))
  return useHa((s) => statsOf(level, s.registry, s.entities))
}

/** A device of the plan and where it is */
export interface Place {
  e: HassEntity
  item: Item
  level: Level
  room?: Room
}

export interface HomeLists {
  /** Lights that are on, and how many lights there are */
  lit: Place[]
  lights: number
  /** Doors, windows, gates and garage doors that are open */
  open: Place[]
  /** Plugs, players, climate, robots... that are on */
  running: Place[]
  /** Rooms with a temperature or humidity, indoor rooms first */
  air: { level: Level; room: Room; temp: number | null; humidity: number | null; outdoor: boolean }[]
  avgTemp: number | null
}

const RUNNING = ['switch', 'media_player', 'climate', 'fan', 'humidifier', 'vacuum', 'lawn_mower', 'water_heater', 'valve', 'siren']
const OPENINGS: ItemKind[] = ['door', 'window', 'garageDoor', 'gate', 'drivewayGate']
/**
 * A door / window is open when its bound door / window sensor or door / window type cover (garage, garden gate) is open.
 * An open curtain, blind or shade (cover: curtain, blind, shade, shutter, awning) does not count as an open window.
 */
const isOpening = (e?: HassEntity) =>
  Boolean(e) &&
  ((domainOf(e!.entity_id) === 'cover' && ['door', 'garage', 'gate', 'window'].includes(deviceClass(e))) || (domainOf(e!.entity_id) === 'binary_sensor' && ['door', 'window', 'opening', 'garage_door'].includes(deviceClass(e)))) &&
  isActive(e)

const flows = keep(
  (entities: Entities, registry: HaRegistry | null) => [ofClass(entities, 'sensor', 'power'), ofClass(entities, 'sensor', 'battery'), rolesOf(registry, entities), homeMark()],
  (entities, registry) => {
    const roles = rolesOf(registry, entities)
    return energyNow(powerSensors(entities).filter((e) => isOfThisHome(e.entity_id) && !roles.get(e.entity_id)?.carried))
  },
)
/** Power flows of the home right now, without what phones and watches tell about themselves */
export const flowsOf = (s: { entities: Entities; registry: HaRegistry | null }) => flows(s.entities, s.registry)
export const useEnergyNow = () => useHa(flowsOf)

/** The alarm of the home (model/bindings.ts > homeAlarm) */
export function useHomeAlarm() {
  const levels = useLayout((s) => s.layout?.levels)
  return useHa((s) => homeAlarm(s.entities, levels))
}

const listsOf = keep(
  (levels: Level[] | undefined, registry: HaRegistry | null, entities: Entities) => [levels, airByArea(registry, entities), boundStates(entities, levels)],
  (levels, registry, entities): HomeLists => {
    const out: HomeLists = { lit: [], lights: 0, open: [], running: [], air: [], avgTemp: null }
    const byArea = airByArea(registry, entities)
    // Each entity counts once, also when several items carry it (a light group)
    const lights = new Set<string>()
    const running = new Set<string>()
    for (const level of levels ?? []) {
      const roomOf = new Map<Item, Room>()
      for (const r of level.rooms) for (const it of itemsOf(level, r.id)) roomOf.set(it, r)
      for (const item of level.items) {
        const place = (e: HassEntity): Place => ({ e, item, level, room: roomOf.get(item) })
        for (const id of itemLightIds(item)) {
          const e = entities[id]
          if (!e || lights.has(id)) continue
          lights.add(id)
          if (isActive(e)) out.lit.push(place(e))
        }
        // A fixed window (Item.fixed) never opens, whatever a sensor bound to it says; a doorless wall opening is no door
        if (OPENINGS.includes(item.kind) && !(item.kind === 'window' && item.fixed) && !isWallOpening(item)) {
          const id = bindingsOf(item).find((x) => isOpening(entities[x]))
          if (id) out.open.push(place(entities[id]))
        }
        const main = item.entityId ? entities[item.entityId] : undefined
        if (main && !running.has(main.entity_id) && !isLightKind(item.kind) && item.kind !== 'wallPanel' && RUNNING.includes(domainOf(main.entity_id)) && isActive(main)) {
          running.add(main.entity_id)
          out.running.push(place(main))
        }
      }
      for (const room of level.rooms) {
        const air = roomAir(room, level, entities, (room.areaId && byArea.get(room.areaId)) || [])
        if (air.temp != null || air.humidity != null) out.air.push({ level, room, ...air, outdoor: isOutdoor(room) })
      }
    }
    out.lights = lights.size
    // Indoor rooms only: a terrace, balcony or garden sensor reads the weather, not the home
    out.avgTemp = averageTemp(out.air.filter((a) => !a.outdoor).map((a) => a.temp))
    out.air.sort((a, b) => Number(a.outdoor) - Number(b.outdoor))
    return out
  },
  (a, b) => a.lights === b.lights && sameRecords(a.lit, b.lit) && sameRecords(a.open, b.open) && sameRecords(a.running, b.running) && sameRecords(a.air, b.air),
)

/** What is going on in the whole home, every floor: for the status chips and their lists (ui/KpiTiles.tsx) */
export function useHomeLists(): HomeLists {
  const levels = useLayout((s) => s.layout?.levels)
  return useHa((s) => listsOf(levels, s.registry, s.entities))
}

/** Number with a fixed number of decimals for display; '-' when missing */
export const fmt = (n: number | null, digits = 1) => formatNumber(n, digits, digits)
