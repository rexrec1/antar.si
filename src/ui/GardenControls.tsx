import { CalendarSync, Flower2, Leaf, Snowflake, Sun, type LucideIcon } from 'lucide-react'
import { t } from '@/i18n'
import { useLayout } from '@/model/layoutStore'
import { type Garden, SEASON_OF, SEASONS, type Season } from '@/model/seasons'
import { phaseToday } from '@/scene/useGarden'
import { tick } from './haptics'

const ICON: Record<Season, LucideIcon> = { spring: Flower2, summer: Sun, autumn: Leaf, winter: Snowflake }

/** The garden through the year: by the date, or always the same season (Layout.look.garden, model/seasons.ts). In the settings and in the exterior of the house. */
export function GardenControls({ id }: { id: string }) {
  const garden = useLayout((s) => s.layout?.look?.garden ?? ('auto' as Garden))
  const pick = (to: Garden) => {
    tick()
    useLayout.getState().setLook({ garden: to })
  }
  const look = (on: boolean) => (on ? 'bg-ink text-surface' : 'bg-surface-2 text-ink-2 hover:text-ink')
  const now = SEASONS.find(([s]) => s === SEASON_OF[phaseToday()])?.[1] ?? ''
  return (
    <div id={id} role="group" aria-label={t('Garden through the year')} className="grid grid-cols-4 gap-1.5">
      <button
        type="button"
        data-garden="auto"
        aria-pressed={garden === 'auto'}
        onClick={() => pick('auto')}
        className={`col-span-4 flex h-11 min-w-0 touch-manipulation items-center justify-center gap-2 rounded-2xl px-3 text-[13px] font-semibold transition-colors ${look(garden === 'auto')}`}
      >
        <CalendarSync size={16} className="shrink-0" />
        <span className="truncate">{t('Automatic: {name}', { name: t(now) })}</span>
      </button>
      {SEASONS.map(([season, name]) => {
        const Icon = ICON[season]
        return (
          <button
            key={season}
            type="button"
            data-garden={season}
            aria-pressed={garden === season}
            onClick={() => pick(season)}
            className={`flex h-14 min-w-0 touch-manipulation flex-col items-center justify-center gap-1 rounded-2xl px-1 text-[12.5px] font-semibold transition-colors ${look(garden === season)}`}
          >
            <Icon size={17} className="shrink-0" />
            <span className="max-w-full truncate">{t(name)}</span>
          </button>
        )
      })}
    </div>
  )
}
