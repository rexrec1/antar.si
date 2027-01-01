import { create } from 'zustand'
import { useLayout } from '@/model/layoutStore'
import type { Edge } from '@/model/resize'
import { usePlacement } from '@/model/placement'
import { tick } from '@/ui/haptics'
import { cameraApi } from './camera'
import { kick } from './frame'
import { settleItem } from './moving'

/*
 * Building with a finger (user report, January 2027: "when I want to zoom or turn the camera, I grab things by accident and
 * then move them somewhere"). A finger on the scene always moves the camera, whatever lies under it. A thing moves only when
 * it is meant: by the round grip beside what is selected (ui/GripBar.tsx), or when a finger rests on the selected item until it
 * comes along. A second finger always means the camera: what was being moved goes back to where it stood, and both fingers
 * turn and zoom at once. The mouse goes on dragging things directly (ItemNode, RoomMesh).
 * scene/Carrier.tsx moves the thing along with the finger. No three import.
 */

export type Carried =
  | { type: 'item' | 'room'; id: string }
  /** Up and down on the wall it hangs on */
  | { type: 'height'; id: string }
  /** One side of a room (part -1) or of one of its parts */
  | { type: 'edge'; id: string; part: number; edge: Edge }
/** What a finger carries right now */
export const useCarry = create<{ what: Carried | null }>()(() => ({ what: null }))

/** The finger that carries (px): where it took hold, where it is now; moved: it has left that place, the thing goes along */
export const carrier = { id: -1, finger: true, fromX: 0, fromY: 0, x: 0, y: 0, moved: false, /** Brings the thing to where the finger is now (Carrier.tsx) */ step: null as (() => void) | null }

/** How long a finger rests on a thing (ms) */
const HOLD_MS = 400
/** A finger that slides further than this does not rest (px) */
const SLIP_PX = 10

export const isFinger = (e: { pointerType: string }) => e.pointerType === 'touch' || e.pointerType === 'pen'

