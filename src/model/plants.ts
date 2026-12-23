import { deviceClass, domainOf, friendlyName, num } from '@/ha/derive'
import { idName } from '@/ha/names'
import type { HassEntity } from '@/ha/types'
import { plainName } from './doors'
import type { ItemKind } from './types'

/*
 * Plants with a sensor in their pot: Home Assistant's plant entities (plant.*: state "problem", the readings as
 * attributes) and soil moisture sensors. A thirsty plant hangs its leaves in the scene (kit/thirst.tsx) and says so on
 * its card.
 */

/** Soil this dry wants water, when no plant entity knows better (%) */
export const DRY_BELOW = 20

/** Kinds that show it */
export const PLANT_KINDS: ItemKind[] = ['plant', 'deskPlant', 'deskPalm', 'hangingPlant', 'planter', 'flowerBed']

/** Soil moisture in names; the class "moisture" of a sensor in percent says the same */
export const SOIL =
  /soil ?(moist|humid|water)|toprak nem|boden ?feucht|erdfeucht|humedad (del )?(suelo|tierra)|humidite (du )?sol|umidita (del )?(suolo|terreno)|bodemvocht|wilgotnosc gleby|umidade do solo|vlag[ae] (tal|zemlj|prst)|vlaznost (tal|zemlj|prst)|влажность почвы|土壌水分|토양 ?수분|土壤(湿度|水分)|मिट्टी/

export interface Thirst {
  /** Soil moisture in percent, when known */
  moisture: number | null
  thirsty: boolean
}

export const isSoil = (e: HassEntity) => domainOf(e.entity_id) === 'sensor' && String(e.attributes.unit_of_measurement ?? '') === '%' && (deviceClass(e) === 'moisture' || SOIL.test(plainName(`${friendlyName(e)} ${idName(e.entity_id)}`)))

/** Whether the plant with these entities wants water; null when none of them knows */
export function thirstOf(entities: HassEntity[]): Thirst | null {
  const plant = entities.find((e) => domainOf(e.entity_id) === 'plant')
  const soil = entities.find(isSoil)
  if (!plant && !soil) return null
  const moisture = (soil ? num(soil.state) : null) ?? (plant ? num(String(plant.attributes.moisture ?? '')) : null)
  if (plant) {
    // The core integration lists what is wrong ("moisture low, conductivity low"), the custom one has a status per reading
    const wrong = `${plant.attributes.problem ?? ''} ${plant.attributes.moisture_status ?? ''}`.toLowerCase()
    return { moisture, thirsty: /moisture low|\blow\b/.test(plant.attributes.moisture_status ? String(plant.attributes.moisture_status).toLowerCase() : wrong) }
  }
  return { moisture, thirsty: moisture != null && moisture < DRY_BELOW }
}

/**
 * Which readings belong to one plant: the sensors a plant entity names (attribute sensors), and every sensor of a device
 * that stands in a pot (it measures soil moisture; its temperature is the plant's, not the room's). Entity id to a key
 * that all readings of the plant share.
 */
export function potsOf(entities: HassEntity[], deviceOf: Record<string, string | null> = {}): Map<string, string> {
  const pots = new Map<string, string>()
  const devices = new Map<string, string>()
  const add = (id: string, key: string) => {
    pots.set(id, key)
    const device = deviceOf[id]
    if (device) devices.set(device, key)
  }
  for (const e of entities) {
    if (domainOf(e.entity_id) !== 'plant') continue
    add(e.entity_id, e.entity_id)
    const named = e.attributes.sensors
    if (named && typeof named === 'object') for (const id of Object.values(named)) if (typeof id === 'string') add(id, e.entity_id)
  }
  for (const e of entities) if (!pots.has(e.entity_id) && isSoil(e)) add(e.entity_id, devices.get(deviceOf[e.entity_id] ?? '') ?? e.entity_id)
  for (const e of entities) {
    const key = devices.get(deviceOf[e.entity_id] ?? '')
    if (key && !pots.has(e.entity_id) && domainOf(e.entity_id) === 'sensor') pots.set(e.entity_id, key)
  }
  return pots
}

/** Words of a sensor's name that say what it measures, not which plant it stands in ("Ficus soil moisture") */
const READING_WORD =
  /^(soil|moisture|humidity|sensor|plant|temperature|conductivity|fertility|illuminance|status|toprak|nem|nemi|sensoru|boden|bodenfeuchte|bodenfeuchtigkeit|erdfeuchte|feuchte|feuchtigkeit|humedad|suelo|tierra|humidite|sol|du|del|umidita|suolo|terreno|bodemvocht|bodemvochtigheid|vochtigheid|wilgotnosc|gleby|umidade|do|solo|vlaga|vlaznost|tal|zemlje|zemlji|prsti|senzor|влажность|почвы)$/

/** Name of the plant from the name of its sensor; undefined when nothing else is in it */
export function plantName(name: string) {
  const words = name.split(/[\s_-]+/).filter((w) => w && !READING_WORD.test(plainName(w)))
  return words.length ? words.join(' ') : undefined
}
