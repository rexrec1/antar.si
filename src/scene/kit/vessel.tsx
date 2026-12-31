import * as THREE from 'three'
import { asUnit } from './batch'
import { Shape, type ShapeProps } from './primitives'

/*
 * Smooth vessels: bathtub, basins, bowls, planters. A profile runs around an outline that goes from an ellipse to a
 * rounded rectangle; each geometry is built once.
 */

const geos = new Map<string, THREE.BufferGeometry>()

/**
 * rings: [inset from the outline, height] from the foot up the outside, over the rim and down the inside; both ends are
 * closed. hollow: the last ring joins the first instead (a seat ring). n: 2 is an ellipse, higher values are boxier.
 */
export function vesselGeometry(w: number, d: number, rings: [number, number][], n = 2, hollow = false, segments = 48) {
  const key = JSON.stringify([w, d, rings, n, hollow, segments])
  let g = geos.get(key)
  if (g) return g
  const pos: number[] = []
  const idx: number[] = []
  for (const [inset, y] of rings) {
    const a = Math.max(0.001, w / 2 - inset)
    const b = Math.max(0.001, d / 2 - inset)
    for (let i = 0; i < segments; i++) {
      const t = (i / segments) * Math.PI * 2
      const c = Math.cos(t)
      const s = Math.sin(t)
      pos.push(Math.sign(c) * Math.abs(c) ** (2 / n) * a, y, Math.sign(s) * Math.abs(s) ** (2 / n) * b)
    }
  }
  for (let r = 0; r < rings.length - 1; r++)
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments
      const p = r * segments
      const q = p + segments
      idx.push(p + i, q + i, p + j, p + j, q + i, q + j)
    }
  const cap = (r: number, up: boolean) => {
    const c = pos.length / 3
    pos.push(0, rings[r][1], 0)
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments
      if (up) idx.push(c, r * segments + j, r * segments + i)
      else idx.push(c, r * segments + i, r * segments + j)
    }
  }
  if (hollow) {
    const p = (rings.length - 1) * segments
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments
      idx.push(p + i, i, p + j, p + j, i, j)
    }
  } else {
    cap(0, false)
    cap(rings.length - 1, true)
  }
  g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  geos.set(key, asUnit(`vessel${key}`, g))
  return g
}

export function Vessel({ w, d, rings, n = 2, hollow = false, ...rest }: Omit<ShapeProps, 'g'> & { w: number; d: number; rings: [number, number][]; n?: number; hollow?: boolean }) {
  return <Shape g={vesselGeometry(w, d, rings, n, hollow)} {...rest} />
}

/** A flat surface in a vessel (the water in it), lying at height 0 */
export function ovalPlane(w: number, d: number, n = 2, segments = 56) {
  const key = `flat${w},${d},${n}`
  let g = geos.get(key)
  if (g) return g
  const shape = new THREE.Shape(
    Array.from({ length: segments }, (_, i) => {
      const c = Math.cos((i / segments) * Math.PI * 2)
      const s = Math.sin((i / segments) * Math.PI * 2)
      return new THREE.Vector2((Math.sign(c) * Math.abs(c) ** (2 / n) * w) / 2, (Math.sign(s) * Math.abs(s) ** (2 / n) * d) / 2)
    }),
  )
  g = new THREE.ShapeGeometry(shape)
  g.rotateX(-Math.PI / 2)
  geos.set(key, g)
  return g
}
