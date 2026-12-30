import { msg } from '@/i18n'
import type { HouseLook } from './types'

/*
 * The festive season: strings of lights on the house (Layout.look.festive, scene/Festive.tsx) and the turn of the year with
 * its fireworks (ui/yearEnd.ts, scene/Fireworks.tsx). Pure: every function takes the time it should answer for.
 */

export type Festive = NonNullable<HouseLook['festive']>
export type FestiveColor = NonNullable<HouseLook['festiveColor']>

/** Lights on the house: by themselves in the season, all year round, never */
export const FESTIVE: [Festive, string][] = [
  ['auto', msg('Automatic')],
  ['on', msg('On')],
  ['off', msg('Off')],
]
export const FESTIVE_COLORS: [FestiveColor, string][] = [
  ['warm', msg('Warm')],
  ['cold', msg('Cold')],
  ['color', msg('Colorful')],
]
/** The bulbs of each choice, one after the other along a string */
export const BULBS: Record<FestiveColor, string[]> = {
  warm: ['#ffc070', '#ffb964', '#ffc97f'],
  cold: ['#cfe2ff', '#dbe9ff', '#c2d9ff'],
  color: ['#ff3d2e', '#ffb224', '#2fd05c', '#3f8dff', '#e455d8'],
}

/** The season: from December 1 to January 6 */
export function inSeason(now: number) {
  const d = new Date(now)
  const m = d.getMonth()
  return m === 11 || (m === 0 && d.getDate() <= 6)
}
const SEC = 1000
/** The countdown before midnight, and how long the fireworks go on after it (s) */
export const COUNTDOWN = 10
export const SHOW = 8 * 60
/** The next turn of the year, or the last one while its fireworks still go on */
export function yearTurn(now: number) {
  const y = new Date(now).getFullYear()
  const last = new Date(y, 0, 1).getTime()
  return now - last < SHOW * SEC ? last : new Date(y + 1, 0, 1).getTime()
}
/** Seconds until midnight (below 0: the new year has begun) and the year that comes */
export function toMidnight(now: number) {
  const at = yearTurn(now)
  return { left: (at - now) / SEC, year: new Date(at).getFullYear() }
}
/** The year that fireworks out of their time write: the one that comes, in the first months the one that has just begun */
export function showYear(now: number) {
  const d = new Date(now)
  return d.getFullYear() + (d.getMonth() > 5 ? 1 : 0)
}
/** New Year's Eve from noon on: worth a word on the screen */
export const isEve = (now: number) => {
  const { left } = toMidnight(now)
  return left > 0 && left <= 12 * 3600
}
