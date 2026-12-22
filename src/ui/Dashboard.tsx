import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Camera,
  Check,
  ChevronDown,
  Droplets,
  Eye,
  EyeOff,
  Flame,
  GripVertical,
  House,
  Lightbulb,
  Lock,
  LockOpen,
  Minus,
  Pause,
  Play,
  Plug,
  Plus,
  Power,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  Sun,
  Thermometer,
  Timer,
  Users,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { createContext, Fragment, useContext, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useTodoLists } from '@/ha/agenda'
import { canToggle, coverCommand, MOMENTARY, mediaPlayPause, setBrightness, setTemperature, switchLights, toggle } from '@/ha/actions'
import { deviceClass, domainOf, friendlyName, isActive, isReading, isUnavailable, num, roleLabel, stateLabel, supportsBrightness } from '@/ha/derive'
import { needsHold } from '@/ha/guard'
import { useHa } from '@/ha/store'
import type { HassEntity } from '@/ha/types'
import { t, tc, tn } from '@/i18n'
import { averageTemp } from '@/model/air'
import { bindingsOf, itemLightIds } from '@/model/bindings'
import { arrange, isHidden, isPinned, isRowHidden, place, roomKey, rowOrder, step, stepPin, stepRow, toggleHidden, togglePin, toggleRow } from '@/model/dashboardLayout'
import { energyNow } from '@/model/energy'
import { inRoom, isOutdoor, isStreetSurface } from '@/model/geometry'
import { activeHomeId, homesOf, levelName, useLayout } from '@/model/layoutStore'
import { isAway } from '@/model/persons'
import type { DashboardLayout, Item, ItemKind, Level, Room } from '@/model/types'
import { useView } from '@/scene/camera'
import { Agenda, listIcon, TodoList } from './Agenda'
import { AlarmControl, alarmTone } from './AlarmControl'
import { BigSlider } from './BigSlider'
import { itemName } from './Bindings'
import { CameraPreview } from './CameraPreview'
import { useCameras } from './cameraState'
import { EnergyList, mainPower, powerText } from './Energy'
import { tick } from './haptics'
import { HoldButton } from './HoldButton'
import { KIND_ICON } from './kindIcons'
import PeopleRows from './PeopleRows'
import { RoomIcon } from './RoomIcon'
import { RoutineButtons } from './RoutineDialog'
import { nameIn } from './shortName'
import { guarded } from './pin'
import { Switch } from './Switch'
import { TimerList } from './Timers'
import { inkOn, lightFill, tintIn, tintOf } from './tints'
import { clockText, dayText, useClock } from './useClock'
import { useCameraList } from './useCameraList'
import { areaEntities, fmt, itemsOf, roomAir, useHomeLists, useRoles } from './useHome'

/*
 * Dashboard: the "Dashboard" tab of the top bar. The rooms of every floor as cards, with a direct control on each device
 * row (on/off, brightness, target temperature, cover open/stop/close, play/pause, lock); a summary and quick actions on
 * top (all lights, favorites, scenes), and on the side security, cameras, energy, media, people and devices not in the
 * plan. Columns drop as the screen narrows; everything stays reachable by scrolling. Clicking a device name selects it in
 * the 3D view.
 *
 * Customize: cards move by dragging their handle (or with the arrows), cards, summary tiles, device rows and scenes can be
 * hidden, and devices pinned with the star gather in the Favorites card. The arrangement is saved with the home
 * (Layout.dashboard, model/dashboardLayout.ts) and syncs like the plan. Hidden things stay visible, dimmed, while
 * customizing, so they can be shown again.
 */

/** Customizing state shared by the cards and rows */
interface DashEditState {
  editing: boolean
  dash: DashboardLayout | undefined
  drag: { key: string; section: string; over: string | null } | null
  setDrag: (d: DashEditState['drag'] | ((d: DashEditState['drag']) => DashEditState['drag'])) => void
}
const DashEdit = createContext<DashEditState>({ editing: false, dash: undefined, drag: null, setDrag: () => {} })
const update = (fn: (d: DashboardLayout) => DashboardLayout) => useLayout.getState().updateDashboard(fn)

const toolBtn = 'grid size-9 shrink-0 touch-manipulation place-items-center rounded-full bg-surface text-ink-2 shadow-sm ring-1 ring-line hover:text-ink pointer-coarse:size-11'
function Tool({ label, onClick, children, data }: { label: string; onClick: () => void; children: ReactNode; data?: string }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className={toolBtn} {...(data ? { [data]: '' } : {})}>
      {children}
    </button>
  )
}

/**
 * A card while customizing: a tool strip above it (drag handle, earlier, later, hide or show). `keys` are the cards of its
 * section (cards move only among their section: rooms of one floor, the side column, the top cards). Hidden cards are not
 * drawn outside customizing.
 */
