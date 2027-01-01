import type * as THREE from 'three'

/*
 * What is drawn first and what counts as lying deeper (user report with a video, December 2026: "it still flickers at the
 * trees and the pool").
 *
 * A phone may put a frame aside in the middle, to draw the rest of the page or because its memory for the frame is full, and
 * go on with it a moment later. The picture has four samples in every pixel, but put aside it keeps one depth and one color
 * for all four. What is drawn afterwards and lies flat on something drawn before, closer to it than the depth changes within
 * one pixel (8 cm for a home seen from 170 m), then wins in some of the samples and loses in the others: in that frame the
 * water of a pool is half paving, in the next one it is water again. So
 *
 * 1. what everything else stands on or in front of comes first, in this order: whatever comes later has it behind its edges;
 * 2. the ground and the floors count as lying deeper than they are, by what the depth changes within a pixel or two: nothing
 *    is hidden by that, but what lies on them wins in all four samples;
 * 3. nothing is sent to the graphics chip while a frame is drawn (scene/sendFirst.ts), which can interrupt it too.
 *
 * Test: npm run check:flicker -- torn
 */
export const ORDER = { sky: -7, ground: -6, floor: -5, early: -4, batch: -3 }

/** userData of parts that something else stands on or hangs on (the soil under a tree, a wall): drawn before the others */
export const EARLY = { early: true }

/** Counts as lying deeper than it is, by what the depth changes within so many pixels */
export function deeper<M extends THREE.Material>(m: M, pixels: number) {
  m.polygonOffset = true
  m.polygonOffsetFactor = pixels
  m.polygonOffsetUnits = pixels
  return m
}

/**
 * How deep (pixels): floors, their sides (seen edge on, single pixels of them came through the floor next to them), the
 * ground; and the other way round something that lies on a surface like a picture (a solar panel on its roof, a screen, a windshield)
 */
export const DEEPER = { floor: 1.5, side: 3.5, ground: 3.5, picture: -1.5 }
