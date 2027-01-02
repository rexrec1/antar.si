import { create } from 'zustand'
import type { PickedSection } from '@/model/kitchen'

/** The section of the selected kitchen that is being changed: chosen on its card (ui/KitchenEdit.tsx) or with a press on it in the home */
export const useKitchenPick = create<{ of: string | null; section: PickedSection | null; pick: (of: string | null, section: PickedSection | null) => void }>((set) => ({
  of: null,
  section: null,
  pick: (of, section) => set({ of, section }),
}))
