import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { useTablet } from './tablet'

/* Whether the clock covers the screen (ui/Saver.tsx). Apart from the component: the scene and the sound rest meanwhile. */
interface SaverState {
  on: boolean
  /** Fades out: still covers the screen, so the touch that closed it presses nothing underneath */
  leaving: boolean
  start: () => void
  stop: () => void
}

const FADE_MS = 420
let timer: ReturnType<typeof setTimeout> | undefined
export const useSaver = create<SaverState>()((set, get) => ({
  on: false,
  leaving: false,
  start: () => {
    clearTimeout(timer)
    set({ on: true, leaving: false })
  },
  stop: () => {
    if (!get().on || get().leaving) return
    set({ leaving: true })
    clearTimeout(timer)
    timer = setTimeout(() => set({ on: false, leaving: false }), FADE_MS)
  },
}))

/** Whether the 3D home rests: an opaque clock or photos cover it (scene/Scene.tsx). Only once the clock has faded in. */
export function useResting() {
  const want = useSaver((s) => s.on && !s.leaving)
  const clock = useTablet((s) => s.look !== 'home')
  const [covered, setCovered] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setCovered(want), want ? 900 : 0)
    return () => clearTimeout(timer)
  }, [want])
  return want && clock && covered
}
