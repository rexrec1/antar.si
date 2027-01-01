import { domainOf, friendlyName } from '@/ha/derive'
import { idName } from '@/ha/names'
import { ofDomain } from '@/ha/states'
import type { Entities, HassEntity } from '@/ha/types'
import { keyName } from '@/ha/words'
import { bindingsOf } from './bindings'
import { plainName } from './doors'
import type { Item, ItemKind, Layout, Level } from './types'

/*
 * Cameras of the home: items that are a camera (a click on one opens its live picture, ui/CameraViewer.tsx) and camera
 * entities of Home Assistant that are not placed in the plan.
 */

/** Items that are a camera themselves */
export const CAMERA_KINDS: ItemKind[] = ['camera', 'deskCamera', 'doorbell']

const isCamera = (id: string) => id.startsWith('camera.')

/** The camera entity bound to an item (main or extra) */
export const cameraIdOf = (item: Item): string | null => bindingsOf(item).find(isCamera) ?? null

/**
 * Whether a click on the item opens the live picture: a camera with a camera entity, or one that is not connected yet (it
 * shows what it would see in the 3D home). A camera bound only to a plug keeps switching the plug. An intercom shows the
 * camera at the door it is bound to.
 */
export const opensCamera = (item: Item) =>
  (CAMERA_KINDS.includes(item.kind) && (cameraIdOf(item) !== null || !bindingsOf(item).length)) || (item.kind === 'intercom' && cameraIdOf(item) !== null)

/** What a camera recognizes in its picture: the words of its sensors in 15 languages (doors.ts > plainName) */
const SEES: [Seen, RegExp][] = [
  ['animal', /animal|\b(pet|dog|cat|bird)s?\b|\btiere?\b|haustier|\bhund|katze|mascota|\bperro|\bgat[ot]o?\b|hayvan|\bkedi|\bkopek|\bchien|\bchat\b|\bcane\b|\b(huis)?dier(en)?\b|\bhond\b|zwierz|\bkot\b|zival|\bpes\b|\bmack[aeio]\b|животн|питом|собак|кошк|動物|ペット|동물|宠物|动物/],
  ['vehicle', /vehicle|\bcars?\b|\btruck|fahrzeug|\bauto\b|vehicul|veicul|veicol|\barac\b|voertuig|pojazd|vozil|\bavt[oa]\b|транспорт|автомоб|車両|차량|车辆/],
  ['package', /package|parcel|paket|paquete|pakiet|paczk|\bcolis\b|\bpacc(o|hetto)\b|pakket|pacote|encomenda|embalag|посылк|荷物|パッケージ|패키지|택배|包裹/],
  ['person', /person|people|human|\bfaces?\b|gesicht|mensch|\bcara\b|\bkisi\b|insan|\byuz\b|visage|humain|\bviso\b|persoon|gezicht|\bosob|twarz|pessoa|\boseb|clovek|\bljudi|\bobraz\b|лицо|человек|люд[еи]|人|顔|フェイス|사람|얼굴/],
]
export type Seen = 'person' | 'animal' | 'vehicle' | 'package'
const sees = new Map<string, Seen | null>()
/**
 * Whether a sensor tells of someone or something a camera has recognized, by the key of its integration or the end of its
 * name ("Yard Person"): the first word is where it is, and the motion sensor of the "Cat room" is for people.
 */
export function seenOf(e: HassEntity): Seen | null {
  const text = [keyName(e.entity_id), friendlyName(e).replace(/^\S+/, ''), idName(e.entity_id).replace(/^[^_]+/, '')].join(' | ')
  let found = sees.get(text)
  if (found === undefined) {
    const plain = plainName(text)
    found = SEES.find(([, words]) => words.test(plain))?.[0] ?? null
    sees.set(text, found)
  }
  return found
}

/*
 * Somebody at the button, in the words of integrations that do not say "doorbell": the visitor of Reolink and ONVIF, the
 * ding of August and Yale, by key or at the end of the name.
 */
const VISITOR_KEY = /^(visitor|ding|ringing)$/
const VISITOR =
  /(^|\s)(visitor|ding|ringing|besucher|visitante|visiteur|visitatore|bezoeker|gosc|ziyaretci|obiskovalec)( detect(ion|ed))?$|(посетитель|आगंतुक|来訪者|訪問者|방문자|访客)$/
/** The button of a door station by Dahua: only where a camera is on the same device, a wall switch can be called so too */
const PRESSED = /(^|\s)(button|doorbell) pressed$/
/** Whether a sensor tells of somebody at the button; its class does not ("occupancy", "sound") */
export function saysVisitor(e: HassEntity, withCamera: boolean) {
  if (domainOf(e.entity_id) !== 'binary_sensor') return false
  const name = plainName(friendlyName(e))
  return VISITOR_KEY.test(keyName(e.entity_id)) || VISITOR.test(name) || (withCamera && PRESSED.test(name))
}
/** What a door station with a word for it says while somebody rings (the call state of Hikvision) */
export const RINGING = /^(ringing|ring|calling|incoming[ _]call)$/i

export interface CameraRef {
  /** Stable key: the entity id, else the item id */
  key: string
  entityId: string | null
  item: Item | null
  level: Level | null
}

/**
 * Every camera, each once: those placed in the plan first (floor by floor), then the camera entities without a place.
 * loose: also cameras in the plan that have no entity yet (the demo shows what they see).
 */
export function listCameras(layout: Layout | null, entities: Entities, skip: string[] = [], loose = false): CameraRef[] {
  const out = new Map<string, CameraRef>()
  for (const level of layout?.levels ?? [])
    for (const item of level.items) {
      const entityId = cameraIdOf(item)
      if (entityId ? !entities[entityId] : !(loose && CAMERA_KINDS.includes(item.kind) && !bindingsOf(item).length)) continue
      const key = entityId ?? item.id
      const had = out.get(key)
      // One camera on several items (a floodlight with its camera): the item that is the camera itself wins
      if (!had || (had.item && !CAMERA_KINDS.includes(had.item.kind) && CAMERA_KINDS.includes(item.kind))) out.set(key, { key, entityId, item, level })
    }
  for (const { entity_id: id } of ofDomain(entities, 'camera')) if (!out.has(id) && !skip.includes(id)) out.set(id, { key: id, entityId: id, item: null, level: null })
  return [...out.values()]
}
