import { ArrowDown, Group, Trash2 } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { openDemoHome } from '@/demo/demoHomes'
import { type Notice, useNoticeFeed } from '@/ha/notices'
import { useTimerBell } from '@/ha/timers'
import { startPlanSync, withoutEdit } from '@/ha/planSync'
import { useShownTime } from '@/ha/shownTime'
import { useHa } from '@/ha/store'
import { t, tn } from '@/i18n'
import { groupFamily, HEATING, heatingSummary } from '@/model/groups'
import { rotateRoom } from '@/ui/rotateRoom'
import type { Item } from '@/model/types'
import { AlarmBanner } from '@/ui/AlarmBanner'
import { generateLayout } from '@/model/generate'
import { activeLevel, useLayout } from '@/model/layoutStore'
import { useLocalDevices } from '@/model/localDevices'
import { floorPlanDebug, floorPlanWorkspaceActive, useFloorPlanActive } from '@/model/floorPlanActive'
import { isApartment } from '@/model/apartment'
import { usePlacement } from '@/model/placement'
import { callerDebug, callerLeaves } from '@/scene/callerState'
import { cameraApi, toggleRoof, useView } from '@/scene/camera'
import { useAuto } from '@/scene/quality'
import { useSeason } from '@/scene/useFestive'
import { useNight } from '@/scene/useNight'
import { kick } from '@/scene/frame'
import { startAwake } from '@/ui/awake'
import BuildBar from '@/ui/BuildBar'
import ConnectDialog from '@/ui/ConnectDialog'
import ConnectionBanner from '@/ui/ConnectionBanner'
import SiteIntro from '@/ui/SiteIntro'
import { useSiteIntro } from '@/ui/siteIntroState'
import { SITE } from '@/site'
import { isAmericanLayout } from '@/demo/american'
import Dashboard from '@/ui/Dashboard'
import FpsHud from '@/ui/FpsHud'
import { startFresh } from '@/ui/freshApp'
import { idleFor, startIdle } from '@/ui/idle'
import { applyPanelVars, usePanel } from '@/ui/panelState'
import HomeScreenGuide from '@/ui/HomeScreenGuide'
import { isStandalone } from '@/ui/fullscreen'
import { guarded } from '@/ui/pin'
import PinPad from '@/ui/PinPad'
import QuickPill from '@/ui/QuickPill'
import Saver from '@/ui/Saver'
import AnnounceDialog from '@/ui/AnnounceDialog'
import RoutineDialog from '@/ui/RoutineDialog'
import SettingsDialog from '@/ui/SettingsDialog'
import WasteDialog from '@/ui/WasteDialog'
import { useTablet } from '@/ui/tablet'
import { useCameras } from '@/ui/cameraState'
import { useDoorbell } from '@/ui/doorbell'
import PlanHistory from '@/ui/PlanHistory'
import SyncPrompt from '@/ui/SyncPrompt'
import UpdateNotice from '@/ui/UpdateNotice'
import WhatsNew from '@/ui/WhatsNew'
import { lookForUpdate, startUpdates, useUpdate } from '@/ui/updateState'
import SearchPalette from '@/ui/SearchPalette'
import EditToolbar from '@/ui/EditToolbar'
import Inspector from '@/ui/Inspector'
import KpiTiles from '@/ui/KpiTiles'
import MapControls from '@/ui/MapControls'
import PinLayer from '@/ui/PinLayer'
import HeatMap from '@/ui/HeatMap'
import LogBar from '@/ui/LogBar'
import { closeLog, openLog, pause as pauseLog, play as playLog, seek, toggleLog, toNow, useLog } from '@/ui/logState'
import RoomBar from '@/ui/RoomBar'
import { toggleHeat } from '@/ui/useHeat'
import { TimerDone } from '@/ui/Timers'
import Toast from '@/ui/Toast'
import TopBar from '@/ui/TopBar'
import { multiCounts, removeMulti, removeRoom, removeWalls } from '@/ui/removal'
import { usePlacementInput } from '@/ui/usePlacementInput'
import { machinesLater, startMachines } from '@/ui/machines'
import { NewYear } from '@/ui/NewYear'
import { ageVisitors, startVisitors, useVisitors } from '@/ui/visitors'
import { startWaste, useWaste, wasteAt } from '@/ui/waste'
import { midnightIn, startShow, startYearEnd, stopShow, yearNow } from '@/ui/yearEnd'
import { useYearEnd } from '@/ui/yearEndState'
import { showYear } from '@/model/festive'
import { mountY, setMountY } from '@/ui/mount'
import { nudge } from '@/ui/nudge'
import { turnItem } from '@/ui/turnItem'
import { useCoarse } from '@/ui/useWide'
import { isWallMounted } from '@/model/rules'
import { wallKey, wallRuns } from '@/model/geometry'

const Scene = lazy(() => import('@/scene/Scene'))
const cameraWindow = () => import('@/ui/CameraViewer')
const CameraViewer = lazy(cameraWindow)
const VisitorViewer = lazy(() => import('@/ui/VisitorViewer'))
/** In the home screen app the connection dialog opened once by itself (once closed, it does not open again) */
const STANDALONE_ASKED = 'homescape-standalone-asked'
function askStandalone() {
  if (!isStandalone() || useHa.getState().settings.mode !== 'demo') return false
  try {
    return localStorage.getItem(STANDALONE_ASKED) !== '1'
  } catch {
    return true
  }
}

