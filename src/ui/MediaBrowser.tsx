import { ArrowLeft, ChevronRight, Disc3, Folder, ListMusic, Mic, Music2, Play, Radio, Search, Tv, User, X, type LucideIcon } from 'lucide-react'
import { createElement, useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { playMedia } from '@/ha/actions'
import { friendlyName } from '@/ha/derive'
import { browsePlayer, type MediaEntry } from '@/ha/media'
import { sourceOf, useHa } from '@/ha/store'
import type { HassEntity } from '@/ha/types'
import { lower, t } from '@/i18n'
import { tick } from './haptics'
import { type Place, useMediaFolder } from './useMediaFolder'

/*
 * The library of a player: radio stations, playlists, albums, whatever Home Assistant lists for it (ha/media.ts). A press
 * plays it, or opens it when there is more inside. What was chosen last stays on the player's card, one press away.
 */

const ICON: Record<string, LucideIcon> = { playlist: ListMusic, album: Disc3, artist: User, contributing_artist: User, channel: Radio, podcast: Mic, episode: Mic, tv_show: Tv, season: Tv, movie: Tv, video: Tv, track: Music2, music: Music2 }
const iconOf = (e: Pick<MediaEntry, 'kind' | 'folder'>) => ICON[e.kind] ?? (e.folder ? Folder : Music2)

/** Rows drawn at once: a list of radio stations can have thousands, the search goes through all of them */
const MOST = 200

/** What was chosen last on each player, on this device */
type Chosen = Pick<MediaEntry, 'id' | 'type' | 'title' | 'kind' | 'picture'>
const KEY = 'homescape-chosen-media'
const KEEP = 6
function readChosen(): Record<string, Chosen[]> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Chosen[]>
    return Object.fromEntries(Object.entries(v).filter(([, list]) => Array.isArray(list) && list.every((c) => typeof c?.id === 'string' && typeof c.title === 'string')))
  } catch {
    return {}
  }
}
const useChosen = create<{ of: Record<string, Chosen[]> }>(() => ({ of: readChosen() }))

function play(e: HassEntity, what: Chosen) {
  tick()
  void playMedia(e, what)
  const { id, type, title, kind, picture } = what
  const list = [{ id, type, title, kind, picture }, ...(useChosen.getState().of[e.entity_id] ?? []).filter((c) => c.id !== id)].slice(0, KEEP)
  useChosen.setState((s) => ({ of: { ...s.of, [e.entity_id]: list } }))
  try {
    localStorage.setItem(KEY, JSON.stringify(useChosen.getState().of))
  } catch {
    /* storage unavailable: valid for this session only */
  }
}

/** A cover, or the icon of what it is */
function Cover({ e, size }: { e: Pick<MediaEntry, 'kind' | 'picture'> & { folder?: boolean }; size: number }) {
  const [broken, setBroken] = useState<string | null>(null)
  return e.picture && broken !== e.picture ? (
    <img src={e.picture} alt="" loading="lazy" draggable={false} onError={() => setBroken(e.picture)} className="size-full object-cover" />
  ) : (
    <span className="tinted grid size-full place-items-center" style={{ '--tint': 'var(--media)' } as React.CSSProperties}>
      {createElement(iconOf({ kind: e.kind, folder: Boolean(e.folder) }), { size, strokeWidth: 1.9 })}
    </span>
  )
}

