import { CalendarDays, Check, ChevronDown, Clock3, Minus, Play, Plus, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { countBy, resetCounter, runAutomation, selectOption, setMoment, setNumber, setText, toggle } from '@/ha/actions'
import { domainOf, friendlyName, isActive, isUnavailable, num, relativeTime, stateLabel } from '@/ha/derive'
import { countRange, isSettable, momentOf, rangeOf } from '@/ha/helpers'
import type { HassEntity } from '@/ha/types'
import { wordOf } from '@/ha/words'
import { formatNumber, t } from '@/i18n'
import { BigSlider } from './BigSlider'
import { Choices } from './DeviceControls'
import { tick } from './haptics'
import { Popover } from './Popover'
import { Segments } from './Segments'
import { Switch } from './Switch'
import { useLive } from './useLive'

/*
 * Controls of values set by hand (ha/helpers.ts): a number (a slider, or a field with minus and plus when the range is
 * wide), a choice, a day and time, a text, a counter; and an automation, which is switched on and off or run at once. Large
 * in a card (ValueControl, AutomationControl), small at the end of a row on the Dashboard (RowValue).
 */

type Size = 'lg' | 'sm'

const round = (size: Size) => `grid shrink-0 touch-manipulation place-items-center rounded-full bg-surface-2 text-ink-2 transition-colors hover:text-ink active:bg-line disabled:opacity-40 ${size === 'lg' ? 'size-13' : 'size-10 pointer-coarse:size-11'}`
const field = (size: Size) => `min-w-0 bg-surface-2 text-center font-semibold tabular-nums text-ink outline-none disabled:opacity-50 ${size === 'lg' ? 'h-13 rounded-[17px] px-4 text-[19px]' : 'h-10 rounded-full px-3 text-[14px] pointer-coarse:h-11'}`

/** After this long without another change a day or time goes to Home Assistant: the picker of a tablet has no Enter */
const REST = 1200
/** How long the typed value stays when the device does not answer (ms) */
const KEEP = 4000

/** A field whose text goes out on Enter, when it is left and, with `rest`, a moment after the last change; it shows what was typed until the device answers */
function TypedInput({ value, onSend, label, rest, ...input }: { value: string; onSend: (v: string) => void; label: string; rest?: number } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'onBlur' | 'onKeyDown'>) {
  // The device's value at the time of typing: once it changes, the device has answered
  const [draft, setDraft] = useState<{ text: string; of: string } | null>(null)
  const sent = useRef<string | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const send = useRef(onSend)
  useEffect(() => {
    send.current = onSend
  })
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const shown = draft && draft.of === value ? draft.text : value
  const go = (text: string) => {
    window.clearTimeout(timer.current)
    if (text !== value && text !== sent.current) {
      sent.current = text
      send.current(text)
    }
    timer.current = window.setTimeout(() => {
      sent.current = null
      setDraft(null)
    }, KEEP)
  }
  return (
    <input
      {...input}
      value={shown}
      aria-label={label}
      title={label}
      onChange={(e) => {
        const text = e.target.value
        setDraft({ text, of: value })
        sent.current = null
        window.clearTimeout(timer.current)
        // An emptied day or time is no value: it waits for the rest
        if (rest && text) timer.current = window.setTimeout(() => go(text), rest)
      }}
      onBlur={() => draft && go(shown)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        else if (e.key === 'Escape' && draft) {
          e.stopPropagation()
          window.clearTimeout(timer.current)
          setDraft(null)
        }
      }}
    />
  )
}

/** "21,5" and "21.5 °C" are 21.5 */
const numberIn = (text: string) => {
  const found = /-?\d+(?:[.,]\d+)?/.exec(text.replace(/\s/g, '').replace('\u2212', '-'))
  return found ? Number(found[0].replace(',', '.')) : null
}

