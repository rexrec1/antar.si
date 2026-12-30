import { X } from 'lucide-react'
import { t } from '@/i18n'
import { type HeatKind, heatColor, placeOf, SCALES, ticksOf } from '@/model/heat'
import { useLayout } from '@/model/layoutStore'
import { useView } from '@/scene/camera'
import { useNight } from '@/scene/useNight'
import { Segments } from './Segments'
import { type HeatRoom, heatText, useHeatKind, useHeatRooms } from './useHeat'

const NAME: Record<HeatKind, string> = { temperature: t('Temperature'), humidity: t('Humidity'), co2: t('CO₂') }
/** What the two ends of the home are called */
const ENDS: Record<HeatKind, [string, string]> = {
  temperature: [t('Coldest room'), t('Warmest room')],
  humidity: [t('Driest room'), t('Most humid room')],
  co2: [t('Freshest air'), t('Stalest air')],
}
const NOTHING: Record<HeatKind, string> = {
  temperature: t('No room on this floor has a temperature sensor.'),
  humidity: t('No room on this floor has a humidity sensor.'),
  co2: t('No room on this floor has a CO₂ sensor.'),
}
/** Colors along the scale */
const STOPS = 16

function End({ label, at, kind, fahrenheit, last }: { label: string; at: HeatRoom; kind: HeatKind; fahrenheit: boolean; last?: boolean }) {
  return (
    <button
      type="button"
      data-heat-end={at.room.id}
      onClick={() => {
        useLayout.getState().select({ type: 'room', id: at.room.id })
        useView.getState().request({ kind: 'room', id: at.room.id })
      }}
      className={`flex min-h-12 min-w-0 flex-1 touch-manipulation items-center gap-2.5 rounded-2xl px-2 text-left hover:bg-surface-2 @lg:max-w-[190px] ${last ? 'order-3' : 'order-2 @lg:order-1'}`}
    >
      <span className="size-3.5 shrink-0 rounded-full border border-ink/20" style={{ background: at.color }} />
      <span className="min-w-0 flex-1 leading-tight">
        <span className="flex items-baseline gap-1.5">
          <span className="text-[15px] font-semibold tabular-nums">{heatText(kind, at.value!, fahrenheit)}</span>
          <span className="truncate text-[12px] text-ink-3">{label}</span>
        </span>
        <span className="block truncate text-[13px] font-medium">{at.room.name}</span>
      </span>
    </button>
  )
}

/**
 * The key of the heat map, over the lower edge of the scene (below the chips on narrow screens): what is shown, the scale with
 * a dot for every room, and the two ends of the home.
 */
export default function HeatMap() {
  const kind = useHeatKind()
  const { rooms, fahrenheit, kinds } = useHeatRooms(kind)
  const night = useNight()
  if (!kind) return null
  const { from, to } = SCALES[kind]
  const known = rooms.filter((r) => r.value != null).sort((a, b) => a.value! - b.value!)
  // A garage is no room anybody would heat: it would be the coldest one all winter
  const lived = known.filter((r) => r.room.type !== 'garage')
  const ends = lived.length > 1 ? ([lived[0], lived[lived.length - 1]] as const) : null
  const colors = Array.from({ length: STOPS + 1 }, (_, i) => heatColor(kind, from + ((to - from) * i) / STOPS, night))
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[62px] z-30 flex justify-center px-2 wide:bottom-(--bar) wide:top-auto wide:pl-4 wide:pr-[calc(var(--panel)+8px)]">
      <section id="heat-map" data-kind={kind} aria-label={t('Heat map')} className="glass pop-in @container pointer-events-auto w-full max-w-[680px] rounded-[26px] p-3">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <Segments fit label={t('Heat map')} value={kind} options={kinds.map((k) => [k, NAME[k]])} onPick={(k) => useView.getState().setHeat(k)} />
          </div>
          <button type="button" id="heat-close" onClick={() => useView.getState().setHeat(null)} className="grid size-11 shrink-0 touch-manipulation place-items-center rounded-full text-ink-2 hover:bg-surface-2" title={t('Close')} aria-label={t('Close')}>
            <X size={18} />
          </button>
        </div>
        {/* The scale between the two ends of the home; on narrow screens they stand below it */}
        <div className="mt-2 flex flex-wrap items-center gap-x-1.5 @lg:flex-nowrap">
          {ends && <End label={ENDS[kind][0]} at={ends[0]} kind={kind} fahrenheit={fahrenheit} />}
          <div className="order-1 min-w-0 basis-full px-2 pt-1 @lg:order-2 @lg:flex-1 @lg:basis-0">
            <div className="relative h-3.5 rounded-full border border-ink/10" style={{ background: `linear-gradient(90deg, ${colors.join(', ')})` }}>
              {known.map(({ room, value }) => (
                <span
                  key={room.id}
                  data-heat-dot={room.id}
                  title={`${room.name}: ${heatText(kind, value!, fahrenheit)}`}
                  className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#15171c] shadow-sm transition-[left] duration-500"
                  style={{ left: `${placeOf(kind, value!) * 100}%` }}
                />
              ))}
            </div>
            <div className="relative mt-1 h-4 text-[12px] tabular-nums text-ink-3">
              {ticksOf(kind, fahrenheit).map((n) => (
                <span key={n} className="absolute -translate-x-1/2" style={{ left: `${placeOf(kind, n) * 100}%` }}>
                  {heatText(kind, n, fahrenheit, 0)}
                </span>
              ))}
            </div>
          </div>
          {ends && <End label={ENDS[kind][1]} at={ends[1]} kind={kind} fahrenheit={fahrenheit} last />}
        </div>
        {!known.length && <p className="px-2 pt-1 text-[13px] text-ink-2">{NOTHING[kind]}</p>}
      </section>
    </div>
  )
}
