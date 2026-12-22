import type { HassEntity } from './types'

/*
 * Values somebody sets by hand: a number, a choice, a day or time, a text, a counter. They come as settings of a device (how
 * far a car charges) or as helpers, which the user made in Home Assistant (Settings > Devices & services > Helpers): a guest
 * mode, the mode of the house, the time to wake up. The controls are in ui/Values.tsx.
 */

const domainOf = (e: HassEntity) => e.entity_id.split('.')[0]
const num = (v: unknown) => (typeof v === 'number' || (typeof v === 'string' && v !== '') ? (Number.isFinite(Number(v)) ? Number(v) : null) : null)

/** Entities whose state is a value to set, not on or off */
const VALUES = ['number', 'input_number', 'select', 'input_select', 'text', 'input_text', 'date', 'time', 'datetime', 'input_datetime', 'counter']
export const isSettable = (e?: HassEntity) => Boolean(e && VALUES.includes(domainOf(e)))

/** Helpers that belong to no device. Timers have a list of their own (ha/timers.ts). */
const HELPERS = ['input_boolean', 'input_select', 'input_datetime', 'input_number', 'input_text', 'input_button', 'counter', 'schedule']
export const isHelper = (e: HassEntity) => HELPERS.includes(domainOf(e))

/** Helpers in the order people look for them: switches and modes first, then by name */
export const helperOrder = (a: HassEntity, b: HassEntity) => HELPERS.indexOf(domainOf(a)) - HELPERS.indexOf(domainOf(b)) || String(a.attributes.friendly_name ?? a.entity_id).localeCompare(String(b.attributes.friendly_name ?? b.entity_id))

const two = (n: number) => String(n).padStart(2, '0')

/** Day and time as the fields of a browser take them ("2026-12-24", "07:30"); '' when unknown, undefined when the entity has none */
export function momentOf(e: HassEntity): { date?: string; time?: string } {
  const d = domainOf(e)
  if (d === 'datetime') {
    // With its time zone
    const at = new Date(e.state)
    if (Number.isNaN(at.getTime())) return { date: '', time: '' }
    return { date: `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`, time: `${two(at.getHours())}:${two(at.getMinutes())}` }
  }
  const date = /\d{4}-\d\d-\d\d/.exec(e.state)?.[0] ?? ''
  const time = /(?:^|[ T])(\d\d:\d\d)/.exec(e.state)?.[1] ?? ''
  if (d === 'date') return { date }
  if (d === 'time') return { time }
  return { ...(e.attributes.has_date !== false ? { date } : {}), ...(e.attributes.has_time !== false ? { time } : {}) }
}

/** Limits of a number, and whether a slider makes sense: Home Assistant's own rule, or what the entity asks for (mode) */
export function rangeOf(e: HassEntity) {
  const min = num(e.attributes.min) ?? 0
  const max = num(e.attributes.max) ?? 100
  const step = num(e.attributes.step) || 1
  const unit = typeof e.attributes.unit_of_measurement === 'string' ? e.attributes.unit_of_measurement : ''
  const digits = Math.min(3, (String(step).split('.')[1] ?? '').length)
  const slider = e.attributes.mode === 'slider' || (e.attributes.mode !== 'box' && (max - min) / step <= 256)
  return { min, max, step, unit, digits, slider }
}

/** Limits of a counter; it may have none */
export const countRange = (e: HassEntity) => ({ min: num(e.attributes.minimum) ?? -Infinity, max: num(e.attributes.maximum) ?? Infinity, step: num(e.attributes.step) ?? 1, first: num(e.attributes.initial) ?? 0 })
