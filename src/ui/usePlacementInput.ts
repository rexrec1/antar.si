import { useEffect } from 'react'
import { useHa } from '@/ha/store'
import { ceilingFit } from '@/model/geometry'
import { inLook, KITCHEN_LOOK, kitchenLookAt } from '@/model/kitchen'
import { activeLevel, useLayout } from '@/model/layoutStore'
import { presetRects, usePlacement, type PlaceTarget } from '@/model/placement'
import { isTouchPointer } from '@/scene/camera'
import { t } from '@/i18n'
import { tick } from './haptics'

/*
 * Placement input (like in a game):
 * - Press and hold a card, drag it into the scene, release: it is placed.
 * - Tap a card and release: switches to "click to place" mode; it goes where you click in the scene.
 * - Releasing with ⇧ held keeps the tool on, so you can place several in a row.
 * - Releasing on an invalid spot places nothing and shows the reason. Right click or Esc cancels.
 * - A finger also has to scroll the row of cards: moved sideways it does (touch-action: pan-x, the browser takes it away with
 *   pointercancel), pulled up or resting on a card for a moment it takes the card, a tap chooses it (another one puts it
 *   away). With a chosen card a finger on the scene shows it right there, can still move it, and leaves it where it lets go.
 */

/** Where the card was pressed; far: it has left that place, coming back to it is no tap any more */
let pressAt: { x: number; y: number; far: boolean } | null = null

/** A finger on a card; taken: the card comes along with it */
let finger: { id: number; x: number; y: number; target: PlaceTarget; taken: boolean; timer: ReturnType<typeof setTimeout> } | null = null
const HOLD_MS = 280
const TAKE_PX = 8

function take(target: PlaceTarget, x: number, y: number) {
  pressAt = { x, y, far: false }
  useLayout.getState().select(null)
  usePlacement.getState().start(target, 'drag')
  usePlacement.getState().pointer(x, y, false)
}
function takeWithFinger() {
  if (!finger || finger.taken) return
  finger.taken = true
  clearTimeout(finger.timer)
  tick()
  take(finger.target, finger.x, finger.y)
}

export function beginCardDrag(target: PlaceTarget, e: React.PointerEvent) {
  if (e.button !== 0) return
  if (e.pointerType === 'mouse') {
    e.preventDefault()
    return take(target, e.clientX, e.clientY)
  }
  if (!e.isPrimary) return
  if (finger) clearTimeout(finger.timer)
  finger = { id: e.pointerId, x: e.clientX, y: e.clientY, target, taken: false, timer: setTimeout(takeWithFinger, HOLD_MS) }
}

/** On the row of cards: it stays where it is while a finger carries one of them (a listener the browser waits for) */
export const holdRow = (e: TouchEvent) => {
  if (finger?.taken && e.cancelable) e.preventDefault()
}

const sameCard = (a: PlaceTarget | null, b: PlaceTarget) =>
  a?.type === 'item' ? b.type === 'item' && a.kind === b.kind && a.preset === b.preset && a.entityId === b.entityId : a?.type === 'room' && b.type === 'room' && a.preset === b.preset

const overCanvas = (x: number, y: number) => document.elementFromPoint(x, y)?.tagName === 'CANVAS'

function commit(keep: boolean) {
  const p = usePlacement.getState()
  const { target, result } = p
  if (!target || !result) return
  if (!result.ok) {
    useHa.setState({ notice: t("Can't place it here: {reason}", { reason: result.reason ?? t('invalid spot') }) })
    if (p.via === 'drag') p.cancel()
    return
  }
  const L = useLayout.getState()
  if (target.type === 'item') {
    // A ceiling strip fits the room part it is dropped on (Ghost draws it at the same spot)
    const fit = target.kind === 'ceilingStrip' ? ceilingFit(activeLevel(L)?.rooms ?? [], result.x, result.z) : null
    if (fit) L.addItem('ceilingStrip', fit.x, fit.z, 0, target.entityId ?? null, undefined, { len: fit.len, len2: fit.len2 })
    else {
      // A new piece of a kitchen goes with the one that is there
      const level = activeLevel(L)
      const look = level && KITCHEN_LOOK.includes(target.kind) ? kitchenLookAt(level.rooms, level.items, result.x, result.z) : null
      L.addItem(target.kind, result.x, result.z, result.rot, target.entityId ?? null, result.y, {
        ...target.extra,
        ...(look ? inLook({ kind: target.kind, variant: target.extra?.variant, kitchen: target.extra?.kitchen }, look) : {}),
        // A camera dropped on a tree, a fence or a gate (scene/Ghost.tsx)
        ...(target.kind === 'camera' && result.mountTargetId ? { mountSurface: result.mountSurface, mountTargetId: result.mountTargetId, mountPoint: result.mountPoint, mountYaw: result.mountYaw, mountSide: result.mountSide } : {}),
        ...(target.kind === 'tv' ? { variant: result.y != null ? 'stand' : 'wall' } : {}),
      })
    }
  } else {
    const n = (activeLevel(L)?.rooms.length ?? 0) + 1
    const [main, ...parts] = presetRects(target.preset, result.rot).map((r) => ({ ...r, x: r.x + result.x, z: r.z + result.z }))
    L.addRoom({ name: target.preset.name ?? t('Room {n}', { n }), ...main, ...(parts.length ? { parts } : {}), floor: target.preset.floor ?? 'wood', areaId: null, ...(target.preset.type ? { type: target.preset.type } : {}) })
  }
  // An item linked to an entity is placed once; others can be placed in a row with ⇧
  if (!keep || (target.type === 'item' && target.entityId)) p.cancel()
}

