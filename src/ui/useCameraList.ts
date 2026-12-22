import { friendlyName } from '@/ha/derive'
import { keep, ofDomain } from '@/ha/states'
import { useHa } from '@/ha/store'
import type { Entities, HaRegistry, HassEntity } from '@/ha/types'
import { t } from '@/i18n'
import { listCameras, type CameraRef } from '@/model/cameras'
import { roomAt } from '@/model/geometry'
import { rolesOf } from '@/model/generate'
import { useLayout } from '@/model/layoutStore'
import type { Layout } from '@/model/types'
import { itemName } from './Bindings'

export type NamedCamera = CameraRef & { e?: HassEntity; name: string; room: string | null }

/**
 * Cameras of the open home with their name and room: those in the plan first, then the others of Home Assistant. In the
 * demo also the ones that are not connected yet (they show the 3D home, scene/CameraFeeds.tsx).
 */
export function useCameraList(): NamedCamera[] {
  const layout = useLayout((s) => s.layout)
  return useHa((s) => camerasOf(layout, s.entities, s.registry, s.source?.kind !== 'live'))
}

const camerasOf = keep(
  (layout: Layout | null, entities: Entities, registry: HaRegistry | null, demo: boolean) => [layout, ofDomain(entities, 'camera'), registry, rolesOf(registry, entities), demo],
  (layout, entities, registry, demo): NamedCamera[] => {
    const roles = rolesOf(registry, entities)
    // Each camera once, not once for every size of its picture
    const sizes = ofDomain(entities, 'camera').flatMap((e) => (roles.get(e.entity_id)?.as === 'setting' ? [e.entity_id] : []))
    return listCameras(layout, entities, [...(registry?.skip ?? []), ...sizes], demo).map((c) => {
      const e = c.entityId ? entities[c.entityId] : undefined
      const area = c.entityId ? registry?.entityArea[c.entityId] : null
      const room = c.item && c.level ? roomAt(c.level.rooms, c.item.x, c.item.z)?.name : registry?.areas.find((a) => a.area_id === area)?.name
      return { ...c, e, name: e ? friendlyName(e) : c.item ? itemName(c.item) : t('Camera'), room: room ?? null }
    })
  },
)
