import { useEffect, useMemo, useReducer } from 'react'
import { create } from 'zustand'
import { isUnavailable } from './derive'
import { useHa } from './store'
import { spanClock, type TimerNow, timerNow } from './timerTime'
import type { HassEntity } from './types'

/*
 * Timers of Home Assistant (timer.*). They run there, so every tablet and speaker counts the same; here they are shown,
 * started, paused and stopped. A timer that runs out rings (useTimerBell) until someone presses it, when somebody started it.
 */

const service = (id: string, name: string, data: Record<string, unknown> = {}) => void useHa.getState().call('timer', name, { entity_id: id, ...data })
/** Starts a timer with a length (null: its own), or lets a paused one go on */
export const startTimer = (id: string, ms: number | null = null) => service(id, 'start', ms == null ? {} : { duration: spanClock(ms) })
export const pauseTimer = (id: string) => service(id, 'pause')
export const stopTimer = (id: string) => service(id, 'cancel')

type State = Pick<ReturnType<typeof useHa.getState>, 'entities' | 'registry'>
/** Not one that is hidden in Home Assistant */
const isTimer = (s: State, id: string) => id.startsWith('timer.') && !s.registry?.skip.includes(id)

/** Ids of the timers as one text (a stable value for the selector) */
const ids = (s: State) =>
  Object.keys(s.entities)
    .filter((id) => isTimer(s, id) && !isUnavailable(s.entities[id]))
    .sort()
    .join(',')

/**
 * Whether somebody started it, here or elsewhere in Home Assistant. Automations count down with timers too (a light that goes
 * off after two minutes): nobody waits for those, so they stand in the list, but neither ring nor show on the chip and the clock.
 */
export const isAwaited = (e: HassEntity) => (e.state === 'active' || e.state === 'paused') && (!e.context || Boolean(e.context.user_id))

/** Every timer, the one that rings first in front, those of automations behind, idle ones last; counts down every second while one runs */
export function useTimers(): TimerNow[] {
  const list = useHa(ids)
  const entities = useHa((s) => s.entities)
  const [beat, next] = useReducer((n: number) => n + 1, 0)
  const running = list !== '' && list.split(',').some((id) => entities[id]?.state === 'active')
  useEffect(() => {
    if (!running) return
    const timer = setInterval(next, 1000)
    return () => clearInterval(timer)
  }, [running])
  return useMemo(() => {
    void beat
    const rank = (x: TimerNow) => (x.state === 'idle' ? 3 : !isAwaited(x.e) ? 2 : x.state === 'paused' ? 1 : 0)
    return (list ? list.split(',') : []).flatMap((id) => (entities[id] ? [timerNow(entities[id])] : [])).sort((a, b) => rank(a) - rank(b) || a.left - b.left)
  }, [list, entities, beat])
}

/** Timers that ran out and wait for a press */
export const useRinging = create<{ ids: string[]; add: (id: string) => void; stop: (id: string) => void }>((set) => ({
  ids: [],
  add: (id) => set((s) => (s.ids.includes(id) ? s : { ids: [...s.ids, id] })),
  stop: (id) => set((s) => ({ ids: s.ids.filter((x) => x !== id) })),
}))

/** Watches for timers that run out (a stopped one does not ring) */
export function useTimerBell() {
  useEffect(
    () =>
      useHa.subscribe((s, p) => {
        if (s.entities === p.entities) return
        for (const id in s.entities) {
          if (!isTimer(s, id)) continue
          const was = p.entities[id]
          const is = s.entities[id]
          if (!was || was === is) continue
          if (is.state === 'active') useRinging.getState().stop(id)
          else if (was.state === 'active' && is.state === 'idle' && isAwaited(was) && Date.parse(String(was.attributes.finishes_at ?? '')) <= Date.now() + 1500) useRinging.getState().add(id)
        }
      }),
    [],
  )
}
