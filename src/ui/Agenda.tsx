import { CalendarDays, Check, ListTodo, Plus, ShoppingCart } from 'lucide-react'
import { createElement, useMemo, useRef, useState } from 'react'
import { type AgendaEvent, agendaName, type TodoItem, upcoming, useEvents, useTodoItems, useTodoLists } from '@/ha/agenda'
import { friendlyName, isUnavailable, num } from '@/ha/derive'
import type { HassEntity } from '@/ha/types'
import { formatNumber, t } from '@/i18n'
import { chipClass } from './chip'
import { tick } from './haptics'
import { Popover } from './Popover'
import { useClock } from './useClock'
import { besideWaste, useWaste } from './waste'
import { dayName, hoursOf } from './whenText'

/*
 * Calendar and to-do lists of Home Assistant (ha/agenda.ts): what is coming, the shopping list to tick off in the kitchen.
 * As chips over the scene and as cards on the Dashboard.
 */

/** Colors of the calendars, in the order of their names; the name stands beside them when there is more than one */
const DOTS = ['var(--chart)', 'var(--chart-heat)', 'var(--cover)', 'var(--from-sun)', 'var(--media)', 'var(--from-battery)']

function EventRow({ e, now, dot, name }: { e: AgendaEvent; now: number; dot: string; name: string | null }) {
  const live = e.start <= now && !e.allDay
  return (
    <li className="flex min-h-12 items-center gap-3 py-1" data-event={e.id}>
      <span className="w-1 shrink-0 self-stretch rounded-full" style={{ background: dot }} />
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block truncate text-[13.5px] font-semibold">{e.title}</span>
        <span className="block truncate text-[12px] text-ink-3">{[live ? t('Now') : hoursOf(e), e.place, name].filter(Boolean).join(' · ')}</span>
      </span>
    </li>
  )
}

