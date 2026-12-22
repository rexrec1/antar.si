import { Droplets, Gauge, Play, Power, Siren, Thermometer } from 'lucide-react'
import {
  canToggle,
  MOMENTARY,
  selectOption,
  setHumidifierMode,
  setHumidity,
  setNumber,
  setValvePosition,
  setWaterMode,
  setWaterTemp,
  toggle,
} from '@/ha/actions'
import { domainOf, isActive, isReading, isUnavailable, num, stateLabel } from '@/ha/derive'
import { needsHold } from '@/ha/guard'
import type { HassEntity } from '@/ha/types'
import { wordOf } from '@/ha/words'
import { formatNumber, t } from '@/i18n'
import type { Item } from '@/model/types'
import { Agenda, TodoList } from './Agenda'
import { AlarmControl } from './AlarmControl'
import { BigSlider } from './BigSlider'
import { CameraPreview } from './CameraPreview'
import { ClimateControl } from './ClimateControl'
import { CoverControl } from './CoverControl'
import { Choices, FanControl, LockControl, PowerTile, RobotControl } from './DeviceControls'
import { tick } from './haptics'
import { hasHistory, HistoryChart } from './HistoryChart'
import { HoldButton } from './HoldButton'
import { LightControl } from './LightControl'
import { MediaControl } from './MediaControl'
import { Segments } from './Segments'
import { TimerControl } from './Timers'
import { onTint, tintIn } from './tints'

/*
 * Controls by entity domain, in finger size (the home hangs on a wall as a tablet). Lights, covers, players, locks, fans
 * and robots have a component of their own; the rest is here. All of them go to the active source: demo or a real HA.
 */

/** Wide on / off button (plugs, sirens, automations) and "Run" (scenes, scripts, buttons) */
export function PowerButton({ e, item }: { e: HassEntity; item?: Item }) {
  if (!canToggle(e)) return null
  const on = isActive(e)
  const runs = MOMENTARY.includes(domainOf(e.entity_id))
  const verb = runs ? t('Run') : on ? t('Turn off') : t('Turn on')
  const tint = tintIn(item, e)
  if (needsHold(e, item?.kind)) return domainOf(e.entity_id) === 'siren' ? <HoldButton label={t('Hold to turn on')} Icon={Siren} tint={tint} onHold={() => void toggle(e)} /> : <HoldButton label={t('Hold to open')} Icon={Power} tint={tint} onHold={() => void toggle(e)} />
  return (
    <button
      type="button"
      aria-pressed={runs ? undefined : on}
      disabled={isUnavailable(e) && !runs}
      onClick={() => {
        tick()
        void toggle(e)
      }}
      className={`flex h-16 touch-manipulation items-center justify-center gap-2.5 rounded-[20px] px-4 text-[15px] font-semibold transition-colors disabled:opacity-50 ${on || runs ? '' : 'bg-surface-2 text-ink'}`}
      style={runs ? { background: 'var(--brand)', color: 'var(--on-brand)' } : on ? { background: tint, color: onTint(tint) } : undefined}
    >
      {runs ? <Play size={20} strokeWidth={2.3} /> : <Power size={20} strokeWidth={2.3} />}
      {verb}
    </button>
  )
}

