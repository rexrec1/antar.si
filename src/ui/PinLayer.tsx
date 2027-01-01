import { createElement, memo, useEffect } from 'react'
import { formatArea, formatSize, useUnits } from '@/model/units'
import { isActive } from '@/ha/derive'
import { useHa } from '@/ha/store'
import { CATALOG } from '@/model/catalog'
import { Copy, FlipHorizontal2, RotateCcw, RotateCw, Trash2 } from 'lucide-react'
import { activeLevel, useLayout } from '@/model/layoutStore'
import { usePlacement } from '@/model/placement'
import { isWallMounted } from '@/model/rules'
import { itemName, itemStateLabel, quickReadings } from './Bindings'
import { hasQuick } from './quickState'
import type { Item, Room } from '@/model/types'
import { isStreetSurface, roomArea } from '@/model/geometry'
import { useBinsLive } from '@/scene/binsLive'
import { kick } from '@/scene/frame'
import { registerLabel } from '@/scene/labels'
import { isTouchPointer, useView } from '@/scene/camera'
import { t, tn } from '@/i18n'
import { LOG_TINT, logFact, logIcon, logTitle } from './logText'
import { onTint } from './tints'
import { heatText, useHeatKind, useHeatRooms } from './useHeat'
import { fmt, useRoomStats } from './useHome'
import { logTag, useHappening } from './useLogView'
import { tick } from './haptics'
import { EdgeGrip, GripBar } from './GripBar'
import { rotateRoom } from './rotateRoom'
import { turnItem } from './turnItem'
import { binNames, openWaste, useWaste } from './waste'
import { binTint } from './WasteChip'
import { useVisits, visitOf } from './visitors'
import { useWide } from './useWide'

/**
 * Cycles the opening direction: left-in -> right-in -> right-out -> left-out -> back to the start. A sliding glass door
 * only switches the side that opens, a double window only in and out.
 */
function nextOpening(item: Item): Pick<Item, 'hinge' | 'swing'> {
  const hinge = item.hinge ?? 'left'
  if (item.kind === 'door' && item.variant === 'sliding') return { hinge: hinge === 'left' ? 'right' : 'left', swing: item.swing ?? 'in' }
  // A double window has no hinge side: only in and out
  if (item.kind === 'window' && item.double) return { hinge, swing: (item.swing ?? 'in') === 'in' ? 'out' : 'in' }
  const swing = item.swing ?? 'in'
  if (swing === 'in') return hinge === 'left' ? { hinge: 'right', swing: 'in' } : { hinge: 'right', swing: 'out' }
  return hinge === 'right' ? { hinge: 'left', swing: 'out' } : { hinge: 'left', swing: 'in' }
}

/** Container whose position LabelProjector writes every frame; first: where two tags touch the others make way for it */
function Anchor({ id, first, children }: { id: string; first?: boolean; children: React.ReactNode }) {
  return (
    <div
      data-first={first || undefined}
      ref={(el) => {
        registerLabel(id, el)
        return () => registerLabel(id, null)
      }}
      className="absolute left-0 top-0 transition-opacity duration-200 will-change-transform"
      style={{ transform: 'translate3d(-9999px, -9999px, 0)' }}
    >
      {children}
    </div>
  )
}

/** On the heat map: the color and the value of a room, to be read from across the room. On a phone only the values have room */
const HeatTag = memo(function HeatTag({ room, value, color }: { room: Room; value: string | null; color: string }) {
  return (
    <Anchor id={`room-${room.id}`} first={value !== null}>
      <div data-room-tag={room.id} data-heat-tag className={`${value ? 'flex' : 'hidden sm:flex'} items-center gap-2 whitespace-nowrap rounded-full border border-[var(--glass-border)] bg-[var(--surface)] py-1.5 pl-2 pr-3.5 shadow-sm backdrop-blur`}>
        <span className="size-4 rounded-full border border-ink/20" style={{ background: color }} />
        <span className="hidden text-[12px] font-semibold text-ink-2 sm:inline">{room.name}</span>
        {value && <span className="text-[17px] font-semibold leading-5 tabular-nums text-ink">{value}</span>}
      </div>
    </Anchor>
  )
})

