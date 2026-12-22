import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { HouseLook } from '@/model/types'
import { PANEL_L, PANEL_W, panelGeometry } from './kit/solar'
import type { RoofGeo } from './roof'

/*
 * Solar panels on the roof (Layout.look.solar): laid out by themselves on the faces of the roof that look at the sun, in
 * rows along the eaves and clear of ridges, edges and chimneys. On a flat roof they stand in tilted rows. The scene puts
 * them into the roof, so they lift and fade with it (Roofs.tsx).
 */

const GAP = 0.025
/** Distance to ridges, hips, valleys and eaves */
const EDGE = 0.22
/** Above the tiles, on their rails */
const RAISE = 0.09
const MAX = 48
/** Flat roof: tilt and distance of the rows, distance to the parapet */
const TILT = 0.21
const ROW = 1.5
const INSET = 0.6

/** Ways a face can fall: x and z of the direction down the slope */
const WAYS: [number, number][] = [[0, 1], [1, 0], [0, -1], [-1, 0]]

/** Direction of the south in the plan (up: compass bearing of the plan's top, -z) */
export function southOf(up = 0): [number, number] {
  const a = Math.PI - (up * Math.PI) / 180
  return [Math.sin(a), -Math.cos(a)]
}

/** Faces of the roof: cells that fall the same way and touch each other */
function faces(g: RoofGeo['grid']) {
  const { nx, nz, cell } = g
  const way = new Int8Array(nx * nz).fill(-1)
  const y = (i: number, j: number) => g.y[j * (nx + 1) + i]
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      if (!g.on[j * nx + i]) continue
      const [a, b, c, d] = [y(i, j), y(i + 1, j), y(i, j + 1), y(i + 1, j + 1)]
      if (Math.abs(a + d - b - c) > 1e-4) continue
      const gx = (b - a) / cell
      const gz = (c - a) / cell
      way[j * nx + i] = Math.abs(gx) + Math.abs(gz) < 0.05 ? -1 : Math.abs(gx) > Math.abs(gz) ? (gx < 0 ? 1 : 3) : gz < 0 ? 0 : 2
    }
  const out: { way: number; cells: Set<number> }[] = []
  const seen = new Uint8Array(nx * nz)
  for (let k = 0; k < way.length; k++) {
    if (way[k] < 0 || seen[k]) continue
    const cells = new Set<number>()
    const stack = [k]
    seen[k] = 1
    while (stack.length) {
      const c = stack.pop()!
      cells.add(c)
      const i = c % nx
      for (const n of [i > 0 ? c - 1 : -1, i < nx - 1 ? c + 1 : -1, c - nx, c + nx])
        if (n >= 0 && n < way.length && !seen[n] && way[n] === way[k]) {
          seen[n] = 1
          stack.push(n)
        }
    }
    out.push({ way: way[k], cells })
  }
  return out
}

/** Places for panels on a grid of cells, u across and s down the slope: the offset that takes the most, rows in line */
function fill(ok: (u0: number, s0: number, u1: number, s1: number) => boolean, box: [number, number, number, number], w: number, l: number, stepS: number, cell: number) {
  const [u0, s0, u1, s1] = box
  let best: [number, number][] = []
  for (let ou = 0; ou < w + GAP; ou += cell)
    for (let os = 0; os < stepS; os += cell) {
      const at: [number, number][] = []
      for (let s = s0 + os; s + l <= s1 + 1e-6; s += stepS) for (let u = u0 + ou; u + w <= u1 + 1e-6; u += w + GAP) if (ok(u, s, u + w, s + l)) at.push([u + w / 2, s + l / 2])
      if (at.length > best.length) best = at
    }
  return best
}

