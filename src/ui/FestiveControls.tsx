import { PartyPopper } from 'lucide-react'
import { t } from '@/i18n'
import { BULBS, FESTIVE, FESTIVE_COLORS, type Festive, type FestiveColor } from '@/model/festive'
import { useLayout } from '@/model/layoutStore'
import { tick } from './haptics'
import { Segments } from './Segments'
import { rehearse } from './yearEnd'

/** Fireworks over the home right now (ui/yearEnd.ts) */
export function FireworksButton({ id, className = '' }: { id: string; className?: string }) {
  return (
    <button
      type="button"
      id={id}
      onClick={() => {
        tick()
        rehearse()
      }}
      className={`flex h-11 min-w-0 touch-manipulation items-center justify-center gap-2 rounded-2xl bg-surface-2 px-4 text-[13.5px] font-semibold text-ink-2 hover:text-ink ${className}`}
    >
      <PartyPopper size={17} className="shrink-0" />
      <span className="truncate">{t('Start the fireworks')}</span>
    </button>
  )
}

/** Festive lights of the house: when they are on and their color (Layout.look, model/festive.ts). In the settings and in the exterior of the house. */
export function FestiveControls({ id }: { id: string }) {
  const festive = useLayout((s) => s.layout?.look?.festive ?? ('auto' as Festive))
  const color = useLayout((s) => s.layout?.look?.festiveColor ?? ('warm' as FestiveColor))
  const { setLook } = useLayout.getState()
  return (
    <div id={id} className="grid grid-cols-[minmax(0,1fr)] gap-2">
      <Segments<Festive> label={t('Festive lights')} value={festive} options={FESTIVE.map(([v, name]) => [v, t(name)])} onPick={(v) => setLook({ festive: v })} />
      {festive !== 'off' && (
        <div role="group" aria-label={t('Color of the lights')} className="flex gap-1.5">
          {FESTIVE_COLORS.map(([v, name]) => (
            <button
              key={v}
              type="button"
              aria-pressed={color === v}
              data-festive-color={v}
              onClick={() => {
                tick()
                setLook({ festiveColor: v })
              }}
              className={`flex h-11 min-w-0 flex-1 touch-manipulation items-center justify-center gap-1.5 rounded-2xl px-1.5 text-[13px] font-semibold transition-colors ${color === v ? 'bg-ink text-surface' : 'bg-surface-2 text-ink-2 hover:text-ink'}`}
            >
              <span className="size-3.5 shrink-0 rounded-full ring-1 ring-black/10" style={{ background: v === 'color' ? `conic-gradient(${[...BULBS.color, BULBS.color[0]].join(', ')})` : BULBS[v][0] }} />
              <span className="truncate">{t(name)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