/** Fingers on the screen now and where they are (px) */
const down = new Map<number, { x: number; y: number }>()
/** How far apart two fingers are, 0 with another number of them */
const pinch = () => {
  const [a, b, more] = [...down.values()]
  return b && !more ? Math.hypot(a.x - b.x, a.y - b.y) : 0
}
/** The finger that rests on an item */
let resting: { id: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null
/** The finger on a handle in the scene (edge of a room, height on a wall, drawing a room); back: undoes what it has done */
let handle: { id: number; back: () => void } | null = null

const stopResting = () => {
  if (resting) clearTimeout(resting.timer)
  resting = null
}

/** A finger came down on an item. Resting there for a moment it takes a selected item along; another one gets selected first. */
export function rest(itemId: string, e: PointerEvent) {
  stopResting()
  if (down.size > 1) return
  const { pointerId, pointerType, clientX, clientY } = e
  const rested = () => {
    const at = resting
    resting = null
    const s = useLayout.getState()
    if (!at || s.mode !== 'edit' || s.tool !== 'select' || usePlacement.getState().target) return
    if (s.selection?.type === 'item' && s.selection.id === itemId) return take({ type: 'item', id: itemId }, { pointerId, pointerType, clientX: at.x, clientY: at.y })
    tick()
    s.select({ type: 'item', id: itemId })
  }
  const at = { id: pointerId, x: clientX, y: clientY, timer: 0 as unknown as ReturnType<typeof setTimeout> }
  // In two steps: on a busy device the time can be over before the page has heard that the finger moved on
  at.timer = setTimeout(() => {
    at.timer = setTimeout(rested, 60)
  }, HOLD_MS - 60)
  resting = at
}

/** The finger takes hold of it: from now on it comes along */
export function take(what: Carried, e: Pick<PointerEvent, 'pointerId' | 'pointerType' | 'clientX' | 'clientY'>) {
  stopResting()
  if (carrier.id >= 0) return
  Object.assign(carrier, { id: e.pointerId, finger: isFinger(e), fromX: e.clientX, fromY: e.clientY, x: e.clientX, y: e.clientY, moved: false })
  useCarry.setState({ what })
  still(true)
  tick()
  kick()
}

/** The camera keeps still while something is carried; a second finger can take it over at any time */
const still = (on: boolean) => (carrier.finger ? cameraApi.setQuiet(on) : cameraApi.setEnabled(!on))

/** The thing has left its place: one undo step, and the panels make way (index.css > data-carrying) */
export function setOff() {
  carrier.moved = true
  useLayout.getState().checkpoint()
  document.body.dataset.carrying = '1'
}

/** The finger lets go; keep: of its own accord, otherwise everything goes back */
function letGo(keep: boolean) {
  const { what } = useCarry.getState()
  if (keep) carrier.step?.()
  const { moved } = carrier
  carrier.id = -1
  carrier.moved = false
  useCarry.setState({ what: null })
  delete document.body.dataset.carrying
  still(false)
  kick()
  if (!what || !moved) return
  if (keep) {
    tick()
    if (what.type === 'item' || what.type === 'height') settleItem(what.id, what.type === 'height')
    // Back where it was: nothing to undo
    const s = useLayout.getState()
    if (s.layout === s.past.at(-1)) s.revertCheckpoint()
  } else {
    useLayout.getState().revertCheckpoint()
    usePlacement.getState().setMoving(null)
  }
}

/** A handle in the scene is dragged; with a finger the camera keeps still, until a second one comes: then `back` puts things back */
export function grabHandle(e: PointerEvent, back: () => void) {
  if (!isFinger(e)) return cameraApi.setEnabled(false)
  handle = { id: e.pointerId, back }
  cameraApi.setQuiet(true)
}
export function dropHandle(e: PointerEvent) {
  if (!isFinger(e)) return cameraApi.setEnabled(true)
  if (handle?.id !== e.pointerId) return
  handle = null
  cameraApi.setQuiet(false)
}

if (typeof window !== 'undefined') {
  const on = (type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel', run: (e: PointerEvent) => void) =>
    window.addEventListener(type, run, { capture: true, passive: true })
  on('pointerdown', (e) => {
    if (!isFinger(e)) return
    // The first finger: whatever was left of an earlier touch (the page lost it) is over
    if (e.isPrimary) down.clear()
    down.set(e.pointerId, { x: e.clientX, y: e.clientY })
    cameraApi.setPinch(pinch())
    stopResting()
    if (carrier.id >= 0) letGo(false)
    if (handle) {
      const { back } = handle
      handle = null
      back()
      cameraApi.setQuiet(false)
    }
  })
  on('pointermove', (e) => {
    const at = down.get(e.pointerId)
    if (at) {
      const was = pinch()
      at.x = e.clientX
      at.y = e.clientY
      if (was) cameraApi.setPinch((was + pinch()) / 2)
    }
    if (resting?.id === e.pointerId && Math.hypot(e.clientX - resting.x, e.clientY - resting.y) > SLIP_PX) stopResting()
    if (carrier.id !== e.pointerId) return
    carrier.x = e.clientX
    carrier.y = e.clientY
    kick()
  })
  on('pointerup', (e) => {
    down.delete(e.pointerId)
    cameraApi.setPinch(pinch())
    stopResting()
    if (carrier.id === e.pointerId) letGo(true)
  })
  // A finger that stays is no right click: no menu of the browser over the picture
  window.addEventListener('contextmenu', (e) => down.size && e.target instanceof HTMLCanvasElement && e.preventDefault(), true)
  // The system took the finger (a gesture of its own, the page went away)
  on('pointercancel', (e) => {
    down.delete(e.pointerId)
    cameraApi.setPinch(pinch())
    stopResting()
    if (carrier.id === e.pointerId) letGo(false)
    if (handle?.id === e.pointerId) {
      const { back } = handle
      handle = null
      back()
      cameraApi.setQuiet(false)
    }
  })
}
