import { deviceClass, domainOf, friendlyName, num } from '@/ha/derive'
import type { HassEntity } from '@/ha/types'
import { keyName } from '@/ha/words'
import { bindingsOf } from './bindings'
import { builtIn } from './kitchen'
import { plainName } from './doors'
import { namedKind } from './recognize'
import type { Item, ItemKind } from './types'

/*
 * The air of a room: which sensors tell its temperature and humidity. A fridge, a hot water tank, an aquarium or a printer
 * measure themselves, not the room they stand in, so what they report never counts for the room or for the home's average.
 */

/** Items whose sensors measure the item itself (its water, its inside, its electronics) */
const OWN = new Set<ItemKind>([
  'fridge', 'freezer', 'wineFridge', 'oven', 'stove', 'rangeHood', 'cookerHood', 'tallCabinet', 'multicooker', 'standMixer', 'kettle', 'coffeeMachine', 'microwave', 'airFryer', 'toaster', 'blender',
  'washer', 'dryer', 'dishwasher', 'waterDispenser', 'waterHeater', 'bufferTank', 'manifold', 'heatPump', 'acOutdoor', 'ventilation', 'waterSoftener', 'waterPump', 'waterValve', 'flowMeter',
  'rainBarrel', 'well', 'pool', 'hotTub', 'sauna', 'bathtub', 'shower', 'outdoorShower', 'aquarium', 'fishbowl', 'greenhouse', 'smartGarden', 'plant', 'deskPlant', 'deskPalm', 'hangingPlant', 'planter', 'flowerBed', 'beehive', 'chickenCoop', 'woodStove', 'pizzaOven', 'grill',
  'computer', 'monitor', 'monitorV', 'nas', 'serverRack', 'ups', 'router', 'accessPoint', 'smartHub', 'printer', 'tv', 'laserProjector', 'console', 'streamingBox', 'phone',
  'homeBattery', 'solarInverter', 'solarPanel', 'generator', 'evCharger', 'powerMeter', 'fuseBox', 'plug', 'powerStrip', 'wallSwitch', 'irrigation', 'sprinkler',
  'lawnMower', 'robotVacuum', 'stickVacuum', 'camera', 'deskCamera', 'car', 'caravan', 'tractor', 'eScooter', 'bicycle', 'motorcycle', 'toothbrush', 'bathScale', 'weatherStation',
])

/** Names of temperatures that are not the air of a room (doors.ts > plainName: lower case, no accents) */
const THING =
  /water|wasser|\bvod[aeo]\b|\bsu\b|agua|\beau\b|acqua|\bwoda|\bwody|вод[аы]|\bflow\b|supply|return|vorlauf|rucklauf|\bdovod|\bpovrat|inlet|outlet|\bdhw\b|boiler(?! room)|\bkotel\b|kazan(?! daire)|kessel(?!raum)|\bcpu\b|\bgpu\b|processor|procesor|\bchip\b|\bsoc\b|\bdisk|\bssd\b|\bhdd\b|\bnvme\b|batter|baterij|\bakku|\bpil\b|board temp|device temp|internal temp|dew ?point|taupunkt|rosisc|feels like|apparent|setpoint|\btarget\b|\bcilj|\bziel|(?<!(first|second|third|ground|top|upper|lower|1st|2nd|3rd) )floor temp|\btal\b|fussboden|hedef|aquari|akvari|\bpool\b|piscin|\bbazen|\bbasen|havuz|schwimm|zwembad|whirlpool|jacuzzi|бассейн|аквариум|プール|水槽|수영장|수족관|泳池|鱼缸|水温|수온|물 ?온도/
/** Names of what is measured outside: no air of an indoor room */
const OUTSIDE = /outdoor|outside|exterior|\bausse?n|draussen|zunaj|zunanj|\bdis (ortam|hava|sicaklik)|disari|extern|esterna|esterno|exterieur|buiten|zewnetrz|на улице|наруж|уличн|外気|屋外|외부|실외|室外|weather|wetter|vreme/

