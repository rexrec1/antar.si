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
  Play,
  Plug,
  Power,
  RotateCcw,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Star,
  Thermometer,
  Timer,
  Trash2,
  Users,
  Workflow,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { createContext, Fragment, memo, useContext, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useTodoLists } from '@/ha/agenda'
import { canToggle, switchLights, toggle } from '@/ha/actions'
import { homeMark, isOfThisHome } from '@/ha/demoSource'
import { deviceClass, domainOf, friendlyName, isActive, isReading, isUnavailable, stateLabel, supportsBrightness } from '@/ha/derive'
import { keep, ofClass, ofDomain, sameList } from '@/ha/states'
import { useHa } from '@/ha/store'
import type { Entities, HaRegistry, HassEntity } from '@/ha/types'
import { t, tn } from '@/i18n'
import { bindingsOf, boundStates, itemLightIds } from '@/model/bindings'
import { arrange, isHidden, isPinned, isRowHidden, place, roomKey, rowOrder, step, stepPin, stepRow, toggleHidden, togglePin, toggleRow } from '@/model/dashboardLayout'
import type { EnergyNow as Flows } from '@/model/energy'
import { rolesOf } from '@/model/generate'
import { isOutdoor, isStreetSurface } from '@/model/geometry'
import { activeHomeId, homesOf, levelName, useLayout } from '@/model/layoutStore'
import { isAway } from '@/model/persons'
import type { DashboardLayout, Item, Level, Room } from '@/model/types'
import { Agenda, listIcon, TodoList } from './Agenda'
import { AlarmControl, alarmTone } from './AlarmControl'
import { itemName } from './Bindings'
import { CameraPreview } from './CameraPreview'
import { useCameras } from './cameraState'
import { EnergyList, mainPower, powerText } from './Energy'
import { EntityRow } from './EntityRow'
import { fold } from './fold'
import { goToItem } from './goToItem'
import { tick } from './haptics'
import { KIND_ICON } from './kindIcons'
import PeopleRows from './PeopleRows'
import { RoomIcon } from './RoomIcon'
import { AnnounceButton } from './AnnounceDialog'
import { RoutineButtons } from './RoutineDialog'
import { nameIn } from './shortName'
import { guarded } from './pin'
import { Switch } from './Switch'
import { TimerList } from './Timers'
import { tintOf } from './tints'
import { clockText, dayText, useClock } from './useClock'
import { useWasteHint, WasteHint, WasteList } from './WasteChip'
import { useWaste } from './waste'
import { useCameraList } from './useCameraList'
import { VisitorStrip } from './VisitorStrip'
import { useHelpers, useScenes } from './useHelpers'
import { flowsOf, fmt, itemsOf, useEnergyNow, useHomeAlarm, useHomeLists, useItemOf } from './useHome'
import { wantsSlider } from './Values'

/*
 * Dashboard: the "Dashboard" tab of the top bar. The rooms of every floor as cards, with a direct control on each device
 * row (EntityRow.tsx: on/off, brightness, target temperature, cover open/stop/close, play/pause, lock) and the helpers of the
 * room; a summary and quick actions on top (all lights, favorites, scenes), and on the side security, the helpers of the
 * home, cameras, energy, media, people, automations and devices not in the plan. Columns drop as the screen narrows;
 * everything stays reachable by scrolling. Clicking a device name selects it in the 3D view.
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

/** A device's row (EntityRow.tsx); while customizing its tools stand where the control was, so no device is switched by accident */
function DeviceRow({ e, item, room, Icon, onOpen, tools }: { e: HassEntity; item?: Item; room?: Room; Icon?: LucideIcon; onOpen?: () => void; tools?: RowTools }) {
  const { editing, dash } = useContext(DashEdit)
  const pinned = isPinned(dash, e.entity_id)
  return (
    <EntityRow
      e={e}
      item={item}
      Icon={Icon}
      // The item's main entity shows the item's name, extras (like the light behind a TV) their own name
      name={nameIn(item && item.entityId === e.entity_id ? itemName(item, e) : friendlyName(e), room)}
      onOpen={onOpen}
      faded={tools?.hidden}
      data-dash-row={e.entity_id}
      data-dash-row-hidden={tools?.hidden ? '1' : undefined}
      tools={
        editing && (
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
        )
      }
    />
  )
}