/** The ghost needs a frame to come to a finger that has just touched the scene (scene/Ghost.tsx) */
function commitSoon(tries = 30) {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const { target, result } = usePlacement.getState()
      if (!target) return
      if (result) commit(false)
      else if (tries > 0) commitSoon(tries - 1)
    }),
  )
}

export function usePlacementInput() {
  useEffect(() => {
    let canvasDown: { id: number; x: number; y: number; finger: boolean } | null = null

    const onMove = (e: PointerEvent) => {
      if (finger && !finger.taken && e.pointerId === finger.id) {
        const [dx, dy] = [e.clientX - finger.x, e.clientY - finger.y]
        if (Math.hypot(dx, dy) < TAKE_PX) return
        // No longer a finger that rests; sideways the row goes along
        clearTimeout(finger.timer)
        if (-dy > Math.abs(dx)) takeWithFinger()
      }
      const p = usePlacement.getState()
      if (pressAt && Math.hypot(e.clientX - pressAt.x, e.clientY - pressAt.y) > 20) pressAt.far = true
      // The ghost follows the one finger that places, not two that move the camera
      if (p.via === 'click' && e.pointerType !== 'mouse' && e.pointerId !== canvasDown?.id) return
      if (p.target) p.pointer(e.clientX, e.clientY, overCanvas(e.clientX, e.clientY))
    }
    const onDown = (e: PointerEvent) => {
      const p = usePlacement.getState()
      if (!p.target || p.via !== 'click') return
      if (e.button === 2) return p.cancel()
      if (!e.isPrimary) {
        // Two fingers move the camera
        canvasDown = null
        return p.pointer(e.clientX, e.clientY, false)
      }
      if (e.button !== 0 || !overCanvas(e.clientX, e.clientY)) return
      canvasDown = { id: e.pointerId, x: e.clientX, y: e.clientY, finger: e.pointerType !== 'mouse' }
      if (!canvasDown.finger) return
      p.setResult(null)
      p.pointer(e.clientX, e.clientY, true)
    }
    const onUp = (e: PointerEvent) => {
      const p = usePlacement.getState()
      if (finger && e.pointerId === finger.id) {
        const { taken, target, timer } = finger
        clearTimeout(timer)
        finger = null
        if (!taken) {
          if (sameCard(p.target, target)) return p.cancel()
          useLayout.getState().select(null)
          p.start(target, 'click')
          useHa.setState({ notice: t('Tap the place where it should stand.') })
          return
        }
      }
      if (!p.target) return
      if (p.via === 'drag') {
        const moved = pressAt && !pressAt.far ? Math.hypot(e.clientX - pressAt.x, e.clientY - pressAt.y) : 99
        pressAt = null
        if (moved < 6) {
          // The card was tapped and released: switch to click to place mode
          usePlacement.setState({ via: 'click' })
          return
        }
        if (overCanvas(e.clientX, e.clientY)) commit(e.shiftKey)
        else p.cancel()
        return
      }
      if (canvasDown && e.button === 0 && overCanvas(e.clientX, e.clientY)) {
        if (canvasDown.finger) commitSoon()
        else if (Math.hypot(e.clientX - canvasDown.x, e.clientY - canvasDown.y) < 6) commit(e.shiftKey)
      }
      canvasDown = null
    }
    // The row scrolls with the finger, or the system took it
    const onCancel = (e: PointerEvent) => {
      canvasDown = null
      if (!finger || e.pointerId !== finger.id) return
      clearTimeout(finger.timer)
      if (finger.taken) usePlacement.getState().cancel()
      finger = null
    }
    const onContext = (e: MouseEvent) => {
      if (!usePlacement.getState().target && !finger) return
      e.preventDefault()
      // A finger that rests long enough counts as a right click on Android
      if (!isTouchPointer()) usePlacement.getState().cancel()
    }

    window.addEventListener('pointermove', onMove, true)
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('pointerup', onUp, true)
    window.addEventListener('pointercancel', onCancel, true)
    window.addEventListener('contextmenu', onContext, true)
    return () => {
      window.removeEventListener('pointermove', onMove, true)
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('pointerup', onUp, true)
      window.removeEventListener('pointercancel', onCancel, true)
      window.removeEventListener('contextmenu', onContext, true)
    }
  }, [])
}
