import { useEffect } from 'react'
import { create } from 'zustand'
import { useHa } from '@/ha/store'
import { useLayout } from '@/model/layoutStore'
import { HOME_LATITUDE, LOOK_OF_SEASON, type Phase, phaseAt } from '@/model/seasons'

/*
 * Which time of the year the garden shows (model/seasons.ts): by the date and the place of the home, or the season chosen for
 * it (Layout.look.garden). null: the garden as it was drawn before there were seasons, every tree in its most typical look.
 * That is what automated browsers see until a check asks for a season, so their pictures stay the same all year round. No
 * three.js: the interface reads it too.
 */

/** Tests: a fixed look (null: none), a date and a latitude to go by */
interface Forced {
  phase?: Phase | null
  now?: number
  latitude?: number
}
let forced: Forced = navigator.webdriver ? { phase: null } : {}

/** Where the home stands (degrees north), as Home Assistant's own zone says */
const latitude = () => {
  const at = Number(useHa.getState().live['zone.home']?.attributes.latitude)
  return Number.isFinite(at) && at !== 0 ? at : HOME_LATITUDE
}
/** By the date alone, whatever was chosen */
export const phaseToday = () => phaseAt(forced.now ?? Date.now(), forced.latitude ?? latitude())

function current(): Phase | null {
  if (forced.phase !== undefined) return forced.phase
  const chosen = useLayout.getState().layout?.look?.garden ?? 'auto'
  // A season this version does not know (a plan from a newer one): by the date
  return (chosen !== 'auto' && LOOK_OF_SEASON[chosen]) || phaseToday()
}

export const useGarden = create<{ phase: Phase | null }>()(() => ({ phase: current() }))
export function refreshGarden() {
  const phase = current()
  if (phase !== useGarden.getState().phase) useGarden.setState({ phase })
}
/** Test hook: a look or a date to go by; nothing: as everybody sees it */
export function forceGarden(to: Forced) {
  forced = to
  refreshGarden()
  return useGarden.getState().phase
}

/** Follows the plan, the place of the home and, now and then, the date (a tablet on the wall runs for months) */
const EVERY = 20 * 60_000
export function GardenClock() {
  useEffect(() => {
    refreshGarden()
    const offPlan = useLayout.subscribe((s, was) => {
      if (s.layout?.look?.garden !== was.layout?.look?.garden) refreshGarden()
    })
    const offHome = useHa.subscribe((s, was) => {
      if (s.live['zone.home'] !== was.live['zone.home']) refreshGarden()
    })
    const timer = setInterval(refreshGarden, EVERY)
    return () => {
      offPlan()
      offHome()
      clearInterval(timer)
    }
  }, [])
  return null
}
