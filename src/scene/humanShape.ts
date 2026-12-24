import * as THREE from 'three'
import type { Look } from './humanLook'
import type { BodyMesh } from './humanParts'
import type { ShapeDone, ShapeJob } from './humanWorker'

/*
 * The shapes of the people, one of each look for everybody who wears it: a light one that is there quickly and is enough
 * for someone small in the picture, and a full one made when somebody comes close (Human.tsx). They are sculpted in a
 * worker; where none can start (an old browser, a server that forbids it) the page does it, one shape at a time.
 */

const KEEP_ALIVE = 15_000

interface Wanted extends ShapeJob {
  key: string
}
const shapes = new Map<string, THREE.BufferGeometry>()
const waiting = new Map<string, Set<() => void>>()
const queue: Wanted[] = []
const names = new WeakMap<Look, string>()
let count = 0
let worker: Worker | null = null
let noWorker = false
let busy: Wanted | null = null
let idle = 0

const keyOf = (look: Look, far: boolean) => {
  let name = names.get(look)
  if (!name) names.set(look, (name = JSON.stringify(look)))
  return `${far ? 'far' : 'near'} ${name}`
}

function geometryOf(m: BodyMesh) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(m.nor, 4, true))
  g.setAttribute('color', new THREE.BufferAttribute(m.col, 3))
  g.setAttribute('fin', new THREE.BufferAttribute(m.fin, 4, true))
  g.setAttribute('way', new THREE.BufferAttribute(m.way, 4, true))
  g.setAttribute('skinIndex', new THREE.BufferAttribute(m.bone, 4))
  g.setAttribute('skinWeight', new THREE.BufferAttribute(m.share, 4, true))
  g.setIndex(new THREE.BufferAttribute(m.idx, 1))
  // In every pose the body stays inside this ball (measuring it would go through all points of the bent body)
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.35)
  g.boundingBox = new THREE.Box3(new THREE.Vector3(-0.8, -0.1, -1), new THREE.Vector3(0.8, 1.9, 1))
  return g
}

function finish(job: Wanted, mesh: BodyMesh) {
  shapes.set(job.key, geometryOf(mesh))
  busy = null
  const told = waiting.get(job.key)
  waiting.delete(job.key)
  told?.forEach((f) => f())
  next()
}

async function onPage(job: Wanted) {
  const { sculptBody } = await import('./humanBody')
  await new Promise((r) => setTimeout(r, 30))
  finish(job, sculptBody(job.look, job.far))
}

function next() {
  clearTimeout(idle)
  if (busy) return
  const job = queue.shift()
  if (!job) {
    if (worker)
      idle = window.setTimeout(() => {
        worker?.terminate()
        worker = null
      }, KEEP_ALIVE)
    return
  }
  busy = job
  if (!noWorker && !worker) {
    try {
      const w = new Worker(new URL('./humanWorker.ts', import.meta.url), { type: 'module' })
      w.onmessage = ({ data }: MessageEvent<ShapeDone>) => {
        if (busy?.id === data.id) finish(busy, data.mesh)
      }
      w.onerror = (e) => {
        e.preventDefault()
        w.terminate()
        worker = null
        noWorker = true
        if (busy) void onPage(busy)
      }
      worker = w
    } catch {
      noWorker = true
    }
  }
  if (worker) worker.postMessage({ id: job.id, look: job.look, far: job.far } satisfies ShapeJob)
  else void onPage(job)
}

/** Shapes still being made (the characters lab waits for them) */
export const shapesPending = () => waiting.size

/** The shape of a look, or null while it is being made; `done` is called once when it is there */
export function humanShape(look: Look, far: boolean, done?: () => void): THREE.BufferGeometry | null {
  const key = keyOf(look, far)
  const have = shapes.get(key)
  if (have) return have
  let told = waiting.get(key)
  if (!told) {
    waiting.set(key, (told = new Set()))
    const job: Wanted = { id: ++count, key, look, far }
    // The light ones first: until then there is nobody to see
    const at = far ? queue.findIndex((j) => !j.far) : -1
    if (at < 0) queue.push(job)
    else queue.splice(at, 0, job)
    next()
  }
  if (done) told.add(done)
  return null
}