/** Coming events, day by day */
export function EventList({ events, now, max = 12 }: { events: AgendaEvent[]; now: number; max?: number }) {
  const calendars = useMemo(() => [...new Set(events.map((e) => e.calendar))].sort(), [events])
  const list = upcoming(events, now).slice(0, max)
  const days: { name: string; events: AgendaEvent[] }[] = []
  for (const e of list) {
    const name = dayName(e.start, now)
    const last = days[days.length - 1]
    if (last?.name === name) last.events.push(e)
    else days.push({ name, events: [e] })
  }
  if (!list.length) return <p className="px-0.5 py-1.5 text-[13px] text-ink-2">{t('Nothing planned in the coming days.')}</p>
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-2.5" data-agenda>
      {days.map((d) => (
        <section key={d.name}>
          <p className="px-0.5 text-[12px] font-semibold text-ink-2 first-letter:uppercase">{d.name}</p>
          <ul className="m-0 list-none p-0">
            {d.events.map((e) => (
              <EventRow key={e.id} e={e} now={now} dot={DOTS[calendars.indexOf(e.calendar) % DOTS.length]} name={calendars.length > 1 ? agendaName(e.calendar) : null} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

/** Events of the week with the clock that moves them along; of one calendar, or of all */
export function Agenda({ max, calendar }: { max?: number; calendar?: string }) {
  const events = useEvents(7)
  const now = useClock()
  return <EventList events={calendar ? events.filter((e) => e.calendar === calendar) : events} now={now.getTime()} max={max} />
}

/** Chip: when the next event of today or tomorrow is; hidden without calendars or with nothing ahead */
export function AgendaChip() {
  const all = useEvents(7)
  // Collections have a chip of their own
  const waste = useWaste((s) => s.days)
  const events = useMemo(() => (waste.length ? besideWaste(all) : all), [all, waste])
  const now = useClock()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  const next = upcoming(events, now.getTime())[0]
  if (!next) return null
  const day = dayName(next.start, now.getTime())
  return (
    <>
      <button ref={ref} type="button" id="kpi-agenda" aria-expanded={open} title={t('Calendar')} onClick={() => (tick(), setOpen((o) => !o))} className={chipClass}>
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-ink-2">
          <CalendarDays size={18} strokeWidth={2.2} />
        </span>
        <span className="sr-only">{t('Calendar')} </span>
        <span className="flex min-w-0 max-w-48 items-baseline gap-2">
          <span className="truncate text-[15px] font-semibold">{next.title}</span>
          <span className="shrink-0 text-[13px] tabular-nums text-ink-2 first-letter:uppercase">{day === t('Today') ? hoursOf(next) : day}</span>
        </span>
      </button>
      {open && (
        <Popover anchor={ref} onClose={() => setOpen(false)} label={t('Calendar')} width={360}>
          <p className="px-0.5 pb-2 text-[15px] font-semibold">{t('Calendar')}</p>
          <EventList events={events} now={now.getTime()} max={20} />
        </Popover>
      )}
    </>
  )
}

const SHOP = /shop|grocer|einkauf|compra|course|spesa|boodschap|zakup|nakup|trgovin|alisveris|alışveriş|покуп|買い物|장보|购物|खरीद/i
/** Icon of a list: a cart for shopping */
export const listIcon = (e: HassEntity) => (SHOP.test(`${e.entity_id} ${friendlyName(e)}`) ? ShoppingCart : ListTodo)

function TodoRow({ item, onTick }: { item: TodoItem; onTick: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={item.done} data-todo-item={item.uid} onClick={onTick} className="flex min-h-12 w-full touch-manipulation items-center gap-3 rounded-xl px-1 text-left hover:bg-surface-2">
      <span className={`grid size-7 shrink-0 place-items-center rounded-full border-2 transition-colors ${item.done ? 'border-transparent bg-brand text-on-brand' : 'border-ink-3/60'}`}>{item.done && <Check size={16} strokeWidth={3} />}</span>
      <span className={`min-w-0 flex-1 text-[14px] leading-snug ${item.done ? 'text-ink-3 line-through' : 'font-medium'}`}>{item.summary}</span>
    </button>
  )
}

/** Done ones stay in sight, a few of them, so a wrong tick can be taken back */
const DONE_SHOWN = 4

/** One list: tick off, add, clear what is done */
export function TodoList({ e }: { e: HassEntity }) {
  const { items, tick: flip, add, clear } = useTodoItems(e)
  const [text, setText] = useState('')
  const open = items?.filter((i) => !i.done) ?? []
  const done = items?.filter((i) => i.done) ?? []
  const send = () => {
    const name = text.trim()
    if (!name) return
    tick()
    add(name)
    setText('')
  }
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-2" data-todo={e.entity_id}>
      <form
        onSubmit={(ev) => {
          ev.preventDefault()
          send()
        }}
        className="flex items-center gap-2 rounded-2xl bg-surface-2 pl-3.5"
      >
        <input
          value={text}
          onChange={(ev) => setText(ev.target.value)}
          placeholder={t('Add to the list')}
          aria-label={t('Add to the list')}
          enterKeyHint="done"
          data-todo-text
          className="field-bare h-12 min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-ink-3"
        />
        <button type="submit" disabled={!text.trim()} data-todo-add title={t('Add')} aria-label={t('Add')} className="grid size-12 shrink-0 touch-manipulation place-items-center rounded-2xl text-brand disabled:text-ink-3">
          <Plus size={20} strokeWidth={2.4} />
        </button>
      </form>
      <div>
        {items && !open.length && <p className="px-1 py-1.5 text-[13px] text-ink-2">{t('Nothing left on this list.')}</p>}
        {open.map((i) => (
          <TodoRow key={i.uid} item={i} onTick={() => (tick(), flip(i))} />
        ))}
        {done.slice(-DONE_SHOWN).map((i) => (
          <TodoRow key={i.uid} item={i} onTick={() => (tick(), flip(i))} />
        ))}
      </div>
      {done.length > 0 && (
        <button type="button" data-todo-clear onClick={() => (tick(), clear())} className="h-11 touch-manipulation justify-self-start rounded-full px-3 text-[13px] font-semibold text-ink-2 hover:bg-surface-2 hover:text-ink">
          {t('Clear done')}
        </button>
      )}
    </div>
  )
}

/** Chip: how much is left on the lists; the popover shows one list and the names of the others */
export function TodoChip() {
  const lists = useTodoLists().filter((e) => !isUnavailable(e))
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState('')
  const ref = useRef<HTMLButtonElement>(null)
  if (!lists.length) return null
  const shown = lists.find((e) => e.entity_id === at) ?? lists[0]
  const left = lists.reduce((a, e) => a + (num(e.state) ?? 0), 0)
  return (
    <>
      <button ref={ref} type="button" id="kpi-todo" aria-expanded={open} title={lists.length === 1 ? friendlyName(lists[0]) : t('To-do lists')} onClick={() => (tick(), setOpen((o) => !o))} className={chipClass}>
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-ink-2">
          {createElement(listIcon(lists[0]), { size: 18, strokeWidth: 2.2 })}
        </span>
        <span className="sr-only">{t('To-do lists')} </span>
        <span className="text-[15px] font-semibold tabular-nums">{formatNumber(left, 0)}</span>
      </button>
      {open && (
        <Popover anchor={ref} onClose={() => setOpen(false)} label={t('To-do lists')} width={360}>
          {lists.length > 1 ? (
            <div className="flex flex-wrap gap-1.5 pb-3">
              {lists.map((e) => (
                <button
                  key={e.entity_id}
                  type="button"
                  aria-pressed={e.entity_id === shown.entity_id}
                  onClick={() => (tick(), setAt(e.entity_id))}
                  className={`h-11 max-w-full touch-manipulation truncate rounded-full px-4 text-[13px] font-semibold ${e.entity_id === shown.entity_id ? 'bg-ink text-surface-solid' : 'bg-surface-2 text-ink-2'}`}
                >
                  {friendlyName(e)}
                </button>
              ))}
            </div>
          ) : (
            <p className="px-0.5 pb-2 text-[15px] font-semibold">{friendlyName(shown)}</p>
          )}
          <TodoList key={shown.entity_id} e={shown} />
        </Popover>
      )}
    </>
  )
}
