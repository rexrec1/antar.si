import { ofDomain } from '@/ha/states'
import type { Entities } from '@/ha/types'
import { bindingsOf } from './bindings'
import type { Item, ItemKind, Layout, Level } from './types'

/*
 * Cameras of the home: items that are a camera (a click on one opens its live picture, ui/CameraViewer.tsx) and camera
 * entities of Home Assistant that are not placed in the plan.
 */

/** Items that are a camera themselves */
export const CAMERA_KINDS: ItemKind[] = ['camera', 'deskCamera', 'doorbell']

const isCamera = (id: string) => id.startsWith('camera.')

/** The camera entity bound to an item (main or extra) */
export const cameraIdOf = (item: Item): string | null => bindingsOf(item).find(isCamera) ?? null

/**
 * Whether a click on the item opens the live picture: a camera with a camera entity, or one that is not connected yet (it
 * shows what it would see in the 3D home). A camera bound only to a plug keeps switching the plug. An intercom shows the
 * camera at the door it is bound to.
 */
export const opensCamera = (item: Item) =>
  (CAMERA_KINDS.includes(item.kind) && (cameraIdOf(item) !== null || !bindingsOf(item).length)) || (item.kind === 'intercom' && cameraIdOf(item) !== null)

export interface CameraRef {
  /** Stable key: the entity id, else the item id */
  key: string
  entityId: string | null
  item: Item | null
  level: Level | null
}

/**
 * Every camera, each once: those placed in the plan first (floor by floor), then the camera entities without a place.
 * loose: also cameras in the plan that have no entity yet (the demo shows what they see).
 */
export function listCameras(layout: Layout | null, entities: Entities, skip: string[] = [], loose = false): CameraRef[] {
  const out = new Map<string, CameraRef>()
  for (const level of layout?.levels ?? [])
    for (const item of level.items) {
      const entityId = cameraIdOf(item)
      if (entityId ? !entities[entityId] : !(loose && CAMERA_KINDS.includes(item.kind) && !bindingsOf(item).length)) continue
      const key = entityId ?? item.id
      const had = out.get(key)
      // One camera on several items (a floodlight with its camera): the item that is the camera itself wins
      if (!had || (had.item && !CAMERA_KINDS.includes(had.item.kind) && CAMERA_KINDS.includes(item.kind))) out.set(key, { key, entityId, item, level })
    }
  for (const { entity_id: id } of ofDomain(entities, 'camera')) if (!out.has(id) && !skip.includes(id)) out.set(id, { key: id, entityId: id, item: null, level: null })
  return [...out.values()]
}