/** What was played from the library last: one press plays it again */
export function ChosenMedia({ e }: { e: HassEntity }) {
  const list = useChosen((s) => s.of[e.entity_id])
  if (!list?.length) return null
  return (
    <div className="grid gap-1.5">
      <span className="text-[12px] font-semibold text-ink-2">{t('Chosen recently')}</span>
      <div className="grid grid-cols-3 gap-2">
        {list.map((c) => (
          <button key={c.id} type="button" data-chosen={c.id} onClick={() => play(e, c)} title={c.title} className="grid min-w-0 touch-manipulation gap-1.5 text-left">
            <span className="block aspect-square overflow-hidden rounded-2xl bg-surface-2">
              <Cover e={c} size={26} />
            </span>
            <span className="truncate px-0.5 text-[12px] font-semibold">{c.title}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function MediaBrowser({ e, onClose }: { e: HassEntity; onClose: () => void }) {
  const id = e.entity_id
  const connection = useHa((s) => s.source)
  const read = useCallback(
    (at?: Place) => {
      const source = connection && sourceOf(id)
      const player = useHa.getState().entities[id]
      return source && player ? browsePlayer(source, player, at) : Promise.reject(new Error('No connection'))
    },
    [connection, id],
  )
  const { way, folder, enter, back, again } = useMediaFolder(read)
  const [query, setQuery] = useState('')
  const step = (fn: () => void) => {
    tick()
    setQuery('')
    fn()
  }
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return
      ev.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  const choose = (x: MediaEntry) => {
    if (x.folder) return step(() => enter({ id: x.id, type: x.type, title: x.title }))
    if (!x.playable) return
    play(e, x)
    onClose()
  }
  const playAll = (x: MediaEntry) => {
    play(e, x)
    onClose()
  }
  const all = folder?.entries ?? []
  const found = query.trim() ? all.filter((x) => lower(x.title).includes(lower(query.trim()))) : all
  const shown = found.slice(0, MOST)
  // Covers side by side when most of them have one, else rows with their names
  const covers = shown.filter((x) => x.picture).length > shown.length * 0.6
  const at = way.at(-1)
  const round = 'grid size-11 shrink-0 touch-manipulation place-items-center rounded-full bg-surface-2 text-ink-2 hover:text-ink'
  return createPortal(
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/40 sm:p-6" onClick={onClose}>
      <div
        id="media-browser"
        role="dialog"
        aria-label={t('Choose what to play')}
        data-media-place={at?.id ?? ''}
        onClick={(ev) => ev.stopPropagation()}
        className="pop-in glass flex h-dvh w-full max-w-[760px] flex-col overflow-hidden rounded-none text-ink sm:h-[min(720px,calc(100dvh-48px))] sm:rounded-3xl"
      >
        <div className="flex items-center gap-2 p-4 pb-3">
          {way.length > 0 && (
            <button type="button" data-media-back onClick={() => step(back)} className={round} title={t('Back')} aria-label={t('Back')}>
              <ArrowLeft size={20} />
            </button>
          )}
          <span className="min-w-0 flex-1 pl-1 leading-tight">
            <span className="block truncate text-[18px] font-semibold tracking-[-0.02em]">{at?.title ?? t('Choose what to play')}</span>
            <span className="block truncate text-[12.5px] text-ink-3">{friendlyName(e)}</span>
          </span>
          {folder?.playable && at && (
            <button type="button" data-media-play-all onClick={() => playAll({ ...folder, title: at.title })} className="flex h-11 shrink-0 touch-manipulation items-center gap-2 rounded-full px-5 text-[13.5px] font-semibold text-on-tint" style={{ background: 'var(--media)' }}>
              <Play size={17} fill="currentColor" />
              {t('Play all')}
            </button>
          )}
          <button type="button" onClick={onClose} className={round} title={t('Close')} aria-label={t('Close')}>
            <X size={19} />
          </button>
        </div>
        {all.length > 12 && (
          <label className="mx-4 mb-3 flex h-12 items-center gap-3 rounded-2xl bg-surface-2 px-4 text-ink-3">
            <Search size={18} className="shrink-0" />
            <input id="media-search" type="search" value={query} onChange={(ev) => setQuery(ev.target.value)} placeholder={t('Search in this list')} aria-label={t('Search in this list')} className="h-full min-w-0 flex-1 bg-transparent text-[14px] font-medium text-ink outline-none placeholder:text-ink-3" />
          </label>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-5">
          {folder === undefined && <p className="py-10 text-center text-[13.5px] text-ink-3">{t('Loading')}</p>}
          {folder === null && (
            <div className="grid justify-items-center gap-3 py-10 text-[13.5px] text-ink-3">
              {t('Home Assistant did not answer.')}
              <button type="button" onClick={again} className="h-11 rounded-xl bg-surface-2 px-5 font-semibold text-ink-2 hover:text-ink">
                {t('Try again')}
              </button>
            </div>
          )}
          {folder && !shown.length && <p className="py-10 text-center text-[13.5px] text-ink-3">{query ? t('No results.') : t('Nothing in here.')}</p>}
          <div className={covers ? 'grid grid-cols-[repeat(auto-fill,minmax(128px,1fr))] gap-x-3 gap-y-4' : 'grid grid-cols-[minmax(0,1fr)] gap-1'}>
            {shown.map((x, i) => (
              // Two entries of a library can carry the same name and id
              <div key={`${x.id}|${i}`} className={covers ? 'relative min-w-0' : 'flex min-w-0 items-center gap-1'}>
                <button
                  type="button"
                  data-media={x.id}
                  disabled={!x.folder && !x.playable}
                  onClick={() => choose(x)}
                  className={covers ? 'grid w-full min-w-0 touch-manipulation gap-2 text-left disabled:opacity-45' : 'flex h-16 min-w-0 flex-1 touch-manipulation items-center gap-3.5 rounded-2xl px-2 text-left hover:bg-surface-2 disabled:opacity-45'}
                >
                  <span className={covers ? 'block aspect-square overflow-hidden rounded-2xl bg-surface-2' : 'block size-12 shrink-0 overflow-hidden rounded-xl bg-surface-2'}>
                    <Cover e={x} size={covers ? 34 : 20} />
                  </span>
                  <span className={covers ? 'line-clamp-2 px-0.5 text-[13px] font-semibold leading-snug' : 'line-clamp-2 min-w-0 flex-1 text-[14.5px] font-semibold leading-snug'}>{x.title}</span>
                  {!covers && x.folder && <ChevronRight size={18} className="shrink-0 text-ink-3" />}
                </button>
                {x.playable && x.folder && (
                  <button
                    type="button"
                    data-media-play={x.id}
                    onClick={() => playAll(x)}
                    title={t('Play {name}', { name: x.title })}
                    aria-label={t('Play {name}', { name: x.title })}
                    className={`grid size-11 shrink-0 touch-manipulation place-items-center rounded-full text-on-tint shadow-md ${covers ? 'absolute right-2 top-2' : 'mr-2'}`}
                    style={{ background: 'var(--media)' }}
                  >
                    <Play size={18} fill="currentColor" />
                  </button>
                )}
              </div>
            ))}
          </div>
          {found.length > MOST && <p className="py-4 text-center text-[12.5px] text-ink-3">{t('{count} more: search for a name', { count: found.length - MOST })}</p>}
        </div>
      </div>
    </div>,
    document.body,
  )
}
