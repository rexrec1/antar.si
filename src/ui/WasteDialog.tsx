import { Bell, ChevronLeft, ChevronRight, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { currentLang, t, tc, tn } from '@/i18n'
import { uid } from '@/model/ids'
import { useLayout } from '@/model/layoutStore'
import type { WasteKind, WasteRound } from '@/model/types'
import { OWN, WASTE_KINDS } from '@/model/waste'
import { comesOn, dayKey, EVERY, type Every, keyDay, nextOf, roundOn, withEvery, without, withName, withRound } from '@/model/wasteRounds'
import { tick } from './haptics'
import { Switch } from './Switch'
import { useTablet } from './tablet'
import { useClock } from './useClock'
import { useWaste, wasteClock } from './waste'
import { BinIcon, binTint } from './WasteChip'

/*
 * The days of waste collection, entered in the app itself (Layout.waste, model/wasteRounds.ts): a press on a day of the
 * month, the bins that are emptied then, and how often that comes back. What Home Assistant knows from a calendar or a
 * sensor stands in the same month, to be seen, not changed.
 */

const NAME: Record<WasteKind, string> = {
  mixed: tc('waste', 'Mixed waste'),
  packaging: tc('waste', 'Packaging'),
  paper: tc('waste', 'Paper'),
  bio: tc('waste', 'Organic waste'),
  glass: tc('waste', 'Glass'),
  other: tc('waste', 'Other'),
}
const rhythm = (every: Every) =>
  every === 0 ? t('Once') : every === 1 ? t('Every week') : every === 'month' ? t('Every month') : tn(every, 'Every {count} weeks', 'Every {count} weeks')
const nameOf = (r: WasteRound) => (r.kind === 'other' && r.name ? r.name : NAME[r.kind])

const midnight = (ms: number) => new Date(ms).setHours(0, 0, 0, 0)
const monthOf = (ms: number, more = 0) => {
  const d = new Date(ms)
  return new Date(d.getFullYear(), d.getMonth() + more, 1).getTime()
}
/** The day weeks begin with where this device is: Sunday in the United States, Monday in most of Europe */
const firstWeekday = () => {
  try {
    const here = navigator.languages.find((l) => l.split('-')[0] === currentLang()) ?? currentLang()
    const locale = new Intl.Locale(here) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } }
    return (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1
  } catch {
    return 1
  }
}
/** The days a month shows: whole weeks, null before the first and after the last day */
function weeksOf(month: number): (number | null)[] {
  const d = new Date(month)
  const lead = (d.getDay() - (firstWeekday() % 7) + 7) % 7
  const count = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  const days = [...Array<null>(lead).fill(null), ...Array.from({ length: count }, (_, i) => new Date(d.getFullYear(), d.getMonth(), i + 1).getTime())]
  return [...days, ...Array<null>((7 - (days.length % 7)) % 7).fill(null)]
}
const say = (ms: number, options: Intl.DateTimeFormatOptions) => new Date(ms).toLocaleDateString(currentLang(), options)

const round = 'grid size-11 shrink-0 touch-manipulation place-items-center rounded-full bg-surface-2 text-ink-2 hover:text-ink disabled:opacity-35'