/** A number with a wide range: minus, the value as a field, plus */
function NumberField({ e, size }: { e: HassEntity; size: Size }) {
  const { min, max, step, unit, digits } = rangeOf(e)
  const now = num(e.state) ?? min
  const { shown, change } = useLive(now, (v) => void setNumber(e, v), null)
  const clamp = (v: number) => Math.round(Math.min(max, Math.max(min, v)) * 1e6) / 1e6
  const by = (d: number) => {
    tick()
    change(clamp(shown + d * step), true)
  }
  const text = formatNumber(shown, digits)
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <button type="button" data-value-down aria-label={t('Decrease')} disabled={isUnavailable(e) || shown <= min} className={round(size)} onClick={() => by(-1)}>
        <Minus size={18} />
      </button>
      <TypedInput
        key={text}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        data-value-field
        label={friendlyName(e)}
        disabled={isUnavailable(e)}
        value={unit ? `${text} ${unit}` : text}
        onSend={(v) => {
          const n = numberIn(v)
          if (n != null) change(clamp(n), true)
        }}
        className={`${field(size)} ${size === 'lg' ? 'w-full flex-1' : 'w-22 !px-2'}`}
      />
      <button type="button" data-value-up aria-label={t('Increase')} disabled={isUnavailable(e) || shown >= max} className={round(size)} onClick={() => by(1)}>
        <Plus size={18} />
      </button>
    </span>
  )
}

function NumberSlider({ e, size }: { e: HassEntity; size: Size }) {
  const { min, max, step, unit, digits } = rangeOf(e)
  const format = (v: number) => (unit === '%' ? t('{percent}%', { percent: formatNumber(v, digits) }) : [formatNumber(v, digits), unit].filter(Boolean).join(' '))
  return <BigSlider size={size === 'sm' ? 'sm' : 'lg'} label={size === 'sm' ? '' : t('Value')} live={false} disabled={isUnavailable(e)} value={num(e.state) ?? min} min={min} max={max} step={step} format={format} onSet={(v) => void setNumber(e, v)} />
}

const listOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/** A choice at the end of a row: the picked one, a press opens the list */
function ChoicePicker({ e }: { e: HassEntity }) {
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const options = listOf(e.attributes.options)
  return (
    <>
      <button
        ref={anchor}
        type="button"
        data-value-open
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={e.state === 'unavailable'}
        onClick={() => (tick(), setOpen(!open))}
        className="flex h-10 min-w-0 max-w-44 touch-manipulation items-center gap-1.5 rounded-full bg-surface-2 pl-4 pr-3 text-[13px] font-semibold text-ink disabled:opacity-50 pointer-coarse:h-11"
      >
        <span className="truncate">{stateLabel(e)}</span>
        <ChevronDown size={16} className={`shrink-0 text-ink-3 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <Popover anchor={anchor} onClose={() => setOpen(false)} label={friendlyName(e)} width={280}>
          <div role="listbox" aria-label={friendlyName(e)} className="grid gap-0.5">
            {options.map((o) => (
              <button
                key={o}
                type="button"
                role="option"
                aria-selected={o === e.state}
                data-value-choice={o}
                onClick={() => {
                  tick()
                  setOpen(false)
                  if (o !== e.state) void selectOption(e, o)
                }}
                className={`flex min-h-11 touch-manipulation items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[14px] font-semibold ${o === e.state ? 'bg-surface-2' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'}`}
              >
                <Check size={17} strokeWidth={2.6} className={`shrink-0 text-brand ${o === e.state ? '' : 'invisible'}`} />
                <span className="min-w-0 break-words">{wordOf(e, o)}</span>
              </button>
            ))}
          </div>
        </Popover>
      )}
    </>
  )
}

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Day, time or both: the fields of the browser, so a tablet shows its own calendar and clock */
function MomentFields({ e, size }: { e: HassEntity; size: Size }) {
  const { date, time } = momentOf(e)
  const dead = e.state === 'unavailable'
  // An entity that keeps day and time together needs both: what is still unknown is today, at noon
  const both = domainOf(e.entity_id) === 'datetime'
  const cls = `${field(size)} ${size === 'lg' ? 'min-w-36 flex-1' : ''}`
  return (
    <span className={`flex min-w-0 flex-wrap items-center gap-1.5 ${size === 'sm' ? 'justify-end' : ''}`}>
      {date !== undefined && (
        <span className={`flex items-center gap-2 ${size === 'lg' ? 'flex-1' : ''}`}>
          {size === 'lg' && <CalendarDays size={19} className="shrink-0 text-ink-3" />}
          <TypedInput type="date" data-value-date label={t('Date')} disabled={dead} value={date} rest={REST} onSend={(v) => v && void setMoment(e, both ? { date: v, time: time || '12:00' } : { date: v })} className={cls} />
        </span>
      )}
      {time !== undefined && (
        <span className={`flex items-center gap-2 ${size === 'lg' ? 'flex-1' : ''}`}>
          {size === 'lg' && <Clock3 size={19} className="shrink-0 text-ink-3" />}
          <TypedInput type="time" data-value-time label={t('Time')} disabled={dead} value={time} rest={REST} onSend={(v) => v && void setMoment(e, both ? { date: date || today(), time: v } : { time: v })} className={cls} />
        </span>
      )}
    </span>
  )
}

