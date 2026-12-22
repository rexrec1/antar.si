import { Check, LibraryBig, Music2, Pause, Play, Plus, Power, Repeat, Shuffle, SkipBack, SkipForward, Speaker, Tv, Volume1, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { joinPlayer, mediaCommand, mediaPlayPause, mediaSeek, selectSource, setVolume, toggle, unjoinPlayer, volumeStep } from '@/ha/actions'
import { pictureOf } from '@/ha/camera'
import { friendlyName, isActive, isUnavailable, num, stateLabel } from '@/ha/derive'
import { ofDomain } from '@/ha/states'
import { isSimulated, useHa } from '@/ha/store'
import type { HassEntity } from '@/ha/types'
import { t } from '@/i18n'
import { BigSlider } from './BigSlider'
import { wideButton } from './cardStyles'
import { tick } from './haptics'
import { ChosenMedia, MediaBrowser } from './MediaBrowser'

/*
 * Player (TV, speaker, receiver): the cover art with title and artist, how far it is (drag to jump, where the player can),
 * previous, play and next in finger size, the volume, its library (ui/MediaBrowser.tsx), the speakers that play along and
 * the sources.
 */

/** Feature bits of Home Assistant (MediaPlayerEntityFeature) */
const F = { SEEK: 2, PREVIOUS: 16, NEXT: 32, PLAY_MEDIA: 512, VOLUME_STEP: 1024, BROWSE_MEDIA: 131072, GROUPING: 524288 }
/** Whether a player says it can; one that says nothing about itself cannot */
const says = (e: HassEntity, bit: number) => ((num(e.attributes.supported_features) ?? 0) & bit) !== 0

const text = (v: unknown) => (typeof v === 'string' && v ? v : null)
const listOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const clock = (s: number) => {
  const m = Math.floor(s / 60)
  return `${m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : m}:${String(Math.floor(s % 60)).padStart(2, '0')}`
}

/** Where the song or film is now (seconds): Home Assistant tells it once and when it was so */
function usePosition(e: HassEntity) {
  const playing = e.state === 'playing'
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!playing) return
    const next = () => setNow(Date.now())
    const first = window.setTimeout(next, 0)
    const id = window.setInterval(next, 1000)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(id)
    }
  }, [playing])
  const at = num(e.attributes.media_position)
  const total = num(e.attributes.media_duration)
  if (at == null || !total) return null
  const since = playing && typeof e.attributes.media_position_updated_at === 'string' ? (now - Date.parse(e.attributes.media_position_updated_at)) / 1000 : 0
  return { at: Math.min(total, at + (Number.isFinite(since) ? Math.max(0, since) : 0)), total }
}

/** Title, artist or series, and the app or channel */
export function mediaWords(e: HassEntity) {
  const a = e.attributes
  const title = text(a.media_title) ?? text(a.media_channel)
  const by = text(a.media_artist) ?? text(a.media_series_title) ?? text(a.media_album_name)
  const from = text(a.app_name) ?? text(a.source)
  return { title, by, from }
}

const round = 'grid shrink-0 touch-manipulation place-items-center rounded-full transition-colors disabled:opacity-40'