/** Demo site (src/site.ts): every visit opens the sample home, except for whoever signed in to their own Home Assistant there */
function useSiteStart() {
  useEffect(() => {
    if (SITE && useHa.getState().settings.mode === 'demo' && !isAmericanLayout(useLayout.getState().layout)) openDemoHome('american')
  }, [])
}

/** On first start without a plan, generates one from the areas of the connected source (demo or live). */
function useAutoLayout() {
  const hasLayout = useLayout((s) => Boolean(s.layout))
  const registry = useHa((s) => s.registry)
  // Only until there is a plan: the whole interface hangs on this component and must not be drawn again with every state
  const entities = useHa((s) => (hasLayout ? null : s.entities))
  useEffect(() => {
    if (hasLayout || !registry || !entities || !Object.keys(entities).length) return
    const { layout, unplaced } = generateLayout(registry, entities)
    // Not a hand edit: a generated plan is never written over the plan in Home Assistant
    withoutEdit(() => {
      useLayout.getState().setLayout(layout, unplaced)
      useLayout.setState({ past: [] })
    })
  }, [hasLayout, registry, entities])
}

/** What this device shows when the app starts (ui/tablet.ts): its floor, and the Dashboard when that was chosen */
function useStartView() {
  const ready = useLayout((s) => Boolean(s.layout))
  const [started, setStarted] = useState(false)
  if (ready && !started) setStarted(true)
  useEffect(() => {
    if (!started) return
    const { start, level } = useTablet.getState()
    const L = useLayout.getState()
    if (level && level !== L.levelId && L.layout?.levels.some((l) => l.id === level)) L.setLevel(level)
    if (start === 'dashboard' && L.mode === 'view') useView.getState().setDashboard(true)
  }, [started])
}

/** A message of Home Assistant that arrived just now: shown at the top for a moment (the list keeps it: ui/Attention.tsx) */
const tellNotice = (n: Notice) => {
  if (useTablet.getState().notices) useHa.setState({ notice: n.title ? `${n.title}: ${n.text}` : n.text })
}

const isField = (el: EventTarget | null) => {
  const node = el as HTMLElement | null
  return Boolean(node && (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.tagName === 'SELECT' || node.isContentEditable))
}

/** ⌥ or ⇧ held: left drag rotates the camera (the cursor becomes "move"). */
function setRotate(on: boolean) {
  if (useView.getState().rotateKey === on) return
  useView.getState().setRotateKey(on)
  if (on) document.body.dataset.rotate = '1'
  else delete document.body.dataset.rotate
}

function setPan(on: boolean) {
  if (useView.getState().panKey === on) return
  useView.getState().setPanKey(on)
  if (on) document.body.dataset.pan = '1'
  else {
    delete document.body.dataset.pan
    delete document.body.dataset.grabbing
  }
}

/*
 * Keyboard and mouse shortcuts (help card: MapControls > ?):
 * left drag: rotate (the hand button in the map controls switches it to pan) · right/middle drag: pan
 * ⌥ / ⇧ + left drag: rotate (in hand mode) · two-finger sideways swipe on a trackpad: rotate
 * WASD / arrow keys: pan · Q / E: rotate 45°
 * + / -: zoom · F: focus the selected room or the home · Esc: drop placement, tool, selection
 * Space held + drag: pan even over an item or room
 * Edit: R rotate (the ghost while placing), Delete delete, ⌘Z / ⇧⌘Z undo / redo
 */
