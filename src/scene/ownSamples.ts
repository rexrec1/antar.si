import * as THREE from 'three'

/*
 * Edges are smooth because every pixel of the picture is measured four times. Browsers on Android leave that to the graphics
 * chip, which has the four samples only as long as it draws without a break. When a frame is put aside in the middle (the
 * rest of the page gets its turn), one color and one depth per pixel are left of them, and whatever lies close to something
 * else is mixed up with it in that frame: the home flickers (user reports with a video, December 2026; kit/layers.ts).
 *
 * So there the home is drawn into a picture of its own, which has memory for all four samples and a depth of 24 bits, and only
 * what comes out of it goes onto the canvas. Browsers on computers and on Apple's devices do the same by themselves.
 *
 * It cannot be tried on every chip, so it tries itself: the first picture is drawn straight onto the canvas too, and where the
 * two are not the same the browser smooths the edges as before.
 *
 * Test: npm run check:flicker -- samples
 */

/** For tests and to try a device: 'own' or 'browser' */
const KEY = 'homescape-samples'
/** The browser it did not work in (the next version is tried again) */
const FAILED = 'homescape-samples-failed'

/** Whether the browser leaves the samples to the chip: those on Android, also a tablet that asks for the page of a computer */
export const losesSamples = (agent: string, touch: number) => /Android/i.test(agent) || (/Linux|CrOS/.test(agent) && touch > 0)

function wanted() {
  if (typeof navigator === 'undefined') return false
  const { userAgent, maxTouchPoints } = navigator
  try {
    const chosen = localStorage.getItem(KEY)
    if (chosen) return chosen === 'own'
    if (localStorage.getItem(FAILED) === userAgent) return false
  } catch {
    /* storage unavailable */
  }
  return losesSamples(userAgent, maxTouchPoints)
}
/** Whether this device draws into a picture of its own */
export const ownSamples = { on: wanted() }
/** It does not work here: the browser smooths the edges from now on */
export function noOwnSamples() {
  ownSamples.on = false
  try {
    localStorage.setItem(FAILED, navigator.userAgent)
  } catch {
    /* storage unavailable: valid for this session only */
  }
}

/** What is drawn into (test hook `samples`): size, samples and bits of depth of the last picture, how many were made, how much of the first one was not the same (0 to 1) */
export const samplesDebug = { width: 0, height: 0, samples: 0, depth: 0, made: 0, off: -1 }

interface Own {
  w: number
  h: number
  into: WebGLFramebuffer
  buffers: WebGLRenderbuffer[]
  target: THREE.WebGLRenderTarget
}
/** A slow device draws fewer pixels while the camera moves (quality.ts): both sizes stay */
const SIZES = 2
/** Pixels that are compared as one (the edges in them are not the same), by how much they may differ and how many of them */
const BLOCK = 16
const NEAR = 26
const MOST_OFF = 0.08

