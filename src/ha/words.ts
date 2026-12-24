import { currentLang, t, tc } from '@/i18n'
import type { HaMessage, HassEntity } from './types'

/*
 * States and choices in words. A washing machine says "finished", a select offers "eco_mode": Home Assistant keeps a text
 * for them in every language it knows, so they are asked for once per connection (read only). What it has no text for (MQTT,
 * templates, the demo) is at least readable: common words are translated here, the others lose their underscores.
 */

/** "component.miele.entity.sensor.status.state.in_use" to the text in the user's language */
let texts: Record<string, string> = {}
/** What all entities of a domain have in common: "component.sun.entity_component._.state.above_horizon" */
let shared: Record<string, string> = {}
/** Where the texts of an entity are: "miele.status" (HaRegistry.entityWords) */
let keys: Record<string, string> = {}

/**
 * What its integration calls an entity, in English whatever the language of the home ("ptz_left", "waste_drawer"; '' when it
 * is not known): names and ids are in the language Home Assistant was set up in.
 */
export const keyName = (id: string) => keys[id]?.slice(keys[id].indexOf('.') + 1) ?? ''

const words = (text: string, ...of: string[]) => Object.fromEntries(of.map((w) => [w, text]))
const COMMON: Record<string, string> = {
  ...words(t('Running'), 'run', 'running', 'in_use', 'program_running'),
  ...words(t('Finished'), 'finish', 'finished', 'done', 'complete', 'completed', 'end', 'ended', 'end_of_cycle', 'program_ended'),
  ...words(t('Washing'), 'wash', 'washing', 'main_wash', 'pre_wash'),
  ...words(t('Rinsing'), 'rinse', 'rinsing'),
  ...words(t('Spinning'), 'spin', 'spinning'),
  ...words(tc('laundry', 'Drying'), 'drying'),
  ...words(t('Paused'), 'pause', 'paused'),
  ...words(t('Idle'), 'idle'),
  ...words(t('Ready'), 'ready'),
  ...words(t('Standby'), 'standby'),
  ...words(t('Off'), 'off'),
  ...words(t('On'), 'on'),
  ...words(t('Error'), 'error'),
  ...words(t('Open'), 'open'),
  ...words(t('Closed'), 'closed'),
  ...words(t('Locked'), 'locked'),
  ...words(t('Unlocked'), 'unlocked'),
  ...words(t('At home'), 'home'),
  ...words(t('Away'), 'away', 'not_home'),
  ...words(t('Charging'), 'charging'),
  ...words(t('Not charging'), 'not_charging'),
  ...words(t('Discharging'), 'discharging'),
  ...words(t('Full'), 'full'),
  ...words(t('Empty'), 'empty'),
  ...words(t('Low'), 'low'),
  ...words(t('Medium'), 'medium'),
  ...words(t('High'), 'high'),
  ...words(t('Normal'), 'normal'),
  ...words(t('Good'), 'good'),
  ...words(t('Poor'), 'poor'),
  ...words(t('Active'), 'active'),
  ...words(t('Inactive'), 'inactive'),
  ...words(t('Manual'), 'manual'),
  ...words(t('Auto'), 'auto', 'automatic'),
  ...words(t('Eco'), 'eco'),
  ...words(t('Sleep'), 'sleep'),
  ...words(t('Boost'), 'boost'),
  ...words(t('Comfort'), 'comfort'),
  ...words(t('Quiet'), 'quiet', 'silent'),
  ...words(t('None'), 'none'),
  ...words(t('Heating'), 'heating'),
  ...words(t('Cooling'), 'cooling'),
  ...words(t('Connected'), 'connected'),
  ...words(t('Disconnected'), 'disconnected'),
  ...words(t('Rising'), 'rising'),
  ...words(t('Falling'), 'falling'),
  ...words(t('Steady'), 'steady', 'stable'),
}

/** Home Assistant's own text of a state, or of a value of one of its attributes (preset_mode, fan_mode...) */
export function haWord(e: HassEntity, value = e.state, attribute?: string): string | undefined {
  const at = keys[e.entity_id]
  if (!at) return undefined
  const [integration, key] = at.split('.')
  return texts[`component.${integration}.entity.${e.entity_id.split('.')[0]}.${key}.${attribute ? `state_attributes.${attribute}.` : ''}state.${value}`]
}

/** The text of the domain, for the states that have no word here: the sun, the weather, the swing of an air conditioner */
function domainWord(e: HassEntity, value: string, attribute?: string): string | undefined {
  const path = `${attribute ? `state_attributes.${attribute}.` : ''}state.${value}`
  const of = (kind: unknown) => shared[`component.${e.entity_id.split('.')[0]}.entity_component.${kind}.${path}`]
  return of(e.attributes.device_class) ?? of('_')
}

/** A state or choice as the user reads it. What someone typed in a helper (input_select) or a text field stays as it is. */
export function wordOf(e: HassEntity, value = e.state, attribute?: string): string {
  if (/^(input_|text\.)/.test(e.entity_id)) return value
  const known = haWord(e, value, attribute) ?? COMMON[value.toLowerCase().replace(/[\s-]+/g, '_')] ?? domainWord(e, value, attribute)
  if (known) return known
  return /^[a-z]+(_[a-z0-9]+)*$/.test(value) ? `${value[0].toUpperCase()}${value.slice(1).replaceAll('_', ' ')}` : value
}

/** Home Assistant's name of a language where it is not ours */
const HA_LANG: Record<string, string> = { zh: 'zh-Hans' }

/** The integrations whose texts are here; null: nothing was asked for yet */
let asked: string | null = null

/** Asks Home Assistant for the texts of these entities; false: nothing new (another connection meanwhile) */
export async function loadWords(ask: (<T>(msg: HaMessage) => Promise<T>) | undefined, where: Record<string, string> = {}): Promise<boolean> {
  keys = where
  if (!ask) {
    texts = {}
    shared = {}
    asked = null
    return false
  }
  const integration = [...new Set(Object.values(where).map((k) => k.split('.')[0]))].sort()
  // Another device of an integration that is known already
  if (integration.join() === asked) return true
  const lang = currentLang()
  const get = async (what: Record<string, unknown>) => {
    const answer = await ask<{ resources?: Record<string, string> } | null>({ type: 'frontend/get_translations', language: HA_LANG[lang] ?? lang, ...what })
    return Object.fromEntries(Object.entries(answer?.resources ?? {}).filter(([k]) => k.includes('.state.')))
  }
  const [own, common] = await Promise.all([
    integration.length ? get({ category: 'entity', integration }) : {},
    // Not in an older Home Assistant
    Object.keys(shared).length ? shared : get({ category: 'entity_component' }).catch(() => ({})),
  ])
  if (keys !== where) return false
  texts = own
  shared = common
  asked = integration.join()
  return true
}
