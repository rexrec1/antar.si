import { History } from 'lucide-react'
import { currentLang, t } from '@/i18n'
import { bindingsOf } from '@/model/bindings'
import type { Item } from '@/model/types'
import { tick } from './haptics'
import { useWheelScrollX } from './useWheelScrollX'
import { openVisitor, useVisits, type Visit } from './visitors'

/* Who rang in the last days (ui/visitors.ts) as a row of small pictures: in the card of a doorbell, chime or intercom, on the Dashboard, and below the large picture */

/** "14:32"; of another day "Thu 14:32" */
const when = (ms: number) =>
  new Date(ms).toLocaleString(currentLang(), { ...(new Date(ms).toDateString() === new Date().toDateString() ? {} : { weekday: 'short' }), hour: 'numeric', minute: '2-digit' })

/** dark: on the black window of the large picture */
export function VisitorThumb({ v, current = false, dark = false }: { v: Visit; current?: boolean; dark?: boolean }) {
  const ring = dark ? (current ? 'ring-2 ring-white' : 'opacity-70 ring-2 ring-transparent hover:opacity-100') : 'ring-1 ring-line'
  return (
    <button
      type="button"
      data-visitor={v.id}
      aria-current={current}
      onClick={() => {
        tick()
        openVisitor(v.id)
      }}
      title={`${t('Someone rang')} · ${when(v.at)}`}
      className={`relative w-[132px] shrink-0 touch-manipulation overflow-hidden rounded-xl bg-[#171b28] text-left transition sm:w-[148px] ${ring}`}
    >
      <img src={v.thumb} alt="" draggable={false} className="aspect-video w-full object-cover" />
      <span className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-gradient-to-t from-black/75 to-transparent px-2 pb-1 pt-4 text-[11.5px] font-semibold tabular-nums text-white first-letter:uppercase">
        <span className="truncate">{when(v.at)}</span>
        {!v.seen && <span className="size-2 shrink-0 rounded-full bg-[#f5c04a]" />}
      </span>
    </button>
  )
}

/** item: only who rang at this bell, or was seen by its camera */
export function VisitorStrip({ item }: { item?: Item }) {
  const all = useVisits()
  const row = useWheelScrollX<HTMLDivElement>()
  const ids = item && bindingsOf(item)
  const visits = ids ? all.filter((v) => ids.includes(v.bell) || ids.includes(v.camera)) : all
  if (!visits.length) return null
  return (
    <div className="grid gap-2" data-visitors>
      <p className="flex items-center gap-1.5 px-1 text-[12.5px] font-semibold text-ink-2">
        <History size={15} className="shrink-0 text-ink-3" />
        {t('Who rang')}
      </p>
      <div ref={row} data-wheel-row="visitors" className="flex gap-2 overflow-x-auto [scrollbar-width:none]">
        {visits.slice(0, 20).map((v) => (
          <VisitorThumb key={v.id} v={v} />
        ))}
      </div>
    </div>
  )
}
