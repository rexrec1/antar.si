import * as THREE from 'three'

/*
 * What changes while the scene runs (the film on a TV, the screen of an arcade machine, the list of the lamps, the bones
 * of the people, a display with another number) goes to the graphics chip before a frame begins. Left alone, three.js sends
 * it when the first thing with it is drawn, in the middle of the frame, and a phone may interrupt the frame for that
 * (kit/layers.ts). BatchLayer.tsx calls sendAll before every frame.
 */

type Send = (gl: THREE.WebGLRenderer) => void

const always = new Set<Send>()
const once = new Set<THREE.Texture>()
/** Counts the frames of a scene that calls sendAll; 0 where nobody does (thumbnails, the labs) */
let round = 0

/** Goes first in every frame from now on (nothing is sent as long as it does not change); answers how to stop */
export function sendFirst(what: THREE.Texture | Send) {
  const send: Send = typeof what === 'function' ? what : (gl) => gl.initTexture(what)
  always.add(send)
  return () => void always.delete(send)
}

/** A picture that was just made goes first in the next frame */
export function sendNext<T extends THREE.Texture>(t: T) {
  once.add(t)
  t.addEventListener('dispose', () => once.delete(t))
  return t
}

export function sendAll(gl: THREE.WebGLRenderer) {
  round++
  for (const send of always) send(gl)
  for (const t of once) gl.initTexture(t)
  once.clear()
}

/** Bones that are worked out and sent before the frame (send), and not once more in the middle of it */
export class EarlySkeleton extends THREE.Skeleton {
  private sent = 0

  update() {
    if (!round || this.sent !== round) super.update()
  }

  send(gl: THREE.WebGLRenderer) {
    super.update()
    if (!this.boneTexture) this.computeBoneTexture()
    gl.initTexture(this.boneTexture!)
    this.sent = round
  }
}