function Month({ month, day, rounds, today, onMonth, onDay }: { month: number; day: number | null; rounds: WasteRound[]; today: number; onMonth: (m: number) => void; onDay: (d: number) => void }) {
  const known = useWaste((s) => s.days)
  const weeks = weeksOf(month)
  const kindsOn = (d: number) => WASTE_KINDS.filter((k) => rounds.some((r) => r.kind === k && comesOn(r, d)) || known.some((x) => x.day === d && x.bins.some((b) => b.kind === k)))
  return (
    <section className="grid content-start gap-2" aria-label={t('Calendar')}>
      <div className="flex items-center gap-2">
        <button type="button" id="waste-month-back" className={round} disabled={month <= monthOf(today, -1)} onClick={() => (tick(), onMonth(monthOf(month, -1)))} title={t('Previous month')} aria-label={t('Previous month')}>
          <ChevronLeft size={19} />
        </button>
        <h3 className="min-w-0 flex-1 truncate text-center text-[16px] font-semibold first-letter:uppercase" data-waste-month={dayKey(month).slice(0, 7)}>
          {say(month, { month: 'long', year: 'numeric' })}
        </h3>
        <button type="button" id="waste-month-next" className={round} disabled={month >= monthOf(today, 14)} onClick={() => (tick(), onMonth(monthOf(month, 1)))} title={t('Next month')} aria-label={t('Next month')}>
          <ChevronRight size={19} />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1">
        {weeks.slice(7, 14).map((d, i) => (
          <span key={i} className="truncate pb-0.5 text-center text-[11.5px] font-semibold text-ink-3" aria-hidden>
            {say(d!, { weekday: 'short' })}
          </span>
        ))}
        {weeks.map((d, i) => {
          if (d == null) return <span key={i} />
          const kinds = kindsOn(d)
          const picked = d === day
          return (
            <button
              key={i}
              type="button"
              data-day={dayKey(d)}
              data-kinds={kinds.join(' ')}
              aria-pressed={picked}
              aria-current={d === today ? 'date' : undefined}
              aria-label={[say(d, { weekday: 'long', day: 'numeric', month: 'long' }), kinds.map((k) => NAME[k]).join(', ')].filter(Boolean).join(': ')}
              onClick={() => (tick(), onDay(d))}
              className={`grid h-12 touch-manipulation content-center justify-items-center gap-1 rounded-2xl text-[15px] font-semibold transition-colors ${
                picked ? 'bg-ink text-surface' : `${kinds.length ? 'bg-surface-2' : 'hover:bg-surface-2'} ${d < today ? 'text-ink-3' : ''}`
              }`}
            >
              <span className={d === today && !picked ? 'text-brand' : ''}>{new Date(d).getDate()}</span>
              <span className="flex h-2 gap-0.5" aria-hidden>
                {kinds.slice(0, 4).map((k) => (
                  <span key={k} className="size-2 rounded-full" style={{ background: binTint(k), boxShadow: picked ? '0 0 0 1px var(--surface)' : undefined }} />
                ))}
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

/** What is collected on the picked day, and how often */
function Day({ day, rounds, today, every, onEvery }: { day: number; rounds: WasteRound[]; today: number; every: Every; onEvery: (e: Every) => void }) {
  const known = useWaste((s) => s.days.find((d) => d.day === day))
  /** A round that comes again and again, and shall not come on this day */
  const [ask, setAsk] = useState<string | null>(null)
  const { setWaste } = useLayout.getState()
  const here = rounds.filter((r) => comesOn(r, day))
  const asked = here.find((r) => r.id === ask)
  const press = (kind: WasteKind) => {
    tick()
    const r = roundOn(rounds, kind, day)
    if (r) return r.every === 0 ? setWaste(without(rounds, r.id, null, today)) : setAsk(ask === r.id ? null : r.id)
    setAsk(null)
    // Something that comes back already: this is one more day of it
    const once = rounds.some((x) => x.kind === kind && x.every !== 0)
    setWaste(withRound(rounds, uid('waste'), kind, day, once ? 0 : every, today))
  }
  const drop = (at: number | null) => {
    tick()
    if (asked) setWaste(without(rounds, asked.id, at, today))
    setAsk(null)
  }
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] content-start gap-3" id="waste-day" data-day-of={dayKey(day)}>
      <h3 className="text-[16px] font-semibold first-letter:uppercase">{say(day, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
      <div role="group" aria-label={t('What is collected on this day')} className="flex flex-wrap gap-2">
        {WASTE_KINDS.map((k) => {
          const own = here.some((r) => r.kind === k)
          const on = own || Boolean(known?.bins.some((b) => b.kind === k))
          return (
            <button
              key={k}
              type="button"
              data-waste-kind={k}
              aria-pressed={on}
              // What Home Assistant says is changed there
              disabled={on && !own}
              onClick={() => press(k)}
              className={`flex h-11 touch-manipulation items-center gap-2 rounded-full pl-1.5 pr-4 text-[13.5px] font-semibold transition-colors ${on ? 'text-ink' : 'bg-surface-2 text-ink-2 hover:text-ink'}`}
              style={on ? { background: `color-mix(in srgb, ${binTint(k)} 26%, transparent)`, boxShadow: `inset 0 0 0 1.5px ${binTint(k)}` } : undefined}
            >
              <BinIcon kind={k} size={8} />
              {NAME[k]}
            </button>
          )
        })}
      </div>
      {asked ? (
        <div className="grid gap-2 rounded-2xl bg-surface-2 p-3" id="waste-ask">
          <p className="text-[13.5px] font-semibold">{t('Remove {name}:', { name: nameOf(asked) })}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" id="waste-drop-day" onClick={() => drop(day)} className="h-11 flex-1 touch-manipulation whitespace-nowrap rounded-xl bg-surface px-4 text-[13.5px] font-semibold">
              {t('Only this day')}
            </button>
            <button type="button" id="waste-drop-all" onClick={() => drop(null)} className="h-11 flex-1 touch-manipulation whitespace-nowrap rounded-xl bg-surface px-4 text-[13.5px] font-semibold text-miss">
              {t('All its days')}
            </button>
          </div>
        </div>
      ) : (
        here.map((r) => (
          <div key={r.id} className="grid gap-2" data-waste-round={r.kind}>
            <div className="flex items-center gap-3">
              <BinIcon kind={r.kind} />
              <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{nameOf(r)}</span>
              <span className="relative shrink-0">
                <select
                  data-waste-every
                  aria-label={t('How often: {name}', { name: nameOf(r) })}
                  value={String(r.every)}
                  onChange={(e) => {
                    const next: Every = e.target.value === 'month' ? 'month' : Number(e.target.value)
                    if (next !== 0) onEvery(next)
                    setWaste(withEvery(rounds, r.id, day, next, today))
                  }}
                  className="h-11 max-w-44 cursor-pointer appearance-none truncate rounded-2xl bg-surface-2 pl-4 pr-9 text-[13.5px] font-semibold"
                >
                  {(EVERY.includes(r.every) ? EVERY : [...EVERY, r.every]).map((e) => (
                    <option key={e} value={String(e)}>
                      {rhythm(e)}
                    </option>
                  ))}
                </select>
                <ChevronRight size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rotate-90 text-ink-3" />
              </span>
            </div>
            {r.kind === 'other' && (
              <input
                key={r.name ?? ''}
                data-waste-name
                defaultValue={r.name ?? ''}
                maxLength={40}
                placeholder={t('What it is, for example bulky waste')}
                aria-label={t('Name')}
                onBlur={(e) => setWaste(withName(rounds, r.id, e.target.value))}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                className="h-11 min-w-0 rounded-2xl bg-surface-2 px-4 text-[14px] font-semibold placeholder:font-medium placeholder:text-ink-3"
              />
            )}
          </div>
        ))
      )}
    </section>
  )
}

/** Everything that was entered, the next one first; single days of one kind together */
function Rounds({ rounds, today, onDay }: { rounds: WasteRound[]; today: number; onDay: (d: number) => void }) {
  const [sure, setSure] = useState<string | null>(null)
  useEffect(() => {
    if (!sure) return
    const timer = setTimeout(() => setSure(null), 4000)
    return () => clearTimeout(timer)
  }, [sure])
  const lines = new Map<string, { of: WasteRound[]; next: number | null }>()
  for (const r of rounds) {
    const key = r.every === 0 ? `once ${r.kind} ${r.name ?? ''}` : r.id
    const line = lines.get(key) ?? { of: [], next: null }
    const next = nextOf(r, today)
    line.of.push(r)
    if (next != null) line.next = line.next == null ? next : Math.min(line.next, next)
    lines.set(key, line)
  }
  const drop = (key: string, of: WasteRound[]) => {
    tick()
    if (sure !== key) return setSure(key)
    setSure(null)
    const { layout, setWaste } = useLayout.getState()
    setWaste((layout?.waste ?? []).filter((r) => !of.some((x) => x.id === r.id)))
  }
  return (
    <ul className="m-0 grid list-none gap-1.5 p-0" id="waste-rounds">
      {[...lines]
        .filter(([, l]) => l.next != null)
        .sort((a, b) => a[1].next! - b[1].next!)
        .map(([key, { of, next }]) => {
          const [r] = of
          const day = { weekday: 'short', day: 'numeric', month: 'short' } as const
          const single = of.map((x) => keyDay(x.from)).filter((d) => d >= today).sort((a, b) => a - b)
          return (
            <li key={key} className="flex items-center gap-1 rounded-2xl bg-surface-2 pr-1" data-waste-line={r.kind}>
              <button type="button" onClick={() => (tick(), onDay(next!))} className="flex min-h-14 min-w-0 flex-1 touch-manipulation items-center gap-3 rounded-2xl py-1.5 pl-2.5 text-left">
                <BinIcon kind={r.kind} />
                <span className="grid min-w-0 leading-snug">
                  <span className="truncate text-[14px] font-semibold">{nameOf(r)}</span>
                  <span className="truncate text-[12.5px] text-ink-2">
                    {r.every === 0
                      ? single.length > 3
                        ? t('{days} and {count} more', { days: single.slice(0, 3).map((d) => say(d, { day: 'numeric', month: 'short' })).join(', '), count: single.length - 3 })
                        : single.map((d) => say(d, { day: 'numeric', month: 'short' })).join(', ')
                      : t('{often}, next on {day}', { often: rhythm(r.every), day: say(next!, day) })}
                  </span>
                </span>
              </button>
              <button
                type="button"
                data-waste-remove
                onClick={() => drop(key, of)}
                className={`flex h-11 shrink-0 touch-manipulation items-center justify-center gap-1.5 rounded-xl px-3.5 text-[13px] font-semibold ${sure === key ? 'bg-miss text-white' : 'text-ink-3 hover:text-ink'}`}
                title={sure === key ? t('Click again to delete') : t('Remove')}
                aria-label={sure === key ? t('Click again to delete') : `${t('Remove')}: ${nameOf(r)}`}
              >
                <Trash2 size={17} />
                {sure === key && t('Remove')}
              </button>
            </li>
          )
        })}
    </ul>
  )
}

function Window() {
  const rounds = useLayout((s) => s.layout?.waste) ?? []
  const others = useWaste((s) => s.days.some((d) => d.entity !== OWN))
  const reminds = useTablet((s) => s.waste)
  useClock()
  const today = midnight(wasteClock())
  const [month, setMonth] = useState(() => monthOf(today))
  const [day, setDay] = useState<number | null>(null)
  const [every, setEvery] = useState<Every>(2)
  const picked = useRef<HTMLDivElement>(null)
  const close = () => useWaste.setState({ plan: false })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // The settings below stay open
      e.stopImmediatePropagation()
      close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
  const show = (d: number) => {
    setMonth(monthOf(d))
    setDay(d)
    // On a phone the bins to choose from may be below the edge
    requestAnimationFrame(() => picked.current?.scrollIntoView({ block: 'nearest' }))
  }
  return (
    <div className="fixed inset-0 z-[72] grid place-items-end bg-black/40 sm:place-items-center sm:p-6" onClick={close}>
      <div
        id="waste-plan"
        role="dialog"
        aria-label={t('Waste collection')}
        onClick={(e) => e.stopPropagation()}
        className="pop-in glass flex max-h-[calc(100dvh-24px)] w-full max-w-[520px] flex-col overflow-hidden rounded-t-[28px] text-ink sm:max-h-[calc(100dvh-48px)] sm:rounded-[28px] md:max-w-[880px]"
      >
        <div className="flex items-center gap-3 p-4 pb-3">
          <BinIcon kind="mixed" size={12} />
          <span className="min-w-0 flex-1">
            <h2 className="truncate text-[20px] font-semibold tracking-[-0.02em]">{t('Waste collection')}</h2>
            <p className="text-[13px] leading-snug text-ink-2">{t('Press a day on which bins are emptied, then choose which ones and how often.')}</p>
          </span>
          <button type="button" id="waste-plan-close" onClick={close} className={`${round} self-start`} title={t('Close')} aria-label={t('Close')}>
            <X size={19} />
          </button>
        </div>
        <div className="grid min-h-0 grid-cols-[minmax(0,1fr)] content-start gap-x-8 gap-y-5 overflow-y-auto overscroll-contain px-4 pb-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Month month={month} day={day} rounds={rounds} today={today} onMonth={setMonth} onDay={show} />
          <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-5" ref={picked}>
            {day != null && <Day key={day} day={day} rounds={rounds} today={today} every={every} onEvery={setEvery} />}
            {rounds.length > 0 && (
              <section className="grid gap-2">
                <h3 className="text-[13px] font-semibold text-ink-2">{t('Entered days')}</h3>
                <Rounds rounds={rounds} today={today} onDay={show} />
              </section>
            )}
            {others && <p className="text-[12.5px] leading-snug text-ink-3">{t('Days from Home Assistant are shown too. Change them there.')}</p>}
            <div className="flex items-center gap-3 border-t border-line pt-4">
              <Bell size={18} className="shrink-0 text-ink-3" />
              <span className="grid min-w-0 flex-1 leading-snug">
                <span className="text-[14px] font-semibold">{t('Remind me to put the bins out')}</span>
                <span className="text-[12.5px] text-ink-3">{t('The evening before the waste collection, until you say that the bins are out.')}</span>
              </span>
              <Switch id="waste-remind" on={reminds} label={t('Remind me to put the bins out')} onChange={() => (tick(), useTablet.getState().set({ waste: !reminds }))} />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/** The window, mounted once (App) */
export default function WasteDialog() {
  const open = useWaste((s) => s.plan)
  return open && createPortal(<Window />, document.body)
}