const SIDES = ['left', 'right', 'back', 'front'] as const

const RoomTag = memo(function RoomTag({ room, temp, humidity, lightsOn, edit, selected }: { room: Room; temp?: number | null; humidity?: number | null; lightsOn?: number; edit: boolean; selected: boolean }) {
  const units = useUnits()
  const tag = (
      <div data-room-tag={room.id} className="flex items-center gap-2 whitespace-nowrap rounded-full border border-[var(--glass-border)] bg-[var(--surface)] py-1 pl-3 pr-3 shadow-sm backdrop-blur">
        <span className="text-[12px] font-semibold text-ink">{room.name}</span>
        {edit ? (
          <span className="hidden text-[11px] tabular-nums text-ink-3 sm:inline">
            {room.parts?.length ? formatArea(roomArea(room), units, 1) : formatSize(room.w, room.d, units, 2, 2)}
          </span>
        ) : (
          <>
            {temp != null && <span className="text-[11px] tabular-nums text-ink-2">{fmt(temp)}°</span>}
            {humidity != null && <span className="text-[11px] tabular-nums text-ink-3">{t('{percent}%', { percent: fmt(humidity, 0) })}</span>}
            {!!lightsOn && <span className="size-2 rounded-full bg-sun shadow-[0_0_8px] shadow-sun" title={tn(lightsOn, '{count} light on', '{count} lights on')} />}
          </>
        )}
      </div>
  )
  if (!edit || !selected) return <Anchor id={`room-${room.id}`}>{tag}</Anchor>
  return (
    <>
      <Anchor id={`room-${room.id}`}>
        <div className="flex flex-col items-center gap-1.5">
          {tag}
          <GripBar what={{ type: 'room', id: room.id }} onTurn={(dir) => rotateRoom(room.id, dir)} />
        </div>
      </Anchor>
      {[-1, ...(room.parts ?? []).map((_, i) => i)].flatMap((part) =>
        SIDES.map((edge) => (
          <Anchor key={`${part}-${edge}`} id={`edge-${part}-${edge}`}>
            <EdgeGrip what={{ type: 'edge', id: room.id, part, edge }} />
          </Anchor>
        )),
      )}
    </>
  )
})

