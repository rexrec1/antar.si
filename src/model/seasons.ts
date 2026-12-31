import { msg } from '@/i18n'

/*
 * The garden through the year: the trees stand bare in winter, come into bud, blossom, turn green and then yellow and red,
 * and drop their leaves. Which time of the year it is follows from the date and from where on earth the home stands (the
 * place of Home Assistant's own zone), or is chosen by hand (Layout.look.garden). Only dates here, no drawing.
 */

/**
 * What a garden looks like, finer than a season: bare trees, buds and the first bulbs, blossom, fresh green, summer, the
 * first yellow leaves and ripe apples, full autumn colors, the last leaves on the trees and most of them on the ground.
 */
export type Phase = 'winter' | 'buds' | 'bloom' | 'spring' | 'summer' | 'late' | 'autumn' | 'fall'
export const PHASES: Phase[] = ['winter', 'buds', 'bloom', 'spring', 'summer', 'late', 'autumn', 'fall']

export type Season = 'spring' | 'summer' | 'autumn' | 'winter'
/** Which season the garden shows: by the date or always the same one */
export type Garden = 'auto' | Season
export const SEASONS: [Season, string][] = [
  ['spring', msg('Spring')],
  ['summer', msg('Summer')],
  ['autumn', msg('Autumn')],
  ['winter', msg('Winter')],
]
export const GARDENS: Garden[] = ['auto', 'spring', 'summer', 'autumn', 'winter']

/** The most typical look of a season that was chosen by hand */
export const LOOK_OF_SEASON: Record<Season, Phase> = { spring: 'bloom', summer: 'summer', autumn: 'autumn', winter: 'winter' }
export const SEASON_OF: Record<Phase, Season> = { winter: 'winter', buds: 'spring', bloom: 'spring', spring: 'spring', summer: 'summer', late: 'autumn', autumn: 'autumn', fall: 'autumn' }

/** Where the calendar below holds: the middle of Europe (degrees north) */
export const HOME_LATITUDE = 46
/** The day of the year each look begins there; later: spring comes later toward the pole, autumn and winter come earlier */
const YEAR: { phase: Phase; day: number; later: 1 | -1 }[] = [
  { phase: 'buds', day: 66, later: 1 }, // March 7
  { phase: 'bloom', day: 95, later: 1 }, // April 5
  { phase: 'spring', day: 125, later: 1 }, // May 5
  { phase: 'summer', day: 157, later: 1 }, // June 6
  { phase: 'late', day: 252, later: -1 }, // September 9
  { phase: 'autumn', day: 279, later: -1 }, // October 6
  { phase: 'fall', day: 312, later: -1 }, // November 8
  { phase: 'winter', day: 333, later: -1 }, // November 29
]
/** Days per degree of latitude, and at most so many */
const PER_DEGREE = 2.5
const MOST = 25
/** Closer to the equator than this it is summer all year (degrees) */
const TROPICS = 20

const DAY = 86_400_000

/** What gardens look like on a day (ms) at a latitude (degrees, south below zero) */
export function phaseAt(now: number, latitude = HOME_LATITUDE): Phase {
  const far = Math.abs(latitude)
  if (far < TROPICS) return 'summer'
  const d = new Date(now)
  const day = Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / DAY)
  // In the south the year is half a year ahead
  const at = latitude < 0 ? ((day + 181) % 365) + 1 : day
  const shift = Math.max(-MOST, Math.min(MOST, (far - HOME_LATITUDE) * PER_DEGREE))
  let phase: Phase = 'winter'
  for (const y of YEAR) if (at >= y.day + shift * y.later) phase = y.phase
  return phase
}

/** Whether trees and bushes are green or in blossom: insects are about, crickets and frogs are heard. No season: always */
export const isWarm = (phase: Phase | null) => phase === null || phase === 'bloom' || phase === 'spring' || phase === 'summer' || phase === 'late'