function useShortcuts() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isField(e.target)) return
      // An open camera window has its own keys (ui/CameraViewer.tsx, ui/VisitorViewer.tsx); the small floating one leaves them to the home
      if (['single', 'grid'].includes(useCameras.getState().view ?? '') || useVisitors.getState().open) return
      // In first-person walk FpsControls handles the keys (WASD walks, Esc exits)
      if (useView.getState().fps) return
      // The 2D floor plan workspace has its own keys (ui/FloorPlanWorkspace.tsx); the hidden 3D editor must not undo, delete or move anything
      if (floorPlanWorkspaceActive()) return
      const s = useLayout.getState()

      if (e.key === 'Alt' || e.key === 'Shift') {
        if (e.key === 'Alt') e.preventDefault() // on Windows, keep focus off the browser menu
        setRotate(true)
        return
      }

      if (e.code === 'Space') {
        e.preventDefault() // no page scroll, no click on the focused button
        if (!e.repeat) setPan(true)
        return
      }

      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) s.redo()
        else s.undo()
        return
      }
      const placing = usePlacement.getState()
      if (e.key === 'Escape') {
        if (placing.target) placing.cancel()
        else if (s.multi) s.setMulti(null)
        else if (s.tool !== 'select') s.setTool('select')
        else if (!s.selection && useLog.getState().open) closeLog()
        else s.select(null)
        return
      }
      const key = e.key.toLowerCase()
      if (placing.target && key === 'r' && !mod) {
        placing.rotate(e.shiftKey ? -1 : 1)
        return
      }
      if (!mod && (key === 'q' || key === 'e')) return cameraApi.rotate(key === 'q' ? 45 : -45)
      if (!mod && 'wasd'.includes(key) && key.length === 1) {
        const step = e.shiftKey ? 3 : 1.5
        cameraApi.pan(key === 'a' ? -step : key === 'd' ? step : 0, key === 'w' ? step : key === 's' ? -step : 0)
        return
      }
      if (e.key === '+' || e.key === '=') return cameraApi.zoomIn()
      if (e.key === '-' || e.key === '_') return cameraApi.zoomOut()
      // Hide / show the roof (scene/roof.ts); a flat has none (apartment mode)
      if (key === 't' && !mod) {
        if (!isApartment(useLayout.getState().layout)) toggleRoof()
        return
      }
      // The heat map on and off (ui/useHeat.ts)
      if (key === 'h' && !mod && s.mode === 'view') {
        toggleHeat()
        return
      }
      // The house log (ui/logState.ts)
      if (key === 'l' && !mod && s.mode === 'view') {
        toggleLog()
        return
      }
      // Close / open the right panel (ui/panelState.ts)
      if (key === 'p' && !mod) {
        usePanel.getState().toggle()
        return
      }
      if (e.key.toLowerCase() === 'f' && !mod) {
        const room = s.selection?.type === 'room' ? s.selection.id : null
        useView.getState().request(room ? { kind: 'room', id: room } : { kind: 'house' })
        return
      }

      // Selected wall-mounted item: Page Up / Page Down moves it 5 cm up / down (25 cm with ⇧).
      if ((e.key === 'PageUp' || e.key === 'PageDown') && s.mode === 'edit' && s.selection?.type === 'item') {
        const sel = s.selection
        const item = activeLevel(s)?.items.find((i) => i.id === sel.id)
        if (item && isWallMounted(item.kind, item.variant, item.mount)) {
          e.preventDefault()
          setMountY(item, mountY(item) + (e.key === 'PageUp' ? 1 : -1) * (e.shiftKey ? 0.25 : 0.05))
        }
        return
      }
      if (e.key.startsWith('Arrow')) {
        e.preventDefault()
        const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
        const dz = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
        // What is selected in edit mode goes a small step (ui/nudge.ts), else the camera
        if (s.mode === 'edit' && (s.selection?.type === 'item' || s.selection?.type === 'room')) nudge(dx, dz, e.shiftKey)
        else cameraApi.pan(dx * 1.5, -dz * 1.5)
        return
      }

      // Delete with an area selection: everything selected is deleted in one step.
      if (s.mode === 'edit' && s.multi && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault()
        removeMulti()
        return
      }
      // Delete with a room selected: the room goes with everything in it (items, doors); ⌘Z brings it back.
      if (s.mode === 'edit' && s.selection?.type === 'room' && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault()
        removeRoom(s.selection.id)
        return
      }
      // Delete with a wall selected: the wall goes with the doors, windows and items on it (ui/removal.ts); ⌘Z brings it back.
      if (s.mode === 'edit' && s.selection?.type === 'wall' && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault()
        removeWalls(s.selection.id, [s.selection.wall])
        return
      }
      // R with a room selected: the room turns 90° with all its parts and items (⇧R the other way; ui/rotateRoom.ts)
      if (s.mode === 'edit' && s.selection?.type === 'room' && e.key.toLowerCase() === 'r' && !mod) {
        e.preventDefault()
        rotateRoom(s.selection.id, e.shiftKey ? -1 : 1)
        return
      }
      if (s.mode !== 'edit' || s.selection?.type !== 'item') return
      const id = s.selection.id
      const item = activeLevel(s)?.items.find((i) => i.id === id)
      if (!item) return
      if (e.key === 'Delete' || e.key === 'Backspace') s.deleteItem(id)
      // When a cabinet turns, its contents turn with it (model/containers.ts)
      if (e.key.toLowerCase() === 'r' && !mod) turnItem(id, e.shiftKey ? -90 : 90)
    }

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt' || e.key === 'Shift') {
        if (e.key === 'Alt' && !isField(e.target)) e.preventDefault()
        // Keep rotating while the other key is still held.
        setRotate(e.key === 'Alt' ? e.shiftKey : e.altKey)
      }
      if (e.code === 'Space') {
        if (!isField(e.target)) e.preventDefault()
        setPan(false)
      }
    }
    const onBlur = () => {
      setPan(false)
      setRotate(false)
    }
    const onPointerDown = () => {
      if (useView.getState().panKey) document.body.dataset.grabbing = '1'
    }
    const onPointerUp = () => delete document.body.dataset.grabbing

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('pointerup', onPointerUp, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('pointerup', onPointerUp, true)
    }
  }, [])
}

