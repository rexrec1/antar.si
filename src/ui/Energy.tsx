import { friendlyName } from '@/ha/derive'
import { formatNumber, t } from '@/i18n'
import type { EnergyNow } from '@/model/energy'
import { useView } from '@/scene/camera'
import { EnergyFlow, EnergyToday, hasFlow } from './EnergyFlow'

/** Watts as text: 340 W, 2.4 kW */
export const powerText = (w: number) => (Math.abs(w) >= 1000 ? `${formatNumber(w / 1000, Math.abs(w) >= 10000 ? 0 : 1)} kW` : `${formatNumber(Math.round(w), 0)} W`)

/** The one number for "Power now": what the home uses, else what comes from the grid or the sun */
export const mainPower = (now: EnergyNow) => now.home ?? now.grid ?? now.solar

/** Power now: the flow picture (or its numbers, when only the home is measured), today, and the devices that use the most (model/energy.ts) */
export function EnergyList({ now }: { now: EnergyNow }) {
  const lite = useView((s) => s.lite)
  const rows: [string, number | null][] = [
    [t('Home uses'), now.home],
    [t('Car charging'), now.car],
  ]
  const top = now.devices
    .filter((d) => d.watts >= 1)
    .sort((a, b) => b.watts - a.watts)
    .slice(0, 5)
  const most = Math.max(1, ...top.map((d) => d.watts))
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5">
      {hasFlow(now) ? (
        <EnergyFlow now={now} still={lite} />
      ) : (
        <dl className="m-0 grid grid-cols-2 gap-2">
          {rows
            .filter(([, w]) => w != null && Math.abs(w) >= 1)
            .map(([label, w]) => (
              <div key={label} className="min-w-0 rounded-2xl bg-surface-2 px-3.5 py-2.5">
                <dt className="truncate text-[12px] text-ink-2">{label}</dt>
                <dd className="m-0 text-[17px] font-semibold tabular-nums">{powerText(w ?? 0)}</dd>
              </div>
            ))}
        </dl>
      )}
      <EnergyToday />
      {top.length > 0 && (
        <div className="grid gap-2 border-t border-line px-0.5 pb-1 pt-3.5">
          <span className="text-[12px] font-semibold text-ink-2">{t('Most power')}</span>
          {top.map((d) => (
            <div key={d.entity.entity_id} className="grid gap-1">
              <span className="flex justify-between gap-3 text-[13px]">
                <span className="min-w-0 truncate">{friendlyName(d.entity)}</span>
                <span className="shrink-0 font-semibold tabular-nums">{powerText(d.watts)}</span>
              </span>
              <span className="h-1.5 rounded-full bg-surface-2">
                <span className="block h-full rounded-full" style={{ width: `${Math.max(3, (d.watts / most) * 100)}%`, background: 'var(--sun)' }} />
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
