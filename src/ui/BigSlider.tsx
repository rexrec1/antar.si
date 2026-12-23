import type { LucideIcon } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { t } from '@/i18n'
import { useLive } from './useLive'

/*
 * Big slider for fingers: the whole bar is the control. A tap or a drag anywhere sets the value; the filled part shows it
 * in the device's color, the name and the value stand in the bar. With `track` it is a gradient with a knob instead (white
 * temperature), its name and value above it. A finger that moves up or down scrolls the card, not the slider. Keyboard:
 * arrows, Page Up / Down, Home, End.
 */

export interface BigSliderProps {
  label: string
  value: number
  min?: number
  max?: number
  step?: number
  /** The value as text (percent when not given) */
  format?: (v: number) => string
  Icon?: LucideIcon
  /** Color of the filled part and of the text on it */
  color?: string
  ink?: string
  /** CSS background of the whole bar: a knob shows the value */
  track?: string
  /** Sends while dragging (lights, volume); otherwise only on release (covers, boilers) */
  live?: boolean
  /** Shown instead of the value (a light that is off) */
  text?: string
  id?: string
  size?: 'lg' | 'md' | 'sm'
  disabled?: boolean
  onSet: (v: number) => void
}

const HEIGHT = { lg: 'h-16 rounded-[20px]', md: 'h-13 rounded-[17px]', sm: 'h-10 pointer-coarse:h-11 rounded-[14px]' }
const CORNER = { lg: 20, md: 17, sm: 14 }

export function BigSlider({ label, value, min = 0, max = 100, step = 1, format, Icon, color = 'var(--brand)', ink = 'var(--on-brand)', track, live = true, text, id, size = 'lg', disabled, onSet }: BigSliderProps) {
  const el = useRef<HTMLDivElement>(null)
  const nameEl = useRef<HTMLSpanElement>(null)
  const valueEl = useRef<HTMLSpanElement>(null)
  const grip = useRef<HTMLSpanElement>(null)
  const start = useRef<{ x: number; moved: boolean } | null>(null)
  const [dragging, setDragging] = useState(false)
  const { shown, active, change, cancel } = useLive(value, onSet, live ? 220 : null)
  const span = max - min || 1
  const snap = (v: number) => Math.round(Math.min(max, Math.max(min, min + Math.round((v - min) / step) * step)) * 1000) / 1000
  const at = (x: number) => {
    const r = el.current!.getBoundingClientRect()
    return snap(min + Math.min(1, Math.max(0, (x - r.left) / r.width)) * span)
  }
  const p = Math.min(1, Math.max(0, (shown - min) / span))
  const words = !active && text !== undefined ? text : format ? format(shown) : t('{percent}%', { percent: Math.round(shown) })
  // The grip steps aside where the end of the filled part runs through the name or the value
  useLayoutEffect(() => {
    const [bar, name, val, g] = [el.current, nameEl.current, valueEl.current, grip.current]
    if (!bar || !name || !val || !g) return
    const x = bar.clientWidth * p
    g.style.opacity = x > name.offsetLeft + name.offsetWidth + 20 && x < val.offsetLeft - 2 ? '' : '0'
  })
  const row = (top: boolean) => (
    <span className="absolute inset-0 flex items-center gap-2.5 px-4">
      {Icon && <Icon size={size === 'lg' ? 21 : size === 'md' ? 18 : 16} strokeWidth={2.2} className="shrink-0" />}
      <span ref={top ? nameEl : undefined} className="min-w-0 truncate text-[13px] font-semibold">
        {label}
      </span>
      <span ref={top ? valueEl : undefined} className={`ml-auto shrink-0 font-semibold tabular-nums ${size === 'lg' ? 'text-[17px]' : size === 'md' ? 'text-[15px]' : 'text-[13px]'}`}>
        {words}
      </span>
    </span>
  )
  const end = (e: React.PointerEvent) => {
    if (!start.current) return
    start.current = null
    setDragging(false)
    change(at(e.clientX), true)
  }
  const bar = (
    <div
      ref={el}
      id={id}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={shown}
      aria-valuetext={words}
      aria-disabled={disabled}
      data-dragging={dragging ? '1' : undefined}
      className={`relative w-full touch-pan-y select-none overflow-hidden bg-surface-2 text-ink ${HEIGHT[size]} ${disabled ? 'opacity-50' : 'cursor-pointer'}`}
      onPointerDown={(e) => {
        if (disabled || e.button > 0) return
        // A finger may be about to scroll the card: it counts once it moves sideways or lifts (a tap)
        const mouse = e.pointerType === 'mouse'
        start.current = { x: e.clientX, moved: mouse }
        if (!mouse) return
        e.currentTarget.setPointerCapture(e.pointerId)
        setDragging(true)
        change(at(e.clientX), false)
      }}
      onPointerMove={(e) => {
        const s = start.current
        if (!s) return
        if (!s.moved) {
          if (Math.abs(e.clientX - s.x) < 6) return
          s.moved = true
          e.currentTarget.setPointerCapture(e.pointerId)
          setDragging(true)
        }
        change(at(e.clientX), false)
      }}
      onPointerUp={end}
      onPointerCancel={() => {
        start.current = null
        setDragging(false)
        cancel()
      }}
      onKeyDown={(e) => {
        const big = Math.max(step, span / 10)
        const d = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step, PageUp: big, PageDown: -big }[e.key]
        const to = d !== undefined ? shown + (Math.abs(d) < span / 100 ? Math.sign(d) * (span / 100) : d) : e.key === 'Home' ? min : e.key === 'End' ? max : null
        if (to == null || disabled) return
        e.preventDefault()
        e.stopPropagation() // arrow keys must not move the camera
        change(snap(to), true)
      }}
    >
      {track ? (
        <>
          <span className="absolute inset-0" style={{ background: track }} />
          {/* Without a value of its own (a light showing a color) there is no knob */}
          {words && <span className="absolute inset-y-1.5 w-3 -translate-x-1/2 rounded-full bg-white shadow-[0_0_0_2px_rgb(0_0_0/0.18),0_2px_8px_rgb(0_0_0/0.3)]" style={{ left: `calc(12px + (100% - 24px) * ${p})` }} />}
        </>
      ) : (
        <>
          {row(false)}
          <span className="fill-slide absolute inset-0" style={{ background: color, color: ink, clipPath: `inset(0 ${(1 - p) * 100}% 0 0 round ${CORNER[size]}px)` }}>
            {row(true)}
            <span ref={grip} className="absolute inset-y-[30%] w-1 -translate-x-3 rounded-full bg-current opacity-45 transition-opacity" style={{ left: `${p * 100}%` }} />
          </span>
        </>
      )}
    </div>
  )
  if (!track) return bar
  return (
    <div className="grid gap-1.5">
      <p className="flex justify-between gap-3 px-1 text-[13px] font-semibold" aria-hidden>
        <span className="truncate text-ink-2">{label}</span>
        <span className="tabular-nums">{words}</span>
      </p>
      {bar}
    </div>
  )
}
