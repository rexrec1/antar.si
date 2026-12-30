import { create } from 'zustand'

/** The turn of the year (ui/yearEnd.ts keeps it) */
interface YearEndState {
  /** Seconds left while the countdown shows; 0 and below: the greeting */
  left: number | null
  year: number
  /** New Year's Eve: the year is worth a chip (ui/KpiTiles.tsx) */
  eve: boolean
  /** Now, for the chip: changes once a minute */
  now: number
  /** The interface has faded out: only the home and the fireworks; a touch brings it back */
  cinema: boolean
}
export const useYearEnd = create<YearEndState>()(() => ({ left: null, year: new Date().getFullYear() + 1, eve: false, now: Date.now(), cinema: false }))
