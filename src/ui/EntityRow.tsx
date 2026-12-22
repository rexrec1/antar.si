import { ArrowDown, ArrowUp, Lock, LockOpen, Minus, Pause, Play, Plus, Power, Square, Sun, type LucideIcon } from 'lucide-react'
import { createElement, type CSSProperties, type ReactNode } from 'react'
import { canToggle, coverCommand, MOMENTARY, mediaPlayPause, setBrightness, setTemperature, toggle } from '@/ha/actions'
import { domainOf, friendlyName, isActive, isReading, isUnavailable, num, roleLabel, stateLabel, supportsBrightness } from '@/ha/derive'
import { needsHold } from '@/ha/guard'
import { isSettable } from '@/ha/helpers'
import type { HassEntity } from '@/ha/types'
import { t, tc } from '@/i18n'
import type { Item, ItemKind } from '@/model/types'
import { alarmTone } from './AlarmControl'
import { BigSlider } from './BigSlider'
import { domainIcon } from './domainIcons'
import { tick } from './haptics'
import { HoldButton } from './HoldButton'
import { Switch } from './Switch'
import { inkOn, lightFill, tintIn } from './tints'
import { fmt } from './useHome'
import { lastRun, RowSlider, RowValue, RunButton, wantsSlider } from './Values'

/*
 * A device, a helper or an automation as a row: icon, name, state, and at the end what it is used with (a switch, minus and
 * plus, up and down, a time...); brightness and numbers get a slider below. The rows of the Dashboard, the helpers of a room,
 * the favorites of the overview and what the search finds.
 */

const round = 'grid size-10 shrink-0 touch-manipulation place-items-center rounded-full bg-surface-2 text-ink-2 transition-colors hover:text-ink pointer-coarse:size-11'
const word = 'flex h-10 shrink-0 touch-manipulation items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold pointer-coarse:h-11'

/** What a stray touch must not do (ha/guard.ts): a small held button at the end of the row */
const Hold = ({ label, Icon, tint, onHold }: { label: string; Icon: LucideIcon; tint: string; onHold: () => void }) => (
  <span className="w-fit max-w-44 shrink-0">
    <HoldButton label={label} Icon={Icon} tint={tint} onHold={onHold} className="h-10 rounded-full !px-3.5 !text-[13px] pointer-coarse:h-11" />
  </span>
)

/** Control at the end of a row, by entity domain. */
export function RowControl({ e, tint, kind }: { e: HassEntity; tint: string; kind?: ItemKind }) {
  const d = domainOf(e.entity_id)
  const on = isActive(e)
  const run = () => {
    tick()
    void toggle(e)
  }
  // A value nobody has set yet is unknown, and can be set
  if (isSettable(e) && e.state !== 'unavailable') return <RowValue e={e} />
  if (isUnavailable(e)) return <span className="text-[12.5px] text-ink-3">{t('Unavailable')}</span>
  if (d === 'climate') {
    const target = num(e.attributes.temperature)
    const step = num(e.attributes.target_temp_step) ?? 0.5
    return (
      <div className="flex items-center gap-1">
        {target != null && (
          <>
            <button type="button" className={round} aria-label={t('Lower target')} onClick={() => (tick(), setTemperature(e, target - step))}>
              <Minus size={17} />
            </button>
            <span className="w-12 text-center text-[15px] font-semibold tabular-nums">{fmt(target)}°</span>
            <button type="button" className={round} aria-label={t('Raise target')} onClick={() => (tick(), setTemperature(e, target + step))}>
              <Plus size={17} />
            </button>
          </>
        )}
        <span className="ml-1.5 flex">
          <Switch on={on} tint={tint} onChange={run} label={t('Turn climate on or off')} />
        </span>
      </div>
    )
  }
  if (d === 'cover') {
    if (needsHold(e, kind)) return <Hold label={t('Hold to open')} Icon={ArrowUp} tint="var(--cover)" onHold={() => coverCommand(e, 'open_cover')} />
    return (
      <div className="flex items-center gap-1">
        <button type="button" className={round} aria-label={tc('action', 'Open')} onClick={() => (tick(), coverCommand(e, 'open_cover'))}>
          <ArrowUp size={17} />
        </button>
        <button type="button" className={round} aria-label={t('Stop')} onClick={() => (tick(), coverCommand(e, 'stop_cover'))}>
          <Square size={13} />
        </button>
        <button type="button" className={round} aria-label={t('Close')} onClick={() => (tick(), coverCommand(e, 'close_cover'))}>
          <ArrowDown size={17} />
        </button>
      </div>
    )
  }
  if (d === 'lock') {
    if (needsHold(e)) return <Hold label={t('Hold to unlock')} Icon={LockOpen} tint="var(--miss)" onHold={() => void toggle(e)} />
    return (
      <button type="button" onClick={run} className={`${word} bg-ok-50 text-ok`}>
        <Lock size={15} />
        {tc('action', 'Lock')}
      </button>
    )
  }
  if (d === 'media_player') {
    return (
      <div className="flex items-center gap-2.5">
        {on && (
          <button type="button" className={round} aria-label={e.state === 'playing' ? t('Pause') : t('Play')} onClick={() => (tick(), mediaPlayPause(e))}>
            {e.state === 'playing' ? <Pause size={17} /> : <Play size={17} />}
          </button>
        )}
        <Switch on={on} tint={tint} onChange={run} label={t('Turn on or off')} />
      </div>
    )
  }
  if (d === 'automation') {
    return (
      <div className="flex items-center gap-3">
        <RunButton e={e} />
        <Switch on={on} tint={tint} onChange={run} label={t('Turn on or off')} />
      </div>
    )
  }
  if (MOMENTARY.includes(d)) {
    if (needsHold(e, kind)) return <Hold label={t('Hold to open')} Icon={Power} tint={tint} onHold={() => void toggle(e)} />
    return <RunButton e={e} />
  }
  if (d === 'vacuum' || d === 'lawn_mower') {
    return (
      <button type="button" onClick={run} className={`${word} bg-surface-2 text-ink hover:bg-brand hover:text-on-brand`}>
        {on ? t('To dock') : t('Start')}
      </button>
    )
  }
  // Its modes and the code are in its card and in the Security card
  if (d === 'alarm_control_panel') return <span className={`max-w-40 truncate rounded-full px-3 py-1.5 text-[13px] font-semibold ${alarmTone(e.state)}`}>{stateLabel(e)}</span>
  if (canToggle(e)) {
    if (needsHold(e, kind)) return <Hold label={d === 'siren' ? t('Hold to turn on') : t('Hold to open')} Icon={Power} tint={tint} onHold={() => void toggle(e)} />
    return <Switch on={on} tint={tint} onChange={run} label={t('Turn on or off')} />
  }
  // Until when a schedule is on stands under its name
  return <span className="max-w-32 truncate text-right text-[15px] font-semibold tabular-nums">{d === 'schedule' ? (on ? t('On') : t('Off')) : stateLabel(e)}</span>
}

