import { create } from 'zustand'

/**
 * Whether the People panel (ui/MapControls.tsx > PeoplePanel: the household, pets, street life) is open. Shared because it
 * opens from two places: the tool column on wide screens and the "More" menu of the top bar on phones and tablets, where it
 * is a sheet at the bottom.
 */
export const usePeoplePanel = create<{ open: boolean; setOpen: (open: boolean) => void }>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}))
