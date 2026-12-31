import { t } from '@/i18n'
import list from '../news.json'

/*
 * What the versions of the app brought, in a few short sentences for the people who use it (user request, December 2026: "see
 * whether an update says what is new in it"). src/news.json holds them in English, the newest first, the translations stand
 * with all others in the locale files. scripts/pack-app.mjs publishes the list in every language, so that an older app can say
 * what a newer one brings (ha/appUpdate.ts > askNews).
 */

export interface News {
  version: string
  /** Title and text */
  news: [string, string][]
}

/** What this app knows of itself and the versions before it, in the language of the app */
export const ownNews = (): News[] => (list as News[]).map(({ version, news }) => ({ version, news: news.map(([title, text]) => [t(title), t(text)]) }))
