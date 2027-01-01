import { AlarmSmoke, BatteryLow, BellRing, Check, CircleHelp, Clock, CloudOff, DoorOpen, Download, Droplet, Flame, Lock, type LucideIcon, ShieldAlert, Snowflake, Sprout, Trash2, TriangleAlert, WashingMachine, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { friendlyName, relativeTime } from '@/ha/derive'
import { dismissNotice, type Notice, useNotices } from '@/ha/notices'
import { useHa } from '@/ha/store'
import { t, tn } from '@/i18n'
import { type AlertKind, batteryPercent, type HomeAlert, sinceOf } from '@/model/attention'
import { useLayout } from '@/model/layoutStore'
import { useView } from '@/scene/camera'
import { itemName } from './Bindings'
import { chipClass } from './chip'
import { tick } from './haptics'
import { logClock } from './logText'
import { emptied, machineName } from './machines'
import { Popover } from './Popover'
import { useAttention, useLater } from './useAttention'
import { openVisitor, seenVisitors } from './visitors'
import { binNames, binsOut, useWaste, wasteClock } from './waste'
import { dayName } from './whenText'

/*
 * What needs a look (model/attention.ts) and the messages of Home Assistant (ha/notices.ts): a chip before all others that
 * is only there when there is something, its list, and the most important lines at the top of the home's card. A press on a
 * line shows the device in the home; "Tomorrow" puts it off for a day on this device.
 */

const ICON: Record<AlertKind, LucideIcon> = {
  leak: Droplet,
  smoke: AlarmSmoke,
  gas: AlarmSmoke,
  co: AlarmSmoke,
  safety: ShieldAlert,
  tamper: ShieldAlert,
  jammed: Lock,
  stuck: CircleHelp,
  problem: TriangleAlert,
  battery: BatteryLow,
  heating: Flame,
  cooling: Snowflake,
  open: DoorOpen,
  thirsty: Sprout,
  update: Download,
  offline: CloudOff,
  done: WashingMachine,
  waste: Trash2,
  visitor: BellRing,
}

const minutes = (a: HomeAlert) => Math.max(1, Math.round((Date.now() - sinceOf(a.entity)) / 60_000))
const howLong = (a: HomeAlert) => {
  const m = minutes(a)
  return m < 90 ? tn(m, 'open for {count} minute', 'open for {count} minutes') : m < 2880 ? tn(Math.round(m / 60), 'open for {count} hour', 'open for {count} hours') : tn(Math.round(m / 1440), 'open for {count} day', 'open for {count} days')
}

/** "Finished 20 min ago" */
export const finishedText = (at = Date.now()) => t('Finished {time}', { time: relativeTime(new Date(at).toISOString()) })

/** What happened, in a few words */
export function alertText(a: HomeAlert): string {
  switch (a.kind) {
    case 'leak':
      return t('Water detected')
    case 'smoke':
      return t('Smoke detected')
    case 'gas':
      return t('Gas detected')
    case 'co':
      return t('Carbon monoxide detected')
    case 'safety':
      return t('Not safe')
    case 'tamper':
      return t('Someone tampers with it')
    case 'jammed':
      return t('The lock is jammed')
    case 'stuck':
      return t('Stuck, needs help')
    case 'problem':
      return t('Reports a problem')
    case 'battery': {
      const n = batteryPercent(a.entity)
      return n == null ? t('Battery is low') : t('Battery is low: {percent}%', { percent: Math.round(n) })
    }
    case 'heating':
      return t('Open while the heating is on')
    case 'cooling':
      return t('Open while the cooling is on')
    case 'open':
      return howLong(a)
    case 'thirsty':
      return t('Wants water')
    case 'update':
      return t('Update available')
    case 'offline':
      return t('Does not answer')
    case 'done':
      return finishedText(a.at)
    case 'visitor':
      return [relativeTime(new Date(a.at ?? 0).toISOString()), logClock(a.at ?? 0)].join(' · ')
    case 'waste': {
      const { next } = useWaste.getState()
      return next ? t('{day}: {bins}', { day: dayName(next.day, wasteClock()), bins: binNames(next) }) : ''
    }
  }
}

/** What it is about: the thing in the plan, else the name Home Assistant gives it */
export function alertName(a: HomeAlert): string {
  if (a.kind === 'done' && a.item) return machineName(a.item, useHa.getState().entities)
  if (a.kind === 'waste') return t('Put the bins out')
  if (a.kind === 'visitor') return (a.count ?? 1) > 1 ? tn(a.count!, 'Someone rang {count} time', 'Someone rang {count} times') : t('Someone rang')
  // A battery, a leak or a problem is the sensor's own; a door, a plant or a robot is the thing itself
  const own = a.item && !['battery', 'update', 'problem', 'offline'].includes(a.kind) && !['leak', 'smoke', 'gas', 'co'].includes(a.kind)
  return own && a.item ? itemName(a.item, a.entity) : friendlyName(a.entity)
}

const TINT = { danger: 'var(--miss)', warn: 'var(--warn)', note: 'var(--ok)', info: 'var(--ink-3)' }
const FILL = { danger: 'bg-miss-50', warn: 'bg-warn-50', note: 'bg-ok-50', info: 'bg-surface-2' }

function show(a: HomeAlert) {
  if (a.visit) return openVisitor(a.visit)
  if (!a.item || !a.level3d) return
  const L = useLayout.getState()
  if (L.levelId !== a.level3d.id) L.setLevel(a.level3d.id)
  L.select({ type: 'item', id: a.item.id })
  if (a.room) useView.getState().request({ kind: 'room', id: a.room.id })
}

export function AlertRow({ a, onShow, filled }: { a: HomeAlert; onShow?: () => void; filled?: boolean }) {
  const Icon = ICON[a.kind]
  const later = useLater((s) => s.later)
  const where = a.room?.name
  return (
    <div data-alert={a.id} data-alert-level={a.level} className={`flex items-center gap-1 rounded-2xl ${filled ? FILL[a.level] : 'hover:bg-surface-2'}`}>
      <button
        type="button"
        disabled={!a.item && !a.visit}
        onClick={() => {
          tick()
          onShow?.()
          show(a)
        }}
        className="flex min-h-13 min-w-0 flex-1 touch-manipulation items-center gap-3 px-2 text-left"
      >
        {a.picture ? (
          <img src={a.picture} alt="" draggable={false} className="size-11 shrink-0 rounded-xl object-cover" />
        ) : (
          <span className="tinted grid size-9 shrink-0 place-items-center rounded-full" style={{ '--tint': TINT[a.level] } as React.CSSProperties}>
            <Icon size={18} />
          </span>
        )}
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-[13.5px] font-semibold">{alertName(a)}</span>
          <span className="block truncate text-[12px] text-ink-2 first-letter:uppercase">{[alertText(a), where].filter(Boolean).join(' · ')}</span>
        </span>
      </button>
      {a.kind === 'done' && a.item && (
        <button
          type="button"
          data-emptied
          onClick={() => (tick(), emptied(a.item!.id))}
          className="grid size-11 shrink-0 touch-manipulation place-items-center rounded-full text-ok"
          title={t('Emptied')}
          aria-label={t('Emptied')}
        >
          <Check size={20} strokeWidth={2.4} />
        </button>
      )}
      {a.kind === 'waste' && (
        <button
          type="button"
          data-bins-out
          onClick={() => (tick(), binsOut(true))}
          className="grid size-11 shrink-0 touch-manipulation place-items-center rounded-full text-ok"
          title={t('Bins are out')}
          aria-label={t('Bins are out')}
        >
          <Check size={20} strokeWidth={2.4} />
        </button>
      )}
      {a.kind === 'visitor' && (
        <button
          type="button"
          data-visitors-seen
          onClick={() => (tick(), seenVisitors())}
          className="grid size-11 shrink-0 touch-manipulation place-items-center rounded-full text-ok"
          title={t('Seen')}
          aria-label={t('Seen')}
        >
          <Check size={20} strokeWidth={2.4} />
        </button>
      )}
      {a.level !== 'danger' && a.kind !== 'done' && a.kind !== 'waste' && a.kind !== 'visitor' && (
        <button
          type="button"
          onClick={() => (tick(), later(a.id))}
          className="grid size-11 shrink-0 touch-manipulation place-items-center rounded-full text-ink-3 hover:text-ink"
          title={t('Remind me tomorrow')}
          aria-label={t('Remind me tomorrow')}
        >
          <Clock size={17} />
        </button>
      )}
    </div>
  )
}

export function NoticeRow({ n }: { n: Notice }) {
  const wash = /wash|laundry|dry|dish|pral|suš|perilo|wäsche|lavad|bucato/i.test(`${n.title} ${n.text}`)
  return (
    <div data-notice={n.id} className="flex items-center gap-1 rounded-2xl hover:bg-surface-2">
      <span className="flex min-h-13 min-w-0 flex-1 items-center gap-3 px-2 py-2">
        <span className="tinted grid size-9 shrink-0 place-items-center rounded-full" style={{ '--tint': 'var(--brand)' } as React.CSSProperties}>
          {wash ? <WashingMachine size={18} /> : <BellRing size={18} />}
        </span>
        <span className="min-w-0 leading-snug">
          {n.title && <span className="block text-[13.5px] font-semibold">{n.title}</span>}
          <span className="line-clamp-4 text-[12.5px] text-ink-2">{n.text}</span>
          <span className="block text-[11.5px] text-ink-3">{relativeTime(new Date(n.at).toISOString())}</span>
        </span>
      </span>
      <button type="button" data-notice-dismiss onClick={() => (tick(), dismissNotice(n.id))} className="grid size-11 shrink-0 touch-manipulation place-items-center rounded-full text-ink-3 hover:text-ink" title={t('Dismiss')} aria-label={t('Dismiss')}>
        <X size={17} />
      </button>
    </div>
  )
}

const head = 'px-2 pb-1 pt-2 text-[12px] font-semibold text-ink-3'

/** The bins have a chip of their own (ui/WasteChip.tsx) */
const beside = (a: HomeAlert) => a.kind !== 'waste'

export function AttentionList({ close }: { close: () => void }) {
  const alerts = useAttention().filter(beside)
  const notices = useNotices((s) => s.list)
  const main = alerts.filter((a) => a.level !== 'info')
  const updates = alerts.filter((a) => a.kind === 'update')
  const offline = alerts.filter((a) => a.kind === 'offline')
  return (
    <div className="grid gap-0.5">
      {!alerts.length && !notices.length && <p className="px-2 py-2 text-[13.5px] text-ink-2">{t('Everything is fine at home.')}</p>}
      {main.map((a) => (
        <AlertRow key={a.id} a={a} onShow={close} />
      ))}
      {notices.length > 0 && <p className={head}>{t('Messages')}</p>}
      {notices.map((n) => (
        <NoticeRow key={n.id} n={n} />
      ))}
      {updates.length > 0 && <p className={head}>{t('Updates')}</p>}
      {updates.map((a) => (
        <AlertRow key={a.id} a={a} onShow={close} />
      ))}
      {offline.length > 0 && <p className={head}>{t('Not answering')}</p>}
      {offline.map((a) => (
        <AlertRow key={a.id} a={a} onShow={close} />
      ))}
    </div>
  )
}

/** The first chip of the row; not there when the home is fine and Home Assistant has nothing to say */
export function AttentionChip() {
  const alerts = useAttention().filter(beside)
  const notices = useNotices((s) => s.list)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  const main = alerts.filter((a) => a.level !== 'info')
  const count = main.length + notices.length
  if (!count && !open) return null
  const danger = main.find((a) => a.level === 'danger')
  const warn = main.some((a) => a.level === 'warn')
  // Nothing but a machine that has finished: the chip says which one
  const only = count === 1 && main[0]?.level === 'note' ? main[0] : null
  const tint = danger ? TINT.danger : warn ? TINT.warn : only ? TINT.note : 'var(--brand)'
  const Icon = danger || warn ? TriangleAlert : only ? ICON[only.kind] : BellRing
  return (
    <>
      <button
        ref={ref}
        type="button"
        id="kpi-attention"
        aria-expanded={open}
        title={t('Needs a look')}
        onClick={() => {
          tick()
          setOpen((o) => !o)
        }}
        className={`${chipClass} ${danger ? 'ring-2 ring-miss' : ''}`}
      >
        {only?.picture ? (
          <img src={only.picture} alt="" draggable={false} className="size-9 shrink-0 rounded-full object-cover" />
        ) : (
          <span className="tinted grid size-9 shrink-0 place-items-center rounded-full" style={{ '--tint': tint } as React.CSSProperties}>
            <Icon size={18} strokeWidth={2.2} />
          </span>
        )}
        <span className="sr-only">{t('Needs a look')} </span>
        <span className="max-w-44 truncate text-[15px] font-semibold tabular-nums">{danger ? alertText(danger) : only ? alertName(only) : count}</span>
      </button>
      {open && (
        <Popover anchor={ref} onClose={() => setOpen(false)} label={t('Needs a look')} width={380}>
          <AttentionList close={() => setOpen(false)} />
        </Popover>
      )}
    </>
  )
}

/** The most important lines in the home's card (ui/ViewCards.tsx > Overview) */
export function AttentionTop({ max = 2 }: { max?: number }) {
  const alerts = useAttention().filter((a) => a.level !== 'info')
  if (!alerts.length) return null
  return (
    <div className="grid gap-1.5">
      {alerts.slice(0, max).map((a) => (
        <AlertRow key={a.id} a={a} filled />
      ))}
    </div>
  )
}

/** Icon of an alert, for the clock */
export const alertIcon = (a: HomeAlert) => ICON[a.kind]
