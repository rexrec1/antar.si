import { useFrame } from '@react-three/fiber'
import { useMemo } from 'react'
import * as THREE from 'three'
import { labelYOf } from '@/model/catalog'
import { frontDoor, isOutdoor, labelPoint, rectBounds, roomArea } from '@/model/geometry'
import { activeLevel, FLOOR_H, useLayout } from '@/model/layoutStore'
import { dropFloors, isApartment } from '@/model/apartment'
import { presetRects, usePlacement } from '@/model/placement'
import { footprints, isWallMounted, wallSpan } from '@/model/rules'
import type { Item, Layout, Level, Room } from '@/model/types'
import { logTag } from '@/ui/useLogView'
import { useBinsLive } from './binsLive'
import { cameraApi, useView } from './camera'
import { houseClosed } from './enterRoom'
import { DEFAULT_Y } from './kit/registry'
import { labelEntries, labelSize, pad } from './labels'
import { keepClear } from './nameTag'

/** The closed house: with several floors the names of the open one's rooms would stand on another floor's windows; while its exterior is being chosen they are in the way */
const underRoof = (layout: Layout | null) =>
  houseClosed() && (useView.getState().exterior || (layout?.levels.filter((l) => (l.elevation ?? 0) >= 0 && l.rooms.some((r) => !isOutdoor(r))).length ?? 0) > 1)

/**
 * Label id → 3D point; read from the current plan every frame (the label follows a moved room or item). On a flat's street
 * the point is as far down as the room or item is drawn (model/apartment.ts > dropFloors).
 */
function anchorFor(id: string, out: THREE.Vector3) {
  const s = useLayout.getState()
  const level = activeLevel(s)
  const drop = (what: Parameters<typeof dropFloors>[2]) => dropFloors(s.layout, level, what) * FLOOR_H
  if (id === 'ghost') {
    const { target, result } = usePlacement.getState()
    if (!target || !result) return false
    if (target.type === 'room') {
      const b = rectBounds(presetRects(target.preset, result.rot))
      out.set(result.x + b.maxX / 2, 0.8 - drop(target.preset), result.z + b.maxZ / 2)
    }
    else {
      const base = DEFAULT_Y[target.kind] ?? 0
      const ly = labelYOf(target.kind, target.extra?.len)
      out.set(result.x, (result.y != null ? result.y + ly - base : ly) - drop({ kind: target.kind, x: result.x, z: result.z }), result.z)
    }
    return true
  }
  if (id === 'waste-bins') {
    const { tag } = useBinsLive.getState()
    if (tag) out.set(tag.x, tag.y, tag.z)
    return Boolean(tag)
  }
  if (!level) return false
  if (id.startsWith('room-')) {
    const r = level.rooms.find((x) => `room-${x.id}` === id)
    if (!r || (!isOutdoor(r) && underRoof(s.layout))) return false
    const lp = labelPoint(r)
    out.set(lp.x, 0.15 - drop(r), lp.z)
    return true
  }
  const above = (it: Item) => {
    // labelY in the catalog is relative to the default height; shift it when the item is raised (e.g. on a table).
    const base = DEFAULT_Y[it.kind] ?? 0
    const ly = labelYOf(it.kind, it.len)
    out.set(it.x, (it.y != null ? it.y + ly - base : ly) - drop(it), it.z)
    return true
  }
  if (id === 'selected-item' && s.selection?.type === 'item') {
    const selId = s.selection.id
    const it = level.items.find((x) => x.id === selId)
    return it ? above(it) : false
  }
  // The house log: at the thing it is about, else in its room; who comes and goes does so at the front door
  if (id === 'log-event') {
    const x = logTag.entry
    if (!x) return false
    const it = x.item && level.items.find((i) => i.id === x.item!.id)
    if (it) return above(it)
    const r = x.room && level.rooms.find((i) => i.id === x.room!.id)
    if (r) {
      const lp = labelPoint(r)
      out.set(lp.x, 1.3 - drop(r), lp.z)
      return true
    }
    const door = x.kind === 'people' ? wayIn(level) : null
    if (door) out.set(door.x, 2.5, door.z)
    return Boolean(door)
  }
  return false
}

const doors = new WeakMap<Level, Item | null>()
/** The front door of a floor, looked for once */
function wayIn(level: Level) {
  let door = doors.get(level)
  if (door === undefined) doors.set(level, (door = frontDoor(level.items, level.rooms, isApartment(useLayout.getState().layout))?.door ?? null))
  return door
}

const within = (p: number, a: number, b: number) => Math.max(a, Math.min(Math.max(a, b), p))

/**
 * The grip of the selected item (ui/GripBar.tsx) hangs below the item as it is seen, where the hand that moves it does not cover
 * it, and always within reach: in the part of the screen the panels leave free. Null while the item is out of the picture.
 */
