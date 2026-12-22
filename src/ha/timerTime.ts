import type { HassEntity } from './types'

/* Lengths of timers: reading and writing them as Home Assistant does, and what a timer says right now */

/** "0:05:00", "5:00", "1 day, 2:00:00" or seconds, in milliseconds */
export function spanOf(v: unknown): number | null {
  if (typeof v === 'number') return v * 1000
  const m = /^(?:(\d+) days?, )?(?:(\d+):)?(\d+):(\d+)/.exec(String(v ?? ''))
  return m ? ((Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0)) * 3600 + Number(m[3]) * 60 + Number(m[4])) * 1000 : null
}

const two = (n: number) => String(n).padStart(2, '0')
/** 4:59, 1:05:00; rounded up, so a timer of five minutes starts at 5:00 and ends when it says 0:00 */
export function spanText(ms: number): string {
  const s = Math.ceil(ms / 1000 - 0.05)
  const h = Math.floor(s / 3600)
  return h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`
}

export interface TimerNow {
  e: HassEntity
  state: 'idle' | 'active' | 'paused'
  /** Milliseconds until it rings (idle: its set length) */
  left: number
  whole: number
}

export function timerNow(e: HassEntity, now = Date.now()): TimerNow {
  const whole = spanOf(e.attributes.duration) ?? 0
  const state = e.state === 'active' || e.state === 'paused' ? e.state : 'idle'
  const ends = Date.parse(String(e.attributes.finishes_at ?? ''))
  const left = state === 'active' && Number.isFinite(ends) ? Math.max(0, ends - now) : state === 'idle' ? whole : (spanOf(e.attributes.remaining) ?? whole)
  return { e, state, left, whole: Math.max(whole, left) }
}

/** "00:05:00", as Home Assistant writes and reads lengths */
export const spanClock = (ms: number) => `${two(Math.floor(ms / 3_600_000))}:${two(Math.floor(ms / 60_000) % 60)}:${two(Math.floor(ms / 1000) % 60)}`
