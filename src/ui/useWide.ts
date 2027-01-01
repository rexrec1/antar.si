import { useSyncExternalStore } from 'react'
import { isWide } from './panelState'

const subscribe = (changed: () => void) => {
  window.addEventListener('resize', changed)
  return () => window.removeEventListener('resize', changed)
}

/** Whether the panel is a column on the right; on narrow screens it is a sheet at the bottom */
export const useWide = () => useSyncExternalStore(subscribe, isWide)

const touch = window.matchMedia('(pointer: coarse)')
/** Whether the screen is worked with a finger */
export const useCoarse = () =>
  useSyncExternalStore(
    (changed) => {
      touch.addEventListener('change', changed)
      return () => touch.removeEventListener('change', changed)
    },
    () => touch.matches,
  )
export const isCoarse = () => touch.matches

/** Below this height (px) the tool column shows only the most used buttons (ui/MapControls.tsx); the build bar of edit mode takes more room */
const SHORT_PX = { view: 859, edit: 999 }
const short = { view: window.matchMedia(`(max-height: ${SHORT_PX.view}px)`), edit: window.matchMedia(`(max-height: ${SHORT_PX.edit}px)`) }
const subscribeShort = (changed: () => void) => {
  for (const m of [short.view, short.edit]) m.addEventListener('change', changed)
  return () => {
    for (const m of [short.view, short.edit]) m.removeEventListener('change', changed)
  }
}
export const useShort = (mode: keyof typeof SHORT_PX) => useSyncExternalStore(subscribeShort, () => short[mode].matches)