function gripAt(camera: THREE.Camera, size: { width: number; height: number }, el: HTMLElement, v: THREE.Vector3) {
  const s = useLayout.getState()
  const level = activeLevel(s)
  const id = s.selection?.type === 'item' ? s.selection.id : null
  const it = level?.items.find((x) => x.id === id)
  if (!it) return null
  const y = (isWallMounted(it.kind, it.variant, it.mount) ? wallSpan(it)[0] : (it.y ?? 0)) - dropFloors(s.layout, level, it) * FLOOR_H
  let [left, right, low] = [Infinity, -Infinity, -Infinity]
  for (const b of footprints(it))
    for (const x of [b.minX, b.maxX])
      for (const z of [b.minZ, b.maxZ]) {
        v.set(x, y, z).project(camera)
        if (v.z > 1) return null
        const px = (v.x * 0.5 + 0.5) * size.width
        left = Math.min(left, px)
        right = Math.max(right, px)
        low = Math.max(low, (-v.y * 0.5 + 0.5) * size.height)
      }
  if (right < 0 || left > size.width || low < 0 || low > size.height * 1.15) return null
  const { w, h } = labelSize(el)
  const free = cameraApi.free()
  const y1 = within(low + 10 + h / 2, free.top + h / 2, free.bottom - h / 2)
  return { x: within((left + right) / 2, (y1 - h / 2 < free.tools.bottom + 6 ? free.tools.right : free.left) + w / 2 + 6, free.right - w / 2), y: y1 }
}

/** How far from the middle of a room its name and its grip reach on the screen (px, half the size and half a button) */
const AROUND = { x: 108, y: 78 }
/** And how far beside its wall a button stands (px) */
const BESIDE = 30

/**
 * The buttons at the sides of the selected room (ui/GripBar.tsx > EdgeGrip), id edge-<part>-<side>: each a little outside its wall, so
 * the room stays in sight, and clear of the grip in the middle, so a small room can be worked on too. Null where it does not fit.
 */
function edgeAt(camera: THREE.Camera, size: { width: number; height: number }, id: string, el: HTMLElement, v: THREE.Vector3) {
  const s = useLayout.getState()
  const level = activeLevel(s)
  const room = s.selection?.type === 'room' ? level?.rooms.find((r) => r.id === s.selection!.id) : undefined
  const [, n, side] = /^edge-(-?\d+)-(.+)$/.exec(id) ?? []
  const r = Number(n) < 0 ? room : room?.parts?.[Number(n)]
  if (!room || !r) return null
  const y = -dropFloors(s.layout, level, room) * FLOOR_H
  const at = (x: number, z: number) => {
    v.set(x, y, z).project(camera)
    return v.z > 1 ? null : { x: (v.x * 0.5 + 0.5) * size.width, y: (-v.y * 0.5 + 0.5) * size.height }
  }
  const c = at(r.x + r.w / 2, r.z + r.d / 2)
  const m = at(side === 'left' ? r.x : side === 'right' ? r.x + r.w : r.x + r.w / 2, side === 'back' ? r.z : side === 'front' ? r.z + r.d : r.z + r.d / 2)
  if (!c || !m) return null
  const far = Math.hypot(m.x - c.x, m.y - c.y) || 1
  const [dx, dy] = [(m.x - c.x) / far, (m.y - c.y) / far]
  const d = Math.max(far + BESIDE, Math.min(AROUND.x / Math.max(1e-3, Math.abs(dx)), AROUND.y / Math.max(1e-3, Math.abs(dy))))
  const turn = `${Math.round((Math.atan2(dy, dx) * 180) / Math.PI)}deg`
  if (el.dataset.turn !== turn) {
    el.dataset.turn = turn
    el.style.setProperty('--turn', turn)
  }
  const p = { x: c.x + dx * d, y: c.y + dy * d }
  const free = cameraApi.free()
  // A little outside the free part of the screen it comes in, as long as it does not meet the grip
  const q = { x: within(p.x, free.left + 22, free.right - 22), y: within(p.y, free.top + 22, free.bottom - 22) }
  const grip = Math.abs(q.x - c.x) < AROUND.x - 2 && Math.abs(q.y - c.y) < AROUND.y - 2
  const tools = q.x < free.tools.right + 26 && q.y < free.tools.bottom + 26
  return grip || tools || Math.hypot(p.x - q.x, p.y - q.y) > 60 ? null : q
}

interface Tag {
  el: HTMLElement
  x: number
  y: number
  w: number
  h: number
  rank: number
}

const areas = new WeakMap<Room, number>()
/** Which room's name stays when two lie on top of each other: the selected room's, else the larger room's */
function rankOf(id: string) {
  const s = useLayout.getState()
  const room = activeLevel(s)?.rooms.find((r) => `room-${r.id}` === id)
  if (!room) return 0
  if (s.selection?.type === 'room' && s.selection.id === room.id) return Number.POSITIVE_INFINITY
  let a = areas.get(room)
  if (a === undefined) areas.set(room, (a = roomArea(room)))
  return a
}

/**
 * Room names never lie on top of each other: the lower ranked one fades out until there is room again (a little more than it needs, so it does not flicker at the edge).
 * What happens or has to be done (first) comes before every name.
 */
