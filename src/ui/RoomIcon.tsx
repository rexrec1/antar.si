import type { LucideProps } from 'lucide-react'
import { createElement } from 'react'
import type { Room } from '@/model/types'
import { roomIcon } from './roomIcons'

/** Icon of a room, from what the room is used for (ui/roomIcons.ts) */
export const RoomIcon = ({ room, ...props }: { room: Pick<Room, 'name' | 'type' | 'floor'> } & LucideProps) => createElement(roomIcon(room), props)