function CardFrame({ k, section, keys, children }: { k: string; section: string; keys: string[]; children: ReactNode }) {
  const { editing, dash, drag, setDrag } = useContext(DashEdit)
  const hidden = isHidden(dash, k)
  if (!editing) return hidden ? null : <>{children}</>
  const over = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-dash-card]')
    return el && el.dataset.dashSection === section && el.dataset.dashCard !== k ? el.dataset.dashCard! : null
  }
  return (
    <div
      data-dash-card={k}
      data-dash-section={section}
      data-dash-hidden={hidden ? '1' : undefined}
      className={`grid gap-1.5 rounded-3xl transition-opacity ${drag?.over === k ? 'ring-2 ring-brand ring-offset-2 ring-offset-transparent' : ''} ${drag?.key === k ? 'opacity-40' : hidden ? 'opacity-55' : ''}`}
    >
      <div className="flex items-center justify-end gap-1">
        {hidden && <span className="mr-auto pl-1 text-[11.5px] font-semibold text-ink-3">{t('Hidden')}</span>}
        <button
          type="button"
          data-dash-grip
          aria-label={t('Drag to move')}
          title={t('Drag to move')}
          className={`${toolBtn} cursor-grab touch-none active:cursor-grabbing`}
          onPointerDown={(ev) => {
            ev.preventDefault()
            ev.currentTarget.setPointerCapture(ev.pointerId)
            setDrag({ key: k, section, over: null })
          }}
          onPointerMove={(ev) => {
            if (drag?.key !== k) return
            // Near the top or bottom edge the Dashboard scrolls while dragging
            const box = document.getElementById('dashboard')
            if (box && ev.clientY < 90) box.scrollBy(0, -14)
            else if (box && ev.clientY > window.innerHeight - 90) box.scrollBy(0, 14)
            const target = over(ev.clientX, ev.clientY)
            setDrag((d) => (d && d.over !== target ? { ...d, over: target } : d))
          }}
          onPointerUp={() => {
            const target = drag?.key === k ? drag.over : null
            setDrag(null)
            if (target) update((d) => ({ ...d, order: place(d.order, keys, k, target) }))
          }}
          onPointerCancel={() => setDrag(null)}
        >
          <GripVertical size={15} />
        </button>
        <Tool label={t('Move earlier')} onClick={() => update((d) => ({ ...d, order: step(d.order, keys, k, -1) }))}>
          <ArrowUp size={14} />
        </Tool>
        <Tool label={t('Move later')} onClick={() => update((d) => ({ ...d, order: step(d.order, keys, k, 1) }))}>
          <ArrowDown size={14} />
        </Tool>
        <Tool label={hidden ? t('Show') : t('Hide')} onClick={() => update((d) => toggleHidden(d, k))} data="data-dash-hide">
          {hidden ? <Eye size={14} /> : <EyeOff size={14} />}
        </Tool>
      </div>
      {children}
    </div>
  )
}

/** Tools of a device row while customizing: pin to favorites; in a room card also earlier, later, hide */
interface RowTools {
  up?: () => void
  down?: () => void
  hide?: () => void
  hidden?: boolean
}

const cardCls = 'glass rounded-3xl p-4'
const h2 = 'mb-2.5 flex items-center gap-2 px-1 text-[15px] font-semibold text-ink'

const round = 'grid size-10 shrink-0 touch-manipulation place-items-center rounded-full bg-surface-2 text-ink-2 transition-colors hover:text-ink pointer-coarse:size-11'
const word = 'flex h-10 shrink-0 touch-manipulation items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold pointer-coarse:h-11'

/** What a stray touch must not do (ha/guard.ts): a small held button at the end of the row */
const Hold = ({ label, Icon, tint, onHold }: { label: string; Icon: LucideIcon; tint: string; onHold: () => void }) => (
  <span className="w-fit max-w-44 shrink-0">
    <HoldButton label={label} Icon={Icon} tint={tint} onHold={onHold} className="h-10 rounded-full !px-3.5 !text-[13px] pointer-coarse:h-11" />
  </span>
)

/** Control at the end of a row, by entity domain. */
function RowControl({ e, tint, kind }: { e: HassEntity; tint: string; kind?: ItemKind }) {
  const d = domainOf(e.entity_id)
  const on = isActive(e)
  const run = () => {
    tick()
    void toggle(e)
  }
  if (isUnavailable(e)) return <span className="text-[12.5px] text-ink-3">{t('Unavailable')}</span>
  if (d === 'climate') {
    const target = num(e.attributes.temperature)
    const step = num(e.attributes.target_temp_step) ?? 0.5
    return (
      <div className="flex items-center gap-1">
        {target != null && (
          <>
            <button type="button" className={round} aria-label={t('Lower target')} onClick={() => (tick(), setTemperature(e, target - step))}>
              <Minus size={17} />
            </button>
            <span className="w-12 text-center text-[15px] font-semibold tabular-nums">{fmt(target)}°</span>
            <button type="button" className={round} aria-label={t('Raise target')} onClick={() => (tick(), setTemperature(e, target + step))}>
              <Plus size={17} />
            </button>
          </>
        )}
        <span className="ml-1.5">
          <Switch on={on} tint={tint} onChange={run} label={t('Turn climate on or off')} />
        </span>
      </div>
    )
  }
  if (d === 'cover') {
    if (needsHold(e, kind)) return <Hold label={t('Hold to open')} Icon={ArrowUp} tint="var(--cover)" onHold={() => coverCommand(e, 'open_cover')} />
    return (
      <div className="flex items-center gap-1">
        <button type="button" className={round} aria-label={tc('action', 'Open')} onClick={() => (tick(), coverCommand(e, 'open_cover'))}>
          <ArrowUp size={17} />
        </button>
        <button type="button" className={round} aria-label={t('Stop')} onClick={() => (tick(), coverCommand(e, 'stop_cover'))}>
          <Square size={13} />
        </button>
        <button type="button" className={round} aria-label={t('Close')} onClick={() => (tick(), coverCommand(e, 'close_cover'))}>
          <ArrowDown size={17} />
        </button>
      </div>
    )
  }
  if (d === 'lock') {
    if (needsHold(e)) return <Hold label={t('Hold to unlock')} Icon={LockOpen} tint="var(--miss)" onHold={() => void toggle(e)} />
    return (
      <button type="button" onClick={run} className={`${word} bg-ok-50 text-ok`}>
        <Lock size={15} />
        {tc('action', 'Lock')}
      </button>
    )
  }
  if (d === 'media_player') {
    return (
      <div className="flex items-center gap-2.5">
        {on && (
          <button type="button" className={round} aria-label={e.state === 'playing' ? t('Pause') : t('Play')} onClick={() => (tick(), mediaPlayPause(e))}>
            {e.state === 'playing' ? <Pause size={17} /> : <Play size={17} />}
          </button>
        )}
        <Switch on={on} tint={tint} onChange={run} label={t('Turn on or off')} />
      </div>
    )
  }
  if (MOMENTARY.includes(d)) {
    return (
      <button type="button" onClick={run} className={`${word} bg-surface-2 text-ink hover:bg-brand hover:text-on-brand`}>
        {t('Run')}
      </button>
    )
  }
  if (d === 'vacuum' || d === 'lawn_mower') {
    return (
      <button type="button" onClick={run} className={`${word} bg-surface-2 text-ink hover:bg-brand hover:text-on-brand`}>
        {on ? t('To dock') : t('Start')}
      </button>
    )
  }
  if (canToggle(e)) {
    if (needsHold(e, kind)) return <Hold label={d === 'siren' ? t('Hold to turn on') : t('Hold to open')} Icon={Power} tint={tint} onHold={() => void toggle(e)} />
    return <Switch on={on} tint={tint} onChange={run} label={t('Turn on or off')} />
  }
  return <span className="max-w-32 truncate text-right text-[15px] font-semibold tabular-nums">{stateLabel(e)}</span>
}

