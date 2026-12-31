import { create } from 'zustand'
import { type AppUpdate, askIntegration, askNews, askProject, isNewer } from '@/ha/appUpdate'
import { servedByHomeAssistant } from '@/ha/embed'
import { useHa } from '@/ha/store'
import type { HaSource } from '@/ha/types'
import { currentLang, t } from '@/i18n'
import { type News, ownNews } from '@/model/news'
import { version } from '../../package.json'

/*
 * Updates of the app (ha/appUpdate.ts) for the interface: the notice (UpdateNotice.tsx) and the row in the settings. The
 * notice can be put off for a day, and a version can be skipped: it stays quiet until the next one is published. Both belong
 * to the user in Home Assistant (user data), so a decision on the tablet counts on the phone too. Looking and installing by
 * hand works in the settings whatever was decided. The notice says what the new version brings (read from the project's page),
 * and the first time it is open a window says it once more (WhatsNew.tsx).
 */

const KEY = 'homescape-update'
const HOUR = 3_600_000
const DAY = 24 * HOUR
/** The version this page was before an update (session storage): the page says so after it was loaded again */
const UPDATED = 'homescape-updated-from'
/** The version whose news were read on this device (local storage); the other devices of the user know it from Home Assistant */
const READ = 'homescape-news-read'

interface Choice {
  /** A version nobody wants to hear about */
  skip: string | null
  /** No notice before this time (ms) */
  later: number
  /** The version whose news were read */
  read: string | null
}
const NONE: Choice = { skip: null, later: 0, read: null }

/** What somebody stored, also on another device; anything else counts as no choice */
const readChoice = (v: unknown): Choice => {
  const c = v as Partial<Choice> | null
  return { skip: typeof c?.skip === 'string' ? c.skip : null, later: typeof c?.later === 'number' ? c.later : 0, read: typeof c?.read === 'string' ? c.read : null }
}

interface UpdateStore {
  /** How the app got into Home Assistant: the integration can update it; null: this page does not come from Home Assistant */
  way: 'integration' | 'other' | null
  now: AppUpdate | null
  choice: Choice
  /** The version the notice speaks about */
  offer: string | null
  busy: 'check' | 'install' | null
  /** Why the last press did not work */
  failed: string | null
  /** What the versions bring that are newer than the one in use; undefined: the project's page has not answered yet */
  brings: News[] | undefined
  /** What the window with the news shows (ui/WhatsNew.tsx); after: it opened by itself after an update */
  news: { list: News[]; after: boolean } | null
  check(): Promise<void>
  install(): Promise<void>
  later(): void
  skip(): void
  /** Asks the project's page what the offered version brings, once for every version */
  ask(): Promise<void>
  /** Opens the window with everything the app knows about its versions */
  showNews(): void
  closeNews(): void
  /** The news of this version need not be told again, on no device of the user */
  haveRead(): void
}

const wayHere = location.pathname.startsWith('/homescape_files/') ? 'integration' : servedByHomeAssistant() ? 'other' : null

/** The version to speak about: a newer one that can come in, neither skipped nor put off */
function offerOf(now: AppUpdate | null, { skip, later }: Choice) {
  if (!now?.latest || !now.version || now.blocked === 'user' || now.blocked === 'own' || Date.now() < later) return null
  return isNewer(now.latest, now.version) && !(skip && !isNewer(now.latest, skip)) ? now.latest : null
}

/** What the project's page was asked about */
let asked: string | null = null

const reasonOf = (e: unknown) => (e as { message?: string } | null)?.message || String(e)
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export const useUpdate = create<UpdateStore>()((set, get) => {
  const know = (now: AppUpdate) => set({ now, offer: offerOf(now, get().choice) })
  const choose = (choice: Choice) => {
    set({ choice, offer: offerOf(get().now, choice) })
    // Without a connection it counts on this page until it is loaded again
    useHa.getState().source?.userData?.set(KEY, choice).catch(() => {})
  }
  return {
    way: wayHere,
    now: null,
    choice: NONE,
    offer: null,
    busy: null,
    failed: null,
    brings: undefined,
    news: null,
    async check() {
      const { source } = useHa.getState()
      if (get().busy) return
      set({ busy: 'check', failed: null })
      try {
        const now = get().way === 'integration' && source ? await askIntegration(source, '/check') : await askProject()
        know(now)
        set({ failed: now.error })
      } catch (e) {
        set({ failed: reasonOf(e) })
      }
      set({ busy: null })
    },
    async install() {
      const { source } = useHa.getState()
      if (get().busy || !source) return
      set({ busy: 'install', failed: null })
      try {
        let now = await askIntegration(source, '/install')
        const wanted = now.latest
        // A lost connection does not end the download: it goes on in Home Assistant
        for (let lost = 0; now.progress != null && lost < 60; ) {
          set({ now })
          await wait(700)
          await askIntegration(source).then(
            (next) => ((now = next), (lost = 0)),
            () => lost++,
          )
        }
        if (!wanted || !now.version || isNewer(wanted, now.version)) throw new Error(now.error ?? t('No connection to Home Assistant'))
        sessionStorage.setItem(UPDATED, version)
        location.reload()
      } catch (e) {
        set({ failed: reasonOf(e), busy: null })
      }
    },
    later: () => choose({ ...get().choice, later: Date.now() + DAY }),
    skip() {
      const { offer, choice } = get()
      if (!offer) return
      choose({ ...choice, skip: offer, later: 0 })
      useHa.setState({ notice: t('Version {version} is skipped. You will hear about the next one.', { version: offer }) })
    },
    async ask() {
      const { latest, version: used } = get().now ?? {}
      if (!latest || asked === latest) return
      asked = latest
      set({ brings: undefined })
      const list = await askNews(currentLang(), latest).catch(() => [])
      if (asked === latest) set({ brings: list.filter((n) => isNewer(n.version, used ?? version) && !isNewer(n.version, latest)) })
    },
    showNews: () => set({ news: { list: ownNews(), after: false } }),
    closeNews() {
      if (get().news?.after) get().haveRead()
      set({ news: null })
    },
    haveRead() {
      try {
        localStorage.setItem(READ, version)
      } catch {
        // A full storage: Home Assistant knows it
      }
      choose({ ...get().choice, read: version })
    },
  }
})

