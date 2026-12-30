import { useEffect, useState } from 'react'
import { create } from 'zustand'

/*
 * The moment the picture shows: now, or while the house log looks back a moment of the past (ui/logState.ts). Everything
 * in the 3D home that goes by the clock asks here (people, pets, clocks on the wall), so it fits the states around it.
 */

interface ShownTime {
  /** ms; null: now */
  at: number | null
  /** Grows with every jump: people and pets are put in their place at once instead of walking there */
  jump: number
  /** The day runs by like a film: people hurry */
  film: boolean
}
export const useShownTime = create<ShownTime>()(() => ({ at: null, jump: 0, film: false }))

export const shownNow = () => useShownTime.getState().at ?? Date.now()

/** The shown time in steps (ms), renewed as it goes on */
export function useShownNow(step: number) {
  const at = useShownTime((s) => (s.at == null ? null : Math.floor(s.at / step) * step))
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), step)
    return () => window.clearInterval(id)
  }, [step])
  return at ?? now
}
