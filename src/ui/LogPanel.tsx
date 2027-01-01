import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { createElement, memo, useEffect, useRef } from 'react'
import { useShownTime } from '@/ha/shownTime'
import { useHa } from '@/ha/store'
import { t } from '@/i18n'
import { LOG_KINDS, type LogEntry } from '@/model/houseLog'
import { useLayout } from '@/model/layoutStore'
import { itemName } from './Bindings'
import { mainButton, panel } from './cardStyles'
import { tick } from './haptics'
import { FILTER_ICON, FILTER_NAME, LOG_TINT, logClock, logDay, logFact, logIcon, logRoom, logTitle, logUntil } from './logText'
import { closeLog, dayAfter, DAYS_BACK, goTo, type LogFilter, midnight, retryLog, showDay, useLog } from './logState'
import { PersonAvatar } from './PersonAvatar'
import { useClock } from './useClock'
import { useWhereabouts } from './useHousehold'
import { listOf, useLogList, useLogScope } from './useLogView'
import { useWheelScrollX } from './useWheelScrollX'
import { openVisitor, useVisits, type Visit, visitOf } from './visitors'

/*
 * What happened at home on a day (ui/logState.ts): the newest first, by kind, by day, of the whole home or of the thing or
 * room that is selected in it. A press on a line takes the 3D home there: its floor, its room, that moment.
 */

