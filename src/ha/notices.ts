import { useEffect } from 'react'
import { create } from 'zustand'
import { useHa } from './store'

/*
 * Messages of Home Assistant (persistent notifications: "The washing machine is done", "Update available", anything an
 * automation writes). They show in the list behind the attention chip and on the clock (ui/Saver.tsx); a new one also
 * appears at the top for a moment. Dismissing one, only by the user's press, removes it in Home Assistant too.
 */

export interface Notice {
  id: string
  title: string
  text: string
  at: number
}

interface NoticeState {
  list: Notice[]
}
export const useNotices = create<NoticeState>(() => ({ list: [] }))

interface Raw {
  notification_id?: string
  title?: string | null
  message?: string
  created_at?: string
}
interface NoticeEvent {
  type: 'current' | 'added' | 'updated' | 'removed'
  notifications: Record<string, Raw>
}

/** Home Assistant writes messages in Markdown: the words without the marks */
export const plainText = (md: string) =>
  md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/(\*\*|__|`)/g, '')
    .replace(/\s+/g, ' ')
    .trim()

const noticesOf = (raw: Record<string, Raw>): Notice[] =>
  Object.entries(raw).map(([id, n]) => ({ id: n.notification_id ?? id, title: plainText(n.title ?? ''), text: plainText(n.message ?? ''), at: Date.parse(n.created_at ?? '') || Date.now() }))

/** Applies an event to the list; the newest first */
export function applyNotices(list: Notice[], ev: NoticeEvent): Notice[] {
  const got = noticesOf(ev.notifications ?? {})
  const ids = new Set(got.map((n) => n.id))
  const rest = ev.type === 'current' ? [] : list.filter((n) => !ids.has(n.id))
  return (ev.type === 'removed' ? rest : [...rest, ...got]).sort((a, b) => b.at - a.at)
}

/** Follows the messages of the open connection (App). onNew: a message that arrived just now */
export function useNoticeFeed(on: boolean, onNew: (n: Notice) => void) {
  const source = useHa((s) => s.source)
  useEffect(() => {
    if (!on || !source?.listen) return
    let off: (() => void) | null = null
    let ended = false
    source
      .listen<NoticeEvent>({ type: 'persistent_notification/subscribe' }, (ev) => {
        if (ended || !ev?.notifications) return
        const before = useNotices.getState().list
        const list = applyNotices(before, ev)
        useNotices.setState({ list })
        if (ev.type === 'added') for (const n of list) if (!before.some((b) => b.id === n.id)) onNew(n)
      })
      // Before Home Assistant 2023.6, or not allowed for this user: no messages
      .then(
        (stop) => (ended ? stop() : (off = stop)),
        () => {},
      )
    return () => {
      ended = true
      off?.()
      useNotices.setState({ list: [] })
    }
  }, [on, source, onNew])
}

/** Removes a message, here and in Home Assistant */
export function dismissNotice(id: string) {
  useNotices.setState({ list: useNotices.getState().list.filter((n) => n.id !== id) })
  void useHa.getState().call('persistent_notification', 'dismiss', { notification_id: id })
}
