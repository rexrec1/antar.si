import type { RootState } from '@react-three/fiber'
import * as THREE from 'three'
import { sceneRef } from '@/scene/frame'
import { BATCH_LAYER } from '@/scene/kit/batch'

/*
 * Scene probes for the test hooks (window.__homescape.pick, itemObject): first visible hit and an item's group in the
 * scene. Tests and debugging only; the app does not use them.
 */

const scene = () => sceneRef.scene as unknown as THREE.Scene | null

function visible(o: THREE.Object3D | null) {
  for (let p = o; p; p = p.parent) if (!p.visible) return false
  return true
}
function itemOf(o: THREE.Object3D | null): string | null {
  for (let p = o; p; p = p.parent) if (typeof p.userData.itemId === 'string') return p.userData.itemId
  return null
}

/** First visible hit from (x, y, z) in direction (dx, dy, dz): height, distance, item id, color of what was hit (#rrggbb) */
export function pick(x: number, y: number, z: number, dx: number, dy: number, dz: number) {
  const s = scene()
  if (!s) return null
  const r = new THREE.Raycaster(new THREE.Vector3(x, y, z), new THREE.Vector3(dx, dy, dz).normalize())
  r.layers.enable(BATCH_LAYER)
  // Meshes only (raycasting a Sprite needs a camera)
  const meshes: THREE.Object3D[] = []
  s.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o)
  })
  // Meshes whose raycast needs a camera (fat lines) are skipped instead of throwing
  const hits: THREE.Intersection[] = []
  for (const m of meshes) {
    try {
      r.intersectObject(m, false, hits)
    } catch {
      /* needs a camera */
    }
  }
  const hit = hits.sort((a, b) => a.distance - b.distance).find((h) => visible(h.object))
  if (!hit) return null
  const m = (hit.object as THREE.Mesh).material as THREE.MeshStandardMaterial | THREE.Material[]
  return { y: hit.point.y, distance: hit.distance, itemId: itemOf(hit.object), color: !Array.isArray(m) && m.color ? `#${m.color.getHexString()}` : null }
}

/** The renderer, the camera and what else React Three Fiber knows of the main scene */
export const three = () => (scene() as unknown as { __r3f: { root: { getState: () => RootState } } } | null)?.__r3f.root.getState() ?? null

/** How far an item is drawn above the spot it stands on (m): people, sprites and lights left out */
export function heightOf(id: string) {
  let group: THREE.Object3D | null = null
  scene()?.traverse((o) => {
    if (!group && o.userData.itemId === id) group = o
  })
  if (!group) return null
  const g = group as THREE.Object3D
  g.updateWorldMatrix(true, true)
  const [all, one] = [new THREE.Box3(), new THREE.Box3()]
  g.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh || !visible(m)) return
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox()
    one.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld)
    if (Number.isFinite(one.max.y)) all.union(one)
  })
  return all.isEmpty() ? 0 : all.max.y - g.getWorldPosition(new THREE.Vector3()).y
}

type Part = { rot: [number, number, number]; visible: boolean; opacity?: number; state?: string }

/** An item's group in the scene: its uuid (changes when rebuilt), world height and size, how bright its brightest lamp is, and its named parts */
export function itemObject(id: string) {
  const s = scene()
  if (!s) return null
  let found: THREE.Object3D | null = null
  s.traverse((o) => {
    if (!found && o.userData.itemId === id) found = o
  })
  if (!found) return null
  const o = found as THREE.Object3D
  const p = o.getWorldPosition(new THREE.Vector3())
  // World size of everything drawn for the item (glow and selection aids included): for comparing lengths
  const size = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3())
  // Named parts (a clock's hands, a voice assistant's ring, a phone's body): rotation, visibility, material opacity and the
  // state the model put on them (userData.state)
  const parts: Record<string, Part> = {}
  let glow = 0
  o.traverse((c) => {
    const m = (c as THREE.Mesh).material
    const lit = m && !Array.isArray(m) && 'emissive' in m ? (m as THREE.MeshStandardMaterial) : null
    if (lit?.emissive.getHex()) glow = Math.max(glow, lit.emissiveIntensity)
    if (!c.name) return
    parts[c.name] = {
      rot: [c.rotation.x, c.rotation.y, c.rotation.z],
      visible: visible(c),
      ...(m && !Array.isArray(m) ? { opacity: m.opacity } : {}),
      ...(typeof c.userData.state === 'string' ? { state: c.userData.state } : {}),
    }
  })
  return { uuid: o.uuid, y: p.y, visible: visible(o), size: [size.x, size.y, size.z] as [number, number, number], glow, parts }
}
