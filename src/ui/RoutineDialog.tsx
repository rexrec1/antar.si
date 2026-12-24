import { AirVent, Blinds, Check, ChevronDown, Clock, DoorClosed, DoorOpen, Flame, Lamp, Lightbulb, LoaderCircle, Lock, LogOut, type LucideIcon, MoonStar, Music2, ShieldCheck, Sparkles, TriangleAlert, Warehouse, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { canToggle, toggle } from '@/ha/actions'
import { friendlyName, stateLabel } from '@/ha/derive'
import { useHa } from '@/ha/store'
import { t, tn } from '@/i18n'
import { bindingsOf } from '@/model/bindings'
import { useLayout } from '@/model/layoutStore'
import { type Device, isHot, type RoutineId, type TaskId } from '@/model/routines'
import { CodeField } from './AlarmControl'
import { itemName } from './Bindings'
import { tick } from './haptics'
import { KIND_ICON } from './kindIcons'
import { closeRoutine, finishRoutine, goOn, type Job, namesOf, openRoutine, type Plan, progressOf, setAlso, setSkipped, setTask, startRoutine, strayOpenings, useExtras, useRoutine, useRoutinePlan, waitsForDoor } from './routine'
import { nameIn } from './shortName'
import { Switch } from './Switch'
import { useHomeLists } from './useHome'

/*
 * "Leaving" and "Good night": one press for the whole home. The window first shows what is still on, open or unlocked and
 * what will happen to it; every line can be switched off, and single devices can be left out (both remembered on this
 * device). After the press every line shows whether its devices have followed. The work itself is in ui/routine.ts.
 */

/** The name of a routine: on its button in the home's card and on the one that starts it */
const NAME: Record<RoutineId, string> = { leave: t('Leaving'), night: t('Good night') }
const SIGN: Record<RoutineId, LucideIcon> = { leave: LogOut, night: MoonStar }
const TINT: Record<RoutineId, string> = { leave: 'var(--brand)', night: 'var(--media)' }

/** The two buttons: in the card of the home and on the Dashboard */
export function RoutineButtons({ className, pill }: { className?: string; pill?: boolean }) {
  return (
    <div className={className}>
      {(['leave', 'night'] as const).map((id) => {
        const Icon = SIGN[id]
        return (
          <button
            key={id}
            type="button"
            data-routine={id}
            onClick={() => (tick(), openRoutine(id))}
            className={pill ? 'glass flex h-11 touch-manipulation items-center gap-2 rounded-full px-4 text-[13.5px] font-semibold' : 'flex h-14 min-w-0 touch-manipulation items-center gap-2.5 rounded-[20px] bg-surface-2 px-2.5 text-[14px] font-semibold'}
          >
            {pill ? (
              <Icon size={16} style={{ color: TINT[id] }} />
            ) : (
              <span className="tinted grid size-9 shrink-0 place-items-center rounded-full" style={{ '--tint': TINT[id] } as React.CSSProperties}>
                <Icon size={18} strokeWidth={2.1} />
              </span>
            )}
            <span className="truncate">{NAME[id]}</span>
          </button>
        )
      })}
    </div>
  )
}

/** The window, mounted once (App) */
export default function RoutineDialog() {
  const open = useRoutine((s) => s.open)
  return open && createPortal(<Window key={open} id={open} />, document.body)
}

const LOOK: Record<TaskId, { Icon: LucideIcon; tint: string }> = {
  lights: { Icon: Lightbulb, tint: 'var(--sun)' },
  apart: { Icon: Lamp, tint: 'var(--sun)' },
  players: { Icon: Music2, tint: 'var(--media)' },
  cooling: { Icon: AirVent, tint: 'var(--cool)' },
  windows: { Icon: DoorOpen, tint: 'var(--warn)' },
  garage: { Icon: Warehouse, tint: 'var(--warn)' },
  locks: { Icon: Lock, tint: 'var(--miss)' },
  blinds: { Icon: Blinds, tint: 'var(--cover)' },
  robots: { Icon: KIND_ICON.robotVacuum, tint: 'var(--air)' },
  also: { Icon: Sparkles, tint: 'var(--brand)' },
  alarm: { Icon: ShieldCheck, tint: 'var(--ok)' },
}
const TITLE: Record<TaskId, string> = {
  lights: t('Lights'),
  apart: '',
  players: t('Music and TV'),
  cooling: t('Cooling and fans'),
  windows: t('Windows'),
  garage: t('Garage and gate'),
  locks: t('Door locks'),
  blinds: t('Blinds and curtains'),
  robots: t('Robot vacuum'),
  also: '',
  alarm: t('Alarm'),
}
/** Lines that are only there when there is something to do */
const QUIET: TaskId[] = ['apart', 'cooling', 'windows']

const names = (devices: Device[]) => devices.map((d) => friendlyName(d.e)).join(', ')

/** What a line is about right now */
function stateText({ task, todo }: Job, plan: Plan) {
  const count = todo.length
  switch (task) {
    case 'lights':
    case 'apart':
      return count ? tn(count, '{count} light on', '{count} lights on') : t('All lights are off')
    case 'players':
    case 'cooling':
      return count ? names(todo) : t('Off')
    case 'blinds':
      return count ? t('{count} open', { count }) : t('Closed')
    case 'windows':
    case 'garage':
      return count ? t('Open: {names}', { names: names(todo) }) : t('Closed')
    case 'locks':
      return count ? t('Unlocked: {names}', { names: names(todo) }) : t('Locked')
    case 'robots':
      return count ? t('Cleans while nobody is home') : t('Cleaning')
    case 'alarm':
      return count ? plan.alarm!.label : stateLabel(plan.alarm!.e)
    case 'also':
      return ''
  }
}

function Row({ id, job, plan }: { id: RoutineId; job: Job; plan: Plan }) {
  const run = useRoutine((s) => s.run)
  const now = useRoutine((s) => s.now)
  const entities = useHa((s) => s.entities)
  const [wide, setWide] = useState(false)
  const { task, todo, skipped } = job
  const progress = run && progressOf(task, run, entities, now)
  const idle = !todo.length
  const { Icon, tint } = LOOK[task]
  const title = task === 'apart' ? (id === 'night' ? t('Lights in the bedrooms') : t('Lights outside')) : TITLE[task]
  // Single devices can be left out where there are several, or where one is left out already
  const list = !run && ['lights', 'apart', 'players', 'cooling', 'windows', 'garage', 'locks', 'blinds', 'robots'].includes(task) && todo.length + skipped.length > (skipped.length ? 0 : 1)
  const color = progress?.state === 'late' ? 'var(--miss)' : progress?.state === 'done' || (idle && !skipped.length && task !== 'robots') ? 'var(--ok)' : tint
  const text = progress?.late.length ? t('Does not answer: {names}', { names: namesOf(progress.late, entities) }) : run && progress?.state === 'waits' && task === 'locks' && waitsForDoor(run, entities) ? t('Locks as soon as the door is closed') : stateText(job, plan)
  const Head = list ? 'button' : 'div'
  return (
    <div data-task={task} data-state={progress?.state ?? (idle ? 'settled' : job.on ? 'todo' : 'off')} className={`rounded-[20px] bg-surface-2 transition-opacity ${!run && !idle && !job.on ? 'opacity-60' : run && !progress && !idle ? 'opacity-45' : ''}`}>
      <div className="flex min-h-15 items-center gap-1 py-1.5 pl-2 pr-3.5">
        <Head {...(list ? { type: 'button' as const, 'aria-expanded': wide, onClick: () => (tick(), setWide(!wide)) } : {})} className="flex min-h-11 min-w-0 flex-1 touch-manipulation items-center gap-3 text-left">
          <span className="tinted grid size-10 shrink-0 place-items-center rounded-full" style={{ '--tint': color } as React.CSSProperties}>
            <Icon size={19} strokeWidth={2.1} />
          </span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="flex items-center gap-1 text-[14.5px] font-semibold">
              <span className="truncate">{title}</span>
              {list && <ChevronDown size={15} className={`shrink-0 text-ink-3 transition-transform ${wide ? 'rotate-180' : ''}`} />}
            </span>
            <span className="line-clamp-2 text-[12.5px] text-ink-2">
              {text}
              {skipped.length > 0 && ` · ${tn(skipped.length, '{count} stays as it is', '{count} stay as they are')}`}
            </span>
          </span>
        </Head>
        {progress ? <StateSign state={progress.state} /> : idle ? !skipped.length && <StateSign state="done" /> : !run && <Switch id={`routine-${task}`} size="lg" on={job.on} tint={task === 'locks' ? 'var(--ok)' : undefined} label={title} onChange={() => (tick(), setTask(id, task, !job.on))} />}
      </div>
      {list && wide && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-0.5 px-2 pb-2">
          {[...todo.map((d) => ({ d, takes: true })), ...skipped.map((d) => ({ d, takes: false }))]
            .sort((a, b) => friendlyName(a.d.e).localeCompare(friendlyName(b.d.e)))
            .map(({ d, takes }) => (
              <button
                key={d.e.entity_id}
                type="button"
                role="checkbox"
                aria-checked={takes}
                data-routine-device={d.e.entity_id}
                onClick={() => (tick(), setSkipped(id, d.e.entity_id, takes))}
                className="flex min-h-12 touch-manipulation items-center gap-3 rounded-2xl px-1 text-left"
              >
                <span className={`mx-2 grid size-6 shrink-0 place-items-center rounded-full ${takes ? 'bg-brand text-on-brand' : 'ring-2 ring-inset ring-line'}`}>{takes && <Check size={14} strokeWidth={3} />}</span>
                <span className="min-w-0 leading-tight">
                  <span className={`block truncate text-[13.5px] font-semibold ${takes ? '' : 'text-ink-3'}`}>{nameIn(friendlyName(d.e), d.room)}</span>
                  <span className="block truncate text-[12px] text-ink-3">{[d.room?.name, takes ? null : t('Stays as it is')].filter(Boolean).join(' · ')}</span>
                </span>
              </button>
            ))}
        </div>
      )}
    </div>
  )
}

