import { inRoom } from '@/model/geometry'
import { useLayout } from '@/model/layoutStore'
import type { Item, Level, Room } from '@/model/types'
import { useView } from '@/scene/camera'

/** Shows an item in the 3D home and opens its card: closes the Dashboard and changes the floor when it is on another one */
export function goToItem(item: Item, level: Level, room: Room | undefined = level.rooms.find((r) => inRoom(r, item.x, item.z))) {
  const L = useLayout.getState()
  const v = useView.getState()
  if (v.dashboard) v.setDashboard(false)
  if (L.levelId !== level.id) L.setLevel(level.id)
  L.select({ type: 'item', id: item.id })
  if (room) v.request({ kind: 'room', id: room.id })
}