function SelectedTag() {
  const item = useLayout((s) => {
    if (s.selection?.type !== 'item') return null
    const id = s.selection.id
    return activeLevel(s)?.items.find((i) => i.id === id) ?? null
  })
  const edit = useLayout((s) => s.mode === 'edit')
  const moving = usePlacement((s) => (item && s.moving?.id === item.id ? s.moving : null))
  const entity = useHa((s) => (item?.entityId ? s.entities[item.entityId] : undefined))
  const entities = useHa((s) => (item ? s.entities : null))
  const wide = useWide()
  if (!item || !entities) return null
  // In view mode an item with a quick pill has no status tag: the pill takes its place (one card above the item; ui/quickState.ts)
  if (!edit && hasQuick(item, entities)) return null
  const readings = quickReadings(item, entities)
  const name = itemName(item, entity)
  const L = useLayout.getState()
  // Nothing to flip on a fixed window or a doorless wall opening
  const flips = (item.kind === 'door' && item.variant !== 'opening') || (item.kind === 'window' && !item.fixed)
  const flip = () => L.updateItem(item.id, nextOpening(item))
  const act = 'pointer-events-auto grid size-8 touch-manipulation place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink'

  // On a touch screen the buttons stand below the item, where the hand does not cover it (ui/GripBar.tsx); they have to stay while
  // a finger moves it. What hangs on a wall faces the room by itself, its height is what one changes
  const hangs = isWallMounted(item.kind, item.variant, item.mount)
  const turns = !hangs && item.kind !== 'door'
  const grip = edit && (
    <Anchor id="selected-grip">
      <GripBar what={{ type: 'item', id: item.id }} height={hangs} onFlip={flips ? flip : undefined} onTurn={turns ? (dir) => turnItem(item.id, dir * 90) : undefined} />
    </Anchor>
  )

  // The grip stays the same element whatever stands above the item: a finger holds it
  let tag: React.ReactNode = null
  if (moving && !moving.ok)
    tag = (
      <Anchor id="selected-item">
        <div className="whitespace-nowrap rounded-full bg-miss px-3 py-1.5 text-[12px] font-semibold text-on-tint shadow-md">
          {name} · {moving.reason}
        </div>
      </Anchor>
    )
  // On a narrow screen the card below says what it is (ui/EditPeek.tsx)
  else if (!edit || wide)
    tag = (
      <Anchor id="selected-item">
        <div className="flex flex-col items-center gap-1.5">
          {edit && !moving && (
            <div className="glass flex items-center gap-0.5 rounded-full p-1 pointer-coarse:hidden" onPointerDown={(e) => e.stopPropagation()}>
              <button type="button" className={act} title={t('Rotate left (⇧R)')} onClick={() => turnItem(item.id, -90)}>
                <RotateCcw size={15} />
              </button>
              <button type="button" className={act} title={t('Rotate right (R)')} onClick={() => turnItem(item.id, 90)}>
                <RotateCw size={15} />
              </button>
              {flips && (
                <button type="button" className={act} title={t('Flip the opening direction')} onClick={flip}>
                  <FlipHorizontal2 size={15} />
                </button>
              )}
              <button type="button" className={act} title={t('Duplicate')} onClick={() => L.duplicateItem(item.id)}>
                <Copy size={15} />
              </button>
              <button type="button" className={`${act} hover:!text-miss`} title={t('Delete (Delete key)')} onClick={() => L.deleteItem(item.id)}>
                <Trash2 size={15} />
              </button>
            </div>
          )}
          <div data-selected-tag={item.id} className="flex items-center gap-2 whitespace-nowrap rounded-full border border-brand bg-[var(--surface-solid)] py-1 pl-1 pr-3 shadow-md">
            <span className={`size-5 rounded-full ${entity ? (isActive(entity) ? 'bg-sun' : 'bg-ink-3') : 'bg-line'}`} />
            <span className="text-[12px] font-semibold text-ink">{name}</span>
            {entity && <span className="text-[11px] text-ink-2">· {itemStateLabel(item, entity)}</span>}
            {readings.length > 0 && <span className="text-[11px] tabular-nums text-ink-2">· {readings.join(' · ')}</span>}
          </div>
        </div>
      </Anchor>
    )
  return (
    <>
      {tag}
      {grip}
    </>
  )
}

/** Status text above the placement ghost: "drop" or "click" when the spot is valid, else the reason */
function GhostTag() {
  const target = usePlacement((s) => s.target)
  const result = usePlacement((s) => s.result)
  const via = usePlacement((s) => s.via)
  if (!target) return null
  const label = target.type === 'room' ? target.preset.label : CATALOG[target.kind].label
  // A finger that lets go places it, and it has no R key
  const touch = isTouchPointer()
  return (
    <Anchor id="ghost">
      {result && (
        <div
          className={`whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-semibold shadow-md ${
            result.ok ? 'bg-[var(--surface-solid)] text-ink ring-2 ring-ok' : 'bg-miss text-on-tint'
          }`}
        >
          {label} · {result.ok ? (via === 'drag' || touch ? t('drop to place') : t('click to place')) : result.reason}
          {result.ok && !touch && (target.type === 'item' || target.preset.parts) && <span className="ml-2 text-[10.5px] font-medium text-ink-3">{t('R to rotate')}</span>}
        </div>
      )}
    </Anchor>
  )
}

