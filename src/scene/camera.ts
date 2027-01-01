import type CameraControlsImpl from 'camera-controls'
import type { Camera } from 'three'
import { create } from 'zustand'
import { isApartment } from '@/model/apartment'
import { bounds, homeBounds, isOutdoor, WALL_H } from '@/model/geometry'
import type { HeatKind } from '@/model/heat'
import { activeLevel, FLOOR_H, useLayout } from '@/model/layoutStore'
import type { Layout, RoofStyle, Room } from '@/model/types'
import { covered, isWide, panelSpace, sheetSpace, usePanel } from '@/ui/panelState'
import { isLite, type Quality, useAuto } from './quality'

/*
 * Camera API: access from outside the Canvas (UI buttons, dragging) and framing math.
 * In camera-controls setFocalOffset shifts the camera: +x moves the scene LEFT, +y moves the scene UP.
 */

let controls: CameraControlsImpl | null = null
/** No orbit controls in first person walk mode: FpsControls registers the camera (for the project test hook) */
let fpsCamera: Camera | null = null

export const FOV = 32
/** View direction from the target to the camera (isometric feel) */
const DIR = [0.55, 0.72, 0.68] as const
/** Wide screens: the tool column beside the right panel and, in edit mode, the toolbar on the left (px, with their gaps) */
const TOOLS_PX = 66
const EDIT_TOOLS_PX = 114
/** Vertical shift between the chips at the top and the room bar at the bottom (px): the drawn home rises above its floor's center */
const BIAS_PX = 22
/** The whole home keeps this far from the edges of the screen, the bar at the top and the room bar at the bottom (px) */
const EDGE_PX = 12
/** How far the roof reaches over the walls (m, scene/roof.ts) */
const EAVE = 0.5
const TOP_BAR_PX = 70
const ROOM_BAR_PX = 80
/** In edit mode the bottom build bar is this much taller than the room bar (px) */
const BUILD_BAR_EXTRA_PX = 120
/** The key of the heat map (ui/HeatMap.tsx): above the room bar, on narrow screens below the chips */
const HEAT_PX = 138
/** The slider of the house log (ui/LogBar.tsx) is this much taller than the room bar */
const LOG_PX = 58
const logOpen = () => document.documentElement.hasAttribute('data-log')
/** Editing on a phone: shift to the middle of the gap between the top bar (~64) and the build bar (~190), and the total vertical margin */
const NARROW_EDIT_UP_PX = 64
/** The build bar of a phone with its margins, and below which height of the screen it leaves while something is selected (ui/useWide.ts) */
const NARROW_BUILD_PX = 196
const SHORT_PX = 1000
const NARROW_EDIT_USED_PX = 260

/** house with sky: from low in front of it, with the sky above (fireworks, ui/yearEnd.ts) */
export type FocusTarget = { kind: 'house'; sky?: true } | { kind: 'room'; id: string }
/** What a left drag does: rotates (default) or pans (hand button, remembered). */
export type LeftDrag = 'pan' | 'rotate'

// v2: the default became "rotate"; the key was renewed so an old "pan" choice is not carried over.
const LEFT_KEY = 'homescape-left-drag-v2'
/** Picture quality; before it, only lite mode on or off was remembered (LITE_KEY) */
const QUALITY_KEY = 'homescape-quality'
const LITE_KEY = 'homescape-lite'
const INNER_KEY = 'homescape-inner-walls'
const PEOPLE_KEY = 'homescape-people'
const STREET_KEY = 'homescape-street'
const LABELS_KEY = 'homescape-labels'
const NAMES_KEY = 'homescape-names'

