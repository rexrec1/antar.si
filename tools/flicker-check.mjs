// Flicker regression test (user report with a video, December 2026: "the house still flickers", "the rug at the entrance and
// under the trees at the roads"). A phone measured in some frames only coarsely how far away things are, so what lies flat on
// the ground took turns with the floor below it. The same frame is drawn here with a fine and with a coarse (16 bit) depth
// buffer and has to look the same; the near plane that makes this possible (scene/nearPlane.ts) must not cut anything off;
// and the picture keeps its resolution while the camera moves. In the sample home. Run with the dev server open:
// `npm run check:flicker`
import { chromium } from 'playwright'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'

/** One part alone: `npm run check:flicker -- depth` (or resolution) */
const part = (name) => !process.argv[2] || process.argv[2] === name

let failures = 0
const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}

/** In the page, before anything else: the canvas of the scene can draw into a buffer of its own with a depth of so many bits */
const buffers = () => {
  const get = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (type, attrs) {
    const gl = get.call(this, type, attrs)
    if (type !== 'webgl2' || !gl || gl.drawInto) return gl
    const bind = gl.bindFramebuffer.bind(gl)
    let into = null
    gl.bindFramebuffer = (t, f) => bind(t, f ?? into)
    /** Draws with this depth buffer; the picture as bytes */
    gl.drawInto = (bits, draw) => {
      const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight]
      const make = (samples, depth) => {
        const f = gl.createFramebuffer()
        bind(gl.FRAMEBUFFER, f)
        const buffer = (format, at) => {
          const r = gl.createRenderbuffer()
          gl.bindRenderbuffer(gl.RENDERBUFFER, r)
          gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h)
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, r)
          return r
        }
        const all = [buffer(gl.RGBA8, gl.COLOR_ATTACHMENT0), ...(depth ? [buffer(depth, gl.DEPTH_ATTACHMENT)] : [])]
        return { f, free: () => (gl.deleteFramebuffer(f), all.forEach((r) => gl.deleteRenderbuffer(r))) }
      }
      const own = make(4, bits === 16 ? gl.DEPTH_COMPONENT16 : gl.DEPTH_COMPONENT32F)
      into = own.f
      draw()
      into = null
      gl.disable(gl.SCISSOR_TEST)
      const flat = make(0, 0)
      bind(gl.READ_FRAMEBUFFER, own.f)
      bind(gl.DRAW_FRAMEBUFFER, flat.f)
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST)
      const px = new Uint8Array(w * h * 4)
      bind(gl.FRAMEBUFFER, flat.f)
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px)
      own.free()
      flat.free()
      bind(gl.FRAMEBUFFER, null)
      return px
    }
    return gl
  }
}

const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const errors = []
/**
 * Counts how often the browser shows a canvas that was emptied (another size empties it) before anything was drawn into it:
 * the whole home would flash. A message posted in a frame arrives after that frame is on the screen.
 */
const emptied = () => {
  const width = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'width')
  const count = { shown: 0, changes: 0 }
  let empty = false
  Object.defineProperty(HTMLCanvasElement.prototype, 'width', {
    ...width,
    set(v) {
      width.set.call(this, v)
      if (!this.isConnected) return
      empty = true
      count.changes++
    },
  })
  for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
    const draw = WebGL2RenderingContext.prototype[f]
    WebGL2RenderingContext.prototype[f] = function (...a) {
      if (this.canvas.isConnected) empty = false
      return draw.apply(this, a)
    }
  }
  const look = () => {
    const after = new MessageChannel()
    after.port1.onmessage = () => {
      if (empty) count.shown++
      requestAnimationFrame(look)
    }
    after.port2.postMessage(0)
  }
  requestAnimationFrame(look)
  window.__emptied = count
}

