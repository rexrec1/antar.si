import { BellRing, Pause, Play, Square, Timer } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { play } from '@/audio/engine'
import { friendlyName } from '@/ha/derive'
import { useHa } from '@/ha/store'
import { isAwaited, pauseTimer, startTimer, stopTimer, useRinging, useTimers } from '@/ha/timers'
import { spanText, type TimerNow, timerNow } from '@/ha/timerTime'
import type { HassEntity } from '@/ha/types'
import { formatNumber, t } from '@/i18n'
import { chipClass } from './chip'
import { thud, tick } from './haptics'
import { Popover } from './Popover'

/* Timers (ha/timers.ts): their chip over the scene, their rows, the large one in a card, and the bell when one runs out */

const MIN = 60_000
const PRESETS = [1, 3, 5, 10, 15, 30]

const round = 'grid size-11 shrink-0 touch-manipulation place-items-center rounded-full bg-surface-2 text-ink-2 transition-colors hover:text-ink active:bg-line'

/** Ring that empties while the time runs */
function Dial({ timer, size, children }: { timer: TimerNow; size: number; children?: React.ReactNode }) {
  const r = size / 2 - 3
  const c = 2 * Math.PI * r
  const share = timer.whole ? Math.min(1, timer.left / timer.whole) : 0
  const on = timer.state !== 'idle'
  return (
    <span className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={size > 80 ? 6 : 3} />
        {on && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={timer.state === 'active' ? 'var(--brand)' : 'var(--ink-3)'}
            strokeWidth={size > 80 ? 6 : 3}
            strokeLinecap="round"
            strokeDasharray={`${c * share} ${c}`}
            className="transition-[stroke-dasharray] duration-1000 ease-linear"
          />
        )}
      </svg>
      {children}
    </span>
  )
}

function Buttons({ timer }: { timer: TimerNow }) {
  const id = timer.e.entity_id
  return (
    <span className="flex shrink-0 gap-1.5">
      {timer.state === 'active' ? (
        <button type="button" className={round} title={t('Pause')} aria-label={t('Pause')} data-timer-pause onClick={() => (tick(), pauseTimer(id))}>
          <Pause size={18} />
        </button>
      ) : (
        <button type="button" className={round} title={t('Start')} aria-label={t('Start')} data-timer-start onClick={() => (tick(), startTimer(id))}>
          <Play size={18} />
        </button>
      )}
      {timer.state !== 'idle' && (
        <button type="button" className={round} title={t('Stop')} aria-label={t('Stop')} data-timer-stop onClick={() => (tick(), stopTimer(id))}>
          <Square size={16} />
        </button>
      )}
    </span>
  )
}

/** Starts an idle timer with one of the usual lengths */
function Presets({ id }: { id: string }) {
  return (
    <span className="grid grid-cols-6 gap-1.5">
      {PRESETS.map((m) => (
        <button
          key={m}
          type="button"
          data-timer-minutes={m}
          onClick={() => (tick(), startTimer(id, m * MIN))}
          className="h-11 min-w-0 touch-manipulation truncate rounded-xl bg-surface-2 px-0.5 text-[12.5px] font-semibold text-ink-2 transition-colors hover:text-ink active:bg-line"
        >
          {t('{count} min', { count: formatNumber(m) })}
        </button>
      ))}
    </span>
  )
}

export function TimerRow({ timer }: { timer: TimerNow }) {
  const idle = timer.state === 'idle'
  return (
    <div className="grid gap-2 py-1.5" data-timer={timer.e.entity_id} data-timer-state={timer.state}>
      <div className="flex min-h-12 items-center gap-3">
        <Dial timer={timer} size={42}>
          <Timer size={18} className={timer.state === 'active' ? 'text-brand' : 'text-ink-3'} />
        </Dial>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-[13.5px] font-semibold">{friendlyName(timer.e)}</span>
          <span className={`block text-[12px] ${idle ? 'text-ink-3' : 'font-semibold tabular-nums text-ink-2'}`}>{timer.state === 'paused' ? t('Paused at {time}', { time: spanText(timer.left) }) : spanText(timer.left)}</span>
        </span>
        <Buttons timer={timer} />
      </div>
      {idle && <Presets id={timer.e.entity_id} />}
    </div>
  )
}