/** item: the thing it belongs to, when known (a plug bound to a desk lamp is a light) */
export function EntityControls({ e, item }: { e: HassEntity; item?: Item }) {
  const d = domainOf(e.entity_id)
  const on = isActive(e)
  const dead = isUnavailable(e)

  if (['number', 'input_number', 'select', 'input_select'].includes(d)) return <ValueControl e={e} />
  switch (d) {
    case 'camera':
      return <CameraPreview e={e} live />
    case 'light':
      return <LightControl e={e} />
    case 'climate':
      return <ClimateControl e={e} />
    case 'cover':
      return <CoverControl e={e} item={item} />
    case 'media_player':
      return <MediaControl e={e} />
    case 'lock':
      return <LockControl e={e} />
    case 'fan':
      return <FanControl e={e} />
    case 'vacuum':
    case 'lawn_mower':
      return <RobotControl e={e} />
    case 'alarm_control_panel':
      return <AlarmControl e={e} />
    case 'timer':
      return <TimerControl e={e} />
    case 'todo':
      return <TodoList e={e} />
    case 'calendar':
      return <Agenda calendar={e.entity_id} />
  }
  // A sensor: its value, and how it got there
  if (isReading(e)) {
    return (
      <div className="grid gap-3">
        <p className="rounded-[20px] bg-surface-2 px-4 py-3.5 text-[24px] font-semibold tabular-nums">{stateLabel(e)}</p>
        {hasHistory(e) && <HistoryChart e={e} />}
      </div>
    )
  }

  if (d === 'humidifier') {
    return (
      <div className="grid gap-3">
        <div className="flex gap-2">
          <PowerTile e={e} tint="var(--air)" />
          {num(e.attributes.humidity) != null ? (
            <BigSlider
              label={t('Target humidity')}
              Icon={Droplets}
              color="var(--air)"
              ink="#fff"
              live={false}
              disabled={dead}
              value={num(e.attributes.humidity) ?? 50}
              min={num(e.attributes.min_humidity) ?? 30}
              max={num(e.attributes.max_humidity) ?? 80}
              onSet={(v) => void setHumidity(e, v)}
            />
          ) : (
            <span className="flex min-w-0 flex-1 items-center rounded-[20px] bg-surface-2 px-4 text-[15px] font-semibold text-ink-2">{stateLabel(e)}</span>
          )}
        </div>
        {num(e.attributes.current_humidity) != null && <p className="px-1 text-[12.5px] text-ink-2">{t('Now {percent}% in the room', { percent: num(e.attributes.current_humidity) ?? 0 })}</p>}
        <Choices label={t('Mode')} items={listOf(e.attributes.available_modes).map((m) => [m, wordOf(e, m, 'mode')])} value={typeof e.attributes.mode === 'string' ? e.attributes.mode : undefined} onPick={(m) => void setHumidifierMode(e, m)} disabled={dead} />
      </div>
    )
  }

  // Tank heater, boiler hot water: target temperature and operation mode
  if (d === 'water_heater') {
    return (
      <div className="grid gap-3">
        {num(e.attributes.temperature) != null && (
          <BigSlider
            label={t('Water temperature')}
            Icon={Thermometer}
            color="var(--heat)"
            ink="#fff"
            live={false}
            disabled={dead}
            value={num(e.attributes.temperature) ?? 50}
            min={num(e.attributes.min_temp) ?? 30}
            max={num(e.attributes.max_temp) ?? 75}
            format={(v) => `${formatNumber(v, 0)}°`}
            onSet={(v) => void setWaterTemp(e, v)}
          />
        )}
        {num(e.attributes.current_temperature) != null && <p className="px-1 text-[12.5px] text-ink-2">{t('Now {temperature}', { temperature: `${formatNumber(num(e.attributes.current_temperature), 0)}°` })}</p>}
        <Choices label={t('Mode')} items={listOf(e.attributes.operation_list).map((m) => [m, stateLabel({ ...e, state: m })])} value={e.state} onPick={(m) => void setWaterMode(e, m)} disabled={dead} />
        {!listOf(e.attributes.operation_list).length && <PowerButton e={e} item={item} />}
      </div>
    )
  }

  // Irrigation, water and gas valves: open, close, position
  if (d === 'valve') {
    return (
      <div className="grid gap-3">
        <PowerButton e={e} item={item} />
        {num(e.attributes.current_position) != null && !needsHold(e) && (
          <BigSlider label={t('Position')} Icon={Gauge} color="var(--cool)" ink="#fff" live={false} disabled={dead} value={on ? (num(e.attributes.current_position) ?? 0) : 0} onSet={(v) => void setValvePosition(e, v)} />
        )}
      </div>
    )
  }

  return <PowerButton e={e} item={item} />
}

/** List of strings in an HA attribute (preset_modes, source_list, operation_list...). */
const listOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/** Number and select entities (number, input_number, select, input_select): a slider, or the choices */
export function ValueControl({ e }: { e: HassEntity }) {
  const d = domainOf(e.entity_id)
  const dead = isUnavailable(e)
  if (d === 'number' || d === 'input_number') {
    const min = num(e.attributes.min) ?? 0
    const max = num(e.attributes.max) ?? 100
    const step = num(e.attributes.step) ?? 1
    const unit = typeof e.attributes.unit_of_measurement === 'string' ? e.attributes.unit_of_measurement : ''
    const digits = step >= 1 ? 0 : step >= 0.1 ? 1 : 2
    return <BigSlider label={t('Value')} live={false} disabled={dead} value={num(e.state) ?? min} min={min} max={max} step={step} format={(v) => [formatNumber(v, digits), unit].filter(Boolean).join(' ')} onSet={(v) => void setNumber(e, v)} />
  }
  if (d === 'select' || d === 'input_select') {
    const options = listOf(e.attributes.options)
    const named = options.map((o): [string, string] => [o, wordOf(e, o)])
    if (options.length && options.length <= 3 && named.every(([, name]) => name.length <= 14)) return <Segments label={t('Value')} value={e.state} options={named} onPick={(o) => void selectOption(e, o)} />
    return <Choices items={named} value={e.state} onPick={(o) => void selectOption(e, o)} disabled={dead} />
  }
  return null
}
