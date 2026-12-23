import {
  callService,
  createConnection,
  createLongLivedTokenAuth,
  ERR_INVALID_AUTH,
  getAuth,
  subscribeEntities,
  type AuthData,
  type Connection,
} from 'home-assistant-js-websocket'
import { t } from '@/i18n'
import { hostConnection, servedByHomeAssistant } from './embed'
import { subscribeTo } from './subscription'
import type { Entities, HaArea, HaFloor, HaRegistry, HaSource } from './types'

/*
 * Live source: the Home Assistant WebSocket API.
 * Two ways to sign in: Home Assistant's own login page (OAuth, recommended) or a
 * long-lived token the user created. The code never sees a password.
 */

const TOKENS_KEY = 'homescape-auth'

/**
 * Served by Home Assistant itself, the Home Assistant frontend's own tokens (same origin, same OAuth client id) are reused,
 * so a user who is signed in to Home Assistant in this browser does not sign in again.
 */
const HA_FRONTEND_TOKENS_KEY = 'hassTokens'

function loadTokens(): Promise<AuthData | null | undefined> {
  try {
    const raw = localStorage.getItem(TOKENS_KEY) ?? (servedByHomeAssistant() ? localStorage.getItem(HA_FRONTEND_TOKENS_KEY) : null)
    return Promise.resolve(raw ? (JSON.parse(raw) as AuthData) : undefined)
  } catch {
    return Promise.resolve(undefined)
  }
}

function saveTokens(data: AuthData | null) {
  try {
    if (data) localStorage.setItem(TOKENS_KEY, JSON.stringify(data))
    else localStorage.removeItem(TOKENS_KEY)
  } catch {
    /* storage unavailable: sign-in is asked again on every start */
  }
}

export function clearSavedTokens() {
  saveTokens(null)
}

export function hasSavedTokens() {
  try {
    return Boolean(localStorage.getItem(TOKENS_KEY))
  } catch {
    return false
  }
}

export function isAuthCallback() {
  return new URLSearchParams(location.search).has('auth_callback')
}

interface RegEntity {
  entity_id: string
  area_id: string | null
  device_id: string | null
  hidden_by: string | null
  disabled_by: string | null
  entity_category: string | null
  platform?: string
  translation_key?: string | null
  options?: { vacuum?: { area_mapping?: Record<string, string[]> | null } } | null
}

/** Areas a robot vacuum can clean on their own (at least one room of its map belongs to them) */
function mappedAreas(e: RegEntity): string[] {
  const map = e.options?.vacuum?.area_mapping
  return map ? Object.keys(map).filter((area) => map[area]?.length) : []
}

/** Without a session this goes to Home Assistant's login page, which comes back with a code in the address */
async function signIn(hassUrl: string) {
  const ask = () => getAuth({ hassUrl, saveTokens, loadTokens })
  if (!isAuthCallback()) return ask()
  const dropCode = () => history.replaceState(null, '', location.pathname)
  try {
    const auth = await ask()
    dropCode()
    return auth
  } catch (err) {
    // Not reached: the next try needs the code
    if (err !== ERR_INVALID_AUTH) throw err
    // A code works once: a page opened again with its old address (a restored tab) goes on with the session saved then
    dropCode()
    if (!hasSavedTokens()) throw err
    return ask()
  }
}

export async function connectLive(opts: { hassUrl: string; token?: string }): Promise<HaSource> {
  const hassUrl = opts.hassUrl.replace(/\/$/, '')
  const auth = opts.token ? createLongLivedTokenAuth(hassUrl, opts.token) : await signIn(hassUrl)

  let conn
  try {
    conn = await createConnection({ auth })
  } catch (err) {
    if (err === ERR_INVALID_AUTH) clearSavedTokens()
    throw err
  }

  return sourceFromConnection(conn, hostLabel(hassUrl), true, hassUrl)
}

const hostLabel = (hassUrl: string) => {
  try {
    return new URL(hassUrl).host
  } catch {
    return hassUrl
  }
}

/**
 * Inside the Home Assistant frontend (app panel or Webpage dashboard, ha/embed.ts): uses the frontend's own connection,
 * so there is no sign-in. Returns null when Homescape is not shown inside Home Assistant.
 */
export async function connectEmbedded(): Promise<HaSource | null> {
  const host = hostConnection()
  if (!host) return null
  const { auth, conn } = await host
  return sourceFromConnection(conn, `${t('Home Assistant')} · ${hostLabel(auth.data.hassUrl)}`, false, auth.data.hassUrl)
}

