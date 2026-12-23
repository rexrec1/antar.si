import {
  AppWindow,
  Bell,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  Grid2x2,
  Lightbulb,
  Lock,
  LockOpen,
  Maximize,
  Megaphone,
  Minus,
  Plus,
  Power,
  Volume2,
  VolumeX,
  Warehouse,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { canToggle, toggle } from '@/ha/actions'
import { cameraDown, deviceMates, isVirtual, ptzButtons, type PtzMove } from '@/ha/camera'
import { isOfThisHome } from '@/ha/demoSource'
import { deviceClass, domainOf, friendlyName, isActive, num, stateLabel } from '@/ha/derive'
import { needsHold } from '@/ha/guard'
import { useHa } from '@/ha/store'
import type { HassEntity } from '@/ha/types'
import { keyName } from '@/ha/words'
import { currentLang, t, tn } from '@/i18n'
import { bindingsOf } from '@/model/bindings'
import { seenOf } from '@/model/cameras'
import { nameText } from '@/model/doors'
import { DOORBELL } from '@/model/generate'
import { useLayout } from '@/model/layoutStore'
import { itemName } from './Bindings'
import { useCameras } from './cameraState'
import { tick } from './haptics'
import { HOLD_MS, useHold } from './HoldButton'
import { LiveVideo, type LiveStatus } from './LiveVideo'
import { nameBeside } from './shortName'
import { useCameraList, type NamedCamera } from './useCameraList'

/*
 * Live cameras. A click on a camera in the 3D home, on the Dashboard or in a card opens its live picture large: pinch or
 * double tap to zoom, swipe to the next camera, sound, full screen, save the picture, move a camera that can turn, and the
 * switches that belong to it (light, siren, the door's lock at a doorbell). It can shrink to a small floating window that
 * stays while the home is being used, and all cameras can be watched side by side. When someone rings the doorbell it opens
 * by itself (ui/doorbell.ts).
 */

const GRID_LIVE_KEY = 'homescape-camera-grid-live'
/** At most this many videos at once in the grid (decoding more is too much for many tablets); the rest are single pictures */
const LIVE_MAX = 4
/** A window opened by the doorbell closes by itself after this time without a touch */
const RING_MS = 60_000

const readGridLive = () => {
  try {
    return localStorage.getItem(GRID_LIVE_KEY) !== '0'
  } catch {
    return true
  }
}

export default function CameraViewer() {
  const view = useCameras((s) => s.view)
  if (!view) return null
  return createPortal(view === 'grid' ? <Grid key="grid" /> : <Player key="player" mini={view === 'mini'} />, document.body)
}

const round = 'grid size-11 shrink-0 touch-manipulation place-items-center rounded-full bg-[#171b28]/55 text-white ring-1 ring-white/20 backdrop-blur-md transition-colors hover:bg-[#171b28]/80 active:bg-white/30'

function IconButton({ Icon, label, onClick, id, on }: { Icon: LucideIcon; label: string; onClick: () => void; id?: string; on?: boolean }) {
  return (
    <button type="button" id={id} onClick={onClick} aria-label={label} title={label} aria-pressed={on} className={`${round} ${on ? 'bg-white text-[#12151f] hover:bg-white/90' : ''}`}>
      <Icon size={19} />
    </button>
  )
}

/** LIVE with a red dot, or what the picture is instead */
function Badge({ status }: { status: LiveStatus }) {
  const text = { live: t('Live'), stills: t('Pictures'), simulated: t('3D view'), connecting: t('Connecting…'), down: t('No picture') }[status]
  return (
    <span data-live-status={status} className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-black/45 px-2.5 py-1 text-[11.5px] font-semibold uppercase tracking-wide text-white backdrop-blur-sm">
      <span className={`size-2 rounded-full ${status === 'live' ? 'live-dot bg-[#ff4d5e]' : status === 'simulated' ? 'live-dot bg-[#5d9bff]' : status === 'down' ? 'bg-white/35' : 'bg-[#f5c04a]'}`} />
      {text}
    </span>
  )
}

/** Date and time over the picture, like the stamp of a camera */
function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(id)
  }, [])
  return (
    <time className="text-[12px] tabular-nums text-white/85 drop-shadow">
      {now.toLocaleString(currentLang(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' })}
    </time>
  )
}

/**
 * Zoom and pan of the picture: pinch, wheel or double tap; drag while zoomed in. Without zoom a sideways swipe goes to the
 * next or previous camera. off: the whole picture, no gestures (the small window).
 */
function ZoomPane({ children, onSwipe, off = false }: { children: ReactNode; onSwipe?: (dir: 1 | -1) => void; off?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const z = useRef({ k: 1, x: 0, y: 0 })
  const fingers = useRef(new Map<number, { x: number; y: number }>())
  const start = useRef<{ x: number; y: number; at: number } | null>(null)
  const pinch = useRef(0)
  const tap = useRef({ at: 0, x: 0, y: 0 })

  const apply = (k: number, x: number, y: number, smooth = false) => {
    const r = box.current?.getBoundingClientRect()
    if (!r || !pane.current) return
    const kk = Math.min(6, Math.max(1, k))
    // The picture never leaves the window
    const mx = ((kk - 1) * r.width) / 2
    const my = ((kk - 1) * r.height) / 2
    z.current = { k: kk, x: Math.min(mx, Math.max(-mx, x)), y: Math.min(my, Math.max(-my, y)) }
    pane.current.style.transition = smooth ? 'transform 220ms ease-out' : 'none'
    pane.current.style.transform = `translate(${z.current.x}px, ${z.current.y}px) scale(${kk})`
  }
  /** Zooms to k while the point under the pointer stays where it is */
  const zoomAt = (k: number, cx: number, cy: number, smooth = false) => {
    const r = box.current?.getBoundingClientRect()
    if (!r) return
    const px = cx - r.left - r.width / 2
    const py = cy - r.top - r.height / 2
    const c = z.current
    const kk = Math.min(6, Math.max(1, k))
    apply(kk, px - ((px - c.x) * kk) / c.k, py - ((py - c.y) * kk) / c.k, smooth)
  }

  useEffect(() => {
    if (off) apply(1, 0, 0)
  }, [off])
  useEffect(() => {
    const el = box.current
    if (!el || off) return
    // Not passive: the page must not scroll or zoom
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      zoomAt(z.current.k * Math.exp(-e.deltaY * 0.0022), e.clientX, e.clientY)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  })

  return (
    <div
      ref={box}
      data-camera-stage
      className="absolute inset-0 touch-none select-none overflow-hidden"
      onPointerDown={(e) => {
        if (off || (e.target as Element).closest('button')) return
        e.currentTarget.setPointerCapture(e.pointerId)
        fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
        start.current = fingers.current.size === 1 ? { x: e.clientX, y: e.clientY, at: Date.now() } : null
        pinch.current = 0
      }}
      onPointerMove={(e) => {
        const f = fingers.current
        const was = f.get(e.pointerId)
        if (!was) return
        const now = { x: e.clientX, y: e.clientY }
        f.set(e.pointerId, now)
        if (f.size === 2) {
          const [a, b] = [...f.values()]
          const d = Math.hypot(a.x - b.x, a.y - b.y)
          if (pinch.current) zoomAt((z.current.k * d) / pinch.current, (a.x + b.x) / 2, (a.y + b.y) / 2)
          pinch.current = d
        } else if (z.current.k > 1.01) apply(z.current.k, z.current.x + now.x - was.x, z.current.y + now.y - was.y)
      }}
      onPointerUp={(e) => {
        fingers.current.delete(e.pointerId)
        const s = start.current
        start.current = null
        if (!s) return
        const dx = e.clientX - s.x
        const dy = e.clientY - s.y
        if (Math.hypot(dx, dy) < 12) {
          const last = tap.current
          if (Date.now() - last.at < 350 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 40) {
            zoomAt(z.current.k > 1.01 ? 1 : 2.5, e.clientX, e.clientY, true)
            tap.current = { at: 0, x: 0, y: 0 }
          } else tap.current = { at: Date.now(), x: e.clientX, y: e.clientY }
        } else if (onSwipe && z.current.k <= 1.01 && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.8 && Date.now() - s.at < 700) onSwipe(dx < 0 ? 1 : -1)
      }}
      onPointerCancel={(e) => {
        fingers.current.delete(e.pointerId)
        start.current = null
      }}
    >
      <div ref={pane} className="absolute inset-0 origin-center will-change-transform">
        {children}
      </div>
    </div>
  )
}

/** Saves the picture on the screen as a file */
function savePicture(el: HTMLElement | null, name: string) {
  const failed = () => useHa.setState({ notice: t('The picture could not be saved.') })
  const [w, h] =
    el instanceof HTMLVideoElement ? [el.videoWidth, el.videoHeight] : el instanceof HTMLImageElement ? [el.naturalWidth, el.naturalHeight] : el instanceof HTMLCanvasElement ? [el.width, el.height] : [0, 0]
  if (!w || !h) return failed()
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  try {
    c.getContext('2d')?.drawImage(el as CanvasImageSource, 0, 0, w, h)
    c.toBlob(
      (blob) => {
        if (!blob) return failed()
        const a = document.createElement('a')
        a.href = URL.createObjectURL(blob)
        a.download = `${name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'camera'}-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.jpg`
        a.click()
        window.setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
      },
      'image/jpeg',
      0.92,
    )
  } catch {
    // A picture from another address may be shown but not read
    failed()
  }
}

/** Arrow pad of a camera that turns: a press starts the move, letting go stops it (cameras without a stop button move a step) */
function PtzPad({ buttons }: { buttons: Partial<Record<PtzMove, HassEntity>> }) {
  const press = (m: PtzMove) => buttons[m] && void toggle(buttons[m])
  // It stops wherever the finger is lifted, also beside the button or after the window has closed
  const start = (m: PtzMove) => {
    press(m)
    const end = () => {
      window.removeEventListener('pointerup', end, true)
      window.removeEventListener('pointercancel', end, true)
      press('stop')
    }
    window.addEventListener('pointerup', end, true)
    window.addEventListener('pointercancel', end, true)
  }
  const key = (m: PtzMove, Icon: LucideIcon, label: string, place: string) =>
    buttons[m] && (
      <button
        type="button"
        data-ptz={m}
        aria-label={label}
        title={label}
        onPointerDown={() => start(m)}
        onKeyDown={(e) => e.key === 'Enter' && !e.repeat && press(m)}
        onKeyUp={(e) => e.key === 'Enter' && press('stop')}
        className={`${round} size-11 ${place}`}
      >
        <Icon size={18} />
      </button>
    )
  return (
    <div className="flex items-center gap-3">
      <div className="grid grid-cols-3 grid-rows-3 rounded-full bg-black/35 p-1.5 backdrop-blur-sm">
        {key('up', ChevronUp, t('Turn up'), 'col-start-2 row-start-1')}
        {key('left', ChevronLeft, t('Turn left'), 'col-start-1 row-start-2')}
        {key('right', ChevronRight, t('Turn right'), 'col-start-3 row-start-2')}
        {key('down', ChevronDown, t('Turn down'), 'col-start-2 row-start-3')}
      </div>
      {(buttons.zoom_in || buttons.zoom_out) && (
        <div className="grid gap-2">
          {key('zoom_in', Plus, t('Zoom in'), '')}
          {key('zoom_out', Minus, t('Zoom out'), '')}
        </div>
      )}
    </div>
  )
}

const SWITCH_ICON: Record<string, LucideIcon> = { light: Lightbulb, siren: Megaphone, cover: Warehouse }
const switchClass = (big: boolean | undefined, on: boolean) =>
  `relative flex min-h-11 max-w-[220px] shrink-0 touch-manipulation select-none items-center gap-2 overflow-hidden rounded-full px-4 text-[13px] font-semibold backdrop-blur-sm transition-colors disabled:opacity-40 ${big ? 'min-h-14 max-w-none px-6 text-[15px]' : ''} ${
    on ? 'bg-white text-[#12151f]' : 'bg-[#171b28]/55 text-white ring-1 ring-white/20 hover:bg-[#171b28]/80'
  }`

/** A switch next to the picture; door: it opens a door or a gate */
function Switch({ e, big, label, door }: { e: HassEntity; big?: boolean; label?: string; door?: boolean }) {
  if (needsHold(e, door ? 'door' : undefined)) return <HeldSwitch e={e} big={big} label={label} />
  const d = domainOf(e.entity_id)
  const on = d === 'lock' ? e.state !== 'locked' : isActive(e)
  const Icon = d === 'lock' ? LockOpen : (SWITCH_ICON[d] ?? Power)
  return (
    <button type="button" data-camera-switch={e.entity_id} disabled={e.state === 'unavailable'} onClick={() => (tick(), void toggle(e))} className={switchClass(big, on)}>
      <Icon size={big ? 20 : 16} className="shrink-0" />
      <span className="truncate">{label ?? friendlyName(e)}</span>
      <span className={`shrink-0 text-[11.5px] font-medium ${on ? 'opacity-60' : 'opacity-70'}`}>{stateLabel(e)}</span>
    </button>
  )
}

/** What lets someone in, and the siren (ha/guard.ts): the button fills while it is held, then acts (after the PIN if wanted) */
function HeldSwitch({ e, big, label }: { e: HassEntity; big?: boolean; label?: string }) {
  const { held, hint, handlers } = useHold(() => void toggle(e))
  const d = domainOf(e.entity_id)
  const Icon = d === 'lock' ? Lock : (SWITCH_ICON[d] ?? Power)
  const title = d === 'lock' ? t('Hold to unlock') : d === 'siren' ? t('Hold to turn on') : t('Hold to open')
  return (
    <button type="button" data-camera-switch={e.entity_id} data-hold={held ? '1' : '0'} title={title} disabled={e.state === 'unavailable'} {...handlers} className={switchClass(big, false)}>
      <span className="absolute inset-0 origin-left bg-[#f5c04a]/55" style={{ transform: held ? 'scaleX(1)' : 'scaleX(0)', transition: held ? `transform ${HOLD_MS}ms linear` : 'transform 180ms ease-out' }} />
      <Icon size={big ? 20 : 16} className="relative shrink-0" />
      <span className="relative truncate">{hint ? title : (label ?? friendlyName(e))}</span>
      {!hint && <span className="relative shrink-0 text-[11.5px] font-medium opacity-70">{stateLabel(e)}</span>}
    </button>
  )
}

const SWITCHES = ['light', 'siren', 'switch', 'lock', 'cover', 'input_boolean']
/** Sensors worth reading next to a picture */
const SEEN = ['motion', 'occupancy', 'presence', 'moving', 'sound', 'vibration']

/** What belongs to this camera: switches of its item and device, the locks and gates at a doorbell, what it detects */
function useCompanions(ref: NamedCamera | undefined) {
  const entities = useHa((s) => s.entities)
  const registry = useHa((s) => s.registry)
  const layout = useLayout((s) => s.layout)
  return useMemo(() => {
    const own = ref?.item ? bindingsOf(ref.item).map((id) => entities[id]) : []
    const mates = ref?.entityId ? deviceMates(registry, entities, ref.entityId) : []
    const list = [...new Map([...own, ...mates].filter((e): e is HassEntity => Boolean(e)).map((e) => [e.entity_id, e])).values()].filter((e) => !e.entity_id.startsWith('camera.'))
    const skip = new Set(registry?.skip ?? [])
    const switches = list.filter((e) => SWITCHES.includes(domainOf(e.entity_id)) && canToggle(e) && (!skip.has(e.entity_id) || own.includes(e)))
    const seen = list.filter((e) => domainOf(e.entity_id) === 'binary_sensor' && e.state === 'on' && (SEEN.includes(deviceClass(e) ?? '') || seenOf(e) || /visitor/.test(`${keyName(e.entity_id)} ${e.entity_id}`)))
    const battery = list.find((e) => deviceClass(e) === 'battery' && num(e.state) != null)
    // At a doorbell, or a camera near a door or a gate: what lets the visitor in
    const doors: HassEntity[] = []
    if (ref?.item && ref.level) {
      const { x, z, kind } = ref.item
      const reach = kind === 'doorbell' || kind === 'intercom' ? 30 : 5
      const near = ref.level.items
        .filter((i) => ['door', 'gate', 'garageDoor', 'drivewayGate', 'barrier'].includes(i.kind))
        .map((i) => ({ i, d: Math.hypot(i.x - x, i.z - z) }))
        .filter((o) => o.d < reach)
        .sort((a, b) => a.d - b.d)
      for (const { i } of near)
        for (const id of bindingsOf(i)) {
          const e = entities[id]
          if (e && ['lock', 'cover'].includes(domainOf(id)) && e.state !== 'unavailable' && !doors.includes(e)) doors.push(e)
        }
    }
    // A doorbell that is not placed next to a door: the only lock of the home is the one
    if (!doors.length && (ref?.item?.kind === 'doorbell' || ref?.item?.kind === 'intercom' || (ref?.e && DOORBELL.test(nameText(`${ref.e.entity_id} ${friendlyName(ref.e)}`))))) {
      const locks = Object.values(entities).filter((e) => e.entity_id.startsWith('lock.') && isOfThisHome(e.entity_id) && !skip.has(e.entity_id) && e.state !== 'unavailable')
      if (locks.length === 1) doors.push(locks[0])
    }
    return { switches: switches.filter((e) => !doors.includes(e)).slice(0, 6), seen: seen.slice(0, 3), battery, doors: doors.slice(0, 3), ptz: ptzButtons(mates) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref?.key, ref?.item, ref?.level, entities, registry, layout])
}

/** Small moving pictures of the other cameras below the large one */
function Strip({ cameras, current }: { cameras: NamedCamera[]; current: string }) {
  if (cameras.length < 2) return null
  return (
    <div className="flex shrink-0 gap-2.5 overflow-x-auto bg-[#0b0d14] px-3 pb-3 pt-2.5 [scrollbar-width:none] [@media(max-height:560px)]:hidden" data-wheel-row>
      {cameras.map((c) => (
        <button
          key={c.key}
          type="button"
          data-camera-thumb={c.key}
          onClick={() => useCameras.setState({ key: c.key, ring: null })}
          aria-current={c.key === current}
          className={`relative w-[132px] shrink-0 touch-manipulation overflow-hidden rounded-xl text-left ring-2 transition sm:w-[156px] ${c.key === current ? 'ring-white' : 'opacity-70 ring-transparent hover:opacity-100'}`}
        >
          <LiveVideo e={c.e} itemId={c.item?.id} live={false} className="aspect-video w-full" />
          <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/75 to-transparent px-2 pb-1 pt-4 text-[11px] font-medium text-white">{c.name}</span>
        </button>
      ))}
    </div>
  )
}

function Player({ mini }: { mini: boolean }) {
  const { key, from, ring } = useCameras()
  const cameras = useCameraList()
  const entities = useHa((s) => s.entities)
  const source = useHa((s) => s.source)
  // A camera opened from the plan may be missing from the list (not connected yet, in a live home)
  const loose = useLayout((s) => {
    for (const l of s.layout?.levels ?? []) for (const i of l.items) if (i.id === key) return i
    return null
  })
  const cur = cameras.find((c) => c.key === key) ?? (loose ? { key: loose.id, entityId: null, item: loose, level: null, e: undefined, name: itemName(loose), room: null } : undefined)
  const [status, setStatus] = useState<LiveStatus>('connecting')
  const [muted, setMuted] = useState(true)
  const media = useRef<HTMLElement | null>(null)
  const onMedia = useCallback((el: HTMLElement | null) => {
    media.current = el
  }, [])
  const frame = useRef<HTMLDivElement>(null)
  const near = useCompanions(cur)
  const beside = (e: HassEntity) => nameBeside(friendlyName(e), cur?.name ?? '', ...(cur?.e ? [friendlyName(cur.e)] : []))
  const { close, setView } = useCameras.getState()

  const step = useCallback(
    (dir: 1 | -1) => {
      if (cameras.length < 2) return
      const i = Math.max(0, cameras.findIndex((c) => c.key === key))
      useCameras.setState({ key: cameras[(i + dir + cameras.length) % cameras.length].key, ring: null })
    },
    [cameras, key],
  )

  // Layout effects: the keys work from the moment the picture is there, also while a slow device still draws the home
  useLayoutEffect(() => {
    if (mini) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
      else if (e.key === 'ArrowRight') step(1)
      else if (e.key === 'ArrowLeft') step(-1)
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, { capture: true })
    return () => window.removeEventListener('keydown', onKey, { capture: true })
  }, [mini, step, close])

  // Opened by the doorbell: closes by itself unless someone touches it
  useEffect(() => {
    if (!ring) return
    const id = window.setTimeout(close, RING_MS)
    const stay = () => window.clearTimeout(id)
    const el = frame.current
    el?.addEventListener('pointerdown', stay)
    return () => {
      window.clearTimeout(id)
      el?.removeEventListener('pointerdown', stay)
    }
  }, [ring, close])

  // A simulated camera shows the 3D home: its floor has to be the one that is drawn
  const floor = !mini && cur?.level && isVirtual(cur.entityId ? entities[cur.entityId] : undefined, source) ? cur.level.id : null
  useEffect(() => {
    if (floor && useLayout.getState().levelId !== floor) useLayout.getState().setLevel(floor)
  }, [floor])

  // The small window can be dragged to where it does not cover anything important
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const drag = useRef<{ dx: number; dy: number; moved: boolean } | null>(null)

  if (!cur) return null
  const e = cur.entityId ? entities[cur.entityId] : cur.e
  const virtual = isVirtual(e, source)
  const hasPtz = Object.keys(near.ptz).length > 0

  // The large and the small window are the same elements with other classes, so the video goes on when it changes size
  return (
    <div className={mini ? 'pointer-events-none fixed inset-0 z-[45]' : 'cam-shade fixed inset-0 z-[65] bg-black/60 backdrop-blur-md'} onClick={mini ? undefined : close}>
      <div className={mini ? '' : 'cam-in absolute inset-0 grid place-items-center p-2 sm:p-6'} style={from && !mini ? { transformOrigin: `${from.x}px ${from.y}px` } : undefined}>
        <div
          ref={frame}
          id={mini ? 'camera-mini' : 'camera-viewer'}
          role="dialog"
          aria-modal={!mini}
          aria-label={cur.name}
          onClick={(ev) => ev.stopPropagation()}
          className={
            mini
              ? 'pointer-events-auto absolute bottom-24 left-4 w-[min(320px,46vw)] cursor-pointer touch-none overflow-hidden rounded-2xl bg-[#0b0d14] text-white shadow-[0_18px_50px_-12px_rgba(0,0,0,.55)] ring-1 ring-white/15'
              : 'flex size-full max-h-[900px] max-w-[1400px] flex-col overflow-hidden rounded-[26px] bg-[#0b0d14] text-white shadow-[0_40px_120px_-20px_rgba(0,0,0,.7)] ring-1 ring-white/10'
          }
          style={mini && at ? { left: at.x, top: at.y, bottom: 'auto' } : undefined}
          onPointerDown={(ev) => {
            if (!mini || (ev.target as Element).closest('button')) return
            const r = ev.currentTarget.getBoundingClientRect()
            drag.current = { dx: ev.clientX - r.left, dy: ev.clientY - r.top, moved: false }
            ev.currentTarget.setPointerCapture(ev.pointerId)
          }}
          onPointerMove={(ev) => {
            const d = drag.current
            if (!d) return
            const r = ev.currentTarget.getBoundingClientRect()
            const x = Math.min(window.innerWidth - r.width - 8, Math.max(8, ev.clientX - d.dx))
            const y = Math.min(window.innerHeight - r.height - 8, Math.max(8, ev.clientY - d.dy))
            if (!d.moved && Math.hypot(x - r.left, y - r.top) < 8) return
            d.moved = true
            setAt({ x, y })
          }}
          onPointerUp={() => {
            if (drag.current && !drag.current.moved) setView('single')
            drag.current = null
          }}
        >
          <div className={mini ? 'relative aspect-video w-full' : 'relative min-h-0 flex-1'}>
            <ZoomPane key={cur.key} onSwipe={step} off={mini}>
              <LiveVideo e={e} itemId={cur.item?.id} muted={muted} fit={mini ? 'cover' : 'contain'} className="size-full" onStatus={setStatus} onMedia={onMedia} />
            </ZoomPane>

            {mini && (
              <>
                <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 bg-gradient-to-b from-black/60 to-transparent p-2">
                  <Badge status={status} />
                  <button type="button" id="camera-mini-close" onClick={close} aria-label={t('Close')} title={t('Close')} className={`${round} pointer-events-auto`}>
                    <X size={17} />
                  </button>
                </div>
                <p className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/70 to-transparent px-3 pb-2 pt-5 text-[12.5px] font-semibold">{cur.name}</p>
              </>
            )}

            {!mini && (
              <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start gap-3 bg-gradient-to-b from-black/70 to-transparent p-3 pb-10 sm:p-4 sm:pb-12">
                <div className="grid min-w-0 flex-1 gap-1">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Badge status={status} />
                    <h2 className="truncate text-[17px] font-semibold drop-shadow">{cur.name}</h2>
                  </div>
                  <p className="flex min-w-0 flex-wrap items-center gap-x-3 text-[12.5px] text-white/75">
                    {cur.room && <span className="truncate">{cur.room}</span>}
                    <Clock />
                    {near.battery && <span className="tabular-nums">{t('Battery {value}%', { value: num(near.battery.state) ?? 0 })}</span>}
                    {near.seen.map((s) => (
                      <span key={s.entity_id} className="rounded-full bg-[#f5c04a] px-2 py-0.5 text-[11px] font-semibold text-[#1b1405]">
                        {beside(s)}
                      </span>
                    ))}
                  </p>
                </div>
                <div className="pointer-events-auto flex shrink-0 gap-2">
                  {cameras.length > 1 && <IconButton Icon={Grid2x2} label={t('All cameras')} onClick={() => setView('grid')} id="camera-all" />}
                  <IconButton Icon={AppWindow} label={t('Small floating window')} onClick={() => setView('mini')} id="camera-to-mini" />
                  <IconButton Icon={X} label={t('Close')} onClick={close} id="camera-close" />
                </div>
              </div>
            )}

            {!mini && ring && (
              <div id="camera-ring" role="alert" className="pointer-events-none absolute inset-x-0 top-24 flex justify-center px-4">
                <p className="flex items-center gap-3 rounded-full bg-white px-5 py-3 text-[16px] font-semibold text-[#12151f] shadow-xl">
                  <Bell size={20} className="ring-shake text-[#3f56e0]" />
                  {t('Someone is at the door')}
                </p>
              </div>
            )}

            {!mini && cameras.length > 1 && (
              <>
                <button type="button" id="camera-prev" onClick={() => step(-1)} aria-label={t('Previous camera')} title={t('Previous camera')} className={`${round} absolute left-3 top-1/2 -translate-y-1/2`}>
                  <ChevronLeft size={22} />
                </button>
                <button type="button" id="camera-next" onClick={() => step(1)} aria-label={t('Next camera')} title={t('Next camera')} className={`${round} absolute right-3 top-1/2 -translate-y-1/2`}>
                  <ChevronRight size={22} />
                </button>
              </>
            )}

            {!mini && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 grid gap-3 bg-gradient-to-t from-black/75 to-transparent p-3 pt-12 sm:p-4 sm:pt-14">
                {virtual && !e && <p className="px-4 text-center text-[12.5px] text-white/85 drop-shadow">{t('This camera is not connected yet: you see the 3D home from where it hangs. Connect it in Edit mode.')}</p>}
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="pointer-events-auto flex min-w-0 flex-1 flex-wrap items-center gap-2">
                    {!virtual && <IconButton Icon={muted ? VolumeX : Volume2} label={muted ? t('Turn the sound on') : t('Turn the sound off')} onClick={() => setMuted((m) => !m)} on={!muted} id="camera-sound" />}
                    <IconButton Icon={Download} label={t('Save the picture')} onClick={() => savePicture(media.current, cur.name)} id="camera-save" />
                    {document.fullscreenEnabled && (
                      <IconButton Icon={Maximize} label={t('Full screen')} onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : frame.current?.requestFullscreen()?.catch(() => {}))} id="camera-full" />
                    )}
                    {near.doors.map((d) => (
                      <Switch key={d.entity_id} e={d} big={Boolean(ring)} door />
                    ))}
                    {near.switches.map((s) => (
                      <Switch key={s.entity_id} e={s} label={beside(s)} />
                    ))}
                  </div>
                  {hasPtz && (
                    <div className="pointer-events-auto">
                      <PtzPad buttons={near.ptz} />
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
          {!mini && <Strip cameras={cameras} current={cur.key} />}
        </div>
      </div>
    </div>
  )
}

/** All cameras side by side; a tap opens one large */
function Grid() {
  const cameras = useCameraList()
  const [live, setLive] = useState(readGridLive)
  const { close, show } = useCameras.getState()
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close()
    }
    window.addEventListener('keydown', onKey, { capture: true })
    return () => window.removeEventListener('keydown', onKey, { capture: true })
  }, [close])
  const choose = (on: boolean) => {
    setLive(on)
    try {
      localStorage.setItem(GRID_LIVE_KEY, on ? '1' : '0')
    } catch {
      /* storage unavailable: valid for this session only */
    }
  }
  // Columns by the number of cameras: one fills the window, two to four in two columns, more in three
  const cols = cameras.length <= 1 ? '' : cameras.length <= 4 ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'
  return (
    <div className="cam-shade fixed inset-0 z-[65] bg-black/60 backdrop-blur-md" onClick={close}>
      <div className="cam-in absolute inset-0 grid place-items-center p-2 sm:p-6">
        <div
          id="camera-grid"
          role="dialog"
          aria-modal="true"
          aria-label={t('All cameras')}
          onClick={(e) => e.stopPropagation()}
          className="flex max-h-full w-full max-w-[1400px] flex-col overflow-hidden rounded-[26px] bg-[#0b0d14] text-white shadow-[0_40px_120px_-20px_rgba(0,0,0,.7)] ring-1 ring-white/10"
        >
          <div className="flex shrink-0 items-center gap-3 p-3 pl-5 sm:p-4 sm:pl-6">
            <Camera size={19} className="shrink-0 text-white/70" />
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-[17px] font-semibold">{t('All cameras')}</h2>
              <p className="text-[12px] text-white/60">{tn(cameras.length, '{count} camera', '{count} cameras')}</p>
            </div>
            <button
              type="button"
              id="camera-grid-live"
              aria-pressed={live}
              onClick={() => choose(!live)}
              title={t('Video for the first four cameras; without it a new picture every few seconds, which is lighter on the tablet and the network')}
              className={`flex min-h-11 shrink-0 touch-manipulation items-center gap-2 rounded-full px-4 text-[13px] font-semibold ${live ? 'bg-white text-[#12151f]' : 'bg-white/12 text-white hover:bg-white/22'}`}
            >
              <span className={`size-2 rounded-full ${live ? 'live-dot bg-[#ff4d5e]' : 'bg-white/40'}`} />
              {t('Live video')}
            </button>
            <IconButton Icon={X} label={t('Close')} onClick={close} id="camera-close" />
          </div>
          <div className={`grid min-h-0 grid-cols-1 gap-3 overflow-y-auto p-3 pt-0 sm:p-4 sm:pt-0 ${cols}`}>
            {cameras.length === 0 && <p className="px-3 py-10 text-center text-[13.5px] text-white/65">{t('No cameras yet. Cameras of Home Assistant appear here by themselves.')}</p>}
            {cameras.map((c, i) => (
              <button
                key={c.key}
                type="button"
                data-camera-tile={c.key}
                onClick={(e) => show(c.key, { x: e.clientX, y: e.clientY })}
                className="group relative touch-manipulation overflow-hidden rounded-2xl text-left ring-1 ring-white/10 transition hover:ring-white/50 focus-visible:ring-white"
              >
                <LiveVideo e={c.e} itemId={c.item?.id} live={live && i < LIVE_MAX} className="aspect-video w-full" />
                <span className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-black/80 to-transparent px-3.5 pb-2.5 pt-8">
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-semibold">{c.name}</span>
                    {c.room && <span className="block truncate text-[12px] text-white/70">{c.room}</span>}
                  </span>
                  <span className={`mb-1 size-2.5 shrink-0 rounded-full ${c.e && cameraDown(c.e) ? 'bg-white/30' : 'live-dot bg-[#ff4d5e]'}`} />
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
