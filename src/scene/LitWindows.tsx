import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { create } from 'zustand'
import { roofView } from './camera'
import { perf } from './perf'
import type { Pane } from './roomLights'

/*
 * At night the windows of the closed house tell where the light is on: seen from outside a pane glows in the color of the
 * lamps behind it (roomLights.ts > litWindows), softer behind a drawn curtain. One draw call per floor. Only from outside:
 * the panes have no back, and they fade as the house opens.
 */

/** The panes of each floor by its id (written by Scene.tsx > RoomLightSync) */
export const usePanes = create<{ of: Record<string, Pane[]> }>(() => ({ of: {} }))

/** Test hook (window.__homescape.windows) */
export const windowsDebug = () => Object.entries(usePanes.getState().of).flatMap(([level, list]) => list.map((p) => ({ id: p.id, level, light: Math.max(p.color.r, p.color.g, p.color.b) })))

const plane = new THREE.PlaneGeometry(1, 1)
{
  // Lamps hang high: a little brighter towards the top
  const y = plane.attributes.position
  plane.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: y.count }, (_, i) => Array(3).fill(y.getY(i) > 0 ? 1 : 0.68)).flat(), 3))
}
const noRay = () => null
const NONE: Pane[] = []
const m4 = new THREE.Matrix4()
const at = new THREE.Vector3()
const turn = new THREE.Quaternion()
const size = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)

export function LitWindows({ levelId }: { levelId: string }) {
  const panes = usePanes((s) => s.of[levelId]) ?? NONE
  const ref = useRef<THREE.InstancedMesh>(null)
  /** What each pane shows now: it fades when a lamp is switched */
  const now = useRef(new Map<string, THREE.Color>())
  // Laid over the room behind like a second picture on a screen: a dark room glows, a bright one does not wash out to white
  const mat = useMemo(
    () => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor, depthWrite: false, fog: false, toneMapped: false }),
    [],
  )
  // As many as there are windows: a new mesh only when one is added or taken away
  const max = Math.max(1, panes.length)
  useLayoutEffect(() => () => mat.dispose(), [mat])
  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    panes.forEach((p, i) => {
      mesh.setMatrixAt(i, m4.compose(at.set(...p.at), turn.setFromAxisAngle(UP, p.turn), size.set(p.w, p.h, 1)))
      mesh.setColorAt(i, now.current.get(p.id) ?? p.color)
    })
    mesh.count = panes.length
    mesh.instanceMatrix.needsUpdate = true
  }, [panes, max])
  useFrame((state, dt) => {
    const mesh = ref.current
    if (!mesh) return
    const shown = roofView.lid * Math.sqrt(Math.max(0, perf.skyBlend))
    mesh.visible = shown > 0.01
    if (!mesh.visible) return
    ;(mesh.material as THREE.MeshBasicMaterial).opacity = shown * 0.62
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 9)
    let moving = false
    panes.forEach((p, i) => {
      let c = now.current.get(p.id)
      if (!c) now.current.set(p.id, (c = p.color.clone()))
      if (!c.equals(p.color)) {
        c.lerp(p.color, k)
        if (Math.abs(c.r - p.color.r) + Math.abs(c.g - p.color.g) + Math.abs(c.b - p.color.b) < 0.01) c.copy(p.color)
        else moving = true
      }
      mesh.setColorAt(i, c)
    })
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    if (moving) state.invalidate()
  })
  return <instancedMesh key={max} ref={ref} args={[plane, mat, max]} visible={false} frustumCulled={false} raycast={noRay} />
}
