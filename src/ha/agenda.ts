import { useEffect, useMemo, useState } from 'react'
import { domainOf, friendlyName } from './derive'
import { ofDomain } from './states'
import { sourceOf, useHa } from './store'
import type { HassEntity } from './types'

/*
 * Calendars and to-do lists of Home Assistant (the family calendar, the shopping list). Events are read with
 * calendar.get_events, which only answers and changes nothing; list items change only when the user ticks, adds or
 * removes one.
 */

export interface AgendaEvent {
  id: string
  calendar: string
  title: string
  start: number
  end: number
  allDay: boolean
  place: string | null
}

const DAY = 24 * 3_600_000
/** Read again this often: an event can be added on a phone at any time */
const AGAIN = 10 * 60_000

type RawEvent = { start?: string; end?: string; summary?: string; location?: string }

/** A date without a time is a whole day of the place where the tablet hangs, not of Greenwich */
const momentOf = (v: string | undefined) => {
  const s = String(v ?? '')
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  return day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])).getTime() : Date.parse(s)
}

export function eventsFrom(calendar: string, list: RawEvent[]): AgendaEvent[] {
  return list.flatMap((r, i) => {
    const start = momentOf(r.start)
    const allDay = /^\d{4}-\d{2}-\d{2}$/.test(String(r.start ?? ''))
    const end = momentOf(r.end) || start + (allDay ? DAY : 3_600_000)
    return Number.isFinite(start) ? [{ id: `${calendar}|${r.start}|${i}`, calendar, title: r.summary?.trim() || '-', start, end, allDay, place: r.location?.trim() || null }] : []
  })
}

/** Events of one calendar in the coming days; fails while Home Assistant does not answer */
export async function readEvents(id: string, days: number): Promise<AgendaEvent[]> {
  const start = new Date()
  const end = new Date(start.getTime() + days * DAY)
  const answer = await sourceOf(id)?.message?.<{ response?: Record<string, { events?: RawEvent[] }> }>({
    type: 'call_service',
    domain: 'calendar',
    service: 'get_events',
    service_data: { start_date_time: start.toISOString(), end_date_time: end.toISOString() },
    target: { entity_id: id },
    return_response: true,
  })
  return eventsFrom(id, answer?.response?.[id]?.events ?? [])
}

/** Ids of the entities of a domain that are not hidden in Home Assistant, as one text (a stable value for a selector) */
const idsOf = (domain: string) => (s: Pick<ReturnType<typeof useHa.getState>, 'entities' | 'registry'>) =>
  ofDomain(s.entities, domain)
    .map((e) => e.entity_id)
    .filter((id) => !s.registry?.skip.includes(id))
    .sort()
    .join(',')

const NONE: AgendaEvent[] = []

/** Events of the coming days from every calendar, the soonest first; empty without calendars */
export function useEvents(days = 7): AgendaEvent[] {
  const ids = useHa(idsOf('calendar'))
  const connection = useHa((s) => s.source)
  const [got, setGot] = useState<{ ids: string; events: AgendaEvent[] }>({ ids: '', events: NONE })
  useEffect(() => {
    if (!ids || !connection) return
    let ended = false
    const load = () =>
      void Promise.all(ids.split(',').map((id) => readEvents(id, days).catch(() => null))).then((all) => {
        // Home Assistant is starting: what was read before still holds
        if (all.every((list) => !list)) return
        // The same event on two calendars (shared ones) shows once
        const seen = new Set<string>()
        const events = all
          .flatMap((list) => list ?? NONE)
          .sort((a, b) => a.start - b.start)
          .filter((e) => {
            const key = `${e.title}|${e.start}|${e.end}`
            return !seen.has(key) && seen.add(key)
          })
        if (!ended) setGot({ ids, events })
      })
    load()
    const timer = setInterval(load, AGAIN)
    return () => {
      ended = true
      clearInterval(timer)
    }
  }, [ids, connection, days])
  return got.ids === ids && ids ? got.events : NONE
}

/** Events that are not over yet */
export const upcoming = (events: AgendaEvent[], now: number) => events.filter((e) => e.end > now)

export interface TodoItem {
  uid: string
  summary: string
  done: boolean
}

/** The to-do lists (shopping list, chores) */
export function useTodoLists(): HassEntity[] {
  const ids = useHa(idsOf('todo'))
  const lists = useHa((s) => ofDomain(s.entities, 'todo'))
  return useMemo(() => {
    const shown = ids.split(',')
    return lists.filter((e) => shown.includes(e.entity_id)).sort((a, b) => (a.entity_id < b.entity_id ? -1 : 1))
  }, [ids, lists])
}

/** What stands on a list; null while it loads. It is read again whenever Home Assistant says that the list changed. */
export function useTodoItems(e: HassEntity) {
  const id = e.entity_id
  const connection = useHa((s) => s.source)
  const [items, setItems] = useState<TodoItem[] | null>(null)
  const [asked, setAsked] = useState(0)
  const stamp = `${e.state}|${e.last_updated ?? ''}|${asked}`
  useEffect(() => {
    let ended = false
    void sourceOf(id)
      ?.message?.<{ items?: { uid?: string; summary?: string; status?: string }[] }>({ type: 'todo/item/list', entity_id: id })
      .then(
        (a) => !ended && setItems((a.items ?? []).map((i) => ({ uid: i.uid ?? i.summary ?? '', summary: i.summary ?? '', done: i.status === 'completed' }))),
        () => !ended && setItems([]),
      )
    return () => {
      ended = true
    }
  }, [id, stamp, connection])
  const call = (service: string, data: Record<string, unknown>) => useHa.getState().call('todo', service, { entity_id: id, ...data }).then(() => setAsked((n) => n + 1))
  return {
    items,
    tick: (item: TodoItem) => {
      // Shown at once; the answer of Home Assistant follows
      setItems((list) => list?.map((i) => (i.uid === item.uid ? { ...i, done: !item.done } : i)) ?? null)
      void call('update_item', { item: item.uid, status: item.done ? 'needs_action' : 'completed' })
    },
    add: (text: string) => void call('add_item', { item: text }),
    clear: () => void call('remove_completed_items', {}),
  }
}

/** Name of a calendar or list as Home Assistant gives it */
export const agendaName = (id: string) => {
  const e = useHa.getState().entities[id]
  return e ? friendlyName(e) : domainOf(id)
}
