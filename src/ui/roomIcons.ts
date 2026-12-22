import { Bath, BedDouble, Car, CookingPot, DoorOpen, Dumbbell, Fence, Heater, LampDesk, LayoutGrid, type LucideIcon, Package, Sofa, Toilet, ToyBrick, Trees, Umbrella, Utensils, WashingMachine, Waves } from 'lucide-react'
import { roomUseOf, type RoomUse } from '@/model/generate'
import type { Room } from '@/model/types'

/** Icon of a room, from its type (garage, balcony, terrace, garden) or its name in any of the app's languages */
const ICON: Record<RoomUse, LucideIcon> = {
  living: Sofa,
  kitchen: CookingPot,
  dining: Utensils,
  bedroom: BedDouble,
  kids: ToyBrick,
  bathroom: Bath,
  wc: Toilet,
  entrance: DoorOpen,
  office: LampDesk,
  laundry: WashingMachine,
  storage: Package,
  gym: Dumbbell,
  tech: Heater,
  garage: Car,
  balcony: Fence,
  terrace: Umbrella,
  garden: Trees,
  other: LayoutGrid,
}

const byName = new Map<string, LucideIcon>()

export function roomIcon(room: Pick<Room, 'name' | 'type' | 'floor'>): LucideIcon {
  if (room.floor === 'water') return Waves
  if (room.type === 'garage' || room.type === 'balcony' || room.type === 'terrace' || room.type === 'garden') return ICON[room.type]
  let icon = byName.get(room.name)
  if (!icon) byName.set(room.name, (icon = ICON[roomUseOf(room.name)]))
  return icon
}
