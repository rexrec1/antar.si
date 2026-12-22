import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { deviceClass, isActive, isUnavailable, stateLabel } from '@/ha/derive'
import { type History, historyForm, type Point, type Range, rangesOf, useHistory } from '@/ha/history'
import { isSimulated, useHa } from '@/ha/store'
import type { HassEntity } from '@/ha/types'
import { currentLang, formatNumber, t, tn } from '@/i18n'
import { powerText } from './Energy'
import { Segments } from './Segments'
import { tintOf } from './tints'

/*
 * The past of an entity in its card (ha/history.ts): a line for what is measured, bars for what adds up, a band of states
 * for doors, lights, motion and locks, with the last changes in words. Under a finger or the mouse a line shows the value
 * at that moment; the arrow keys move it. One entity, one color, so there is no legend.
 */

const HEIGHT = 132
const TOP = 10
const AXIS = 20

const time = (ms: number, range: Range) => {
  const d = new Date(ms)
  return range === 'day' ? d.toLocaleTimeString(currentLang(), { hour: 'numeric', minute: '2-digit' }) : d.toLocaleString(currentLang(), { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}
const day = (ms: number) => new Date(ms).toLocaleDateString(currentLang(), { weekday: 'short', day: 'numeric', month: 'short' })

/** Clean numbers for the axis: 1, 2 or 5 times a power of ten apart, two to four of them */
export function ticksOf(min: number, max: number): number[] {
  const span = max - min || Math.max(1, Math.abs(max)) * 0.1
  const raw = span / 2.6
  const p = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((k) => k * p).find((s) => s >= raw) ?? 10 * p
  const out: number[] = []
  for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + step * 1e-6; v += step) out.push(Math.abs(v) < step * 1e-6 ? 0 : v)
  return out
}

/** Moments on the time axis: every six hours of a day, the days of a week, every fifth day of a month */
function moments(start: number, end: number, range: Range): { at: number; text: string }[] {
  const out: { at: number; text: string }[] = []
  const d = new Date(start)
  if (range === 'day') {
    d.setMinutes(0, 0, 0)
    d.setHours(Math.ceil((d.getHours() + 1) / 6) * 6)
    for (; d.getTime() < end; d.setHours(d.getHours() + 6)) out.push({ at: d.getTime(), text: d.toLocaleTimeString(currentLang(), { hour: 'numeric', minute: '2-digit' }) })
    return out
  }
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + 1)
  for (let i = 0; d.getTime() < end; d.setDate(d.getDate() + 1), i++)
    if (range === 'week' || i % 7 === 0) out.push({ at: d.getTime(), text: range === 'week' ? d.toLocaleDateString(currentLang(), { weekday: 'short' }) : d.toLocaleDateString(currentLang(), { day: 'numeric', month: 'short' }) })
  return out
}

/** Width of an element in pixels, followed */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const watch = new ResizeObserver(() => setW(Math.round(el.clientWidth)))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  return [ref, w] as const
}

/** The value in the entity's unit, short */
function useFormat(e: HassEntity) {
  const unit = typeof e.attributes.unit_of_measurement === 'string' ? e.attributes.unit_of_measurement : ''
  return useMemo(
    () => (v: number, axis = false) => {
      if (unit === 'W') return powerText(v)
      const digits = Math.abs(v) >= 100 ? 0 : axis && Number.isInteger(v) ? 0 : Math.abs(v) >= 10 ? 1 : 2
      const n = formatNumber(v, digits)
      if (unit.startsWith('°')) return `${n}°`
      return unit === '%' ? t('{percent}%', { percent: n }) : axis || !unit ? n : `${n} ${unit}`
    },
    [unit],
  )
}

const colorOf = (e: HassEntity) => {
  const dc = deviceClass(e)
  if (dc === 'temperature') return 'var(--chart-heat)'
  if (dc === 'humidity' || dc === 'moisture' || dc === 'water' || dc === 'precipitation') return 'var(--chart-cool)'
  return 'var(--chart)'
}

