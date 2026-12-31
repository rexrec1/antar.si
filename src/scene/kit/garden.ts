import { createContext, useContext } from 'react'
import type { Phase } from '@/model/seasons'
import { useGarden } from '../useGarden'

/** The grass far around the house, seen in the walk */
export const MEADOW: Record<Phase, string> = {
  winter: '#a5a287',
  buds: '#a5a983',
  bloom: '#a3b68d',
  spring: '#a1b689',
  summer: '#a9b596',
  late: '#afb68e',
  autumn: '#b1b088',
  fall: '#aba681',
}

/** false: in the pictures of the build bar plants keep their most typical look all year round (Thumbs.tsx) */
export const SeasonsCtx = createContext(true)
/** The time of the year for what grows outside (useGarden.ts); null: its most typical look */
export function usePhase(): Phase | null {
  const phase = useGarden((s) => s.phase)
  return useContext(SeasonsCtx) ? phase : null
}
