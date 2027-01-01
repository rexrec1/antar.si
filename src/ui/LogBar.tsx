import { Pause, Play, SkipBack, SkipForward, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useShownTime } from '@/ha/shownTime'
import { currentLang, t } from '@/i18n'
import type { LogKind } from '@/model/houseLog'
import type { PastDay } from '@/model/pastDay'
import { tick } from './haptics'
import { LOG_TINT, logClock, logDay, logFact, logTitle } from './logText'
import { closeLog, dayAfter, lastMoment, midnight, pause, play, seek, SPEEDS, step, toNow, useLog } from './logState'
import { usePanel } from './panelState'
import { useClock } from './useClock'
import { useHappening, useLogList } from './useLogView'

/*
 * The slider of the house log, in place of the room bar: it takes the 3D home to any moment of the day, runs the day by
 * like a film and goes from one event to the next. A tick for every event in the color of its kind; the night is shaded.
 */

/** A finger that comes this close to an event means it (px) */
const MAGNET = 6
/** While dragging the home follows at most this often (ms) */
const EVERY = 110
const MIN = 60_000

/** When the sun was down, as shares of the day */
function nights(data: PastDay | null, day: number, length: number): [number, number][] {
  const rows = data?.rows.get('sun.sun') ?? []
  return rows.flatMap((r, i) => (r.s === 'below_horizon' ? [[(r.t - day) / length, ((rows[i + 1]?.t ?? day + length) - day) / length] as [number, number]] : []))
}

function Track() {
  const { day, data } = useLog(useShallow((s) => ({ day: s.day, data: s.data })))
  const list = useLogList()
  const at = useShownTime((s) => s.at)
  const now = useClock().getTime()
  const length = dayAfter(day, 1) - day
  const last = lastMoment(day)
  const box = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<number | null>(null)
  const late = useRef<{ timer: number; sent: number; t: number }>({ timer: 0, sent: 0, t: 0 })
  useEffect(() => () => clearTimeout(late.current.timer), [])
  const time = drag ?? at ?? Math.min(now, last)
  const dark = useMemo(() => nights(data, day, length), [data, day, length])
  // One line for all events of a kind
  const ticks = useMemo(() => {
    const paths = new Map<LogKind, string>()
    for (const x of list) paths.set(x.kind, `${paths.get(x.kind) ?? ''}M${(((x.at - day) / length) * 1000).toFixed(2)} 0V10`)
    return [...paths]
  }, [list, day, length])

  /** The moment under the finger; close to an event the event itself */
  const under = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect()
    const t0 = day + Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * length
    const reach = (MAGNET / r.width) * length
    let best: number | null = null
    for (const x of list) if (Math.abs(x.at - t0) < reach && (best == null || Math.abs(x.at - t0) < Math.abs(best - t0))) best = x.at
    return Math.min(last, best != null ? best + 900 : t0)
  }
  const go = (to: number) => {
    const l = late.current
    clearTimeout(l.timer)
    l.t = to
    const wait = EVERY - (performance.now() - l.sent)
    const send = () => {
      l.sent = performance.now()
      seek(l.t)
    }
    if (wait <= 0) send()
    else l.timer = window.setTimeout(send, wait)
  }
  const end = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drag == null) return
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    clearTimeout(late.current.timer)
    seek(drag)
    setDrag(null)
  }
  const keys = (e: React.KeyboardEvent) => {
    const by: Record<string, number> = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageUp: 60, PageDown: -60 }
    const to = e.key === 'Home' ? day : e.key === 'End' ? last : by[e.key] != null ? time + by[e.key] * (e.shiftKey ? 6 : 1) * MIN : null
    if (to == null) return
    e.preventDefault()
    // The arrows would move the camera too
    e.stopPropagation()
    seek(to)
  }
  const place = (v: number) => `${Math.min(1, Math.max(0, (v - day) / length)) * 100}%`
  return (
    <div className="px-3 sm:px-4">
      <div
        ref={box}
        id="log-slider"
        role="slider"
        tabIndex={0}
        aria-label={t('Time of day')}
        aria-valuemin={0}
        aria-valuemax={1440}
        aria-valuenow={Math.round((time - day) / MIN)}
        aria-valuetext={logClock(time)}
        onKeyDown={keys}
        onPointerDown={(e) => {
          if (e.button > 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          pause()
          const to = under(e)
          setDrag(to)
          go(to)
        }}
        onPointerMove={(e) => {
          if (drag == null) return
          const to = under(e)
          setDrag(to)
          go(to)
        }}
        onPointerUp={end}
        onPointerCancel={end}
        className="relative h-9 cursor-pointer touch-none rounded-lg"
      >
        <div className="absolute inset-x-0 top-1.5 h-5 overflow-hidden rounded-md bg-surface-2">
          {dark.map(([a, b]) => (
            <span key={a} className="absolute inset-y-0 bg-(--after-dark)" style={{ left: `${a * 100}%`, width: `${(b - a) * 100}%` }} />
          ))}
          <svg viewBox="0 0 1000 10" preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden>
            {ticks.map(([kind, d]) => (
              <path key={kind} d={d} fill="none" strokeWidth={2} vectorEffect="non-scaling-stroke" style={{ stroke: LOG_TINT[kind] }} />
            ))}
          </svg>
          {/* What is still to come today */}
          {last < day + length - 1000 && <span className="absolute inset-y-0 right-0 bg-surface/70" style={{ left: place(last) }} />}
        </div>
        <span className="pointer-events-none absolute top-0 h-8 w-[3px] -translate-x-1/2 rounded-full bg-ink" style={{ left: place(time) }} data-log-thumb>
          <span className="absolute left-1/2 top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-ink bg-surface shadow-md" />
        </span>
      </div>
      <div className="relative h-4 text-[11.5px] tabular-nums text-ink-3" aria-hidden>
        {[0, 6, 12, 18, 24].map((h) => (
          <span key={h} className={`absolute whitespace-nowrap ${h === 0 ? '' : h === 24 ? '-translate-x-full' : '-translate-x-1/2'}`} style={{ left: `${(h / 24) * 100}%` }}>
            {new Date(2000, 0, 1, h).toLocaleTimeString(currentLang(), { hour: 'numeric', minute: '2-digit' })}
          </span>
        ))}
      </div>
    </div>
  )
}

