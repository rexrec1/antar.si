import { BatteryCharging, BatteryMedium, CarFront, House, type LucideIcon, Sun, UtilityPole, Wind } from 'lucide-react'
import { type EnergyDay, ownShare, useEnergyDay } from '@/ha/energyDay'
import { useHa } from '@/ha/store'
import { formatNumber, t } from '@/i18n'
import type { EnergyNow } from '@/model/energy'
import { powerText } from './Energy'
import { HourBars } from './HistoryChart'

/*
 * Electricity of the home as a picture: the home in the middle, around it the sun, the wind, the grid, the battery and the
 * car, with dots running the way the power goes, faster for more of it. The ring around the home shows how much comes from
 * where. Below it what came together today, from Home Assistant's energy dashboard (ha/energyDay.ts).
 */

const W = 312
/** Radius of the circles around the home, and of the home itself */
const R = 31
const HOME = 43
const ROW = 122
const LABEL = 20
/** Less than this is standby, no flow */
const LEAST = 10

interface Side {
  key: 'sun' | 'wind' | 'grid' | 'battery' | 'car'
  Icon: LucideIcon
  label: string
  /** Watts toward the home; negative: away from it */
  watts: number
  color: string
  x: number
  y: number
  /** Its name stands above the circle (upper row) or below it */
  above?: true
}

/** The circles and where they stand; what no sensor measures has none */
function sidesOf(now: EnergyNow): { sides: Side[]; home: { x: number; y: number }; height: number } {
  const top = now.solar != null || now.wind != null
  const home = { x: W / 2, y: top ? LABEL + R + ROW : HOME + 6 }
  const sides: Side[] = []
  const both = now.solar != null && now.wind != null
  if (now.solar != null) sides.push({ key: 'sun', Icon: Sun, label: t('Solar'), watts: now.solar, color: 'var(--from-sun)', x: both ? 88 : W / 2, y: LABEL + R, above: true })
  if (now.wind != null) sides.push({ key: 'wind', Icon: Wind, label: t('Wind'), watts: now.wind, color: 'var(--from-wind)', x: both ? W - 88 : W / 2, y: LABEL + R, above: true })
  if (now.grid != null) sides.push({ key: 'grid', Icon: UtilityPole, label: now.grid < 0 ? t('To the grid') : t('From the grid'), watts: now.grid, color: 'var(--from-grid)', x: R + 3, y: home.y })
  if (now.battery != null || now.stored != null)
    sides.push({
      key: 'battery',
      Icon: (now.battery ?? 0) < 0 ? BatteryCharging : BatteryMedium,
      label: now.stored != null ? t('Battery {percent}%', { percent: formatNumber(now.stored, 0) }) : t('Battery'),
      watts: now.battery ?? 0,
      color: 'var(--from-battery)',
      x: W - R - 3,
      y: home.y,
    })
  if (now.car != null) sides.push({ key: 'car', Icon: CarFront, label: t('Car charging'), watts: -now.car, color: 'var(--ink-3)', x: W / 2, y: home.y + ROW })
  return { sides, home, height: (now.car != null ? home.y + ROW + R : home.y + HOME) + LABEL }
}

/** Seconds a dot needs along its line: many watts run, few crawl */
const pace = (w: number) => Math.max(1.1, 4.4 - Math.log10(Math.max(LEAST, w)) * 0.95)

function Flow({ side, home, still }: { side: Side; home: { x: number; y: number }; still: boolean }) {
  const dx = home.x - side.x
  const dy = home.y - side.y
  const far = Math.hypot(dx, dy)
  const at = (d: number) => ({ x: side.x + (dx / far) * d, y: side.y + (dy / far) * d })
  const a = at(R + 4)
  const b = at(far - HOME - 5)
  const runs = Math.abs(side.watts) >= LEAST
  const [from, to] = side.watts >= 0 ? [a, b] : [b, a]
  return (
    <>
      <svg className="pointer-events-none absolute inset-0 size-full overflow-visible" aria-hidden>
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={runs ? side.color : 'var(--line)'} strokeOpacity={runs ? 0.32 : 1} strokeWidth="3" strokeLinecap="round" />
      </svg>
      {runs &&
        [0, 1, 2].map((i) => {
          // Without motion the dots stand and crowd toward where the power goes
          const rest = [0.3, 0.62, 0.86][i]
          return (
            <span
              key={i}
              className="power-dot absolute left-0 top-0 -ml-[3.5px] -mt-[3.5px] size-[7px] rounded-full"
              data-power-dot={side.key}
              style={
                {
                  background: side.color,
                  animationDuration: `${pace(Math.abs(side.watts))}s`,
                  animationDelay: `${(-pace(Math.abs(side.watts)) * i) / 3}s`,
                  ...(still ? { animation: 'none', transform: `translate(${from.x + (to.x - from.x) * rest}px, ${from.y + (to.y - from.y) * rest}px)` } : {}),
                  '--fx': `${from.x}px`,
                  '--fy': `${from.y}px`,
                  '--tx': `${to.x}px`,
                  '--ty': `${to.y}px`,
                  '--sx': `${from.x + (to.x - from.x) * rest}px`,
                  '--sy': `${from.y + (to.y - from.y) * rest}px`,
                } as React.CSSProperties
              }
            />
          )
        })}
    </>
  )
}

