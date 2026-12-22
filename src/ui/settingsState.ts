import { create } from 'zustand'
import { guarded } from './pin'

export type SettingsPage = 'tablet' | 'look' | 'sound' | 'home'

/** Whether the settings window is open and on which page (ui/SettingsDialog.tsx) */
interface SettingsState {
  page: SettingsPage | null
  show: (page?: SettingsPage) => void
  close: () => void
}
export const useSettings = create<SettingsState>()((set, get) => ({
  page: null,
  show: (page) => guarded(() => set({ page: page ?? get().page ?? 'tablet' })),
  close: () => set({ page: null }),
}))
