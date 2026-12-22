import { create } from 'zustand'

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
