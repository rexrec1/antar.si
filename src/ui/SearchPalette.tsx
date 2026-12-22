import { LoaderCircle, MessageCircle, Mic, Power, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { canToggle, toggle } from '@/ha/actions'
import { askAssist, canListen, listen, say } from '@/ha/assist'
import { friendlyName, isActive, stateLabel } from '@/ha/derive'
import { needsHold } from '@/ha/guard'
import { useHa } from '@/ha/store'
import { bindingsOf } from '@/model/bindings'
import { CATALOG, GROUP_LABEL } from '@/model/catalog'
import { inRoom } from '@/model/geometry'
import { levelName, useLayout } from '@/model/layoutStore'
import type { Item, Level, Room } from '@/model/types'
import { lower, t } from '@/i18n'
import { useView } from '@/scene/camera'
import { itemName } from './Bindings'
import { tick } from './haptics'
import { KIND_ICON } from './kindIcons'
import { RoomIcon } from './RoomIcon'
import { tintIn } from './tints'

/*
 * Quick search: opens with ⌘K / Ctrl+K or /. Searches the items on every floor (name, kind, group, the bound entity's name
 * and id) and the rooms. The power button on a row toggles the item directly; clicking a row (or Enter) switches to its
 * floor, selects the item and moves the camera to its room. The last row asks Assist, Home Assistant's own assistant
 * (ha/assist.ts): "turn off the lights upstairs", "is the garage closed?".
 */

/** Lower case without accents, so "lamba" finds "Lâmba" and "cafe" finds "Café"; the dotless i matches i */
const fold = (text: string) =>
  lower(text)
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\u0131/g, 'i')

type Hit = { type: 'item'; item: Item; level: Level; room?: Room } | { type: 'room'; room: Room; level: Level }