/** How far a line is */
function StateSign({ state }: { state: 'waits' | 'busy' | 'done' | 'late' }) {
  const [Icon, color, label] = ({ waits: [Clock, 'var(--ink-3)', t('Waiting')], busy: [LoaderCircle, 'var(--brand)', t('Working')], done: [Check, 'var(--ok)', t('Done')], late: [TriangleAlert, 'var(--miss)', t('Does not answer')] } as const)[state]
  return (
    <span className="grid size-9 shrink-0 place-items-center" title={label} style={{ color }}>
      <Icon size={22} strokeWidth={2.4} aria-label={label} className={state === 'busy' ? 'animate-spin' : ''} />
    </span>
  )
}

/** A scene or script of Home Assistant that runs too: what this app cannot know, like lowering the heating */
function Also({ id }: { id: RoutineId }) {
  const all = useExtras()
  const chosen = useRoutine((s) => s.choice[id].also)
  const run = useRoutine((s) => s.run)
  const picked = all.find((e) => e.entity_id === chosen)
  if (!all.length || (run && !picked)) return null
  const Icon = LOOK.also.Icon
  return (
    <div data-task="also" data-state={picked ? 'todo' : 'off'} className="relative flex min-h-15 items-center gap-3 rounded-[20px] bg-surface-2 py-1.5 pl-2 pr-3.5 has-[select:focus-visible]:ring-2 has-[select:focus-visible]:ring-brand">
      <span className={`grid size-10 shrink-0 place-items-center rounded-full ${picked ? 'tinted' : 'bg-surface text-ink-3'}`} style={{ '--tint': LOOK.also.tint } as React.CSSProperties}>
        <Icon size={19} />
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block truncate text-[14.5px] font-semibold">{t('Also run')}</span>
        <span className="block truncate text-[12.5px] text-ink-2">{picked ? friendlyName(picked) : t('Scene or script of Home Assistant')}</span>
      </span>
      {run ? <StateSign state="done" /> : <ChevronDown size={18} className="mr-2 shrink-0 text-ink-3" />}
      {/* The list of the device itself opens wherever the line is pressed */}
      <select id="routine-also" aria-label={t('Also run')} value={picked ? chosen! : ''} disabled={Boolean(run)} onChange={(ev) => setAlso(id, ev.target.value || null)} className="absolute inset-0 size-full cursor-pointer appearance-none opacity-0">
        <option value="">{t('None')}</option>
        {all.map((e) => (
          <option key={e.entity_id} value={e.entity_id}>
            {friendlyName(e)}
          </option>
        ))}
      </select>
    </div>
  )
}

