import { ofDomain } from '@/ha/states'
import { useHa } from '@/ha/store'
import { useRinging } from '@/ha/timers'
import { floorPlanWorkspaceActive } from '@/model/floorPlanActive'
import { useLayout } from '@/model/layoutStore'
import { usePlacement } from '@/model/placement'
import { useView } from '@/scene/camera'
import { useCameras } from './cameraState'
import { freshWaits, loadFresh } from './freshApp'
import { listenKiosk, MOTION, screenOn } from './kiosk'
import { closeLog, useLog } from './logState'
import { usePin } from './pin'
import { useSaver } from './saverState'
import { isWall, useTablet } from './tablet'
import { useUpdate } from './updateState'
import { useYearEnd } from './yearEndState'
import { useWaste } from './waste'

/*
 * What happens while nobody touches the screen (the times are in ui/tablet.ts): open cards close and the whole home comes
 * back, later the clock covers the screen, and the PIN is asked again. The clock goes away on a touch, on motion in front
 * of the tablet, when someone rings and when the alarm sounds.
 */

const MIN = 60_000
/** Whoever draws the plan or watches a camera does not touch the screen for a while: at least this long until something changes */
const BUSY_MIN = 15
/** The PIN is asked again after this long without a touch, or as soon as the clock shows */
const LOCK_MIN = 5
/** A newer app is loaded after this long without a touch (ui/freshApp.ts) */
const FRESH_MIN = 10

let last = Date.now()
/** Tests: as if the last touch was so many minutes ago */
export const idleFor = (minutes: number) => {
  last = Date.now() - minutes * MIN
  look()
}

const watching = () => ['single', 'grid'].includes(useCameras.getState().view ?? '')

/** Closes what is open and shows the whole home (or the Dashboard), as when the app starts */
export function goHome() {
  const { start, level } = useTablet.getState()
  const L = useLayout.getState()
  usePlacement.getState().cancel()
  if (L.multi) L.setMulti(null)
  if (L.tool !== 'select') L.setTool('select')
  useWaste.setState({ plan: false })
  // What is new after an update stays until somebody has read it
  if (useUpdate.getState().news?.after === false) useUpdate.getState().closeNews()
  // Menus and windows close on Esc
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  if (L.mode === 'edit') L.setMode('view')
  L.select(null)
  if (level && level !== L.levelId && L.layout?.levels.some((l) => l.id === level)) L.setLevel(level)
  const view = useView.getState()
  if (view.fps) view.setFps(false)
  if (view.plan) view.setPlan(false)
  if (view.heat) view.setHeat(null)
  closeLog()
  view.setDashboard(start === 'dashboard')
  view.request({ kind: 'house' })
}

let wentHome = false
function look() {
  const s = useTablet.getState()
  const away = (Date.now() - last) / MIN
  const busy = watching() || useLayout.getState().mode === 'edit' || useLog.getState().playing
  if (floorPlanWorkspaceActive()) return
  const after = (min: number) => min > 0 && away >= (busy ? Math.max(min, BUSY_MIN) : min)
  if (after(s.goHome) && !wentHome) {
    wentHome = true
    if (!watching()) goHome()
  }
  if (after(s.saver) && !useSaver.getState().on && !document.hidden && !useYearEnd.getState().cinema) {
    if (watching()) useCameras.getState().close()
    useSaver.getState().start()
    usePin.getState().lock()
  }
  if (usePin.getState().open && after(LOCK_MIN)) usePin.getState().lock()
  if (freshWaits() && isWall(s) && !busy && after(FRESH_MIN)) loadFresh()
}

/** Someone is there: the clock goes away */
export function wake() {
  last = Date.now()
  wentHome = false
  screenOn()
  useSaver.getState().stop()
}

/** Starts watching; returns the function that ends it (App) */
export function startIdle() {
  const seen = (e: Event) => {
    // The Escape of goHome is no touch
    if (!e.isTrusted) return
    last = Date.now()
    wentHome = false
  }
  const events = ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchstart'] as const
  events.forEach((e) => window.addEventListener(e, seen, { capture: true, passive: true }))
  const timer = setInterval(look, 5000)
  listenKiosk()
  const motion = () => wake()
  window.addEventListener(MOTION, motion)
  // Motion in front of the tablet, the alarm: from the states of Home Assistant
  const offHa = useHa.subscribe((s, p) => {
    if (s.live === p.live || !useSaver.getState().on) return
    const { wakeOn } = useTablet.getState()
    if (wakeOn && s.live[wakeOn]?.state === 'on' && p.live[wakeOn]?.state !== 'on') return wake()
    if (ofDomain(s.live, 'alarm_control_panel').some((e) => e.state === 'triggered' && p.live[e.entity_id]?.state !== 'triggered')) wake()
  })
  // Someone rings: the picture of the door opens by itself (ui/doorbell.ts)
  const offCamera = useCameras.subscribe((s, p) => {
    if (s.ring && s.ring !== p.ring) wake()
  })
  // A timer ran out
  const offBell = useRinging.subscribe((s, p) => {
    if (s.ids.length > p.ids.length) wake()
  })
  return () => {
    offBell()
    events.forEach((e) => window.removeEventListener(e, seen, { capture: true }))
    clearInterval(timer)
    window.removeEventListener(MOTION, motion)
    offHa()
    offCamera()
  }
}