const cache = new Map<string, ItemKind | null | undefined>()
/** The machine a sensor belongs to by its name (remembered: asked again on every state change) */
function kindByName(e: HassEntity) {
  const key = `${e.entity_id}|${friendlyName(e)}|${deviceClass(e) ?? ''}|${keyName(e.entity_id)}`
  if (!cache.has(key)) cache.set(key, namedKind(e))
  return cache.get(key)
}

const known = new WeakMap<Item[], Map<string, ItemKind>>()
/** The kind of item each entity is bound to (a machine before anything else) */
export function ownersOf(items: Item[]): Map<string, ItemKind> {
  let m = known.get(items)
  if (!m) {
    m = new Map()
    for (const it of items) {
      // A counter with machines in it: what is bound to it is theirs
      const kind = builtIn(it)[0] ?? it.kind
      for (const id of bindingsOf(it)) if (!m.has(id) || OWN.has(kind)) m.set(id, kind)
    }
    known.set(items, m)
  }
  return m
}

/** Whether a sensor of this class tells the air of the room it is in */
function tellsAir(e: HassEntity, owner: ItemKind | undefined, outdoor: boolean) {
  if (owner && OWN.has(owner)) return false
  const name = plainName(`${keyName(e.entity_id)} ${friendlyName(e)}`)
  if (THING.test(name) || (!outdoor && OUTSIDE.test(name))) return false
  // A sensor on its own (a temperature sensor of the plan is what it is): its name may still say it is a fridge's
  if (owner) return true
  const kind = kindByName(e)
  return kind === undefined || (kind !== null && !OWN.has(kind))
}

const celsius = (e: HassEntity, n: number) => (String(e.attributes.unit_of_measurement ?? '').includes('F') ? ((n - 32) * 5) / 9 : n)
/** Whether people can live at this temperature: a hot tank with a plain name does not heat the average */
const livable = (c: number) => c > -5 && c < 45

/**
 * Temperature, humidity or carbon dioxide of the air among a room's entities (bound to its items or in its Home Assistant
 * area): the average of its sensors; without any, what its thermostat, air conditioner or humidifier measures. null when
 * nothing tells.
 */
export function airOf(pool: HassEntity[], what: 'temperature' | 'humidity' | 'carbon_dioxide', owners: Map<string, ItemKind>, outdoor = false): number | null {
  const sensors = pool.filter((e) => domainOf(e.entity_id) === 'sensor' && deviceClass(e) === what && num(e.state) != null && tellsAir(e, owners.get(e.entity_id), outdoor))
  let xs = sensors.map((e) => ({ n: num(e.state)!, ok: what !== 'temperature' || livable(celsius(e, num(e.state)!)) }))
  if (xs.some((x) => x.ok)) xs = xs.filter((x) => x.ok)
  if (!xs.length)
    xs = pool
      .filter((e) => ['climate', 'humidifier'].includes(domainOf(e.entity_id)) && !OWN.has(owners.get(e.entity_id) ?? 'chair'))
      .map((e) => num(e.attributes[`current_${what}`]))
      .filter((n): n is number => n != null)
      .map((n) => ({ n, ok: true }))
  return xs.length ? xs.reduce((a, x) => a + x.n, 0) / xs.length : null
}

/**
 * Average of the rooms' temperatures; a room nobody could live in (a sauna, a cold store) does not count while others do.
 * Whether they are in °C or °F shows in the numbers themselves: a home is never at 45 °C, nor at 45 °F.
 */
export function averageTemp(temps: (number | null | undefined)[]) {
  const xs = temps.filter((n): n is number => n != null).sort((a, b) => a - b)
  if (!xs.length) return null
  const fahrenheit = xs[xs.length >> 1] > 45
  const ok = xs.filter((n) => livable(fahrenheit ? ((n - 32) * 5) / 9 : n))
  const use = ok.length ? ok : xs
  return use.reduce((a, b) => a + b, 0) / use.length
}
