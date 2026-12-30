import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { isOutdoor, rectsOf, WALL_H, WALL_T } from '@/model/geometry'
import type { Item, Level, Rect, RoofStyle } from '@/model/types'
import type { Strand } from './festiveLights'

/*
 * Roof. The roof of each floor covers the part of its indoor rooms (rooms, garage) that upper floors do not cover: in a two
 * storey home the upper floor's roof and the roof of the single storey garage next to it are separate. The shape is a hip
 * roof (sloped on all four sides): its height is proportional to the L∞ distance to the eaves edge (the outer edge; an
 * edge leaning against an upper floor is not an eave, the roof rises towards it). For any right-angled plan (L, T, U)
 * planar faces, valleys at inner corners and hips at outer corners come out by themselves. It is computed on a grid
 * aligned with the room edges (chessboard distance transform, heights at grid corners); faces are flat shaded. The eaves
 * overhang the wall by 40 cm, have a soffit, a fascia board and a gutter and sit on top of the walls (LIFT); ridges and
 * hips are capped. A fireplace or stove gets a chimney through the roof. Displayed by Scene > Roofs (visible from afar,
 * lifts when zooming in), which also draws the tiles or metal sheets (a shader, kit/surface.ts > roofMaterial).
 */

export const ROOF_PITCH = 0.62
export const ROOF_OVERHANG = 0.4
/** Maximum ridge height above the wall top (on a wide plan the top flattens) */
export const ROOF_MAX = 3.2

const THICK = 0.12
/**
 * The roof sits on top of the walls: the outer wall sticks out WALL_T/2 beyond the room edge; the underside of the roof is
 * raised so it clears the wall top by 1 cm at that outer face. Otherwise the 12 cm thick roof sinks into the wall and the
 * top of the wall's outer half shows as a gray strip above the roof along the eaves and at inner corners.
 */
const LIFT = THICK + ROOF_PITCH * (WALL_T / 2) + 0.01

export interface RoofGeo {
  /** The roof surface (or the flat roof's slab) */
  top: THREE.BufferGeometry
  /** Soffit and fascia (or the flat roof's parapet) */
  trim: THREE.BufferGeometry
  /** Caps on ridges and hips (or the coping on the parapet) */
  caps: THREE.BufferGeometry
  /** Gutters along the eaves; empty on a flat roof */
  gutter: THREE.BufferGeometry
  /** id: the fireplace or stove below */
  chimneys: { id: string; x: number; z: number; y0: number; y1: number }[]
  /** Where strings of lights hang (Festive.tsx): under the gutters (or the parapet's coping), and along ridges and hips */
  strings: { eaves: Strand[]; ridges: Strand[] }
  /**
   * The roof as a grid for what lies on it (roofSolar.ts): cells above the rooms, heights at the grid corners; flat: the
   * height of a flat roof (0: sloped), pitch of the slopes
   */
  grid: { x0: number; z0: number; cell: number; nx: number; nz: number; on: Uint8Array; y: Float32Array; flat: number; pitch: number; at: (x: number, z: number) => number }
  /** Area it covers (for display) */
  box: { minX: number; maxX: number; minZ: number; maxZ: number; maxY: number }
}

const indoorRects = (l: Level) => l.rooms.filter((r) => !isOutdoor(r)).flatMap(rectsOf)
const inAny = (rs: Rect[], x: number, z: number) => rs.some((q) => x > q.x && x < q.x + q.w && z > q.z && z < q.z + q.d)

/**
 * Grid step: the largest step that divides the coordinates so the room edges fall on grid lines (25, 12.5, 10, 5 cm); 15 cm
 * when none fits. When they fit, ridge, hip and valley lines pass exactly through grid points (no saw teeth).
 */
function cellFor(rects: Rect[]) {
  const vals = rects.flatMap((r) => [r.x, r.z, r.x + r.w, r.z + r.d])
  for (const c of [0.25, 0.125, 0.1, 0.05]) if (vals.every((v) => Math.abs(v / c - Math.round(v / c)) < 1e-3)) return c
  return 0.15
}