/** Shown during an area selection: how many rooms and items are selected, Delete / Cancel. */
function MultiBar() {
  const multi = useLayout((s) => s.multi)
  const roomsN = useLayout((s) => (s.multi ? multiCounts().rooms : 0))
  const itemsN = useLayout((s) => (s.multi ? multiCounts().items : 0))
  if (!multi) return null
  const selected =
    roomsN && itemsN
      ? t('{rooms} and {items} selected', { rooms: tn(roomsN, '{count} room', '{count} rooms'), items: tn(itemsN, '{count} item', '{count} items') })
      : roomsN
        ? tn(roomsN, '{count} room selected', '{count} rooms selected')
        : tn(itemsN, '{count} item selected', '{count} items selected')
  // The lights or the heating devices (boiler, radiator, towel warmer, thermostat) in the selection can become one group:
  // their links change together (model/groups.ts). A group has one family: with both selected there are two buttons.
  const level = activeLevel(useLayout.getState())
  const picked = multi.items.map((id) => level?.items.find((i) => i.id === id)).filter((i): i is Item => Boolean(i))
  const lights = picked.filter((it) => groupFamily(it.kind) === 'light').map((it) => it.id)
  // Boiler first: the group's link is taken from it (the first linked member)
  const heat = picked.filter((it) => groupFamily(it.kind) === 'heating').sort((a, b) => HEATING.indexOf(a.kind) - HEATING.indexOf(b.kind))
  const boilers = heat.filter((it) => it.kind === 'boiler').length
  const rest = heat.length - boilers
  const allRadiators = heat.every((it) => it.kind === 'boiler' || it.kind === 'radiator')
  const heatLabel =
    boilers === 1 && rest > 0
      ? allRadiators
        ? tn(rest, 'Group the boiler with {count} radiator', 'Group the boiler with {count} radiators')
        : tn(rest, 'Group the boiler with {count} device', 'Group the boiler with {count} devices')
      : boilers === 0 && allRadiators
        ? tn(rest, 'Group {count} radiator', 'Group {count} radiators')
        : tn(heat.length, 'Group {count} heating device', 'Group {count} heating devices')
  const group = (ids: string[], notice: string) => {
    const L = useLayout.getState()
    if (!L.groupItems(ids)) return
    L.select({ type: 'item', id: ids[0] })
    useHa.setState({ notice })
  }
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[calc(var(--build,176px)+28px)] z-40 flex justify-center px-4 wide:pr-(--panel)">
      <div className="glass pointer-events-auto flex items-center gap-3 rounded-2xl py-2 pl-4 pr-2" role="status">
        <span className="text-[13px] font-semibold text-ink">{selected}</span>
        <span className="hidden text-[11.5px] text-ink-3 sm:inline">{t('rooms include their contents · ⌘ / Ctrl-click: add / remove')}</span>
        {lights.length >= 2 && (
          <button
            type="button"
            onClick={() => group(lights, tn(lights.length, '{count} light grouped: their links now change together.', '{count} lights grouped: their links now change together.'))}
            className="flex items-center gap-1.5 rounded-xl bg-brand px-3 py-1.5 text-[12.5px] font-semibold text-on-brand hover:bg-brand-600"
          >
            <Group size={14} />
            {tn(lights.length, 'Group {count} light', 'Group {count} lights')}
          </button>
        )}
        {heat.length >= 2 && (
          <button
            type="button"
            id="group-heating"
            title={t('The boiler, radiators, towel warmer and thermostat are linked to the same entity: when the boiler heats, the radiators warm up too')}
            onClick={() => group(heat.map((it) => it.id), t('Heating group created ({summary}): their links now change together.', { summary: heatingSummary(heat) }))}
            className="flex items-center gap-1.5 rounded-xl bg-brand px-3 py-1.5 text-[12.5px] font-semibold text-on-brand hover:bg-brand-600"
          >
            <Group size={14} />
            {heatLabel}
          </button>
        )}
        <button type="button" onClick={removeMulti} className="flex items-center gap-1.5 rounded-xl bg-miss px-3 py-1.5 text-[12.5px] font-semibold text-white hover:brightness-95">
          <Trash2 size={14} />
          {t('Delete')}
        </button>
        <button type="button" onClick={() => useLayout.getState().setMulti(null)} className="rounded-xl px-3 py-1.5 text-[12.5px] font-semibold text-ink-2 hover:bg-surface-2">
          {t('Cancel')}
        </button>
      </div>
    </div>
  )
}

/** In the middle of the scene on an empty plan: a gentle hint on where to start. */
function EmptyHint() {
  const empty = useLayout((s) => (activeLevel(s)?.rooms.length ?? 0) === 0)
  const placing = usePlacement((s) => Boolean(s.target))
  const drawing = useLayout((s) => s.tool !== 'select')
  if (!empty || placing || drawing) return null
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[38%] z-20 flex justify-center px-4 wide:pr-(--panel)">
      <div className="glass flex max-w-[420px] flex-col items-center gap-1 rounded-2xl px-5 py-3 text-center">
        <p className="text-[14px] font-semibold text-ink">{t('Empty ground: draw your home')}</p>
        <p className="text-[12.5px] leading-relaxed text-ink-2">{t('Drag a room here from the Rooms tab below, or draw one by dragging on the ground with Free draw.')}</p>
        <ArrowDown size={18} className="mt-1 animate-bounce text-brand motion-reduce:animate-none" />
      </div>
    </div>
  )
}

/** Once, the first time somebody edits with a finger: what moves the camera and what moves things (scene/carry.ts). */
function useTouchHint() {
  const edit = useLayout((s) => s.mode === 'edit')
  const coarse = useCoarse()
  useEffect(() => {
    if (!edit || !coarse) return
    try {
      if (localStorage.getItem('homescape-hint-touch') === '1') return
      localStorage.setItem('homescape-hint-touch', '1')
    } catch {
      return
    }
    const timer = setTimeout(() => useHa.setState({ notice: t('Your finger moves the camera. Tap an item or a room to select it, then move it with the round blue button.') }), 600)
    return () => clearTimeout(timer)
  }, [edit, coarse])
}

