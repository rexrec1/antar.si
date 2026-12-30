import { create } from 'zustand'

/*
 * Moj dom 3D on a tablet on the wall: what this one device does by itself. The screen stays on, a clock takes over while
 * nobody touches it, the whole home is back after a while, a PIN keeps the plan and the settings from guests and children.
 * Every choice belongs to the device (this browser), never to the home: a phone and a wall tablet need different ones.
 * The settings window is ui/SettingsDialog.tsx; idle time is watched in ui/idle.ts. No three.js here.
 */

export type SaverLook = 'clock' | 'photos' | 'home'

export interface TabletSettings {
  /** Keep the screen on while Moj dom 3D is open (ui/awake.ts) */
  awake: boolean
  /** Minutes without a touch until the clock shows; 0: never */
  saver: number
  /** The clock on a quiet background or over photos (3D rests), or the living home with a small clock */
  look: SaverLook
  /** The media folder of Home Assistant its photos come from; null: all of "My media" */
  photos: { id: string; name: string } | null
  /** Darker clock at night */
  dim: boolean
  /** Minutes without a touch until open cards close and the whole home shows; 0: never */
  goHome: number
  /** What shows then, and when the app starts */
  start: 'home' | 'dashboard'
  /** Floor that shows then: the one the tablet hangs on; null: the floor that is open */
  level: string | null
  /** Sensor of Home Assistant that wakes the screen (motion in front of the tablet); null: only a touch */
  wakeOn: string | null
  /** Messages of Home Assistant (persistent notifications) appear on this screen */
  notices: boolean
  /** Says when the washing machine, the dryer or the dishwasher has finished (ui/machines.ts) */
  machines: boolean
  /** Reminds the evening before a waste collection, and puts the bins in front of the house (ui/waste.ts) */
  waste: boolean
  /** A short buzz under the finger, where the device has one */
  haptics: boolean
}

const KEY = 'homescape-tablet'
const DEFAULTS: TabletSettings = { awake: false, saver: 0, look: 'clock', photos: null, dim: true, goHome: 0, start: 'home', level: null, wakeOn: null, notices: true, machines: true, waste: true, haptics: true }
/** What a tablet on the wall needs: one button in the settings turns it on */
export const WALL: Partial<TabletSettings> = { awake: true, saver: 5, goHome: 2, dim: true }
/** Choices of minutes in the settings */
export const SAVER_MIN = [0, 1, 3, 5, 10, 30]
export const HOME_MIN = [0, 1, 2, 5, 10]

function read(): TabletSettings {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<TabletSettings>
    const bool = (k: 'awake' | 'dim' | 'notices' | 'machines' | 'waste' | 'haptics') => (typeof v[k] === 'boolean' ? v[k] : DEFAULTS[k])
    const min = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 240 ? n : 0)
    return {
      awake: bool('awake'),
      saver: min(v.saver),
      look: v.look === 'home' || v.look === 'photos' ? v.look : 'clock',
      photos: typeof v.photos?.id === 'string' && typeof v.photos.name === 'string' ? { id: v.photos.id, name: v.photos.name } : null,
      dim: bool('dim'),
      goHome: min(v.goHome),
      start: v.start === 'dashboard' ? 'dashboard' : 'home',
      level: typeof v.level === 'string' ? v.level : null,
      wakeOn: typeof v.wakeOn === 'string' ? v.wakeOn : null,
      notices: bool('notices'),
      machines: bool('machines'),
      waste: bool('waste'),
      haptics: bool('haptics'),
    }
  } catch {
    return DEFAULTS
  }
}

interface TabletState extends TabletSettings {
  set: (patch: Partial<TabletSettings>) => void
}
export const useTablet = create<TabletState>()((set, get) => ({
  ...read(),
  set: (patch) => {
    set(patch)
    const { set: _, ...rest } = get()
    void _
    try {
      localStorage.setItem(KEY, JSON.stringify(rest))
    } catch {
      /* storage unavailable: valid for this session only */
    }
  },
}))

/** Whether the wall tablet settings are on (the button in the settings shows it) */
export const isWall = (s: TabletSettings) => s.awake && s.saver > 0 && s.goHome > 0

/** An Android tablet: a touch screen without a mouse, wider than a phone */
export const isAndroidTablet = () => /Android/.test(navigator.userAgent) && !/Mobile/.test(navigator.userAgent)
