import { Palette, Power, Sparkles, Sun, SunMedium } from 'lucide-react'
import { useState } from 'react'
import { setEffect, setKelvin, setLightLevel, setRgb, toggle } from '@/ha/actions'
import { isActive, isUnavailable, kelvinToHex, num, supportsBrightness, supportsColor, supportsColorTemp } from '@/ha/derive'
import type { HassEntity } from '@/ha/types'
import { t } from '@/i18n'
import { BigSlider } from './BigSlider'
import { ColorWheel, hueSat, rgbOf, type Rgb } from './ColorWheel'
import { tick } from './haptics'
import { Segments } from './Segments'
import { inkOn, lightFill } from './tints'
import { useLive } from './useLive'

/*
 * Light: a brightness bar in the light's own color (down to nothing: off), and as far as the light can: white from candle
 * to daylight, any color on the wheel, its own effects. Changes go to the light while the finger moves.
 */

/** Whites with a name; the light's range decides which of them show */
const WHITES: [string, number][] = [
  [t('Candlelight'), 2200],
  [t('Warm'), 2700],
  [t('Neutral'), 4000],
  [t('Cold'), 6000],
]
const COLORS: [string, Rgb][] = [
  [t('Red'), [255, 60, 45]],
  [t('Orange'), [255, 135, 40]],
  [t('Yellow'), [255, 214, 70]],
  [t('Green'), [70, 225, 110]],
  [t('Turquoise'), [40, 220, 215]],
  [t('Blue'), [60, 120, 255]],
  [t('Purple'), [150, 85, 255]],
  [t('Pink'), [255, 90, 180]],
]

const listOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
/** Effects that mean "no effect" */
const PLAIN = /^(none|off|solid|no effect)$/i

/** The light's running effect, if any */
export function effectOf(e?: HassEntity) {
  const fx = e?.attributes.effect
  return typeof fx === 'string' && fx && !PLAIN.test(fx) ? fx : null
}

/** White range of the light (kelvin); older integrations tell it in mireds */
function whites(e: HassEntity): [number, number] {
  const mired = (v: unknown) => {
    const m = num(v)
    return m ? 1e6 / m : null
  }
  const min = num(e.attributes.min_color_temp_kelvin) ?? mired(e.attributes.max_mireds) ?? 2000
  const max = num(e.attributes.max_color_temp_kelvin) ?? mired(e.attributes.min_mireds) ?? 6500
  return max > min ? [min, max] : [2000, 6500]
}

const track = ([min, max]: [number, number]) => `linear-gradient(90deg, ${[0, 0.25, 0.5, 0.75, 1].map((k) => kelvinToHex(min + (max - min) * k)).join(', ')})`

export function LightPower({ e, on }: { e: HassEntity; on: boolean }) {
  const fill = on ? lightFill(e) : undefined
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={on ? t('Turn off') : t('Turn on')}
      title={on ? t('Turn off') : t('Turn on')}
      disabled={isUnavailable(e)}
      onClick={() => {
        tick()
        void toggle(e)
      }}
      className={`grid size-16 shrink-0 touch-manipulation place-items-center rounded-[20px] transition-colors disabled:opacity-50 ${on ? '' : 'bg-surface-2 text-ink-2 hover:text-ink'}`}
      style={fill ? { background: fill, color: inkOn(fill) } : undefined}
    >
      <Power size={23} strokeWidth={2.3} />
    </button>
  )
}