/** Line under the name: the state, or what kind of value it is when the state stands at the end of the row */
function subtitle(e: HassEntity) {
  const d = domainOf(e.entity_id)
  if ((d === 'automation' || MOMENTARY.includes(d)) && !isUnavailable(e) && !(d === 'script' && isActive(e))) return lastRun(e)
  return d !== 'schedule' && (isReading(e) || isSettable(e) || d === 'alarm_control_panel') ? roleLabel(e) : stateLabel(e)
}

interface EntityRowProps {
  e: HassEntity
  /** The item of the plan it is bound to: its name, color and rules */
  item?: Item
  name?: string
  /** Behind the state: the room, where the row stands for itself (the search) */
  note?: string
  Icon?: LucideIcon
  onOpen?: () => void
  /** Whether a press on the name opens something below the row (the search) */
  open?: boolean
  /** Shown at the end instead of the control (arranging the Dashboard) */
  tools?: ReactNode
  faded?: boolean
  /** Below the row */
  children?: ReactNode
}

export function EntityRow({ e, item, name = friendlyName(e), note, Icon = domainIcon(e), onOpen, open, tools, faded, children, ...data }: EntityRowProps & Record<`data-${string}`, string | undefined>) {
  const on = isActive(e) && !isReading(e)
  const light = domainOf(e.entity_id) === 'light' && on && supportsBrightness(e)
  const tint = tintIn(item, e)
  return (
    <div className={`grid grid-cols-1 gap-1 rounded-2xl p-1 ${faded ? 'opacity-50' : ''}`} data-entity-row={e.entity_id} {...data}>
      {/* The name keeps its room: where a wide control does not fit beside it, the control goes below */}
      <div className="flex min-h-12 flex-wrap items-center justify-end gap-x-2.5 gap-y-1">
        <button type="button" onClick={onOpen} disabled={!onOpen || Boolean(tools)} aria-expanded={open} className="flex min-w-36 flex-1 touch-manipulation items-center gap-3 text-left disabled:cursor-default">
          <span className={`grid size-10 shrink-0 place-items-center rounded-full ${on ? 'tinted' : 'bg-surface-2 text-ink-3'}`} style={{ '--tint': tint } as CSSProperties}>
            {createElement(Icon, { size: 18, strokeWidth: 2.1 })}
          </span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-[13.5px] font-semibold text-ink">{name}</span>
            <span className="block truncate text-[12.5px] text-ink-3">{[subtitle(e), note].filter(Boolean).join(' · ')}</span>
          </span>
        </button>
        {tools || <RowControl e={e} tint={tint} kind={item?.kind} />}
      </div>
      {light && !tools && (
        <BigSlider
          size="sm"
          label={t('Brightness')}
          Icon={Sun}
          value={((num(e.attributes.brightness) ?? 255) / 255) * 100}
          min={1}
          color={lightFill(e)}
          ink={inkOn(lightFill(e))}
          onSet={(v) => void setBrightness(e, v)}
        />
      )}
      {wantsSlider(e) && !tools && <RowSlider e={e} />}
      {children}
    </div>
  )
}