/** Flat roof: slab top 20 cm above the wall, parapet 50 cm above the slab, 15 cm thick */
const SLAB = 0.2
const PARAPET_H = 0.5
const PARAPET_T = 0.15
/** Its metal coping: thickness, and how far it reaches over both faces */
const COPING_H = 0.035
const COPING_OUT = 0.025

/** What burns wood: a chimney goes up through the roof above it */
export const CHIMNEY_KINDS: Item['kind'][] = ['fireplace', 'woodStove']

type V3 = [number, number, number]
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
const along = (p: V3, d: V3, k: number): V3 => [p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k]

/** A straight line on the roof, from vertex a to vertex b; up: which way it looks */
interface Line {
  a: V3
  b: V3
  up: V3
}
/** An edge between two vertices with the direction it looks to */
interface Seam {
  u: number
  w: number
  up: V3
}

/** Joins edges that continue each other in a straight line (the grid cuts a ridge into cells) */
function join(seams: Seam[], P: (v: number) => V3): Line[] {
  const at = new Map<number, Seam[]>()
  for (const s of seams) for (const v of [s.u, s.w]) at.set(v, [...(at.get(v) ?? []), s])
  const used = new Set<Seam>()
  const out: Line[] = []
  for (const s of seams) {
    if (used.has(s)) continue
    used.add(s)
    const d = unit(sub(P(s.w), P(s.u)))
    // On from one end while an unused edge goes the same way
    const run = (from: number, dir: V3) => {
      let v = from
      for (;;) {
        const next = at.get(v)?.find((o) => {
          if (used.has(o)) return false
          const far = o.u === v ? o.w : o.u
          return dot(unit(sub(P(far), P(v))), dir) > 0.9995 && dot(o.up, s.up) > 0.99
        })
        if (!next) return v
        used.add(next)
        v = next.u === v ? next.w : next.u
      }
    }
    out.push({ a: P(run(s.u, [-d[0], -d[1], -d[2]])), b: P(run(s.w, d)), up: s.up })
  }
  return out
}

/** Steps to the eight neighbors of a grid point */
const STEP = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
]

/**
 * The grid cuts every slope into thousands of small triangles. Here all triangles of one plane become a single face again,
 * drawn with as few triangles as its outline needs. A grid point stays only where the outlines turn or where three faces
 * meet: neighbors then share the same corners and no gap can open between them. idx: grid points (row by row, vx in a row);
 * d: their distance to the eave in grid steps, which is what the height follows.
 */
