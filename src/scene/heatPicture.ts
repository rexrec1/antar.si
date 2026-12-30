import * as THREE from 'three'
import { rectsOf } from '@/model/geometry'
import type { Room } from '@/model/types'
import { hsHeat } from './roomLights'

/*
 * The colors of the heat map (model/heat.ts) as a small picture of the open floor from above: every room in the color of its
 * value. The materials look their color up in it (roomLights.ts > FRAG_HEAT) and show a room with all that stands in it as
 * if it were made of clay in that color; what is outside of the rooms turns gray. Drawn again only when a color changes.
 */

/** Pixels per meter: rooms lie on a grid of 5 cm, so their edges fall between two pixels */
const PX = 20
const MAX_PX = 1600

let tex: THREE.DataTexture | null = null
let shown = ''

/** Colors of the rooms (#rrggbb) */
export function drawHeat(rooms: { room: Room; color: string }[]) {
  const key = JSON.stringify(rooms.map(({ room, color }) => [rectsOf(room), color]))
  if (key === shown) return false
  shown = key
  const rects = rooms.flatMap(({ room, color }) => rectsOf(room).map((r) => ({ r, color })))
  if (!rects.length) return false
  const x0 = Math.min(...rects.map(({ r }) => r.x))
  const z0 = Math.min(...rects.map(({ r }) => r.z))
  const w = Math.max(...rects.map(({ r }) => r.x + r.w)) - x0
  const d = Math.max(...rects.map(({ r }) => r.z + r.d)) - z0
  const px = Math.min(PX, MAX_PX / Math.max(w, d))
  // One empty pixel all around: beyond the picture its edge goes on
  const nx = Math.ceil(w * px) + 2
  const nz = Math.ceil(d * px) + 2
  const data = new Uint8Array(nx * nz * 4)
  for (const { r, color } of rects) {
    const c = [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16))
    const [i0, i1] = [Math.round((r.x - x0) * px) + 1, Math.round((r.x + r.w - x0) * px) + 1]
    const [j0, j1] = [Math.round((r.z - z0) * px) + 1, Math.round((r.z + r.d - z0) * px) + 1]
    for (let j = j0; j < j1; j++)
      for (let i = i0; i < i1; i++) {
        const o = (j * nx + i) * 4
        data[o] = c[0]
        data[o + 1] = c[1]
        data[o + 2] = c[2]
        data[o + 3] = 255
      }
  }
  tex?.dispose()
  tex = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  hsHeat.hsHeatMap.value = tex
  hsHeat.hsHeatBox.value.set(x0 - 1 / px, z0 - 1 / px, px / nx, px / nz)
  return true
}