/** Rows of a side card in the saved order; hidden ones only while customizing. `card` is the card's key; `some`: only a part of the list (searched), so nothing is moved in it. */
function ListRows({ list, card, some }: { list: HassEntity[]; card: string; some?: boolean }) {
  const { editing, dash } = useContext(DashEdit)
  const keys = list.map((e) => e.entity_id)
  const at = new Map(list.map((e) => [e.entity_id, e]))
  return arrange(keys, rowOrder(dash, card))
    .filter((k) => editing || !isRowHidden(dash, card, k))
    .map((k) => {
      const tools: RowTools = {
        up: some ? undefined : () => update((d) => stepRow(d, card, keys, k, -1)),
        down: some ? undefined : () => update((d) => stepRow(d, card, keys, k, 1)),
        hide: () => update((d) => toggleRow(d, card, k)),
        hidden: isRowHidden(dash, card, k),
      }
      return <DeviceRow key={k} e={at.get(k)!} tools={tools} />
    })
}

/** So many scenes and scripts are offered at once, the others a press away */
const SCENES = 16

/** From this many rows on a list starts folded; from the second number on it can be searched */
const LONG = 8
const SEARCH = 12

/** Lists somebody has unfolded or folded stay so until the page is loaded again, also while customizing and after a look at the home */
const unfolded = new Map<string, boolean>()

