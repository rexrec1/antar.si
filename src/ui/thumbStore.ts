import { create } from 'zustand'

/** 3D thumbnails of the bottom bar cards (made by scene/Thumbs.tsx). No three.js dependency, so it stays in the main bundle. */
interface ThumbState {
  urls: Record<string, string>
  done: boolean
  /** The cards on the screen: their pictures are made before all others */
  first: string[]
  set: (key: string, url: string) => void
  show: (keys: string[]) => void
  finish: () => void
}

export const useThumbs = create<ThumbState>()((set, get) => ({
  urls: {},
  done: false,
  first: [],
  set: (key, url) => set({ urls: { ...get().urls, [key]: url } }),
  show: (first) => set({ first }),
  finish: () => set({ done: true }),
}))
