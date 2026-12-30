import { create } from 'zustand'
import { type Festive, type FestiveColor, inSeason } from '@/model/festive'
import { useLayout } from '@/model/layoutStore'

/*
 * Whether the house has its festive lights on, and the turn of the year (ui/yearEnd.ts keeps both up to date). No three.js:
 * the interface reads it too.
 */
interface SeasonState {
  /** It is December (model/festive.ts > inSeason); automated browsers draw the same house all year round */
  season: boolean
  /** Fireworks: when they began and stop (performance.now), and the year they welcome */
  show: { from: number; to: number; year: number } | null
}
export const useSeason = create<SeasonState>()(() => ({ season: inSeason(Date.now()) && !navigator.webdriver, show: null }))

export function useFestive(): FestiveColor | null {
  const season = useSeason((s) => s.season)
  const festive = useLayout((s) => s.layout?.look?.festive ?? ('auto' as Festive))
  const color = useLayout((s) => s.layout?.look?.festiveColor ?? ('warm' as FestiveColor))
  return festive === 'on' || (festive === 'auto' && season) ? color : null
}
