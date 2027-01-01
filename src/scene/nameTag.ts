import * as THREE from 'three'
import { kick } from './frame'
import { KEPT } from './graphicsLoss'
import { sendNext } from './sendFirst'

/*
 * Name tags above the people and pets (scene/People.tsx, scene/Pets.tsx): a small dark pill with the name in white, for
 * Home Assistant's people with their photo in front, drawn on a canvas and cached per name and photo. Sprites without size attenuation, scaled every frame to a fixed share of the screen
 * height (like the pets' speech bubbles), so the name stays readable at any zoom.
 */

const cache = new Map<string, { tex: THREE.CanvasTexture; aspect: number }>()
const FONT = `700 34px "Plus Jakarta Sans Variable", "Plus Jakarta Sans", system-ui, sans-serif`
const H = 64

function draw(name: string, photo: HTMLImageElement | null) {
  const cv = document.createElement('canvas')
  const g = cv.getContext('2d', KEPT)!
  g.font = FONT
  const text = name.length > 24 ? `${name.slice(0, 23)}…` : name
  // The photo's circle at the start of the pill
  const lead = photo ? 48 : 0
  const W = Math.ceil(Math.min(512, g.measureText(text).width + 40 + lead))
  cv.width = W
  cv.height = H
  g.font = FONT
  g.fillStyle = 'rgba(20, 24, 34, 0.86)'
  g.beginPath()
  g.roundRect(2, 6, W - 4, H - 12, (H - 12) / 2)
  g.fill()
  if (photo) {
    const r = 22
    const cx = 6 + r + 2
    // The middle square of the photo, cut to a circle
    const side = Math.min(photo.naturalWidth, photo.naturalHeight)
    g.save()
    g.beginPath()
    g.arc(cx, H / 2, r, 0, Math.PI * 2)
    g.clip()
    g.drawImage(photo, (photo.naturalWidth - side) / 2, (photo.naturalHeight - side) / 2, side, side, cx - r, H / 2 - r, r * 2, r * 2)
    g.restore()
  }
  g.fillStyle = '#ffffff'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, (W + lead) / 2, H / 2 + 1)
  const tex = sendNext(new THREE.CanvasTexture(cv))
  tex.colorSpace = THREE.SRGBColorSpace
  return { tex, aspect: W / H }
}

/** Texture of the tag and its width / height. The photo joins it once loaded; a server that does not allow it stays without. */
export function nameTagTexture(name: string, photo?: string | null) {
  const key = photo ? `${name}\u0001${photo}` : name
  let hit = cache.get(key)
  if (hit) return hit
  hit = draw(name, null)
  cache.set(key, hit)
  if (photo) {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      const old = cache.get(key)
      cache.set(key, draw(name, img))
      old?.tex.dispose()
      kick()
    }
    img.src = photo
  }
  return hit
}

/** A sprite material for a tag: always on top, no depth, not tone mapped */
export const nameTagMaterial = () => new THREE.SpriteMaterial({ transparent: true, depthWrite: false, depthTest: false, toneMapped: false, sizeAttenuation: false })

/** A tag on the screen, in shares of the screen's height: the middle of its lower edge, its size, how far it has to move up and how far it has */
interface Box {
  x: number
  y: number
  w: number
  h: number
  up: number
  lift: number
  at: number
  /** Behind the tag of the house log */
  under: boolean
}
const boxes = new Map<THREE.Sprite, Box>()
/** Height of the pill in its picture (draw: 52 of 64) and a small gap */
const STEP = 0.86
const v = new THREE.Vector3()

interface Place {
  x: number
  y: number
  w: number
  h: number
}
/** A tag of the label layer (LabelProjector.tsx): the middle of its lower edge and its size on the screen (px) */
export interface Label {
  x: number
  bottom: number
  w: number
  h: number
}
/*
 * The label layer lies over the picture and would cover a name. The names go above the tag of the bins; the one of the house
 * log can have a picture in it and is too high for that: names behind it are not shown.
 */
let above: Place | null = null
let front: Place | null = null
const placeOf = (tag: Label | null, width: number, height: number): Place | null => tag && { x: (tag.x - width / 2) / height, y: 0.5 - tag.bottom / height, w: tag.w / height, h: tag.h / height }
const differ = (a: Place | null, b: Place | null, by: number) => !a !== !b || Boolean(a && b && (Math.hypot(a.x - b.x, a.y - b.y) > by || Math.abs(a.h - b.h) > by))