export interface StreetKinds {
  cars: boolean
  walkers: boolean
  kids: boolean
}
/** Roof styles picked before they became part of the plan (Layout.look, model/houseLook.ts), by home id: used until the plan has one */
function readRoofStyle(): Record<string, RoofStyle> {
  try {
    const v = JSON.parse(readPref(ROOF_STYLE_KEY) ?? '{}') as Record<string, RoofStyle>
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

/** Saved street life choice (all on when missing) */
function readStreet(): StreetKinds {
  const all = { cars: true, walkers: true, kids: true }
  try {
    const v = JSON.parse(readPref(STREET_KEY) ?? 'null') as Partial<StreetKinds> | null
    return v && typeof v === 'object' ? { ...all, ...v } : all
  } catch {
    return all
  }
}
const RESIDENTS_KEY = 'homescape-residents'
const AUTO_PEOPLE_KEY = 'homescape-auto-people'
const LOWER_KEY = 'homescape-lower-floors'
// v2: the old roof button switched to "Always" (which turned off lifting on approach); the new button toggles between Auto and Hidden
const ROOF_KEY = 'homescape-roof-v2'
/**
 * Roof display: auto (visible from afar; lifts when zooming in, selecting a room, in edit mode and in the plan view),
 * always, off.
 */
export type RoofMode = 'auto' | 'on' | 'off'
const ROOF_STYLE_KEY = 'homescape-roof-style'
/** Interior walls: full height (default, hides what is behind) or low (like a floor plan). */
export type InnerWalls = 'full' | 'low'
function readPref(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function writePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* storage unavailable: valid for this session only */
  }
}
const readQuality = (): Quality | 'auto' =>
  (['auto', 'high', 'standard', 'lite'] as const).find((q) => q === readPref(QUALITY_KEY)) ?? (readPref(LITE_KEY) === '1' ? 'lite' : 'auto')
const liteOf = (q: Quality | 'auto') => q === 'lite' || (q === 'auto' && isLite(useAuto.getState().step))
const readLeftDrag = (): LeftDrag => (readPref(LEFT_KEY) === 'pan' ? 'pan' : 'rotate')

interface ViewState {
  /** Top-down plan view */
  plan: boolean
  /** Space held: a left drag pans the camera, item/room interaction pauses */
  panKey: boolean
  /** ⌥ or ⇧ held: a left drag rotates the camera, item/room interaction pauses */
  rotateKey: boolean
  leftDrag: LeftDrag
  /** Picture quality, auto: what this device manages (scene/quality.ts). Remembered. */
  quality: Quality | 'auto'
  /** Lite mode (weak devices): no shadows, no ambient animations, 1x resolution; from the quality setting */
  lite: boolean
  /** Height of interior walls (full height is not cut while the camera turns) */
  innerWalls: InnerWalls
  /** Whether people in the home are shown (scene/People.tsx; in view mode). Remembered. */
  people: boolean
  /**
   * Street life (scene/StreetLife.tsx), each kind can be turned on and off separately: cars passing on the road,
   * pedestrians and dog walkers on the sidewalk, children on the playground. Remembered.
   */
  street: StreetKinds
  /**
   * Household size when the plan has no household of its own (Layout.household; model/residents.ts): number of people at
   * home when there is no motion (1-6, default 2). Remembered.
   */
  residents: number
  /** Home Assistant's people (person.*) join the household by themselves (model/persons.ts). Remembered. */
  autoPeople: boolean
  /** Whether lower floors are drawn below the active floor (building view in a multi-storey home). Remembered. */
  lowerFloors: boolean
  /** Room names on the 3D view in view mode (remembered); edit mode always shows them with their size */
  labels: boolean
  /** Names above the people and pets that have one (Layout.household, a pet item's name) in view mode. Remembered. */
  names: boolean
  /** Roof display (scene/Roofs.tsx). Remembered. */
  roof: RoofMode
  /** Whether the home is to be seen closed, from outside: roofs down, all floors in place (written by scene/Roofs.tsx) */
  closed: boolean
  /** The roof and the floors above the open one have flown off, nothing of them is left in the picture (written by scene/Roofs.tsx) */
  lidGone: boolean
  /** Edit mode: the house from outside is being chosen, so it is shown closed (ui/Inspector.tsx > HouseExterior) */
  exterior: boolean
  /** Roof styles of earlier versions (by home id); read only, ui/useHouseLook.ts */
  roofStyle: Record<string, RoofStyle>
  /** Whether first person (FPS) walk mode is on (scene/FpsControls.tsx) */
  fps: boolean
  /** The heat map: every room in the color of what is measured in it (model/heat.ts, scene/HeatLayer.tsx, ui/HeatMap.tsx); null: off */
  heat: HeatKind | null
  /** Whether the dashboard (control panel) is open (ui/Dashboard.tsx) */
  dashboard: boolean
  /** Latest framing request for CameraRig to carry out; nonce increases with every request */
  focus: FocusTarget
  nonce: number
  setPlan: (plan: boolean) => void
  setPanKey: (on: boolean) => void
  setRotateKey: (on: boolean) => void
  setLeftDrag: (mode: LeftDrag) => void
  setQuality: (quality: Quality | 'auto') => void
  /** Lite mode on, or back to Auto */
  setLite: (on: boolean) => void
  setInnerWalls: (v: InnerWalls) => void
  setPeople: (on: boolean) => void
  setStreet: (kind: keyof StreetKinds, on: boolean) => void
  setResidents: (n: number) => void
  setAutoPeople: (on: boolean) => void
  setLowerFloors: (on: boolean) => void
  setLabels: (on: boolean) => void
  setNames: (on: boolean) => void
  setRoof: (mode: RoofMode) => void
  setExterior: (on: boolean) => void
  setFps: (on: boolean) => void
  setHeat: (kind: HeatKind | null) => void
  setDashboard: (on: boolean) => void
  request: (focus: FocusTarget) => void
}

export const useView = create<ViewState>()((set, get) => ({
  plan: false,
  panKey: false,
  rotateKey: false,
  leftDrag: readLeftDrag(),
  quality: readQuality(),
  lite: liteOf(readQuality()),
  innerWalls: readPref(INNER_KEY) === 'low' ? 'low' : 'full',
  people: readPref(PEOPLE_KEY) !== '0',
  street: readStreet(),
  residents: Math.min(6, Math.max(1, Number(readPref(RESIDENTS_KEY)) || 2)),
  autoPeople: readPref(AUTO_PEOPLE_KEY) !== '0',
  lowerFloors: readPref(LOWER_KEY) !== '0',
  labels: readPref(LABELS_KEY) !== '0',
  names: readPref(NAMES_KEY) !== '0',
  roof: (['auto', 'on', 'off'] as const).find((m) => m === readPref(ROOF_KEY)) ?? 'auto',
  roofStyle: readRoofStyle(),
  closed: false,
  lidGone: true,
  exterior: false,
  fps: false,
  heat: null,
  dashboard: false,
  focus: { kind: 'house' },
  nonce: 0,
  setPlan: (plan) => set({ plan, nonce: get().nonce + 1 }),
  setPanKey: (panKey) => set({ panKey }),
  setRotateKey: (rotateKey) => set({ rotateKey }),
  setLeftDrag: (leftDrag) => {
    writePref(LEFT_KEY, leftDrag)
    set({ leftDrag })
  },
  setQuality: (quality) => {
    writePref(QUALITY_KEY, quality)
    set({ quality, lite: liteOf(quality) })
  },
  setLite: (lite) => get().setQuality(lite ? 'lite' : 'auto'),
  setInnerWalls: (innerWalls) => {
    writePref(INNER_KEY, innerWalls)
    set({ innerWalls })
  },
  setPeople: (people) => {
    writePref(PEOPLE_KEY, people ? '1' : '0')
    set({ people })
  },
  setStreet: (kind, on) => {
    const street = { ...get().street, [kind]: on }
    writePref(STREET_KEY, JSON.stringify(street))
    set({ street })
  },
  setResidents: (residents) => {
    writePref(RESIDENTS_KEY, String(residents))
    set({ residents })
  },
  setAutoPeople: (autoPeople) => {
    writePref(AUTO_PEOPLE_KEY, autoPeople ? '1' : '0')
    set({ autoPeople })
  },
  setLowerFloors: (lowerFloors) => {
    writePref(LOWER_KEY, lowerFloors ? '1' : '0')
    set({ lowerFloors })
  },
  setLabels: (labels) => {
    writePref(LABELS_KEY, labels ? '1' : '0')
    set({ labels })
  },
  setNames: (names) => {
    writePref(NAMES_KEY, names ? '1' : '0')
    set({ names })
  },
  setRoof: (roof) => {
    writePref(ROOF_KEY, roof)
    set({ roof })
  },
  setExterior: (exterior) => {
    if (exterior === get().exterior) return
    set({ exterior, ...(exterior ? { plan: false, focus: { kind: 'house' }, nonce: get().nonce + 1 } : {}) })
  },
  setFps: (fps) => set({ fps, ...(fps ? { plan: false, dashboard: false, heat: null } : { nonce: get().nonce + 1 }) }),
  setHeat: (heat) => set({ heat }),
  setDashboard: (dashboard) => set({ dashboard }),
  request: (focus) => set({ focus, nonce: get().nonce + 1 }),
}))

/** Whether a camera key is held (Space pans, ⌥/⇧ rotates): items and rooms cannot be dragged or selected meanwhile. */
export const cameraKey = () => {
  const v = useView.getState()
  return v.panKey || v.rotateKey
}

/** Minimum movement for a drag not to count as a click (px). */
export const DRAG_PX = 4
/**
 * Maximum slip that still counts as a click: a finger slides a few pixels while tapping (on iPad a tap counted as a drag
 * and the item did not toggle), so touch and pen get a wider margin.
 */
export const clickSlop = (pointerType?: string) => (pointerType === 'touch' || pointerType === 'pen' ? 14 : DRAG_PX)

/**
 * Kind of the last press (mouse, touch, pen): written on the window in the capture phase at press time. The click event's
 * own type cannot be trusted: on iPad WebKit can report a click from a finger tap as "mouse"; the tap then took the
 * "select" path instead of "toggle" and the quick pill never showed in a live home.
 */
export const pointerKind = { last: 'mouse' }
if (typeof window !== 'undefined')
  window.addEventListener(
    'pointerdown',
    (e) => {
      pointerKind.last = e.pointerType || 'mouse'
    },
    { capture: true, passive: true },
  )
/** Whether the last press was a finger (or a pen) */
export const isTouchPointer = () => pointerKind.last === 'touch' || pointerKind.last === 'pen'

export function registerControls(c: CameraControlsImpl | null) {
  controls = c
}

function viewport() {
  const w = window.innerWidth
  const h = window.innerHeight
  const edit = useLayout.getState().mode === 'edit'
  const wide = isWide()
  // On a narrow screen the whole card of what is selected stands over the scene, on a phone in place of the build bar (px); the
  // low one it starts with (ui/EditPeek.tsx) takes no more than that bar, so nothing moves when something gets selected
  const whole = edit && !wide && usePanel.getState().full && useLayout.getState().selection !== null
  const card = whole ? Math.max(0, usePanel.getState().sheet * h - (h < SHORT_PX ? NARROW_BUILD_PX : 0)) : 0
  // Extra vertical space taken by the UI (px): the framing fits into an area that much shorter.
  const heat = (useView.getState().heat ? HEAT_PX : 0) + (!edit && logOpen() ? LOG_PX : 0)
  const used = !edit ? heat : wide ? BUILD_BAR_EXTRA_PX : Math.min(NARROW_EDIT_USED_PX + card, 0.72 * h)
  return { w, h, wide, edit, used, card, heat }
}

/** The interface is off the screen (the clock over the living home, ui/Saver.tsx): the home has all of it */
let bare = false

const tanHalf = Math.tan((FOV * Math.PI) / 360)
/** Angle of the view with the sky over the ground (rad) */
const SKY = 0.17
const worldPerPx = (d: number, h: number) => (2 * d * tanHalf) / h

/** How far the point the camera looks at stands left of and above the middle of the screen (px) */
function shift(): [number, number] {
  if (bare) return [0, 0]
  const { h, wide, edit, used, card, heat } = viewport()
  // On a wide screen up by half the build bar's extra height; on a phone above the bottom card in view mode, between the top
  // bar and the build bar (or the card over it) in edit mode.
  // It is centered between what stands on the left (the edit toolbar) and on the right (the tool column and the panel, ui/panelState.ts)
  if (wide) return [(panelSpace() + TOOLS_PX - (edit ? EDIT_TOOLS_PX : 0)) / 2, -BIAS_PX + used / 2]
  // On a narrow screen the scene moves up while the bottom card is open (proportional to the card height), centered when closed
  return [0, edit ? NARROW_EDIT_UP_PX + card / 2 : Math.min(0.5, sheetSpace()) * 0.4 * h - heat / 2]
}

function panelOffset(d: number): [number, number, number] {
  const [left, up] = shift()
  const wpp = worldPerPx(d, window.innerHeight)
  return [left * wpp, up * wpp, 0]
}

/** Whether the whole home is looked at from above, room by room: in edit mode (unless its exterior is being chosen) and in the plan view */
const drawing = () => useView.getState().plan || (useLayout.getState().mode === 'edit' && !useView.getState().exterior)

/**
 * The closed house (scene/Roofs.tsx) shows all its floors: how much taller than one floor it is, and how far its middle is
 * above the open floor (m). Nothing while the roof is hidden, while drawing, on the heat map and in the house log: there only open floors show.
 */
function tallness(rooms: Room[], layout: Layout | null) {
  const v = useView.getState()
  const open = (layout?.levels.find((l) => l.rooms === rooms) ?? activeLevel(useLayout.getState()))?.elevation ?? 0
  if (!layout || (v.roof === 'off' && !v.exterior) || drawing() || v.heat || logOpen() || open < 0 || isApartment(layout)) return { more: 0, mid: 0 }
  const top = Math.max(0, ...layout.levels.filter((l) => l.rooms.length).map((l) => l.elevation ?? 0))
  // With the lower floors switched off the open one stands on the ground
  const base = v.lowerFloors ? 0 : open
  return { more: (top - base) * FLOOR_H, mid: ((top + base) / 2 - open) * FLOOR_H }
}

function fit(b: ReturnType<typeof bounds>, plan: boolean, more = 0) {
  const { w, h, wide, edit, used } = viewport()
  const free = wide && !bare ? w - panelSpace(w) - TOOLS_PX - (edit ? EDIT_TOOLS_PX : 0) - 24 : w
  const vfree = (h - used) / h
  const bw = b.maxX - b.minX
  const bd = b.maxZ - b.minZ
  if (plan) {
    // KPI cards on top, the room bar at the bottom: a wider vertical margin.
    const dW = (bw * 1.22) / (2 * tanHalf * (free / h))
    const dH = (bd * 1.6) / (2 * tanHalf * vfree)
    return Math.max(dW, dH, 6)
  }
  const span = (bw * 0.78 + bd * 0.63) * 1.08
  const vspan = (bw * 0.45 + bd * 0.62) * 0.75 + 2.4 + more * 0.75
  return Math.max(span / (2 * tanHalf * (free / h)), (vspan / (2 * tanHalf * vfree)) * 1.25, 7)
}

/**
 * How far away the camera has to be for a house (its floor plan and heights, m, from the point looked at) to stand in the
 * free part of the screen with all its corners. `fit` goes by the size alone: a narrow, deep house comes so close to the
 * camera with its front corner that the corner was cut off.
 */
function clear(b: ReturnType<typeof bounds>, low: number, high: number) {
  const { w, h, wide, edit, used } = viewport()
  const [left, up] = shift()
  const len = Math.hypot(...DIR)
  const [nx, ny, nz] = DIR.map((v) => v / len)
  const flat = Math.hypot(nx, nz)
  const q = h / (2 * tanHalf)
  const right = wide && !bare ? panelSpace(w) + TOOLS_PX : 0
  // From the middle of the screen to the edges of its free part (px)
  const L = w / 2 - EDGE_PX - (wide && edit ? EDIT_TOOLS_PX : 0)
  const R = w / 2 - EDGE_PX - right
  const T = h / 2 - (bare ? EDGE_PX : TOP_BAR_PX)
  const B = h / 2 - (bare ? EDGE_PX : ROOM_BAR_PX + used)
  let d = 0
  for (const x of [b.minX, b.maxX])
    for (const z of [b.minZ, b.maxZ])
      for (const y of [low, high]) {
        // The corner as the camera sees it: to the right, up, and how much nearer than the point looked at (m)
        const toRight = (x * nz - z * nx) / flat
        const toTop = y * flat - ((x * nx + z * nz) * ny) / flat
        const near = x * nx + y * ny + z * nz
        d = Math.max(d, (L * near - q * toRight) / Math.max(40, L - left), (R * near + q * toRight) / Math.max(40, R + left))
        // On a narrow screen the card at the bottom covers a part of the scene whatever the distance
        if (wide) d = Math.max(d, (T * near + q * toTop) / Math.max(40, T - up), (B * near - q * toTop) / Math.max(40, B + up))
      }
  return d
}

/** camera-controls measures from the middle of two fingers to one of them, and takes 0.95 to the power of an eighth of every pixel */
const PINCH = -16 / Math.log(0.95)
/** One finger moves nothing of the camera while it carries something (scene/carry.ts); what it does otherwise */
let quiet = false
let oneFinger: CameraControlsImpl['touches']['one'] = 0

export const cameraApi = {
  setEnabled: (on: boolean) => {
    if (controls) controls.enabled = on
  },
  /** Two fingers this far apart (px): the home gets larger as much as they move apart, so what is under them stays there. 0: the wheel again */
  setPinch: (px: number) => {
    if (controls) controls.dollySpeed = px ? PINCH / Math.max(40, px) : 1
  },
  /** The camera keeps still under one finger but goes on following it, so that a second one zooms and pans at once */
  setQuiet: (on: boolean) => {
    quiet = on
    if (controls) controls.touches.one = on ? 0 : oneFinger
  },
  /**
   * Mouse mapping (default: rotate):
   * - left drag rotates, pans or (while placing / drawing a room) does nothing, according to `left`;
   * - right and middle drag do the opposite of the user's left button choice (`base`): if left rotates, they pan.
   * Touch: one finger acts like the left button; two fingers zoom and do what one finger does not.
   * ACTION comes from the scene (this file is in the main bundle; keeps three/drei out of it).
   * camera-controls 3: SCREEN_PAN pans in the ground plane (horizontal = sideways, vertical = forward);
   * TRUCK lifts the target instead and does not feel like a map. verticalDragToForward no longer exists.
   */
  mapButtons: (left: LeftDrag | 'none', base: LeftDrag, ACTION: typeof CameraControlsImpl.ACTION) => {
    if (!controls) return
    controls.mouseButtons.left = left === 'none' ? ACTION.NONE : left === 'rotate' ? ACTION.ROTATE : ACTION.SCREEN_PAN
    const other = base === 'rotate' ? ACTION.SCREEN_PAN : ACTION.ROTATE
    controls.mouseButtons.middle = other
    controls.mouseButtons.right = other
    oneFinger = left === 'none' ? ACTION.NONE : left === 'rotate' ? ACTION.TOUCH_ROTATE : ACTION.TOUCH_SCREEN_PAN
    controls.touches.one = quiet ? ACTION.NONE : oneFinger
    // TOUCH_DOLLY_SCREEN_PAN exists at runtime but is missing from the camera-controls 3.1 type definitions.
    // (TOUCH_DOLLY_TRUCK is not used: vertical movement lifts the target off the ground.)
    const dollyPan = ACTION.TOUCH_DOLLY_SCREEN_PAN as unknown as typeof ACTION.TOUCH_DOLLY_ROTATE
    controls.touches.two = base === 'rotate' ? dollyPan : ACTION.TOUCH_DOLLY_ROTATE
  },
  /** Test hook: the camera's target and angles. */
  debug: () => {
    if (!controls) return null
    // Copy the vector from the camera to keep three out of the main bundle.
    const t = controls.getTarget(controls.camera.position.clone())
    return {
      target: [t.x, t.y, t.z],
      at: controls.camera.position.toArray(),
      azimuth: controls.azimuthAngle,
      polar: controls.polarAngle,
      distance: controls.distance,
      buttons: { left: controls.mouseButtons.left, right: controls.mouseButtons.right },
    }
  },
  /** Test hook: puts the camera somewhere at once (position, then the point it looks at) */
  look: (px: number, py: number, pz: number, tx: number, ty: number, tz: number) => {
    if (!controls) return
    void controls.setLookAt(px, py, pz, tx, ty, tz, false)
    void controls.setFocalOffset(0, 0, 0, false)
  },
  /** Walk mode camera (FpsControls registers it on enter and clears it on exit). */
  setFpsCamera: (cam: Camera | null) => {
    fpsCamera = cam
  },
  /**
   * Audio listener (audio/engine.ts): the eye in walk mode; in the bird's eye view a third of the way from the look-at point
   * towards the camera (at least 2.5 m): when zooming in the listener comes down into the room and that room's sounds
   * stand out. The orientation is the camera's.
   */
  pose: () => {
    const fps = useView.getState().fps
    const cam = fps ? fpsCamera : controls?.camera
    if (!cam) return null
    const f = cam.getWorldDirection(cam.position.clone())
    const u = cam.position.clone().set(0, 1, 0).applyQuaternion(cam.quaternion)
    let { x, y, z } = cam.position
    if (!fps && controls) {
      const t = controls.getTarget(cam.position.clone())
      const d = Math.hypot(x - t.x, y - t.y, z - t.z) || 1
      const k = Math.min(d, Math.max(2.5, d * 0.32)) / d
      x = t.x + (x - t.x) * k
      y = t.y + (y - t.y) * k
      z = t.z + (z - t.z) * k
    }
    return { x, y, z, fx: f.x, fy: f.y, fz: f.z, ux: u.x, uy: u.y, uz: u.z }
  },
  /** Test hook: screen position of a world point (the canvas fills the window); from the eye camera in walk mode. */
  project: (x: number, y: number, z: number) => {
    const cam = controls?.camera ?? fpsCamera
    if (!cam) return null
    const v = cam.position.clone().set(x, y, z).project(cam)
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight }
  },
  /** Distance from the camera to its look-at point (bird's eye view; automatic roof display) */
  distance: () => controls?.distance ?? null,
  /** Edit mode: the part of the screen the interface leaves to the scene (px) */
  free: () => {
    const { w, h, wide } = viewport()
    return { left: 8, right: w - 8 - (wide ? panelSpace() + TOOLS_PX : 0), top: TOP_BAR_PX, bottom: h - 8 - Math.max(covered.build, wide ? 0 : covered.card), tools: covered.tools }
  },
  /** When the panel opens, closes or resizes: the framing stays, only the scene's center on screen shifts */
  reoffset: () => {
    if (!controls || useView.getState().fps) return
    void controls.setFocalOffset(...panelOffset(controls.distance), true)
  },
  /** The interface leaves the screen or comes back: what is framed gets the place it had, or gives it back */
  setBare: (on: boolean) => {
    bare = on
    const v = useView.getState()
    v.request(v.focus)
  },
  zoomIn: () => controls?.dolly(3, true),
  zoomOut: () => controls?.dolly(-3, true),
  /** Two-finger horizontal swipe on a trackpad: instant rotation in radians. */
  rotateBy: (rad: number) => {
    if (controls) void controls.rotate(rad, 0, true)
  },
  /** Q / E: rotate the camera by degrees. */
  rotate: (deg: number) => {
    if (controls) void controls.rotate((deg * Math.PI) / 180, 0, true)
  },
  /** Panning with the arrow keys: x right, z forward (in the ground plane). */
  pan: (x: number, z: number) => {
    if (!controls) return
    if (x) void controls.truck(x, 0, true)
    if (z) void controls.forward(z, true)
  },
  /** The home moves along under a finger at the edge of the screen: so many px of the picture to the right and up, at once */
  slide: (right: number, up: number) => {
    if (!controls) return
    const wpp = worldPerPx(controls.distance, window.innerHeight)
    if (right) void controls.truck(right * wpp, 0, false)
    // The floor is seen at a slant: a step into the picture looks shorter than one across it
    if (up) void controls.forward((up * wpp) / Math.max(0.35, Math.cos(controls.polarAngle)), false)
  },

  /**
   * Framing: target, camera position (before the focal offset) and focal offset. `frame` applies it; the flight between
   * homes (scene/HomeFlight.tsx) uses it as the arrival framing. y: height of the floor framed (a flat's street is lower);
   * home: the rooms are the whole home, its grounds may reach out of the picture (geometry.ts > homeBounds; not while
   * drawing it, nor in the plan view), and all its floors are in it (layout: the plan they belong to).
   */
  framePose: (rooms: Room[], pad = 0, y = 0, home = false, layout = useLayout.getState().layout) => {
    const b = home && !drawing() ? homeBounds(rooms) : bounds(rooms)
    const bb = { minX: b.minX - pad, maxX: b.maxX + pad, minZ: b.minZ - pad, maxZ: b.maxZ + pad }
    const plan = useView.getState().plan
    const { more, mid } = home ? tallness(rooms, layout) : { more: 0, mid: 0 }
    y += mid
    const cx = (bb.minX + bb.maxX) / 2
    const cz = (bb.minZ + bb.maxZ) / 2
    let d = fit(bb, plan, more)
    const house = home && !plan ? rooms.filter((r) => !isOutdoor(r) || r.type === 'balcony' || r.type === 'terrace') : []
    if (house.length) {
      // With its eaves, from the ground to the top of the walls of the highest floor in the picture
      const e = bounds(house)
      d = Math.max(d, clear({ minX: e.minX - EAVE - cx, maxX: e.maxX + EAVE - cx, minZ: e.minZ - EAVE - cz, maxZ: e.maxZ + EAVE - cz }, -more / 2, more / 2 + WALL_H))
    }
    const len = Math.hypot(...DIR)
    const position: [number, number, number] = plan ? [cx, y + d, cz + 0.001] : [cx + (DIR[0] / len) * d, y + (DIR[1] / len) * d, cz + (DIR[2] / len) * d]
    return { target: [cx, y, cz] as [number, number, number], position, focal: panelOffset(d) }
  },
  /** Fits the given rooms (or the whole home) into the area not covered by the cards. */
  frame: (rooms: Room[], pad = 0, y = 0, home = false) => {
    if (!controls) return
    const f = cameraApi.framePose(rooms, pad, y, home)
    controls.setLookAt(...f.position, ...f.target, true)
    controls.setFocalOffset(...f.focal, true)
  },

  /** The closed house from low in front of it: it stands at the bottom of the picture, the sky above it is free (fireworks) */
  sky: (rooms: Room[]) => {
    const layout = useLayout.getState().layout
    const house = rooms.filter((r) => !isOutdoor(r))
    if (!controls || !house.length || isApartment(layout) || (activeLevel(useLayout.getState())?.elevation ?? 0) < 0) return cameraApi.frame(rooms, 0.4, 0, true)
    const b = bounds(house)
    const { more, mid } = tallness(rooms, layout)
    const flat = Math.hypot(DIR[0], DIR[2])
    const [nx, nz] = [DIR[0] / flat, DIR[2] / flat]
    const [w, d] = [b.maxX - b.minX + 2 * EAVE, b.maxZ - b.minZ + 2 * EAVE]
    // Half its width and half its depth as the camera sees them
    const across = (w * Math.abs(nz) + d * Math.abs(nx)) / 2
    const deep = (w * Math.abs(nx) + d * Math.abs(nz)) / 2
    const { w: vw, h: vh } = viewport()
    const aspect = vw / vh
    const D = Math.max((across / (tanHalf * aspect * (aspect < 1 ? 0.9 : 0.64))) * 1.05 + deep * 0.6, (more + WALL_H + 3) / (2 * tanHalf * 0.34), 16)
    // Its front corner stands a little above the lower edge
    const low = 0.76 * tanHalf
    const H = (low * (D - deep * Math.cos(SKY)) - deep * Math.sin(SKY)) / (Math.cos(SKY) - low * Math.sin(SKY))
    const [cx, cy, cz] = [(b.minX + b.maxX) / 2, mid - more / 2 + Math.max(1, H), (b.minZ + b.maxZ) / 2]
    const out = D * Math.cos(SKY)
    void controls.setLookAt(cx + nx * out, cy + D * Math.sin(SKY), cz + nz * out, cx, cy, cz, true)
    void controls.setFocalOffset(0, 0, 0, true)
  },

  /**
   * Another floor was opened: the scene keeps the open floor at height 0, so everything moved by dy (m). The camera moves
   * along at once and nothing jumps on the screen.
   */
  follow: (dy: number) => {
    if (!controls || !dy) return
    const t = controls.getTarget(controls.camera.position.clone(), false)
    void controls.moveTo(t.x, t.y + dy, t.z, false)
  },

  /** Close-up of an item. */
  focusPoint: (x: number, y: number, z: number) => {
    if (!controls || useView.getState().plan) return
    const d = 9
    const len = Math.hypot(...DIR)
    controls.setLookAt(x + (DIR[0] / len) * d, y + (DIR[1] / len) * d, z + (DIR[2] / len) * d, x, y, z, true)
    controls.setFocalOffset(...panelOffset(d), true)
  },
}