export default function SearchPalette() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  /** What Assist was asked and what it said; null while it thinks */
  const [talk, setTalk] = useState<{ asked: string; said: string | null; failed?: boolean } | null>(null)
  const [hears, setHears] = useState(false)
  const quiet = useRef<(() => void) | null>(null)
  const layout = useLayout((s) => s.layout)
  const entities = useHa((s) => s.entities)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      const field = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
      if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !field && !useView.getState().fps)) {
        e.preventDefault()
        setOpen(true)
      }
    }
    const onOpen = () => setOpen(true)
    window.addEventListener('keydown', onKey)
    window.addEventListener('homescape:search', onOpen)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('homescape:search', onOpen)
    }
  }, [])
  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 0)
  }, [open])

  const hits = useMemo<Hit[]>(() => {
    const q = fold(query.trim())
    if (!layout || !q) return []
    const out: Hit[] = []
    for (const level of layout.levels) {
      for (const room of level.rooms) if (fold(room.name).includes(q)) out.push({ type: 'room', room, level })
      for (const item of level.items) {
        const ids = bindingsOf(item)
        const text = [itemName(item, item.entityId ? entities[item.entityId] : undefined), CATALOG[item.kind].label, GROUP_LABEL[CATALOG[item.kind].group], ...ids, ...ids.map((id) => friendlyName(entities[id]))].join(' ')
        if (fold(text).includes(q)) out.push({ type: 'item', item, level, room: level.rooms.find((r) => inRoom(r, item.x, item.z)) })
      }
    }
    // Bound items first
    return out.sort((a, b) => Number(b.type === 'item' && Boolean(b.item.entityId)) - Number(a.type === 'item' && Boolean(a.item.entityId))).slice(0, 40)
  }, [layout, entities, query])

  if (!open) return null
  // Closing clears the query (the next opening starts empty)
  const close = () => {
    quiet.current?.()
    setOpen(false)
    setQuery('')
    setTalk(null)
  }
  const ask = async (text: string, aloud = false) => {
    const asked = text.trim()
    if (!asked) return
    tick()
    setTalk({ asked, said: null })
    setQuery('')
    const a = await askAssist(asked)
    setTalk((now) => (now?.asked === asked ? { asked, said: a.text, failed: a.failed } : now))
    if (aloud) say(a.text)
  }
  const hear = () => {
    if (hears) return quiet.current?.()
    tick()
    setHears(true)
    setTalk(null)
    quiet.current = listen(
      (text, done) => {
        setQuery(text)
        if (done) void ask(text, true)
      },
      () => {
        setHears(false)
        quiet.current = null
      },
    )
  }
  /** Rows: the hits, then Assist */
  const rows = hits.length + (query.trim() ? 1 : 0)
  const go = (h: Hit) => {
    const L = useLayout.getState()
    const v = useView.getState()
    if (v.dashboard) v.setDashboard(false)
    if (L.levelId !== h.level.id) L.setLevel(h.level.id)
    if (h.type === 'room') {
      L.select({ type: 'room', id: h.room.id })
      v.request({ kind: 'room', id: h.room.id })
    } else {
      L.select({ type: 'item', id: h.item.id })
      if (h.room) v.request({ kind: 'room', id: h.room.id })
    }
    close()
  }

  return (
    <div className="pointer-events-auto fixed inset-0 z-[60] flex items-start justify-center bg-black/25 px-4 pt-[12vh]" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="glass pop-in w-full max-w-[580px] overflow-hidden rounded-3xl" role="dialog" aria-label={t('Search items')}>
        <label className="flex items-center gap-3 border-b border-line px-4">
          <Search size={18} className="shrink-0 text-ink-3" />
          <input
            ref={input}
            id="search-palette"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setIndex(0)
              setTalk(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') close()
              if (e.key === 'ArrowDown') setIndex((i) => Math.min(rows - 1, i + 1))
              if (e.key === 'ArrowUp') setIndex((i) => Math.max(0, i - 1))
              if (e.key === 'Enter' && hits[index]) go(hits[index])
              else if (e.key === 'Enter') void ask(query)
            }}
            placeholder={t('Search items, devices or rooms (light, TV, kitchen...)')}
            className="field-bare h-16 min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none placeholder:text-ink-3"
          />
          <kbd className="hidden shrink-0 rounded-md border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[10.5px] text-ink-3 sm:block">Esc</kbd>
          {canListen() && (
            <button
              type="button"
              id="assist-mic"
              aria-pressed={hears}
              aria-label={t('Speak to Assist')}
              title={t('Speak to Assist')}
              onClick={hear}
              className={`-mr-1 grid size-11 shrink-0 touch-manipulation place-items-center rounded-full ${hears ? 'live-dot bg-brand text-on-brand' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'}`}
            >
              <Mic size={19} />
            </button>
          )}
          <button type="button" aria-label={t('Close')} onClick={close} className="-mr-2 grid size-11 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink">
            <X size={18} />
          </button>
        </label>
        <div className="max-h-[56vh] overflow-y-auto p-2">
          {talk && (
            <div className="grid gap-2 px-2 py-3" data-assist-talk>
              <p className="ml-auto max-w-[85%] rounded-[20px] rounded-br-md bg-brand px-4 py-2.5 text-[14px] font-medium text-on-brand">{talk.asked}</p>
              <p className={`mr-auto max-w-[85%] rounded-[20px] rounded-bl-md px-4 py-2.5 text-[14px] ${talk.failed ? 'bg-miss-50 text-miss' : 'bg-surface-2'}`} aria-live="polite" data-assist-answer={talk.said === null ? undefined : '1'}>
                {talk.said ?? <LoaderCircle size={18} className="animate-spin text-ink-3" aria-label={t('Loading')} />}
              </p>
            </div>
          )}
          {!query && !talk && <p className="px-3 py-4 text-[13px] text-ink-3">{t('Search everything in your plan. Click a row to show the item; the power button turns it on or off.')}</p>}
          {query && !hits.length && <p className="px-3 py-4 text-[13px] text-ink-3">{t('No results.')}</p>}
          {hits.map((h, i) => {
            const key = h.type === 'room' ? `r${h.room.id}` : `i${h.item.id}`
            if (h.type === 'room')
              return (
                <button key={key} type="button" onClick={() => go(h)} onMouseEnter={() => setIndex(i)} className={`flex min-h-14 w-full items-center gap-3 rounded-2xl px-3 py-1.5 text-left ${i === index ? 'bg-surface-2' : ''}`}>
                  <span className="grid size-10 place-items-center rounded-full bg-surface-2 text-ink-2">
                    <RoomIcon room={h.room} size={18} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-semibold">{h.room.name}</span>
                    <span className="block text-[12.5px] text-ink-3">{t('Room')}{layout && layout.levels.length > 1 ? ` · ${levelName(h.level)}` : ''}</span>
                  </span>
                </button>
              )
            const e = h.item.entityId ? entities[h.item.entityId] : undefined
            const Icon = KIND_ICON[h.item.kind]
            const tog = e && canToggle(e) ? e : undefined
            return (
              <div key={key} onMouseEnter={() => setIndex(i)} className={`flex min-h-14 items-center gap-3 rounded-2xl px-3 py-1.5 ${i === index ? 'bg-surface-2' : ''}`} data-search-hit={h.item.id}>
                <button type="button" onClick={() => go(h)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                  <span className={`grid size-10 shrink-0 place-items-center rounded-full ${e && isActive(e) ? 'tinted' : 'bg-surface-2 text-ink-3'}`} style={{ '--tint': tintIn(h.item, e) } as React.CSSProperties}>
                    <Icon size={18} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-semibold">{itemName(h.item, e)}</span>
                    <span className="block truncate text-[12.5px] text-ink-3">
                      {CATALOG[h.item.kind].label}
                      {h.room ? ` · ${h.room.name}` : ''}
                      {layout && layout.levels.length > 1 ? ` · ${levelName(h.level)}` : ''}
                      {e ? ` · ${stateLabel(e)}` : ` · ${t('not connected')}`}
                    </span>
                  </span>
                </button>
                {tog && (
                  <button
                    type="button"
                    aria-label={t('Turn on or off')}
                    title={t('Turn on or off')}
                    onClick={() => {
                      tick()
                      // A lock, the garage, the alarm: its card, where it is held to act (ha/guard.ts)
                      if (needsHold(tog, h.item.kind)) go(h)
                      else void toggle(tog)
                    }}
                    className={`grid size-11 shrink-0 touch-manipulation place-items-center rounded-full ${isActive(tog) ? 'tinted' : 'bg-surface-2 text-ink-2 hover:text-ink'}`}
                    style={{ '--tint': tintIn(h.item, tog) } as React.CSSProperties}
                  >
                    <Power size={18} />
                  </button>
                )}
              </div>
            )
          })}
          {query.trim() && (
            <button type="button" id="assist-ask" onClick={() => void ask(query)} onMouseEnter={() => setIndex(hits.length)} className={`flex min-h-14 w-full touch-manipulation items-center gap-3 rounded-2xl px-3 py-1.5 text-left ${index >= hits.length ? 'bg-surface-2' : ''}`}>
              <span className="tinted grid size-10 shrink-0 place-items-center rounded-full" style={{ '--tint': 'var(--brand)' } as React.CSSProperties}>
                <MessageCircle size={18} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-semibold">{query.trim()}</span>
                <span className="block truncate text-[12.5px] text-ink-3">{t('Ask Assist')}</span>
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
