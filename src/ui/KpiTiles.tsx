import { Cctv, DoorOpen, Lightbulb, type LucideIcon, PartyPopper, Plug, ShieldHalf, Thermometer, Zap } from 'lucide-react'
import { useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { canToggle, switchLights, toggle } from '@/ha/actions'
import { friendlyName, isActive, stateLabel } from '@/ha/derive'
import { useHa } from '@/ha/store'
import type { HassEntity } from '@/ha/types'
import { t, tn } from '@/i18n'
import { itemLightIds } from '@/model/bindings'
import { isLightKind } from '@/model/catalog'
import { levelName, useLayout } from '@/model/layoutStore'
import { useView } from '@/scene/camera'
import { AgendaChip, TodoChip } from './Agenda'
import { AlarmControl } from './AlarmControl'
import { AttentionChip } from './Attention'
import { itemName } from './Bindings'
import { useCameras } from './cameraState'
import { chipClass } from './chip'
import { EnergyList, mainPower, powerText } from './Energy'
import { FireworksButton } from './FestiveControls'
import { tick } from './haptics'
import { KIND_ICON } from './kindIcons'
import { usePeoplePanel } from './peoplePanelState'
import { PersonAvatar } from './PersonAvatar'
import { Popover } from './Popover'
import { RoomIcon } from './RoomIcon'
import { Switch } from './Switch'
import { TimerChip } from './Timers'
import { nameIn } from './shortName'
import { tintIn } from './tints'
import { useCameraList } from './useCameraList'
import { toggleHeat, useHeatKind } from './useHeat'
import { fmt, type HomeLists, type Place, useEnergyNow, useHomeAlarm, useHomeLists } from './useHome'
import { useWhereabouts } from './useHousehold'
import { useWheelScrollX } from './useWheelScrollX'
import { WasteChip } from './WasteChip'
import { WeatherTile } from './WeatherTile'
import { useYearEnd } from './yearEndState'

/*
 * Status chips of the whole home, one row over the scene: what needs a look (only when there is something), lights on, temperature, weather, open doors and windows, running
 * devices, power, security, who is home, cameras. A chip is an icon and a value; a press opens the list behind it, with the
 * switches right there. The row scrolls sideways when it does not fit.
 */

/** Icon of a chip: neutral, or in the color of what is on, open or wrong */
function ChipIcon({ Icon, tint }: { Icon: LucideIcon; tint?: string | null }) {
  return (
    <span className={`grid size-9 shrink-0 place-items-center rounded-full ${tint ? 'tinted' : 'bg-surface-2 text-ink-2'}`} style={tint ? ({ '--tint': tint } as React.CSSProperties) : undefined}>
      <Icon size={18} strokeWidth={2.2} />
    </span>
  )
}

function Chip({ id, icon, label, value, tint, children, width }: { id: string; icon: LucideIcon; label: string; value: string; tint?: string | null; children?: (close: () => void) => React.ReactNode; width?: number }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  const close = () => setOpen(false)
  return (
    <>
      <button
        ref={ref}
        type="button"
        id={id}
        aria-expanded={children ? open : undefined}
        title={label}
        onClick={() => {
          tick()
          setOpen((o) => !o)
        }}
        className={chipClass}
      >
        <ChipIcon Icon={icon} tint={tint} />
        <span className="sr-only">{label} </span>
        <span className="text-[15px] font-semibold tabular-nums">{value}</span>
      </button>
      {open && children && (
        <Popover anchor={ref} onClose={close} label={label} width={width}>
          {children(close)}
        </Popover>
      )}
    </>
  )
}

const head = 'flex items-center justify-between gap-3 px-1.5 pb-2'
const bigTitle = 'text-[15px] font-semibold'
const pill = 'h-10 shrink-0 touch-manipulation rounded-full bg-surface-2 px-4 text-[13px] font-semibold text-ink-2 hover:text-ink disabled:opacity-40'

/** Shows an item in the 3D home and opens its card (changing the floor when it is on another one) */
function goTo({ item, level, room }: Place) {
  const L = useLayout.getState()
  if (L.levelId !== level.id) L.setLevel(level.id)
  L.select({ type: 'item', id: item.id })
  if (room) useView.getState().request({ kind: 'room', id: room.id })
}

/** A device in a list: press its name to see it in the home, the switch turns it on or off */
function PlaceRow({ place, close, state }: { place: Place; close: () => void; state?: boolean }) {
  const { e, item, room } = place
  const Icon = KIND_ICON[item.kind]
  const on = isActive(e)
  const tint = tintIn(item, e)
  // A light that belongs to something else (behind the TV, on the headboard) goes by its own name
  const name = item.entityId === e.entity_id || isLightKind(item.kind) ? itemName(item, e) : itemLightIds(item).includes(e.entity_id) ? friendlyName(e) : itemName(item)
  return (
    <div className="flex items-center gap-1 rounded-xl pr-2 hover:bg-surface-2">
      <button
        type="button"
        onClick={() => {
          close()
          goTo(place)
        }}
        className="flex min-h-13 min-w-0 flex-1 touch-manipulation items-center gap-3 px-1.5 text-left"
      >
        <span className={`grid size-10 shrink-0 place-items-center rounded-full ${on ? 'tinted' : 'bg-surface-2 text-ink-3'}`} style={{ '--tint': tint } as React.CSSProperties}>
          <Icon size={18} />
        </span>
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-[13.5px] font-semibold">{nameIn(name, room)}</span>
          <span className="block truncate text-[12px] text-ink-3">{[room?.name, state ? stateLabel(e) : null].filter(Boolean).join(' · ')}</span>
        </span>
      </button>
      {canToggle(e) && !state && <Switch on={on} tint={tint} label={t('Turn on or off')} onChange={() => (tick(), void toggle(e))} />}
    </div>
  )
}

function Lights({ lists, close }: { lists: HomeLists; close: () => void }) {
  // Lights switched off here stay in the list (off) until it closes, so a wrong press can be undone
  const [seen, setSeen] = useState<Place[]>(lists.lit)
  const now = useHa(useShallow((s) => seen.map((p) => s.entities[p.e.entity_id])))
  const fresh = lists.lit.filter((p) => !seen.some((q) => q.e.entity_id === p.e.entity_id))
  if (fresh.length) setSeen([...seen, ...fresh])
  const rows = seen.flatMap((p, i) => (now[i] ? [{ ...p, e: now[i] }] : []))
  return (
    <>
      <div className={head}>
        <span className={bigTitle}>{lists.lit.length ? tn(lists.lit.length, '{count} light on', '{count} lights on') : t('All lights are off')}</span>
        <button type="button" disabled={!lists.lit.length} className={pill} onClick={() => (tick(), switchLights(lists.lit.map((p) => p.e.entity_id), false))}>
          {t('Turn off all')}
        </button>
      </div>
      {rows.map((p) => (
        <PlaceRow key={p.e.entity_id} place={p} close={close} />
      ))}
    </>
  )
}

function Air({ lists, close }: { lists: HomeLists; close: () => void }) {
  const levels = useLayout((s) => s.layout?.levels.length ?? 1)
  const heat = useHeatKind()
  return (
    <>
      <div className={head}>
        <span className={bigTitle}>{t('Temperature in the rooms')}</span>
      </div>
      {!lists.air.length && <p className="px-1.5 pb-1 text-[13px] text-ink-2">{t('No room has a temperature sensor yet.')}</p>}
      {lists.air.map(({ level, room, temp, humidity }) => (
        <button
          key={room.id}
          type="button"
          onClick={() => {
            close()
            const L = useLayout.getState()
            if (L.levelId !== level.id) L.setLevel(level.id)
            L.select({ type: 'room', id: room.id })
            useView.getState().request({ kind: 'room', id: room.id })
          }}
          className="flex min-h-12 w-full touch-manipulation items-center gap-3 rounded-xl px-1.5 text-left hover:bg-surface-2"
        >
          <RoomIcon room={room} size={18} className="shrink-0 text-ink-3" />
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-[13.5px] font-semibold">{room.name}</span>
            {levels > 1 && <span className="block truncate text-[12px] text-ink-3">{levelName(level)}</span>}
          </span>
          {humidity != null && <span className="text-[13px] tabular-nums text-ink-3">{t('{percent}%', { percent: fmt(humidity, 0) })}</span>}
          <span className="w-14 text-right text-[16px] font-semibold tabular-nums">{temp != null ? `${fmt(temp)}°` : '-'}</span>
        </button>
      ))}
      {lists.air.length > 0 && !heat && (
        <button
          type="button"
          id="air-heat"
          onClick={() => {
            close()
            toggleHeat()
          }}
          className="mt-1 flex h-11 w-full touch-manipulation items-center justify-center gap-2 rounded-xl bg-surface-2 text-[13.5px] font-semibold hover:bg-brand-50"
        >
          <Thermometer size={17} />
          {t('Show as a heat map')}
        </button>
      )}
    </>
  )
}

function Places({ title, places, close, none, state }: { title: string; places: Place[]; close: () => void; none: string; state?: boolean }) {
  return (
    <>
      <div className={head}>
        <span className={bigTitle}>{title}</span>
      </div>
      {!places.length && <p className="px-1.5 pb-1 text-[13px] text-ink-2">{none}</p>}
      {places.map((p) => (
        <PlaceRow key={p.e.entity_id} place={p} close={close} state={state} />
      ))}
    </>
  )
}

/** Power now (ui/Energy.tsx). Hidden while no sensor measures the home, the grid or the sun. */
function EnergyChip() {
  const now = useEnergyNow()
  if (now.home == null && now.solar == null && now.grid == null) return null
  return (
    <Chip id="kpi-energy" icon={Zap} label={t('Power now')} value={powerText(mainPower(now) ?? 0)} tint={now.solar && now.solar > 50 ? 'var(--ok)' : null}>
      {() => (
        <>
          <div className={head}>
            <span className={bigTitle}>{t('Power now')}</span>
          </div>
          <EnergyList now={now} />
        </>
      )}
    </Chip>
  )
}

/** Security: the mode of the Home Assistant alarm; a press opens the mode buttons (AlarmControl). Hidden without an alarm. */
function SecurityChip({ alarm }: { alarm: HassEntity }) {
  const [open, setOpen] = useState(false)
  // The alarm goes off: the list closes, the way to stop it is the banner (AlarmBanner)
  const sounding = alarm.state === 'triggered'
  const [was, setWas] = useState(sounding)
  if (was !== sounding) {
    setWas(sounding)
    if (sounding) setOpen(false)
  }
  const ref = useRef<HTMLButtonElement>(null)
  const tint = alarm.state === 'disarmed' ? null : alarm.state === 'triggered' ? 'var(--miss)' : alarm.state.startsWith('armed') ? 'var(--ok)' : 'var(--sun)'
  return (
    <>
      <button ref={ref} type="button" id="kpi-security" onClick={() => (tick(), setOpen((o) => !o))} aria-expanded={open} title={t('Security')} className={chipClass}>
        <ChipIcon Icon={ShieldHalf} tint={tint} />
        <span className="sr-only">{t('Security')} </span>
        <span className="max-w-32 truncate text-[15px] font-semibold">{stateLabel(alarm)}</span>
      </button>
      {open && (
        <Popover anchor={ref} onClose={() => setOpen(false)} label={t('Security mode')}>
          <AlarmControl e={alarm} />
        </Popover>
      )}
    </>
  )
}

/** Cameras: opens the live pictures (one camera large, several side by side). Hidden without a camera. */
function CamerasChip() {
  const cameras = useCameraList()
  if (!cameras.length) return null
  return (
    <button type="button" id="kpi-cameras" title={t('Cameras')} onClick={() => (tick(), cameras.length === 1 ? useCameras.getState().show(cameras[0].key) : useCameras.getState().showAll())} className={chipClass}>
      <ChipIcon Icon={Cctv} tint="var(--brand)" />
      <span className="sr-only">{t('Cameras')} </span>
      <span className="text-[15px] font-semibold tabular-nums">{cameras.length}</span>
    </button>
  )
}

/** Who is home: the photos of Home Assistant's people (dimmed while away); opens the People panel. Hidden without a person entity. */
function PeopleChip() {
  const people = useWhereabouts().filter((w) => w.entity)
  const open = usePeoplePanel((s) => s.open)
  if (!people.length) return null
  const home = people.filter((w) => !w.away).length
  return (
    <button
      type="button"
      id="kpi-people"
      aria-expanded={open}
      onClick={() => usePeoplePanel.getState().setOpen(!open)}
      title={people.map((w) => `${w.person.name}: ${w.label || t('Not known')}`).join('\n')}
      className={chipClass}
    >
      <span className="flex -space-x-2.5">
        {people.slice(0, 4).map((w, i) => (
          <PersonAvatar key={w.person.id} name={w.person.name} photo={w.photo} index={i} away={w.away} className="size-9 rounded-full text-[12px] ring-2 ring-surface" />
        ))}
      </span>
      <span className="sr-only">{t('At home')} </span>
      <span className="text-[15px] font-semibold tabular-nums">{home ? `${home}/${people.length}` : t('Nobody')}</span>
    </button>
  )
}

/** New Year's Eve: how long until midnight, and fireworks to try out */
function YearChip() {
  const { eve, year, now } = useYearEnd()
  if (!eve) return null
  const min = Math.max(1, Math.ceil((new Date(year, 0, 1).getTime() - now) / 60_000))
  const time = min < 60 ? tn(min, '{count} min', '{count} min') : t('{hours} h {minutes} min', { hours: Math.floor(min / 60), minutes: min % 60 })
  return (
    <Chip id="kpi-newyear" icon={PartyPopper} label={t('New Year')} value={t('{year} in {time}', { year: String(year), time })} tint="var(--brand)">
      {(close) => (
        <div className="grid gap-3 p-1">
          <p className="text-[13.5px] leading-snug text-ink-2">{t('At midnight fireworks go up over your home, right here on the screen.')}</p>
          <div className="grid" onClick={close}>
            <FireworksButton id="newyear-fireworks" />
          </div>
        </div>
      )}
    </Chip>
  )
}

export default function KpiTiles() {
  const lists = useHomeLists()
  const alarm = useHomeAlarm()
  const row = useWheelScrollX<HTMLDivElement>()
  return (
    // As wide as the right panel and the tool column leave (ui/panelState.ts, --panel); the quick pill avoids the chips
    // (#kpi-tiles). Only the chips take the pointer: the scene between them can be hovered and dragged.
    <div
      id="kpi-tiles"
      ref={row}
      data-wheel-row="chips"
      className="pointer-events-none absolute left-0 top-0 z-30 flex max-w-full gap-2 overflow-x-auto px-2 pb-12 pt-1 [mask-image:linear-gradient(90deg,#000_calc(100%-20px),transparent)] [scrollbar-width:none] *:pointer-events-auto sm:px-4 wide:max-w-[calc(100%-var(--panel)-60px)]"
    >
      <AttentionChip />
      <TimerChip />
      <WasteChip />
      <YearChip />
      <Chip id="kpi-lights" icon={Lightbulb} label={t('Lights on')} value={String(lists.lit.length)} tint={lists.lit.length ? 'var(--sun)' : null}>
        {(close) => <Lights lists={lists} close={close} />}
      </Chip>
      <Chip id="kpi-temperature" icon={Thermometer} label={t('Average temperature')} value={`${fmt(lists.avgTemp)}°`}>
        {(close) => <Air lists={lists} close={close} />}
      </Chip>
      <WeatherTile />
      <Chip id="kpi-openings" icon={DoorOpen} label={t('Doors / windows')} value={lists.open.length ? t('{count} open', { count: lists.open.length }) : t('Closed')} tint={lists.open.length ? 'var(--warn)' : null}>
        {(close) => <Places title={t('Doors / windows')} places={lists.open} close={close} none={t('Every door and window with a sensor is closed.')} state />}
      </Chip>
      <Chip id="kpi-devices" icon={Plug} label={t('Devices running')} value={String(lists.running.length)} tint={lists.running.length ? 'var(--brand)' : null}>
        {(close) => <Places title={t('Devices running')} places={lists.running} close={close} none={t('Nothing is running right now.')} />}
      </Chip>
      <EnergyChip />
      {alarm && <SecurityChip alarm={alarm} />}
      <PeopleChip />
      <CamerasChip />
      <TodoChip />
      <AgendaChip />
    </div>
  )
}