function mergeFaces(idx: number[], d: ArrayLike<number>, vx: number): number[] {
  const count = idx.length / 3
  const dirs = STEP.map(([x, z]) => z * vx + x)
  const dirOf = (from: number, to: number) => dirs.indexOf(to - from)
  // The triangle on the left of the edge that leaves a point in a direction, and the plane of each triangle
  const left = new Int32Array(d.length * 8).fill(-1)
  const plane = new Int32Array(count)
  const X = (v: number) => v % vx
  const Z = (v: number) => (v / vx) | 0
  for (let t = 0; t < count; t++) {
    const [a, b, c] = [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]]
    left[a * 8 + dirOf(a, b)] = t
    left[b * 8 + dirOf(b, c)] = t
    left[c * 8 + dirOf(c, a)] = t
    // Slopes along x and z, in steps per step: whole numbers
    const [ux, uz, uy] = [X(b) - X(a), Z(b) - Z(a), d[b] - d[a]]
    const [wx, wz, wy] = [X(c) - X(a), Z(c) - Z(a), d[c] - d[a]]
    const det = ux * wz - uz * wx
    plane[t] = Math.round((uy * wz - uz * wy) / det) * 3 + Math.round((ux * wy - uy * wx) / det)
  }
  // Faces: triangles connected over edges with the same slope; what is left on their edges is the outline
  const face = new Int32Array(count).fill(-1)
  const next: Map<number, number[]>[] = []
  const stack: number[] = []
  for (let s = 0; s < count; s++) {
    if (face[s] >= 0) continue
    const f = next.length
    const out = new Map<number, number[]>()
    next.push(out)
    face[s] = f
    stack.push(s)
    while (stack.length) {
      const t = stack.pop()!
      for (let e = 0; e < 3; e++) {
        const u = idx[t * 3 + e]
        const w = idx[t * 3 + ((e + 1) % 3)]
        const o = left[w * 8 + dirOf(w, u)]
        if (o >= 0 && plane[o] === plane[s]) {
          if (face[o] < 0) {
            face[o] = f
            stack.push(o)
          }
        } else {
          const ways = out.get(u)
          if (ways) ways.push(w)
          else out.set(u, [w])
        }
      }
    }
  }
  // Directions in which outlines leave a point: two opposite ones run straight through, and the point is left out
  const ways = new Uint8Array(d.length)
  for (const out of next)
    for (const [u, ws] of out)
      for (const w of ws) {
        ways[u] |= 1 << dirOf(u, w)
        ways[w] |= 1 << dirOf(w, u)
      }
  const straight = (v: number) => [17, 34, 68, 136].includes(ways[v])
  const merged: number[] = []
  for (const out of next) {
    const loops: number[][] = []
    for (const [start, first] of out)
      while (first.length) {
        const loop = [start]
        let from = start
        let v = first.pop()!
        while (v !== start) {
          loop.push(v)
          const on = out.get(v)!
          // Two outlines touch in a point: take the sharpest turn to the side of the face, so each stays a simple loop
          let best = 0
          if (on.length > 1) {
            const back = dirOf(v, from)
            // Counted from the way back, against the clock as seen from above
            const turn = (w: number) => (back - dirOf(v, w) + 8) % 8 || 8
            for (let k = 1; k < on.length; k++) if (turn(on[k]) > turn(on[best])) best = k
          }
          from = v
          v = on.splice(best, 1)[0]
        }
        loops.push(loop.filter((p) => !straight(p)))
      }
    // Seen from above: outlines run against the clock, holes with it
    const area = (l: number[]) => l.reduce((a, v, i) => a + X(l[(i + 1) % l.length]) * Z(v) - X(v) * Z(l[(i + 1) % l.length]), 0)
    const flatten = (l: number[]) => l.map((v) => new THREE.Vector2(X(v), -Z(v)))
    const inside = (v: number, l: number[]) => {
      let odd = false
      for (let i = 0, j = l.length - 1; i < l.length; j = i++) {
        const [xi, zi, xj, zj] = [X(l[i]), Z(l[i]), X(l[j]), Z(l[j])]
        if (zi > Z(v) !== zj > Z(v) && X(v) < ((xj - xi) * (Z(v) - zi)) / (zj - zi) + xi) odd = !odd
      }
      return odd
    }
    const outer = loops.filter((l) => l.length > 2 && area(l) > 0)
    const holes = loops.filter((l) => l.length > 2 && area(l) < 0)
    for (const o of outer) {
      const own = outer.length > 1 ? holes.filter((h) => h.some((v) => !o.includes(v) && inside(v, o))) : holes
      const all = [...o, ...own.flat()]
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(flatten(o), own.map(flatten))) merged.push(all[a], all[b], all[c])
    }
  }
  return merged
}