/** Open doors and windows that nothing here can close, and things that are hot */
function Left({ plan }: { plan: Plan }) {
  const levels = useLayout((s) => s.layout?.levels)
  const entities = useHa((s) => s.entities)
  const registry = useHa((s) => s.registry)
  const lists = useHomeLists()
  const { open, hot } = useMemo(() => {
    const items = (levels ?? []).flatMap((l) => l.items)
    // What a line above closes is not named twice
    const above = new Set(plan.jobs.filter((j) => j.task === 'garage' || j.task === 'windows').flatMap((j) => [...j.todo, ...j.skipped].map((d) => d.item?.id)))
    const planned = lists.open.filter((p) => !above.has(p.item.id)).map((p) => ({ key: p.e.entity_id, text: [p.room?.name, nameIn(itemName(p.item, p.e), p.room)].filter(Boolean).join(' · ') }))
    const stray = strayOpenings(entities, registry, new Set(items.flatMap(bindingsOf))).map((e) => ({ key: e.entity_id, text: friendlyName(e) }))
    return { open: [...planned, ...stray], hot: items.filter((it) => isHot(it, entities)) }
  }, [levels, entities, registry, lists.open, plan.jobs])
  if (!open.length && !hot.length) return null
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5" data-left={open.length + hot.length}>
      {hot.map((it) => {
        const e = it.entityId ? entities[it.entityId] : undefined
        const Icon = KIND_ICON[it.kind] ?? Flame
        return (
          <div key={it.id} data-hot={it.id} className="flex min-h-14 items-center gap-3 rounded-[20px] bg-warn-50 py-1.5 pl-2 pr-3.5">
            <span className="tinted grid size-10 shrink-0 place-items-center rounded-full" style={{ '--tint': 'var(--warn)' } as React.CSSProperties}>
              <Icon size={19} />
            </span>
            <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{t('{name} is on', { name: itemName(it, e) })}</span>
            {e && canToggle(e) && <Switch size="lg" on tint="var(--warn)" label={t('Turn on or off')} onChange={() => (tick(), void toggle(e))} />}
          </div>
        )
      })}
      {open.length > 0 && (
        <div data-still-open={open.length} className="flex items-start gap-3 rounded-[20px] bg-warn-50 py-2.5 pl-2 pr-3.5">
          <span className="tinted grid size-10 shrink-0 place-items-center rounded-full" style={{ '--tint': 'var(--warn)' } as React.CSSProperties}>
            <DoorOpen size={19} />
          </span>
          <span className="min-w-0 flex-1 pt-0.5 leading-snug">
            <span className="block text-[14px] font-semibold">{t('Still open')}</span>
            {open.map((o) => (
              <span key={o.key} className="block truncate text-[12.5px] text-ink-2">
                {o.text}
              </span>
            ))}
          </span>
        </div>
      )}
    </div>
  )
}

