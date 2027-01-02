import { ofDomain, sameList } from '@/ha/states'
import type { Entities, HassEntity } from '@/ha/types'
import { t } from '@/i18n'
import { isLightKind } from './catalog'
import { builtIn, hoodLamp, stripLamp } from './kitchen'
import type { Item, ItemKind, Level } from './types'

/*
 * Item ↔ Home Assistant bindings. Items are independent of HA; the user binds as many entities to an item as they like.
 * The first is the "main" entity (3D look + main control), the others add information and controls.
 */

/** All entities bound to the item: the main one first, then the extras (no duplicates). */
export function bindingsOf(item: Item): string[] {
  const out: string[] = []
  if (item.entityId) out.push(item.entityId)
  for (const id of item.extras ?? []) if (!out.includes(id)) out.push(id)
  return out
}

type States = readonly (HassEntity | undefined)[]
const NONE: States = []
const known = new WeakMap<Level | Level[], { ids: string[]; of: Entities; states: States; things: States }>()
/** What a sensor counts or measures; words, "unavailable" and the like are no measure */
const isMeasure = (e: HassEntity | undefined) => Boolean(e?.entity_id.startsWith('sensor.') && e.state !== '' && Number.isFinite(Number(e.state)))

function boundOf(entities: Entities, plan: Level | Level[]) {
  const had = known.get(plan)
  if (had?.of === entities) return had
  const ids = had?.ids ?? [...new Set((Array.isArray(plan) ? plan : [plan]).flatMap((l) => l.items.flatMap(bindingsOf)))]
  const all = ids.map((id) => entities[id])
  const states = had && sameList(had.states, all) ? had.states : all
  const some = had && states === had.states ? had.things : states.map((e) => (isMeasure(e) ? undefined : e))
  const now = { ids, of: entities, states, things: had && sameList(had.things, some) ? had.things : some }
  known.set(plan, now)
  return now
}
/** The states of everything bound to an item of a floor or of the whole plan: the same list as long as none of them changes (ha/states.ts) */
export const boundStates = (entities: Entities, plan: Level | Level[] | null | undefined): States => (plan ? boundOf(entities, plan).states : NONE)
/** The same without what sensors measure: a plug that tells its watts every second moves nothing in the home */
export const boundThings = (entities: Entities, plan: Level | Level[] | null | undefined): States => (plan ? boundOf(entities, plan).things : NONE)

/** The alarm of the home: the panel an item of the plan stands for, else the first of Home Assistant (a system with areas has several) */
export function homeAlarm(entities: Entities, levels: Level[] = []): HassEntity | undefined {
  const panels = ofDomain(entities, 'alarm_control_panel')
  if (panels.length > 1) for (const l of levels) for (const it of l.items) for (const id of bindingsOf(it)) if (id.startsWith('alarm_control_panel.') && entities[id]) return entities[id]
  return panels[0]
}

export const isBound = (item: Item) => Boolean(item.entityId) || (item.extras?.length ?? 0) > 0

/** Whether the entity is bound to any item in the plan. */
export const boundAnywhere = (items: Item[], id: string) => items.some((it) => it.entityId === id || it.extras?.includes(id))

/**
 * Domains that can be the item's actual device: for a TV what drives the screen (media player, remote, plug), for a
 * diffuser what drives the mist. If the main entity is not one of these (the TV's backlight was bound first), binding the
 * actual device makes it the main one; the light stays as an extra and becomes the LED source (otherwise the screen
 * stayed dark while the TV was on).
 */
const PRIMARY: Partial<Record<ItemKind, string[]>> = {
  tv: ['media_player', 'remote', 'switch'],
  diffuser: ['humidifier', 'switch', 'fan'],
  ceilingFan: ['fan', 'switch'],
  // The boiler's actual device is a climate (heating) or water heater entity; a plug goes to the extras
  boiler: ['climate', 'water_heater'],
  car: ['device_tracker', 'person'],
  // The lamp, not the camera between its heads or the motion sensor that turns it on
  floodlight: ['light', 'switch'],
  nightLight: ['light', 'switch'],
  plant: ['plant'],
  hangingPlant: ['plant'],
  deskPlant: ['plant'],
}
const domain = (id: string) => id.split('.')[0]
const isPrimaryFor = (kind: ItemKind, id: string) => PRIMARY[kind]?.includes(domain(id)) ?? false

/** Bind: becomes the main entity if there is none, else an extra; an actual device replaces a main entity that is not one. */
export function withBinding(item: Item, id: string): Partial<Item> {
  if (bindingsOf(item).includes(id)) return {}
  if (!item.entityId) return { entityId: id }
  if (isPrimaryFor(item.kind, id) && !isPrimaryFor(item.kind, item.entityId)) return { entityId: id, extras: [item.entityId, ...(item.extras ?? [])] }
  return { extras: [...(item.extras ?? []), id] }
}

