import * as THREE from 'three'

/*
 * The blanket over someone in bed: a soft cloth that follows the body under it (chest, legs, feet), thick at its edges and
 * turned over at the chest. Local origin: the middle of the mattress at its surface, the head toward -z.
 */

const W = 0.42
const [TOP, FOOT] = [-0.36, 1.01]
const NX = 26
const NZ = 40

const bump = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) ** 2))
const edge = (v: number) => {
  const t = Math.min(1, Math.max(0, v))
  return Math.sqrt(1 - (1 - t) ** 2)
}

/** Height of the cloth over the mattress */
function height(x: number, z: number) {
  const a = Math.abs(x)
  // The trunk, two legs, the feet standing up at the end
  const trunk = 0.226 * Math.exp(-((a / 0.25) ** 4)) * edge((0.5 - z) / 0.62)
  const legs = 0.166 * Math.min(1, bump(a, 0.1, 0.105) + 0.3 * bump(a, 0, 0.09)) * edge((z + 0.1) / 0.3)
  const feet = 0.125 * bump(z, 0.87, 0.12) * bump(a, 0.09, 0.1)
  const folds = 0.006 * Math.sin(x * 26 + z * 9) * Math.sin(z * 17 - x * 7) + 0.004 * Math.sin(z * 41 + x * 19)
  return 0.03 + Math.max(trunk, legs) + feet + folds
}

let made: THREE.BufferGeometry | null = null
export function blanketShape() {
  if (made) return made
  const pos: number[] = []
  const idx: number[] = []
  for (let j = 0; j <= NZ; j++)
    for (let i = 0; i <= NX; i++) {
      const [u, v] = [(i / NX) * 2 - 1, j / NZ]
      const x = Math.sign(u) * Math.abs(u) ** 0.92 * W
      const z = TOP + (FOOT - TOP) * v
      // Rounded edges that go down to the mattress; the turned over part at the top is thicker
      const rim = edge((W - Math.abs(x)) / 0.05) * edge((z - TOP) / 0.03) * edge((FOOT - z) / 0.06)
      const turned = 0.022 * edge((z - TOP) / 0.03) * (1 - Math.min(1, Math.max(0, (z - TOP - 0.17) / 0.015)))
      pos.push(x, (height(x, z) + turned) * rim, z)
      if (i < NX && j < NZ) {
        const a = j * (NX + 1) + i
        idx.push(a, a + NX + 1, a + 1, a + 1, a + NX + 1, a + NX + 2)
      }
    }
  made = new THREE.BufferGeometry()
  made.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  made.setIndex(idx)
  made.computeVertexNormals()
  return made
}