/** A side card with a list that can be long (helpers, automations, devices that are not in the plan): it folds and searches */
function ListCard({ card, title, Icon, list, folded = list.length > LONG }: { card: string; title: string; Icon: LucideIcon; list: HassEntity[]; folded?: boolean }) {
  const [open, setOpen] = useState(() => unfolded.get(card) ?? !folded)
  const [query, setQuery] = useState('')
  const turn = () => {
    tick()
    unfolded.set(card, !open)
    setOpen(!open)
  }
  const q = fold(query.trim())
  const found = q ? list.filter((e) => fold(friendlyName(e)).includes(q)) : list
  return (
    <section className={cardCls} data-list-card={card}>
      <button type="button" onClick={turn} className="-my-2 flex min-h-11 w-full touch-manipulation items-center gap-2 px-1 text-left text-[15px] font-semibold text-ink" aria-expanded={open}>
        <Icon size={17} className="shrink-0 text-ink-3" />
        <span className="min-w-0 flex-1 truncate">{title}</span>
        <span className="text-[13px] font-medium tabular-nums text-ink-3">{list.length}</span>
        <ChevronDown size={17} className={`shrink-0 text-ink-3 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="mt-3 grid grid-cols-1 gap-1">
          {list.length > SEARCH && (
            <label className="mb-1 flex h-11 items-center gap-2.5 rounded-full bg-surface-2 px-4 text-ink-3">
              <Search size={16} className="shrink-0" />
              <input value={query} onChange={(ev) => setQuery(ev.target.value)} placeholder={t('Search in this list')} aria-label={t('Search in this list')} className="min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-ink-3" />
              {query && (
                <button type="button" aria-label={t('Clear search')} onClick={() => setQuery('')} className="-mr-3 grid size-11 place-items-center rounded-full hover:text-ink">
                  <X size={16} />
                </button>
              )}
            </label>
          )}
          <ListRows list={found} card={card} some={Boolean(q)} />
          {found.length === 0 && <p className="px-1 py-2 text-[13px] text-ink-3">{t('No results.')}</p>}
        </div>
      )}
    </section>
  )
}

/** Main entities of the room's items (controllable ones first) and the room's lights. */
function roomDevices(room: Room, level: Level, entities: Entities) {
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

const NO_HELPERS: HassEntity[] = []
/** Drawn again only when something of the room changed, not with every reading of the home */
const RoomCard = memo(function RoomCard({ room, level, temp, humidity: hum, helpers }: { room: Room; level: Level; temp: number | null; humidity: number | null; helpers: HassEntity[] }) {
  const { editing, dash } = useContext(DashEdit)
  const states = useHa(useShallow((s) => itemsOf(level, room.id).flatMap(bindingsOf).map((id) => s.entities[id])))
  const { rows: devices, lights } = useMemo(() => {
    void states
    return roomDevices(room, level, useHa.getState().entities)
  }, [room, level, states])
  const card = roomKey(room.id)
  type Row = { e: HassEntity; item?: Item }
  // Helpers of the room stand below its devices
  const all: Row[] = [...devices, ...helpers.map((e) => ({ e }))]
  const keyOf = (r: Row) => `${r.item?.id ?? 'helper'}|${r.e.entity_id}`
  const keys = all.map(keyOf)
  const at = new Map(all.map((r) => [keyOf(r), r]))
  const rows = arrange(keys, rowOrder(dash, card))
    .filter((k) => editing || !isRowHidden(dash, card, k))
    .map((k) => at.get(k)!)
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
            const { item } = r
            return <DeviceRow key={k} e={r.e} item={item} room={room} Icon={item && KIND_ICON[item.kind]} onOpen={item && (() => goToItem(item, level))} tools={tools} />
          })}
        </div>
      )}
    </section>
  )
})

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

/** The room cards of a floor by the height they take (px, estimated): header, light strip, rows (a bit more for lights that may get a brightness slider); 0 for a room without devices */
const heightsOf = keep(
  (level: Level, entities: Entities) => [level, boundStates(entities, level)],
  (level, entities) =>
    level.rooms.map((room) => {
      const { rows, lights } = roomDevices(room, level, entities)
      const dim = rows.filter((r) => domainOf(r.e.entity_id) === 'light' && supportsBrightness(r.e)).length
      return rows.length && (lights.length ? 52 : 0) + rows.length * 58 + dim * 24
    }),
  sameList,
)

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
function LevelRooms({ level }: { level: Level }) {
  const { editing, dash } = useContext(DashEdit)
  const heights = useHa((s) => heightsOf(level, s.entities))
  const { air } = useHomeLists()
  const helpers = useHelpers().rooms
  // Street surfaces and outdoor areas without devices (garden, neighbor's lot) are not on the Dashboard
  const rooms = level.rooms.flatMap((room, i) => (!isStreetSurface(room) && (!isOutdoor(room) || helpers.has(room.id) || heights[i]) ? [{ room, height: heights[i] }] : []))
  const keys = rooms.map((r) => roomKey(r.room.id))
  const at = new Map(rooms.map((r) => [roomKey(r.room.id), r]))
  const shown = arrange(keys, dash?.order).filter((k) => editing || !isHidden(dash, k))
  return (
    <Masonry
      items={shown.map((k, i) => {
        const { room, height } = at.get(k)!
        const own = helpers.get(room.id) ?? NO_HELPERS
        const here = air.find((a) => a.room.id === room.id)
        return {
          key: room.id,
          weight: 82 + Math.max(58, height + own.length * 58 + own.filter(wantsSlider).length * 48) + (editing ? 42 : 0),
          node: (
            <div className="dash-rise" style={rise(3 + i)} data-dash-pos={i}>
              <CardFrame k={k} section={`level:${level.id}`} keys={keys}>
                <RoomCard room={room} level={level} temp={here?.temp ?? null} humidity={here?.humidity ?? null} helpers={own} />
              </CardFrame>
            </div>
          ),
        }
      })}
    />
  )
}

const CONTROL = ['light', 'switch', 'fan', 'cover', 'climate', 'media_player', 'lock', 'humidifier', 'vacuum', 'lawn_mower', 'valve', 'water_heater', 'siren']
const SAFETY = ['smoke', 'gas', 'carbon_monoxide', 'moisture', 'safety', 'problem']
const CONTACTS = ['door', 'window', 'opening', 'garage_door']

interface Beside {
  locks: HassEntity[]
  safety: HassEntity[]
  /** Open doors and windows that are not in the plan */
  ajar: HassEntity[]
  /** Players that are on */
  media: HassEntity[]
  people: HassEntity[]
  /** What can be controlled and is not in the plan */
  unplaced: HassEntity[]
  timers: boolean
  calendars: boolean
}

/** What stands beside the rooms: worked out again only when one of these entities changed */
const besideOf = keep(
  (levels: Level[], registry: HaRegistry | null, entities: Entities) => [
    levels,
    registry,
    rolesOf(registry, entities),
    homeMark(),
    ...[...CONTROL, 'person', 'timer', 'calendar'].map((d) => ofDomain(entities, d)),
    ...[...SAFETY, ...CONTACTS].map((c) => ofClass(entities, 'binary_sensor', c)),
  ],
  (levels, registry, entities): Beside => {
    // The lock of a charging cable or the door of a dishwasher is none of the home's (model/deviceParts.ts)
    const roles = rolesOf(registry, entities)
    const bound = new Set(levels.flatMap((l) => l.items.flatMap(bindingsOf)))
    // Nor is what somebody hid in Home Assistant or what only sets a device up (the child lock of a thermostat), unless it is in the plan
    const skip = new Set(registry?.skip)
    const as = (e: HassEntity) => roles.get(e.entity_id)?.as ?? 'thing'
    const shown = (e: HassEntity) => as(e) !== 'setting' && (!skip.has(e.entity_id) || bound.has(e.entity_id))
    const free = (e: HassEntity) => !bound.has(e.entity_id) && !skip.has(e.entity_id) && as(e) === 'thing'
    const of = (domain: string) => ofDomain(entities, domain).filter((e) => isOfThisHome(e.entity_id))
    const contacts = of('binary_sensor')
    const any = (domain: string) => of(domain).some((e) => !isUnavailable(e) && !skip.has(e.entity_id))
    return {
      locks: of('lock').filter(shown),
      safety: contacts.filter((e) => SAFETY.includes(deviceClass(e)) && shown(e)),
      ajar: contacts.filter((e) => CONTACTS.includes(deviceClass(e)) && e.state === 'on' && free(e)),
      media: of('media_player').filter((e) => isActive(e) && shown(e)),
      people: of('person'),
      unplaced: Object.values(entities).filter((e) => CONTROL.includes(domainOf(e.entity_id)) && isOfThisHome(e.entity_id) && free(e)),
      timers: any('timer'),
      calendars: any('calendar'),
    }
  },
)
function useBeside() {
  const levels = useLayout((s) => s.layout?.levels) ?? NO_LEVELS
  return useHa((s) => besideOf(levels, s.registry, s.entities))
}
const NO_LEVELS: Level[] = []

/** What the home uses (W): without a meter for the whole home the devices that are measured; null without any */
const wattsOf = (now: Flows) => mainPower(now) ?? (now.devices.length ? now.devices.reduce((a, d) => a + d.watts, 0) : null)

function EnergyNow() {
  return <EnergyList now={useEnergyNow()} />
}

function Today() {
  const clock = useClock()
  return (
    <p className="truncate text-[13px] text-ink-2 first-letter:uppercase">
      {dayText(clock)} · <span className="tabular-nums">{clockText(clock)}</span>
    </p>
  )
}

function LightsOff() {
  const { lit } = useHomeLists()
  if (!lit.length) return null
  return (
    <button type="button" id="dash-lights-off" onClick={() => (tick(), switchLights(lit.map((p) => p.e.entity_id), false))} className="glass flex h-11 touch-manipulation items-center gap-2 rounded-full px-4 text-[13.5px] font-semibold">
      <Power size={16} className="text-sun" />
      {t('Turn off all lights ({count})', { count: lit.length })}
    </button>
  )
}

/** The summary tiles */
function Chips() {
  const { editing, dash } = useContext(DashEdit)
  const lists = useHomeLists()
  const { ajar, people } = useBeside()
  // Doors and windows of the plan (their sensors, garage doors and gates), and open ones that are not in it
  const open = lists.open.length + ajar.length
  const power = useEnergyNow()
  const watts = wattsOf(power)
  const alarm = useHomeAlarm()
  const chip = (k: string, Icon: LucideIcon, label: string, value: string, tint?: string | false | null) => {
    const hidden = isHidden(dash, k)
    // A tile without a value (a home without a power meter) is only there while arranging
    if ((hidden || value === '-') && !editing) return null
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
  return (
    <div className="dash-rise grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5" style={rise(1)}>
      {chip('chip:lights', Lightbulb, t('Lights on'), `${lists.lit.length}/${lists.lights}`, lists.lit.length > 0 && 'var(--sun)')}
      {chip('chip:temperature', Thermometer, t('Average temperature'), lists.avgTemp == null ? '-' : `${fmt(lists.avgTemp)}°`)}
      {chip('chip:openings', House, t('Open doors / windows'), open ? String(open) : t('None'), open > 0 && 'var(--warn)')}
      {chip('chip:power', Zap, t('Power now'), watts == null ? '-' : powerText(watts), Boolean(power.solar && power.solar > 50) && 'var(--ok)')}
      {alarm ? chip('chip:security', Shield, t('Security'), stateLabel(alarm), alarm.state !== 'disarmed' && tintOf(alarm)) : chip('chip:people', Users, t('People at home'), people.length ? `${people.filter((p) => !isAway(p)).length}/${people.length}` : '-')}
    </div>
  )
}

function Favorites() {
  const { dash } = useContext(DashEdit)
  const list = useHa(useShallow((s) => (dash?.favorites ?? []).flatMap((id) => s.entities[id] ?? [])))
  const places = useItemOf()
  return (
    <section className={cardCls} id="dash-favorites">
      <p className={h2}>
        <Star size={17} className="fill-sun text-sun" />
        {t('Favorites')}
      </p>
      {list.length === 0 ? (
        <p className="text-[12.5px] text-ink-3">{t('Pin devices with the star to see them here.')}</p>
      ) : (
        <div className="grid grid-cols-1 gap-0.5 md:grid-cols-2 xl:grid-cols-3">
          {list.map((e) => {
            const at = places.get(e.entity_id)
            return (
              <DeviceRow
                key={e.entity_id}
                e={e}
                item={at?.item}
                Icon={at?.item.entityId === e.entity_id ? KIND_ICON[at.item.kind] : undefined}
                onOpen={at && (() => goToItem(at.item, at.level))}
                tools={{ up: () => update((d) => stepPin(d, e.entity_id, -1)), down: () => update((d) => stepPin(d, e.entity_id, 1)) }}
              />
            )
          })}
        </div>
      )}
    </section>
  )
}

function Scenes() {
  const { editing, dash } = useContext(DashEdit)
  const [all, setAll] = useState(false)
  const offered = useScenes().filter((e) => editing || !isRowHidden(dash, 'scenes', e.entity_id))
  const shownScenes = editing || all ? offered : offered.slice(0, SCENES)
  return (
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
        {offered.length > shownScenes.length && (
          <button type="button" data-more-scenes aria-label={t('More')} title={t('More')} onClick={() => (tick(), setAll(true))} className="h-12 touch-manipulation rounded-full bg-surface-2 px-4 text-[13.5px] font-semibold tabular-nums text-ink-2 hover:text-ink">
            +{offered.length - shownScenes.length}
          </button>
        )}
      </div>
    </section>
  )
}

/** Cards on top: favorites and scenes (they move among themselves) */
function Top() {
  const { editing, dash } = useContext(DashEdit)
  const pinned = useHa((s) => (dash?.favorites ?? []).some((id) => s.entities[id]))
  const scenes = useScenes().length > 0
  const keys = [...(pinned || editing ? ['favorites'] : []), ...(scenes ? ['scenes'] : [])]
  return arrange(keys, dash?.order).map((k) => (
    <div key={k} className="dash-rise" style={rise(2)}>
      <CardFrame k={k} section="top" keys={keys}>
        {k === 'scenes' ? <Scenes /> : <Favorites />}
      </CardFrame>
    </div>
  ))
}

/** The side column: only cards with something in them */
function Side() {
  const { dash } = useContext(DashEdit)
  const alarm = useHomeAlarm()
  const { locks, safety, media, people, unplaced, timers, calendars } = useBeside()
  const todos = useTodoLists().filter((e) => !isUnavailable(e))
  const cameras = useCameraList()
  const helpers = useHelpers()
  const metered = useHa((s) => wattsOf(flowsOf(s)) != null)
  const waste = useWaste((s) => s.days.length > 0)
  const wasteHint = useWasteHint()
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
  if (waste)
    side.push({
      key: 'side:waste',
      node: (
        <SideCard title={t('Waste collection')} Icon={Trash2}>
          <WasteList id="dash-waste-out" max={4} />
        </SideCard>
      ),
    })
  // Nobody has said when the bins are emptied
  if (wasteHint) side.push({ key: 'side:waste', node: <WasteHint id="dash-waste-enter" /> })
  for (const e of todos)
    side.push({
      key: `side:${e.entity_id}`,
      node: (
        <SideCard title={friendlyName(e)} Icon={listIcon(e)}>
          <TodoList e={e} />
        </SideCard>
      ),
    })
  if (helpers.home.length) side.push({ key: 'side:helpers', node: <ListCard card="side:helpers" title={t('Helpers')} Icon={SlidersHorizontal} list={helpers.home} /> })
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
          <VisitorStrip />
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
  if (metered)
    side.push({
      key: 'side:energy',
      node: (
        <SideCard title={t('Energy')} Icon={Zap}>
          <EnergyNow />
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
  if (helpers.automations.length) side.push({ key: 'side:automations', node: <ListCard card="side:automations" title={t('Automations')} Icon={Workflow} list={helpers.automations} folded /> })
  if (unplaced.length) side.push({ key: 'side:unplaced', node: <ListCard card="side:unplaced" title={t('Devices not in the plan')} Icon={Plug} list={unplaced} folded /> })
  const sideKeys = side.map((c) => c.key)
  const sideAt = new Map(side.map((c) => [c.key, c]))
  return (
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
  )
}

/** The page itself listens to no state of a device: each part above draws itself again when what it shows changed */
export default function Dashboard({ leaving = false }: { leaving?: boolean }) {
  const rawHomes = useLayout((s) => s.homes)
  const rawId = useLayout((s) => s.homeId)
  const plan = useLayout((s) => s.layout?.levels) ?? NO_LEVELS
  const dash = useLayout((s) => s.layout?.dashboard)
  const [editing, setEditing] = useState(false)
  const [resetAsk, setResetAsk] = useState(false)
  const [drag, setDrag] = useState<DashEditState['drag']>(null)
  const ctx = useMemo<DashEditState>(() => ({ editing, dash, drag, setDrag }), [editing, dash, drag])
  const home = homesOf({ homes: rawHomes, homeId: rawId }).find((h) => h.id === activeHomeId({ homes: rawHomes, homeId: rawId }))
  const levels = useMemo(() => [...plan].sort((a, b) => (a.elevation ?? 0) - (b.elevation ?? 0)), [plan])

  return (
    <DashEdit.Provider value={ctx}>
      {/* The backdrop reaches behind the floating header; only the part below it scrolls */}
      <div className={`dash-back pointer-events-auto absolute inset-x-0 -top-16 bottom-0 z-30 ${leaving ? 'dash-out' : 'dash-in'}`} />
      <div id="dashboard" data-dash-editing={editing ? '1' : undefined} className={`pointer-events-auto absolute inset-0 z-30 overflow-y-auto overscroll-contain [scrollbar-gutter:stable] ${leaving ? 'dash-out' : 'dash-in'}`}>
        <div className="mx-auto grid max-w-[1560px] grid-cols-1 gap-4 p-3 pb-10 sm:p-4 lg:px-6">
          <div className="dash-rise flex flex-wrap items-center gap-2.5 px-1" style={rise(0)}>
            <div className="min-w-0 flex-1 basis-full sm:basis-0">
              <h1 className="truncate text-[26px] font-semibold leading-tight tracking-[-0.02em]">{home?.name ?? t('My home')}</h1>
              <Today />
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
                className={`flex h-11 touch-manipulation items-center gap-2 rounded-full px-4 text-[13.5px] font-semibold ${resetAsk ? 'bg-miss text-on-tint' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'}`}
              >
                <RotateCcw size={16} />
                {resetAsk ? t('Click again to reset') : t('Reset layout')}
              </button>
            )}
            {!editing && <AnnounceButton round />}
            {!editing && <RoutineButtons pill className="flex flex-wrap gap-2.5" />}
            {!editing && <LightsOff />}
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
          <Chips />
          <Top />

          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
            <div className="grid grid-cols-1 gap-5">
              {levels.map((l) => (
                <div key={l.id} className="grid grid-cols-1 gap-3">
                  {levels.length > 1 && <p className="px-2 text-[14px] font-semibold text-ink-2">{levelName(l)}</p>}
                  {l.rooms.length === 0 ? <p className={`${cardCls} text-[13px] text-ink-3`}>{t('No rooms on this floor. Draw rooms in edit mode.')}</p> : <LevelRooms level={l} />}
                </div>
              ))}
            </div>
            <Side />
          </div>
        </div>
      </div>
    </DashEdit.Provider>
  )
}