/** Goes away by itself after this long when nothing is left to look at (ms) */
const STAY_MS = 5000

function Window({ id }: { id: RoutineId }) {
  const plan = useRoutinePlan(id)
  const run = useRoutine((s) => s.run)
  const now = useRoutine((s) => s.now)
  const entities = useHa((s) => s.entities)
  const [code, setCode] = useState('')
  const field = useRef<HTMLDivElement>(null)
  const rows = plan.jobs.filter((j) => j.task !== 'also' && (j.todo.length || j.skipped.length || !QUIET.includes(j.task) || run?.steps.some((s) => s.task === j.task)))
  const alarmOn = plan.jobs.some((j) => j.task === 'alarm' && j.on && j.todo.length > 0)
  const wantsCode = !run && alarmOn && Boolean(plan.alarm?.needsCode)
  const over = Boolean(run?.over)
  const clean = over && run!.steps.every((s) => !progressOf(s.task, run!, entities, now)?.late.length)

  useEffect(() => {
    if (!clean) return
    const timer = setTimeout(finishRoutine, STAY_MS)
    return () => clearTimeout(timer)
  }, [clean])
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return
      // The Escape of a tablet that goes back to the whole home (ui/idle.ts) does not stop what is running
      if (!ev.isTrusted && run && !run.over) return
      ev.stopPropagation()
      closeRoutine()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [run])

  const Icon = SIGN[id]
  const title = over ? (id === 'leave' ? t('See you soon') : t('Sleep well')) : id === 'leave' ? t('Before you leave') : t('Before you go to bed')
  const rest = run?.exit ? (run.exit.door ? t('The rest follows when the door has closed behind you.') : t('The rest follows in {seconds} s.', { seconds: Math.max(0, Math.ceil((run.exit.at - now) / 1000)) })) : null
  const wide = 'flex h-14 touch-manipulation items-center justify-center gap-2.5 rounded-[20px] px-5 text-[16px] font-semibold disabled:opacity-55'
  return (
    <div className="fixed inset-0 z-[60] grid place-items-end bg-black/40 sm:place-items-center sm:p-6" onClick={() => !run && closeRoutine()}>
      <div
        id="routine"
        role="dialog"
        aria-label={title}
        data-routine-id={id}
        data-run={run ? (over ? 'over' : run.exit ? 'waits' : 'busy') : ''}
        onClick={(ev) => ev.stopPropagation()}
        className={`pop-in glass flex max-h-[calc(100dvh-24px)] w-full max-w-[520px] flex-col overflow-hidden rounded-t-[28px] text-ink sm:max-h-[calc(100dvh-48px)] sm:rounded-[28px] ${wantsCode ? 'md:max-w-[860px]' : ''}`}
      >
        <div className="flex items-center gap-3 p-4 pb-3">
          <span className="tinted grid size-12 shrink-0 place-items-center rounded-full" style={{ '--tint': over ? 'var(--ok)' : TINT[id] } as React.CSSProperties}>
            {over ? <Check size={23} strokeWidth={2.6} /> : <Icon size={22} strokeWidth={2.1} />}
          </span>
          <h2 className="min-w-0 flex-1 truncate text-[20px] font-semibold tracking-[-0.02em]">{title}</h2>
          <button type="button" id="routine-close" onClick={closeRoutine} className="grid size-11 shrink-0 touch-manipulation place-items-center rounded-full bg-surface-2 text-ink-2 hover:text-ink" title={t('Close')} aria-label={t('Close')}>
            <X size={19} />
          </button>
        </div>
        {/* The keys for the alarm code stand beside the list where there is room, below it on a phone */}
        <div className={`grid min-h-0 grid-cols-[minmax(0,1fr)] gap-x-4 gap-y-1.5 overflow-y-auto overscroll-contain px-4 pb-4 ${wantsCode ? 'md:grid-cols-[minmax(0,1fr)_340px]' : ''}`}>
          <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-1.5">
            <Left plan={plan} />
            {rows.map((j) => (
              <Row key={j.task} id={id} job={j} plan={plan} />
            ))}
            <Also id={id} />
          </div>
          {wantsCode && (
            <div ref={field}>
              <CodeField digits={plan.alarm!.e.attributes.code_format === 'number'} value={code} onChange={setCode} placeholder={t('Alarm code (to arm and disarm)')} />
            </div>
          )}
        </div>
        <div className="grid gap-2.5 px-4 pb-[max(16px,env(safe-area-inset-bottom))]">
          {rest && (
            <p id="routine-rest" className="px-1 text-center text-[14px] font-semibold leading-snug">
              {rest}
            </p>
          )}
          {!run && (
            <button type="button" id="routine-go" onClick={() => (tick(), wantsCode && !code ? field.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }) : startRoutine(id, code))} className={`${wide} ${wantsCode && !code ? 'bg-surface-2' : 'bg-brand text-on-brand hover:bg-brand-600'}`}>
              {wantsCode && !code ? t('Enter the alarm code') : NAME[id]}
            </button>
          )}
          {run?.exit && (
            <div className="grid grid-cols-2 gap-2">
              <button type="button" id="routine-stop" onClick={closeRoutine} className={`${wide} bg-surface-2`}>
                {t('Stop')}
              </button>
              <button type="button" id="routine-now" onClick={() => (tick(), goOn())} className={`${wide} bg-brand text-on-brand hover:bg-brand-600`}>
                <DoorClosed size={19} />
                {t('Now')}
              </button>
            </div>
          )}
          {run && !run.exit && (
            <button type="button" id="routine-done" onClick={() => (over ? finishRoutine() : closeRoutine())} className={`${wide} bg-surface-2`}>
              {t('Close')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
