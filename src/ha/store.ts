import { create } from 'zustand'
import { DEMO_SNAPSHOT } from '@/demo/snapshot'
import { t } from '@/i18n'
import { unitsOfHome, useUnitSettings } from '@/model/units'
import { createDemoSource, hasDemoExtras, isDemoExtra, onDemoExtras } from './demoSource'
import { servedByHomeAssistant } from './embed'
import { followRegistry } from './followRegistry'
import { gather } from './gather'
import { clearSavedTokens, connectEmbedded, connectLive, hasSavedTokens, isAuthCallback } from './liveSource'
import { learnNames } from './names'
import type { Entities, HaRegistry, HaSource } from './types'
import { loadWords } from './words'

export type ConnStatus = 'idle' | 'connecting' | 'connected' | 'error'

export interface ConnSettings {
  mode: 'demo' | 'live'
  hassUrl: string
  /** Long-lived token, kept only when the user chooses "remember in this browser" */
  token: string | null
}

const SETTINGS_KEY = 'homescape-connection'
/** With the development proxy, Home Assistant is reachable on the same origin. */
export const PROXY_TARGET = __HA_PROXY_TARGET__
/** Served by Home Assistant itself (/local or ingress), Home Assistant is this origin and the default is to connect to it */
const DEFAULTS: ConnSettings = servedByHomeAssistant()
  ? { mode: 'live', hassUrl: location.origin, token: null }
  : { mode: 'demo', hassUrl: PROXY_TARGET ? location.origin : '', token: null }

function readSettings(): ConnSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (raw) return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<ConnSettings>) }
  } catch {
    /* storage unavailable */
  }
  return DEFAULTS
}

function writeSettings(s: ConnSettings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s))
  } catch {
    /* storage unavailable */
  }
}

interface HaState {
  status: ConnStatus
  error: string | null
  source: HaSource | null
  /** The home as it is shown: the present, or while the house log looks back a moment of the past (ui/logState.ts) */
  entities: Entities
  /** The home as it is now, whatever the screen shows: for everything that watches, reminds and acts */
  live: Entities
  registry: HaRegistry | null
  settings: ConnSettings
  /**
   * No connection to Home Assistant although one is set up: since when, and when the next attempt starts (null: one is
   * running, or the open connection reconnects by itself). The states on the screen may be old (ui/ConnectionBanner.tsx).
   */
  offline: { since: number; next: number | null } | null
  /** Short-lived notice (service error etc.) */
  notice: string | null
  /** Shown inside the Home Assistant frontend, on its connection (ha/embed.ts): no sign-in, no connection settings */
  embedded: boolean

  boot: () => Promise<void>
  connectDemo: () => Promise<void>
  connectLive: (hassUrl: string, token?: string | null, remember?: boolean) => Promise<void>
  /** Tries to connect again right away */
  retry: () => void
  disconnect: () => Promise<void>
  call: (domain: string, service: string, data: Record<string, unknown>) => Promise<void>
  clearNotice: () => void
  /** Attaches a source (demo, live, or a fake live source for tests) */
  attach: (source: HaSource) => Promise<void>
  /** Shows these devices as they were at a moment of the past; null: the present again */
  showPast: (past: Entities | null) => void
}

let unsubscribe: (() => void) | null = null
let offStatus: (() => void) | null = null
let registryWatch: ReturnType<typeof followRegistry> | null = null

/*
 * A tablet on the wall starts faster than Home Assistant after a power cut, and Home Assistant restarts now and then: when
 * it cannot be reached at the start, the app tries again by itself, first soon and then every half a minute. A connection
 * that was open and dropped is brought back by the library.
 */
const RETRY_S = [3, 5, 10, 20, 30]
let again: { run: () => void; timer: ReturnType<typeof setTimeout> } | null = null
/** Counts the connections that were asked for: an older one that answers late is dropped */
let asked = 0
/** The connection is started once per page */
let booted = false
const stopRetry = () => {
  asked += 1
  if (again) clearTimeout(again.timer)
  again = null
}
/** Errors that waiting does not solve: a refused sign-in, a missing address, https and http mixed, a failed login page */
const FINAL = [2, 4, 5, 6]