const device = async ({ width = 360, height = 640, scale = 1.5, store = {} } = {}) => {
  const ctx = await b.newContext({ viewport: { width, height }, deviceScaleFactor: scale, hasTouch: true, locale: 'en' })
  await ctx.addInitScript(buffers)
  await ctx.addInitScript(emptied)
  await ctx.addInitScript((store) => {
    if (localStorage.getItem('homescape-lang')) return
    const street = JSON.stringify({ cars: false, walkers: false, kids: false })
    for (const [k, v] of Object.entries({ 'homescape-lang': 'en', 'homescape-hint-controls': '1', 'homescape-street': street, 'homescape-people': '0', 'homescape-labels': '0', 'homescape-panel': JSON.stringify({ open: false }), ...store }))
      localStorage.setItem(k, v)
  }, store)
  const p = await ctx.newPage()
  p.setDefaultTimeout(20_000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)))
  await p.goto(BASE)
  await p.waitForSelector('body[data-ready="1"]', { timeout: 60_000 })
  await p.evaluate(() => window.__homescape.loadDemo('american'))
  await p.waitForTimeout(2500)
  return p
}

/**
 * Looks from [distance, azimuth, polar, x, z] and draws the frame twice: with a fine and a coarse depth buffer (depth), or with
 * the near plane of the app and one close to the camera (cut). Answers how much of the picture differs, in percent
 */
const differs = (p, what, view) =>
  p.evaluate(
    async ([what, view]) => {
      const { gl, scene, camera, controls: c } = await window.__homescape.three()
      if (view) {
        const [d, az, pol, x, z] = view
        const t = c.getTarget(camera.position.clone())
        c.maxDistance = 400
        void c.setTarget(x ?? t.x, 0, z ?? t.z, false)
        void c.rotateTo((az * Math.PI) / 180, (pol * Math.PI) / 180, false)
        void c.dollyTo(d, false)
      }
      // The roof and the walls come to rest
      await new Promise((r) => setTimeout(r, 1100))
      const draw = () => {
        gl.setRenderTarget(null)
        gl.render(scene, camera)
      }
      const at = gl.getContext()
      const fine = at.drawInto(32, draw)
      const near = camera.near
      let other
      if (what === 'depth') other = at.drawInto(16, draw)
      else {
        // The app puts its near plane in place before every frame: not in this one
        const update = camera.updateProjectionMatrix
        camera.updateProjectionMatrix = () => {}
        camera.near = Math.max(0.3, c.distance * 0.03)
        update.call(camera)
        other = at.drawInto(32, draw)
        delete camera.updateProjectionMatrix
        camera.near = near
        update.call(camera)
      }
      // Averaged over 3 x 3 pixels: a single one at an edge is nothing anybody sees
      const [w, h] = [at.drawingBufferWidth, at.drawingBufferHeight]
      let count = 0
      for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
          let most = 0
          for (let k = 0; k < 3; k++) {
            let sum = 0
            for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) sum += fine[((y + j) * w + x + i) * 4 + k] - other[((y + j) * w + x + i) * 4 + k]
            most = Math.max(most, Math.abs(sum) / 9)
          }
          if (most > 10) count++
        }
      return { share: (count / (w * h)) * 100, near, d: c.distance }
    },
    [what, view],
  )
const same = async (p, what, name, view, most) => {
  const r = await differs(p, what, view)
  const text = `${r.share.toFixed(3)}% of the picture differ, near plane ${r.near.toFixed(1)} m of ${r.d.toFixed(0)} m`
  ok(r.share < most, what === 'depth' ? `${name}: a phone that measures depth coarsely draws the same (${text})` : `${name}: the near plane cuts nothing off (${text})`)
  return r
}

/* ---------- 1. coarse depth, and what the near plane may not cut off ---------- */

