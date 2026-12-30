import { plainName } from '@/model/doors'
import type { HaArea, HaFloor, HaRegistry } from './types'

/*
 * What the app needs of Home Assistant's lists of areas, devices and entities. During 2026 Home Assistant changed what a
 * device is and what an entity is called:
 *
 * - A device can be a part of another one (parent_device_id): a channel of a relay, a socket of a power strip, a lens of a
 *   camera, a work area of a mower. A part has no model, lies in the area of its device unless it was given one of its own,
 *   and is often called nothing but "Output 0" or "Left".
 * - Every integration has its own entry for a device. Entries that share an address or an identifier are one device: a plug
 *   and what the router knows about it.
 * - The id of a new entity starts with the name of its area ("switch.garage_compressor"). That says where it is, not what.
 *
 * Lists of an older version read as before. Pure, so that the checks can call it (tools/devices-check.mjs).
 */

/** An entity as Home Assistant lists it (config/entity_registry/list) */
export interface RegEntity {
  entity_id: string
  area_id: string | null
  device_id: string | null
  hidden_by: string | null
  disabled_by: string | null
  entity_category: string | null
  /** Given by the user */
  name?: string | null
  platform?: string
  translation_key?: string | null
  /** Only in versions whose names and ids are made of parts */
  next_name_part?: string | null
  options?: { vacuum?: { area_mapping?: Record<string, string[]> | null } } | null
}

/** A device as Home Assistant lists it (config/device_registry/list) */
export interface RegDevice {
  id: string
  area_id: string | null
  manufacturer?: string | null
  model?: string | null
  name?: string | null
  name_by_user?: string | null
  /** The device it is a part of */
  parent_device_id?: string | null
  /** Its addresses: ["mac", "a0:b1:..."], ["zigbee", ...] */
  connections?: string[][] | null
  identifiers?: string[][] | null
}

export interface RegLists {
  areas: HaArea[]
  entities: RegEntity[]
  devices: RegDevice[]
  floors: HaFloor[]
}

/** Areas a robot vacuum can clean on their own */
function mappedAreas(e: RegEntity): string[] {
  const map = e.options?.vacuum?.area_mapping
  return map ? Object.keys(map).filter((area) => map[area]?.length) : []
}

/** The words of names like "Left", "Unten rechts" and "USB" in the languages of the app, as plainName writes them */
const SIDE =
  /^(left|right|top|bottom|middle|cent(er|re)|upper|lower|usb|links|rechts|oben|unten|mitte|izquierd[ao]|derech[ao]|arriba|abajo|centro|en|el|a|la|au|gauche|droite?|haut|bas|milieu|sinistr[ao]|destr[ao]|alto|basso|in|boven|onder|midden|(links|rechts)(boven|onder)|lew[aey]|praw[aey]|gor(a|n[aey])|dol(n[aey])?|srodek|srodkow[aey]|esquerd[ao]|direit[ao]|superior|inferior|central|лев[а-я]+|прав[а-я]+|верх[а-я]*|нижн[а-я]+|низ|слева|справа|сверху|снизу|середина|центр[а-я]*|посередине|lev[aio]|desn[aio]|zgoraj|spodaj|zgornj[aei]|spodnj[aei]|srednj[aei]|sredin[aei]|na|sol|sag|ust|alt|orta|왼쪽|오른쪽|상단|하단|가운데|중앙|위쪽?|아래쪽?|[左右上下中央側侧間间方]+|बाय[ाँं]+|बाए[ँं]|दाय[ाँं]+|दाए[ँं]|ऊपरी?|नीचे|निचल[ाी]|मध्य|बीच|में)$/
/** The name of a part that says nothing without its device: counted ("Output 0", "Phase A", "Row 1, column 2") or only a side of it */
const isVague = (name: string) => /(\d|(^|[\s-])[a-d])$/i.test(name) || plainName(name).split(/[\s-]+/).every((w) => SIDE.test(w))

/** The entries that are one and the same device, by the id of each */
function sameDevices(devices: RegDevice[]) {
  const groups = new Map(devices.map((d) => [d.id, [d]]))
  const seen = new Map<string, string>()
  for (const d of devices)
    for (const key of [...(d.connections ?? []), ...(d.identifiers ?? []).map((x) => ['id', ...x])].map((x) => JSON.stringify(x))) {
      const other = seen.get(key)
      if (other === undefined) {
        seen.set(key, d.id)
        continue
      }
      const [a, b] = [groups.get(other)!, groups.get(d.id)!]
      if (a === b) continue
      const all = [...a, ...b]
      for (const x of all) groups.set(x.id, all)
    }
  return groups
}

/** Integrations that tell when waste is collected, by their names */
const WASTE = /waste|garbage|trash|refuse|bin_collection|^afval|^rova$|twentemilieu|^recollect|ridwell|renovasjon|affald|avfall|abfall|muell|^cyclus|^hvcgroep/