/** Whether a flight between homes is running (written by scene/HomeFlight.tsx): meanwhile CameraRig does not apply framing requests */
export const homeFlight = { active: false }

/** Test hook (window.__homescape.homeFlight) */
export const flightDebug = {
  stage: 'idle' as 'idle' | 'out' | 'cruise' | 'in',
  runs: 0,
  last: null as null | {
    homeBefore: string
    homeAfter: string
    startD: number
    peakD: number
    endD: number
    /** Whether the old home at the switch and the new home in the first frame were in frame (with the real camera's frustum) */
    oldInView: boolean
    newInView: boolean
    switchMs: number
    totalMs: number
    dir: number
  },
}

/**
 * The closed house (written by scene/Roofs.tsx every frame; kept in this three-free file so the UI bundle does not pull in
 * three). covered: the roof is down, exterior walls facing the camera are not cut (RoomMesh > Wall); lid: how far it is
 * down (0 lifted, 1 down); alpha: how much of each floor's roof shows.
 */
export const roofView = { covered: false, lid: 0, alpha: {} as Record<string, number> }

/**
 * Removes the roof completely / brings it back (roof button in the right tool column and T): from Hidden to Auto (down
 * from afar, lifts on approach), otherwise to Hidden. "Always" is in the floor menu.
 */
export function toggleRoof() {
  const v = useView.getState()
  v.setRoof(v.roof === 'off' ? 'auto' : 'off')
  return v.roof !== 'off'
}

// Auto quality ended in lite mode, or left it (scene/quality.ts)
useAuto.subscribe(() => {
  const s = useView.getState()
  const lite = liteOf(s.quality)
  if (lite !== s.lite) useView.setState({ lite })
})
