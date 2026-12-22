import { currentLang } from '@/i18n'
import { say } from './assist'
import { isOfThisHome } from './demoSource'
import { deviceClass, friendlyName, num } from './derive'
import { ofDomain } from './states'
import { homeSource, useHa } from './store'
import type { Entities, HaRegistry, HaSource, HassEntity } from './types'

/*
 * A message for everyone at home, spoken by its speakers. A voice assistant says it itself (assist_satellite.announce), so
 * do an Amazon Echo and a tablet with Fully Kiosk (notify.send_message); on every other player Home Assistant's text to
 * speech reads it (tts.speak), with the voice picked for Assist when that one speaks the language of the app.
 */

/** What Home Assistant says a device can do (supported_features) */
const PLAY_MEDIA = 512
const ANNOUNCE = 1
const can = (e: HassEntity, bit: number) => ((num(e.attributes.supported_features) ?? 0) & bit) !== 0

/** Notify entities that speak: "integration.translation_key" of the entity registry */
const SPEAKS = ['alexa_devices.announce', 'fully_kiosk.tts']

export interface Speaker {
  id: string
  name: string
  /** A television or a receiver: it speaks only when it is asked to, the message would switch it on */
  screen: boolean
}

/** "Hall tablet Text to speech" belongs to the device "Hall tablet": what the names of its entities have in common */
function deviceName(e: HassEntity, mates: HassEntity[]) {
  const all = mates.map((x) => friendlyName(x).split(' '))
  const words = friendlyName(e).split(' ')
  const same = words.findIndex((w, i) => all.some((n) => n[i] !== w))
  return (same > 0 ? words.slice(0, same) : words).join(' ')
}

/** Everything that can speak. A device that can in several ways is there once, with the one it does best. */
export function speakersOf(entities: Entities, registry: HaRegistry | null): Speaker[] {
  const skip = new Set(registry?.skip)
  const of = (domain: string) => ofDomain(entities, domain).filter((e) => isOfThisHome(e.entity_id))
  const all = [...of('assist_satellite'), ...of('notify'), ...of('media_player')]
  const deviceOf = registry?.entityDevice ?? {}
  const voice = of('tts').length > 0
  const ways: ((e: HassEntity) => boolean)[] = [
    (e) => e.entity_id.startsWith('assist_satellite.') && can(e, ANNOUNCE),
    (e) => e.entity_id.startsWith('notify.') && SPEAKS.includes(registry?.entityWords?.[e.entity_id] ?? ''),
    (e) => voice && e.entity_id.startsWith('media_player.') && can(e, PLAY_MEDIA),
  ]
  const taken = new Set<string>()
  const out: Speaker[] = []
  for (const way of ways)
    for (const e of all) {
      const device = deviceOf[e.entity_id]
      // A notify entity that has not said anything yet is unknown
      if (!way(e) || e.state === 'unavailable' || skip.has(e.entity_id) || (device && taken.has(device))) continue
      if (device) taken.add(device)
      const name = e.entity_id.startsWith('notify.') && device ? deviceName(e, Object.values(entities).filter((x) => deviceOf[x.entity_id] === device)) : friendlyName(e)
      out.push({ id: e.entity_id, name, screen: ['tv', 'receiver', 'projector'].includes(deviceClass(e)) })
    }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

interface Voice {
  entity_id: string
  language?: string
  options?: { voice: string }
}
interface Pipeline {
  id: string
  tts_engine?: string | null
  tts_language?: string | null
  tts_voice?: string | null
}
const base = (code: string) => code.toLowerCase().split(/[-_]/)[0]

/** The voice that reads the message; null when the home has none */
async function voiceOf(source: HaSource, entities: Entities): Promise<Voice | null> {
  const language = currentLang()
  // An older Home Assistant may not know the question
  const ask = async <T>(msg: { type: string; [key: string]: unknown }) => source.message?.<T>(msg).catch(() => undefined)
  const [assist, engines] = await Promise.all([
    ask<{ pipelines?: Pipeline[]; preferred_pipeline?: string | null }>({ type: 'assist_pipeline/pipeline/list' }),
    ask<{ providers?: { engine_id: string; supported_languages?: string[] | null }[] }>({ type: 'tts/engine/list', language }),
  ])
  const first = assist?.preferred_pipeline
  const pipelines = [...(assist?.pipelines ?? [])].sort((a, b) => Number(b.id === first) - Number(a.id === first))
  const picked = pipelines.find((p) => p.tts_engine && entities[p.tts_engine] && p.tts_language && base(p.tts_language) === base(language))
  if (picked) return { entity_id: picked.tts_engine!, language: picked.tts_language!, ...(picked.tts_voice ? { options: { voice: picked.tts_voice } } : {}) }
  const speaks = engines?.providers?.find((p) => entities[p.engine_id] && p.supported_languages?.length)
  if (speaks) return { entity_id: speaks.engine_id, language: speaks.supported_languages![0] }
  const any = ofDomain(entities, 'tts').find((e) => isOfThisHome(e.entity_id))
  return any ? { entity_id: any.entity_id } : null
}

/** Says it on the given speakers; fails with Home Assistant's own words */
export async function announce(message: string, ids: string[]): Promise<void> {
  const source = homeSource()
  if (!source) return
  const { entities } = useHa.getState()
  const of = (domain: string) => ids.filter((id) => id.startsWith(`${domain}.`))
  const [assistants, notes, players] = [of('assist_satellite'), of('notify'), of('media_player')]
  const voice = players.length ? await voiceOf(source, entities) : null
  await Promise.all([
    assistants.length > 0 && source.callService('assist_satellite', 'announce', { entity_id: assistants, message }),
    notes.length > 0 && source.callService('notify', 'send_message', { entity_id: notes, message }),
    voice && source.callService('tts', 'speak', { ...voice, media_player_entity_id: players, message }),
  ])
  // The samples have no real speakers: this device reads it
  if (source.kind === 'demo') say(message)
}
