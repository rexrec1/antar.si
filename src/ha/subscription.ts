import type { Connection } from 'home-assistant-js-websocket'
import type { HaMessage } from './types'

/** Between two tries (ms) */
const WAIT = 15_000

/**
 * A subscription that outlives a restart of Home Assistant. The library takes each one up again when the connection is back,
 * but only once, and a Home Assistant that has just started does not know its weather yet: a tablet that stays open would
 * show the same forecast for weeks. Here it is tried until it works. Resolves with the function that ends it; rejects when
 * Home Assistant refuses it the first time (it does not know the command). once: a lost connection ends it (a video).
 */
export const subscribeTo = <T>(conn: Pick<Connection, 'subscribeMessage' | 'addEventListener' | 'removeEventListener'>, msg: HaMessage, cb: (event: T) => void, once = false, wait = WAIT) =>
  new Promise<() => void>((resolve, reject) => {
    let off: (() => Promise<void>) | null = null
    let ended = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const go = (first = false) => {
      clearTimeout(timer)
      conn.subscribeMessage<T>(cb, msg, { resubscribe: false }).then(
        (stop) => {
          if (ended) return void stop().catch(() => {})
          off = stop
          resolve(end)
        },
        (err: unknown) => {
          if (ended) return
          if (!first) timer = setTimeout(() => go(), wait)
          else {
            end()
            reject(err)
          }
        },
      )
    }
    const lost = () => {
      // It is known by its number on that connection: on the next one the number belongs to somebody else's
      off = null
      clearTimeout(timer)
    }
    const again = () => go()
    const end = () => {
      ended = true
      clearTimeout(timer)
      conn.removeEventListener('disconnected', lost)
      conn.removeEventListener('ready', again)
      void off?.().catch(() => {})
      off = null
    }
    conn.addEventListener('disconnected', lost)
    if (!once) conn.addEventListener('ready', again)
    go(true)
  })