/** nth: the place of the person in the household, which gives them their color; visit: who rang, when there is a picture */
const Row = memo(function Row({ x, now, today, ahead, photo, nth, visit }: { x: LogEntry; now: boolean; today: boolean; ahead: boolean; photo: string | null; nth: number; visit?: Visit }) {
  const ref = useRef<HTMLButtonElement>(null)
  // The line of the moment that is shown stays in sight while the day runs by
  useEffect(() => {
    if (now) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [now])
  const more = [logFact(x), logUntil(x, today), logRoom(x)].filter(Boolean).join(' · ')
  return (
    <li className="flex items-center gap-1">
      <button
        ref={ref}
        type="button"
        data-log-entry={x.kind}
        data-what={x.what}
        aria-current={now || undefined}
        onClick={() => goTo(x)}
        className={`flex min-h-14 min-w-0 flex-1 touch-manipulation items-center gap-3 rounded-2xl px-2 py-1.5 text-left transition-[background-color,opacity] ${now ? 'bg-surface-2' : 'hover:bg-surface-2'} ${ahead ? 'opacity-45' : ''}`}
      >
        <span className="w-[4.1em] shrink-0 text-right text-[13px] font-semibold tabular-nums text-ink-2">{logClock(x.at)}</span>
        {x.kind === 'people' ? (
          <PersonAvatar name={logTitle(x)} photo={photo} index={Math.max(0, nth)} className="size-9 text-[12px]" />
        ) : (
          <span className="tinted grid size-9 shrink-0 place-items-center rounded-full" style={{ '--tint': x.danger ? 'var(--miss)' : LOG_TINT[x.kind] } as React.CSSProperties}>
            {createElement(logIcon(x), { size: 17 })}
          </span>
        )}
        <span className="min-w-0 flex-1 leading-snug">
          <span className="block truncate text-[14.5px] font-semibold">{logTitle(x)}</span>
          <span className={`block truncate text-[12.5px] ${x.danger ? 'font-semibold text-miss' : 'text-ink-2'}`}>{more}</span>
        </span>
      </button>
      {visit && (
        <button
          type="button"
          data-visitor={visit.id}
          onClick={() => (tick(), openVisitor(visit.id))}
          title={t('Show the picture')}
          aria-label={t('Show the picture')}
          className={`mr-1 h-12 w-[68px] shrink-0 touch-manipulation overflow-hidden rounded-xl ring-1 ring-line transition-opacity ${ahead ? 'opacity-45' : ''}`}
        >
          <img src={visit.thumb} alt="" draggable={false} className="size-full object-cover" />
        </button>
      )}
    </li>
  )
})

function Head({ day, today }: { day: number; today: number }) {
  const arrow = 'grid size-11 shrink-0 touch-manipulation place-items-center rounded-full bg-surface-2 text-ink-2 hover:text-ink disabled:opacity-35'
  return (
    <div className="flex items-center gap-2 px-4 pb-3 pt-4 flat:w-80 flat:shrink-0 flat:py-2">
      <button type="button" id="log-day-before" disabled={day <= dayAfter(today, -DAYS_BACK)} onClick={() => showDay(dayAfter(day, -1))} className={arrow} title={t('The day before')} aria-label={t('The day before')}>
        <ChevronLeft size={19} />
      </button>
      <div className="min-w-0 flex-1 text-center leading-tight">
        <h2 className="truncate text-[12.5px] font-medium text-ink-2">{t('House log')}</h2>
        <p id="log-day" aria-live="polite" className="truncate text-[17px] font-semibold tracking-[-0.01em] first-letter:uppercase">
          {logDay(day, today)}
        </p>
      </div>
      <button type="button" id="log-day-after" disabled={day >= today} onClick={() => showDay(dayAfter(day, 1))} className={arrow} title={t('The day after')} aria-label={t('The day after')}>
        <ChevronRight size={19} />
      </button>
      <button type="button" id="log-panel-close" onClick={closeLog} className="grid size-11 shrink-0 touch-manipulation place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink" title={t('Close the house log')} aria-label={t('Close the house log')}>
        <X size={18} />
      </button>
    </div>
  )
}

function Filters({ counts }: { counts: Record<LogFilter, number> }) {
  const filter = useLog((s) => s.filter)
  const row = useWheelScrollX<HTMLDivElement>()
  return (
    <div ref={row} data-wheel-row="log" role="group" aria-label={t('What the log shows')} className="flex shrink-0 gap-1.5 overflow-x-auto px-4 pb-2 [scrollbar-width:none] flat:min-w-0 flat:flex-1 flat:py-2 flat:pl-0">
      {(['main', ...LOG_KINDS] as LogFilter[]).map((f) => {
        const Icon = f === 'main' ? null : FILTER_ICON[f]
        const on = filter === f
        return (
          <button
            key={f}
            type="button"
            data-log-filter={f}
            aria-pressed={on}
            onClick={() => useLog.setState({ filter: f })}
            className={`flex h-11 shrink-0 touch-manipulation items-center gap-2 rounded-full px-3.5 text-[13px] font-semibold ${on ? 'bg-ink text-surface' : 'bg-surface-2 text-ink-2 hover:text-ink'}`}
          >
            {Icon && <Icon size={16} style={on ? undefined : { color: `color-mix(in oklab, ${LOG_TINT[f as keyof typeof LOG_TINT]} 72%, var(--ink))` }} />}
            {FILTER_NAME[f]}
            <span className={`tabular-nums ${on ? 'opacity-70' : 'text-ink-3'}`}>{counts[f]}</span>
          </button>
        )
      })}
    </div>
  )
}

export default function LogPanel() {
  const day = useLog((s) => s.day)
  const status = useLog((s) => s.status)
  const entries = useLog((s) => s.entries)
  const kept = useLog((s) => (s.data ? s.data.rows.size > 0 : true))
  const list = useLogList()
  const scope = useLogScope()
  const people = useWhereabouts(true)
  const visits = useVisits()
  const today = midnight(useClock().getTime())
  // The line of the shown moment: the last one that has happened by then
  const here = useShownTime((s) => (s.at == null ? null : (list.find((x) => x.at <= s.at!)?.key ?? '')))
  const at = here == null ? -1 : list.findIndex((x) => x.key === here)
  const counts = Object.fromEntries((['main', ...LOG_KINDS] as LogFilter[]).map((f) => [f, listOf(entries, f, scope).length])) as Record<LogFilter, number>
  const of = useHa((s) => (scope?.item ? itemName(scope.item, s.live[scope.item.entityId ?? '']) : (scope?.room?.name ?? null)))
  return (
    <section id="log-panel" aria-label={t('House log')} className={panel}>
      {/* On a phone that lies on its side both share a row, or no line of the list would be left */}
      <div className="shrink-0 flat:flex">
        <Head day={day} today={today} />
        <Filters counts={counts} />
      </div>
      {of && (
        <div className="px-4 pb-2">
          <button
            type="button"
            id="log-scope"
            onClick={() => useLayout.getState().select(null)}
            title={t('Show the whole home')}
            className="flex h-11 max-w-full touch-manipulation items-center gap-2 rounded-full bg-brand-50 pl-4 pr-3 text-[13px] font-semibold text-brand"
          >
            <span className="truncate">{t('Only: {name}', { name: of })}</span>
            <X size={16} className="shrink-0" />
          </button>
        </div>
      )}
      <ul id="log-list" data-status={status} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3">
        {list.map((x, i) => {
          const nth = x.kind === 'people' ? people.findIndex((w) => w.person.entity === x.ids[0]) : -1
          return <Row key={x.key} x={x} now={i === at} today={day === today} ahead={here != null && (at < 0 || i < at)} photo={people[nth]?.photo ?? null} nth={nth} visit={visitOf(x, visits)} />
        })}
        {!list.length && status === 'loading' && [0, 1, 2, 3].map((i) => <li key={i} className="mx-2 my-2 h-12 animate-pulse rounded-2xl bg-surface-2" aria-hidden />)}
        {!list.length && status === 'ready' && (
          <li className="px-3 py-6 text-center text-[13.5px] text-ink-2">{kept ? t('Nothing happened that belongs here.') : t('Home Assistant has nothing stored for this day.')}</li>
        )}
        {!scope && status === 'ready' && list.length > 0 && <li className="px-4 pb-2 pt-4 text-center text-[12.5px] text-balance text-ink-3">{t('Press a room or a device in the home to see only what happened there.')}</li>}
        {status === 'failed' && (
          <li className="grid justify-items-center gap-3 px-3 py-6 text-center text-[13.5px] text-ink-2">
            {t('The history could not be read from Home Assistant.')}
            <button type="button" id="log-retry" onClick={retryLog} className={mainButton}>
              {t('Try again')}
            </button>
          </li>
        )}
      </ul>
    </section>
  )
}
