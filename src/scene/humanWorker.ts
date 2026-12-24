import { sculptBody } from './humanBody'
import type { Look } from './humanLook'
import type { BodyMesh } from './humanParts'

/* Sculpts people in the background (humanShape.ts asks for them): a body takes longer than the time between two pictures. */

export interface ShapeJob {
  id: number
  look: Look
  far: boolean
}
export interface ShapeDone {
  id: number
  mesh: BodyMesh
}

const scope = self as unknown as { onmessage: ((e: MessageEvent<ShapeJob>) => void) | null; postMessage: (m: ShapeDone, transfer: Transferable[]) => void }
scope.onmessage = ({ data }) => {
  const mesh = sculptBody(data.look, data.far)
  scope.postMessage({ id: data.id, mesh }, Object.values(mesh).map((a) => a.buffer))
}