function TextValue({ e, size }: { e: HassEntity; size: Size }) {
  const least = num(e.attributes.min) ?? 0
  return (
    <TypedInput
      type={e.attributes.mode === 'password' ? 'password' : 'text'}
      autoComplete="off"
      data-value-text
      label={friendlyName(e)}
      maxLength={num(e.attributes.max) ?? 255}
      disabled={e.state === 'unavailable'}
      value={isUnavailable(e) ? '' : e.state}
      onSend={(v) => v.length >= least && void setText(e, v)}
      className={`${field(size)} !text-left ${size === 'lg' ? 'w-full !text-[16px]' : 'w-40'}`}
    />
  )
}

function Counter({ e, size }: { e: HassEntity; size: Size }) {
  const { min, max, first } = countRange(e)
  const n = num(e.state) ?? 0
  const dead = isUnavailable(e)
  return (
    <span className={`flex items-center ${size === 'lg' ? 'justify-between gap-3' : 'gap-1.5'}`}>
      <button type="button" data-value-down aria-label={t('Decrease')} disabled={dead || n <= min} className={round(size)} onClick={() => (tick(), countBy(e, false))}>
        <Minus size={18} />
      </button>
      <span className={`text-center font-semibold tabular-nums ${size === 'lg' ? 'text-[34px] leading-none tracking-[-0.02em]' : 'min-w-9 text-[15px]'}`}>{stateLabel(e)}</span>
      <button type="button" data-value-up aria-label={t('Increase')} disabled={dead || n >= max} className={round(size)} onClick={() => (tick(), countBy(e, true))}>
        <Plus size={18} />
      </button>
      {size === 'lg' && (
        <button type="button" data-value-reset aria-label={t('Reset')} title={t('Reset')} disabled={dead || n === first} className={round(size)} onClick={() => (tick(), resetCounter(e))}>
          <RotateCcw size={18} />
        </button>
      )}
    </span>
  )
}

/** The control in a card, over its whole width; null for what is no value */
export function ValueControl({ e }: { e: HassEntity }) {
  switch (domainOf(e.entity_id)) {
    case 'number':
    case 'input_number':
      return rangeOf(e).slider ? <NumberSlider e={e} size="lg" /> : <NumberField e={e} size="lg" />
    case 'select':
    case 'input_select': {
      const named = listOf(e.attributes.options).map((o): [string, string] => [o, wordOf(e, o)])
      if (named.length && named.length <= 3 && named.every(([, name]) => name.length <= 14)) return <Segments label={t('Value')} value={e.state} options={named} onPick={(o) => void selectOption(e, o)} />
      return <Choices items={named} value={e.state} onPick={(o) => void selectOption(e, o)} disabled={isUnavailable(e)} />
    }
    case 'date':
    case 'time':
    case 'datetime':
    case 'input_datetime':
      return <MomentFields e={e} size="lg" />
    case 'text':
    case 'input_text':
      return <TextValue e={e} size="lg" />
    case 'counter':
      return <Counter e={e} size="lg" />
  }
  return null
}

