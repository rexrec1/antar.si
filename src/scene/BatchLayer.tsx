import { useThree } from '@react-three/fiber'
import { useLayoutEffect, useState, type ReactNode } from 'react'
import type * as THREE from 'three'
import { Batch, BATCH_LAYER, BatchCtx } from './kit/batch'

/** The batch of the main scene (tests and performance: window.__homescape.perf) */
export const batchRef: { batch: Batch | null } = { batch: null }

function attach(scene: THREE.Scene, raycaster: THREE.Raycaster, batch: Batch) {
  // Rays (clicks, hover) reach the original meshes, which the camera leaves to the batch
  raycaster.layers.enable(BATCH_LAYER)
  scene.add(batch.root)
  // three calls this in every render, after the world matrices are updated and before it collects what to draw
  const before = scene.onBeforeRender
  scene.onBeforeRender = batch.update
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
  const scene = useThree((s) => s.scene)
  const raycaster = useThree((s) => s.raycaster)
  const [batch] = useState(() => new Batch())
  useLayoutEffect(() => attach(scene, raycaster, batch), [scene, raycaster, batch])
  return <BatchCtx.Provider value={batch}>{children}</BatchCtx.Provider>
}