/** Once on first start: a short hint that introduces the controls. */
function useFirstHint() {
  useEffect(() => {
    let seen = false
    try {
      seen = localStorage.getItem('homescape-hint-controls') === '1'
      localStorage.setItem('homescape-hint-controls', '1')
    } catch {
      /* storage unavailable */
    }
    if (seen) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const show = () => {
      timer = setTimeout(
        () =>
          useHa.setState({
            notice: t('Tip: drag to rotate; to pan, right-drag or hold Space and drag; the wheel zooms. The hand button at the top right switches left drag to pan.'),
          }),
        1500,
      )
    }
    // On the demo site the tip waits until the intro card is closed (src/site.ts)
    if (SITE && useSiteIntro.getState().open) {
      const off = useSiteIntro.subscribe((s) => {
        if (s.open) return
        off()
        show()
      })
      return () => {
        off()
        clearTimeout(timer)
      }
    }
    show()
    return () => clearTimeout(timer)
  }, [])
}

/** A layer that opens and closes stays mounted for ms more while leaving (for the exit animation) */
function usePresence(on: boolean, ms: number) {
  const [prev, setPrev] = useState(on)
  const [closing, setClosing] = useState(false)
  // The moment of closing is caught during render (no synchronous state change in an effect)
  if (prev !== on) {
    setPrev(on)
    setClosing(!on)
  }
  useEffect(() => {
    if (!closing) return
    const timer = window.setTimeout(() => setClosing(false), ms)
    return () => window.clearTimeout(timer)
  }, [closing, ms])
  return { mounted: on || closing, leaving: !on && closing }
}