function settle(tags: Tag[], first: Tag[]) {
  tags.sort((a, b) => b.rank - a.rank)
  const kept = [...first]
  for (const tag of tags) {
    const under = tag.el.dataset.under === '1'
    const m = under ? 8 : 1
    const hide = kept.some((k) => Math.abs(k.x - tag.x) < (k.w + tag.w) / 2 + m && Math.abs(k.y - tag.y) < (k.h + tag.h) / 2 + m)
    if (!hide) kept.push(tag)
    if (hide === under) continue
    tag.el.dataset.under = hide ? '1' : '0'
    tag.el.style.opacity = hide ? '0' : ''
  }
}

const [here, there] = [new THREE.Vector3(), new THREE.Vector3()]
/** Turns the arrows that move what is selected to where a step goes in the picture (ui/NudgePad.tsx) */
function turnPad(el: HTMLElement, camera: THREE.Camera, size: { width: number; height: number }) {
  const s = useLayout.getState()
  const level = activeLevel(s)
  const { type, id } = s.selection ?? { type: null, id: null }
  const item = type === 'item' ? level?.items.find((i) => i.id === id) : undefined
  const room = type === 'room' ? level?.rooms.find((r) => r.id === id) : undefined
  if (!item && !room) return
  const at = item ?? labelPoint(room!)
  const wall = item && isWallMounted(item.kind, item.variant, item.mount)
  const y = -dropFloors(s.layout, level, (item ?? room)!) * FLOOR_H
  // Angle on the screen of a step along (x, z)
  const angle = (x: number, z: number) => {
    here.set(at.x, y, at.z).project(camera)
    there.set(at.x + x * 0.3, y, at.z + z * 0.3).project(camera)
    return Math.round((Math.atan2(-(there.y - here.y) * size.height, (there.x - here.x) * size.width) * 180) / Math.PI)
  }
  const across = wall ? angle(Math.cos(item.rot), -Math.sin(item.rot)) : angle(1, 0)
  // On a wall the other two go up and down
  const along = wall ? 90 : angle(0, 1)
  const key = `${across} ${along}`
  if (el.dataset.turn === key) return
  el.dataset.turn = key
  el.style.setProperty('--across', `${across}deg`)
  el.style.setProperty('--along', `${along}deg`)
}

/** Leaves unchanged labels alone: needless style writes strain the browser */
function put(el: HTMLElement, at: { x: number; y: number } | null, off = !at) {
  if (at) {
    const tf = `translate3d(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px, 0) translate(-50%, -50%)`
    if (el.dataset.tf !== tf) {
      el.dataset.tf = tf
      el.style.transform = tf
    }
  }
  const vis = off ? 'hidden' : 'visible'
  if (el.style.visibility !== vis) el.style.visibility = vis
}

export function LabelProjector() {
  const v = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera, size }) => {
    const tags: Tag[] = []
    const first: Tag[] = []
    /** Buttons at the sides of a room that are placed already: no two lie on each other */
    const sides: { x: number; y: number }[] = []
    let bins: Tag | null = null
    let log: Tag | null = null
    for (const [id, el] of labelEntries()) {
      if (id === 'selected-grip') {
        const at = gripAt(camera, size, el, v)
        put(el, at)
        // Names make way for it
        const { w, h } = labelSize(el)
        if (at && w) first.push({ el, ...at, w, h, rank: 0 })
        continue
      }
      if (id.startsWith('edge-')) {
        const at = edgeAt(camera, size, id, el, v)
        const clear = at && sides.every((q) => Math.hypot(q.x - at.x, q.y - at.y) > 46)
        put(el, clear ? at : null)
        const { w, h } = labelSize(el)
        if (!clear || !w) continue
        sides.push(at)
        first.push({ el, ...at, w, h, rank: 0 })
        continue
      }
      if (!anchorFor(id, v)) {
        if (el.style.visibility !== 'hidden') el.style.visibility = 'hidden'
        continue
      }
      v.project(camera)
      const off = v.z > 1 || Math.abs(v.x) > 1.15 || Math.abs(v.y) > 1.15
      const x = (v.x * 0.5 + 0.5) * size.width
      const y = (-v.y * 0.5 + 0.5) * size.height
      put(el, { x, y }, off)
      if (off) continue
      if (id.startsWith('room-')) tags.push({ el, x, y, ...labelSize(el), rank: rankOf(id) + (el.dataset.first ? 1e6 : 0) })
      // What just happens in the house log, and the bins that have to be put out
      else if (id === 'log-event') first.push((log = { el, x, y, ...labelSize(el), rank: 0 }))
      else if (id === 'waste-bins') first.push((bins = { el, x, y, ...labelSize(el), rank: 0 }))
    }
    settle(tags, first)
    if (pad) turnPad(pad, camera, size)
    // The names of people and pets are part of the picture below. The lower half of the label of the bins is empty (PinLayer.tsx > BinsTag)
    keepClear(bins && { x: bins.x, bottom: bins.y, w: bins.w, h: bins.h / 2 }, log && { x: log.x, bottom: log.y + log.h / 2, w: log.w, h: log.h }, size)
  })
  return null
}