/** Ring around the home: the share of each source in what comes in right now */
function Ring({ sides }: { sides: Side[] }) {
  const r = HOME - 2.5
  const round = 2 * Math.PI * r
  const from = sides.filter((s) => s.watts >= LEAST)
  const sum = from.reduce((a, s) => a + s.watts, 0)
  const gap = from.length > 1 ? 3 : 0
  return (
    <svg viewBox={`0 0 ${HOME * 2} ${HOME * 2}`} className="absolute inset-0 size-full -rotate-90" aria-hidden>
      <circle cx={HOME} cy={HOME} r={r} fill="none" stroke="var(--line)" strokeWidth="5" />
      {from.map((s, i) => {
        const len = (s.watts / sum) * round
        const start = (from.slice(0, i).reduce((a, x) => a + x.watts, 0) / sum) * round
        return <circle key={s.key} cx={HOME} cy={HOME} r={r} fill="none" stroke={s.color} strokeWidth="5" strokeDasharray={`${Math.max(2, len - gap)} ${round}`} strokeDashoffset={-start - gap / 2} className="transition-[stroke-dasharray,stroke-dashoffset] duration-700" />
      })}
    </svg>
  )
}

/** Whether there is more to draw than one number */
export const hasFlow = (now: EnergyNow) => now.solar != null || now.wind != null || now.grid != null || now.battery != null

export function EnergyFlow({ now, still = false }: { now: EnergyNow; still?: boolean }) {
  const { sides, home, height } = sidesOf(now)
  return (
    <div className="relative mx-auto" style={{ width: W, height }} data-energy-flow={sides.map((s) => s.key).join(' ')}>
      {sides.map((s) => (
        <Flow key={s.key} side={s} home={home} still={still} />
      ))}
      <dl className="m-0">
        {sides.map((s) => {
          const runs = Math.abs(s.watts) >= LEAST
          return (
            <div key={s.key} className="absolute flex flex-col items-center" style={{ left: s.x - 56, width: 112, top: s.y - R - (s.above ? LABEL : 0) }} data-energy-side={s.key}>
              <dt className={`w-full truncate text-center text-[12px] font-medium leading-5 text-ink-2 ${s.above ? '' : 'order-2'}`}>{s.label}</dt>
              <dd className="m-0 grid place-content-center justify-items-center gap-0.5 rounded-full bg-surface-2" style={{ width: R * 2, height: R * 2 }}>
                <s.Icon size={19} strokeWidth={2.2} style={{ color: runs ? s.color : 'var(--ink-3)' }} aria-hidden />
                <span className="text-[12.5px] font-semibold leading-none tabular-nums">{powerText(Math.abs(s.watts))}</span>
              </dd>
            </div>
          )
        })}
        <div className="absolute" style={{ left: home.x - HOME, top: home.y - HOME, width: HOME * 2, height: HOME * 2 }}>
          <Ring sides={sides} />
          <dt className="sr-only">{t('Home uses')}</dt>
          <dd className="absolute inset-0 m-0 grid place-content-center justify-items-center gap-1" data-energy-home>
            <House size={22} strokeWidth={2.2} aria-hidden />
            <span className="text-[15px] font-semibold leading-none tabular-nums">{now.home == null ? '-' : powerText(now.home)}</span>
          </dd>
        </div>
      </dl>
    </div>
  )
}

const kwh = (n: number) => `${formatNumber(n, n >= 100 ? 0 : 1)} kWh`

/** Today: what the home used, made, bought and sold, and its use hour by hour */
export function EnergyToday() {
  const day = useEnergyDay()
  const demo = useHa((s) => s.source?.kind === 'demo')
  if (!day) return null
  const rows: [string, keyof EnergyDay][] = [
    [t('Used today'), 'used'],
    [t('Solar'), 'solar'],
    [t('Bought'), 'bought'],
    [t('Sold'), 'sold'],
  ]
  const own = ownShare(day)
  return (
    <section className="grid gap-3 border-t border-line pt-3.5" data-energy-today>
      <dl className="m-0 grid grid-cols-2 gap-2">
        {rows.map(([label, key]) => {
          const v = day[key]
          return typeof v === 'number' ? (
            <div key={key} className="min-w-0 rounded-2xl bg-surface-2 px-3.5 py-2.5">
              <dt className="truncate text-[12px] text-ink-2">{label}</dt>
              <dd className="m-0 text-[17px] font-semibold tabular-nums">{kwh(v)}</dd>
            </div>
          ) : null
        })}
      </dl>
      {own != null && (
        <div className="grid gap-1.5 px-0.5">
          <span className="flex justify-between gap-3 text-[13px]">
            <span className="min-w-0 truncate">{t('From your own sources')}</span>
            <span className="shrink-0 font-semibold tabular-nums">{t('{percent}%', { percent: formatNumber(own * 100, 0) })}</span>
          </span>
          <span className="h-2 overflow-hidden rounded-full bg-surface-2">
            <span className="block h-full rounded-full transition-[width] duration-700" style={{ width: `${own * 100}%`, background: 'var(--from-sun)' }} />
          </span>
        </div>
      )}
      {day.hours.length > 2 && (
        <div className="grid gap-1.5 px-0.5">
          <span className="text-[12px] font-semibold text-ink-2">{t('Used hour by hour')}</span>
          <HourBars hours={day.hours} unit="kWh" />
        </div>
      )}
      {demo && <p className="px-0.5 text-[11.5px] text-ink-3">{t('Sample data')}</p>}
    </section>
  )
}
