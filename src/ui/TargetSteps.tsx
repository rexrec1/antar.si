import { Minus, Plus } from 'lucide-react'
import { setTemperature } from '@/ha/actions'
import { num } from '@/ha/derive'
import type { HassEntity } from '@/ha/types'
import { formatNumber, t } from '@/i18n'
import { tick } from './haptics'
import { useDraft } from './useDraft'

/** What a thermostat can be set to, and how its target is rounded */
export function targetOf(e: HassEntity) {
  const a = e.attributes
  const min = num(a.min_temp) ?? 7
  const max = num(a.max_temp) ?? 35
  const step = num(a.target_temp_step) ?? 0.5
  return { min, max, step, target: num(a.temperature), snap: (v: number) => Math.round(Math.min(max, Math.max(min, Math.round(v / step) * step)) * 100) / 100 }
}

/**
 * The target temperature with minus and plus, small: at the end of a row (ui/EntityRow.tsx) and in the quick pill
 * (ui/QuickActions.tsx, `onPress` keeps it open). The large one is ui/ClimateControl.tsx.
 */
export function TargetSteps({ e, button, value, onPress }: { e: HassEntity; button: string; value: string; onPress?: () => void }) {
  const { step, target, snap } = targetOf(e)
  const { draft, set } = useDraft<number>((v) => setTemperature(e, v))
  const shown = draft ?? target
  if (shown == null) return null
  const by = (d: number) => {
    tick()
    onPress?.()
    set(snap(shown + d * step))
  }
  return (
    <span className="flex shrink-0 items-center gap-0.5" data-target-steps={e.entity_id}>
      <button type="button" className={button} onClick={() => by(-1)} aria-label={t('Lower temperature')} title={t('Lower temperature')} data-target-minus>
        <Minus size={17} />
      </button>
      <span className={`min-w-12 text-center font-semibold tabular-nums text-ink ${value}`}>{formatNumber(shown, 1, step < 1 ? 1 : 0)}°</span>
      <button type="button" className={button} onClick={() => by(1)} aria-label={t('Raise temperature')} title={t('Raise temperature')} data-target-plus>
        <Plus size={17} />
      </button>
    </span>
  )
}