export default function App() {
  // Moj dom 3D opened from the home screen has storage separate from the browser (iPadOS), so the Home Assistant connection
  // is missing there: without a connection (demo) the connection dialog opens by itself on first start and says why. Once
  // closed, it is not asked again (connect from the top bar).
  const [welcome, setWelcome] = useState(() => !SITE && askStandalone())
  const [connectOpen, setConnectOpen] = useState(welcome)
  const mode = useLayout((s) => s.mode)
  const floorPlanWorkspace = useFloorPlanActive((s) => s.workspace !== null)
  const dashboard = useView((s) => s.dashboard) && mode === 'view'
  const dash = usePresence(dashboard, 200)
  const fps = useView((s) => s.fps)
  const night = useNight()
  const cinema = useYearEnd((s) => s.cinema)
  // The status bar (home screen app) and the browser's bar take the color of the sky; dark at night (ui/fullscreen.ts)
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', night ? '#11141a' : '#eceef0')
    // In the home screen app the app paints under the status bar (index.css): the night sky at night, graphite by day
    document.body.dataset.night = night ? '1' : '0'
    if (isStandalone()) document.body.dataset.standalone = '1'
  }, [night])

  useSiteStart()
  useAutoLayout()
  useStartView()
  useShortcuts()
  useFirstHint()
  useTouchHint()
  usePlacementInput()
  useDoorbell()
  useNoticeFeed(true, tellNotice)
  useTimerBell()
  const log = useLog((s) => s.open)
  const camera = useCameras((c) => c.view !== null)
  const visitor = useVisitors((s) => s.open !== null)
  // The camera window is loaded ahead of time: a ring at the door must not wait for it, nor fail while the network is weak
  useEffect(() => {
    const timer = setTimeout(() => void cameraWindow().catch(() => {}), 6000)
    return () => clearTimeout(timer)
  }, [])
  // A tablet on the wall (ui/tablet.ts): the screen stays on, the clock and the way home come by themselves
  useEffect(() => startAwake(), [])
  useEffect(() => startIdle(), [])
  useEffect(() => startFresh(), [])
  useEffect(() => startUpdates(), [])
  useEffect(() => startMachines(), [])
  useEffect(() => startYearEnd(), [])
  useEffect(() => startWaste(), [])
  useEffect(() => startVisitors(), [])

  // The frosted glass costs a small graphics chip more than the scene saves: only the best picture has it, lite mode none (index.css)
  const lite = useView((s) => s.lite)
  const quality = useView((s) => s.quality)
  const step = useAuto((s) => s.step)
  const glass = quality === 'high' || (quality === 'auto' && step === 0)
  useEffect(() => {
    if (lite) document.body.dataset.lite = '1'
    else delete document.body.dataset.lite
    document.body.dataset.glass = glass ? '1' : '0'
  }, [lite, glass])

  // Switching to view mode cancels an unfinished placement.
  useEffect(() => {
    if (mode !== 'edit') usePlacement.getState().cancel()
  }, [mode])

  // The home plan is kept in the live Home Assistant and synced between devices (ha/planSync.ts)
  useEffect(() => startPlanSync(), [])

  // The right panel's width and open state live in CSS variables (the tool column, middle bands and bottom card follow them)
  useEffect(() => {
    applyPanelVars()
    const off = usePanel.subscribe(applyPanelVars)
    window.addEventListener('resize', applyPanelVars)
    return () => {
      off()
      window.removeEventListener('resize', applyPanelVars)
    }
  }, [])

  useEffect(() => {
    // The browser could not save the plan (localStorage.setItem failed): tell the user once a minute at most
    let told = 0
    const onFail = () => {
      if (Date.now() - told < 60_000) return
      told = Date.now()
      useHa.setState({ notice: t('This browser could not save the plan: its storage is full or unavailable. Changes may be lost when the page closes.') })
    }
    window.addEventListener('homescape:storage-failed', onFail)
    return () => window.removeEventListener('homescape:storage-failed', onFail)
  }, [])

  useEffect(() => {
    void useHa.getState().boot()
    window.__homescape = {
      select: (sel) => useLayout.getState().select(sel),
      setMode: (m) => useLayout.getState().setMode(m),
      setTheme: (theme) => useLayout.getState().setTheme(theme),
      focusRoom: (id) => useView.getState().request({ kind: 'room', id }),
      planView: (on) => useView.getState().setPlan(on),
      getState: () => ({ layout: useLayout.getState(), ha: { status: useHa.getState().status, entities: Object.keys(useHa.getState().entities).length } }),
      camera: () => cameraApi.debug(),
      // Reference floor plans and their correction sessions, and whether the plan view is on (tests never import stores); the
      // floor plan import sets it when it loads in edit mode (ui/ReferencePlanControls.tsx)
      floorPlan: () => floorPlanDebug.get?.() ?? { plans: {}, sessions: {}, planView: useView.getState().plan },
      // Camera commands and framing (tests do not import the camera module: after HMR it would be a second copy)
      cameraPan: (x, z) => cameraApi.pan(x, z),
      framePose: (rooms, pad, y, home) => cameraApi.framePose(rooms, pad, y, home),
      project: (x, y, z) => cameraApi.project(x, y, z),
      perf: () => import('@/scene/perf').then((m) => ({ ...m.perf })),
      // Whether the home is drawn into a picture with samples of its own (scene/ownSamples.ts); with the name of a browser: whether that one would
      samples: (agent, touch = 5) => import('@/scene/ownSamples').then((m) => ({ own: agent == null ? m.ownSamples.on : m.losesSamples(agent, touch), ...m.samplesDebug })),
      walls: (roomId) =>
        import('@/model/walls').then((m) => {
          const l = activeLevel(useLayout.getState())
          const r = l?.rooms.find((o) => o.id === roomId)
          if (!l || !r) return []
          const runs = [...wallRuns(r, l.rooms, 'walls', true), ...wallRuns(r, l.rooms, 'open', true)]
          return m.roomWalls(r, l.rooms).map((w) => {
            // middle of its longest run, for clicking it
            const run = runs.filter((o) => wallKey(o) === w.key).sort((a, c) => c.a1 - c.a0 - (a.a1 - a.a0))[0]
            const mid = run ? (run.a0 + run.a1) / 2 : 0
            const at = run ? (run.horizontal ? { x: mid, z: run.line } : { x: run.line, z: mid }) : null
            return { key: w.key, neighbor: w.neighbor?.id ?? null, side: w.side, length: w.length, state: w.state, open: w.open, half: Boolean(run?.half), items: m.wallItems(l, r, w.key).map((it) => it.id), at }
          })
        }),
      roomLights: () => import('@/scene/roomLights').then((m) => m.lastRoomLights()),
      // What shines through the windows at night, seen from outside (item id, floor, 0 dark to 1)
      windows: () => import('@/scene/LitWindows').then((m) => m.windowsDebug()),
      // Unbound items switched on here (model/localDevices.ts)
      localDevices: () => useLocalDevices.getState().on,
      lighting: () => import('@/scene/sun').then((m) => ({ ...m.lightDebug })),
      // The light that follows the sun; true: as everybody sees it, false: plain day and night (what automated browsers see)
      sunlight: async (on) => {
        const { showSunlight, useSunlight } = await import('@/ui/useSunlight')
        if (on !== undefined) showSunlight(on)
        return { ...useSunlight.getState() }
      },
      people: () => import('@/scene/People').then((m) => JSON.parse(JSON.stringify(m.peopleDebug))),
      nameTags: () => import('@/scene/nameTag').then((m) => m.nameTagBoxes()),
      bins: () => import('@/scene/bins').then((m) => ({ ...m.binsDebug })),
      homeFlight: () => import('@/scene/camera').then((m) => JSON.parse(JSON.stringify(m.flightDebug))),
      pets: () => import('@/scene/petsDebug').then((m) => m.petsDebug),
      robots: () => import('@/scene/robotLive').then((m) => m.allRobots()),
      street: () => import('@/scene/streetPlan').then((m) => m.streetDebug),
      roof: () => import('@/scene/camera').then((m) => ({ ...m.roofView })),
      weather: () => import('@/scene/weatherState').then((m) => ({ ...m.weatherDebug, light: { ...m.weatherLight } })),
      weatherPreview: async (sky, settled) => {
        const { FX, useWeatherPref } = await import('@/ha/weather')
        useWeatherPref.getState().setPreview((sky ?? null) as never)
        const fx = FX[sky as keyof typeof FX]
        if (settled && fx) Object.assign((await import('@/scene/weatherState')).weatherLight, { cloud: fx.cloud, fog: fx.fog, snow: fx.snow > 0 ? 1 : 0, wet: fx.rain > 0 ? 1 : 0 })
      },
      // Test: the festive season (automated browsers are always outside of it) and the look of the house from outside
      fireworks: async (seconds, clock) => {
        const { fireworksDebug } = await import('@/scene/Fireworks')
        if (clock) Object.assign(fireworksDebug, clock)
        if (seconds) startShow(showYear(yearNow()), seconds)
        if (seconds === 0) stopShow()
        return JSON.parse(JSON.stringify(fireworksDebug))
      },
      midnightIn: (seconds) => midnightIn(seconds),
      // The house log (ui/logState.ts): opens, closes or plays it, goes to a moment (hours of the day that is shown); what it knows
      houseLog: (what) => {
        if (what === 'open') openLog()
        if (what === 'close') closeLog()
        if (what === 'play') playLog()
        if (what === 'pause') pauseLog()
        if (what === 'now') toNow()
        if (typeof what === 'number') seek(useLog.getState().day + what * 3_600_000)
        const { data, entries, ...log } = useLog.getState()
        return { ...log, at: useShownTime.getState().at, devices: data?.rows.size ?? 0, entries: entries.map(({ item, level, room, ...x }) => ({ ...x, item: item?.id, level: level?.id, room: room?.name })) }
      },
      // The heat map as it is drawn; with a kind it is switched to it first (null: off)
      heat: async (kind) => {
        if (kind !== undefined) useView.getState().setHeat(kind)
        const [{ heatDebug }, { hsHeat }] = await Promise.all([import('@/scene/HeatLayer'), import('@/scene/roomLights')])
        return { ...heatDebug, on: hsHeat.hsHeatOn.value }
      },
      waste: async (at) => {
        const { days, next, due, isOut, calendar } = at === undefined ? useWaste.getState() : wasteAt(at)
        const { binsDebug } = await import('@/scene/WasteBins')
        return { days, next, due, isOut, calendar, ...binsDebug }
      },
      festive: async (season, look) => {
        if (season !== undefined) useSeason.setState({ season })
        if (look) useLayout.getState().setLook(look)
        const { festiveDebug } = await import('@/scene/Festive')
        return { ...useSeason.getState(), ...festiveDebug }
      },
      // The garden as it is drawn; with something it is switched to it first: a time of the year (null: none), a date and a latitude to go by, or as everybody sees it
      garden: async (to) => {
        const { forceGarden, useGarden } = await import('@/scene/useGarden')
        if (to !== undefined) forceGarden(to)
        const { gardenDebug } = await import('@/scene/Garden')
        return { ...gardenDebug, phase: useGarden.getState().phase }
      },
      fakeLive: (areas) => import('@/dev/fakeLive').then((m) => m.fakeLive(areas)),
      doorTraffic: () => import('@/scene/doorTraffic').then((m) => Object.keys(m.useDoorTraffic.getState().open)),
      fakeLiveCalls: () => import('@/dev/fakeLive').then((m) => [...m.fakeCalls]),
      fakeHome: (patch) => import('@/dev/fakeLive').then((m) => (Object.assign(m.fakeHome, patch ?? {}), [...m.fakeHome.messages])),
      fakeEntity: (e) => import('@/dev/fakeLive').then((m) => m.fakeEntity(e)),
      fakeEvent: (type, ev) => import('@/dev/fakeLive').then((m) => m.fakeEvent(type, ev)),
      // Test: updates of the app (ui/updateState.ts) as if this page came from the integration ('integration') or another way; without a value it asks again
      updates: (way) => (way === undefined ? lookForUpdate() : useUpdate.setState({ way })),
      fakeStatus: (status) => import('@/dev/fakeLive').then((m) => m.fakeStatus(status)),
      sync: () => import('@/ha/planSync').then((m) => JSON.parse(JSON.stringify(m.syncDebug()))),
      fakeUser: (patch) => import('@/dev/fakeLive').then((m) => void Object.assign(m.fakeUserData, patch)),
      fakeBackups: () => import('@/dev/fakeLive').then((m) => m.fakeUserData.get('homescape-plan-backups')),
      fakeRemote: (value, key = 'homescape-plan') => import('@/dev/fakeLive').then((m) => (value === undefined ? m.fakeUserData.get(key) : (m.fakeUserData.put(key, value), m.fakeUserData.get(key)))),
      demo: () => useHa.getState().connectDemo(),
      // As if nobody had touched the screen for so many minutes (ui/idle.ts)
      idle: (minutes) => idleFor(minutes),
      machines: (minutes = 0) => machinesLater(minutes),
      caller: (leaves = false) => {
        if (leaves) callerLeaves(false)
        return { ...callerDebug }
      },
      visitors: (older = 0) => {
        if (older) ageVisitors(older)
        const { list, open } = useVisitors.getState()
        return { open, list: list.map((v) => ({ ...v, thumb: v.thumb.length, shots: v.shots.map((s) => ({ at: s.at, size: s.blob.size, type: s.blob.type })) })) }
      },
      pick: (x, y, z, dx, dy, dz) => import('@/dev/sceneProbe').then((m) => m.pick(x, y, z, dx, dy, dz)),
      itemObject: (id) => import('@/dev/sceneProbe').then((m) => m.itemObject(id)),
      three: () => import('@/dev/sceneProbe').then((m) => m.three()),
      reach: async () => {
        const [{ heightOf }, { reachOf }] = await Promise.all([import('@/dev/sceneProbe'), import('@/model/catalog')])
        return (activeLevel(useLayout.getState())?.items ?? []).map((i) => ({ id: i.id, kind: i.kind, height: heightOf(i.id), reach: reachOf(i) + Math.max(0, i.y ?? 0) }))
      },
      sound: () => import('@/audio/engine').then((m) => m.soundDebug()),
      soundUnlock: () => import('@/audio/engine').then((m) => m.unlock()),
      soundNight: () => import('@/audio/ambienceState').then((m) => m.ambienceDebug.callNow()),
      soundMeasure: (kind, name, opt) => import('@/audio/engine').then((m) => m.measure(kind, name, opt)),
      soundPlay: (name, at, opt) => import('@/audio/engine').then((m) => m.play(name as never, at, opt)),
      fps: () => import('@/scene/FpsControls').then((m) => ({ ...m.fpsDebug })),
      fpsTeleport: (x, z, yaw, pitch) =>
        import('@/scene/FpsControls').then((m) => {
          m.fpsTeleport.to = { x, z, yaw, pitch }
          kick()
        }),
      entity: (id, now) => useHa.getState()[now ? 'live' : 'entities'][id] ?? null,
      entityIds: () => Object.keys(useHa.getState().entities),
      // Test: writes an entity state locally in demo mode (never touches a real home; does nothing in live mode).
      setEntity: (e) => {
        const src = useHa.getState().source
        if (src?.kind !== 'demo' || !src.inject) return false
        src.inject({ last_changed: new Date().toISOString(), ...e })
        return true
      },
      placement: () => {
        const { target, via, rot, result } = usePlacement.getState()
        return { target, via, rot, result, notice: useHa.getState().notice }
      },
      // Sample home (demo/demoHomes.ts): sets it up if missing, otherwise switches to it (reset: sets it up again); returns the home's id
      loadDemo: (name, reset) => openDemoHome(name, reset),
      // Test: service call on the demo source (applied locally); does nothing on a live connection
      call: async (domain, service, data) => {
        if (useHa.getState().source?.kind !== 'demo') return false
        await useHa.getState().call(domain, service, data)
        return true
      },
    }
  }, [])

  const connect = () => guarded(() => setConnectOpen(true))
  return (
    <main data-night={night} data-cinema={cinema || undefined} className="relative h-dvh w-full overflow-hidden bg-ground text-ink">
      <div className="absolute inset-0" data-scene>
        <Suspense fallback={<p className="grid h-full place-items-center text-[13px] font-medium text-ink-3">{t('Building the home')}</p>}>
          <Scene />
        </Suspense>
      </div>
      {/* Quick on/off pill for items (ui/QuickPill.tsx, placed by scene/QuickAnchor.tsx): on a layer apart from the scene events */}
      <div id="quick-layer" className="pointer-events-none absolute inset-0 z-[40] overflow-hidden">
        <QuickPill />
      </div>
      {!fps && !floorPlanWorkspace && <PinLayer />}
      <div className="pointer-events-none absolute inset-0 flex flex-col">
        <TopBar onConnect={connect} />
        <div className="relative flex-1">
          {fps ? (
            <>
              <FpsHud />
              <Inspector />
            </>
          ) : (
            <>
              {!dashboard && (
                <>
                  {!floorPlanWorkspace && (mode === 'view' ? !log && <KpiTiles /> : <EditToolbar />)}
                  {!floorPlanWorkspace && <MapControls />}
                  <Inspector />
                  {mode === 'view' && <HeatMap />}
                  {!floorPlanWorkspace && (mode === 'edit' ? <BuildBar /> : log ? <LogBar /> : <RoomBar />)}
                </>
              )}
              {/* The dashboard stays briefly while leaving and fades out (index.css > dash-out) */}
              {dash.mounted && <Dashboard leaving={dash.leaving} />}
            </>
          )}
        </div>
      </div>
      {mode === 'edit' && !floorPlanWorkspace && <EmptyHint />}
      {mode === 'edit' && !floorPlanWorkspace && <MultiBar />}
      <AlarmBanner />
      <ConnectionBanner />
      {camera && (
        <Suspense fallback={null}>
          <CameraViewer />
        </Suspense>
      )}
      {visitor && (
        <Suspense fallback={null}>
          <VisitorViewer />
        </Suspense>
      )}
      <SearchPalette />
      <UpdateNotice />
      <WhatsNew />
      <SyncPrompt />
      <PlanHistory />
      <HomeScreenGuide />
      <SettingsDialog onConnect={() => setConnectOpen(true)} />
      <RoutineDialog />
      <AnnounceDialog />
      <WasteDialog />
      <PinPad />
      <Saver />
      <TimerDone />
      <NewYear />
      <Toast />
      {SITE && <SiteIntro />}
      {connectOpen && (
        <ConnectDialog
          welcome={welcome}
          onClose={() => {
            if (welcome) {
              try {
                localStorage.setItem(STANDALONE_ASKED, '1')
              } catch {
                /* storage unavailable */
              }
              setWelcome(false)
            }
            setConnectOpen(false)
          }}
        />
      )}
    </main>
  )
}