export function LightControl({ e }: { e: HassEntity }) {
  const on = isActive(e)
  const dead = isUnavailable(e)
  const white = supportsColorTemp(e)
  const color = supportsColor(e)
  const effects = listOf(e.attributes.effect_list)
  const effect = effectOf(e)
  const colored = color && e.attributes.color_mode !== 'color_temp' && Array.isArray(e.attributes.rgb_color)
  const tabs = [white && 'white', color && 'color', effects.length > 0 && 'effects'].filter((x): x is 'white' | 'color' | 'effects' => Boolean(x))
  const [picked, setPicked] = useState<'white' | 'color' | 'effects' | null>(null)
  const tab = picked && tabs.includes(picked) ? picked : effect && effects.length ? 'effects' : colored ? 'color' : tabs[0]
  const pct = on ? ((num(e.attributes.brightness) ?? 255) / 255) * 100 : 0
  const fill = lightFill(e)
  const [min, max] = whites(e)
  const kelvin = num(e.attributes.color_temp_kelvin)
  const rgb = (Array.isArray(e.attributes.rgb_color) ? (e.attributes.rgb_color as unknown[]).slice(0, 3).map(Number) : [255, 214, 170]) as Rgb
  const [h, s] = hueSat(rgb)
  const wheel = useLive<Rgb>(rgbOf(h, colored ? s : 0.25), (c) => void setRgb(e, c))

  return (
    <div className="grid gap-3">
      {supportsBrightness(e) ? (
        <div className="flex gap-2">
          <LightPower e={e} on={on} />
          <BigSlider
            id={`light-level-${e.entity_id}`}
            label={t('Brightness')}
            Icon={SunMedium}
            value={pct}
            color={fill}
            ink={inkOn(fill)}
            text={dead ? '-' : on ? undefined : t('Off')}
            disabled={dead}
            onSet={(v) => void setLightLevel(e, v)}
          />
        </div>
      ) : (
        <button
          type="button"
          aria-pressed={on}
          disabled={dead}
          onClick={() => {
            tick()
            void toggle(e)
          }}
          className={`flex h-16 touch-manipulation items-center justify-center gap-2.5 rounded-[20px] px-4 text-[15px] font-semibold transition-colors disabled:opacity-50 ${on ? '' : 'bg-surface-2 hover:text-ink'}`}
          style={on ? { background: fill, color: inkOn(fill) } : undefined}
        >
          <Power size={20} strokeWidth={2.3} />
          {on ? t('Turn off') : t('Turn on')}
        </button>
      )}

      {tabs.length > 1 && (
        <Segments
          label={t('Kind of light')}
          value={tab}
          onPick={setPicked}
          options={[
            ['white', t('White'), Sun],
            ['color', t('Color'), Palette],
            ['effects', t('Effects'), Sparkles],
          ].filter(([k]) => tabs.includes(k as 'white')) as [typeof tab, string, typeof Sun][]}
        />
      )}

      {tab === 'white' && (
        <div className="grid gap-2">
          <BigSlider
            size="md"
            label={t('Color temperature')}
            value={Math.min(max, Math.max(min, kelvin ?? 2700))}
            min={min}
            max={max}
            step={50}
            track={track([min, max])}
            format={(v) => `${Math.round(v)} K`}
            text={kelvin && !colored ? undefined : ''}
            disabled={dead}
            onSet={(v) => void setKelvin(e, v)}
          />
          <div className="flex gap-2">
            {WHITES.filter(([, k]) => k >= min - 150 && k <= max + 150).map(([label, k]) => (
              <button
                key={k}
                type="button"
                disabled={dead}
                aria-pressed={!colored && kelvin != null && Math.abs(kelvin - k) < 60}
                onClick={() => {
                  tick()
                  void setKelvin(e, Math.min(max, Math.max(min, k)))
                }}
                className="group grid min-w-0 flex-1 touch-manipulation gap-1 text-center"
              >
                <span className="h-11 rounded-[14px] ring-1 ring-black/10 transition-transform group-active:scale-95 group-aria-pressed:ring-[2.5px] group-aria-pressed:ring-ink" style={{ background: kelvinToHex(k) }} />
                <span className="truncate text-[12px] font-medium text-ink-2 group-aria-pressed:font-semibold group-aria-pressed:text-ink">{label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === 'color' && (
        <div className="grid gap-3">
          <ColorWheel value={wheel.shown} disabled={dead} onChange={wheel.change} />
          <div className="grid grid-cols-8 gap-1">
            {COLORS.map(([label, c]) => (
              <button key={label} type="button" disabled={dead} title={label} aria-label={label} data-light-color={c.join()} onClick={() => (tick(), wheel.change(c, true))} className="grid h-11 touch-manipulation place-items-center">
                <span className="size-8 rounded-full ring-1 ring-black/10 transition-transform hover:scale-110" style={{ background: `rgb(${c.join(' ')})` }} />
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === 'effects' && (
        <div className="grid max-h-64 grid-cols-2 gap-1.5 overflow-y-auto">
          {effects.map((fx) => {
            const active = effect === fx || (!effect && PLAIN.test(fx))
            return (
              <button
                key={fx}
                type="button"
                disabled={dead}
                aria-pressed={active}
                data-light-effect={fx}
                onClick={() => {
                  tick()
                  void setEffect(e, fx)
                }}
                className={`flex h-11 min-w-0 touch-manipulation items-center gap-2 rounded-xl px-3 text-[13px] font-semibold transition-colors ${active ? 'bg-ink text-surface' : 'bg-surface-2 text-ink-2 hover:text-ink'}`}
              >
                <Sparkles size={14} className="shrink-0" />
                <span className="truncate">{fx}</span>
              </button>
            )
          })}
        </div>
      )}
      {on && effect && tab !== 'effects' && <p className="text-[12px] text-ink-3">{t('Running effect: {effect}', { effect })}</p>}
    </div>
  )
}
