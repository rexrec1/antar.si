import { useMemo } from 'react'
import { lookOf } from '@/model/houseLook'
import { activeHomeId, useLayout } from '@/model/layoutStore'
import { useView } from '@/scene/camera'

/** How the open home looks from outside, with everything filled in (model/houseLook.ts) */
export function useHouseLook() {
  const homeId = useLayout((s) => activeHomeId(s))
  const old = useView((s) => s.roofStyle[homeId])
  const look = useLayout((s) => s.layout?.look)
  return useMemo(() => lookOf(look, old), [look, old])
}
