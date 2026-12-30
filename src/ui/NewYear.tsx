import { X } from 'lucide-react'
import { t } from '@/i18n'
import { COUNTDOWN } from '@/model/festive'
import { useSeason } from '@/scene/useFestive'
import { spanText } from '@/ha/timerTime'
import { tick } from './haptics'
import { endCinema, stopShow } from './yearEnd'
import { useYearEnd } from './yearEndState'

/** The last seconds of the year, the greeting at midnight, and the button that ends the fireworks (ui/yearEnd.ts). Only that button takes a press. */
export function NewYear() {
  const { left, year, cinema } = useYearEnd()
  const show = useSeason((s) => s.show !== null)
  if (left === null && !show) return null
  const text = String(year)
  return (
    <div id="year-end" className="pointer-events-none fixed inset-0 z-[60] text-white" aria-live="polite">
      {/* A touch brings the interface back and presses nothing below */}
      {cinema && <div id="year-cinema" className="pointer-events-auto absolute inset-0" onPointerDown={() => endCinema(true)} />}
      {left !== null && left > COUNTDOWN && (
        <p id="year-soon" className="absolute left-1/2 top-[128px] -translate-x-1/2 whitespace-nowrap rounded-full bg-black/45 px-5 py-2.5 text-[17px] font-semibold tabular-nums backdrop-blur-md">
          {t('{year} in {time}', { year: text, time: spanText(left * 1000) })}
        </p>
      )}
      {left !== null && left > 0 && left <= COUNTDOWN && (
        <p key={left} id="year-count" className="year-count absolute inset-x-0 top-[14vh] text-center text-[clamp(130px,34vh,300px)] font-bold leading-none tracking-[-0.05em] tabular-nums">
          {left}
        </p>
      )}
      {left !== null && left <= 0 && (
        <p id="year-greeting" className="year-greeting absolute inset-x-4 top-[max(8vh,72px)] text-balance text-center text-[clamp(34px,7vw,84px)] font-bold leading-[1.05] tracking-[-0.035em]">
          {t('Happy New Year {year}!', { year: text })}
        </p>
      )}
      {show && (
        <button
          type="button"
          id="fireworks-stop"
          onClick={() => {
            tick()
            stopShow()
          }}
          className="pointer-events-auto absolute bottom-[max(24px,env(safe-area-inset-bottom))] left-1/2 flex h-12 -translate-x-1/2 touch-manipulation items-center gap-2 whitespace-nowrap rounded-full bg-black/45 pl-4 pr-5 text-[14px] font-semibold backdrop-blur-md hover:bg-black/60"
        >
          <X size={18} />
          {t('Stop the fireworks')}
        </button>
      )}
    </div>
  )
}
