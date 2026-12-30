/*
 * The heat map (scene/heatMap.ts, ui/HeatMap.tsx): what a room's air looks like as a color. Comfortable air is neutral; the
 * farther a value is from it the stronger its color: blue for cold and humid, orange for warm, dry and stale. The scale is
 * always the same, so a color means the same every day and in every room. Pure.
 */
import type { HassEntity } from '@/ha/types'

export type HeatKind = 'temperature' | 'humidity' | 'co2'
export const HEAT_KINDS: HeatKind[] = ['temperature', 'humidity', 'co2']

interface Scale {
  /** Where the colors are at their strongest, and the comfortable range between them */
  from: number
  ok: [number, number]
  to: number
  /** Below and above the comfortable range */
  low: Tone
  high: Tone
  /** Values written on the scale */
  ticks: number[]
}
type Tone = 'cool' | 'warm'
/** °C, % and ppm */
export const SCALES: Record<HeatKind, Scale> = {
  temperature: { from: 15, ok: [20, 22.5], to: 28, low: 'cool', high: 'warm', ticks: [16, 21, 26] },
  humidity: { from: 20, ok: [40, 60], to: 85, low: 'warm', high: 'cool', ticks: [30, 50, 70] },
  co2: { from: 400, ok: [400, 800], to: 2000, low: 'cool', high: 'warm', ticks: [600, 1200, 1800] },
}

/** Two hues and a neutral middle, by day and by night (checked for color blindness; blue and orange as everywhere for cooling and heating) */
const TONES = {
  day: { cool: '#2f80ff', warm: '#f4642e', ok: '#e9e7e1', none: '#a5a4a1' },
  night: { cool: '#3f8af0', warm: '#ee6c3c', ok: '#92918d', none: '#49494a' },
}
/** A room nothing measures */
export const noHeat = (night: boolean) => TONES[night ? 'night' : 'day'].none

const channels = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16))
function mix(a: string, b: string, k: number) {
  const [x, y] = [channels(a), channels(b)]
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('')}`
}

/** What is written on the scale, in °C, % or ppm: round numbers also where °F is used */
export const ticksOf = (kind: HeatKind, fahrenheit: boolean) => (kind === 'temperature' && fahrenheit ? [60, 70, 80].map((n) => toCelsius(n, true)) : SCALES[kind].ticks)
/** Where a value stands on the scale (0-1) */
export function placeOf(kind: HeatKind, value: number) {
  const { from, to } = SCALES[kind]
  return Math.min(1, Math.max(0, (value - from) / (to - from)))
}

/** How far from comfortable: -1 (as low as it gets) to 1, 0 in the comfortable range */
export function heatOf(kind: HeatKind, value: number) {
  const { from, ok, to } = SCALES[kind]
  if (value < ok[0]) return -Math.min(1, (ok[0] - value) / Math.max(1, ok[0] - from))
  return value > ok[1] ? Math.min(1, (value - ok[1]) / (to - ok[1])) : 0
}

/** The color of a value; degrees in °C (toCelsius) */
export function heatColor(kind: HeatKind, value: number, night: boolean) {
  const tones = TONES[night ? 'night' : 'day']
  const k = heatOf(kind, value)
  // The first step away from comfortable already shows
  return k ? mix(tones.ok, tones[k < 0 ? SCALES[kind].low : SCALES[kind].high], Math.abs(k) ** 0.7) : tones.ok
}

/** Whether a home measures in °F, by what most of its temperature sensors say */
export function inFahrenheit(sensors: HassEntity[]) {
  return sensors.filter((e) => String(e.attributes.unit_of_measurement ?? '').includes('F')).length * 2 > sensors.length
}
export const toCelsius = (n: number, fahrenheit: boolean) => (fahrenheit ? ((n - 32) * 5) / 9 : n)
export const fromCelsius = (n: number, fahrenheit: boolean) => (fahrenheit ? (n * 9) / 5 + 32 : n)
