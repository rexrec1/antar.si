import type { News } from '@/model/news'
import { PACKAGES_URL } from '@/site'
import { version } from '../../package.json'
import type { HaSource } from './types'

/*
 * Newer versions of the app itself. The integration (custom_components/homescape > updates.py) knows which one is published:
 * it looks a few times a day while the app is open somewhere, and brings it in when an administrator wants it, without a
 * restart of Home Assistant. Installed in another way (as an app of Home Assistant OS, as files in /config/www) the page can
 * only look by itself, and only when somebody asks it to; Home Assistant or the person puts the new files there.
 */

export interface AppUpdate {
  /** The version Home Assistant hands out; an open page can be older */
  version: string | null
  /** The newest one that is published, null while nobody has looked yet */
  latest: string | null
  /** Its download in bytes */
  size: number | null
  /** When it was looked up (ISO) */
  checked: string | null
  /** Why the last look or the last download did not work */
  error: string | null
  /** 0 to 1 while it is downloaded */
  progress: number | null
  /**
   * What stands in the way of an update from here: the user is no administrator, the files are a build of one's own or came in
   * another way ('own'), or the new version needs a newer integration
   */
  blocked: 'user' | 'own' | 'integration' | null
}

const parts = (v: string) => (v.match(/\d+/g) ?? []).map(Number)

/** Whether a version came after another one */
export function isNewer(v: string | null, than: string | null) {
  const [a, b] = [parts(v ?? ''), parts(than ?? '')]
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0)
  return false
}

/** Asks the integration: how things stand, a look right now, or the start of the download */
export async function askIntegration(source: HaSource, what: '' | '/check' | '/install' = '') {
  if (!source.message) throw new Error('No connection')
  return source.message<AppUpdate>({ type: `homescape/update${what}` })
}

/** The project's page is asked no longer than this (ms) */
const PATIENCE = 5000
/** Longer than anything a release says: whatever else lies there is no news */
const LONGEST = 400

const isNews = (v: unknown): v is News => {
  const n = v as News | null
  return typeof n?.version === 'string' && Array.isArray(n.news) && n.news.every((x) => Array.isArray(x) && x.length === 2 && x.every((s) => typeof s === 'string' && s.length <= LONGEST))
}

/** What the published versions brought, in a language (or in English): the newest first. wanted: the version that somebody has to know */
export async function askNews(lang: string, wanted: string): Promise<News[]> {
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), PATIENCE)
  try {
    for (const l of new Set([lang, 'en'])) {
      // The version in the address: a list from before the release may still be in a cache
      const answer = await fetch(`${PACKAGES_URL}/news/${l}.json?${wanted}`, { signal: stop.signal })
      if (answer.ok) return ((await answer.json()) as unknown[]).filter(isNews)
    }
  } finally {
    clearTimeout(timer)
  }
  return []
}

/** Asks the page of the project itself (without the integration) */
export async function askProject(): Promise<AppUpdate> {
  const answer = await fetch(`${PACKAGES_URL}/version.json`, { cache: 'no-store' })
  if (!answer.ok) throw new Error(`${answer.status} ${answer.statusText}`.trim())
  const published = (await answer.json()) as { version?: unknown; size?: unknown }
  if (typeof published?.version !== 'string' || !parts(published.version).length) throw new Error('version.json')
  return { version, latest: published.version, size: typeof published.size === 'number' ? published.size : null, checked: new Date().toISOString(), error: null, progress: null, blocked: 'own' }
}
