import { useMemo } from 'react'
import { useShownTime } from '@/ha/shownTime'
import { bindingsOf } from '@/model/bindings'
import { activeLevel, useLayout } from '@/model/layoutStore'
import type { LogEntry } from '@/model/houseLog'
import type { Item, Room } from '@/model/types'
import { inFilter, type LogFilter, useLog } from './logState'

/* What of the house log is on the screen: the entries of the filter, of the selected thing or room, and the one that is just happening */

export interface LogScope {
  item?: Item
  room?: Room
}

/** The thing or the room that is selected in the home: the list tells only about it */
export function useLogScope(): LogScope | null {
  const selection = useLayout((s) => s.selection)
  const level = useLayout((s) => activeLevel(s))
  return useMemo(() => {
    const item = selection?.type === 'item' ? level?.items.find((i) => i.id === selection.id) : undefined
    const room = selection?.type === 'room' ? level?.rooms.find((r) => r.id === selection.id) : undefined
    return item ? { item } : room ? { room } : null
  }, [selection, level])
}

const isIn = (x: LogEntry, { item, room }: LogScope) => (item ? x.item?.id === item.id || x.ids.some((id) => bindingsOf(item).includes(id)) : x.room?.id === room?.id)

/** The list, newest first. Of one thing or room everything but motion counts as important */
export const listOf = (entries: LogEntry[], filter: LogFilter, scope: LogScope | null) =>
  scope ? entries.filter((x) => isIn(x, scope) && (filter === 'main' ? x.kind !== 'motion' || Boolean(scope.item) : x.kind === filter)) : entries.filter((x) => inFilter(x, filter))

export function useLogList(): LogEntry[] {
  const entries = useLog((s) => s.entries)
  const filter = useLog((s) => s.filter)
  const scope = useLogScope()
  return useMemo(() => listOf(entries, filter, scope), [entries, filter, scope])
}

/** The event with a tag over its place in the home (ui/PinLayer.tsx, positioned by scene/LabelProjector.tsx) */
export const logTag: { entry: LogEntry | null } = { entry: null }

/** An event is what is happening for this long after it (ms of the day) */
const FRESH = 4 * 60_000

/** The event that is just happening at the moment that is shown; null: none, or the present */
export function useHappening(): LogEntry | null {
  const entries = useLog((s) => s.entries)
  const filter = useLog((s) => s.filter)
  // Only when the answer changes is anything drawn
  const key = useShownTime((s) => {
    const { at } = s
    if (at == null) return null
    return entries.find((x) => x.at <= at && at - x.at < FRESH && inFilter(x, filter))?.key ?? null
  })
  return key ? (entries.find((x) => x.key === key) ?? null) : null
}
