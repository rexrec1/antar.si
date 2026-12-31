import { useThree, type RootState } from '@react-three/fiber'
import { useLayoutEffect, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import { Batch, BATCH_LAYER, BatchCtx } from './kit/batch'
import { surfacePixel } from './kit/surface'
import { fitNear } from './nearPlane'
import { sendAll } from './sendFirst'

/** The batch of the main scene (tests and performance: window.__homescape.perf) */
export const batchRef: { batch: Batch | null } = { batch: null }

function attach(get: () => RootState, batch: Batch) {
  const { scene, raycaster } = get()
  // Rays (clicks, hover) reach the original meshes, which the camera leaves to the batch
  raycaster.layers.enable(BATCH_LAYER)
  scene.add(batch.root)
  // three calls this in every render, after the world matrices are updated and before it collects what to draw
  const before = scene.onBeforeRender
  scene.onBeforeRender = (gl, _scene, camera) => {
    const s = get()
    sendAll(gl)
    surfacePixel.value = 1 / Math.max(1, gl.getRenderTarget()?.height ?? gl.domElement.height)
    // The picture of the home, not one a camera in it sees
    if (camera === s.camera && camera instanceof THREE.PerspectiveCamera) fitNear(camera, (s.controls as { distance?: number } | null)?.distance ?? 0)
    batch.update()
  }
  batchRef.batch = batch
  return () => {
    scene.onBeforeRender = before
    scene.remove(batch.root)
    batchRef.batch = null
    batch.dispose()
  }
}

/** Draws the kit's plain boxes, cylinders and spheres below it in a few instanced meshes (kit/batch.ts). */
export function BatchLayer({ children }: { children: ReactNode }) {
  const get = useThree((s) => s.get)
  const [batch] = useState(() => new Batch())
  useLayoutEffect(() => attach(get, batch), [get, batch])
  return <BatchCtx.Provider value={batch}>{children}</BatchCtx.Provider>
}
