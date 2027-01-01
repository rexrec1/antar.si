import { useEffect } from 'react'
import { create } from 'zustand'
import { useShownTime } from '@/ha/shownTime'
import { useHa } from '@/ha/store'
import { useLayout } from '@/model/layoutStore'
import { placeOf, sunAt, sunOf, sunOfDay, type SunPos } from '@/scene/sun'
import { useSeason } from '@/scene/useFestive'

/*
 * Which light the home stands in: with the theme on Automatic it follows the sun at the home, from the first light over the
 * morning, the day and the evening to the night; morning, day, evening and night can also be chosen and stay. What the light
 * looks like is in scene/daylight.ts, whether the interface is dark in scene/useNight.ts. While the house log looks back it is
 * the light of that moment. Automated browsers see plain day or night until a check asks, so their pictures stay the same at
 * any hour. No three.js: the interface reads it too.
 */

export type Daypart = 'morning' | 'day' | 'evening' | 'night'

interface Sunlight {
  /** Where the sun stands while its height shows; null: the even light of day, or of night */
  pos: SunPos | null
  part: Daypart
}
const DAY: Sunlight = { pos: null, part: 'day' }
const NIGHT: Sunlight = { pos: null, part: 'night' }

/** Heights (degrees): plain day from here up and plain night from here down (as in scene/daylight.ts), the sun of a chosen morning or evening, and where the words change */
const FULL = 14
const GONE = -9
const CHOSEN = { morning: 5, evening: 2 }
const HIGH = 10
const DARK = -6
/** Home Assistant calls it night when the upper edge of the sun is gone */
const SET = -0.833

const KEY = 'homescape-daypart'
const saved = () => {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'morning' || v === 'evening' ? v : null
  } catch {
    return null
  }
}
/** A chosen day that is a morning or an evening (the theme is "day" then, as versions without this know it). Remembered. */
const useLow = create<{ part: 'morning' | 'evening' | null }>(() => ({ part: saved() }))

export type DayChoice = 'auto' | Daypart
export const useDayChoice = (): DayChoice => {
  const theme = useLayout((s) => s.theme)
  const low = useLow((s) => s.part)
  return theme === 'day' ? (low ?? 'day') : theme
}
export function chooseDay(to: DayChoice) {
  const part = to === 'morning' || to === 'evening' ? to : null
  try {
    if (part) localStorage.setItem(KEY, part)
    else localStorage.removeItem(KEY)
  } catch {
    /* storage unavailable: valid for this session only */
  }
  useLow.setState({ part })
  useLayout.getState().setTheme(part ? 'day' : (to as 'auto' | 'day' | 'night'))
}

/** Steps of the sun (degrees): about one a minute; coarser while the day runs by like a film */
const STEP = 0.2
const COARSE = 1
const partOf = ({ elevation, azimuth }: SunPos): Daypart => (elevation < DARK ? 'night' : elevation >= HIGH ? 'day' : azimuth < 180 ? 'morning' : 'evening')
const light = (p: SunPos, part = partOf(p), step = STEP): Sunlight =>
  p.elevation >= FULL ? DAY : p.elevation <= GONE ? NIGHT : { pos: { azimuth: Math.round(p.azimuth / step) * step, elevation: Math.round(p.elevation / step) * step }, part }

let real = !navigator.webdriver

function current(): Sunlight {
  const { theme } = useLayout.getState()
  const { entities, live } = useHa.getState()
  const sun = entities['sun.sun']
  const down = sun?.state === 'below_horizon'
  // Fireworks need a dark sky
  if (theme === 'night' || useSeason.getState().show !== null) return NIGHT
  const low = useLow.getState().part
  if (!real) return theme === 'auto' && down ? NIGHT : DAY
  const { at } = useShownTime.getState()
  const now = at ?? Date.now()
  const place = placeOf(live['zone.home'], now)
  if (theme === 'day') return low ? light(sunOfDay(low === 'morning' ? 'up' : 'down', CHOSEN[low], now, place), low) : DAY
  if (!sun) return DAY
  const pos = at == null ? sunOf(sun, now, place) : sunAt(at, place)
  // Home Assistant says when the sun rises and sets: the light does not contradict it
  const held = { ...pos, elevation: down ? Math.min(pos.elevation, SET - 0.1) : Math.max(pos.elevation, SET + 0.1) }
  return light(held, partOf(held), at == null ? STEP : COARSE)
}

export const useSunlight = create<Sunlight>()(() => current())
const same = (x: Sunlight, y: Sunlight) => x.part === y.part && x.pos?.elevation === y.pos?.elevation && x.pos?.azimuth === y.pos?.azimuth
function refresh() {
  const now = current()
  if (!same(now, useSunlight.getState())) useSunlight.setState(now, true)
}

/** Test hook: the light as everybody sees it (true), or plain day and night again */
export function showSunlight(on: boolean) {
  real = on
  refresh()
}

/** Follows the sun: every minute by the clock, and whatever says where it stands */
const EVERY = 60_000
export function SunClock() {
  useEffect(() => {
    refresh()
    const off = [
      useLayout.subscribe((s, was) => s.theme !== was.theme && refresh()),
      useHa.subscribe((s, was) => (s.entities['sun.sun'] !== was.entities['sun.sun'] || s.live['zone.home'] !== was.live['zone.home']) && refresh()),
      useShownTime.subscribe((s, was) => s.at !== was.at && refresh()),
      useSeason.subscribe((s, was) => s.show !== was.show && refresh()),
      useLow.subscribe(refresh),
    ]
    const timer = setInterval(refresh, EVERY)
    return () => {
      for (const o of off) o()
      clearInterval(timer)
    }
  }, [])
  return null
}