/** All panels of one roof as one geometry; null when none fits */
export function solarGeometry(geo: RoofGeo, solar: HouseLook['solar'], up = 0): THREE.BufferGeometry | null {
  if (!solar || solar === 'none') return null
  const south = southOf(up)
  const g = geo.grid
  const { nx, nz, cell, x0, z0 } = g
  const sun = (w: number) => WAYS[w][0] * south[0] + WAYS[w][1] * south[1]
  const free = (x: number, z: number) => geo.chimneys.every((c) => Math.abs(c.x - x) > 0.75 || Math.abs(c.z - z) > 0.9)
  const parts: THREE.BufferGeometry[] = []
  const put = (x: number, y: number, z: number, way: number, tilt: number) => {
    const [dx, dz] = WAYS[way]
    const across = new THREE.Vector3(dz, 0, -dx)
    const down = new THREE.Vector3(dx * Math.cos(tilt), -Math.sin(tilt), dz * Math.cos(tilt))
    const normal = new THREE.Vector3().crossVectors(down, across)
    const m = new THREE.Matrix4().makeBasis(across, normal, down)
    m.setPosition(x + normal.x * RAISE, y + normal.y * RAISE, z + normal.z * RAISE)
    parts.push(panelGeometry().clone().applyMatrix4(m))
  }
  if (g.flat) {
    // Tilted rows that look to the sun, across the free roof
    const way = [0, 1, 2, 3].sort((a, b) => sun(b) - sun(a))[0]
    const alongX = WAYS[way][0] === 0
    const on = (x: number, z: number) => {
      const i = Math.floor((x - x0) / cell)
      const j = Math.floor((z - z0) / cell)
      return i >= 0 && j >= 0 && i < nx && j < nz && Boolean(g.on[j * nx + i])
    }
    const ok = (u0: number, s0: number, u1: number, s1: number) => {
      const test = (u: number, s: number) => (alongX ? on(u, s) : on(s, u))
      for (const u of [u0 - INSET, (u0 + u1) / 2, u1 + INSET]) for (const s of [s0 - INSET, (s0 + s1) / 2, s1 + INSET]) if (!test(u, s)) return false
      return free(...((alongX ? [(u0 + u1) / 2, (s0 + s1) / 2] : [(s0 + s1) / 2, (u0 + u1) / 2]) as [number, number]))
    }
    const box: [number, number, number, number] = alongX ? [x0, z0, x0 + nx * cell, z0 + nz * cell] : [z0, x0, z0 + nz * cell, x0 + nx * cell]
    // Lying across: the long side along the row
    const spots = fill(ok, box, PANEL_L, PANEL_W, ROW, cell).slice(0, MAX)
    for (const [u, s] of spots) {
      const [x, z] = alongX ? [u, s] : [s, u]
      const [dx, dz] = WAYS[way]
      const across = new THREE.Vector3(dz, 0, -dx)
      const down = new THREE.Vector3(dx * Math.cos(TILT), -Math.sin(TILT), dz * Math.cos(TILT))
      const normal = new THREE.Vector3().crossVectors(down, across)
      const m = new THREE.Matrix4().makeBasis(down.clone().negate(), normal, across).setPosition(x, g.flat + 0.24, z)
      parts.push(panelGeometry().clone().applyMatrix4(m))
    }
  } else {
    const slope = Math.atan(g.pitch)
    const l = PANEL_L * Math.cos(slope)
    const all = faces(g).filter((f) => f.cells.size * cell * cell > 6)
    const lit = all.filter((f) => sun(f.way) > 0.6)
    // Without a face to the south (or with too little on it) those to the east and west take them
    const chosen = solar === 'all' ? all : lit.length ? lit : all.filter((f) => sun(f.way) > -0.6)
    for (const f of chosen.sort((a, b) => sun(b.way) - sun(a.way) || b.cells.size - a.cells.size)) {
      const alongX = WAYS[f.way][0] === 0
      let [u0, s0, u1, s1] = [Infinity, Infinity, -Infinity, -Infinity]
      for (const c of f.cells) {
        const x = x0 + (c % nx) * cell
        const z = z0 + Math.floor(c / nx) * cell
        const [u, s] = alongX ? [x, z] : [z, x]
        u0 = Math.min(u0, u)
        s0 = Math.min(s0, s)
        u1 = Math.max(u1, u + cell)
        s1 = Math.max(s1, s + cell)
      }
      const on = (u: number, s: number) => {
        const [x, z] = alongX ? [u, s] : [s, u]
        return f.cells.has(Math.floor((z - z0) / cell) * nx + Math.floor((x - x0) / cell))
      }
      const ok = (a0: number, b0: number, a1: number, b1: number) => {
        for (let a = a0 - EDGE; a <= a1 + EDGE + 1e-6; a += (a1 - a0 + 2 * EDGE) / 5) for (let b = b0 - EDGE; b <= b1 + EDGE + 1e-6; b += (b1 - b0 + 2 * EDGE) / 6) if (!on(a, b)) return false
        return free(...((alongX ? [(a0 + a1) / 2, (b0 + b1) / 2] : [(b0 + b1) / 2, (a0 + a1) / 2]) as [number, number]))
      }
      for (const [u, s] of fill(ok, [u0, s0, u1, s1], PANEL_W, l, l + GAP, cell)) {
        if (parts.length >= MAX) break
        const [x, z] = alongX ? [u, s] : [s, u]
        put(x, g.at(x, z), z, f.way, slope)
      }
    }
  }
  if (!parts.length) return null
  const out = mergeGeometries(parts)
  for (const p of parts) p.dispose()
  return out
}