/** For saved plans (version 5 migration): swaps the main entity with an extra when the extra is the actual device and the main one is not. */
export function primaryFirst(item: Item): Item {
  if (!PRIMARY[item.kind] || !item.entityId || isPrimaryFor(item.kind, item.entityId)) return item
  const better = (item.extras ?? []).find((id) => isPrimaryFor(item.kind, id))
  return better ? { ...item, ...asMain(item, better) } : item
}

/** Unbind: when the main entity is removed, the first extra becomes the main one. */
export function withoutBinding(item: Item, id: string): Partial<Item> {
  // Removing the entity driving the LED sets the LED choice back to automatic
  const led = item.ledEntity === id ? { ledEntity: undefined } : {}
  if (item.entityId === id) {
    const [next, ...rest] = item.extras ?? []
    return { entityId: next ?? null, extras: rest, ...led }
  }
  return { extras: (item.extras ?? []).filter((x) => x !== id), ...led }
}

/** Make an extra the main entity; the old main entity moves to the front of the extras. */
export function asMain(item: Item, id: string): Partial<Item> {
  if (item.entityId === id) return {}
  const extras = (item.extras ?? []).filter((x) => x !== id)
  if (item.entityId) extras.unshift(item.entityId)
  return { entityId: id, extras }
}

/**
 * Entity recognized as a TV backlight from its name (Govee/RGBIC "TV Backlight", Ambilight). Keywords are data: Turkish
 * and English, then common words in the other supported languages.
 */
export const TV_BACKLIGHT =
  /backlight|ambilight|bias ?light|tv[ _-]?arka|arka ?ışık|tv[ _-]?led|hintergrundbeleuchtung|retroilumina|rétroéclairage|retroeclairage|retroillumina|achtergrondverlichting|podświetlenie|podswietlenie|подсветка|バックライト|백라이트|背光|बैकलाइट/i

/**
 * The item's LED option. On a TV without a choice: the backlight counts as on when a light is bound (binding the light is
 * enough, no extra button press), off when "None" was chosen explicitly.
 */
export function ledOf(item: Item): NonNullable<Item['led']> {
  if (item.led) return item.led
  if (item.kind === 'tv' && bindingsOf(item).some((id) => id.startsWith('light.'))) return 'back'
  if (item.kind === 'bed' && ledSource(item)) return 'strip'
  if (item.kind === 'diffuser' && ledSource(item)) return 'strip'
  if (item.kind === 'ceilingFan' && ledSource(item)) return 'under'
  return 'none'
}

/** Kitchen furniture with an LED strip */
const WITH_STRIP: ItemKind[] = ['kitchenCounter', 'wallCabinet']

/**
 * Entity driving the LED feature: the one chosen on the card (Item.ledEntity), else automatic by kind: the first light on
 * a TV, a light or a switch that looks like a headboard light on a bed, the light of a counter and a wall cabinet or the plug
 * that is their main entity (model/kitchen.ts > stripLamp), the first light on a diffuser and a ceiling fan.
 */
export function ledSource(item: Item): string | undefined {
  if (item.ledEntity && bindingsOf(item).includes(item.ledEntity)) return item.ledEntity
  if (item.kind === 'tv' || item.kind === 'diffuser' || item.kind === 'ceilingFan') return bindingsOf(item).find((id) => id.startsWith('light.'))
  if (item.kind === 'bed') return headboardSource(item)
  if (WITH_STRIP.includes(item.kind)) return stripLamp(bindingsOf(item), builtIn(item), item.ledEntity)
  return undefined
}

/** Tag of the entity driving the LED in the binding rows ("Backlight", "Headboard light", "Counter LED"). */
export function ledTag(item: Item, id: string): string | null {
  if (ledOf(item) === 'none' || ledSource(item) !== id) return null
  if (item.kind === 'tv') return t('Backlight')
  if (item.kind === 'bed') return t('Headboard light')
  if (item.kind === 'kitchenCounter') return t('Counter LED')
  if (item.kind === 'wallCabinet') return t('LED strip')
  if (item.kind === 'diffuser') return t('Ring light')
  if (item.kind === 'ceilingFan') return t('Fan light')
  return null
}

/** Switch recognized as a headboard light from its entity id (an LED driven by a plug or a relay). Keywords are data. */
export const HEADBOARD = /basl|headboard|vzglavj|[._]luc|led|lamba|isik|light|kopfteil|cabecero|cabeceira|tete_de_lit|testiera|hoofdbord|zaglowek|licht|luz|lumiere|luce|lamp/i

/** Binding that drives the headboard light: a light first, else a switch whose name looks like a headboard light. */
export function headboardSource(item: Item): string | undefined {
  const ids = bindingsOf(item)
  return ids.find((id) => id.startsWith('light.')) ?? ids.find((id) => id.startsWith('switch.') && HEADBOARD.test(id))
}

