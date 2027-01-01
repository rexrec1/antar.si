import { BellRing, CalendarDays, DoorOpen, Lightbulb, Music, Shield, ShieldCheck, Timer, Users } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { upcoming, useEvents } from '@/ha/agenda'
import { friendlyName, stateLabel } from '@/ha/derive'
import { useForecast } from '@/ha/forecast'
import { useNotices } from '@/ha/notices'
import { ofDomain } from '@/ha/states'
import { useHa } from '@/ha/store'
import { isAwaited, useTimers } from '@/ha/timers'
import { spanText } from '@/ha/timerTime'
import { type Sky, skyLabel, useWeather } from '@/ha/weather'
import { formatNumber, t, tn } from '@/i18n'
import { lateNight } from '@/model/people'
import { cameraApi, useView } from '@/scene/camera'
import { kick } from '@/scene/frame'
import { useNight } from '@/scene/useNight'
import { alertIcon, alertName, alertText } from './Attention'
import { ClockText } from './ClockText'
import { weekday } from './Forecast'
import { screenDim } from './kiosk'
import { mediaWords } from './MediaControl'
import { PhotoFrame } from './PhotoFrame'
import { saidGoodNight, useRoutine } from './routine'
import { useSaver } from './saverState'
import { SkyIcon } from './SkyIcon'
import { useTablet } from './tablet'
import { useAttention } from './useAttention'
import { dayText, useClock } from './useClock'
import { useHomeAlarm, useHomeLists } from './useHome'
import { useWhereabouts } from './useHousehold'
import { besideWaste, useWaste } from './waste'
import { whenText } from './whenText'

/*
 * What a tablet on the wall shows while nobody touches it (ui/idle.ts starts it): a large clock with the weather, the next
 * event and what is worth knowing about the home; photos from Home Assistant; or the living home itself with a small clock. A touch brings the home
 * back and does nothing else: the screen stays covered until it has faded out, so nothing underneath is pressed by accident.
 */

/** The clock moves a little every minute, so nothing burns into the screen */
const DRIFT = 26
const drift = (minute: number) => ({ x: Math.round(Math.sin(minute * 0.7) * DRIFT), y: Math.round(Math.cos(minute * 0.43) * DRIFT * 0.6) })

function Line({ Icon, tint, text, sub, picture }: { Icon: React.ComponentType<{ size?: number; strokeWidth?: number }>; tint?: string; text: string; sub?: string; picture?: string }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      {picture ? (
        <img src={picture} alt="" draggable={false} className="h-14 w-[75px] shrink-0 rounded-xl object-cover" />
      ) : (
        <span className={`grid size-10 shrink-0 place-items-center rounded-full ${tint ? 'tinted' : 'bg-white/8 text-white/80'}`} style={tint ? ({ '--tint': tint } as React.CSSProperties) : undefined}>
          <Icon size={19} strokeWidth={2.1} />
        </span>
      )}
      <span className="min-w-0 leading-tight">
        <span className="line-clamp-2 text-[17px] font-semibold text-white/95">{text}</span>
        {sub && <span className="block truncate text-[14px] text-white/55 first-letter:uppercase">{sub}</span>}
      </span>
    </span>
  )
}

