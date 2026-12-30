import { AlarmSmoke, AppWindow, BellRing, Car, DoorOpen, Droplet, Footprints, House, Lightbulb, Lock, LockOpen, type LucideIcon, Package, PawPrint, Plug, Shield, ShieldAlert, ShieldCheck, User } from 'lucide-react'
import { friendlyName, stateLabel } from '@/ha/derive'
import { useHa } from '@/ha/store'
import { currentLang, t, tn } from '@/i18n'
import type { LogEntry, LogKind } from '@/model/houseLog'
import { itemName } from './Bindings'
import { domainIcon } from './domainIcons'
import { KIND_ICON } from './kindIcons'
import type { LogFilter } from './logState'
import { nameIn } from './shortName'

/* What the house log says about an event, and how it looks (model/houseLog.ts, ui/LogPanel.tsx, ui/LogBar.tsx) */

export const FILTER_NAME: Record<LogFilter, string> = {
  main: t('Important'),
  people: t('People'),
  openings: t('Doors and windows'),
  visits: t('Visits'),
  security: t('Security'),
  lights: t('Lights'),
  devices: t('Devices'),
  motion: t('Motion'),
}
export const FILTER_ICON: Record<LogKind, LucideIcon> = { people: User, openings: DoorOpen, visits: BellRing, security: Shield, lights: Lightbulb, devices: Plug, motion: Footprints }
/** One color for each kind, in the list, on its chip and on the slider */
export const LOG_TINT: Record<LogKind, string> = {
  people: 'var(--brand)',
  openings: 'var(--cover)',
  visits: 'var(--media)',
  security: 'var(--miss)',
  lights: 'var(--sun)',
  devices: 'var(--air)',
  motion: 'var(--ink-3)',
}

const main = (x: LogEntry) => useHa.getState().live[x.ids[0]]

/** Who or what it is about */
export function logTitle(x: LogEntry): string {
  const e = main(x)
  if (x.room && (x.what === 'motion' || (x.kind === 'lights' && x.ids.length > 1))) return x.room.name
  if (x.what === 'rang' && !x.item) return t('Doorbell')
  return x.item ? itemName(x.item, e) : friendlyName(e)
}

/** What happened */
export function logFact(x: LogEntry): string {
  switch (x.what) {
    case 'came':
      return t('Came home')
    case 'left':
      return t('Left home')
    case 'opened':
      return t('Opened')
    case 'rang':
      return t('Someone rang')
    case 'person':
      return t('Person seen')
    case 'animal':
      return t('Animal seen')
    case 'vehicle':
      return t('Vehicle seen')
    case 'package':
      return t('Parcel seen')
    case 'unlocked':
      return t('Unlocked')
    case 'leak':
      return t('Water detected')
    case 'smoke':
      return t('Smoke detected')
    case 'gas':
      return t('Gas detected')
    case 'co':
      return t('Carbon monoxide detected')
    case 'safety':
      return t('Not safe')
    case 'jammed':
      return t('The lock is jammed')
    case 'on':
      return x.kind === 'lights' && x.ids.length > 1 ? tn(x.ids.length, '{count} light on', '{count} lights on') : t('Switched on')
    case 'played':
      return t('Playing')
    case 'worked':
      return t('Running')
    case 'motion':
      return t('Motion')
  }
  const e = main(x)
  return e ? stateLabel({ ...e, state: x.state ?? e.state }) : (x.state ?? '')
}

export const logClock = (ms: number) => new Date(ms).toLocaleTimeString(currentLang(), { hour: 'numeric', minute: '2-digit' })

/** Until when it lasted, or that it still does (today: is the day that is shown today?); null: it was over in a moment */
export function logUntil(x: LogEntry, today: boolean): string | null {
  if (x.brief || x.what === 'came') return null
  if (x.until == null) return !today ? null : x.what === 'opened' ? t('still open') : x.what === 'left' ? t('still away') : t('still now')
  return x.until - x.at < 60_000 ? null : t('until {time}', { time: logClock(x.until) })
}

/** The room, when the name of the thing does not say it already */
export function logRoom(x: LogEntry): string | null {
  const title = logTitle(x)
  return x.room && x.room.name !== title && nameIn(title, x.room) === title ? x.room.name : null
}

export function logIcon(x: LogEntry): LucideIcon {
  switch (x.what) {
    case 'came':
    case 'left':
      return House
    case 'rang':
      return BellRing
    case 'person':
      return User
    case 'animal':
      return PawPrint
    case 'vehicle':
      return Car
    case 'package':
      return Package
    case 'unlocked':
      return LockOpen
    case 'jammed':
      return Lock
    case 'alarm':
      return x.state === 'disarmed' ? ShieldCheck : Shield
    case 'leak':
      return Droplet
    case 'smoke':
    case 'gas':
    case 'co':
      return AlarmSmoke
    case 'triggered':
    case 'safety':
      return ShieldAlert
    case 'motion':
      return Footprints
  }
  if (x.kind === 'lights') return Lightbulb
  if (x.item) return KIND_ICON[x.item.kind]
  if (x.kind === 'openings') return /window/.test(x.ids[0]) ? AppWindow : DoorOpen
  const e = main(x)
  return e ? domainIcon(e) : Plug
}

/** "Today", "Yesterday", then the day with its date */
export function logDay(day: number, today: number): string {
  const n = Math.round((today - day) / 86_400_000)
  if (n <= 0) return t('Today')
  if (n === 1) return t('Yesterday')
  return new Date(day).toLocaleDateString(currentLang(), { weekday: 'long', day: 'numeric', month: 'long' })
}
