import * as THREE from 'three'

/* Water that flies, as data: where each stream leaves, how fast and for how long. kit/flow.tsx draws them. */

type V3 = [number, number, number]

export interface Jet {
  /** Where it leaves, how fast (m/s) and how long it is in the air (s) */
  from: V3
  go: V3
  time: number
  /** Its radius (m), and how far it has come apart at both ends (0: a smooth stream, 1: drops) */
  r: number
  loose?: [number, number]
}

/** Falls slower than real water, as if the picture were a little larger; a garden is looked at from ten meters away */
export const FALL = 7
/** Time in the air of water that leaves with `up` m/s and comes down `below` m under the nozzle */
export const airTime = (up: number, below: number) => (up + Math.sqrt(up * up + 2 * FALL * below)) / FALL

const made = new Map<string, THREE.BufferGeometry>()
/** One geometry for all streams of a thing, built once and shared; parts: pieces of a stream */
export function flowGeometry(key: string, jets: () => Jet[], parts = 12) {
  let g = made.get(key)
  if (!g) made.set(key, (g = build(jets(), parts)))
  return g
}

function build(jets: Jet[], parts: number) {
  const n = jets.length * (parts + 1) * 2
  const from = new Float32Array(n * 3)
  const go = new Float32Array(n * 4)
  const at = new Float32Array(n * 4)
  const loose = new Float32Array(n * 2)
  const index: number[] = []
  const box = new THREE.Box3()
  const p = new THREE.Vector3()
  let i = 0
  jets.forEach((j, k) => {
    for (let s = 0; s <= parts; s++) {
      const t = (s / parts) * j.time
      box.expandByPoint(p.set(j.from[0] + j.go[0] * t, j.from[1] + j.go[1] * t - 0.5 * FALL * t * t, j.from[2] + j.go[2] * t))
      if (s < parts) index.push(i, i + 1, i + 2, i + 2, i + 1, i + 3)
      for (const side of [-1, 1]) {
        from.set(j.from, i * 3)
        go.set([...j.go, j.time], i * 4)
        at.set([s / parts, side, j.r, (k * 0.618) % 1], i * 4)
        loose.set(j.loose ?? [0.1, 0.8], i * 2)
        i++
      }
    }
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(from, 3))
  g.setAttribute('aGo', new THREE.BufferAttribute(go, 4))
  g.setAttribute('aAt', new THREE.BufferAttribute(at, 4))
  g.setAttribute('aLoose', new THREE.BufferAttribute(loose, 2))
  g.setIndex(index)
  g.boundingBox = box.expandByScalar(0.05)
  g.boundingSphere = box.getBoundingSphere(new THREE.Sphere())
  // A sprinkler turns: the way of its water covers the whole circle
  g.boundingSphere.radius += Math.hypot(g.boundingSphere.center.x, g.boundingSphere.center.z)
  return g
}