/** Everything this renderer draws onto its canvas takes that way from now on; failed: it does not work here, the canvas has rough edges */
export function drawOwnSamples(gl: THREE.WebGLRenderer, failed: () => void) {
  const c = gl.getContext() as WebGL2RenderingContext
  const size = new THREE.Vector2()
  let made: Own[] = []
  let broken = false
  let tried = false
  /** The chip is told that nobody needs the depth of a finished picture, and does not write it into the memory */
  let lean = true

  const free = (o: Own) => {
    c.deleteFramebuffer(o.into)
    o.buffers.forEach((b) => c.deleteRenderbuffer(b))
  }
  const make = (w: number, h: number): Own | null => {
    const into = c.createFramebuffer()
    const buffers = [c.createRenderbuffer(), c.createRenderbuffer()]
    if (!into || buffers.some((b) => !b)) return null
    gl.state.bindFramebuffer(c.FRAMEBUFFER, into)
    ;[
      [c.RGBA8, c.COLOR_ATTACHMENT0],
      [c.DEPTH_COMPONENT24, c.DEPTH_ATTACHMENT],
    ].forEach(([format, at], i) => {
      c.bindRenderbuffer(c.RENDERBUFFER, buffers[i])
      c.renderbufferStorageMultisample(c.RENDERBUFFER, 4, format, w, h)
      c.framebufferRenderbuffer(c.FRAMEBUFFER, at, c.RENDERBUFFER, buffers[i])
    })
    c.bindRenderbuffer(c.RENDERBUFFER, null)
    const target = new THREE.WebGLRenderTarget(w, h, { colorSpace: gl.outputColorSpace as THREE.ColorSpace, generateMipmaps: false })
    // The way three draws for WebXR glasses: into a framebuffer of someone else, in the colors of the canvas (tone mapping, sRGB)
    ;(target as { isXRRenderTarget?: boolean }).isXRRenderTarget = true
    ;(gl as unknown as { setRenderTargetFramebuffer: (t: THREE.WebGLRenderTarget, f: WebGLFramebuffer) => void }).setRenderTargetFramebuffer(target, into)
    const own = { w, h, into, buffers: buffers as WebGLRenderbuffer[], target }
    const complete = c.checkFramebufferStatus(c.FRAMEBUFFER) === c.FRAMEBUFFER_COMPLETE
    if (complete) Object.assign(samplesDebug, { width: w, height: h, samples: c.getParameter(c.SAMPLES), depth: c.getParameter(c.DEPTH_BITS), made: samplesDebug.made + 1 })
    // Back to the canvas: three.js only goes there by itself after it has drawn shadows
    gl.state.bindFramebuffer(c.FRAMEBUFFER, null)
    if (complete) return own
    free(own)
    return null
  }

  /** What is on the canvas along a few lines, in blocks */
  const lines = (w: number, h: number) => {
    const px = new Uint8Array(w * 4)
    const out: number[] = []
    for (let i = 1; i < 10; i++) {
      c.readPixels(0, Math.floor((h * i) / 10), w, 1, c.RGBA, c.UNSIGNED_BYTE, px)
      for (let x = 0; x + BLOCK <= w; x += BLOCK)
        for (let k = 0; k < 3; k++) {
          let sum = 0
          for (let j = 0; j < BLOCK; j++) sum += px[(x + j) * 4 + k]
          out.push(sum / BLOCK)
        }
    }
    return out
  }

  /** Nothing of the picture before may pass for the next one */
  const wipe = () => {
    const [r, g, b, a] = c.getParameter(c.COLOR_CLEAR_VALUE) as Float32Array
    c.clearColor(1, 0, 1, 1)
    c.clear(c.COLOR_BUFFER_BIT)
    c.clearColor(r, g, b, a)
  }

  /** How much of two pictures is not the same (0 to 1) */
  const apart = (a: number[], b: number[]) => a.filter((v, i) => Math.abs(v - b[i]) > NEAR).length / a.length

  const draw = gl.render.bind(gl)
  const drawInto = (o: Own, scene: THREE.Object3D, camera: THREE.Camera) => {
    // The same part of the picture as asked for on the canvas (a camera's picture takes a corner of it)
    const ratio = gl.getPixelRatio()
    gl.getViewport(o.target.viewport).multiplyScalar(ratio).round()
    gl.getScissor(o.target.scissor).multiplyScalar(ratio).round()
    o.target.scissorTest = gl.getScissorTest()
    gl.setRenderTarget(o.target)
    draw(scene, camera)
    // Only the depth: some drivers show a black picture now and then when the samples are given up right after the blit
    if (lean) c.invalidateFramebuffer(c.FRAMEBUFFER, [c.DEPTH_ATTACHMENT])
    gl.setRenderTarget(null)
    gl.state.bindFramebuffer(c.READ_FRAMEBUFFER, o.into)
    c.blitFramebuffer(0, 0, o.w, o.h, 0, 0, o.w, o.h, c.COLOR_BUFFER_BIT, c.NEAREST)
    gl.state.bindFramebuffer(c.READ_FRAMEBUFFER, null)
  }

  gl.render = (scene, camera) => {
    // Shadows, reflections and other pictures have a target of theirs
    if (broken || gl.getRenderTarget() || c.isContextLost()) return draw(scene, camera)
    const [w, h] = gl.getDrawingBufferSize(size).toArray()
    let own = made.find((o) => o.w === w && o.h === h)
    if (own) return drawInto(own, scene, camera)
    while (made.length >= SIZES) free(made.shift()!)
    // Errors from before are not its own
    for (let i = 0; i < 8 && c.getError(); i++);
    own = make(w, h) ?? undefined
    if (own) {
      made.push(own)
      // Once, as soon as there is a picture to speak of
      if (tried || w * h < 20_000) drawInto(own, scene, camera)
      else {
        tried = true
        draw(scene, camera)
        const plain = lines(w, h)
        for (lean of [true, false]) {
          wipe()
          drawInto(own, scene, camera)
          samplesDebug.off = apart(plain, lines(w, h))
          if (samplesDebug.off < MOST_OFF) break
        }
      }
      if (!c.getError() && samplesDebug.off < MOST_OFF) return
    }
    if (c.isContextLost()) return
    broken = true
    made.forEach(free)
    made = []
    gl.setRenderTarget(null)
    draw(scene, camera)
    failed()
  }
}
