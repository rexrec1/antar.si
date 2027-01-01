import { ArrowRight } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { registerPad } from '@/scene/labels'
import { t } from '@/i18n'
import { tick } from './haptics'
import { nudge } from './nudge'

/** While an arrow is held the steps go on: after this long, then this often (ms) */
const REPEAT = [380, 90]

/**
 * Four arrows that move what is selected by one small step (ui/nudge.ts). Each points to where the step goes in the picture as it is
 * seen now: scene/LabelProjector.tsx turns them with the camera (--across and --along, the angles of the plan's two directions).
 */
export function NudgePad() {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const stop = () => clearTimeout(timer.current)
  useEffect(() => stop, [])
  const press = (dx: number, dz: number) => {
    const again = (wait: number) => {
      timer.current = setTimeout(() => {
        nudge(dx, dz)
        again(REPEAT[1])
      }, wait)
    }
    tick()
    nudge(dx, dz)
    again(REPEAT[0])
  }
  const arrow = (key: string, label: string, turn: string, dx: number, dz: number) => (
    <button
      key={key}
      type="button"
      data-nudge={key}
      title={label}
      aria-label={label}
      className="grid h-11 min-w-0 flex-1 touch-none select-none place-items-center text-ink-2 active:bg-line active:text-ink"
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        press(dx, dz)
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      // The keyboard: one step per press
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), nudge(dx, dz))}
      onContextMenu={(e) => e.preventDefault()}
    >
      <ArrowRight size={19} style={{ rotate: turn }} />
    </button>
  )
  return (
    <div ref={registerPad} role="group" aria-label={t('Move by a small step')} className="flex min-w-0 flex-1 overflow-hidden rounded-xl bg-surface-2">
      {arrow('left', t('Move left'), 'calc(var(--across, 0deg) + 180deg)', -1, 0)}
      {arrow('back', t('Move back'), 'calc(var(--along, 90deg) + 180deg)', 0, -1)}
      {arrow('front', t('Move forward'), 'var(--along, 90deg)', 0, 1)}
      {arrow('right', t('Move right'), 'var(--across, 0deg)', 1, 0)}
    </div>
  )
}
