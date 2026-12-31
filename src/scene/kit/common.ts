import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { deviceClass, domainOf, isActive, isCharging, isWorking, num } from '@/ha/derive'
import { useShownNow, useShownTime } from '@/ha/shownTime'
import type { HassEntity } from '@/ha/types'
import { markShadows } from '../frame'
import { KEPT } from '../graphicsLoss'
import { sendFirst, sendNext } from '../sendFirst'
import { useAmbient } from './effects'
import type { Visual } from './visual'

/* Helpers shared by the item kits: colors, bound entities, displays, easing, blinking. No components here. */

export const TAU = Math.PI * 2
export const MONO = '"JetBrains Mono", ui-monospace, monospace'
export const DIM = '#9aa0b8'
/** Effect meshes (halo, cone, steam) must not catch clicks */
export const noHit = () => null
/** Effect meshes are no part of the selection box either */
export const AID = { raycast: noHit, userData: { selectionAid: true } }

/** Body color: pale gray when unavailable, otherwise the color picked on the card (Item.body) or the default */
export const bodyOf = (v: Visual, def: string) => (v.unavailable ? DIM : (v.opts.body ?? def))
/** Multiplies a color by k (below 1 darker, above 1 lighter) */
export const tint = (hex: string, k: number) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`

/** The bound entities, the main one first */
export const entitiesOf = (v: Visual): HassEntity[] => (v.main ? [v.main, ...v.related] : v.related)

/** Value of the first bound sensor of one of these device classes */
export function reading(v: Visual, ...classes: string[]) {
  for (const e of entitiesOf(v)) if (domainOf(e.entity_id) === 'sensor' && classes.includes(deviceClass(e))) return num(e.state)
  return null
}
/** Value of the first bound sensor measured in this unit (salt level in %, reading in m³) */
export function measured(v: Visual, unit: string) {
  for (const e of entitiesOf(v)) if (domainOf(e.entity_id) === 'sensor' && e.attributes.unit_of_measurement === unit) return num(e.state)
  return null
}

/** Whether a machine is at work (derive.ts > isWorking) */
export const atWork = (v: Visual) => isWorking(entitiesOf(v))

/** Whether a charger charges or a battery takes a charge; without entities: switched on */
export const charges = (v: Visual) => (v.bound ? isCharging(entitiesOf(v)) : v.on)

/** Whether a computer-like device is up: a reading of it is enough, a plug or a contact has to be on */
export const isUp = (v: Visual) => (v.bound ? !v.unavailable && (v.domain === 'sensor' || v.on) : v.on)

/** Whether a climate device cools at the moment (else it heats) */
export function cools(v: Visual) {
  return entitiesOf(v).some((e) => e.attributes.hvac_action === 'cooling' || (e.attributes.hvac_action == null && e.state === 'cool'))
}

const CONTACTS = ['door', 'opening', 'garage_door', 'window', '']
/**
 * How far a gate, a barrier or a parcel door is open (0-1) and whether it moves: from its motor (cover), else its contact
 * sensor, else its lock, else whether the main entity is on.
 */
export function openness(v: Visual): { f: number; moving: boolean } {
  const all = entitiesOf(v)
  const cover = all.find((e) => domainOf(e.entity_id) === 'cover')
  if (cover) {
    const moving = cover.state === 'opening' || cover.state === 'closing'
    const pos = num(cover.attributes.current_position)
    return { f: pos != null ? pos / 100 : cover.state === 'open' || cover.state === 'opening' ? 1 : 0, moving }
  }
  const contact = all.find((e) => domainOf(e.entity_id) === 'binary_sensor' && CONTACTS.includes(deviceClass(e)))
  if (contact) return { f: isActive(contact) ? 1 : 0, moving: false }
  const lock = all.find((e) => domainOf(e.entity_id) === 'lock')
  if (lock) return { f: lock.state === 'unlocked' || lock.state === 'open' ? 1 : 0, moving: false }
  return { f: v.bound && v.on ? 1 : 0, moving: false }
}

/* ---------- displays ---------- */

const texts = new Map<string, THREE.CanvasTexture>()
/** Small display drawn once per key (time, temperature, meter reading); the least recently used one goes */
export function textTexture(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  let t = texts.get(key)
  if (t) {
    texts.delete(key)
    texts.set(key, t)
    return t
  }
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d', KEPT)!)
  t = sendNext(new THREE.CanvasTexture(c))
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  texts.set(key, t)
  if (texts.size > 64) {
    const [oldKey, old] = texts.entries().next().value!
    texts.delete(oldKey)
    old.dispose()
  }
  return t
}

/** Material that shows a texture as a lit display */
export function useScreenOf(tex: THREE.Texture) {
  const m = useMemo(() => new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), [tex])
  useEffect(() => () => m.dispose(), [m])
  return m
}

/** One line of text on a dark display, as large as it fits; color null: switched off */
export function useLine(text: string, color: string | null, w = 256, h = 96, back = '#0d1013') {
  return useScreenOf(
    textTexture(`line-${text}-${color}-${w}x${h}-${back}`, w, h, (g) => {
      g.fillStyle = back
      g.fillRect(0, 0, w, h)
      if (!color || !text) return
      g.fillStyle = color
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      let size = Math.round(h * 0.62)
      g.font = `600 ${size}px ${MONO}`
      const wide = g.measureText(text).width
      if (wide > w * 0.88) {
        size = Math.floor((size * w * 0.88) / wide)
        g.font = `600 ${size}px ${MONO}`
      }
      g.fillText(text, w / 2, h * 0.54)
    }),
  )
}

const tick = (last: { at: number }, now: number, fps: number) => {
  if (now - last.at < 1 / fps) return false
  last.at = now
  return true
}
type Paint = (g: CanvasRenderingContext2D, t: number) => void
const paintTo = (s: { g: CanvasRenderingContext2D; tex: THREE.Texture }, paint: Paint, t: number) => {
  paint(s.g, t)
  s.tex.needsUpdate = true
}
/** Screen with a moving picture: draw is called fps times a second while on, once more (t = -1) when it goes off */
export function useMoving(w: number, h: number, on: boolean, fps: number, draw: Paint, crisp = false) {
  const s = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    if (crisp) tex.magFilter = THREE.NearestFilter
    return { g: c.getContext('2d')!, tex, mat: new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), last: { at: -1 } }
  }, [w, h, crisp])
  const paint = useRef(draw)
  useEffect(() => {
    paint.current = draw
  })
  const invalidate = useThree((x) => x.invalidate)
  useAmbient(on)
  useEffect(() => {
    paintTo(s, paint.current, on ? 0 : -1)
    invalidate()
  }, [on, s, invalidate])
  useEffect(() => sendFirst(s.tex), [s])
  useEffect(
    () => () => {
      s.tex.dispose()
      s.mat.dispose()
    },
    [s],
  )
  useFrame(({ clock }) => {
    if (on && tick(s.last, clock.elapsedTime, fps)) paintTo(s, paint.current, clock.elapsedTime)
  })
  return s.mat
}

/* ---------- time ---------- */

/** The time of the picture, refreshed every ms (clocks); requests a frame when it changes */
export function useNow(ms = 30_000) {
  const now = useShownNow(ms)
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [now, invalidate])
  return useMemo(() => new Date(now), [now])
}

/** Whether a time stamp (an event entity's state, last_changed) is less than ms old; renders again when it gets old */
export function useRecent(stamp: string | undefined, ms: number) {
  const at = Date.parse(stamp ?? '')
  // In the house log: how it was at the moment that is looked at
  const then = useShownTime((s) => (s.at == null ? null : s.at >= at - 500 && s.at - at < ms))
  const [now, setNow] = useState(() => Date.now())
  const invalidate = useThree((s) => s.invalidate)
  const left = Number.isFinite(at) ? at + ms - now : 0
  useEffect(() => {
    // A new stamp: compare it with the clock of this moment
    const id = setTimeout(() => setNow(Date.now()), 0)
    return () => clearTimeout(id)
  }, [at])
  useEffect(() => {
    if (left <= 0) return
    const id = setTimeout(() => {
      setNow(Date.now())
      invalidate()
    }, left + 50)
    return () => clearTimeout(id)
  }, [left, invalidate])
  return then ?? left > 0
}

/* ---------- motion ---------- */

/** Eases a value toward target and applies it each frame until it arrives (a flap, a lid, a gate); snaps on the first frame */
export function useEase(target: number, apply: (x: number) => void, speed = 6) {
  const cur = useRef<number | null>(null)
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [target, invalidate])
  useFrame((state, dt) => {
    if (cur.current === null) {
      cur.current = target
      apply(target)
      return
    }
    const d = target - cur.current
    if (Math.abs(d) < 0.0005) return
    cur.current = Math.abs(d) < 0.002 ? target : cur.current + d * Math.min(1, Math.min(dt, 0.1) * speed)
    apply(cur.current)
    markShadows(1)
    state.invalidate()
  })
}

/**
 * A motor drives a value (0-1) to target at an even speed, soft at both ends: apply(k, moving, time) on every frame while it
 * moves and once after it stops. forced: the device says it moves although the value does not change.
 */
export function useMotor(target: number, seconds: number, apply: (k: number, moving: boolean, t: number) => void, forced = false) {
  const s = useRef({ at: null as number | null, speed: 0, moving: false })
  const invalidate = useThree((x) => x.invalidate)
  useEffect(() => invalidate(), [target, forced, invalidate])
  useFrame((state, delta) => {
    const m = s.current
    const first = m.at === null
    if (m.at === null) m.at = target
    const d = target - m.at
    const moves = Math.abs(d) > 1e-4
    if (!first && !moves && !forced && !m.moving) return
    if (moves) {
      const dt = Math.min(delta, 0.25)
      const top = 1 / seconds
      // Full speed after about half a second, and as long to stop
      const acc = top / 0.5
      const want = Math.sign(d) * Math.min(top, Math.sqrt(2 * acc * Math.abs(d)) + 0.02 * top)
      m.speed += Math.max(-acc * dt, Math.min(acc * dt, want - m.speed))
      const next = m.at + m.speed * dt
      const there = Math.abs(target - next) < 1e-3 || Math.sign(target - next) !== Math.sign(d)
      m.at = there ? target : next
      if (there) m.speed = 0
    } else m.at = target
    m.moving = !first && (moves || forced)
    apply(m.at, m.moving, state.clock.elapsedTime)
    if (moves) markShadows(1)
    state.invalidate()
  })
}

const glowOf = (m: THREE.Mesh | null, k: number) => {
  if (m) (m.material as THREE.MeshStandardMaterial).emissiveIntensity = k
}
/** Lets a lit part breathe while active (ref on its mesh, useLitMaterial): between floor and 1 of its full brightness */
export function useBreath(active: boolean, peak: number, speed = 5, floor = 0.15) {
  const ref = useRef<THREE.Mesh>(null)
  useAmbient(active)
  useFrame(({ clock }) => {
    if (active) glowOf(ref.current, peak * (floor + (1 - floor) * (0.5 + 0.5 * Math.sin(clock.elapsedTime * speed))))
  })
  return ref
}

/** Trembles a machine while it runs (compressor, pump, engine) */
export function useTremble(active: boolean, amount = 0.0012) {
  const ref = useRef<THREE.Group>(null)
  useAmbient(active)
  useFrame(({ clock }) => {
    const g = ref.current
    if (!g) return
    const t = clock.elapsedTime * 38
    g.position.set(active ? Math.sin(t) * amount : 0, active ? Math.abs(Math.sin(t * 1.3)) * amount : 0, active ? Math.cos(t * 0.8) * amount : 0)
  })
  return ref
}

/* ---------- geometry ---------- */

const geos = new Map<string, THREE.BufferGeometry>()
function geo<T extends THREE.BufferGeometry>(key: string, make: () => T) {
  let g = geos.get(key) as T | undefined
  if (!g) {
    g = make()
    geos.set(key, g)
  }
  return g
}
/** Geometry built once per key and never disposed */
export const keep = geo
export const planeG = (w: number, h: number) => geo(`p${w},${h}`, () => new THREE.PlaneGeometry(w, h))
export const discG = (r: number, seg = 40) => geo(`d${r},${seg}`, () => new THREE.CircleGeometry(r, seg))
export const torusG = (r: number, tube: number, seg = 40) => geo(`t${r},${tube},${seg}`, () => new THREE.TorusGeometry(r, tube, 8, seg))
