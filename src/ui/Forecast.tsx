import { Droplet } from 'lucide-react'
import { type ForecastStep, useForecast } from '@/ha/forecast'
import { skyLabel, useWeather } from '@/ha/weather'
import { currentLang, t } from '@/i18n'
import { useNight } from '@/scene/useNight'
import { SkyIcon } from './SkyIcon'
import { useWheelScrollX } from './useWheelScrollX'

/* The weather now, the coming hours and the coming days (ha/forecast.ts): in the weather chip's card */

const deg = (n: number | null) => (n == null ? '' : `${Math.round(n)}°`)
const hour = (at: number) => new Date(at).toLocaleTimeString(currentLang(), { hour: 'numeric' })
export const weekday = (at: number, style: 'short' | 'long' = 'short') => new Date(at).toLocaleDateString(currentLang(), { weekday: style })
/** Day or night at an hour of the forecast (the icon of a clear sky) */
const dark = (at: number) => new Date(at).getHours() < 7 || new Date(at).getHours() >= 20

function Days({ days }: { days: ForecastStep[] }) {
  // One scale for the whole week: a bar from the coldest to the warmest of each day
  const lows = days.map((d) => d.low ?? d.high ?? 0)
  const highs = days.map((d) => d.high ?? d.low ?? 0)
  const min = Math.min(...lows)
  const span = Math.max(1, Math.max(...highs) - min)
  return (
    <ul className="m-0 grid list-none gap-0.5 p-0">
      {days.map((d, i) => (
        <li key={d.at} className="grid min-h-9 grid-cols-[1fr_22px_38px_34px_minmax(48px,84px)_34px] items-center gap-2 px-1 text-[13px]">
          <span className="truncate font-semibold first-letter:uppercase">{i === 0 ? t('Today') : weekday(d.at, 'long')}</span>
          <SkyIcon sky={d.sky} size={18} className="text-ink-2" aria-label={skyLabel(d.sky)} />
          <span className="flex items-center gap-0.5 text-[11.5px] tabular-nums text-ink-3">
            {d.wet != null && d.wet >= 15 && (
              <>
                <Droplet size={11} className="shrink-0 text-(--cool)" />
                {t('{percent}%', { percent: Math.round(d.wet) })}
              </>
            )}
          </span>
          <span className="text-right tabular-nums text-ink-3">{deg(d.low)}</span>
          <span className="relative h-1.5 rounded-full bg-surface-2">
            <span
              className="absolute inset-y-0 rounded-full"
              style={{ left: `${((lows[i] - min) / span) * 100}%`, right: `${100 - ((highs[i] - min) / span) * 100}%`, minWidth: 6, background: 'linear-gradient(90deg, var(--cool), var(--sun))' }}
            />
          </span>
          <span className="text-right font-semibold tabular-nums">{deg(d.high)}</span>
        </li>
      ))}
    </ul>
  )
}

function Hours({ hours }: { hours: ForecastStep[] }) {
  const row = useWheelScrollX<HTMLDivElement>()
  return (
    <div ref={row} data-wheel-row="hours" className="-mx-3 flex gap-1 overflow-x-auto px-3 [scrollbar-width:none]">
      {hours.slice(0, 24).map((h, i) => (
        <span key={h.at} className="grid w-13 shrink-0 justify-items-center gap-1.5 rounded-2xl py-2 text-[12px] first:bg-surface-2">
          <span className="whitespace-nowrap text-ink-3">{i === 0 ? t('Now') : hour(h.at)}</span>
          <SkyIcon sky={h.sky} night={dark(h.at)} size={19} aria-label={skyLabel(h.sky)} />
          <span className="text-[14px] font-semibold tabular-nums">{deg(h.high)}</span>
        </span>
      ))}
    </div>
  )
}

export function Forecast() {
  const w = useWeather()
  const night = useNight()
  const days = useForecast('daily')
  const hours = useForecast('hourly')
  if (!w.entity) return null
  const humidity = Number(w.entity.attributes.humidity)
  return (
    <div className="mb-3 grid gap-3 border-b border-line pb-3" data-forecast>
      <div className="flex items-center gap-3 px-1">
        <SkyIcon sky={w.sky} night={night} size={40} strokeWidth={1.7} />
        <span className="text-[34px] font-semibold leading-none tracking-[-0.03em]">{w.temperature != null ? `${Math.round(w.temperature)}°` : '-'}</span>
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-[14px] font-semibold">{skyLabel(w.sky)}</span>
          <span className="block truncate text-[12.5px] text-ink-3">
            {[Number.isFinite(humidity) ? t('Humidity {percent}%', { percent: Math.round(humidity) }) : '', w.windKmh != null ? t('Wind {speed} km/h', { speed: Math.round(w.windKmh) }) : ''].filter(Boolean).join(' · ')}
          </span>
        </span>
      </div>
      {hours.length > 0 && <Hours hours={hours} />}
      {days.length > 0 && <Days days={days.slice(0, 7)} />}
    </div>
  )
}
