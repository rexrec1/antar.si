import { Lightbulb, LightbulbOff } from 'lucide-react'
import { switchLights } from '@/ha/actions'
import { isActive, isUnavailable, num, supportsBrightness } from '@/ha/derive'
import type { HassEntity } from '@/ha/types'
import { t, tn } from '@/i18n'
import { moodSteps, moodsFor } from '@/model/moods'
import { BigSlider } from './BigSlider'
import { tick } from './haptics'
import { lightsFill } from './tints'
import { useWheelScrollX } from './useWheelScrollX'

/*
 * All lights of a room at once: on and off, one brightness for all of them, and moods (model/moods.ts).
 */

const levelOf = (e: HassEntity) => (isActive(e) ? ((num(e.attributes.brightness) ?? 255) / 255) * 100 : 0)

export function RoomLights({ lights }: { lights: HassEntity[] }) {
  const row = useWheelScrollX<HTMLDivElement>()
  const alive = lights.filter((e) => !isUnavailable(e))
  if (!alive.length) return null
  const lit = alive.filter(isActive)
  const on = lit.length > 0
  const dimmable = alive.filter(supportsBrightness)
  const dimmed = dimmable.filter(isActive)
  const level = dimmed.length ? dimmed.reduce((a, e) => a + levelOf(e), 0) / dimmed.length : on ? 100 : 0
  const { fill, ink } = lightsFill(lit)
  const ids = (es: HassEntity[]) => es.map((e) => e.entity_id)
  const set = (v: number) => {
    if (v < 1) return switchLights(ids(alive), false)
    // The lit ones follow the slider; in a dark room all of them come on
    switchLights(ids(dimmed.length ? dimmed : dimmable), true, { brightness_pct: Math.round(v) })
  }
  return (
    <div className="grid gap-2.5" data-room-lights>
      <div className="flex gap-2">
        <button
          type="button"
          aria-pressed={on}
          aria-label={on ? t('Turn off all lights') : t('Turn on all lights')}
          title={on ? t('Turn off all lights') : t('Turn on all lights')}
          onClick={() => {
            tick()
            switchLights(ids(on ? lit : alive), !on)
          }}
          className={`grid size-16 shrink-0 touch-manipulation place-items-center rounded-[20px] transition-colors ${on ? '' : 'bg-surface-2 text-ink-2 hover:text-ink'}`}
          style={on ? { background: fill, color: ink } : undefined}
        >
          {on ? <Lightbulb size={24} strokeWidth={2.1} /> : <LightbulbOff size={24} strokeWidth={2.1} />}
        </button>
        {dimmable.length > 0 ? (
          <BigSlider
            label={t('Lights')}
            value={level}
            color={fill}
            ink={ink}
            text={on ? undefined : t('Off')}
            onSet={set}
          />
        ) : (
          <span className="flex min-w-0 flex-1 items-center rounded-[20px] bg-surface-2 px-4 text-[14px] font-semibold text-ink-2">
            <span className="truncate">{on ? tn(lit.length, '{count} light on', '{count} lights on') : t('Lights off')}</span>
          </span>
        )}
      </div>
      {dimmable.length > 0 && (
        <div ref={row} data-wheel-row="moods" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none]">
          {moodsFor(alive).map((m) => (
            <button
              key={m.id}
              type="button"
              data-mood={m.id}
              onClick={() => {
                tick()
                for (const s of moodSteps(m, alive)) switchLights(s.ids, s.on, s.data)
              }}
              className="grid w-[72px] shrink-0 touch-manipulation gap-1 text-center"
            >
              <span className="h-12 rounded-[14px] ring-1 ring-black/5 transition-transform active:scale-95" style={{ background: m.look }} />
              <span className="truncate text-[11.5px] font-medium text-ink-2">{t(m.label)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
