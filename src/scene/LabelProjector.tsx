import { useFrame } from '@react-three/fiber'
import { useMemo } from 'react'
import * as THREE from 'three'
import { labelYOf } from '@/model/catalog'
import { frontDoor, isOutdoor, labelPoint, rectBounds, roomArea } from '@/model/geometry'
import { activeLevel, FLOOR_H, useLayout } from '@/model/layoutStore'
import { dropFloors, isApartment } from '@/model/apartment'
import { presetRects, usePlacement } from '@/model/placement'
import type { Item, Layout, Level, Room } from '@/model/types'
import { logTag } from '@/ui/useLogView'
import { useBinsLive } from './binsLive'
import { useView } from './camera'
import { houseClosed } from './enterRoom'
import { DEFAULT_Y } from './kit/registry'
import { labelEntries, labelSize } from './labels'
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

export function LabelProjector() {
  const v = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera, size }) => {
    const tags: Tag[] = []
    const first: Tag[] = []
    let bins: Tag | null = null
    let log: Tag | null = null
    for (const [id, el] of labelEntries()) {
      if (!anchorFor(id, v)) {
        if (el.style.visibility !== 'hidden') el.style.visibility = 'hidden'
        continue
      }
      v.project(camera)
      const off = v.z > 1 || Math.abs(v.x) > 1.15 || Math.abs(v.y) > 1.15
      const x = (v.x * 0.5 + 0.5) * size.width
      const y = (-v.y * 0.5 + 0.5) * size.height
      // Leave unchanged labels alone: needless style writes strain the browser.
      const tf = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`
      if (el.dataset.tf !== tf) {
        el.dataset.tf = tf
        el.style.transform = tf
      }
      const vis = off ? 'hidden' : 'visible'
      if (el.style.visibility !== vis) el.style.visibility = vis
      if (off) continue
      if (id.startsWith('room-')) tags.push({ el, x, y, ...labelSize(el), rank: rankOf(id) + (el.dataset.first ? 1e6 : 0) })
      // What just happens in the house log, and the bins that have to be put out
      else if (id === 'log-event') first.push((log = { el, x, y, ...labelSize(el), rank: 0 }))
      else if (id === 'waste-bins') first.push((bins = { el, x, y, ...labelSize(el), rank: 0 }))
    }
    settle(tags, first)
    // The names of people and pets are part of the picture below. The lower half of the label of the bins is empty (PinLayer.tsx > BinsTag)
    keepClear(bins && { x: bins.x, bottom: bins.y, w: bins.w, h: bins.h / 2 }, log && { x: log.x, bottom: log.y + log.h / 2, w: log.w, h: log.h }, size)
  })
  return null
}