export function MediaControl({ e }: { e: HassEntity }) {
  const source = useHa((s) => s.source)
  const on = isActive(e)
  const dead = isUnavailable(e)
  const playing = e.state === 'playing'
  const features = num(e.attributes.supported_features)
  const can = (bit: number) => features == null || (features & bit) !== 0
  const { title, by, from } = mediaWords(e)
  const place = usePosition(e)
  const [broken, setBroken] = useState<string | null>(null)
  const [library, setLibrary] = useState(false)
  const picture = pictureOf(source, e)
  const art = picture && picture !== broken ? picture : null
  const volume = num(e.attributes.volume_level)
  const muted = e.attributes.is_volume_muted === true
  const isTv = e.attributes.device_class === 'tv'
  const Icon = isTv ? Tv : playing || title ? Music2 : Speaker
  const sources = listOf(e.attributes.source_list)
  const press = (fn: () => unknown) => () => {
    tick()
    void fn()
  }
  return (
    <div className="grid gap-3">
      <div className="relative isolate overflow-hidden rounded-[20px] bg-surface-2">
        {art && <img src={art} alt="" aria-hidden="true" className="absolute inset-0 -z-10 size-full scale-125 object-cover opacity-35 blur-2xl" />}
        <div className="flex items-center gap-3 p-3">
          <span className={`grid size-20 shrink-0 place-items-center overflow-hidden rounded-[14px] ${art ? '' : 'tinted'}`} style={{ '--tint': 'var(--media)' } as React.CSSProperties}>
            {art ? <img src={art} alt="" className="size-full object-cover" draggable={false} onError={() => setBroken(picture)} /> : <Icon size={30} strokeWidth={1.8} />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-[15px] font-semibold leading-snug">{title ?? stateLabel(e)}</p>
            {by && <p className="truncate text-[12.5px] text-ink-2">{by}</p>}
            <p className="truncate text-[12px] text-ink-3">{[title ? stateLabel(e) : null, from].filter(Boolean).join(' · ')}</p>
          </div>
          <button
            type="button"
            disabled={dead}
            aria-pressed={on}
            title={on ? t('Turn off') : t('Turn on')}
            aria-label={on ? t('Turn off') : t('Turn on')}
            onClick={press(() => toggle(e))}
            className={`${round} size-12 self-start ${on ? 'bg-surface text-ink' : 'text-on-tint'}`}
            style={on ? undefined : { background: 'var(--media)' }}
          >
            <Power size={19} strokeWidth={2.3} />
          </button>
        </div>
        {on && place && <Progress at={place.at} total={place.total} onSeek={can(F.SEEK) ? (s) => void mediaSeek(e, s) : undefined} />}
        {on && (
          <div className="flex items-center justify-center gap-3 px-3 pb-3.5">
            {e.attributes.shuffle === true && <Shuffle size={16} className="text-ink-3" aria-label={t('Shuffle')} />}
            <button type="button" disabled={!can(F.PREVIOUS)} onClick={press(() => mediaCommand(e, 'media_previous_track'))} title={t('Previous')} aria-label={t('Previous')} className={`${round} size-12 text-ink hover:bg-surface`}>
              <SkipBack size={21} fill="currentColor" />
            </button>
            <button type="button" onClick={press(() => mediaPlayPause(e))} className={`${round} h-14 grid-flow-col gap-2 px-6 text-[14px] font-semibold text-on-tint shadow-md`} style={{ background: 'var(--media)' }}>
              {playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
              {playing ? t('Pause') : t('Play')}
            </button>
            <button type="button" disabled={!can(F.NEXT)} onClick={press(() => mediaCommand(e, 'media_next_track'))} title={t('Next')} aria-label={t('Next')} className={`${round} size-12 text-ink hover:bg-surface`}>
              <SkipForward size={21} fill="currentColor" />
            </button>
            {typeof e.attributes.repeat === 'string' && e.attributes.repeat !== 'off' && <Repeat size={16} className="text-ink-3" aria-label={t('Repeat')} />}
          </div>
        )}
      </div>

      {on && (volume != null || can(F.VOLUME_STEP)) && (
        <div className="flex gap-2">
          {typeof e.attributes.is_volume_muted === 'boolean' && (
            <button
              type="button"
              aria-pressed={muted}
              title={muted ? t('Sound on') : t('Mute')}
              aria-label={muted ? t('Sound on') : t('Mute')}
              onClick={press(() => mediaCommand(e, 'volume_mute'))}
              className={`grid size-16 shrink-0 touch-manipulation place-items-center rounded-[20px] transition-colors ${muted ? 'bg-ink text-surface' : 'bg-surface-2 text-ink-2 hover:text-ink'}`}
            >
              {muted ? <VolumeX size={21} /> : <Volume2 size={21} />}
            </button>
          )}
          {volume != null ? (
            <BigSlider label={t('Volume')} Icon={Volume2} color="var(--media)" ink="var(--on-tint)" value={muted ? 0 : volume * 100} text={muted ? t('Muted') : undefined} onSet={(v) => void setVolume(e, v)} />
          ) : (
            <div className="grid flex-1 grid-cols-2 gap-2">
              {[false, true].map((up) => (
                <button key={String(up)} type="button" onClick={press(() => volumeStep(e, up))} className="flex h-16 min-w-0 touch-manipulation items-center justify-center gap-2 rounded-[20px] bg-surface-2 px-2 text-[13px] font-semibold text-ink-2 hover:text-ink">
                  {up ? <Volume2 size={19} className="shrink-0" /> : <Volume1 size={19} className="shrink-0" />}
                  <span className="truncate">{up ? t('Louder') : t('Quieter')}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {!dead && says(e, F.BROWSE_MEDIA) && says(e, F.PLAY_MEDIA) && (
        <>
          <ChosenMedia e={e} />
          <button type="button" id="media-library" onClick={press(() => setLibrary(true))} className={wideButton}>
            <LibraryBig size={18} className="shrink-0" />
            <span className="truncate">{t('Choose what to play')}</span>
          </button>
          {library && <MediaBrowser e={e} onClose={() => setLibrary(false)} />}
        </>
      )}

      {!dead && says(e, F.GROUPING) && <Together e={e} />}

      {on && sources.length > 0 && (
        <div className="grid gap-1.5">
          <span className="text-[12px] font-semibold text-ink-2">{t('Source')}</span>
          <div className="grid max-h-52 grid-cols-2 gap-1.5 overflow-y-auto">
            {sources.map((src) => (
              <button
                key={src}
                type="button"
                aria-pressed={e.attributes.source === src}
                onClick={press(() => selectSource(e, src))}
                className={`h-11 min-w-0 touch-manipulation truncate rounded-xl px-3 text-[13px] font-semibold transition-colors ${e.attributes.source === src ? 'bg-ink text-surface' : 'bg-surface-2 text-ink-2 hover:text-ink'}`}
              >
                {src}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/** How far it is, with the times; a drag jumps there where the player can seek */
function Progress({ at, total, onSeek }: { at: number; total: number; onSeek?: (s: number) => void }) {
  const bar = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState<number | null>(null)
  const shown = draft ?? at
  const from = (x: number) => {
    const r = bar.current!.getBoundingClientRect()
    return Math.min(1, Math.max(0, (x - r.left) / r.width)) * total
  }
  return (
    <div className="px-4 pb-2">
      <div
        ref={bar}
        className={`relative flex h-7 items-center ${onSeek ? 'cursor-pointer touch-none' : ''}`}
        onPointerDown={(ev) => {
          if (!onSeek || ev.button > 0) return
          ev.currentTarget.setPointerCapture(ev.pointerId)
          setDraft(from(ev.clientX))
        }}
        onPointerMove={(ev) => draft != null && setDraft(from(ev.clientX))}
        onPointerUp={(ev) => {
          if (draft == null) return
          onSeek?.(from(ev.clientX))
          setDraft(null)
        }}
        onPointerCancel={() => setDraft(null)}
      >
        <span className="h-1.5 w-full overflow-hidden rounded-full bg-ink/15">
          <span className="block h-full rounded-full" style={{ width: `${(shown / total) * 100}%`, background: 'var(--media)' }} />
        </span>
        {onSeek && <span className="absolute size-3.5 -translate-x-1/2 rounded-full bg-white shadow-[0_1px_5px_rgb(0_0_0/0.4)]" style={{ left: `${(shown / total) * 100}%` }} />}
      </div>
      <div className="flex justify-between text-[11px] tabular-nums text-ink-3">
        <span>{clock(shown)}</span>
        <span>{clock(total)}</span>
      </div>
    </div>
  )
}

const membersOf = (e: HassEntity) => listOf(e.attributes.group_members)

/** The other speakers that can play the same: a press lets one join in or leave again */
function Together({ e }: { e: HassEntity }) {
  const players = useHa((s) => ofDomain(s.entities, 'media_player'))
  const platform = useHa((s) => s.registry?.playerPlatform)
  const id = e.entity_id
  const others = players
    .filter((o) => o.entity_id !== id && says(o, F.GROUPING) && !isUnavailable(o))
    // Only speakers of the same kind play together, and the sample home's only among themselves
    .filter((o) => isSimulated(o.entity_id) === isSimulated(id) && platform?.[o.entity_id] === platform?.[id])
    .sort((a, b) => friendlyName(a).localeCompare(friendlyName(b)))
  if (!others.length) return null
  const members = membersOf(e)
  return (
    <div className="grid gap-1.5" data-together>
      <span className="text-[12px] font-semibold text-ink-2">{t('Plays together with')}</span>
      <div className="grid max-h-52 grid-cols-2 gap-1.5 overflow-y-auto">
        {others.map((o) => {
          const joined = members.includes(o.entity_id)
          return (
            <button
              key={o.entity_id}
              type="button"
              aria-pressed={joined}
              data-join={o.entity_id}
              onClick={() => {
                tick()
                void (joined ? unjoinPlayer(o.entity_id) : joinPlayer(e, o.entity_id))
              }}
              className={`flex h-11 min-w-0 touch-manipulation items-center gap-2 rounded-xl px-3 text-[13px] font-semibold transition-colors ${joined ? 'text-on-tint' : 'bg-surface-2 text-ink-2 hover:text-ink'}`}
              style={joined ? { background: 'var(--media)' } : undefined}
            >
              {joined ? <Check size={16} className="shrink-0" /> : <Plus size={16} className="shrink-0" />}
              <span className="min-w-0 truncate">{friendlyName(o)}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
