import { useMemo } from 'react'
import { friendlyName } from '@/ha/derive'
import { useHa } from '@/ha/store'
import type { HassEntity } from '@/ha/types'
import { t } from '@/i18n'
import { listCameras, type CameraRef } from '@/model/cameras'
import { roomAt } from '@/model/geometry'
import { useLayout } from '@/model/layoutStore'
import { itemName } from './Bindings'
import { useRoles } from './useHome'

export type NamedCamera = CameraRef & { e?: HassEntity; name: string; room: string | null }

/**
 * Cameras of the open home with their name and room: those in the plan first, then the others of Home Assistant. In the
 * demo also the ones that are not connected yet (they show the 3D home, scene/CameraFeeds.tsx).
 */
export function useCameraList(): NamedCamera[] {
  const layout = useLayout((s) => s.layout)
  const entities = useHa((s) => s.entities)
  const registry = useHa((s) => s.registry)
  const demo = useHa((s) => s.source?.kind !== 'live')
  const roles = useRoles()
  return useMemo(
    () =>
      // Each camera once, not once for every size of its picture
      listCameras(layout, entities, [...(registry?.skip ?? []), ...Object.keys(entities).filter((id) => roles.get(id)?.as === 'setting')], demo).map((c) => {
        const e = c.entityId ? entities[c.entityId] : undefined
        const area = c.entityId ? registry?.entityArea[c.entityId] : null
        const room = c.item && c.level ? roomAt(c.level.rooms, c.item.x, c.item.z)?.name : registry?.areas.find((a) => a.area_id === area)?.name
        return { ...c, e, name: e ? friendlyName(e) : c.item ? itemName(c.item) : t('Camera'), room: room ?? null }
      }),
    [layout, entities, registry, demo, roles],
  )
}