/** The timers in a list (chip and Dashboard) */
export function TimerList() {
  const timers = useTimers()
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] divide-y divide-line">
      {timers.map((x) => (
        <TimerRow key={x.e.entity_id} timer={x} />
      ))}
    </div>
  )
}

/** A timer in its own card */
export function TimerControl({ e }: { e: HassEntity }) {
  const timer = useTimers().find((x) => x.e.entity_id === e.entity_id) ?? timerNow(e)
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] justify-items-center gap-4" data-timer={e.entity_id} data-timer-state={timer.state}>
      <Dial timer={timer} size={190}>
        <span className="grid justify-items-center gap-1">
          <span className="text-[40px] font-semibold leading-none tracking-[-0.03em] tabular-nums">{spanText(timer.left)}</span>
          {timer.state === 'paused' && <span className="text-[13px] font-medium text-ink-2">{t('Paused')}</span>}
        </span>
      </Dial>
      <Buttons timer={timer} />
      {timer.state === 'idle' && (
        <div className="w-full">
          <Presets id={e.entity_id} />
        </div>
      )}
    </div>
  )
}

/** Chip over the scene: the time left of the next timer; just the icon while nobody waits for one. Hidden without timers. */
export function TimerChip() {
  const timers = useTimers()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  if (!timers.length) return null
  const first = timers.find((x) => isAwaited(x.e))
  const on = Boolean(first)
  return (
    <>
      <button ref={ref} type="button" id="kpi-timer" aria-expanded={open} title={t('Timers')} onClick={() => (tick(), setOpen((o) => !o))} className={`${chipClass} ${on ? '' : '!pr-2'}`}>
        <span className={`grid size-9 shrink-0 place-items-center rounded-full ${on ? 'tinted' : 'bg-surface-2 text-ink-2'}`} style={{ '--tint': 'var(--brand)' } as React.CSSProperties}>
          <Timer size={18} strokeWidth={2.2} />
        </span>
        <span className="sr-only">{t('Timers')} </span>
        {first && <span className="text-[15px] font-semibold tabular-nums">{spanText(first.left)}</span>}
      </button>
      {open && (
        <Popover anchor={ref} onClose={() => setOpen(false)} label={t('Timers')} width={360}>
          <p className="px-0.5 pb-1 text-[15px] font-semibold">{t('Timers')}</p>
          <TimerList />
        </Popover>
      )}
    </>
  )
}

/** The bell rings this often, for this long */
const EVERY = 2600
const LONGEST = 3 * MIN

/** A timer that ran out: over everything, with the bell, until it is pressed */
export function TimerDone() {
  const ids = useRinging((s) => s.ids)
  const names = useHa(useShallow((s) => ids.map((id) => (s.entities[id] ? friendlyName(s.entities[id]) : t('Timers')))))
  const rings = ids.length > 0
  useEffect(() => {
    if (!rings) return
    const ring = () => {
      play('timerDone', null)
      thud()
    }
    ring()
    const again = setInterval(ring, EVERY)
    const end = setTimeout(() => clearInterval(again), LONGEST)
    return () => {
      clearInterval(again)
      clearTimeout(end)
    }
  }, [rings])
  if (!rings) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[95] grid justify-items-center gap-2 p-4" role="alert">
      {ids.map((id, i) => (
        <div key={id} data-timer-done={id} className="pop-in pointer-events-auto flex w-full max-w-[460px] items-center gap-3 rounded-3xl bg-surface-solid p-3 shadow-(--shadow) ring-1 ring-line">
          <span className="tinted grid size-13 shrink-0 place-items-center rounded-full" style={{ '--tint': 'var(--brand)' } as React.CSSProperties}>
            <BellRing size={24} className="ring-shake" />
          </span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-[16px] font-semibold">{names[i]}</span>
            <span className="block text-[13px] text-ink-2">{t('Time is up')}</span>
          </span>
          <button type="button" data-timer-more title={t('One more minute')} onClick={() => (tick(), startTimer(id, MIN), useRinging.getState().stop(id))} className="h-12 shrink-0 touch-manipulation rounded-full bg-surface-2 px-4 text-[14px] font-semibold">
            {`+${spanText(MIN)}`}
          </button>
          <button type="button" data-timer-ok onClick={() => (tick(), useRinging.getState().stop(id))} className="h-12 shrink-0 touch-manipulation rounded-full bg-brand px-5 text-[14px] font-semibold text-on-brand">
            {t('Done')}
          </button>
        </div>
      ))}
    </div>
  )
}
