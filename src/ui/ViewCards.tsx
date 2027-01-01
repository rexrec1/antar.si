import { Bot, ChartSpline, Check, ChevronDown, ChevronUp, Droplets, Fish, Group, History, Link, Pencil, PersonStanding, SlidersHorizontal, Sparkles, Star, Thermometer, TriangleAlert, Wind, type LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { switchLights, toggle, vacuumCommand } from '@/ha/actions'
import { cleanerOf, cleanRooms, useCleanJobs } from '@/ha/cleaning'
import { domainOf, friendlyName, isActive, isReading, isUnavailable, num, relativeTime, supportsBrightness } from '@/ha/derive'
import { countOf, ofDomain } from '@/ha/states'
import { useHa } from '@/ha/store'
import type { HassEntity } from '@/ha/types'
import { t, tn } from '@/i18n'
import { bindingsOf, boundStates, isBound } from '@/model/bindings'
import { CATALOG } from '@/model/catalog'
import { isPinned, isRowHidden, roomKey, togglePin } from '@/model/dashboardLayout'
import { isOutdoor, isStreetSurface } from '@/model/geometry'
import { activeHomeId, activeLevel, homesOf, levelName, useLayout } from '@/model/layoutStore'
import { localDomain } from '@/model/localDevices'
import type { Item, Room } from '@/model/types'
import { useView } from '@/scene/camera'
import { AttentionTop, finishedText } from './Attention'
import { BindingSummary, itemName, itemStateLabel } from './Bindings'
import { CardHeader } from './CardHeader'
import { body, mainButton, panel, wideButton } from './cardStyles'
import { ClockText } from './ClockText'
import { EntityControls } from './Controls'
import { DeviceTile } from './DeviceTile'
import { enterEdit } from './editMode'
import { EntityRow } from './EntityRow'
import { goToItem } from './goToItem'
import { tick } from './haptics'
import { hasHistory, HistoryChart } from './HistoryChart'
import { KIND_ICON } from './kindIcons'
import { emptied, useMachines } from './machines'
import { guarded } from './pin'
import { regenerateFromHa } from './regenerate'
import { RoomIcon } from './RoomIcon'
import { roomIcon } from './roomIcons'
import { RoomLights } from './RoomLights'
import { AnnounceButton } from './AnnounceDialog'
import { useSpeakers } from './announceState'
import { RoutineButtons } from './RoutineDialog'
import { rich } from './rich'
import { openLog } from './logState'
import { nameIn } from './shortName'
import { tintIn } from './tints'
import { dayText, useClock } from './useClock'
import { useGroupSize, useHeatingSummary } from './useGroups'
import { useHelpers, useScenes } from './useHelpers'
import { fmt, itemsOf, useBound, useItemOf, useRoomStats, type RoomStats } from './useHome'
import { useWheelScrollX } from './useWheelScrollX'
import { VisitorStrip } from './VisitorStrip'
import { WasteHint } from './WasteChip'

/*
 * Cards of the right panel in view mode, made for fingers: a device with its controls, a room with all its lights and
 * devices, and the whole home (clock, scenes, rooms). The edit cards are in ui/Inspector.tsx.
 */

/* ---------- a device ---------- */

/** The past of a device behind one press: when it was on, how far a cover was open. Sensors show it at once (ui/Controls.tsx). */
function PastOf({ e }: { e: HassEntity }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="rounded-[20px] bg-surface-2" data-past>
      <button type="button" aria-expanded={open} onClick={() => (tick(), setOpen(!open))} className="flex h-13 w-full touch-manipulation items-center gap-3 px-3.5 text-left text-[13.5px] font-semibold">
        <ChartSpline size={18} className="shrink-0 text-ink-3" />
        <span className="min-w-0 flex-1 truncate">{t('History')}</span>
        <ChevronDown size={17} className={`shrink-0 text-ink-3 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-3.5 pb-3.5 pt-0.5 [--surface-2:var(--surface-solid)]">
          <HistoryChart e={e} />
        </div>
      )}
    </div>
  )
}

/** Controls that show the state themselves (the dial, what plays, the locked sign, how bright, how far open): no line of text above them */
const tellsItself = (e: HassEntity) => {
  const d = domainOf(e.entity_id)
  if (isUnavailable(e)) return false
  return ['climate', 'media_player', 'lock', 'alarm_control_panel'].includes(d) || (d === 'light' && supportsBrightness(e)) || (d === 'cover' && num(e.attributes.current_position) != null)
}

/** Pins a device to the favorites: they stand on the card of the home and on top of the Dashboard */
function PinButton({ e }: { e: HassEntity }) {
  const pinned = useLayout((s) => isPinned(s.layout?.dashboard, e.entity_id))
  const label = pinned ? t('Remove from favorites') : t('Pin to favorites')
  return (
    <button
      type="button"
      data-pin-favorite
      aria-pressed={pinned}
      aria-label={label}
      title={label}
      onClick={() => guarded(() => (tick(), useLayout.getState().updateDashboard((d) => togglePin(d, e.entity_id))))}
      className="grid size-11 shrink-0 touch-manipulation place-items-center rounded-full bg-surface-2 text-ink-2 transition-[color,scale] hover:text-ink active:scale-90"
    >
      <Star size={18} className={pinned ? 'fill-sun text-sun' : ''} />
    </button>
  )
}

export function ItemView({ item, room }: { item: Item; room?: Room }) {
  const entity = useHa((s) => (item.entityId ? s.entities[item.entityId] : undefined))
  const select = useLayout((s) => s.select)
  const title = itemName(item, entity)
  const kind = CATALOG[item.kind].label
  const groupSize = useGroupSize(item)
  const heating = useHeatingSummary(item)
  const on = isActive(entity) && !isUnavailable(entity)
  useClock() // "5 min ago" goes on

  return (
    <div className={panel}>
      <CardHeader eyebrow={[room?.name, kind !== title ? kind : null].filter(Boolean).join(' · ') || kind} title={title} Icon={KIND_ICON[item.kind]} tint={on ? tintIn(item, entity) : null} extra={entity && <PinButton e={entity} />} onClose={() => select(null)} />
      <div className={`${body} gap-4`}>
        {entity && (
          <>
            {!tellsItself(entity) && (
              <p className="-mt-1 flex min-w-0 items-baseline gap-2 px-1 text-[13px]" data-item-state>
                <b className={`shrink-0 font-semibold ${isUnavailable(entity) ? 'text-miss' : 'text-ink'}`}>{itemStateLabel(item, entity)}</b>
                <span className="shrink-0 text-ink-3">{relativeTime(entity.last_changed)}</span>
                {friendlyName(entity) !== title && <span className="min-w-0 truncate text-ink-3">{friendlyName(entity)}</span>}
              </p>
            )}
            <FinishedRow item={item} />
            <EntityControls key={entity.entity_id} e={entity} item={item} />
          </>
        )}
        {!entity && item.entityId && (
          <p className="flex gap-2 rounded-2xl bg-warn-50 px-3.5 py-3 text-[13px] text-ink-2">
            <TriangleAlert size={16} className="mt-0.5 shrink-0 text-warn" />
            <span className="min-w-0 break-words">
              {rich(t('{entity} was not found in this Home Assistant. You can bind another entity in edit mode.'), 'entity', <b className="font-mono text-[12px]">{item.entityId}</b>)}
            </span>
          </p>
        )}
        {(item.kind === 'aquarium' || item.kind === 'fishbowl') && <AquariumFeed item={item} />}
        {['doorbell', 'chime', 'intercom'].includes(item.kind) && <VisitorStrip item={item} />}
        <BindingSummary item={item} />
        {hasHistory(entity) && !isReading(entity) && <PastOf key={entity.entity_id} e={entity} />}
        {groupSize > 1 && (
          <p className="flex items-center gap-1.5 px-1 text-[12.5px] text-ink-2">
            <Group size={15} className="shrink-0 text-ink-3" />
            {heating
              ? t('Part of a heating group ({summary}): heats up with the boiler', { summary: heating })
              : tn(groupSize, 'Part of a group of {count} light: they all turn on together', 'Part of a group of {count} lights: they all turn on together')}
          </p>
        )}
        {!isBound(item) && (
          <div className="grid gap-3">
            <p className="px-1 text-[13.5px] leading-relaxed text-ink-2">
              {t('No Home Assistant entity is bound to this item yet. You can bind any entity: a light, a plug, a temperature and humidity sensor, a lock...')}
            </p>
            {localDomain(item) && <p className="px-1 text-[12.5px] leading-relaxed text-ink-3">{t('Until then, a click in view mode turns it on and off on this screen only.')}</p>}
            <button
              type="button"
              onClick={() => enterEdit(() => select({ type: 'item', id: item.id }))}
              className={mainButton}
            >
              <Link size={16} />
              {t('Bind in edit mode')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

/** A washing machine, dryer, dishwasher or 3D printer that has finished: since when, until somebody says it is emptied */
function FinishedRow({ item }: { item: Item }) {
  const at = useMachines((s) => s.done[item.id])
  useClock() // "20 min ago" goes on
  if (at == null) return null
  return (
    <div data-finished className="flex items-center gap-3 rounded-2xl bg-ok-50 py-2 pl-4 pr-2">
      <span className="min-w-0 flex-1 text-[14px] font-semibold first-letter:uppercase">{finishedText(at)}</span>
      <button
        type="button"
        data-emptied
        onClick={() => {
          tick()
          emptied(item.id)
        }}
        className="flex h-11 shrink-0 touch-manipulation items-center gap-2 rounded-xl bg-surface px-4 text-[13.5px] font-semibold text-ok"
      >
        <Check size={18} strokeWidth={2.4} />
        {t('Emptied')}
      </button>
    </div>
  )
}

const FEEDER = /feed|yem|besle|futter|voer|karm|aliment|comida|nourri|mangiat|hran|krmil|корм|餌|먹이|喂|饲|खिला/i

/** Aquarium: feed the fish (they come up to the surface). Also runs a bound automatic feeder if there is one. */
function AquariumFeed({ item }: { item: Item }) {
  const bound = useBound(item)
  const feeder = bound.find((e) => e && ['button', 'input_button', 'script', 'switch'].includes(e.entity_id.split('.')[0]) && FEEDER.test(`${friendlyName(e)} ${e.entity_id}`))
  const [, again] = useState(0)
  useEffect(() => {
    const id = setInterval(() => again((n) => n + 1), 30000)
    return () => clearInterval(id)
  }, [])
  return (
    <div className="grid gap-2">
      <button
        type="button"
        onClick={() => {
          tick()
          useLayout.getState().updateItem(item.id, { fedAt: new Date().toISOString() }, false)
          if (feeder) void toggle(feeder)
          useHa.setState({ notice: feeder ? t('{name} started, the fish are being fed.', { name: friendlyName(feeder) }) : t('The fish are being fed.') })
        }}
        className={mainButton}
      >
        <Fish size={18} />
        {t('Feed')}
      </button>
      <p className="px-1 text-[12px] text-ink-3">
        {item.fedAt ? t('Last fed: {time}', { time: relativeTime(item.fedAt) }) : t('Not fed yet.')}
        {feeder ? ` · ${t('Feeder: {name}', { name: friendlyName(feeder) })}` : ` · ${t('Bind an automatic feeder (button, script or plug) and it runs too.')}`}
      </p>
    </div>
  )
}

/* ---------- a room ---------- */

/** A value of the room: temperature, humidity */
function Reading({ Icon, value, label }: { Icon: typeof Thermometer; value: string; label: string }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl bg-surface-2 px-3 py-2.5" title={label}>
      <Icon size={18} className="shrink-0 text-ink-3" />
      <span className="sr-only">{label}</span>
      <span className="truncate text-[17px] font-semibold tabular-nums">{value}</span>
    </span>
  )
}

/** Sends the robot vacuum to clean this room only, when one can (ha/cleaning.ts); pressed again it goes home */
function CleanRoom({ room }: { room: Room }) {
  const layout = useLayout((s) => s.layout)
  const registry = useHa((s) => s.registry)
  const robots = useHa((s) => ofDomain(s.entities, 'vacuum'))
  const jobs = useCleanJobs()
  const found = cleanerOf(room, robots, layout, registry)
  if (!found) return null
  const { robot, spot } = found
  const here = Boolean(jobs[robot.entity_id]?.includes(room.id))
  return (
    <button
      type="button"
      id="room-clean"
      disabled={isUnavailable(robot)}
      aria-pressed={here}
      onClick={() => {
        tick()
        void (here ? vacuumCommand(robot, 'return_to_base') : cleanRooms(robot, [spot]))
      }}
      className={here ? 'tinted flex min-h-12 touch-manipulation items-center justify-center gap-2 rounded-2xl px-4 text-[13.5px] font-semibold' : `${wideButton} disabled:opacity-50`}
      style={here ? ({ '--tint': 'var(--air)' } as CSSProperties) : undefined}
    >
      <Bot size={18} />
      {here ? t('Stop vacuuming') : t('Vacuum this room')}
    </button>
  )
}

/** Heading of a group of rows in a card */
const Heading = ({ Icon, children }: { Icon: LucideIcon; children: React.ReactNode }) => (
  <p className="flex items-center gap-2 px-1 text-[13.5px] font-semibold text-ink-2">
    <Icon size={16} className="shrink-0" />
    {children}
  </p>
)

/** Helpers of Home Assistant that belong to this room (ha/helpers.ts); the ones hidden on the Dashboard stay hidden here */
function RoomHelpers({ room }: { room: Room }) {
  const dash = useLayout((s) => s.layout?.dashboard)
  const list = (useHelpers().rooms.get(room.id) ?? []).filter((e) => !isRowHidden(dash, roomKey(room.id), `helper|${e.entity_id}`))
  if (!list.length) return null
  return (
    <div className="grid grid-cols-1 gap-1" data-room-helpers>
      <Heading Icon={SlidersHorizontal}>{t('Helpers')}</Heading>
      {list.map((e) => (
        <EntityRow key={e.entity_id} e={e} name={nameIn(friendlyName(e), room)} />
      ))}
    </div>
  )
}

export function RoomView({ room }: { room: Room }) {
  const stats = useRoomStats()[room.id] as RoomStats | undefined
  const level = useLayout((s) => activeLevel(s))
  const floors = useLayout((s) => s.layout?.levels.length ?? 1)
  // Drawn again when something bound on this floor changes, not with every reading of the home
  useHa((s) => boundStates(s.entities, level))
  const { entities } = useHa.getState()
  const select = useLayout((s) => s.select)
  const bound = (level ? itemsOf(level, room.id) : []).filter((it) => bindingsOf(it).some((id) => entities[id]))
  // The big readings are up at the top: a plain temperature sensor needs no tile of its own
  const items = bound.filter((it) => it.kind !== 'tempSensor')
  const co2 = bound.flatMap(bindingsOf).map((id) => entities[id]).find((e): e is HassEntity => e?.attributes.device_class === 'carbon_dioxide' && !isUnavailable(e))
  const lit = Boolean(stats?.lightsOn)
  return (
    <div className={panel} data-room-card={room.id}>
      <CardHeader
        eyebrow={floors > 1 && level ? levelName(level) : bound.length ? tn(bound.length, '{count} device', '{count} devices') : t('Room')}
        title={room.name}
        Icon={roomIcon(room)}
        tint={lit ? 'var(--sun)' : null}
        onClose={() => {
          select(null)
          useView.getState().request({ kind: 'house' })
        }}
      />
      <div className={`${body} gap-4`}>
        {(stats?.temp != null || stats?.humidity != null || co2) && (
          <div className="flex gap-2">
            {stats?.temp != null && <Reading Icon={Thermometer} label={t('Temperature')} value={`${fmt(stats.temp)}°`} />}
            {stats?.humidity != null && <Reading Icon={Droplets} label={t('Humidity')} value={t('{value}%', { value: fmt(stats.humidity, 0) })} />}
            {co2 && <Reading Icon={Wind} label="CO₂" value={`${fmt(Number(co2.state), 0)} ppm`} />}
          </div>
        )}
        {stats && stats.lightEntities.length > 0 && <RoomLights lights={stats.lightEntities} />}
        {items.length > 0 ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-2">
            {items.map((it) => (
              <DeviceTile key={it.id} item={it} room={room} entities={entities} onOpen={() => select({ type: 'item', id: it.id })} />
            ))}
          </div>
        ) : (
          bound.length === 0 && <p className="px-1 text-[13px] text-ink-3">{t('No bound devices in this room.')}</p>
        )}
        <RoomHelpers room={room} />
        <CleanRoom room={room} />
        {/* The first-person walk starts in this room (FpsControls starts from the selected room) */}
        <button type="button" id="room-walk" onClick={() => useView.getState().setFps(true)} className={wideButton}>
          <PersonStanding size={18} />
          {t('Walk this room (first person)')}
        </button>
      </div>
    </div>
  )
}

/* ---------- the whole home ---------- */

/** Scenes and scripts of Home Assistant, run with one press. The ones hidden on the Dashboard stay hidden here. */
function Scenes() {
  const dash = useLayout((s) => s.layout?.dashboard)
  const row = useWheelScrollX<HTMLDivElement>()
  const [ran, setRan] = useState<string | null>(null)
  useEffect(() => {
    if (!ran) return
    const id = setTimeout(() => setRan(null), 1600)
    return () => clearTimeout(id)
  }, [ran])
  const scenes = useScenes()
    .filter((e) => !isRowHidden(dash, 'scenes', e.entity_id))
    .slice(0, 16)
  const speaks = useSpeakers().all.length > 0
  if (!scenes.length && !speaks) return null
  return (
    <div ref={row} data-wheel-row="scenes" className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
      <AnnounceButton />
      {scenes.map((e) => (
        <button
          key={e.entity_id}
          type="button"
          data-scene={e.entity_id}
          onClick={() => {
            tick()
            setRan(e.entity_id)
            void toggle(e)
          }}
          className={`flex h-12 max-w-52 shrink-0 touch-manipulation items-center gap-2 rounded-full pl-3.5 pr-4 text-[13.5px] font-semibold transition-colors ${ran === e.entity_id ? 'bg-brand text-on-brand' : 'bg-surface-2 text-ink'}`}
        >
          <Sparkles size={16} className={`shrink-0 ${ran === e.entity_id ? '' : 'text-brand'}`} />
          <span className="truncate">{friendlyName(e)}</span>
        </button>
      ))}
    </div>
  )
}

/** What was pinned with the star, with its controls: on this floor or another, in the plan or not */
function Favorites() {
  const ids = useLayout((s) => s.layout?.dashboard?.favorites)
  const list = useHa(useShallow((s) => (ids ?? []).flatMap((id) => s.entities[id] ?? [])))
  const places = useItemOf()
  if (!list.length) return null
  return (
    <div className="grid grid-cols-1 gap-0.5" data-favorites>
      <Heading Icon={Star}>{t('Favorites')}</Heading>
      {list.map((e) => {
        const at = places.get(e.entity_id)
        const main = at?.item.entityId === e.entity_id
        return <EntityRow key={e.entity_id} e={e} item={at?.item} name={at && main ? itemName(at.item, e) : undefined} Icon={at && main ? KIND_ICON[at.item.kind] : undefined} onOpen={at && (() => goToItem(at.item, at.level))} />
      })}
    </div>
  )
}

/** A room as a tile: its icon turns the lights of the room on and off, the rest opens the room */
function RoomTile({ room, stats }: { room: Room; stats?: RoomStats }) {
  const lights = stats?.lightEntities.filter((e) => !isUnavailable(e)) ?? []
  const lit = lights.filter(isActive)
  const open = () => {
    useLayout.getState().select({ type: 'room', id: room.id })
    useView.getState().request({ kind: 'room', id: room.id })
  }
  return (
    <div data-room-tile={room.id} className="grid min-w-0 grid-cols-[auto_1fr] items-center gap-x-2 rounded-[20px] bg-surface-2 p-2">
      <button
        type="button"
        onClick={() => {
          tick()
          if (lights.length) switchLights((lit.length ? lit : lights).map((e) => e.entity_id), !lit.length)
          else open()
        }}
        aria-pressed={lights.length ? lit.length > 0 : undefined}
        aria-label={lights.length ? (lit.length ? t('Turn off all lights') : t('Turn on all lights')) : t('Open the room')}
        title={lights.length ? (lit.length ? t('Turn off all lights') : t('Turn on all lights')) : t('Open the room')}
        className={`grid size-11 touch-manipulation place-items-center rounded-full transition-[background-color,scale] active:scale-90 ${lit.length ? 'bg-sun text-on-sun' : 'bg-surface text-ink-2 hover:text-ink'}`}
      >
        <RoomIcon room={room} size={20} strokeWidth={2.1} />
      </button>
      <button type="button" onClick={open} tabIndex={-1} aria-hidden className="h-full min-w-0 touch-manipulation pr-1.5 text-right text-[17px] font-semibold tabular-nums">
        {stats?.temp != null ? `${fmt(stats.temp)}°` : ''}
      </button>
      <button type="button" onClick={open} className="col-span-2 grid min-w-0 touch-manipulation gap-px px-1 pb-0.5 pt-2 text-left leading-tight">
        <span className="truncate text-[14px] font-semibold">{room.name}</span>
        <span className="truncate text-[12px] text-ink-2">{lights.length ? (lit.length ? tn(lit.length, '{count} light on', '{count} lights on') : t('Lights off')) : t('No lights')}</span>
      </button>
    </div>
  )
}

export function Overview() {
  const stats = useRoomStats()
  const level = useLayout((s) => activeLevel(s))
  const now = useClock()
  // How much of what is bound on this floor Home Assistant has at all
  const ids = useMemo(() => (level?.items ?? []).flatMap(bindingsOf), [level])
  const missing = useHa((s) => ids.filter((id) => !s.entities[id]).length)
  const connected = useHa((s) => countOf(s.entities) > 0)
  const mismatch = ids.length > 0 && connected && missing / ids.length > 0.5
  // Collapsible: when collapsed only the header shows; the choice is remembered
  const [small, setSmall] = useState(() => {
    try {
      return localStorage.getItem('homescape-overview-small') === '1'
    } catch {
      return false
    }
  })
  const toggleSmall = () => {
    setSmall(!small)
    try {
      localStorage.setItem('homescape-overview-small', small ? '0' : '1')
    } catch {
      /* storage unavailable */
    }
  }
  const home = useLayout((s) => homesOf(s).find((h) => h.id === activeHomeId(s))?.name ?? t('My home'))
  // Street surfaces are no rooms of the home; an outdoor area shows once something in it is bound
  const rooms = useHa(useShallow((s) => (level?.rooms ?? []).filter((r) => !isStreetSurface(r) && (!isOutdoor(r) || (level && itemsOf(level, r.id).some((it) => bindingsOf(it).some((id) => s.entities[id])))))))

  return (
    <div className={panel} data-overview>
      <div className="flex items-center gap-3 px-5 pb-3 pt-4">
        <div className="min-w-0 flex-1">
          <p className="text-[38px] font-semibold leading-none tracking-[-0.03em]" data-clock>
            <ClockText now={now} />
          </p>
          <p className="mt-1.5 truncate text-[13px] text-ink-2 first-letter:uppercase">{dayText(now)}</p>
        </div>
        {ids.length > 0 && (
          <button
            type="button"
            id="overview-log"
            onClick={openLog}
            className="grid size-11 shrink-0 touch-manipulation place-items-center self-start rounded-full bg-surface-2 text-ink-2 hover:text-ink"
            title={t('House log')}
            aria-label={t('House log')}
          >
            <History size={18} />
          </button>
        )}
        <button
          type="button"
          id="overview-toggle"
          onClick={toggleSmall}
          className="grid size-11 shrink-0 touch-manipulation place-items-center self-start rounded-full bg-surface-2 text-ink-2 hover:text-ink"
          title={small ? t('Show rooms') : t('Collapse')}
          aria-expanded={!small}
          aria-label={home}
        >
          {small ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
        </button>
      </div>
      {!small && (
        <div className={`${body} gap-3.5`}>
          {mismatch && (
            <div className="grid gap-2.5 rounded-2xl bg-warn-50 p-3.5 text-[13px] text-ink-2">
              <p className="flex gap-2">
                <TriangleAlert size={16} className="mt-0.5 shrink-0 text-warn" />
                {t('Most devices in this plan are not in the connected Home Assistant.')}
              </p>
              <button type="button" onClick={regenerateFromHa} className={mainButton}>
                {t('Build the plan from this Home Assistant')}
              </button>
            </div>
          )}
          {(level?.rooms.length ?? 0) === 0 && (
            <div className="grid gap-3">
              <p className="px-1 text-[13.5px] leading-relaxed text-ink-2">{t('The plan is empty. Switch to edit mode, draw the rooms and place the devices.')}</p>
              <button type="button" onClick={() => enterEdit()} className={mainButton}>
                <Pencil size={16} />
                {t('Draw your home')}
              </button>
            </div>
          )}
          <AttentionTop />
          <WasteHint id="overview-waste" />
          {missing < ids.length && <RoutineButtons className="grid grid-cols-2 gap-2" />}
          <Scenes />
          <Favorites />
          {rooms.length > 0 && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-2">
              {rooms.map((r) => (
                <RoomTile key={r.id} room={r} stats={stats[r.id]} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