/** The state of the home in a few lines: only what is worth a look, the calm things last */
function useLines(now: Date) {
  const lists = useHomeLists()
  const alerts = useAttention()
  const notices = useNotices((s) => s.list)
  const events = useEvents(3)
  const alarm = useHomeAlarm()
  const player = useHa((s) => ofDomain(s.live, 'media_player').find((e) => e.state === 'playing' && (e.attributes.media_title || e.attributes.media_channel)))
  const people = useWhereabouts()
  const timers = useTimers()
  const waste = useWaste((s) => s.days)
  // Collections show as a reminder, the evening before
  const others = useMemo(() => (waste.length ? besideWaste(events) : events), [events, waste])
  const next = upcoming(others, now.getTime())[0]
  const out: { key: string; Icon: React.ComponentType<{ size?: number; strokeWidth?: number }>; tint?: string; text: string; sub?: string; picture?: string }[] = []
  const pick = (level: string[], n: number) => alerts.filter((x) => level.includes(x.level)).slice(0, n)
  for (const a of [...pick(['danger', 'warn'], 2), ...pick(['note'], 2)]) out.push({ key: a.id, Icon: alertIcon(a), tint: a.level === 'danger' ? 'var(--miss)' : a.level === 'warn' ? 'var(--warn)' : 'var(--ok)', text: alertName(a), sub: [alertText(a), a.room?.name].filter(Boolean).join(' · '), picture: a.picture })
  for (const x of timers.filter((x) => isAwaited(x.e)).slice(0, 2)) out.push({ key: x.e.entity_id, Icon: Timer, tint: 'var(--brand)', text: spanText(x.left), sub: friendlyName(x.e) })
  if (notices[0]) out.push({ key: notices[0].id, Icon: BellRing, tint: 'var(--brand)', text: notices[0].text, sub: notices[0].title })
  if (next) out.push({ key: next.id, Icon: CalendarDays, text: next.title, sub: whenText(next, now.getTime()) })
  if (player) {
    const words = mediaWords(player)
    out.push({ key: player.entity_id, Icon: Music, text: words.title ?? stateLabel(player), sub: words.by ?? words.from ?? undefined })
  }
  // Doors and windows that are not among the alerts already
  const open = lists.open.filter((p) => !alerts.some((a) => a.entity.entity_id === p.e.entity_id))
  if (open.length) out.push({ key: 'open', Icon: DoorOpen, text: t('{count} open', { count: open.length }), sub: [...new Set(open.map((p) => p.room?.name).filter(Boolean))].slice(0, 3).join(', ') || undefined })
  if (lists.lit.length) out.push({ key: 'lit', Icon: Lightbulb, tint: 'var(--sun)', text: tn(lists.lit.length, '{count} light on', '{count} lights on'), sub: [...new Set(lists.lit.map((p) => p.room?.name).filter(Boolean))].slice(0, 3).join(', ') || undefined })
  if (alarm) out.push({ key: 'alarm', Icon: alarm.state === 'disarmed' ? Shield : ShieldCheck, text: stateLabel(alarm), sub: t('Security') })
  // Only people whom Home Assistant knows: it can tell who is home
  if (people.some((p) => p.entity)) {
    const home = people.filter((p) => p.entity && !p.away)
    out.push({ key: 'people', Icon: Users, text: home.length ? home.map((p) => p.person.name).slice(0, 3).join(', ') : t('Nobody is home'), sub: home.length ? t('At home') : undefined })
  }
  return { lines: out, indoor: lists.avgTemp }
}