/** A device row: icon, name, state, control; a brightness slider below a light that is on. */
function DeviceRow({ e, item, room, Icon, onOpen, tools }: { e: HassEntity; item?: Item; room?: Room; Icon: LucideIcon; onOpen?: () => void; tools?: RowTools }) {
  const { editing, dash } = useContext(DashEdit)
  const pinned = isPinned(dash, e.entity_id)
  const on = isActive(e)
  const reading = isReading(e)
  const light = domainOf(e.entity_id) === 'light' && on && supportsBrightness(e)
  // The item's main entity shows the item's name, extras (like the light behind a TV) their own name
  const name = nameIn(item && item.entityId === e.entity_id ? itemName(item, e) : friendlyName(e), room)
  const tint = tintIn(item, e)
  return (
    <div className={`grid grid-cols-1 gap-1 rounded-2xl p-1 ${tools?.hidden ? 'opacity-50' : ''}`} data-dash-row={e.entity_id} data-dash-row-hidden={tools?.hidden ? '1' : undefined}>
      <div className="flex min-h-12 items-center gap-2.5">
        <button type="button" onClick={onOpen} disabled={!onOpen || editing} className="flex min-w-0 flex-1 touch-manipulation items-center gap-3 text-left disabled:cursor-default">
          <span className={`grid size-10 shrink-0 place-items-center rounded-full ${on && !reading ? 'tinted' : 'bg-surface-2 text-ink-3'}`} style={{ '--tint': tint } as CSSProperties}>
            <Icon size={18} strokeWidth={2.1} />
          </span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-[13.5px] font-semibold text-ink">{name}</span>
            <span className="block truncate text-[12.5px] text-ink-3">{reading ? roleLabel(e) : stateLabel(e)}</span>
          </span>
        </button>
        {editing ? (
          // While customizing the controls step aside: no device is switched by accident
          <div className="flex items-center gap-1" data-dash-row-tools>
            <Tool label={pinned ? t('Remove from favorites') : t('Pin to favorites')} onClick={() => update((d) => togglePin(d, e.entity_id))} data="data-dash-pin">
              <Star size={15} className={pinned ? 'fill-sun text-sun' : ''} />
            </Tool>
            {tools?.up && (
              <Tool label={t('Move earlier')} onClick={tools.up}>
                <ArrowUp size={15} />
              </Tool>
            )}
            {tools?.down && (
              <Tool label={t('Move later')} onClick={tools.down}>
                <ArrowDown size={15} />
              </Tool>
            )}
            {tools?.hide && (
              <Tool label={tools.hidden ? t('Show') : t('Hide')} onClick={tools.hide} data="data-dash-row-hide">
                {tools.hidden ? <Eye size={15} /> : <EyeOff size={15} />}
              </Tool>
            )}
          </div>
        ) : (
          <RowControl e={e} tint={tint} kind={item?.kind} />
        )}
      </div>
      {light && !editing && (
        <BigSlider
          size="sm"
          label={t('Brightness')}
          Icon={Sun}
          value={((num(e.attributes.brightness) ?? 255) / 255) * 100}
          min={1}
          color={lightFill(e)}
          ink={inkOn(lightFill(e))}
          onSet={(v) => void setBrightness(e, v)}
        />
      )}
    </div>
  )
}

/** Main entities of the room's items (controllable ones first) and the room's lights. */
function roomDevices(room: Room, level: Level, entities: Record<string, HassEntity>) {
  const items = itemsOf(level, room.id)
  const seen = new Set<string>()
  const rows: { e: HassEntity; item: Item }[] = []
  for (const it of items) {
    for (const id of bindingsOf(it)) {
      const e = entities[id]
      if (!e || seen.has(id)) continue
      // Sensors among the extras (temperature, humidity, battery...) go to the room header; rows only for main or controllable entities
      if (id !== it.entityId && !canToggle(e)) continue
      seen.add(id)
      rows.push({ e, item: it })
    }
  }
  rows.sort((a, b) => Number(isReading(a.e)) - Number(isReading(b.e)))
  const lights = [...new Set(items.flatMap(itemLightIds))].map((id) => entities[id]).filter((e): e is HassEntity => Boolean(e))
  return { rows, lights }
}

