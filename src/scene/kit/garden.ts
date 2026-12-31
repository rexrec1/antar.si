import { createContext, useContext } from 'react'
import type { Phase } from '@/model/seasons'
import { useGarden } from '../useGarden'

/** false: in the pictures of the build bar plants keep their most typical look all year round (Thumbs.tsx) */
export const SeasonsCtx = createContext(true)
/** The time of the year for what grows outside (useGarden.ts); null: its most typical look */
export function usePhase(): Phase | null {
  const phase = useGarden((s) => s.phase)
  return useContext(SeasonsCtx) ? phase : null
}