/*
 * Local simulation of the sample home: its objects can be toggled by clicking without linking anything to Home Assistant.
 * While connected to a live Home Assistant, the sample home's entities (us_) do not exist in the real home; while that home
 * is open, a separate demo source (ha/demoSource.ts) keeps them alive. They are merged with the live entities (the sample
 * home's first, so the first alarm and weather are its own), and commands to them never reach the real Home Assistant:
 * they are applied locally. Not needed on the demo connection (the demo source already carries them).
 */
let overlay: { source: HaSource; entities: Entities; off: () => void } | null = null
let mainEntities: Entities = {}

/** Is it a locally simulated entity of the sample home (demo or live connection)? In view mode a click toggles it directly */
export function isSimulated(entityId: string) {
  return isDemoExtra(entityId) && (useHa.getState().source?.kind === 'demo' || Boolean(overlay?.entities[entityId]))
}

/** The source that knows this entity: the simulation for the sample home's entities, else the connection (history, forecast, lists) */
export const sourceOf = (entityId: string): HaSource | null => (overlay?.entities[entityId] ? overlay.source : useHa.getState().source)
/** Source of the open home: the simulation while the sample home is open over a live connection */
export const homeSource = (): HaSource | null => overlay?.source ?? useHa.getState().source

function errorText(err: unknown) {
  if (err === 1) return t('Could not connect (the Home Assistant address is unreachable).')
  if (err === 2) return t('Authentication failed. Sign in again or check the token.')
  if (err === 3) return t('Connection lost.')
  if (err === 4) return t('The Home Assistant address is required.')
  if (err instanceof Error) return err.message
  return t('Unknown error.')
}