/** What the names have to go above, and what they make way for (null: nothing) */
export function keepClear(bins: Label | null, log: Label | null, size: { width: number; height: number }) {
  const [a, f] = [placeOf(bins, size.width, size.height), placeOf(log, size.width, size.height)]
  const again = differ(above, a, 0.5 / size.height) || differ(front, f, 0.5 / size.height)
  above = a
  front = f
  // One more picture, in which the names have moved
  if (again) kick()
}

/** How far a tag moves up so that it does not lie on another one (two people on a sofa): the lower of two keeps its place, the other one goes above it */
function clearance(sprite: THREE.Sprite, me: Box) {
  let up = 0
  for (let n = 0; n < 6; n++) {
    let moved = false
    if (above && Math.abs(above.x - me.x) < (above.w + me.w) / 2 && me.y + up < above.y + above.h - 1e-6 && me.y + up + me.h * STEP > above.y) {
      up = above.y + above.h - me.y
      moved = true
    }
    let after = false
    for (const [other, o] of boxes) {
      if (other === sprite) {
        after = true
        continue
      }
      if (!other.visible || !other.parent || o.y > me.y || (o.y === me.y && after)) continue
      const step = Math.min(o.h, me.h) * STEP
      if (Math.abs(o.x - me.x) >= (o.w + me.w) / 2 || Math.abs(o.y + o.up - me.y - up) >= step - 1e-6) continue
      up = o.y + o.up + step - me.y
      moved = true
    }
    if (!moved) break
  }
  return up
}

/** The tags as they stand on the screen (tests) */
export const nameTagBoxes = () =>
  [...boxes].filter(([s]) => s.visible && s.parent).map(([, b]) => ({ x: b.x, y: b.y + b.lift, w: b.w, h: b.h * STEP }))

/**
 * Shows `name` on the sprite at (x, y, z), or hides it when name is empty. The tag is about 3% of the screen height (smaller
 * on narrow screens), the same at any field of view, and moves up when it would lie on another one; returns by how much, in
 * its own height.
 */
export function placeNameTag(sprite: THREE.Sprite, mat: THREE.SpriteMaterial, name: string, x: number, y: number, z: number, camera: THREE.Camera, size: { width: number; height: number }, photo?: string | null) {
  sprite.visible = Boolean(name)
  if (!name) return 0
  const tag = nameTagTexture(name, photo)
  if (mat.map !== tag.tex) {
    mat.map = tag.tex
    mat.needsUpdate = true
  }
  sprite.position.set(x, y, z)
  const fov = (camera as THREE.PerspectiveCamera).fov ?? 50
  const narrow = Math.min(1, (size.width / Math.max(1, size.height)) * 1.1)
  const share = 0.03 * narrow
  const k = 2 * Math.tan((fov * Math.PI) / 360) * share
  sprite.scale.set(k * tag.aspect, k, 1)
  v.set(x, y, z).project(camera)
  if (Math.abs(v.z) > 1) {
    // Behind the eye (walk): it does not get in the way of the others
    boxes.delete(sprite)
    return 0
  }
  const now = performance.now()
  let b = boxes.get(sprite)
  const fresh = !b || now - b.at > 1000
  if (!b) boxes.set(sprite, (b = { x: 0, y: 0, w: 0, h: 0, up: 0, lift: 0, at: 0, under: false }))
  b.x = ((v.x / 2) * size.width) / Math.max(1, size.height)
  b.y = v.y / 2
  b.w = share * tag.aspect
  b.h = share
  // It needs a little more room to come back than it has to have, so it does not flicker at the edge
  const m = b.under ? 8 / size.height : 0
  b.under = Boolean(front && Math.abs(front.x - b.x) < (front.w + b.w) / 2 + m && b.y < front.y + front.h + m && b.y + b.h * STEP > front.y - m)
  if (b.under) {
    sprite.visible = false
    return 0
  }
  b.up = clearance(sprite, b)
  // It slides, also when the camera turns and another one comes in front
  const d = b.up - b.lift
  b.lift = fresh || Math.abs(d) < 0.0004 ? b.up : b.lift + d * (1 - Math.exp((b.at - now) / 90))
  b.at = now
  if (b.lift !== b.up) kick()
  sprite.center.set(0.5, -b.lift / share)
  return b.lift / share
}
