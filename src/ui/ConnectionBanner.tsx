import { WifiOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useHa } from '@/ha/store'
import { t } from '@/i18n'

/** A short break in the network is no news: told only after this long */
const PATIENCE = 4000

/**
 * Home Assistant does not answer (it restarts, the network is down): says so instead of showing old states as if they were
 * true. It keeps trying by itself (ha/store.ts); a press tries at once.
 */
export default function ConnectionBanner() {
  const since = useHa((s) => s.offline?.since ?? null)
  const [now, setNow] = useState(0)
  useEffect(() => {
    if (since == null) return
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, since + PATIENCE - Date.now()) + 20)
    return () => clearTimeout(timer)
  }, [since])
  if (since == null || now < since + PATIENCE) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[72px] z-[60] flex justify-center px-4">
      <div id="connection-lost" role="status" className="pop-in glass pointer-events-auto flex items-center gap-3 rounded-full py-1.5 pl-4 pr-1.5">
        <WifiOff size={18} className="shrink-0 text-miss" />
        <span className="min-w-0 leading-tight">
          <span className="block text-[13.5px] font-semibold">{t('No connection to Home Assistant')}</span>
          <span className="block truncate text-[12px] text-ink-3">{t('What you see may be old. It keeps trying by itself.')}</span>
        </span>
        <button type="button" onClick={() => useHa.getState().retry()} className="h-11 shrink-0 touch-manipulation rounded-full bg-surface-2 px-4 text-[13px] font-semibold text-ink-2 hover:text-ink">
          {t('Try now')}
        </button>
      </div>
    </div>
  )
}