if (part('depth')) {
  const p = await device({ store: { 'homescape-roof-v2': 'off' } })
  const far = await same(p, 'depth', 'Whole lot from afar', null, 0.05)
  ok(far.near > far.d * 0.5, `Seen from afar the near plane lies more than half the way to the home (${far.near.toFixed(0)} of ${far.d.toFixed(0)} m)`)
  await same(p, 'cut', 'Whole lot from afar', null, 0.01)
  await same(p, 'depth', 'House from 60 m', [60, 45, 50, 0, 0], 0.05)
  await same(p, 'depth', 'Entrance and street from 25 m', [25, 20, 55, 0, 12], 0.05)
  await same(p, 'cut', 'Low over the street, trees and lamps in front', [45, 30, 71, 0, 10], 0.01)
  await same(p, 'cut', 'From behind, over the garden', [38, -150, 70, 0, -8], 0.01)

  const tall = (await p.evaluate(() => window.__homescape.reach())).filter((i) => i.height != null)
  const over = tall.filter((i) => i.height > i.reach)
  ok(tall.length > 250 && !over.length, `No item is higher than the near plane counts on (${tall.length} items${over.map((i) => `, ${i.kind} ${i.height.toFixed(2)} of ${i.reach} m`).join('')})`)

  // T: the roof is back, down as long as one looks from farther away
  await p.keyboard.press('t')
  await p.waitForTimeout(1500)
  await same(p, 'cut', 'Closed house with its upper floor and roofs', [32, 60, 71, 0, 0], 0.01)
  const upper = await p.evaluate(() => {
    const s = window.__homescape.getState().layout
    s.setLevel(s.layout.levels.find((l) => l.elevation === 1).id)
    return s.layout.levels.length
  })
  await p.keyboard.press('t')
  await p.waitForTimeout(1500)
  await same(p, 'cut', `Upper floor open, the lower one and its garden below (${upper} floors)`, [40, 30, 68, 0, 6], 0.01)
  await p.context().close()
}

/* ---------- 2. the resolution while the camera moves ---------- */

if (part('resolution')) {
  /** Widths of the canvas while the camera is turned, and at rest afterwards */
  const turn = async (store) => {
    const p = await device({ width: 360, height: 400, scale: 2, store: { 'homescape-roof-v2': 'off', ...store } })
    const widths = await p.evaluate(async () => {
      const { controls: c } = await window.__homescape.three()
      const canvas = document.querySelector('canvas')
      const seen = new Set()
      // The camera may still be on its way to the home it has just opened
      for (let still = 0, last = canvas.width, i = 0; still < 15 && i < 120; i++) {
        await new Promise((r) => setTimeout(r, 100))
        still = canvas.width === last && !c.active ? still + 1 : 0
        last = canvas.width
      }
      const rest = canvas.width
      Object.assign(window.__emptied, { shown: 0, changes: 0 })
      void c.rotate(0.6, 0, true)
      for (let i = 0; i < 12; i++) {
        await new Promise((r) => setTimeout(r, 60))
        if (i > 1) seen.add(canvas.width)
      }
      await new Promise((r) => setTimeout(r, 2500))
      const after = canvas.width
      // Once more, there and back
      void c.rotate(-0.1, 0, true)
      await new Promise((r) => setTimeout(r, 3500))
      return { rest, moving: [...seen], after, ...window.__emptied }
    })
    await p.context().close()
    return widths
  }
  const fast = await turn({ 'homescape-quality-step': '0' })
  ok(fast.rest === 720 && fast.moving.every((w) => w === fast.rest) && fast.after === fast.rest, `A fast device draws just as many pixels while the camera moves (${fast.rest}, moving ${fast.moving.join(' ')}, after ${fast.after})`)
  const slow = await turn({ 'homescape-quality-step': '5' })
  ok(slow.rest === 360 && slow.moving.includes(288) && slow.after === 360, `A slow one draws fewer while it moves, and all of them again at rest (${slow.rest}, moving ${slow.moving.join(' ')}, after ${slow.after})`)
  ok(slow.changes > 0 && !slow.shown && !fast.changes, `When the resolution changes the canvas is never seen empty (${slow.changes} changes, seen empty ${slow.shown} times)`)
}

ok(!errors.length, `No errors in the console${errors.length ? `: ${[...new Set(errors)].slice(0, 3).join(' | ')}` : ''}`)
await b.close()
console.log(failures ? `${failures} failed` : 'All passed')
process.exit(failures ? 1 : 0)