function ClockFace() {
  const now = useClock()
  const w = useWeather()
  const night = useNight()
  const days = useForecast('daily')
  const { lines, indoor } = useLines(now)
  const move = drift(Math.floor(now.getTime() / 60_000))
  // The colon and the digits apart: the digits keep their width
  return (
    <div className="grid h-full content-center gap-[5vh] px-[6vw] py-[5vh] transition-transform duration-[3000ms]" style={{ transform: `translate(${move.x}px, ${move.y}px)` }}>
      <div className="flex flex-wrap items-end justify-between gap-x-16 gap-y-8">
        <div className="min-w-0">
          <p className="text-[clamp(84px,19vw,250px)] font-semibold leading-[0.86] tracking-[-0.055em] text-white" data-saver-time>
            <ClockText now={now} />
          </p>
          <p className="mt-[2.5vh] text-[clamp(18px,2.3vw,30px)] font-medium text-white/70 first-letter:uppercase">{dayText(now)}</p>
        </div>
        {w.entity && (
          <div className="grid gap-5 pb-1">
            <div className="flex items-center gap-4 text-white">
              <SkyIcon sky={w.sky} night={night} size={58} strokeWidth={1.5} className="text-white/90" />
              <span className="text-[60px] font-semibold leading-none tracking-[-0.04em] tabular-nums">{w.temperature != null ? `${Math.round(w.temperature)}°` : '-'}</span>
              <span className="leading-tight">
                <span className="block text-[17px] font-semibold text-white/90">{skyLabel(w.sky)}</span>
                {indoor != null && <span className="block text-[15px] text-white/55">{t('Inside {temperature}', { temperature: `${formatNumber(indoor, 1)}°` })}</span>}
              </span>
            </div>
            {days.length > 1 && (
              <div className="flex gap-5">
                {days.slice(1, 5).map((d) => (
                  <span key={d.at} className="grid w-12 justify-items-center gap-1.5 text-center">
                    <span className="text-[13px] font-medium text-white/55 first-letter:uppercase">{weekday(d.at)}</span>
                    <SkyIcon sky={d.sky} size={22} strokeWidth={1.8} className="text-white/85" />
                    <span className="text-[15px] font-semibold tabular-nums text-white/90">{d.high != null ? `${Math.round(d.high)}°` : '-'}</span>
                    {d.low != null && <span className="-mt-1 text-[13px] tabular-nums text-white/45">{`${Math.round(d.low)}°`}</span>}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      {!w.entity && indoor != null && <p className="text-[18px] text-white/70">{t('Inside {temperature}', { temperature: `${formatNumber(indoor, 1)}°` })}</p>}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-x-8 gap-y-5">
        {lines.slice(0, 6).map((l) => (
          <Line key={l.key} Icon={l.Icon} tint={l.tint} text={l.text} sub={l.sub} picture={l.picture} />
        ))}
      </div>
    </div>
  )
}

/** One turn around the home in about eight minutes */
const TURN = (Math.PI * 2) / 480

/** The living home: the camera walks slowly around it, a small clock in the corner */
function HomeFace() {
  const now = useClock()
  const w = useWeather()
  const night = useNight()
  const lite = useView((s) => s.lite)
  const move = drift(Math.floor(now.getTime() / 60_000))
  // Without cards and bars around it the home stands in the middle
  useEffect(() => {
    cameraApi.setBare(true)
    return () => cameraApi.setBare(false)
  }, [])
  useEffect(() => {
    if (lite) return
    let last = performance.now()
    const timer = setInterval(() => {
      const at = performance.now()
      cameraApi.rotateBy(Math.min(0.2, (at - last) / 1000) * TURN)
      last = at
      kick()
    }, 1000 / 24)
    return () => clearInterval(timer)
  }, [lite])
  return (
    // A shade in the corner keeps the clock readable over a bright street or a dark lawn
    <div className="absolute inset-0" style={{ background: `radial-gradient(70% 62% at 0% 100%, ${night ? 'rgb(8 10 16 / 0.72)' : 'rgb(255 255 255 / 0.82)'} 0%, transparent 100%)` }}>
      <div className="absolute bottom-0 left-0 p-10 transition-transform duration-[3000ms]" style={{ transform: `translate(${move.x}px, ${move.y}px)` }}>
        <SmallClock now={now} sky={w.entity && w.temperature != null ? { icon: w.sky, temperature: w.temperature } : null} night={night} className={night ? 'text-white' : 'text-ink'} />
      </div>
    </div>
  )
}

function SmallClock({ now, sky, night, className }: { now: Date; sky: { icon: Sky; temperature: number } | null; night: boolean; className: string }) {
  return (
    <div className={className}>
      <p className="text-[clamp(64px,9vw,120px)] font-semibold leading-[0.9] tracking-[-0.05em]" data-saver-time>
        <ClockText now={now} />
      </p>
      <p className="mt-3 flex items-center gap-3 text-[20px] font-medium opacity-80">
        <span className="first-letter:uppercase">{dayText(now)}</span>
        {sky && (
          <>
            <SkyIcon sky={sky.icon} night={night} size={24} />
            {`${Math.round(sky.temperature)}°`}
          </>
        )}
      </p>
    </div>
  )
}

/** Photos of the family with a small clock and what is worth knowing right now (ui/PhotoFrame.tsx) */
function PhotoFace({ onEmpty }: { onEmpty: (later: boolean) => void }) {
  const now = useClock()
  const w = useWeather()
  const night = useNight()
  const { lines } = useLines(now)
  const move = drift(Math.floor(now.getTime() / 60_000))
  return (
    <div className="relative h-full">
      <PhotoFrame onEmpty={onEmpty} />
      <div className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/75 via-black/35 to-transparent pt-[22vh]">
        <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-6 px-[4vw] pb-[5vh] transition-transform duration-[3000ms]" style={{ transform: `translate(${move.x}px, ${move.y}px)` }}>
          <SmallClock now={now} sky={w.entity && w.temperature != null ? { icon: w.sky, temperature: w.temperature } : null} night={night} className="text-white" />
          <div className="grid max-w-[min(380px,80vw)] gap-3.5">
            {lines.slice(0, 3).map((l) => (
              <Line key={l.key} Icon={l.Icon} tint={l.tint} text={l.text} sub={l.sub} picture={l.picture} />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

/** Bedtime (people in the 3D home go to bed then too), an alarm that is set to night, or "Good night" was pressed here */
function useAsleep() {
  const now = useClock()
  const armed = useHa((s) => ofDomain(s.live, 'alarm_control_panel').some((e) => e.state === 'armed_night'))
  const slept = useRoutine((s) => s.slept)
  return armed || lateNight(now.getTime()) || saidGoodNight(slept, now.getTime())
}

/** How dark the clock is at night, and the real screen of a tablet with Fully Kiosk Browser (0-255) */
const DIM = 0.42
const DIM_SCREEN = 12
/** Home Assistant did not answer (it was starting again): so long after it is back the photos are tried once more (ms) */
const PHOTOS_AGAIN = 5 * 60_000

export default function Saver() {
  const on = useSaver((s) => s.on)
  const leaving = useSaver((s) => s.leaving)
  const chosen = useTablet((s) => s.look)
  const dim = useTablet((s) => s.dim)
  const night = useNight()
  // Dark while the home sleeps, not already after sunset: a winter evening is long, and everyone is up
  const asleep = useAsleep()
  // Without a photo to show, and while it should be dark, the clock takes their place
  const [none, setNone] = useState<'empty' | 'later' | null>(null)
  if (none && !on) setNone(null)
  const offline = useHa((s) => Boolean(s.offline))
  useEffect(() => {
    if (none !== 'later' || offline) return
    const timer = window.setTimeout(() => setNone(null), PHOTOS_AGAIN)
    return () => window.clearTimeout(timer)
  }, [none, offline])
  const look = chosen === 'photos' && (none || (dim && asleep)) ? 'clock' : chosen
  const dark = on && !leaving && dim && asleep && look === 'clock'
  // The interface under a see-through clock fades away (index.css)
  useEffect(() => {
    if (!on || leaving) return
    document.body.dataset.saver = look
    return () => {
      delete document.body.dataset.saver
    }
  }, [on, leaving, look])
  useEffect(() => {
    if (!dark) return
    screenDim(DIM_SCREEN)
    return () => screenDim(null)
  }, [dark])
  // Any key ends it too, and does nothing else
  useEffect(() => {
    if (!on) return
    const onKey = (e: KeyboardEvent) => {
      // The Escape that closes open windows while the clock is up (ui/idle.ts > goHome) is no key press
      if (!e.isTrusted) return
      e.preventDefault()
      e.stopPropagation()
      useSaver.getState().stop()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [on])
  if (!on) return null
  const swallow = (e: React.SyntheticEvent) => {
    e.stopPropagation()
  }
  return createPortal(
    <div
      id="saver"
      data-look={look}
      data-leaving={leaving ? '1' : undefined}
      role="button"
      tabIndex={-1}
      aria-label={t('Show the home')}
      className={`fixed inset-0 z-[100] cursor-none touch-none overflow-hidden ${leaving ? 'saver-out' : 'saver-in'} ${look === 'clock' ? (night || dark ? 'saver-night' : 'saver-day') : ''}`}
      onPointerDown={(e) => {
        swallow(e)
        useSaver.getState().stop()
      }}
      onPointerUp={swallow}
      onClick={swallow}
      onWheel={(e) => {
        swallow(e)
        useSaver.getState().stop()
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="h-full transition-opacity duration-1000" style={{ opacity: dark ? DIM : 1 }}>
        {look === 'clock' ? <ClockFace /> : look === 'photos' ? <PhotoFace onEmpty={(later) => setNone(later ? 'later' : 'empty')} /> : <HomeFace />}
      </div>
    </div>,
    document.body,
  )
}