/** An area's name the way Home Assistant writes it into ids */
const slug = (name: string) =>
  plainName(name)
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_|_$/g, '')

export function toRegistry({ areas, entities, devices, floors }: RegLists): HaRegistry {
  const byId = new Map(devices.map((d) => [d.id, d]))
  const parentOf = (d: RegDevice) => (d.parent_device_id ? byId.get(d.parent_device_id) : undefined)
  const groups = sameDevices(devices.filter((d) => !parentOf(d)))
  /** All entries of the whole device, whatever part of it this is */
  const whole = (d: RegDevice) => groups.get((parentOf(d) ?? d).id) ?? [d]
  const areaOfDevice = (d: RegDevice) => d.area_id ?? parentOf(d)?.area_id ?? whole(d).find((x) => x.area_id)?.area_id ?? null
  const nameOf = (d: RegDevice) => (d.name_by_user ?? d.name ?? '').trim()

  // Which entry tells what a device is: the one with most to say. A router only knows its address
  const says = new Map<string, number>()
  for (const e of entities) {
    const d = byId.get(e.device_id ?? '')
    if (!d || e.disabled_by || e.entity_category || e.entity_id.startsWith('device_tracker.')) continue
    const id = (parentOf(d) ?? d).id
    says.set(id, (says.get(id) ?? 0) + 1)
  }
  const modelOf = (d: RegDevice) => {
    const best = whole(d)
      .filter((x) => x.model)
      .sort((a, b) => (says.get(b.id) ?? 0) - (says.get(a.id) ?? 0))[0]
    return best ? [best.manufacturer, best.model].filter(Boolean).join(' ') : ''
  }

  const deviceOf = new Map(entities.flatMap((e) => (e.device_id && byId.has(e.device_id) ? [[e.entity_id, byId.get(e.device_id)!]] : [])))
  const models = new Map([...new Set(deviceOf.values())].map((d) => [d.id, modelOf(d)]))
  const areaOf = (e: RegEntity) => {
    const d = deviceOf.get(e.entity_id)
    return e.area_id ?? (d ? areaOfDevice(d) : null)
  }

  const names: [string, [string, string]][] = []
  const inId: [string, number][] = []
  // Newer versions put the area a device was in when it came in front of its ids; before, they were made of its name alone
  const newer = entities.some((e) => 'next_name_part' in e)
  const starts = newer ? [...new Set(areas.flatMap((a) => [a.area_id, slug(a.name)]))].filter(Boolean).sort((a, b) => b.length - a.length) : []
  for (const e of entities) {
    const part = deviceOf.get(e.entity_id)
    const parent = part && parentOf(part)
    if (part && parent && !part.name_by_user) {
      const [name, of] = [nameOf(part), nameOf(parent)]
      // Somebody who named the entity itself has said it all
      if (name && of && isVague(name) && !name.startsWith(of)) names.push([e.entity_id, [name, e.name ? '' : `${of} ${name}`]])
    }
    const id = e.entity_id.slice(e.entity_id.indexOf('.') + 1)
    const start = starts.find((s) => id.startsWith(`${s}_`))
    if (start) inId.push([e.entity_id, start.length + 1])
  }

  const of = <T>(what: (e: RegEntity) => T | undefined | null | '') => Object.fromEntries(entities.flatMap((e) => ((v) => (v ? [[e.entity_id, v] as [string, T]] : []))(what(e))))
  return {
    areas: areas.map(({ area_id, name, icon, floor_id }) => ({ area_id, name, icon, floor_id })),
    floors: floors.map(({ floor_id, name, level }) => ({ floor_id, name, level })),
    entityArea: Object.fromEntries(entities.map((e) => [e.entity_id, areaOf(e)])),
    skip: entities.filter((e) => e.hidden_by || e.disabled_by || e.entity_category).map((e) => e.entity_id),
    entityModel: of((e) => models.get(deviceOf.get(e.entity_id)?.id ?? '')),
    // The whole device: its first entry stands for all of them
    entityDevice: of((e) => ((d) => (d ? whole(d)[0].id : e.device_id))(deviceOf.get(e.entity_id))),
    entityPart: of((e) => ((d) => (d && parentOf(d) ? d.id : ''))(deviceOf.get(e.entity_id))),
    entityNames: Object.fromEntries(names),
    idAreas: Object.fromEntries(inId),
    entityWords: of((e) => (e.platform && e.translation_key && !e.disabled_by ? `${e.platform}.${e.translation_key}` : '')),
    playerPlatform: of((e) => (e.entity_id.startsWith('media_player.') ? e.platform : '')),
    cleanAreas: of((e) => ((list) => (list.length ? list : null))(mappedAreas(e))),
    waste: entities.filter((e) => WASTE.test(e.platform ?? '')).map((e) => e.entity_id),
  }
}