/**
 * The TV backlight used to be a separate "LED strip" item (the automatic plan put it behind the TV). It is now an option
 * of the TV: a strip right next to the TV (60 cm) bound to a TV backlight is removed, its bindings become extras of the
 * TV and the TV's backlight is turned on.
 */
export function foldTvBacklights(items: Item[]): Item[] {
  const tvs = items.filter((i) => i.kind === 'tv')
  if (!tvs.length) return items
  const drop = new Set<string>()
  const patched = new Map<string, Item>()
  for (const s of items) {
    if (s.kind !== 'ledStrip' || !s.entityId?.startsWith('light.') || !TV_BACKLIGHT.test(`${s.name ?? ''} ${s.entityId}`)) continue
    const tv = tvs.find((t) => Math.hypot(t.x - s.x, t.z - s.z) < 0.6)
    if (!tv) continue
    const cur = patched.get(tv.id) ?? tv
    const extras = [...(cur.extras ?? [])]
    for (const id of bindingsOf(s)) if (id !== cur.entityId && !extras.includes(id)) extras.push(id)
    patched.set(tv.id, { ...cur, extras, led: 'back' })
    drop.add(s.id)
  }
  if (!drop.size) return items
  return items.filter((i) => !drop.has(i.id)).map((i) => patched.get(i.id) ?? i)
}

/** Number of outlets on a power strip (Item.variant '2'...'8', default 5). */
export const socketCount = (item: { variant?: string }) => Math.min(8, Math.max(2, Number(item.variant) || 5))

/** Domains that drive an outlet (each outlet of a smart power strip is a switch). */
export const SOCKET_DOMAINS = ['switch', 'light', 'input_boolean']
export const isSocketEntity = (id: string) => SOCKET_DOMAINS.includes(id.split('.')[0])

/**
 * Which outlet of a power strip a binding drives: switch-like bindings go to outlet 1, 2, ... in binding order. With a
 * single switch bound, all outlets light up with it. null on other items or for entities that are not switches.
 */
export function socketLabel(item: Item, id: string): string | null {
  if (item.kind !== 'powerStrip' || !isSocketEntity(id)) return null
  const ids = bindingsOf(item).filter(isSocketEntity)
  if (ids.length === 1) return t('All outlets')
  const i = ids.indexOf(id)
  return i < socketCount(item) ? t('Outlet {n}', { n: i + 1 }) : t('No outlet left')
}

/** What only looks or measures is no lamp */
const SEES = ['camera', 'binary_sensor', 'sensor', 'event']

/** Devices with a lamp of their own beside their main job: the bound light lights it (scene/roomLights.ts > BUILT_IN) */
const WITH_LAMP: ItemKind[] = ['rangeHood', 'cookerHood', 'carport', 'stairs']
/** The light of such an item; light in the stairs often hangs on a relay */
export const lampOf = (item: Item) => bindingsOf(item).find((id) => id.startsWith('light.')) ?? (item.kind === 'stairs' ? bindingsOf(item).find((id) => id.startsWith('switch.')) : undefined)

/** Whether the item lights the room ("Light intensity" slider on the card): lamps, mirror cabinet, counter, bed, TV, diffuser and ceiling fan with the LED on. */
export function emitsLight(item: Item): boolean {
  if (isLightKind(item.kind) || item.kind === 'mirrorCabinet') return true
  if (WITH_STRIP.includes(item.kind) || item.kind === 'bed' || item.kind === 'tv' || item.kind === 'diffuser' || item.kind === 'ceilingFan') return ledOf(item) !== 'none'
  return WITH_LAMP.includes(item.kind) && Boolean(lampOf(item))
}

/**
 * The item's bindings that count as lights (room and home light counters, "turn off the room's lights"): lamps, headboard
 * light, counter LED, TV backlight, mirror cabinet and dresser light.
 */
export function itemLightIds(item: Item): string[] {
  if (isLightKind(item.kind)) {
    // A floodlight can stand for its camera, a night light for its motion sensor: the light or the relay beside it is the lamp
    const id = SEES.includes(domain(item.entityId ?? '')) ? bindingsOf(item).find((x) => ['light', 'switch'].includes(domain(x))) : item.entityId
    return id ? [id] : []
  }
  const led = ledOf(item)
  if (WITH_STRIP.includes(item.kind)) return [...new Set([led === 'none' ? undefined : ledSource(item), hoodLamp(bindingsOf(item), builtIn(item))])].filter((id) => id != null)
  if (item.kind === 'bed' || item.kind === 'tv' || item.kind === 'diffuser' || item.kind === 'ceilingFan') {
    const id = led === 'none' ? undefined : ledSource(item)
    return id ? [id] : []
  }
  if (WITH_LAMP.includes(item.kind)) return [lampOf(item)].filter((id) => id != null)
  const lit = (id?: string | null) => (id && (id.startsWith('light.') || id.startsWith('switch.')) ? [id] : [])
  if (item.kind === 'mirrorCabinet' || item.kind === 'dresser') return lit(item.entityId)
  return []
}