const round = 'grid size-11 shrink-0 touch-manipulation place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink'

export default function LogBar() {
  const playing = useLog((s) => s.playing)
  const speed = useLog((s) => s.speed)
  const day = useLog((s) => s.day)
  // The clock of the picture, by the minute
  const minute = useShownTime((s) => (s.at == null ? null : Math.floor(s.at / MIN)))
  const clock = useClock().getTime()
  const happening = useHappening()
  const list = usePanel((s) => s.open)
  const today = midnight(clock)
  const past = minute != null
  return (
    <section id="log-bar" data-past={past || undefined} aria-label={t('Time of the house log')} className="glass pointer-events-auto absolute inset-x-2 bottom-2 z-30 rounded-[26px] pb-1.5 pt-1.5 sm:inset-x-4 sm:bottom-4">
      <div className="flex items-center gap-0.5 px-1.5 sm:gap-1">
        <button type="button" id="log-prev" onClick={() => step(-1)} className={round} title={t('The event before')} aria-label={t('The event before')}>
          <SkipBack size={18} />
        </button>
        <button
          type="button"
          id="log-play"
          aria-pressed={playing}
          onClick={() => {
            tick()
            if (playing) pause()
            else play()
          }}
          className="grid size-11 shrink-0 touch-manipulation place-items-center rounded-full bg-ink text-surface"
          title={playing ? t('Pause') : t('Play the day')}
          aria-label={playing ? t('Pause') : t('Play the day')}
        >
          {playing ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" className="translate-x-px" />}
        </button>
        <button type="button" id="log-next" onClick={() => step(1)} className={round} title={t('The event after')} aria-label={t('The event after')}>
          <SkipForward size={18} />
        </button>
        <div className="min-w-0 flex-1 px-1.5 leading-tight">
          <p className="flex items-baseline gap-2">
            <span id="log-time" className="shrink-0 text-[20px] font-semibold tabular-nums tracking-[-0.02em]">
              {logClock(past ? minute * MIN : clock)}
            </span>
            <span className="truncate text-[12.5px] text-ink-2 first-letter:uppercase">{past ? logDay(day, today) : t('Now')}</span>
          </p>
          <p id="log-caption" className="truncate text-[12.5px]" aria-live="off">
            {happening ? (
              <>
                <span className="font-semibold">{logTitle(happening)}</span> <span className="text-ink-2">{logFact(happening)}</span>
              </>
            ) : (
              <span className="text-ink-3">{past ? t('This is how it was') : t('Drag the slider back in time')}</span>
            )}
          </p>
        </div>
        <button
          type="button"
          id="log-speed"
          onClick={() => useLog.setState({ speed: SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] })}
          className={`${round} hidden text-[13.5px] font-semibold tabular-nums sm:grid`}
          title={t('Speed')}
          aria-label={t('Speed: {factor}×', { factor: speed })}
        >
          {speed}×
        </button>
        {past && (
          <button type="button" id="log-now" onClick={toNow} className="h-11 shrink-0 touch-manipulation rounded-full bg-brand px-4 text-[13px] font-semibold text-on-brand">
            {t('Now')}
          </button>
        )}
        {/* While the list is there it has the X */}
        {!list && (
          <button type="button" id="log-close" onClick={closeLog} className={round} title={t('Close the house log')} aria-label={t('Close the house log')}>
            <X size={18} />
          </button>
        )}
      </div>
      <Track />
    </section>
  )
}
