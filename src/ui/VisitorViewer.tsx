import { Bell, Camera, ChevronLeft, ChevronRight, Download, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useHa } from '@/ha/store'
import { currentLang, t } from '@/i18n'
import { useCameras } from './cameraState'
import { overPicture } from './cardStyles'
import { tick } from './haptics'
import { IconButton, ZoomPane } from './PictureWindow'
import { saveFile } from './savePicture'
import { useWheelScrollX } from './useWheelScrollX'
import { VisitorThumb } from './VisitorStrip'
import { closeVisitor, forgetVisitors, openVisitor, useVisitors, useVisits, type Visit } from './visitors'

/*
 * The pictures of somebody who rang (ui/visitors.ts), large: when and at which door, the pictures of that ring one after the
 * other, and below them everybody who rang in the last days. Zooming, saving, and the live picture of the same camera.
 */

const time = (ms: number, seconds = false) => new Date(ms).toLocaleTimeString(currentLang(), { hour: 'numeric', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) })
const day = (ms: number) => new Date(ms).toLocaleDateString(currentLang(), { weekday: 'long', day: 'numeric', month: 'long' })

/** A stored picture has an address only while it is on the screen */
function Picture({ blob, n }: { blob: Blob; n: number }) {
  const ref = useRef<HTMLImageElement>(null)
  useLayoutEffect(() => {
    const url = URL.createObjectURL(blob)
    if (ref.current) ref.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [blob])
  return <img ref={ref} alt={t('Someone rang')} draggable={false} data-visitor-picture={n} className="size-full object-contain" />
}

/** Two presses, so that no picture is lost by accident */
function DeleteButton({ onDelete }: { onDelete: () => void }) {
  const [asked, setAsked] = useState(false)
  useEffect(() => {
    if (!asked) return
    const timer = window.setTimeout(() => setAsked(false), 4000)
    return () => window.clearTimeout(timer)
  }, [asked])
  if (!asked) return <IconButton Icon={Trash2} label={t('Delete')} onClick={() => (tick(), setAsked(true))} id="visitor-delete" />
  return (
    <button type="button" id="visitor-delete-yes" onClick={() => (tick(), onDelete())} className="flex h-11 shrink-0 touch-manipulation items-center gap-2 rounded-full bg-[#e5484d] px-4 text-[13.5px] font-semibold text-white">
      <Trash2 size={17} />
      {t('Delete?')}
    </button>
  )
}

export default function VisitorViewer() {
  const open = useVisitors((s) => s.open)
  const visits = useVisits()
  const at = open ? visits.findIndex((v) => v.id === open.id) : -1
  if (!open || at < 0) return null
  return createPortal(<Window visits={visits} at={at} shot={Math.min(open.shot, visits[at].shots.length - 1)} />, document.body)
}

function Window({ visits, at, shot }: { visits: Visit[]; at: number; shot: number }) {
  const v = visits[at]
  const camera = useHa((s) => Boolean(s.live[v.camera]))
  const row = useWheelScrollX<HTMLDivElement>()
  const show = (n: number) => useVisitors.setState({ open: { id: v.id, shot: n } })

  /** The next picture of this ring, then the next visitor (-1: the one before) */
  const step = useCallback(
    (way: 1 | -1) => {
      const n = shot + way
      if (n >= 0 && n < v.shots.length) return useVisitors.setState({ open: { id: v.id, shot: n } })
      const next = visits[at + way]
      if (!next) return
      openVisitor(next.id)
      if (way < 0) useVisitors.setState({ open: { id: next.id, shot: next.shots.length - 1 } })
    },
    [visits, at, shot, v],
  )
  const first = at === 0 && shot === 0
  const last = at === visits.length - 1 && shot === v.shots.length - 1

  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeVisitor()
      else if (e.key === 'ArrowRight') step(1)
      else if (e.key === 'ArrowLeft') step(-1)
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, { capture: true })
    return () => window.removeEventListener('keydown', onKey, { capture: true })
  }, [step])
  useEffect(() => {
    row.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [v.id, row])

  const remove = () => {
    const next = visits[at + 1] ?? visits[at - 1]
    forgetVisitors([v.id])
    if (next) openVisitor(next.id)
  }
  return (
    <div className="cam-shade fixed inset-0 z-[65] bg-black/60 backdrop-blur-md" onClick={closeVisitor}>
      <div className="cam-in absolute inset-0 grid place-items-center p-2 sm:p-6">
        <div
          id="visitor-viewer"
          role="dialog"
          aria-modal="true"
          aria-label={t('Who rang')}
          onClick={(e) => e.stopPropagation()}
          className="flex size-full max-h-[900px] max-w-[1400px] flex-col overflow-hidden rounded-[26px] bg-[#0b0d14] text-white shadow-[0_40px_120px_-20px_rgba(0,0,0,.7)] ring-1 ring-white/10"
        >
          <div className="relative min-h-0 flex-1">
            <ZoomPane key={`${v.id}|${shot}`} onSwipe={step}>
              <Picture blob={v.shots[shot].blob} n={shot} />
            </ZoomPane>

            <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start gap-3 bg-gradient-to-b from-black/70 to-transparent p-3 pb-10 sm:p-4 sm:pb-12">
              <span className="grid size-11 shrink-0 place-items-center rounded-full bg-white text-[#12151f]">
                <Bell size={20} />
              </span>
              <div className="min-w-0 flex-1 pt-0.5 leading-tight">
                <h2 className="truncate text-[17px] font-semibold drop-shadow">{t('Someone rang')}</h2>
                <p className="truncate text-[13px] text-white/80" data-visitor-when={v.at}>
                  <span className="first-letter:uppercase">{[day(v.at), time(v.at), v.name].join(' · ')}</span>
                </p>
              </div>
              <div className="pointer-events-auto flex shrink-0 gap-2">
                <IconButton Icon={X} label={t('Close')} onClick={closeVisitor} id="visitor-close" />
              </div>
            </div>

            {!first && (
              <button type="button" id="visitor-prev" onClick={() => step(-1)} aria-label={t('Previous picture')} title={t('Previous picture')} className={`${overPicture} absolute left-3 top-1/2 -translate-y-1/2`}>
                <ChevronLeft size={22} />
              </button>
            )}
            {!last && (
              <button type="button" id="visitor-next" onClick={() => step(1)} aria-label={t('Next picture')} title={t('Next picture')} className={`${overPicture} absolute right-3 top-1/2 -translate-y-1/2`}>
                <ChevronRight size={22} />
              </button>
            )}

            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-3 bg-gradient-to-t from-black/75 to-transparent p-3 pt-12 sm:p-4 sm:pt-14">
              <div className="pointer-events-auto flex items-center gap-2">
                <IconButton Icon={Download} label={t('Save the picture')} onClick={() => saveFile(v.shots[shot].blob, v.name, v.shots[shot].at)} id="visitor-save" />
                <DeleteButton key={v.id} onDelete={remove} />
                {camera && (
                  <button
                    type="button"
                    id="visitor-live"
                    onClick={() => {
                      closeVisitor()
                      useCameras.getState().show(v.camera)
                    }}
                    className="flex h-11 touch-manipulation items-center gap-2 rounded-full bg-[#171b28]/55 px-4 text-[13.5px] font-semibold ring-1 ring-white/20 backdrop-blur-md hover:bg-[#171b28]/80"
                  >
                    <Camera size={17} />
                    {t('Live picture')}
                  </button>
                )}
              </div>
              {v.shots.length > 1 && (
                <div role="group" aria-label={t('Pictures of this ring')} className="pointer-events-auto flex gap-1 rounded-full bg-[#171b28]/55 p-1 ring-1 ring-white/20 backdrop-blur-md">
                  {v.shots.map((s, n) => (
                    <button
                      key={s.at}
                      type="button"
                      data-visitor-shot={n}
                      aria-pressed={n === shot}
                      onClick={() => show(n)}
                      className={`reach h-9 touch-manipulation rounded-full px-3 text-[12.5px] font-semibold tabular-nums ${n === shot ? 'bg-white text-[#12151f]' : 'text-white/80 hover:text-white'}`}
                    >
                      {time(s.at, true)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          {visits.length > 1 && (
            <div ref={row} data-wheel-row="visitors" className="flex shrink-0 gap-2.5 overflow-x-auto bg-[#0b0d14] px-3 pb-3 pt-2.5 [scrollbar-width:none] [@media(max-height:560px)]:hidden">
              {visits.map((x) => (
                <VisitorThumb key={x.id} v={x} current={x.id === v.id} dark />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
