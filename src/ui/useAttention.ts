import { useMemo } from 'react'
import { create } from 'zustand'
import { useHa } from '@/ha/store'
import { attentionOf, type HomeAlert } from '@/model/attention'
import { useLayout } from '@/model/layoutStore'
import { useClock } from './useClock'
import { useRoles } from './useHome'

/*
 * The alerts of the home for the interface (model/attention.ts), without the ones put off on this device: "Remind me
 * tomorrow" hides an alert for a day, unless its cause goes away and comes back (then it is a new one).
 */

const KEY = 'homescape-alerts-later'
const DAY = 24 * 3_600_000

function read(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>
    return Object.fromEntries(Object.entries(v).filter((x): x is [string, number] => typeof x[1] === 'number' && x[1] > Date.now()))
  } catch {
    return {}
  }
}
/** Alert id to the moment it shows again */
export const useLater = create<{ until: Record<string, number>; later: (id: string) => void }>((set, get) => ({
  until: read(),
  later: (id) => {
    const until = { ...get().until, [id]: Date.now() + DAY }
    try {
      localStorage.setItem(KEY, JSON.stringify(until))
    } catch {
      /* storage unavailable: valid for this session only */
    }
    set({ until })
  },
}))

const NONE: HomeAlert[] = []

/** What needs a look: danger first. Dangers cannot be put off. */
export function useAttention(): HomeAlert[] {
  const levels = useLayout((s) => s.layout?.levels)
  const entities = useHa((s) => s.entities)
  const until = useLater((s) => s.until)
  const roles = useRoles()
  // Something becomes "open for too long" without a state change: looked at every minute
  const now = useClock()
  return useMemo(() => {
    if (!levels) return NONE
    const list = attentionOf(levels, entities, now.getTime(), (id) => Boolean(roles.get(id)?.carried)).filter((a) => a.level === 'danger' || !((until[a.id] ?? 0) > now.getTime()))
    return list.length ? list : NONE
  }, [levels, entities, until, now, roles])
}