/** Whether the value needs a line of its own below the row: a slider wants the width */
export const wantsSlider = (e: HassEntity) => ['number', 'input_number'].includes(domainOf(e.entity_id)) && rangeOf(e).slider && !isUnavailable(e)
export const RowSlider = ({ e }: { e: HassEntity }) => <NumberSlider e={e} size="sm" />

/** The control at the end of a row; null for what is no value or has its slider below */
export function RowValue({ e }: { e: HassEntity }) {
  if (!isSettable(e) || wantsSlider(e)) return null
  switch (domainOf(e.entity_id)) {
    case 'number':
    case 'input_number':
      return <NumberField e={e} size="sm" />
    case 'select':
    case 'input_select':
      return <ChoicePicker e={e} />
    case 'text':
    case 'input_text':
      return <TextValue e={e} size="sm" />
    case 'counter':
      return <Counter e={e} size="sm" />
  }
  return <MomentFields e={e} size="sm" />
}

/** When an automation, a script, a scene or a button last ran, in words: the last two keep the moment as their state */
export function lastRun(e: HassEntity) {
  const at = ['automation', 'script'].includes(domainOf(e.entity_id)) ? e.attributes.last_triggered : e.state
  return typeof at === 'string' && Date.parse(at) > 0 ? t('Last run: {time}', { time: relativeTime(at) }) : t('Has not run yet')
}

/** "Run" that says for a moment that it did; an automation runs without its conditions, a script or scene as always */
export function RunButton({ e, size = 'sm' }: { e: HassEntity; size?: Size }) {
  const [ran, setRan] = useState(false)
  useEffect(() => {
    if (!ran) return
    const id = window.setTimeout(() => setRan(false), 1600)
    return () => window.clearTimeout(id)
  }, [ran])
  const run = () => {
    tick()
    setRan(true)
    void (domainOf(e.entity_id) === 'automation' ? runAutomation(e) : toggle(e))
  }
  const Icon = ran ? Check : Play
  if (size === 'sm')
    return (
      <button type="button" data-run={ran ? 'ran' : ''} aria-label={t('Run')} title={t('Run')} disabled={isUnavailable(e)} onClick={run} className={`${round('sm')} ${ran ? '!bg-brand !text-on-brand' : ''}`}>
        <Icon size={17} strokeWidth={2.4} />
      </button>
    )
  return (
    <button
      type="button"
      data-run={ran ? 'ran' : ''}
      disabled={isUnavailable(e)}
      onClick={run}
      className={`flex h-13 touch-manipulation items-center justify-center gap-2.5 rounded-[17px] px-4 text-[14.5px] font-semibold transition-colors disabled:opacity-50 ${ran ? 'bg-brand text-on-brand' : 'bg-surface-2 text-ink'}`}
    >
      <Icon size={18} strokeWidth={2.4} />
      {t('Run now')}
    </button>
  )
}

export function AutomationControl({ e }: { e: HassEntity }) {
  const on = isActive(e)
  return (
    <div className="grid gap-2.5">
      <div className="flex min-h-16 items-center gap-3 rounded-[20px] bg-surface-2 py-2 pl-4 pr-4">
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-[16px] font-semibold">{stateLabel(e)}</span>
          <span className="block truncate text-[12.5px] text-ink-2">{lastRun(e)}</span>
        </span>
        <Switch size="lg" on={on} disabled={isUnavailable(e)} label={on ? t('Turn off') : t('Turn on')} onChange={() => (tick(), void toggle(e))} />
      </div>
      <RunButton e={e} size="lg" />
    </div>
  )
}