function RoomCard({ room, level, entities, areaEnts, onOpen }: { room: Room; level: Level; entities: Record<string, HassEntity>; areaEnts: HassEntity[]; onOpen: (item: Item) => void }) {
  const { editing, dash } = useContext(DashEdit)
  const { rows: all, lights } = useMemo(() => roomDevices(room, level, entities), [room, level, entities])
  const card = roomKey(room.id)
  const keyOf = (r: { e: HassEntity; item: Item }) => `${r.item.id}|${r.e.entity_id}`
  const keys = all.map(keyOf)
  const at = new Map(all.map((r) => [keyOf(r), r]))
  const rows = arrange(keys, rowOrder(dash, card))
    .filter((k) => editing || !isRowHidden(dash, card, k))
    .map((k) => at.get(k)!)
  const { temp, humidity: hum } = useMemo(() => roomAir(room, level, entities, areaEnts), [room, level, entities, areaEnts])
  const lightsOn = lights.filter(isActive)
  return (
    <section className={cardCls} data-dash-room={room.name}>
      <div className="mb-2 flex items-center gap-3 px-1">
        <span className={`grid size-10 shrink-0 place-items-center rounded-full ${lightsOn.length ? 'bg-sun text-on-sun' : 'bg-surface-2 text-ink-2'}`}>
          <RoomIcon room={room} size={19} strokeWidth={2.1} />
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-[16px] font-semibold">{room.name}</span>
          {hum != null && (
            <span className="flex items-center gap-1 text-[12.5px] tabular-nums text-ink-3" title={t('Humidity')}>
              <Droplets size={13} />
              {t('{value}%', { value: fmt(hum, 0) })}
            </span>
          )}
        </span>
        {temp != null && (
          <span className="shrink-0 text-[20px] font-semibold tabular-nums" title={t('Temperature')}>
            {fmt(temp)}°
          </span>
        )}
      </div>
      {lights.length > 0 && (
        <div className="mb-1 flex min-h-12 items-center gap-3 rounded-2xl bg-surface-2 py-2 pl-4 pr-3">
          <Lightbulb size={18} className={lightsOn.length ? 'text-sun' : 'text-ink-3'} />
          <span className="flex-1 text-[13px] font-medium text-ink-2">{tn(lights.length, '{on}/{count} light on', '{on}/{count} lights on', { on: lightsOn.length })}</span>
          {!editing && (
            <Switch
              on={lightsOn.length > 0}
              tint="var(--sun)"
              label={lightsOn.length ? t('Turn all off') : t('Turn all on')}
              onChange={() => {
                tick()
                switchLights((lightsOn.length ? lightsOn : lights).map((l) => l.entity_id), !lightsOn.length)
              }}
            />
          )}
        </div>
      )}
      {rows.length === 0 ? (
        <p className="px-1 py-2 text-[13px] text-ink-3">{t('No bound devices in this room.')}</p>
      ) : (
        <div className="grid grid-cols-1 gap-0.5">
          {rows.map((r) => {
            const k = keyOf(r)
            const tools: RowTools = {
              up: () => update((d) => stepRow(d, card, keys, k, -1)),
              down: () => update((d) => stepRow(d, card, keys, k, 1)),
              hide: () => update((d) => toggleRow(d, card, k)),
              hidden: isRowHidden(dash, card, k),
            }
            return <DeviceRow key={`${r.item.id}-${r.e.entity_id}`} e={r.e} item={r.item} room={room} Icon={KIND_ICON[r.item.kind]} onOpen={() => onOpen(r.item)} tools={tools} />
          })}
        </div>
      )}
    </section>
  )
}

/** Order of the card (cards appear in this order when the Dashboard opens) */
const rise = (i: number): CSSProperties => ({ '--i': i }) as CSSProperties

/**
 * Masonry layout: each card goes into the shortest column, so no gap stays under a short card next to a long one. The
 * column count comes from the container width (three from 1000 px, two from 620 px). A card's height is estimated from its
 * rows, so cards do not move when a device is switched on or off.
 */