/**
 * A source on an open connection; `owned` connections are closed with the source (the frontend's own one is not). hassUrl:
 * Home Assistant's address, for pictures and video (the app may be opened from another origin).
 */
function sourceFromConnection(conn: Connection, label: string, owned: boolean, hassUrl: string): HaSource {
  return {
    kind: 'live',
    label,
    subscribe(cb) {
      return subscribeEntities(conn, (ents) => cb(ents as unknown as Entities))
    },
    async callService(domain, service, data) {
      await callService(conn, domain, service, data)
    },
    async registry(): Promise<HaRegistry> {
      const [areas, ents, devices, floors] = await Promise.all([
        conn.sendMessagePromise<HaArea[]>({ type: 'config/area_registry/list' }),
        conn.sendMessagePromise<RegEntity[]>({ type: 'config/entity_registry/list' }),
        conn.sendMessagePromise<{ id: string; area_id: string | null; manufacturer?: string | null; model?: string | null }[]>({ type: 'config/device_registry/list' }),
        // Home Assistant has floors since 2024.4
        conn.sendMessagePromise<HaFloor[]>({ type: 'config/floor_registry/list' }).catch(() => []),
      ])
      const deviceArea = new Map(devices.map((d) => [d.id, d.area_id]))
      const deviceModel = new Map(devices.filter((d) => d.model).map((d) => [d.id, [d.manufacturer, d.model].filter(Boolean).join(' ')]))
      return {
        areas: areas.map(({ area_id, name, icon, floor_id }) => ({ area_id, name, icon, floor_id })),
        floors: floors.map(({ floor_id, name, level }) => ({ floor_id, name, level })),
        entityArea: Object.fromEntries(ents.map((e) => [e.entity_id, e.area_id ?? (e.device_id ? deviceArea.get(e.device_id) ?? null : null)])),
        skip: ents.filter((e) => e.hidden_by || e.disabled_by || e.entity_category).map((e) => e.entity_id),
        entityModel: Object.fromEntries(ents.flatMap((e) => (e.device_id && deviceModel.has(e.device_id) ? [[e.entity_id, deviceModel.get(e.device_id)!]] : []))),
        entityDevice: Object.fromEntries(ents.flatMap((e) => (e.device_id ? [[e.entity_id, e.device_id]] : []))),
        entityWords: Object.fromEntries(ents.flatMap((e) => (e.platform && e.translation_key && !e.disabled_by ? [[e.entity_id, `${e.platform}.${e.translation_key}`]] : []))),
        playerPlatform: Object.fromEntries(ents.flatMap((e) => (e.platform && e.entity_id.startsWith('media_player.') ? [[e.entity_id, e.platform]] : []))),
        cleanAreas: Object.fromEntries(ents.flatMap((e) => (mappedAreas(e).length ? [[e.entity_id, mappedAreas(e)]] : []))),
      }
    },
    async lengthUnit() {
      const config = await conn.sendMessagePromise<{ unit_system?: { length?: string } } | null>({ type: 'get_config' })
      return config?.unit_system?.length ?? null
    },
    url(path) {
      try {
        return new URL(path, hassUrl).href
      } catch {
        return path
      }
    },
    message: (msg) => conn.sendMessagePromise(msg),
    listen: (msg, cb, once) => subscribeTo(conn, msg, cb, once),
    onStatus(cb) {
      const lost = () => cb('lost')
      const ready = () => cb('ready')
      const denied = () => cb('denied')
      conn.addEventListener('disconnected', lost)
      conn.addEventListener('ready', ready)
      conn.addEventListener('reconnect-error', denied)
      return () => {
        conn.removeEventListener('disconnected', lost)
        conn.removeEventListener('ready', ready)
        conn.removeEventListener('reconnect-error', denied)
      }
    },
    userData: {
      async get(key) {
        const r = await conn.sendMessagePromise<{ value?: unknown } | null>({ type: 'frontend/get_user_data', key })
        return r?.value ?? null
      },
      async set(key, value) {
        await conn.sendMessagePromise({ type: 'frontend/set_user_data', key, value })
      },
      async owner() {
        try {
          const user = await conn.sendMessagePromise<{ id?: string } | null>({ type: 'auth/current_user' })
          return user?.id ?? null
        } catch {
          return null
        }
      },
      async subscribe(key, cb) {
        try {
          return await subscribeTo<{ value?: unknown } | null>(conn, { type: 'frontend/subscribe_user_data', key }, (m) => cb(m?.value ?? null))
        } catch {
          return null
        }
      },
    },
    close() {
      if (owned) conn.close()
    },
  }
}
