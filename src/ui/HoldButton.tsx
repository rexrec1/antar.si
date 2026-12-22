import type { LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { t } from '@/i18n'
import { thud, tick } from './haptics'
import { guardedHold } from './pin'

/** How long the button is held until it acts (ms) */
export const HOLD_MS = 700

/**
 * Press and hold: for what a stray touch must not do (unlock a door, open the garage, disarm the alarm; ha/guard.ts). It
 * fills while held and acts when full, after the PIN if the user wants it there too (ui/pin.ts); a short press only says
 * to hold it. The keyboard works the same way (Enter, Space).
 */
export function useHold(run: () => void) {
  const [held, setHeld] = useState(false)
  const [hint, setHint] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  /** Time stamp of the press */
  const since = useRef(0)
  const hintTimer = useRef<number | undefined>(undefined)
  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
      window.clearTimeout(hintTimer.current)
    },
    [],
  )
  const act = () => {
    window.clearTimeout(timer.current)
    timer.current = undefined
    setHeld(false)
    thud()
    guardedHold(run)
  }
  const start = (at: number) => {
    window.clearTimeout(timer.current)
    since.current = at
    setHeld(true)
    setHint(false)
    tick()
    timer.current = window.setTimeout(act, HOLD_MS)
  }
  const stop = () => {
    if (timer.current === undefined) return
    window.clearTimeout(timer.current)
    timer.current = undefined
    setHeld(false)
    setHint(true)
    window.clearTimeout(hintTimer.current)
    hintTimer.current = window.setTimeout(() => setHint(false), 2200)
  }
  /** Let go: a tablet busy drawing the home can run the timer late, so held long enough counts */
  const release = (at: number) => (timer.current !== undefined && at - since.current >= HOLD_MS ? act() : stop())
  return {
    held,
    hint,
    handlers: {
      onPointerDown: (e: React.PointerEvent) => {
        if (e.button > 0) return
        e.stopPropagation()
        start(e.timeStamp)
      },
      onPointerUp: (e: React.PointerEvent) => release(e.timeStamp),
      onPointerLeave: stop,
      onPointerCancel: stop,
      onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.repeat || (e.key !== 'Enter' && e.key !== ' ')) return
        e.preventDefault()
        start(e.timeStamp)
      },
      onKeyUp: (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') release(e.timeStamp)
      },
      onBlur: stop,
    },
  }
}

/** The wide held button of the cards */
export function HoldButton({ label, Icon, tint, onHold, disabled, className = 'h-16 rounded-[20px]' }: { label: string; Icon: LucideIcon; tint: string; onHold: () => void; disabled?: boolean; className?: string }) {
  const { held, hint, handlers } = useHold(onHold)
  return (
    <button
      type="button"
      disabled={disabled}
      data-hold={held ? '1' : '0'}
      {...handlers}
      className={`relative w-full touch-manipulation select-none overflow-hidden px-4 text-[15px] font-semibold disabled:opacity-50 ${className}`}
      style={{ background: `color-mix(in srgb, ${tint} 16%, transparent)`, color: `color-mix(in srgb, ${tint} 84%, var(--ink))` }}
    >
      <span
        className="absolute inset-0 origin-left"
        style={{ background: `color-mix(in srgb, ${tint} 34%, transparent)`, transform: held ? 'scaleX(1)' : 'scaleX(0)', transition: held ? `transform ${HOLD_MS}ms linear` : 'transform 180ms ease-out' }}
      />
      <span className="relative flex items-center justify-center gap-2.5">
        <Icon size={20} strokeWidth={2.2} className="shrink-0" />
        <span className="truncate">{hint ? t('Hold the button') : label}</span>
      </span>
    </button>
  )
}