/** The house log at a moment of the past: what is just happening, at the place where it happens */
function LogTag() {
  const x = useHappening()
  const here = useLayout((s) => !x?.level || x.level.id === s.levelId)
  const visits = useVisits()
  useEffect(() => {
    logTag.entry = x
    kick()
  }, [x])
  if (!x || !here) return null
  const tint = x.danger ? 'var(--miss)' : LOG_TINT[x.kind]
  // Who rang looks out of the tag
  const visit = visitOf(x, visits)
  return (
    <Anchor id="log-event">
      <div key={x.key} data-log-tag={x.what} className={`max-w-[min(300px,80vw)] overflow-hidden bg-ink text-surface shadow-lg [animation:pop-in_220ms_cubic-bezier(0.2,0.8,0.2,1)_both] ${visit ? 'w-56 rounded-[22px]' : 'rounded-full'}`}>
        {visit && <img src={visit.thumb} alt="" className="aspect-video w-full object-cover" />}
        <div className="flex items-center gap-2 whitespace-nowrap py-1.5 pl-1.5 pr-3.5">
          <span className="grid size-7 shrink-0 place-items-center rounded-full" style={{ background: tint, color: onTint(tint) }}>
            {createElement(logIcon(x), { size: 15 })}
          </span>
          <span className="truncate text-[13px] font-semibold">{logTitle(x)}</span>
          <span className="shrink-0 text-[13px] opacity-75">{logFact(x)}</span>
        </div>
      </div>
    </Anchor>
  )
}

/**
 * The evening before a waste collection: above the bins in front of the house, what has to be done. The names of the rooms make
 * way for it and for the bins below it; a press opens the list, like one on a bin. Its lower half is empty, so that the tip
 * of the pill stands at the point the label belongs to, and no name covers the bins.
 */
function BinsTag() {
  const here = useBinsLive((s) => s.tag !== null)
  const next = useWaste((s) => s.next)
  // On the heat map only the values count, and under the dashboard nothing can be pressed
  const heat = useHeatKind()
  const covered = useView((s) => s.dashboard)
  if (!here || !next || heat || covered) return null
  const tint = binTint(next.bins[0].kind)
  return (
    <Anchor id="waste-bins">
      <div className="flex flex-col items-center pb-[41px] [animation:pop-in_220ms_cubic-bezier(0.2,0.8,0.2,1)_both]">
        <button
          type="button"
          data-bins-tag
          title={binNames(next)}
          onClick={() => (tick(), openWaste())}
          className="reach pointer-events-auto flex h-9 max-w-[min(300px,80vw)] touch-manipulation items-center gap-2 whitespace-nowrap rounded-full bg-ink pl-1 pr-3.5 text-surface shadow-lg"
        >
          <span className="grid size-7 shrink-0 place-items-center rounded-full" style={{ background: tint, color: onTint(tint) }}>
            <Trash2 size={15} strokeWidth={2.2} />
          </span>
          <span className="truncate text-[13px] font-semibold">{t('Put the bins out')}</span>
        </button>
        <span className="-mt-[5px] size-2.5 rotate-45 rounded-[2px] bg-ink" />
      </div>
    </Anchor>
  )
}

/** Label layer above the 3D scene and below the UI */
export default function PinLayer() {
  const stats = useRoomStats()
  const level = useLayout((s) => activeLevel(s))
  const edit = useLayout((s) => s.mode === 'edit')
  const picked = useLayout((s) => (s.selection?.type === 'room' ? s.selection.id : null))
  // While placing, the ghost's tag stands out: room tags fade and the selection tag hides
  const placing = usePlacement((s) => Boolean(s.target))
  // Room names can be turned off for view mode (MapControls > #labels-toggle): from afar they crowd the home
  const labels = useView((s) => s.labels)
  const heat = useHeatKind()
  const { rooms, fahrenheit } = useHeatRooms(heat)
  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      <div className={`transition-opacity duration-200 ${placing ? 'opacity-25' : ''}`}>
        {/* Street surfaces (road, sidewalk, crosswalk, parking) show no name in view mode; in edit mode they show with their size */}
        {heat
          ? rooms.map(({ room, value, color }) => <HeatTag key={room.id} room={room} value={value == null ? null : heatText(heat, value, fahrenheit)} color={color} />)
          : (level?.rooms ?? [])
              .filter((r) => edit || (labels && !isStreetSurface(r)))
              .map((r) => (
                <RoomTag key={r.id} room={r} temp={stats[r.id]?.temp} humidity={stats[r.id]?.humidity} lightsOn={stats[r.id]?.lightsOn} edit={edit} selected={r.id === picked} />
              ))}
      </div>
      {!placing && <SelectedTag />}
      <LogTag />
      <BinsTag />
      <GhostTag />
    </div>
  )
}
