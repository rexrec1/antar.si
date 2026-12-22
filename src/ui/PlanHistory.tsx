import { Download, History, RotateCcw, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { exportHomes, planHistory, planSize, replaceUnreadable, restorePlan, useSync, type PlanCopy } from '@/ha/planSync'
import { useHa } from '@/ha/store'
import { currentLang, t, tn } from '@/i18n'
import { usePlanHistory } from './planHistoryState'

/*
 * Plan history (ha/planSync.ts): the copies kept automatically in this browser and in Home Assistant, each of which can be
 * put back, and a download of all homes. Restoring keeps the current plan as a copy first, so it can be undone here too.
 */
export default function PlanHistory() {
  const open = usePlanHistory((s) => s.open)
  return open ? <Window /> : null
}

/** Homes, rooms and items of a copy; null for a damaged copy, which is listed without counts instead of breaking the list */
function sizeOf(homes: PlanCopy['homes']) {
  try {
    return planSize(homes)
  } catch {
    return null
  }
}

function Window() {
  const [copies, setCopies] = useState<PlanCopy[] | null>(null)
  const [ask, setAsk] = useState<number | null>(null)
  const blocked = useSync((s) => s.blocked)
  const close = () => usePlanHistory.setState({ open: false })
  useEffect(() => {
    let live = true
    void planHistory().then((list) => {
      if (live) setCopies(list)
    })
    return () => {
      live = false
    }
  }, [])
  const restore = (c: PlanCopy, i: number) => {
    if (ask !== i) return setAsk(i)
    restorePlan(c)
    useHa.setState({ notice: t('Home plan restored.') })
    close()
  }
  return createPortal(
    // grid-cols-1 (minmax(0, 1fr)): an auto track would grow to the unwrapped width of the truncated rows on phones
    <div className="fixed inset-0 z-[70] grid grid-cols-1 place-items-center bg-black/40 p-4" onClick={close}>
      <div id="plan-history" role="dialog" aria-label={t('Plan history')} className="pop-in glass flex max-h-[84dvh] w-full max-w-[500px] flex-col overflow-hidden rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 px-5 pb-2 pt-4">
          <div className="flex items-center gap-3">
            <span className="grid size-12 shrink-0 place-items-center rounded-full bg-surface-2">
              <History size={21} className="text-brand" />
            </span>
            <div>
              <h2 className="text-[18px] font-semibold tracking-[-0.01em] text-ink">{t('Plan history')}</h2>
              <p className="text-[12.5px] leading-snug text-ink-2">{t('Copies kept automatically before your plan is replaced. Restoring one keeps the current plan as a copy first.')}</p>
            </div>
          </div>
          <button type="button" onClick={close} aria-label={t('Close')} className="grid size-11 shrink-0 touch-manipulation place-items-center rounded-full bg-surface-2 text-ink-2 hover:text-ink">
            <X size={18} />
          </button>
        </div>
        <div className="grid grid-cols-1 gap-1.5 overflow-y-auto px-3 py-3">
          {copies?.length === 0 && <p className="px-2 py-3 text-[13px] text-ink-3">{t('No copies yet.')}</p>}
          {copies?.map((c, i) => {
            const n = sizeOf(c.homes)
            const when = new Date(c.at)
            return (
              <div key={`${c.where}-${c.at}-${i}`} data-plan-backup={c.where} className="flex min-h-14 items-center gap-3 rounded-2xl bg-surface-2 py-2 pl-4 pr-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-semibold text-ink">{Number.isNaN(when.getTime()) ? c.at : when.toLocaleString(currentLang(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
                  <p className="truncate text-[12.5px] text-ink-3">
                    {n && (
                      <>
                        {tn(n.homes, '{count} home', '{count} homes')} · {tn(n.rooms, '{count} room', '{count} rooms')} · {tn(n.items, '{count} item', '{count} items')} ·{' '}
                      </>
                    )}
                    {c.where === 'ha' ? 'Home Assistant' : t('This browser')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => restore(c, i)}
                  className={`flex min-h-11 shrink-0 touch-manipulation items-center gap-2 rounded-full px-4 text-[13px] font-semibold ${ask === i ? 'bg-brand text-on-brand' : 'bg-surface text-brand'}`}
                >
                  <RotateCcw size={15} />
                  {ask === i ? t('Click again to restore') : t('Restore')}
                </button>
              </div>
            )
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2 px-4 pb-4 pt-1">
          <button type="button" id="plan-history-export" onClick={exportHomes} className="flex min-h-11 touch-manipulation items-center gap-2 rounded-full bg-surface-2 px-4 text-[13px] font-semibold text-ink-2 hover:text-ink">
            <Download size={16} />
            {t('Download all homes')}
          </button>
          {blocked === 'unreadable' && (
            <button
              type="button"
              id="plan-history-replace"
              onClick={() => {
                void replaceUnreadable()
                close()
              }}
              className="flex min-h-11 touch-manipulation items-center rounded-full bg-miss-50 px-4 text-left text-[13px] font-semibold text-miss"
            >
              {t('Replace it with the plan on this device')}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