export const useHa = create<HaState>()((set, get) => {
  let past: Entities | null = null
  const merge = () => {
    const live = overlay ? { ...overlay.entities, ...mainEntities } : mainEntities
    set({ live, entities: past ? { ...live, ...past } : live })
  }
  /** On a live source, sets up the local simulation layer while the sample home is open, otherwise removes it */
  const syncOverlay = () => {
    const need = get().source?.kind === 'live' && hasDemoExtras()
    if (need && !overlay) {
      const source = createDemoSource({ areas: [], entities: [] })
      overlay = { source, entities: {}, off: () => {} }
      const o = overlay
      o.off = source.subscribe((e) => {
        o.entities = e
        merge()
      })
    } else if (!need && overlay) {
      overlay.off()
      overlay.source.close()
      overlay = null
      merge()
    }
  }
  onDemoExtras(syncOverlay)
  const attach = async (source: HaSource) => {
    unsubscribe?.()
    offStatus?.()
    registryWatch?.stop()
    registryWatch = null
    get().source?.close()
    mainEntities = {}
    past = null
    set({ source, status: 'connected', error: null, entities: {}, live: {}, offline: null })
    offStatus =
      source.onStatus?.((status) => {
        if (get().source !== source) return
        if (status === 'ready') {
          set({ offline: null, status: 'connected', error: null })
          registryWatch?.missed()
        } else if (status === 'lost') set({ offline: get().offline ?? { since: Date.now(), next: null } })
        else set({ status: 'error', error: errorText(2) })
      }) ?? null
    const show = (entities: Entities) => {
      mainEntities = entities
      merge()
    }
    if (source.kind === 'live') {
      const states = gather(show)
      const off = source.subscribe(states.push)
      unsubscribe = () => {
        off()
        states.stop()
      }
    } else unsubscribe = source.subscribe(show)
    syncOverlay()
    // Units follow Home Assistant; the answer of a connection that was replaced meanwhile is ignored
    useUnitSettings.getState().setHome(null)
    void source.lengthUnit?.().then(
      (length) => {
        if (get().source === source) useUnitSettings.getState().setHome(unitsOfHome(length))
      },
      () => {},
    )
    void loadWords(undefined)
    learnNames(null)
    let known: HaRegistry | null = null
    const readRegistry = async () => {
      const registry = await source.registry()
      // Read again after a change in Home Assistant, which often is none of ours: everything built on it would be worked out again
      if (get().source !== source || (known && JSON.stringify(registry) === JSON.stringify(known))) return
      known = registry
      // The names of parts and the keys of the integrations are there before anything reads the registry (friendlyName,
      // keyName); the texts of the states come a moment later: what is on the screen already is drawn again with them
      const renamed = learnNames(registry).filter((id) => mainEntities[id])
      const words = loadWords(source.message, registry.entityWords)
      if (renamed.length) mainEntities = { ...mainEntities, ...Object.fromEntries(renamed.map((id) => [id, { ...mainEntities[id] }])) }
      set({ registry })
      if (renamed.length) merge()
      void words.then(
        (got) => {
          if (!got || get().source !== source) return
          mainEntities = Object.fromEntries(Object.entries(mainEntities).map(([id, e]) => [id, { ...e }]))
          merge()
        },
        () => {},
      )
    }
    try {
      await readRegistry()
    } catch {
      // Non-admin users may not be able to read the registry; the plan still works.
      set({ registry: null, notice: t('Could not read the area list; you can match rooms by hand.') })
    }
    if (source.kind === 'live' && get().source === source) registryWatch = followRegistry(source, readRegistry)
  }

  return {
    status: 'idle',
    error: null,
    source: null,
    entities: {},
    live: {},
    registry: null,
    settings: readSettings(),
    offline: null,
    notice: null,
    embedded: false,

    boot: async () => {
      // Once per page: in development React runs effects twice, and the code of the login page works only once
      if (booted) return
      booted = true
      // Inside Home Assistant: the frontend's own connection (falls back to the usual ways if it fails)
      try {
        set({ status: 'connecting', error: null })
        const host = await connectEmbedded()
        if (host) {
          set({ embedded: true })
          return await attach(host)
        }
      } catch {
        set({ embedded: false })
      }
      const s = get().settings
      if (isAuthCallback()) return get().connectLive(s.hassUrl || location.origin)
      // A token that is stored was to be remembered: it stays
      if (s.mode === 'live' && s.hassUrl && (s.token || hasSavedTokens())) return get().connectLive(s.hassUrl, s.token, Boolean(s.token))
      // Opened from Home Assistant's own address: sign in through Home Assistant there
      if (servedByHomeAssistant() && s.mode === 'live') return get().connectLive(s.hassUrl || location.origin)
      return get().connectDemo()
    },

    connectDemo: async () => {
      stopRetry()
      await attach(createDemoSource(DEMO_SNAPSHOT))
      const settings = { ...get().settings, mode: 'demo' as const }
      writeSettings(settings)
      set({ settings })
    },

    connectLive: async (hassUrl, token, remember = false) => {
      stopRetry()
      const mine = asked
      const settings: ConnSettings = { mode: 'live', hassUrl, token: token && remember ? token : null }
      writeSettings(settings)
      set({ settings, offline: null })
      const go = async (tries: number) => {
        const { offline } = get()
        set({ status: 'connecting', error: null, offline: offline && { ...offline, next: null } })
        try {
          const source = await connectLive({ hassUrl, token: token ?? undefined })
          if (asked !== mine) return source.close()
          again = null
          await attach(source)
        } catch (err) {
          if (asked !== mine) return
          again = null
          set({ status: 'error', error: errorText(err) })
          if (FINAL.includes(err as number)) return set({ offline: null })
          const wait = RETRY_S[Math.min(tries, RETRY_S.length - 1)] * 1000
          const run = () => {
            if (again) clearTimeout(again.timer)
            again = null
            void go(tries + 1)
          }
          again = { run, timer: setTimeout(run, wait) }
          set({ offline: { since: get().offline?.since ?? Date.now(), next: Date.now() + wait } })
        }
      }
      await go(0)
    },

    retry: () => again?.run(),

    disconnect: async () => {
      clearSavedTokens()
      const settings = { ...get().settings, mode: 'demo' as const, token: null }
      writeSettings(settings)
      set({ settings })
      await get().connectDemo()
    },

    call: async (domain, service, data) => {
      // The sample home's entities are local (never sent to the real Home Assistant)
      const ids = Array.isArray(data.entity_id) ? (data.entity_id as string[]) : typeof data.entity_id === 'string' ? [data.entity_id] : []
      const source = overlay && ids.length && ids.every((id) => overlay!.entities[id]) ? overlay.source : get().source
      if (!source) return
      try {
        await source.callService(domain, service, data)
      } catch (err) {
        set({ notice: t('Could not send the command: {error}', { error: errorText(err) }) })
      }
    },

    clearNotice: () => set({ notice: null }),
    attach,
    showPast: (was) => {
      past = was
      merge()
    },
  }
})
