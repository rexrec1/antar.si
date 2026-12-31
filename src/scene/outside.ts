import * as THREE from 'three'
import { isOutdoor, rectsOf, WALL_H, WALL_T } from '@/model/geometry'
import type { Level } from '@/model/types'
import { hsOutside } from './roomLights'

/*
 * Snow and rain on everything under the open sky: lawns, paths, roads, trees, cars, garden furniture, the top of a fence.
 * Every standard material asks (roomLights.ts > FRAG_WEATHER) whether its point faces up and whether anything of the house
 * is above it; that comes from a small picture of the home from above: the height of the highest indoor room at every
 * point. The roofs and the ground around the lot have snow of their own (kit/surface.ts, EditLayer.tsx).
 */

/** Size of a pixel (m), larger on a very large lot; as fine as this no green line of lawn stays along the walls */
const CELL = 0.05
const MAX_PX = 1024
/** Nothing above */
const OPEN = -1000

let tex: THREE.DataTexture | null = null

/** Draws which points of the home have a room above them. floors: every drawn floor and its height over the open one */
export function drawSky(floors: { level: Level; y: number }[]) {
  const roofed = floors.flatMap(({ level, y }) => level.rooms.filter((r) => !isOutdoor(r)).flatMap(rectsOf).map((r) => ({ ...r, top: y + WALL_H + 0.05 })))
  const minX = Math.min(0, ...roofed.map((r) => r.x)) - 1
  const minZ = Math.min(0, ...roofed.map((r) => r.z)) - 1
  const w = Math.max(1, ...roofed.map((r) => r.x + r.w)) + 1 - minX
  const d = Math.max(1, ...roofed.map((r) => r.z + r.d)) + 1 - minZ
  const cell = Math.max(CELL, w / MAX_PX, d / MAX_PX)
  const [nx, nz] = [Math.ceil(w / cell), Math.ceil(d / cell)]
  const data = new Uint16Array(nx * nz).fill(THREE.DataUtils.toHalfFloat(OPEN))
  // Up to the outer face of the walls; between two pixels the snow ends at the covered one
  const e = WALL_T / 2 + cell
  for (const r of roofed.sort((a, b) => a.top - b.top)) {
    const top = THREE.DataUtils.toHalfFloat(r.top)
    const [i0, i1] = [Math.max(0, Math.ceil((r.x - e - minX) / cell - 0.5)), Math.min(nx - 1, Math.floor((r.x + r.w + e - minX) / cell - 0.5))]
    const [j0, j1] = [Math.max(0, Math.ceil((r.z - e - minZ) / cell - 0.5)), Math.min(nz - 1, Math.floor((r.z + r.d + e - minZ) / cell - 0.5))]
    for (let j = j0; j <= j1; j++) data.fill(top, j * nx + i0, j * nx + i1 + 1)
  }
  tex?.dispose()
  tex = new THREE.DataTexture(data, nx, nz, THREE.RedFormat, THREE.HalfFloatType)
  tex.magFilter = tex.minFilter = THREE.LinearFilter
  tex.needsUpdate = true
  hsOutside.hsSky.value = tex
  hsOutside.hsSkyBox.value.set(minX, minZ, 1 / (nx * cell), 1 / (nz * cell))
}

/** Snow cover, wetness and falling rain (0-1) of this frame, and how far the floors above the open one are lifted (m) */
export function setOutside(snow: number, wet: number, rain: number, rise: number) {
  hsOutside.hsSnow.value = tex ? snow : 0
  hsOutside.hsWet.value = tex ? wet : 0
  hsOutside.hsRain.value = tex ? rain : 0
  hsOutside.hsSkyRise.value = rise
}