/** Extrudes an open profile ([across, up] points, seen looking along the line from left to right) along the lines and closes the ends */
function extrude(lines: Line[], profile: [number, number][], extend: number): THREE.BufferGeometry {
  const pos: number[] = []
  const push = (...ps: V3[]) => ps.forEach((p) => pos.push(...p))
  for (const l of lines) {
    const d = unit(sub(l.b, l.a))
    const side = unit(cross(d, l.up))
    const up = cross(side, d)
    const a = along(l.a, d, -extend)
    const b = along(l.b, d, extend)
    const ring = (c: V3) => profile.map(([x, y]) => along(along(c, side, x), up, y))
    const ra = ring(a)
    const rb = ring(b)
    for (let i = 0; i + 1 < profile.length; i++) push(ra[i], ra[i + 1], rb[i + 1], ra[i], rb[i + 1], rb[i])
    for (let i = 1; i + 1 < profile.length; i++) push(ra[0], ra[i + 1], ra[i], rb[0], rb[i], rb[i + 1])
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.computeVertexNormals()
  return g
}
/** A line moved to its side and up, and made longer at both ends */
function shift(l: Line, side: number, up: number, extend: number): Strand {
  const d = unit(sub(l.b, l.a))
  const s = unit(cross(d, l.up))
  const by = (c: V3, k: number) => along(along(along(c, d, k), s, side), cross(s, d), up)
  return { a: by(l.a, -extend), b: by(l.b, extend) }
}
/** Half round ridge cap */
const CAP: [number, number][] = [-1, -0.8, -0.35, 0.35, 0.8, 1].map((t) => [t * 0.1, Math.sqrt(1 - t * t) * 0.055 - 0.012])
/** Square gutter: from under the last row of tiles out, down and back (across is outwards); the light fascia behind it does not show */
const GUTTER = 0.11
const GUTTER_SHAPE: [number, number][] = [
  [-0.02, 0.008],
  [GUTTER, -0.015],
  [GUTTER, -0.105],
  [0, -0.105],
]

/** Roof geometry of a floor (the indoor area upper floors do not cover); null without a roof. Metal has the shape of the tiled roof */
export function roofGeometry(level: Level, above: Level[], style: RoofStyle = 'tile'): RoofGeo | null {
  const own = indoorRects(level)
  if (!own.length) return null
  const cover = above.flatMap(indoorRects)
  if (style === 'concrete') return flatRoof(level, own, cover)
  const CELL = cellFor([...own, ...cover])
  // Eaves overhang is a multiple of the grid step (40-50 cm)
  const r = Math.max(1, Math.round(ROOF_OVERHANG / CELL))
  const OVER = r * CELL
  const pad = OVER + CELL * 3
  const minX = Math.floor((Math.min(...own.map((q) => q.x)) - pad) / CELL) * CELL
  const minZ = Math.floor((Math.min(...own.map((q) => q.z)) - pad) / CELL) * CELL
  const maxX = Math.max(...own.map((q) => q.x + q.w)) + pad
  const maxZ = Math.max(...own.map((q) => q.z + q.d)) + pad
  const nx = Math.ceil((maxX - minX) / CELL)
  const nz = Math.ceil((maxZ - minZ) / CELL)
  const N = nx * nz
  const cx = (i: number) => minX + (i + 0.5) * CELL
  const cz = (j: number) => minZ + (j + 0.5) * CELL
  // Cells: under the roof (indoor area not covered by the upper floor) and the upper floor's footprint
  const roofed = new Uint8Array(N)
  const covered = new Uint8Array(N)
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const x = cx(i)
      const z = cz(j)
      const k = j * nx + i
      covered[k] = inAny(cover, x, z) ? 1 : 0
      roofed[k] = !covered[k] && inAny(own, x, z) ? 1 : 0
    }
  if (!roofed.some(Boolean)) return null
  // Eaves: the area under the roof grows by the overhang in L∞ (it does not spill into the upper floor)
  const rowMax = new Uint8Array(N)
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      let v = 0
      for (let d = -r; d <= r && !v; d++) {
        const ii = i + d
        if (ii >= 0 && ii < nx && roofed[j * nx + ii]) v = 1
      }
      rowMax[j * nx + i] = v
    }
  const eave = new Uint8Array(N)
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      if (covered[j * nx + i]) continue
      let v = 0
      for (let d = -r; d <= r && !v; d++) {
        const jj = j + d
        if (jj >= 0 && jj < nz && rowMax[jj * nx + i]) v = 1
      }
      eave[j * nx + i] = v
    }
  const INF = 1e9
  /** Chessboard distance transform (two passes, 8 neighbors); init: start distance (sources 0 or r, the rest INF) */
  const chess = (w: number, h: number, init: (i: number, j: number) => number) => {
    const d = new Float64Array(w * h)
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) d[j * w + i] = init(i, j)
    const at = (i: number, j: number) => (i < 0 || j < 0 || i >= w || j >= h ? 0 : d[j * w + i])
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const k = j * w + i
        if (d[k]) d[k] = Math.min(d[k], at(i - 1, j) + 1, at(i - 1, j - 1) + 1, at(i, j - 1) + 1, at(i + 1, j - 1) + 1)
      }
    for (let j = h - 1; j >= 0; j--)
      for (let i = w - 1; i >= 0; i--) {
        const k = j * w + i
        if (d[k]) d[k] = Math.min(d[k], at(i + 1, j) + 1, at(i + 1, j + 1) + 1, at(i, j + 1) + 1, at(i - 1, j + 1) + 1)
      }
    return d
  }
  // Sources: outside the eaves (neither roof nor upper floor) 0; upper floor r (the overhang): at the edge leaning against
  // the upper floor the roof ends at wall top height and rises from there too (hip). Otherwise it would climb to ridge
  // height towards the upper floor and cover its windows.
  const cellInit = (i: number, j: number) => (i < 0 || j < 0 || i >= nx || j >= nz ? 0 : eave[j * nx + i] ? INF : covered[j * nx + i] ? r : 0)
  const dc = chess(nx, nz, cellInit)
  const vx = nx + 1
  const dv = chess(vx, nz + 1, (i, j) => Math.min(cellInit(i - 1, j - 1), cellInit(i, j - 1), cellInit(i - 1, j), cellInit(i, j)))
  // Height: at the eaves edge below the wall top by the slope over the overhang, rising inwards; the top (ridge) at most
  // ROOF_MAX (the limit lies on a grid line, so the edge of the flat part is not a jagged line either)
  const cap = Math.round((ROOF_MAX / ROOF_PITCH + OVER) / CELL)
  const hOf = (d: number) => WALL_H + LIFT + ROOF_PITCH * (Math.min(d, cap) * CELL - OVER)
  // Two triangles in a cell; points are numbered row by row, vx in a row
  const cells: number[] = []
  const steps = Float64Array.from(dv, (v) => Math.min(v, cap))
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      if (!eave[j * nx + i]) continue
      const a = j * vx + i
      const b = a + 1
      const c = a + vx
      const d = c + 1
      // Diagonal: the one closer to the true height at the cell center (the crease runs along that diagonal)
      const mid = Math.min(dc[j * nx + i] - 0.5, cap)
      if (Math.abs((steps[a] + steps[d]) / 2 - mid) <= Math.abs((steps[b] + steps[c]) / 2 - mid)) cells.push(a, c, d, a, d, b)
      else cells.push(a, c, b, b, c, d)
    }
  const faces = mergeFaces(cells, steps, vx)
  const order = new Map([...new Set(faces)].map((v, i) => [v, i]))
  const pos = [...order.keys()].flatMap((k) => [minX + (k % vx) * CELL, hOf(dv[k]), minZ + Math.floor(k / vx) * CELL])
  const idx = faces.map((k) => order.get(k)!)
  const top = new THREE.BufferGeometry()
  top.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  top.setIndex(idx)
  top.computeVertexNormals()
  // Underside (the same surface lower by the thickness, reversed) and fascia board (edges used by a single triangle)
  const tpos: number[] = []
  const P = (v: number, dy = 0) => [pos[v * 3], pos[v * 3 + 1] - dy, pos[v * 3 + 2]]
  for (let t = 0; t < idx.length; t += 3) tpos.push(...P(idx[t], THICK), ...P(idx[t + 2], THICK), ...P(idx[t + 1], THICK))
  /** Edge u -> w of its first triangle (that one's normal, the other triangle's normal and far vertex) */
  const edges = new Map<string, { u: number; w: number; n: V3; m?: V3; far?: number }>()
  const V = (v: number): V3 => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]]
  for (let t = 0; t < idx.length; t += 3) {
    const n = unit(cross(sub(V(idx[t + 1]), V(idx[t])), sub(V(idx[t + 2]), V(idx[t]))))
    for (let e = 0; e < 3; e++) {
      const u = idx[t + e]
      const w = idx[t + ((e + 1) % 3)]
      const key = u < w ? `${u},${w}` : `${w},${u}`
      const cur = edges.get(key)
      if (cur) Object.assign(cur, { m: n, far: idx[t + ((e + 2) % 3)] })
      else edges.set(key, { u, w, n })
    }
  }
  const ridge: Seam[] = []
  const rim: Seam[] = []
  const low = hOf(0) + 0.01
  for (const { u, w, n, m, far } of edges.values()) {
    if (m && far != null) {
      // Two faces falling away from each other: a ridge or hip
      if (dot(n, sub(V(far), V(u))) < -1e-3) ridge.push({ u, w, up: unit([n[0] + m[0], n[1] + m[1], n[2] + m[2]]) })
      continue
    }
    // The eaves (not the edge leaning against an upper floor, which lies higher)
    const eaves = pos[u * 3 + 1] < low && pos[w * 3 + 1] < low
    // Vertical strip facing outwards (same winding as the triangle: u -> w faces out on the outer edge). At the eaves it starts
    // behind the gutter: its light color would show in single pixels between the tiles and the gutter
    const y = eaves ? 0.06 : 0
    tpos.push(...P(u, y), ...P(w, THICK), ...P(w, y), ...P(u, y), ...P(u, THICK), ...P(w, THICK))
    if (eaves) rim.push({ u, w, up: [0, 1, 0] })
  }
  const tops = join(ridge, V)
  const caps = extrude(tops, CAP, 0.03)
  // The run of an eave looks outwards to its right (u -> w)
  const runs = join(rim, V).map((l) => ({ ...l, up: [0, 1, 0] as V3 }))
  const gutter = extrude(runs, GUTTER_SHAPE, GUTTER)
  const strings = {
    eaves: runs.map((l) => shift(l, GUTTER + 0.01, -0.13, GUTTER)),
    ridges: tops.map((l) => shift(l, 0, 0.07, 0)),
  }
  const trim = new THREE.BufferGeometry()
  trim.setAttribute('position', new THREE.Float32BufferAttribute(tpos, 3))
  trim.computeVertexNormals()
  // Chimneys: above the fireplaces and stoves under the roof, 70 cm out of the roof
  const chimneys = level.items
    .filter((it: Item) => CHIMNEY_KINDS.includes(it.kind))
    .flatMap((it) => {
      const i = Math.floor((it.x - minX) / CELL)
      const j = Math.floor((it.z - minZ) / CELL)
      const k = j * nx + i
      if (i < 0 || j < 0 || i >= nx || j >= nz || !roofed[k]) return []
      return [{ id: it.id, x: it.x, z: it.z, y0: WALL_H - 0.1, y1: hOf(dc[k] - 0.5) + 0.7 }]
    })
  let maxY = WALL_H
  for (let k = 1; k < pos.length; k += 3) maxY = Math.max(maxY, pos[k])
  const y = Float32Array.from(dv, hOf)
  const heightAt = (x: number, z: number) => {
    const u = (x - minX) / CELL
    const v = (z - minZ) / CELL
    const i = Math.max(0, Math.min(nx - 1, Math.floor(u)))
    const j = Math.max(0, Math.min(nz - 1, Math.floor(v)))
    const [fu, fv] = [u - i, v - j]
    return (y[j * vx + i] * (1 - fu) + y[j * vx + i + 1] * fu) * (1 - fv) + (y[(j + 1) * vx + i] * (1 - fu) + y[(j + 1) * vx + i + 1] * fu) * fv
  }
  const grid = { x0: minX, z0: minZ, cell: CELL, nx, nz, on: eave, y, flat: 0, pitch: ROOF_PITCH, at: heightAt }
  return { top, trim, caps, gutter, chimneys, strings, grid, box: { minX, maxX, minZ, maxZ, maxY } }
}

