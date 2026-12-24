import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { isOutdoor, rectsOf, WALL_H } from '@/model/geometry'
import { activeLevel, useLayout } from '@/model/layoutStore'
import type { ItemKind } from '@/model/types'
import { useView } from './camera'
import { feedCount, makeWhole, nextFeed, onFeeds } from './cameraFeed'
import { floorY } from './floors'
import { quickObjects } from './hoverTargets'

/*
 * Draws the 3D home as a camera in it sees it, into the canvases the UI registered (scene/cameraFeed.ts): the live picture
 * of the demo, of the sample home and of cameras that are not connected yet. Each picture is drawn with the main renderer
 * just before the frame itself (which then draws over it) and copied to the canvas, so it has the same light, shadows and
 * colors. Walls, doors and the roof that are cut or lifted for the bird's eye view are whole in it, and the rooms have
 * ceilings. One feed per picture, each in turn; nothing runs while no feed is open.
 */

/** Pictures per second, shared by all open feeds */
const FPS = 12
const FPS_LITE = 5

/** Lens of each camera model: where it is in the item's own frame, how far it looks down (rad) and its vertical angle (degrees) */
interface Lens {
  at: [number, number, number]
  tilt: number
  fov: number
}
const LENS: Partial<Record<ItemKind, Lens>> = {
  camera: { at: [0, 2.24, 0.2], tilt: 0.4, fov: 66 },
  deskCamera: { at: [0, 0.095, 0.07], tilt: 0.08, fov: 62 },
  doorbell: { at: [0, 1.42, 0.06], tilt: 0.06, fov: 78 },
  floodlight: { at: [0, 2.36, 0.12], tilt: 0.42, fov: 68 },
}
const OTHER: Lens = { at: [0, 1.4, 0.35], tilt: 0.12, fov: 64 }

const ceilingMat = new THREE.MeshStandardMaterial({ color: '#f4f4f2', roughness: 0.95 })
const eye = new THREE.PerspectiveCamera(64, 16 / 9, 0.04, 300)
const _p = new THREE.Vector3()
const _q = new THREE.Quaternion()
const _tilt = new THREE.Quaternion()
const _size = new THREE.Vector2()
/** three cameras look along -z, the items face +z */
const TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI)
const X = new THREE.Vector3(1, 0, 0)

/** Puts the eye where the item's lens is; false when the item is not in the scene (another floor) */
function aim(itemId: string, kind: ItemKind | undefined) {
  const g = quickObjects.get(itemId)
  if (!g?.parent) return false
  const lens = (kind && LENS[kind]) ?? OTHER
  g.updateWorldMatrix(true, false)
  eye.position.set(...lens.at).applyMatrix4(g.matrixWorld)
  g.getWorldQuaternion(_q)
  eye.quaternion.copy(_q).multiply(TURN).multiply(_tilt.setFromAxisAngle(X, -lens.tilt))
  eye.fov = lens.fov
  return true
}

/** The whole home from above and in front, slowly circling (a camera that has no place in the plan) */
function overview(bounds: { x: number; z: number; r: number }, time: number) {
  const a = 0.7 + Math.sin(time * 0.05) * 0.5
  const d = bounds.r * 1.5 + 6
  eye.position.set(bounds.x + Math.sin(a) * d, d * 0.55, bounds.z + Math.cos(a) * d)
  eye.lookAt(_p.set(bounds.x, 0.5, bounds.z))
  eye.fov = 42
}

export function CameraFeeds() {
  const get = useThree((s) => s.get)
  const invalidate = useThree((s) => s.invalidate)
  const lite = useView((s) => s.lite)
  const rooms = useLayout((s) => activeLevel(s)?.rooms)
  const levels = useLayout((s) => s.layout?.levels)
  const open = useLayout((s) => activeLevel(s))
  const last = useRef(0)
  const ceiling = useRef<THREE.Group>(null)
  const indoor = useMemo(() => (rooms ?? []).filter((r) => !isOutdoor(r)).flatMap(rectsOf), [rooms])
  // Ceilings of all floors: a camera upstairs looks from there while the ground floor is open
  const ceilings = useMemo(
    () => (open ? (levels ?? []).flatMap((l) => l.rooms.filter((r) => !isOutdoor(r)).flatMap(rectsOf).map((r) => ({ ...r, y: floorY(l, open) + WALL_H }))) : []),
    [levels, open],
  )
  const bounds = useMemo(() => {
    const rs = indoor.length ? indoor : (rooms ?? []).flatMap(rectsOf)
    if (!rs.length) return { x: 0, z: 0, r: 8 }
    const x0 = Math.min(...rs.map((r) => r.x))
    const x1 = Math.max(...rs.map((r) => r.x + r.w))
    const z0 = Math.min(...rs.map((r) => r.z))
    const z1 = Math.max(...rs.map((r) => r.z + r.d))
    return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2 }
  }, [indoor, rooms])

  // Frames are requested only while a feed is open
  useEffect(() => {
    let timer = 0
    const sync = () => {
      window.clearInterval(timer)
      timer = feedCount() ? window.setInterval(() => !document.hidden && invalidate(), 1000 / (lite ? FPS_LITE : FPS)) : 0
    }
    sync()
    const off = onFeeds(sync)
    return () => {
      off()
      window.clearInterval(timer)
    }
  }, [invalidate, lite])

  useFrame(({ clock }) => {
    if (!feedCount()) return
    const now = performance.now()
    if (now - last.current < 1000 / (lite ? FPS_LITE : FPS) - 4) return
    last.current = now
    const feed = nextFeed()
    if (!feed) return
    const { gl, scene } = get()
    const { canvas } = feed
    const out = canvas.getContext('2d')
    if (!out) return
    const kind = feed.itemId ? useLayout.getState().layout?.levels.flatMap((l) => l.items).find((i) => i.id === feed.itemId)?.kind : undefined
    if (feed.itemId) {
      if (!aim(feed.itemId, kind)) return feed.onFrame?.(false)
    } else overview(bounds, clock.elapsedTime)
    // The picture is drawn into a corner of the main canvas: never larger than it
    const k = Math.min(1, gl.domElement.width / canvas.width, gl.domElement.height / canvas.height)
    const w = Math.max(2, Math.floor(canvas.width * k))
    const h = Math.max(2, Math.floor(canvas.height * k))
    eye.aspect = canvas.width / canvas.height
    eye.updateProjectionMatrix()
    eye.updateMatrixWorld()
    const ratio = gl.getPixelRatio()
    const undo = makeWhole()
    const roomTop = ceiling.current
    if (roomTop) roomTop.visible = Boolean(feed.itemId)
    gl.setViewport(0, 0, w / ratio, h / ratio)
    gl.setScissor(0, 0, w / ratio, h / ratio)
    gl.setScissorTest(true)
    gl.render(scene, eye)
    out.drawImage(gl.domElement, 0, gl.domElement.height - h, w, h, 0, 0, canvas.width, canvas.height)
    gl.getSize(_size)
    gl.setScissorTest(false)
    gl.setViewport(0, 0, _size.x, _size.y)
    gl.setScissor(0, 0, _size.x, _size.y)
    if (roomTop) roomTop.visible = false
    undo()
    feed.onFrame?.(true)
  })

  return (
    <group ref={ceiling} visible={false}>
      {ceilings.map((r, i) => (
        <mesh key={i} position={[r.x + r.w / 2, r.y, r.z + r.d / 2]} rotation-x={Math.PI / 2} material={ceilingMat} raycast={() => null}>
          <planeGeometry args={[r.w, r.d]} />
        </mesh>
      ))}
    </group>
  )
}
