import * as THREE from 'three'

/*
 * Name tags above the people and pets (scene/People.tsx, scene/Pets.tsx): a small dark pill with the name in white, drawn
 * on a canvas and cached per name. Sprites without size attenuation, scaled every frame to a fixed share of the screen
 * height (like the pets' speech bubbles), so the name stays readable at any zoom.
 */

const cache = new Map<string, { tex: THREE.CanvasTexture; aspect: number }>()
const FONT = `700 34px "Plus Jakarta Sans Variable", "Plus Jakarta Sans", system-ui, sans-serif`

/** Texture of the tag and its width / height */
export function nameTagTexture(name: string) {
  let hit = cache.get(name)
  if (hit) return hit
  const H = 64
  const cv = document.createElement('canvas')
  const g = cv.getContext('2d')!
  g.font = FONT
  const text = name.length > 24 ? `${name.slice(0, 23)}…` : name
  const W = Math.ceil(Math.min(512, g.measureText(text).width + 40))
  cv.width = W
  cv.height = H
  g.font = FONT
  g.fillStyle = 'rgba(27, 32, 66, 0.82)'
  g.beginPath()
  g.roundRect(2, 6, W - 4, H - 12, (H - 12) / 2)
  g.fill()
  g.fillStyle = '#ffffff'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, W / 2, H / 2 + 1)
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  hit = { tex, aspect: W / H }
  cache.set(name, hit)
  return hit
}

/** A sprite material for a tag: always on top, no depth, not tone mapped */
export const nameTagMaterial = () => new THREE.SpriteMaterial({ transparent: true, depthWrite: false, depthTest: false, toneMapped: false, sizeAttenuation: false })

/**
 * Shows `name` on the sprite at (x, y, z), or hides it when name is empty. The tag is about 3% of the screen height (smaller
 * on narrow screens), the same at any field of view.
 */
export function placeNameTag(sprite: THREE.Sprite, mat: THREE.SpriteMaterial, name: string, x: number, y: number, z: number, camera: THREE.Camera, size: { width: number; height: number }) {
  sprite.visible = Boolean(name)
  if (!name) return
  const tag = nameTagTexture(name)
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
