import { Check, Trash2 } from 'lucide-react'
import { useRef } from 'react'
import { t } from '@/i18n'
import { type WasteBin, type WasteDay, type WasteKind } from '@/model/waste'
import { chipClass } from './chip'
import { tick } from './haptics'
import { Popover } from './Popover'
import { useTablet } from './tablet'
import { useClock } from './useClock'
import { binName, binNames, binsOut, useWaste, wasteClock } from './waste'
import { dayName } from './whenText'

/*
 * Waste collection (ui/waste.ts) in the interface: the chip over the scene says which day is next and which bins, in their
 * own colors; its list has the coming days and "Bins are out". The same list is a card on the Dashboard.
 */

/** Color of a bin, as they stand in the street (index.css) */
export const binTint = (kind: WasteKind) => `var(--bin-${kind})`
const DAY = 24 * 3_600_000

function BinIcon({ kind, size = 9 }: { kind: WasteKind; size?: number }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-full ${size === 9 ? 'size-9' : 'size-7'}`} style={{ background: `color-mix(in srgb, ${binTint(kind)} 20%, transparent)`, color: binTint(kind) }}>
      <Trash2 size={size === 9 ? 18 : 15} strokeWidth={2.2} />
    </span>
  )
}

/** The bins of a day as small dots; their names stand beside them wherever there is room */
const Dots = ({ bins }: { bins: WasteBin[] }) => (
  <span className="flex shrink-0 gap-1" aria-hidden>
    {bins.map((b) => (
      <span key={`${b.kind}${b.label}`} className="size-3 rounded-full" style={{ background: binTint(b.kind) }} />
    ))}
  </span>
)

/** "Bins are out", and the way back from a wrong press */
export function BinsOut({ id }: { id: string }) {
  const isOut = useWaste((s) => s.isOut)
  if (isOut)
    return (
      <div className="flex items-center gap-2 rounded-2xl bg-ok-50 pl-4 text-[14px] font-semibold text-ok" data-bins-done>
        <Check size={18} strokeWidth={2.4} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate">{t('Bins are out')}</span>
        <button type="button" id={`${id}-undo`} onClick={() => (tick(), binsOut(false))} className="h-12 shrink-0 touch-manipulation rounded-2xl px-4 text-[13px] text-ink-2 hover:text-ink">
          {t('Undo')}
        </button>
      </div>
    )
  return (
    <button type="button" id={id} onClick={() => (tick(), binsOut(true))} className="flex h-12 touch-manipulation items-center justify-center gap-2 rounded-2xl bg-brand px-4 text-[14px] font-semibold text-on-brand">
      <Check size={18} strokeWidth={2.4} className="shrink-0" />
      <span className="truncate">{t('Bins are out')}</span>
    </button>
  )
}

function DayRow({ d, now }: { d: WasteDay; now: number }) {
  return (
    <li className="grid gap-1.5 py-2" data-waste-day={d.key}>
      <span className="px-0.5 text-[12px] font-semibold text-ink-2 first-letter:uppercase">{dayName(d.day, now)}</span>
      <span className="flex flex-wrap gap-x-4 gap-y-1.5">
        {d.bins.map((b) => (
          <span key={`${b.kind}${b.label}`} data-waste-bin={b.kind} className="flex min-w-0 max-w-full items-center gap-2 text-[13.5px] font-semibold">
            <BinIcon kind={b.kind} size={7} />
            <span className="truncate">{binName(b)}</span>
          </span>
        ))}
      </span>
    </li>
  )
}

/** The coming days, and the button when the next one is near */
export function WasteList({ id, max = 8 }: { id: string; max?: number }) {
  const days = useWaste((s) => s.days)
  const next = useWaste((s) => s.next)
  useClock()
  const now = wasteClock()
  const near = next != null && next.day - now < DAY
  const coming = days.filter((d) => !next || d.day >= next.day).slice(0, max)
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-1" data-waste-list>
      {near && <BinsOut id={id} />}
      <ul className="m-0 grid list-none divide-y divide-line p-0">
        {coming.map((d) => (
          <DayRow key={d.key} d={d} now={now} />
        ))}
      </ul>
    </div>
  )
}

/** A chip two weeks ahead of the next collection; the evening before it says what to do */
export function WasteChip() {
  const next = useWaste((s) => s.next)
  const waiting = useWaste((s) => s.due && !s.isOut)
  const open = useWaste((s) => s.open)
  const reminds = useTablet((s) => s.waste)
  useClock()
  const ref = useRef<HTMLButtonElement>(null)
  const now = wasteClock()
  if (!next || next.day - now > 14 * DAY) return null
  const close = () => useWaste.setState({ open: false })
  const day = dayName(next.day, now)
  return (
    <>
      <button
        ref={ref}
        type="button"
        id="kpi-waste"
        aria-expanded={open}
        title={`${t('Waste collection')}: ${day}, ${binNames(next)}`}
        onClick={() => {
          tick()
          useWaste.setState({ open: !open })
        }}
        className={chipClass}
      >
        <BinIcon kind={next.bins[0].kind} />
        <span className="sr-only">{t('Waste collection')} </span>
        <span className="max-w-52 truncate text-[15px] font-semibold first-letter:uppercase">{waiting && reminds ? t('Put the bins out') : day}</span>
        <span className="sr-only">{binNames(next)}</span>
        <Dots bins={next.bins} />
      </button>
      {open && (
        <Popover anchor={ref} onClose={close} label={t('Waste collection')} width={360} id="waste-card">
          <p className="px-0.5 pb-2 text-[15px] font-semibold">{t('Waste collection')}</p>
          <WasteList id="waste-out" />
        </Popover>
      )}
    </>
  )
}