/** Why the page cannot bring the new version in by itself */
export const updateBlocked = (why: string | null | undefined) =>
  why === 'user'
    ? t('Only an administrator of Home Assistant can install it.')
    : why === 'integration'
      ? t('It needs the newer integration: update Moj dom 3D in the Marketplace of Home Assistant, then restart Home Assistant.')
      : why === 'own'
        ? t('Update it the way you installed it: under Settings > Updates in Home Assistant, or by copying the new files over the old ones.')
        : null

/** Asks the integration how things stand (it looks up the newest version by itself now and then) */
export async function lookForUpdate(source = useHa.getState().source) {
  if (!source || useUpdate.getState().way !== 'integration' || useUpdate.getState().busy) return
  const now = await askIntegration(source).catch(() => null)
  const { busy, choice } = useUpdate.getState()
  if (now && !busy) useUpdate.setState({ now, offer: offerOf(now, choice) })
}

/** How many versions the window goes through after an update */
const MOST = 4

/** The first time this version is open: what is new in it */
async function greet(source: HaSource) {
  const { choice, haveRead } = useUpdate.getState()
  let read = choice.read
  try {
    const here = localStorage.getItem(READ)
    if (isNewer(here, read)) read = here
  } catch {
    // Without a storage Home Assistant knows it
  }
  const pressed = before
  before = null
  if (read && !isNewer(version, read)) {
    if (read !== choice.read) haveRead()
    if (pressed) sayUpdated()
    return
  }
  const since = pressed ?? read
  let list = ownNews().filter((n) => !since || isNewer(n.version, since))
  if (!since) {
    // Never told anything: someone who has drawn a home already knew an older version, someone new has nothing to compare it with
    const plan = await source.userData?.get('homescape-plan').catch(() => undefined)
    if (plan === undefined) return
    list = plan ? list.slice(0, 1) : []
  }
  if (list.length) return useUpdate.setState({ news: { list: list.slice(0, MOST), after: true } })
  if (pressed) sayUpdated()
  haveRead()
}
const sayUpdated = () => useHa.setState({ notice: t('Moj dom 3D was updated to version {version}.', { version }) })

/** asks: the integration can say which version is published */
function follow(source: HaSource, asks: boolean) {
  let ended = false
  let endChoice: (() => void) | null = null
  const take = (v: unknown) => {
    const choice = readChoice(v)
    if (!ended) useUpdate.setState((s) => ({ choice, offer: offerOf(s.now, choice) }))
  }
  const start = async () => {
    // First what was decided, or a skipped version would show for a moment
    const known = await source.userData?.get(KEY).then(
      (v) => (take(v), true),
      () => false,
    )
    if (ended) return
    if (asks) void lookForUpdate(source)
    if (known) void greet(source)
    const end = await source.userData?.subscribe(KEY, take).catch(() => null)
    if (ended) end?.()
    else endChoice = end ?? null
  }
  void start()
  const timer = setInterval(() => void lookForUpdate(source), HOUR)
  return () => {
    ended = true
    clearInterval(timer)
    endChoice?.()
  }
}

/** The version this page was until somebody pressed Update, until it has been told what is new */
let before = sessionStorage.getItem(UPDATED)
sessionStorage.removeItem(UPDATED)
if (before === version) before = null

/** Follows the live home while the page comes from Home Assistant; returns the function that ends it (App) */
export function startUpdates() {
  let source: HaSource | null = null
  let end = () => {}
  const change = () => {
    const now = useHa.getState().source
    if (now === source) return
    end()
    source = now
    const { way } = useUpdate.getState()
    end = now?.kind === 'live' && way ? follow(now, way === 'integration') : () => {}
  }
  change()
  const stop = useHa.subscribe((s, last) => {
    change()
    // Home Assistant has started again, maybe with a newer integration
    if (last.offline && !s.offline) void lookForUpdate()
  })
  return () => {
    stop()
    end()
  }
}