/** Moves a marker along the time: finger, mouse and arrow keys */
function useScrub(count: number, at: (x: number) => number) {
  const [i, setI] = useState<number | null>(null)
  const to = (e: React.PointerEvent<SVGSVGElement>) => setI(Math.max(0, Math.min(count - 1, at(e.clientX - e.currentTarget.getBoundingClientRect().left))))
  return {
    i: i != null && i < count ? i : null,
    handlers: {
      onPointerDown: to,
      onPointerMove: (e: React.PointerEvent<SVGSVGElement>) => {
        if (e.pointerType === 'mouse' || e.buttons) to(e)
      },
      onPointerLeave: () => setI(null),
      onPointerUp: (e: React.PointerEvent<SVGSVGElement>) => {
        if (e.pointerType !== 'mouse') setI(null)
      },
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        e.preventDefault()
        e.stopPropagation()
        setI((v) => Math.max(0, Math.min(count - 1, (v ?? count) + (e.key === 'ArrowLeft' ? -1 : 1))))
      },
      onBlur: () => setI(null),
    },
  }
}

function Tip({ x, width, value, when }: { x: number; width: number; value: string; when: string }) {
  return (
    <div className="pointer-events-none absolute -top-1 z-10 -translate-x-1/2 whitespace-nowrap rounded-xl bg-ink px-2.5 py-1.5 text-center leading-tight text-surface shadow-lg" style={{ left: Math.max(58, Math.min(width - 58, x)) }} data-history-tip>
      <span className="block text-[13.5px] font-semibold tabular-nums">{value}</span>
      <span className="block text-[11px] opacity-75">{when}</span>
    </div>
  )
}

function Plot({ e, history, range }: { e: HassEntity; history: History; range: Range }) {
  const [ref, width] = useWidth()
  const wash = useId()
  const format = useFormat(e)
  const color = colorOf(e)
  const { points, start, end } = history
  const bars = history.form === 'bars'
  const values = points.map((p) => p.v)
  const least = Math.min(...values)
  const most = Math.max(...values)
  const pad = bars ? 0 : Math.max((most - least) * 0.12, Math.abs(most) * 0.004, 0.05)
  const min = bars || (least >= 0 && least < (most - least) * 0.6) ? Math.min(0, least) : least - pad
  const max = bars ? most * 1.06 || 1 : most + pad
  const ticks = ticksOf(min, max)
  const labels = ticks.map((v) => format(v, true))
  // Room for the longest number of the axis
  const left = Math.max(...labels.map((l) => l.length)) * 6.6 + 8
  const w = Math.max(10, width - left)
  const h = HEIGHT - TOP - AXIS
  const x = (at: number) => left + ((at - start) / (end - start)) * w
  const y = (v: number) => TOP + h - ((v - min) / (max - min || 1)) * h
  const slot = (history.step / (end - start)) * w
  const { i, handlers } = useScrub(points.length, (px) => {
    const at = start + ((px - left) / w) * (end - start)
    if (bars) return points.findIndex((p, n) => at < (points[n + 1]?.t ?? Infinity) && at >= p.t - 1)
    let best = 0
    for (let n = 1; n < points.length; n++) if (Math.abs(points[n].t - at) < Math.abs(points[best].t - at)) best = n
    return best
  })
  const line = points.map((p, n) => `${n ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join('')
  const last = points[points.length - 1]
  const mid = (p: Point) => (bars ? x(p.t) + slot / 2 : x(p.t))
  const total = values.reduce((a, b) => a + b, 0)
  const summary = bars ? t('In total {value}', { value: format(total) }) : t('Lowest {low}, highest {high}', { low: format(least), high: format(most) })
  return (
    <div ref={ref} className="relative">
      {width > 0 && (
        <svg width={width} height={HEIGHT} role="img" aria-label={summary} tabIndex={0} className="block touch-pan-y outline-none" {...handlers} data-history-plot={history.form} data-points={points.length}>
          <defs>
            <linearGradient id={wash} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity="0.2" />
              <stop offset="1" stopColor={color} stopOpacity="0.02" />
            </linearGradient>
          </defs>
          {ticks.map((v, n) => (
            <g key={v}>
              <line x1={left} x2={width} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeWidth="1" />
              <text x={left - 7} y={y(v) + 3.5} textAnchor="end" className="fill-(--ink-3) text-[11px] tabular-nums">
                {labels[n]}
              </text>
            </g>
          ))}
          {moments(start, end, range).map((m) => {
            const px = x(m.at) + (bars && range !== 'day' ? slot / 2 : 0)
            return px > left + 12 && px < width - 14 ? (
              <text key={m.at} x={px} y={HEIGHT - 4} textAnchor="middle" className="fill-(--ink-3) text-[11px]">
                {m.text}
              </text>
            ) : null
          })}
          {bars ? (
            points.map((p, n) => {
              const bw = Math.max(2, Math.min(24, slot - 2))
              const px = mid(p) - bw / 2
              const top = y(p.v)
              const r = Math.min(4, bw / 2, Math.max(0, TOP + h - top))
              return <path key={p.t} d={`M${px} ${TOP + h}V${top + r}Q${px} ${top} ${px + r} ${top}H${px + bw - r}Q${px + bw} ${top} ${px + bw} ${top + r}V${TOP + h}Z`} fill={color} opacity={i == null || i === n ? 1 : 0.45} />
            })
          ) : (
            <>
              <path d={`${line}L${x(last.t).toFixed(1)} ${TOP + h}L${x(points[0].t).toFixed(1)} ${TOP + h}Z`} fill={`url(#${wash})`} />
              <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
              {i == null && <circle cx={Math.min(width - 5, x(last.t))} cy={y(last.v)} r="4" fill={color} stroke="var(--surface-solid)" strokeWidth="2" />}
            </>
          )}
          {i != null && !bars && (
            <>
              <line x1={mid(points[i])} x2={mid(points[i])} y1={TOP} y2={TOP + h} stroke="var(--ink-3)" strokeWidth="1" />
              <circle cx={mid(points[i])} cy={y(points[i].v)} r="5" fill={color} stroke="var(--surface-solid)" strokeWidth="2" />
            </>
          )}
        </svg>
      )}
      {i != null && <Tip x={mid(points[i])} width={width} value={format(points[i].v)} when={bars && range !== 'day' ? day(points[i].t) : time(points[i].t, range)} />}
      <p className="mt-1 text-[12px] text-ink-2">{summary}</p>
    </div>
  )
}

