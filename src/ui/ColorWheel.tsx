import { useRef } from 'react'
import { t } from '@/i18n'

/*
 * Color wheel: the hue goes around, the saturation outward (white in the middle), like on a color light's own app. Drag
 * anywhere on it; the knob shows the color. The color is an [r, g, b] of full brightness: how bright the light is has its
 * own slider.
 */

export type Rgb = [number, number, number]

/** Hue (0-360) and saturation (0-1) of a color */
export function hueSat([r, g, b]: Rgb): [number, number] {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  if (!d) return [0, 0]
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [(h * 60 + 360) % 360, d / max]
}

/** The color of full brightness with this hue and saturation */
export function rgbOf(h: number, s: number): Rgb {
  const f = (n: number) => {
    const k = (n + h / 60) % 6
    return Math.round(255 * (1 - s * Math.max(0, Math.min(k, 4 - k, 1))))
  }
  return [f(5), f(3), f(1)]
}

const css = (c: Rgb) => `rgb(${c.join(' ')})`

export function ColorWheel({ value, disabled, onChange }: { value: Rgb; disabled?: boolean; onChange: (c: Rgb, final: boolean) => void }) {
  const el = useRef<HTMLDivElement>(null)
  const down = useRef(false)
  const [h, s] = hueSat(value)
  const at = (x: number, y: number): Rgb => {
    const r = el.current!.getBoundingClientRect()
    const dx = (x - r.left) / r.width - 0.5
    const dy = (y - r.top) / r.height - 0.5
    return rgbOf(((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360, Math.min(1, Math.hypot(dx, dy) / 0.47))
  }
  const a = (h * Math.PI) / 180
  return (
    <div
      ref={el}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={t('Color')}
      aria-valuemin={0}
      aria-valuemax={360}
      aria-valuenow={Math.round(h)}
      data-color-wheel
      className={`relative mx-auto aspect-square w-full max-w-[232px] touch-none select-none rounded-full ${disabled ? 'opacity-50' : 'cursor-pointer'}`}
      style={{
        background: 'radial-gradient(closest-side, #fff 0%, rgb(255 255 255 / 0) 92%), conic-gradient(from 90deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)',
        boxShadow: 'inset 0 0 0 1px rgb(0 0 0 / 0.08)',
      }}
      onPointerDown={(e) => {
        if (disabled || e.button > 0) return
        down.current = true
        e.currentTarget.setPointerCapture(e.pointerId)
        onChange(at(e.clientX, e.clientY), false)
      }}
      onPointerMove={(e) => down.current && onChange(at(e.clientX, e.clientY), false)}
      onPointerUp={(e) => {
        if (!down.current) return
        down.current = false
        onChange(at(e.clientX, e.clientY), true)
      }}
      onPointerCancel={() => {
        down.current = false
      }}
      onKeyDown={(e) => {
        const turn = { ArrowRight: 6, ArrowLeft: -6 }[e.key]
        const more = { ArrowUp: 0.08, ArrowDown: -0.08 }[e.key]
        if (disabled || (turn === undefined && more === undefined)) return
        e.preventDefault()
        e.stopPropagation() // arrow keys must not move the camera
        onChange(rgbOf((h + (turn ?? 0) + 360) % 360, Math.min(1, Math.max(0, s + (more ?? 0)))), true)
      }}
    >
      <span
        className="pointer-events-none absolute size-9 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-white shadow-[0_2px_10px_rgb(0_0_0/0.4)]"
        style={{ left: `${50 + 47 * s * Math.cos(a)}%`, top: `${50 + 47 * s * Math.sin(a)}%`, background: css(value) }}
      />
    </div>
  )
}