/**
 * Flat roof (style 'concrete'): a flat slab above the indoor area the upper floor does not cover (no eaves, flush with the
 * wall) and a parapet with a metal coping on the outer edges; no parapet on the edge leaning against the upper floor. The
 * slab is merged into greedy rectangles on the grid (few triangles).
 */
function flatRoof(level: Level, own: Rect[], cover: Rect[]): RoofGeo | null {
  const CELL = cellFor([...own, ...cover])
  const minX = Math.floor((Math.min(...own.map((q) => q.x)) - CELL) / CELL) * CELL
  const minZ = Math.floor((Math.min(...own.map((q) => q.z)) - CELL) / CELL) * CELL
  const maxX = Math.max(...own.map((q) => q.x + q.w)) + CELL
  const maxZ = Math.max(...own.map((q) => q.z + q.d)) + CELL
  const nx = Math.ceil((maxX - minX) / CELL)
  const nz = Math.ceil((maxZ - minZ) / CELL)
  const at = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= nx || j >= nz) return 0
    const x = minX + (i + 0.5) * CELL
    const z = minZ + (j + 0.5) * CELL
    // 1 roof, 2 upper floor, 0 outside
    return inAny(cover, x, z) ? 2 : inAny(own, x, z) ? 1 : 0
  }
  const grid = new Uint8Array(nx * nz)
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) grid[j * nx + i] = at(i, j)
  const g = (i: number, j: number) => (i < 0 || j < 0 || i >= nx || j >= nz ? 0 : grid[j * nx + i])
  if (!grid.some((v) => v === 1)) return null
  const top = WALL_H + SLAB
  // Slab: the longest run row by row, extended downwards at the same width
  const used = new Uint8Array(nx * nz)
  const pos: number[] = []
  const idx: number[] = []
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      if (g(i, j) !== 1 || used[j * nx + i]) continue
      let i2 = i
      while (i2 + 1 < nx && g(i2 + 1, j) === 1 && !used[j * nx + i2 + 1]) i2++
      let j2 = j
      const rowFree = (jj: number) => {
        for (let k = i; k <= i2; k++) if (g(k, jj) !== 1 || used[jj * nx + k]) return false
        return true
      }
      while (j2 + 1 < nz && rowFree(j2 + 1)) j2++
      for (let jj = j; jj <= j2; jj++) for (let k = i; k <= i2; k++) used[jj * nx + k] = 1
      const x0 = minX + i * CELL
      const x1 = minX + (i2 + 1) * CELL
      const z0 = minZ + j * CELL
      const z1 = minZ + (j2 + 1) * CELL
      const b = pos.length / 3
      pos.push(x0, top, z0, x1, top, z0, x0, top, z1, x1, top, z1)
      // two upward facing triangles (a, c, b) and (b, c, d)
      idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3)
      // and the underside: the shadow comes from the faces turned away from the sun, without it the sun shone through the roof
      const under = WALL_H + 0.01
      pos.push(x0, under, z0, x1, under, z0, x0, under, z1, x1, under, z1)
      idx.push(b + 4, b + 5, b + 6, b + 5, b + 7, b + 6)
    }
  const slab = new THREE.BufferGeometry()
  slab.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  slab.setIndex(idx)
  slab.computeVertexNormals()
  // Parapet: edge runs facing outwards (none on edges facing the upper floor); a box from the wall top to the parapet top.
  // The parapet also covers the outer face of the outer wall (the wall sticks out WALL_T/2 beyond the room edge, otherwise
  // a 5 cm gray ledge of wall top shows at the foot of the parapet); the run ends extend by the same amount, closing corners
  const OUT = WALL_T / 2 + 0.01
  const boxes: THREE.BufferGeometry[] = []
  const copings: THREE.BufferGeometry[] = []
  const y0 = WALL_H - 0.02
  const y1 = top + PARAPET_H
  const solid = (x0: number, z0: number, x1: number, z1: number, a: number, b: number, grow: number) => {
    const g = new THREE.BoxGeometry(Math.abs(x1 - x0) + 2 * grow, b - a, Math.abs(z1 - z0) + 2 * grow)
    g.translate((x0 + x1) / 2, (a + b) / 2, (z0 + z1) / 2)
    return g.toNonIndexed()
  }
  const box = (x0: number, z0: number, x1: number, z1: number) => {
    boxes.push(solid(x0, z0, x1, z1, y0, y1, 0))
    copings.push(solid(x0, z0, x1, z1, y1, y1 + COPING_H, COPING_OUT))
  }
  // Strings of lights under the coping, on its outer side
  const eaves: Strand[] = []
  const hang = y1 - 0.09
  const off = OUT + COPING_OUT + 0.01
  // Horizontal edges (constant z): top of row j (j-1 outside) and bottom (j+1 outside)
  for (const [dj, inward] of [
    [-1, 1],
    [1, -1],
  ] as const)
    for (let j = 0; j < nz; j++) {
      let start = -1
      for (let i = 0; i <= nx; i++) {
        const edge = i < nx && g(i, j) === 1 && g(i, j + dj) === 0
        if (edge && start < 0) start = i
        if (!edge && start >= 0) {
          const zEdge = minZ + (dj < 0 ? j : j + 1) * CELL
          box(minX + start * CELL - OUT, zEdge - inward * OUT, minX + i * CELL + OUT, zEdge + inward * PARAPET_T)
          eaves.push({ a: [minX + start * CELL - off, hang, zEdge - inward * off], b: [minX + i * CELL + off, hang, zEdge - inward * off] })
          start = -1
        }
      }
    }
  // Vertical edges (constant x)
  for (const [di, inward] of [
    [-1, 1],
    [1, -1],
  ] as const)
    for (let i = 0; i < nx; i++) {
      let start = -1
      for (let j = 0; j <= nz; j++) {
        const edge = j < nz && g(i, j) === 1 && g(i + di, j) === 0
        if (edge && start < 0) start = j
        if (!edge && start >= 0) {
          const xEdge = minX + (di < 0 ? i : i + 1) * CELL
          box(xEdge - inward * OUT, minZ + start * CELL - OUT, xEdge + inward * PARAPET_T, minZ + j * CELL + OUT)
          eaves.push({ a: [xEdge - inward * off, hang, minZ + start * CELL - off], b: [xEdge - inward * off, hang, minZ + j * CELL + off] })
          start = -1
        }
      }
    }
  const merged = (gs: THREE.BufferGeometry[]) => {
    const m = (gs.length && mergeGeometries(gs, false)) || new THREE.BufferGeometry()
    gs.forEach((b) => b.dispose())
    return m
  }
  const chimneys = level.items
    .filter((it: Item) => CHIMNEY_KINDS.includes(it.kind) && g(Math.floor((it.x - minX) / CELL), Math.floor((it.z - minZ) / CELL)) === 1)
    .map((it) => ({ id: it.id, x: it.x, z: it.z, y0: WALL_H - 0.1, y1: top + 1 }))
  const on = grid.map((v) => (v === 1 ? 1 : 0))
  const field = { x0: minX, z0: minZ, cell: CELL, nx, nz, on, y: new Float32Array(0), flat: top, pitch: 0, at: () => top }
  return { top: slab, trim: merged(boxes), caps: merged(copings), gutter: new THREE.BufferGeometry(), chimneys, strings: { eaves, ridges: [] }, grid: field, box: { minX, maxX, minZ, maxZ, maxY: y1 } }
}