const long = (ms: number) => {
  const m = Math.max(1, Math.round(ms / 60_000))
  return m < 60 ? tn(m, '{count} min', '{count} min') : m < 2880 ? tn(Math.round(m / 60), '{count} h', '{count} h') : tn(Math.round(m / 1440), '{count} day', '{count} days')
}

/** Rows of changes shown under the band */
const CHANGES = 5

function Band({ e, history, range }: { e: HassEntity; history: History; range: Range }) {
  const [ref, width] = useWidth()
  const { spans, start, end } = history
  const x = (at: number) => ((at - start) / (end - start)) * width
  const label = (state: string) => stateLabel({ ...e, state })
  const on = (state: string) => isActive({ ...e, state })
  const gone = (state: string) => isUnavailable({ ...e, state })
  const tint = (state: string) => tintOf({ ...e, state })
  const { i, handlers } = useScrub(spans.length, (px) => {
    const at = start + (px / Math.max(1, width)) * (end - start)
    const n = spans.findIndex((s) => at < s.to)
    return n < 0 ? spans.length - 1 : n
  })
  const active = spans.filter((s) => on(s.state)).reduce((a, s) => a + s.to - s.from, 0)
  const recent = [...spans].reverse().slice(0, CHANGES)
  return (
    <div ref={ref} className="relative grid gap-2.5">
      {width > 0 && (
        <svg width={width} height={44} role="img" aria-label={recent.map((s) => `${time(s.from, range)}: ${label(s.state)}`).join(', ')} tabIndex={0} className="block touch-pan-y outline-none" {...handlers} data-history-plot="states" data-points={spans.length}>
          <rect x={0} y={2} width={width} height={22} rx={7} fill="var(--surface-2)" />
          {spans.map((s, n) => {
            const px = x(s.from)
            const pw = Math.max(2, x(s.to) - px - (n < spans.length - 1 ? 1 : 0))
            return on(s.state) || gone(s.state) ? (
              <rect key={s.from} x={px} y={2} width={pw} height={22} rx={Math.min(5, pw / 2)} fill={gone(s.state) ? 'var(--line)' : tint(s.state)} opacity={i == null || i === n ? 1 : 0.5} />
            ) : null
          })}
          {i != null && <line x1={(x(spans[i].from) + x(spans[i].to)) / 2} x2={(x(spans[i].from) + x(spans[i].to)) / 2} y1={0} y2={26} stroke="var(--ink)" strokeWidth="1.5" />}
          {moments(start, end, range).map((m) => {
            const px = x(m.at)
            return px > 14 && px < width - 14 ? (
              <text key={m.at} x={px} y={40} textAnchor="middle" className="fill-(--ink-3) text-[11px]">
                {m.text}
              </text>
            ) : null
          })}
        </svg>
      )}
      {i != null && <Tip x={(x(spans[i].from) + x(spans[i].to)) / 2} width={width} value={label(spans[i].state)} when={`${time(spans[i].from, range)} · ${long(spans[i].to - spans[i].from)}`} />}
      {active > 0 && active < end - start - 60_000 && <p className="text-[12px] text-ink-2">{t('{state} for {time} in total', { state: label(spans.find((s) => on(s.state))!.state), time: long(active) })}</p>}
      <ul className="m-0 grid list-none gap-1 p-0">
        {recent.map((s) => (
          <li key={s.from} className="flex items-center gap-2.5 text-[13px]">
            <span className="size-2 shrink-0 rounded-full" style={{ background: on(s.state) ? tint(s.state) : 'var(--ink-3)' }} />
            <span className="min-w-0 flex-1 truncate font-medium">{label(s.state)}</span>
            <span className="shrink-0 tabular-nums text-ink-3">
              {s.from > start + 1000 ? time(s.from, range) : t('Earlier')} · {long(s.to - s.from)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

const HOUR = 3_600_000
/** Bars of the hours of a day in a unit, for values that belong to no single entity (energy of the home) */
export function HourBars({ hours, unit }: { hours: { t: number; kwh: number }[]; unit: string }) {
  const e: HassEntity = { entity_id: 'sensor.hours', state: '', attributes: { unit_of_measurement: unit } }
  const start = hours[0].t
  return <Plot e={e} range="day" history={{ form: 'bars', start, end: new Date(start).setHours(24, 0, 0, 0), points: hours.map((h) => ({ t: h.t, v: h.kwh })), step: HOUR, spans: [] }} />
}

/** History of an entity with its range choice */
export function HistoryChart({ e }: { e: HassEntity }) {
  const [range, setRange] = useState<Range>('day')
  const { history, loading, failed } = useHistory(e, range)
  const demo = useHa((s) => s.source?.kind === 'demo') || isSimulated(e.entity_id)
  const names: Record<Range, string> = { day: t('Day'), week: t('Week'), month: t('Month') }
  const empty = history && (history.form === 'states' ? !history.spans.length : history.points.length < 2)
  return (
    <section className="grid gap-2.5" data-history={e.entity_id}>
      <Segments label={t('History')} size="sm" value={range} options={rangesOf(e).map((r) => [r, names[r]])} onPick={setRange} />
      <div className={`min-h-[60px] transition-opacity ${loading && history ? 'opacity-50' : ''}`}>
        {history && !empty && (history.form === 'states' ? <Band e={e} history={history} range={range} /> : <Plot e={e} history={history} range={range} />)}
        {!history && !failed && <div className="grid h-[132px] place-items-center text-[12.5px] text-ink-3">{t('Loading')}</div>}
        {(empty || (failed && !history)) && <p className="py-4 text-center text-[13px] text-ink-3">{t('Home Assistant has no history of this yet.')}</p>}
      </div>
      {demo && <p className="-mt-1 text-[11.5px] text-ink-3">{t('Sample data')}</p>}
    </section>
  )
}

/** Whether an entity has a past worth drawing */
export const hasHistory = (e: HassEntity | undefined): e is HassEntity => Boolean(e) && historyForm(e) !== null
