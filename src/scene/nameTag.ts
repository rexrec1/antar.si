import * as THREE from 'three'
import { kick } from './frame'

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
  const g = cv.getContext('2d')!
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
  const tex = new THREE.CanvasTexture(cv)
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

/**
 * Shows `name` on the sprite at (x, y, z), or hides it when name is empty. The tag is about 3% of the screen height (smaller
 * on narrow screens), the same at any field of view.
 */
export function placeNameTag(sprite: THREE.Sprite, mat: THREE.SpriteMaterial, name: string, x: number, y: number, z: number, camera: THREE.Camera, size: { width: number; height: number }, photo?: string | null) {
  sprite.visible = Boolean(name)
  if (!name) return
  const tag = nameTagTexture(name, photo)
  if (mat.map !== tag.tex) {
    mat.map = tag.tex
    mat.needsUpdate = true
  }
  sprite.position.set(x, y, z)
  const fov = (camera as THREE.PerspectiveCamera).fov ?? 50
  const narrow = Math.min(1, (size.width / Math.max(1, size.height)) * 1.1)
  const k = 2 * Math.tan((fov * Math.PI) / 360) * 0.03 * narrow
  sprite.scale.set(k * tag.aspect, k, 1)
}
