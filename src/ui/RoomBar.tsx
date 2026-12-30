import { House } from 'lucide-react'
import { isStreetSurface } from '@/model/geometry'
import { activeLevel, useLayout } from '@/model/layoutStore'
import { useView } from '@/scene/camera'
import { t } from '@/i18n'
import { RoomIcon } from './RoomIcon'
import { inkOn } from './tints'
import { heatText, useHeatKind, useHeatRooms } from './useHeat'
import { fmt, useRoomStats } from './useHome'
import { useWheelScrollX } from './useWheelScrollX'

/** Bottom bar: rooms; a click selects the room and moves the camera there. A room's icon glows while a light is on in it; on the heat map it has the room's color. */
export default function RoomBar() {
  const stats = useRoomStats()
  const level = useLayout((s) => activeLevel(s))
  const selection = useLayout((s) => s.selection)
  const select = useLayout((s) => s.select)
  const request = useView((s) => s.request)
  // Street surfaces (road, sidewalk, crosswalk, parking) are not rooms of the home: not in the bar
  const rooms = (level?.rooms ?? []).filter((r) => !isStreetSurface(r))
  // The room list is a horizontal row: a plain mouse wheel scrolls it sideways (ui/useWheelScrollX.ts)
  const row = useWheelScrollX<HTMLDivElement>()
  const whole = selection === null
  const heat = useHeatKind()
  const { rooms: heated, fahrenheit } = useHeatRooms(heat)

  return (
    <nav aria-label={t('Rooms')} className="glass pointer-events-auto absolute inset-x-2 bottom-2 z-30 flex items-center gap-1 rounded-[28px] p-1 sm:inset-x-4 sm:bottom-4">
      <button
        type="button"
        onClick={() => {
          select(null)
          request({ kind: 'house' })
        }}
        className={`flex h-12 shrink-0 touch-manipulation items-center gap-2 rounded-full px-3.5 text-[13.5px] font-semibold transition-colors ${whole ? 'bg-ink text-surface' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'}`}
        title={t('Whole home')}
      >
        <House size={18} />
        <span className="hidden sm:inline">{t('Whole home')}</span>
      </button>
      <div ref={row} data-wheel-row="rooms" className="flex min-w-0 flex-1 gap-1 overflow-x-auto rounded-full [scrollbar-width:none]">
        {rooms.map((r) => {
          const s = stats[r.id]
          const active = selection?.type === 'room' && selection.id === r.id
          const lit = Boolean(s?.lightsOn)
          const warm = heated.find((h) => h.room.id === r.id)
          const value = heat ? (warm?.value == null ? null : heatText(heat, warm.value, fahrenheit)) : s?.temp != null ? `${fmt(s.temp)}°` : null
          return (
            <button
              key={r.id}
              type="button"
              data-room-button={r.id}
              data-lit={lit || undefined}
              onClick={() => {
                select({ type: 'room', id: r.id })
                request({ kind: 'room', id: r.id })
              }}
              className={`flex h-12 shrink-0 touch-manipulation items-center gap-2.5 rounded-full pl-1.5 pr-4 text-[13.5px] transition-colors ${active ? 'bg-ink text-surface' : 'text-ink hover:bg-surface-2'}`}
            >
              <span
                className={`grid size-9 shrink-0 place-items-center rounded-full ${warm ? '' : lit && !heat ? 'bg-sun text-on-sun' : active ? 'bg-surface/15' : 'bg-surface-2 text-ink-2'}`}
                style={warm && { background: warm.color, color: inkOn(warm.color) }}
              >
                <RoomIcon room={r} size={18} />
              </span>
              <span className="font-semibold">{r.name}</span>
              {value && <span className={`text-[13px] tabular-nums ${active ? 'opacity-75' : 'text-ink-2'}`}>{value}</span>}
            </button>
          )
        })}
      </div>
    </nav>
  )
}