function Masonry({ items }: { items: { key: string; weight: number; node: ReactNode }[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const [cols, setCols] = useState(2)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const set = (w: number) => setCols(w >= 1000 ? 3 : w >= 620 ? 2 : 1)
    set(el.clientWidth)
    const ro = new ResizeObserver(([e]) => set(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const columns: { h: number; list: typeof items }[] = Array.from({ length: cols }, () => ({ h: 0, list: [] }))
  for (const it of items) {
    // Shortest column (the left one on a tie)
    const c = columns.reduce((m, x) => (x.h < m.h - 1 ? x : m), columns[0])
    c.list.push(it)
    c.h += it.weight
  }
  return (
    <div ref={ref} className="flex items-start gap-3" data-masonry={cols}>
      {columns.map((c, i) => (
        <div key={i} className="flex min-w-0 flex-1 flex-col gap-3">
          {c.list.map((it) => (
            <Fragment key={it.key}>{it.node}</Fragment>
          ))}
        </div>
      ))}
    </div>
  )
}

/** Estimated height of a room card (px): header, light strip, rows (a bit more for lights that may get a brightness slider) */
function roomWeight(room: Room, level: Level, entities: Record<string, HassEntity>) {
  const { rows, lights } = roomDevices(room, level, entities)
  const dim = rows.filter((r) => domainOf(r.e.entity_id) === 'light' && supportsBrightness(r.e)).length
  return 82 + (lights.length ? 52 : 0) + Math.max(1, rows.length) * 58 + dim * 24
}

/** Side card: title and rows */
function SideCard({ title, Icon, children }: { title: string; Icon: LucideIcon; children: React.ReactNode }) {
  return (
    <section className={cardCls}>
      <p className={h2}>
        <Icon size={17} className="text-ink-3" />
        {title}
      </p>
      <div className="grid grid-cols-1 gap-1">{children}</div>
    </section>
  )
}

/** The room cards of one floor, in the saved order; they move among themselves */
function LevelRooms({ level, entities, byArea, onOpen }: { level: Level; entities: Record<string, HassEntity>; byArea: Map<string, HassEntity[]>; onOpen: (item: Item) => void }) {
  const { editing, dash } = useContext(DashEdit)
  // Street surfaces and outdoor areas without devices (garden, neighbor's lot) are not on the Dashboard
  const rooms = level.rooms.filter((r) => !isStreetSurface(r) && (!isOutdoor(r) || roomDevices(r, level, entities).rows.length > 0))
  const keys = rooms.map((r) => roomKey(r.id))
  const at = new Map(rooms.map((r) => [roomKey(r.id), r]))
  const shown = arrange(keys, dash?.order).filter((k) => editing || !isHidden(dash, k))
  return (
    <Masonry
      items={shown.map((k, i) => {
        const r = at.get(k)!
        return {
          key: r.id,
          weight: roomWeight(r, level, entities) + (editing ? 42 : 0),
          node: (
            <div className="dash-rise" style={rise(3 + i)} data-dash-pos={i}>
              <CardFrame k={k} section={`level:${level.id}`} keys={keys}>
                <RoomCard room={r} level={level} entities={entities} areaEnts={r.areaId ? (byArea.get(r.areaId) ?? []) : []} onOpen={onOpen} />
              </CardFrame>
            </div>
          ),
        }
      })}
    />
  )
}

const DOMAIN_ICON: Record<string, LucideIcon> = {
  light: Lightbulb,
  switch: Plug,
  lock: Lock,
  camera: Camera,
  climate: Thermometer,
  media_player: Play,
  scene: Sparkles,
  script: Sparkles,
  person: Users,
  sensor: Zap,
}

export default function Dashboard({ leaving = false }: { leaving?: boolean }) {
  const layout = useLayout((s) => s.layout)
  const rawHomes = useLayout((s) => s.homes)
  const rawId = useLayout((s) => s.homeId)
  const entities = useHa((s) => s.entities)
  const registry = useHa((s) => s.registry)
  const [others, setOthers] = useState(false)
  const clock = useClock()
  const dash = useLayout((s) => s.layout?.dashboard)
  const [editing, setEditing] = useState(false)
  const [resetAsk, setResetAsk] = useState(false)
  const [drag, setDrag] = useState<DashEditState['drag']>(null)
  const ctx = useMemo<DashEditState>(() => ({ editing, dash, drag, setDrag }), [editing, dash, drag])
  const home = homesOf({ homes: rawHomes, homeId: rawId }).find((h) => h.id === activeHomeId({ homes: rawHomes, homeId: rawId }))
  const levels = useMemo(() => [...(layout?.levels ?? [])].sort((a, b) => (a.elevation ?? 0) - (b.elevation ?? 0)), [layout])
  const all = useMemo(() => Object.values(entities), [entities])

  const byArea = useMemo(() => areaEntities(registry, entities), [registry, entities])
  // The lock of a charging cable or the door of a dishwasher is none of the home's (model/deviceParts.ts)
  const roles = useRoles()
  const isSetting = (e: HassEntity) => roles.get(e.entity_id)?.as === 'setting'

  const bound = useMemo(() => new Set(levels.flatMap((l) => l.items.flatMap(bindingsOf))), [levels])
  const planLights = useMemo(() => [...new Set(levels.flatMap((l) => l.items.flatMap(itemLightIds)))].map((id) => entities[id]).filter((e): e is HassEntity => Boolean(e)), [levels, entities])
  const lightsOn = planLights.filter(isActive)
  const alarm = all.find((e) => e.entity_id.startsWith('alarm_control_panel.'))
  const scenes = all.filter((e) => e.entity_id.startsWith('scene.') || e.entity_id.startsWith('script.')).slice(0, 16)
  const locks = all.filter((e) => e.entity_id.startsWith('lock.') && !isSetting(e))
  const cameras = useCameraList()
  const safety = all.filter((e) => e.entity_id.startsWith('binary_sensor.') && ['smoke', 'gas', 'carbon_monoxide', 'moisture', 'safety', 'problem'].includes(deviceClass(e)) && !isSetting(e))
  // Doors and windows of the plan (their sensors, garage doors and gates), and open ones that are not in it
  const lists = useHomeLists()
  const openings = [...lists.open.map((p) => p.e), ...all.filter((e) => e.entity_id.startsWith('binary_sensor.') && ['door', 'window', 'opening', 'garage_door'].includes(deviceClass(e)) && e.state === 'on' && !bound.has(e.entity_id) && (roles.get(e.entity_id)?.as ?? 'thing') === 'thing')]
  const power = useMemo(() => energyNow(all.filter((e) => !roles.get(e.entity_id)?.carried)), [all, roles])
  // Without a meter for the whole home: the devices that are measured
  const watts = mainPower(power) ?? (power.devices.length ? power.devices.reduce((a, d) => a + d.watts, 0) : null)
  const media = all.filter((e) => e.entity_id.startsWith('media_player.') && isActive(e) && !isSetting(e))
  const todos = useTodoLists().filter((e) => !isUnavailable(e))
  const timers = all.some((e) => e.entity_id.startsWith('timer.') && !isUnavailable(e))
  const calendars = all.some((e) => e.entity_id.startsWith('calendar.') && !isUnavailable(e))
  const people = all.filter((e) => e.entity_id.startsWith('person.'))
  // Average temperature of the indoor rooms (a terrace or garden sensor reads the weather, not the home)
  const avgTemp = useMemo(() => averageTemp(levels.flatMap((l) => l.rooms.filter((r) => !isOutdoor(r)).map((r) => roomAir(r, l, entities, (r.areaId && byArea.get(r.areaId)) || []).temp))), [levels, entities, byArea])
  const CONTROL = ['light', 'switch', 'fan', 'cover', 'climate', 'media_player', 'lock', 'humidifier', 'vacuum', 'lawn_mower', 'valve', 'water_heater', 'siren']
  const unplaced = all.filter((e) => CONTROL.includes(domainOf(e.entity_id)) && !bound.has(e.entity_id) && !registry?.skip.includes(e.entity_id) && (roles.get(e.entity_id)?.as ?? 'thing') === 'thing')

  const open = (item: Item, level: Level) => {
    const L = useLayout.getState()
    useView.getState().setDashboard(false)
    if (L.levelId !== level.id) L.setLevel(level.id)
    L.select({ type: 'item', id: item.id })
    const room = level.rooms.find((r) => inRoom(r, item.x, item.z))
    if (room) useView.getState().request({ kind: 'room', id: room.id })
  }

  const chip = (k: string, Icon: LucideIcon, label: string, value: string, tint?: string | false | null) => {
    const hidden = isHidden(dash, k)
    if (hidden && !editing) return null
    return (
      <div key={k} data-dash-chip={k} className={`glass relative flex min-w-0 items-center gap-3 rounded-3xl py-3 pl-3 ${editing ? 'pr-12 pointer-coarse:pr-14' : 'pr-4'} ${hidden ? 'opacity-50' : ''}`}>
        <span className={`grid size-11 shrink-0 place-items-center rounded-full ${tint ? 'tinted' : 'bg-surface-2 text-ink-2'}`} style={tint ? ({ '--tint': tint } as CSSProperties) : undefined}>
          <Icon size={20} strokeWidth={2.1} />
        </span>
        <span className="min-w-0 leading-tight">
          <span className="line-clamp-2 text-[12.5px] text-ink-2">{label}</span>
          {/* Words are longer than numbers: on a phone two tiles share the width */}
          <span className={`block truncate font-semibold tabular-nums ${/\d/.test(value) ? 'text-[19px]' : 'text-[16px]'}`}>{value}</span>
        </span>
        {editing && (
          <span className="absolute right-1.5 top-1.5">
            <Tool label={hidden ? t('Show') : t('Hide')} onClick={() => update((d) => toggleHidden(d, k))} data="data-dash-hide">
              {hidden ? <Eye size={14} /> : <EyeOff size={14} />}
            </Tool>
          </span>
        )}
      </div>
    )
  }

  const favorites = (dash?.favorites ?? []).map((id) => entities[id]).filter((e): e is HassEntity => Boolean(e))
  const shownScenes = scenes.filter((e) => editing || !isRowHidden(dash, 'scenes', e.entity_id))
  /** Cards on top: favorites and scenes (they move among themselves) */
  const top: { key: string; node: ReactNode }[] = []
  if (favorites.length || editing)
    top.push({
      key: 'favorites',
      node: (
        <section className={cardCls} id="dash-favorites">
          <p className={h2}>
            <Star size={17} className="fill-sun text-sun" />
            {t('Favorites')}
          </p>
          {favorites.length === 0 ? (
            <p className="text-[12.5px] text-ink-3">{t('Pin devices with the star to see them here.')}</p>
          ) : (
            <div className="grid grid-cols-1 gap-0.5 md:grid-cols-2 xl:grid-cols-3">
              {favorites.map((e) => (
                <DeviceRow
                  key={e.entity_id}
                  e={e}
                  Icon={DOMAIN_ICON[domainOf(e.entity_id)] ?? Plug}
                  tools={{ up: () => update((d) => stepPin(d, e.entity_id, -1)), down: () => update((d) => stepPin(d, e.entity_id, 1)) }}
                />
              ))}
            </div>
          )}
        </section>
      ),
    })
  if (scenes.length)
    top.push({
      key: 'scenes',
      node: (
        <section className={cardCls}>
          <p className={h2}>
            <Sparkles size={17} className="text-ink-3" />
            {t('Scenes and scripts')}
          </p>
          <div className="flex flex-wrap gap-2">
            {shownScenes.map((e) => {
              const off = isRowHidden(dash, 'scenes', e.entity_id)
              return editing ? (
                <button
                  key={e.entity_id}
                  type="button"
                  data-dash-scene={e.entity_id}
                  aria-pressed={!off}
                  onClick={() => update((d) => toggleRow(d, 'scenes', e.entity_id))}
                  className={`flex h-12 items-center gap-2 rounded-full px-4 text-[13.5px] font-semibold ${off ? 'bg-surface-2 text-ink-3 line-through' : 'bg-surface-2 text-ink'}`}
                >
                  {off ? <EyeOff size={14} /> : <Eye size={14} />}
                  {friendlyName(e)}
                </button>
              ) : (
                <button key={e.entity_id} type="button" onClick={() => (tick(), void toggle(e))} className="flex h-12 touch-manipulation items-center gap-2 rounded-full bg-surface-2 pl-3.5 pr-4 text-[13.5px] font-semibold text-ink transition-colors active:bg-brand active:text-on-brand">
                  <Sparkles size={16} className="text-brand" />
                  {friendlyName(e)}
                </button>
              )
            })}
          </div>
        </section>
      ),
    })
  const topKeys = top.map((c) => c.key)
  const topAt = new Map(top.map((c) => [c.key, c]))

  /** The side column: only cards with something in them */
  const side: { key: string; node: ReactNode }[] = []
  if (alarm)
    side.push({
      key: 'side:security',
      node: (
        <section className={cardCls}>
          <p className={h2}>
            <Shield size={17} className="text-ink-3" />
            {t('Security')}
            <span className={`ml-auto rounded-full px-3 py-1 text-[12.5px] ${alarmTone(alarm.state)}`}>{stateLabel(alarm)}</span>
          </p>
          <AlarmControl e={alarm} />
        </section>
      ),
    })
  if (timers)
    side.push({
      key: 'side:timers',
      node: (
        <SideCard title={t('Timers')} Icon={Timer}>
          <TimerList />
        </SideCard>
      ),
    })
  if (calendars)
    side.push({
      key: 'side:agenda',
      node: (
        <SideCard title={t('Calendar')} Icon={CalendarDays}>
          <Agenda max={8} />
        </SideCard>
      ),
    })
  for (const e of todos)
    side.push({
      key: `side:${e.entity_id}`,
      node: (
        <SideCard title={friendlyName(e)} Icon={listIcon(e)}>
          <TodoList e={e} />
        </SideCard>
      ),
    })
  if (locks.length)
    side.push({
      key: 'side:locks',
      node: (
        <SideCard title={t('Locks')} Icon={Lock}>
          {locks.map((e) => (
            <DeviceRow key={e.entity_id} e={e} Icon={Lock} />
          ))}
        </SideCard>
      ),
    })
  if (safety.length)
    side.push({
      key: 'side:safety',
      node: (
        <SideCard title={t('Safety sensors')} Icon={Flame}>
          {safety.map((e) => (
            <DeviceRow key={e.entity_id} e={e} Icon={e.state === 'on' ? Flame : Shield} />
          ))}
        </SideCard>
      ),
    })
  if (cameras.length)
    side.push({
      key: 'side:cameras',
      node: (
        <SideCard title={t('Cameras')} Icon={Camera}>
          <div className="grid grid-cols-2 gap-2">
            {cameras.slice(0, 6).map((c) => (
              <CameraPreview key={c.key} e={c.e} itemId={c.item?.id} name={c.name} className={cameras.length === 1 ? 'col-span-2' : ''} />
            ))}
          </div>
          {cameras.length > 1 && (
            <button type="button" id="dash-cameras" onClick={() => useCameras.getState().showAll()} className="mt-1.5 flex min-h-12 touch-manipulation items-center justify-center gap-2 rounded-full bg-surface-2 text-[13.5px] font-semibold text-ink-2 hover:text-ink">
              <Camera size={17} />
              {t('All cameras')}
            </button>
          )}
        </SideCard>
      ),
    })
  if (media.length)
    side.push({
      key: 'side:media',
      node: (
        <SideCard title={t('Now playing')} Icon={Play}>
          {media.map((e) => (
            <DeviceRow key={e.entity_id} e={e} Icon={Play} />
          ))}
        </SideCard>
      ),
    })
  if (watts != null)
    side.push({
      key: 'side:energy',
      node: (
        <SideCard title={t('Energy')} Icon={Zap}>
          <EnergyList now={power} />
        </SideCard>
      ),
    })
  if (people.length)
    side.push({
      key: 'side:people',
      node: (
        <SideCard title={t('People')} Icon={Users}>
          <PeopleRows />
        </SideCard>
      ),
    })
  if (unplaced.length)
    side.push({
      key: 'side:unplaced',
      node: (
        <section className={cardCls}>
          <button type="button" onClick={() => setOthers((o) => !o)} className={`${h2} mb-0 w-full`} aria-expanded={others}>
            <Plug size={17} className="text-ink-3" />
            {t('Devices not in the plan')}
            <span className="ml-auto flex items-center gap-1 text-[12px] font-normal text-ink-3">
              {unplaced.length}
              <ChevronDown size={14} className={others ? 'rotate-180' : ''} />
            </span>
          </button>
          {others && (
            <div className="mt-3 grid grid-cols-1 gap-1">
              {unplaced.slice(0, 60).map((e) => (
                <DeviceRow key={e.entity_id} e={e} Icon={DOMAIN_ICON[domainOf(e.entity_id)] ?? Plug} />
              ))}
            </div>
          )}
        </section>
      ),
    })
  const sideKeys = side.map((c) => c.key)
  const sideAt = new Map(side.map((c) => [c.key, c]))

  return (
    <DashEdit.Provider value={ctx}>
      {/* The backdrop reaches behind the floating header; only the part below it scrolls */}
      <div className={`dash-back pointer-events-auto absolute inset-x-0 -top-16 bottom-0 z-30 ${leaving ? 'dash-out' : 'dash-in'}`} />
      <div id="dashboard" data-dash-editing={editing ? '1' : undefined} className={`pointer-events-auto absolute inset-0 z-30 overflow-y-auto overscroll-contain [scrollbar-gutter:stable] ${leaving ? 'dash-out' : 'dash-in'}`}>
        <div className="mx-auto grid max-w-[1560px] grid-cols-1 gap-4 p-3 pb-10 sm:p-4 lg:px-6">
          <div className="dash-rise flex flex-wrap items-center gap-2.5 px-1" style={rise(0)}>
            <div className="min-w-0 flex-1 basis-full sm:basis-0">
              <h1 className="truncate text-[26px] font-semibold leading-tight tracking-[-0.02em]">{home?.name ?? t('My home')}</h1>
              <p className="truncate text-[13px] text-ink-2 first-letter:uppercase">
                {dayText(clock)} · <span className="tabular-nums">{clockText(clock)}</span>
              </p>
            </div>
            {editing && (
              <button
                type="button"
                id="dash-reset"
                onClick={() => {
                  if (!resetAsk) return setResetAsk(true)
                  setResetAsk(false)
                  useLayout.getState().updateDashboard(() => null)
                }}
                className={`flex h-11 touch-manipulation items-center gap-2 rounded-full px-4 text-[13.5px] font-semibold ${resetAsk ? 'bg-miss text-white' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'}`}
              >
                <RotateCcw size={16} />
                {resetAsk ? t('Click again to reset') : t('Reset layout')}
              </button>
            )}
            {!editing && <RoutineButtons pill className="flex flex-wrap gap-2.5" />}
            {lightsOn.length > 0 && !editing && (
              <button type="button" id="dash-lights-off" onClick={() => (tick(), switchLights(lightsOn.map((l) => l.entity_id), false))} className="glass flex h-11 touch-manipulation items-center gap-2 rounded-full px-4 text-[13.5px] font-semibold">
                <Power size={16} className="text-sun" />
                {t('Turn off all lights ({count})', { count: lightsOn.length })}
              </button>
            )}
            <button
              type="button"
              id="dash-customize"
              aria-pressed={editing}
              onClick={() => {
                setResetAsk(false)
                if (editing) setEditing(false)
                else guarded(() => setEditing(true))
              }}
              title={t('Customize the dashboard')}
              className={`flex h-11 touch-manipulation items-center gap-2 rounded-full px-4 text-[13.5px] font-semibold ${editing ? 'bg-brand text-on-brand hover:bg-brand-600' : 'glass text-ink'}`}
            >
              {editing ? <Check size={16} /> : <SlidersHorizontal size={16} />}
              {editing ? t('Done') : t('Customize')}
            </button>
          </div>

          {editing && (
            <p id="dash-edit-hint" className="glass rounded-3xl px-5 py-3.5 text-[13px] leading-relaxed text-ink-2">
              {t('Drag cards by the handle to change their order, hide what you do not need and pin devices with the star. The layout is saved with this home.')}
            </p>
          )}
          <div className="dash-rise grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5" style={rise(1)}>
            {chip('chip:lights', Lightbulb, t('Lights on'), `${lightsOn.length}/${planLights.length}`, lightsOn.length > 0 && 'var(--sun)')}
            {chip('chip:temperature', Thermometer, t('Average temperature'), avgTemp == null ? '-' : `${fmt(avgTemp)}°`)}
            {chip('chip:openings', House, t('Open doors / windows'), openings.length ? String(openings.length) : t('None'), openings.length > 0 && 'var(--warn)')}
            {chip('chip:power', Zap, t('Power now'), watts == null ? '-' : powerText(watts), Boolean(power.solar && power.solar > 50) && 'var(--ok)')}
            {alarm ? chip('chip:security', Shield, t('Security'), stateLabel(alarm), alarm.state !== 'disarmed' && tintOf(alarm)) : chip('chip:people', Users, t('People at home'), people.length ? `${people.filter((p) => !isAway(p)).length}/${people.length}` : '-')}
          </div>

          {arrange(topKeys, dash?.order).map((k) => (
            <div key={k} className="dash-rise" style={rise(2)}>
              <CardFrame k={k} section="top" keys={topKeys}>
                {topAt.get(k)!.node}
              </CardFrame>
            </div>
          ))}

          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
            <div className="grid grid-cols-1 gap-5">
              {levels.map((l) => (
                <div key={l.id} className="grid grid-cols-1 gap-3">
                  {levels.length > 1 && <p className="px-2 text-[14px] font-semibold text-ink-2">{levelName(l)}</p>}
                  {l.rooms.length === 0 ? (
                    <p className={`${cardCls} text-[13px] text-ink-3`}>{t('No rooms on this floor. Draw rooms in edit mode.')}</p>
                  ) : (
                    <LevelRooms level={l} entities={entities} byArea={byArea} onOpen={(it) => open(it, l)} />
                  )}
                </div>
              ))}
            </div>

            <div className="dash-rise grid grid-cols-1 gap-4" style={rise(3)}>
              {arrange(sideKeys, dash?.order).map((k) => (
                <CardFrame key={k} k={k} section="side" keys={sideKeys}>
                  {sideAt.get(k)!.node}
                </CardFrame>
              ))}
              <p className="px-2 text-[12.5px] leading-relaxed text-ink-3">
                {t('Click a device name to select it in the 3D view. Switch to the Edit tab to place devices in the plan.')}
              </p>
            </div>
          </div>
        </div>
      </div>
    </DashEdit.Provider>
  )
}
