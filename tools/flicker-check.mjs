// Flicker regression test (user report with a video, December 2026: "the house still flickers", "the rug at the entrance and
// under the trees at the roads"). A phone measured in some frames only coarsely how far away things are, so what lies flat on
// the ground took turns with the floor below it. The same frame is drawn here with a fine and with a coarse (16 bit) depth
// buffer and has to look the same; the near plane that makes this possible (scene/nearPlane.ts) must not cut anything off;
// and the picture keeps its resolution while the camera moves. A phone also puts a frame aside in the middle and goes on
// with it, with one depth left for the four samples of a pixel ("it still flickers at the trees and the pool"): the frame is
// interrupted here at many places and has to look the same (scene/kit/layers.ts), and nothing may be sent to the graphics
// chip while it is drawn (scene/sendFirst.ts). In the sample home. Browsers on Android do not even get there: they draw the
// home into a picture with samples of its own (scene/ownSamples.ts), and where that does not work the browser smooths the
// edges as before. Run with the dev server open: `npm run check:flicker`
import { chromium } from 'playwright'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'

/** One part alone: `npm run check:flicker -- depth` (or torn, samples or resolution) */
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
    let other = null
    gl.bindFramebuffer = (t, f) => {
      if (t !== gl.READ_FRAMEBUFFER) other = f ?? null
      return bind(t, f ?? into)
    }
    // What is sent while the canvas is drawn: between the first and the last thing of a frame
    const sent = (gl.sent = { frames: 0, before: 0, middle: 0, what: [] })
    let [waiting, begun] = [[], false]
    const P = WebGL2RenderingContext.prototype
    gl.clear = (mask) => {
      if (!other) {
        // Whatever came after the last thing of a frame belongs to the next one
        sent.before += waiting.length
        ;[waiting, begun] = [[], false]
        sent.frames++
      }
      return P.clear.call(gl, mask)
    }
    for (const f of ['texImage2D', 'texSubImage2D'])
      gl[f] = (...a) => {
        if (begun && !other) waiting.push(`${f} ${a.at(-1)?.constructor?.name}`)
        else sent.before++
        return P[f].apply(gl, a)
      }
    // One color and one depth for all four samples of a pixel, as after a frame that was put aside
    let [count, tear, own] = [0, -1, null]
    let copy = null
    const program = () => {
      const p = gl.createProgram()
      const shader = (type, text) => {
        const s = gl.createShader(type)
        gl.shaderSource(s, `#version 300 es\n${text}`)
        gl.compileShader(s)
        gl.attachShader(p, s)
      }
      shader(gl.VERTEX_SHADER, 'void main() { vec2 p = vec2( ( gl_VertexID << 1 ) & 2, gl_VertexID & 2 ); gl_Position = vec4( p * 2.0 - 1.0, 0.0, 1.0 ); }')
      shader(
        gl.FRAGMENT_SHADER,
        'precision highp float; precision highp sampler2D; uniform sampler2D c; uniform sampler2D d; out vec4 o; void main() { ivec2 p = ivec2( gl_FragCoord.xy ); o = texelFetch( c, p, 0 ); gl_FragDepth = texelFetch( d, p, 0 ).r; }',
      )
      gl.linkProgram(p)
      return { p, c: gl.getUniformLocation(p, 'c'), d: gl.getUniformLocation(p, 'd'), vao: gl.createVertexArray() }
    }
    const interrupt = () => {
      const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight]
      const get = (k) => gl.getParameter(gl[k])
      const was = { program: get('CURRENT_PROGRAM'), vao: get('VERTEX_ARRAY_BINDING'), unit: get('ACTIVE_TEXTURE'), mask: get('DEPTH_WRITEMASK'), func: get('DEPTH_FUNC'), colors: get('COLOR_WRITEMASK'), view: get('VIEWPORT') }
      const flags = ['BLEND', 'CULL_FACE', 'DEPTH_TEST', 'POLYGON_OFFSET_FILL', 'SCISSOR_TEST'].map((k) => [gl[k], gl.isEnabled(gl[k])])
      const units = [14, 15].map((u) => {
        gl.activeTexture(gl.TEXTURE0 + u)
        return [u, get('TEXTURE_BINDING_2D'), get('SAMPLER_BINDING')]
      })
      copy ??= program()
      gl.disable(gl.SCISSOR_TEST)
      const f = gl.createFramebuffer()
      bind(gl.FRAMEBUFFER, f)
      const textures = [
        [gl.RGBA8, gl.COLOR_ATTACHMENT0],
        [gl.DEPTH_COMPONENT32F, gl.DEPTH_ATTACHMENT],
      ].map(([format, at], i) => {
        const t = gl.createTexture()
        gl.activeTexture(gl.TEXTURE0 + 14 + i)
        gl.bindTexture(gl.TEXTURE_2D, t)
        gl.bindSampler(14 + i, null)
        gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h)
        for (const k of ['MIN', 'MAG']) gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${k}_FILTER`], gl.NEAREST)
        gl.framebufferTexture2D(gl.FRAMEBUFFER, at, gl.TEXTURE_2D, t, 0)
        return t
      })
      bind(gl.READ_FRAMEBUFFER, own)
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST)
      bind(gl.FRAMEBUFFER, own)
      gl.useProgram(copy.p)
      gl.bindVertexArray(copy.vao)
      gl.uniform1i(copy.c, 14)
      gl.uniform1i(copy.d, 15)
      for (const [k] of flags) gl[k === gl.DEPTH_TEST ? 'enable' : 'disable'](k)
      gl.depthMask(true)
      gl.depthFunc(gl.ALWAYS)
      gl.colorMask(true, true, true, true)
      gl.viewport(0, 0, w, h)
      P.drawArrays.call(gl, gl.TRIANGLES, 0, 3)
      for (const [u, t, s] of units) {
        gl.activeTexture(gl.TEXTURE0 + u)
        gl.bindTexture(gl.TEXTURE_2D, t)
        gl.bindSampler(u, s)
      }
      for (const [k, on] of flags) gl[on ? 'enable' : 'disable'](k)
      gl.useProgram(was.program)
      gl.bindVertexArray(was.vao)
      gl.activeTexture(was.unit)
      gl.depthMask(was.mask)
      gl.depthFunc(was.func)
      gl.colorMask(...was.colors)
      gl.viewport(...was.view)
      gl.deleteFramebuffer(f)
      for (const t of textures) gl.deleteTexture(t)
    }
    for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'])
      gl[f] = (...a) => {
        if (!other) {
          begun = true
          sent.middle += waiting.length
          sent.what.push(...waiting)
          waiting = []
          if (into && count++ === tear) interrupt()
        }
        return P[f].apply(gl, a)
      }
    /** Draws with this depth buffer; the picture as bytes. at: interrupted before the thing with this number. gl.count: how many things were drawn */
    gl.drawInto = (bits, draw, at = -1) => {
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
      const four = make(4, bits === 16 ? gl.DEPTH_COMPONENT16 : gl.DEPTH_COMPONENT32F)
      into = own = four.f
      count = 0
      tear = at
      draw()
      gl.count = count
      tear = -1
      into = null
      gl.disable(gl.SCISSOR_TEST)
      const flat = make(0, 0)
      bind(gl.READ_FRAMEBUFFER, four.f)
      bind(gl.DRAW_FRAMEBUFFER, flat.f)
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST)
      const px = new Uint8Array(w * h * 4)
      bind(gl.FRAMEBUFFER, flat.f)
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px)
      four.free()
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

/** agent: the name of the browser; home: the sample home; broken: something its graphics chip does not do (code for the page). As many pixels as on a phone (quality.ts > STEPS) */
const device = async ({ width = 360, height = 640, scale = 1.5, store = {}, agent, home = true, broken } = {}) => {
  // Reduced motion: the camera does not fly to the sample home, and the roof is there or gone at once
  const ctx = await b.newContext({ viewport: { width, height }, deviceScaleFactor: scale, hasTouch: true, locale: 'en', reducedMotion: 'reduce', ...(agent ? { userAgent: agent } : {}) })
  if (broken) await ctx.addInitScript(broken)
  await ctx.addInitScript(buffers)
  await ctx.addInitScript(emptied)
  await ctx.addInitScript((store) => {
    if (localStorage.getItem('homescape-lang')) return
    const street = JSON.stringify({ cars: false, walkers: false, kids: false })
    for (const [k, v] of Object.entries({ 'homescape-lang': 'en', 'homescape-hint-controls': '1', 'homescape-street': street, 'homescape-people': '0', 'homescape-labels': '0', 'homescape-panel': JSON.stringify({ open: false }), 'homescape-samples': 'browser', 'homescape-quality-step': '2', ...store }))
      localStorage.setItem(k, v)
  }, store)
  const p = await ctx.newPage()
  p.setDefaultTimeout(20_000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)))
  await p.goto(BASE)
  await p.waitForSelector('body[data-ready="1"]', { timeout: 60_000 })
  if (home) await p.evaluate(() => window.__homescape.loadDemo('american'))
  // The camera stands still
  await p.evaluate(async () => {
    const { controls: c } = await window.__homescape.three()
    for (let still = 0, i = 0; still < 15 && i < 250; i++) {
      await new Promise((r) => setTimeout(r, 100))
      still = (await window.__homescape.homeFlight()).stage === 'idle' && !c.active ? still + 1 : 0
    }
  })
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

const p = part('depth') || part('torn') ? await device({ store: { 'homescape-roof-v2': 'off' } }) : null

if (part('torn')) {
  // The film on the TV and whoever is at home change with every frame
  const sent = await p.evaluate(async () => {
    const { gl } = await window.__homescape.three()
    const { sent } = gl.getContext()
    Object.assign(sent, { frames: 0, before: 0, middle: 0, what: [] })
    for (let i = 0; i < 150 && sent.frames < 25; i++) await new Promise((r) => setTimeout(r, 100))
    return { ...sent, what: [...new Set(sent.what)] }
  })
  ok(sent.frames >= 5 && sent.before >= 5 && !sent.middle, `Everything that changes is sent before a frame begins, nothing in the middle of it (${sent.frames} frames, ${sent.before} sent before, ${sent.middle} in the middle${sent.what.length ? `: ${sent.what.join(', ')}` : ''})`)

  /** Interrupts the frame at these shares of it: how much of the picture changes strongly (percent), and the spots that do by so much */
  const torn = await p.evaluate(async (shares) => {
    const { gl, scene, camera } = await window.__homescape.three()
    const at = gl.getContext()
    const draw = () => {
      gl.setRenderTarget(null)
      gl.render(scene, camera)
    }
    const whole = at.drawInto(32, draw)
    const [w, h, things] = [at.drawingBufferWidth, at.drawingBufferHeight, at.count]
    const box = document.querySelector('canvas').getBoundingClientRect()
    // What lies flat on the ground, a centimeter or two above it
    const level = window.__homescape.getState().layout.layout.levels[0]
    const spots = level.items
      .filter((i) => ['pool', 'streetTree', 'doormat', 'hotTub', 'rug'].includes(i.kind))
      .map((i) => {
        const beside = i.kind === 'streetTree' ? 0.2 : 0
        const q = window.__homescape.project(i.x + beside, i.kind === 'hotTub' ? 0.82 : 0.02, i.z + beside)
        return { kind: i.kind, x: Math.round(((q.x - box.x) / box.width) * w), y: h - 1 - Math.round(((q.y - box.y) / box.height) * h) }
      })
      .filter((q) => q.x > 3 && q.x < w - 4 && q.y > 3 && q.y < h - 4)
      // Not where the edge of something that stands in front runs through it
      .filter((q) => {
        const near = [-1, 0, 1].flatMap((j) => [-1, 0, 1].map((i) => whole.slice(((q.y + j) * w + q.x + i) * 4, ((q.y + j) * w + q.x + i) * 4 + 3)))
        return [0, 1, 2].every((k) => Math.max(...near.map((c) => c[k])) - Math.min(...near.map((c) => c[k])) < 90)
      })
    /** Largest change of a color channel, averaged over 3 x 3 pixels */
    const change = (a, b, x, y) => {
      let most = 0
      for (let k = 0; k < 3; k++) {
        let sum = 0
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) sum += a[((y + j) * w + x + i) * 4 + k] - b[((y + j) * w + x + i) * 4 + k]
        most = Math.max(most, Math.abs(sum) / 9)
      }
      return most
    }
    return {
      things,
      spots: spots.length,
      kinds: new Set(spots.map((q) => q.kind)).size,
      cuts: shares.map((share) => {
        const other = at.drawInto(32, draw, Math.round(things * share))
        let strong = 0
        for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (change(whole, other, x, y) > 30) strong++
        return { share, strong: (strong / (w * h)) * 100, bad: spots.map((q) => [`${q.kind} ${q.x},${h - 1 - q.y}`, Math.round(change(whole, other, q.x, q.y))]).filter(([, d]) => d > 12) }
      }),
    }
  }, [0.03, 0.07, 0.12, 0.18, 0.25, 0.35, 0.5, 0.65, 0.8])
  const most = Math.max(...torn.cuts.map((c) => c.strong))
  const bad = torn.cuts.filter((c) => c.bad.length)
  ok(most < 0.05, `A frame that is put aside in the middle and gone on with later looks the same, wherever that happens (${torn.cuts.length} places in ${torn.things} things, at most ${most.toFixed(3)}% of the picture change strongly)`)
  ok(torn.spots > 6 && torn.kinds > 2 && !bad.length, `The water of the pool, the soil under the trees, mats and rugs keep their color in it (${torn.spots} spots${bad.length ? `; ${bad.map((c) => `at ${c.share}: ${c.bad.map((q) => q.join(' ')).join(', ')}`).join(' | ')}` : ''})`)
}

if (part('depth')) {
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
}
await p?.context().close()

/* ---------- 2. samples of its own, where the browser would lose them ---------- */

if (part('samples')) {
  const KHTML = 'AppleWebKit/537.36 (KHTML, like Gecko)'
  const PHONE = `Mozilla/5.0 (Linux; Android 10; K) ${KHTML} Chrome/143.0.0.0 Mobile Safari/537.36`
  const LINUX = `Mozilla/5.0 (X11; Linux x86_64) ${KHTML} Chrome/143.0.0.0 Safari/537.36`
  // By the device alone
  const store = { 'homescape-samples': '', 'homescape-roof-v2': 'off' }
  const q = await device({ agent: PHONE, home: false, store })
  const who = [
    ['a phone', PHONE, 5, true],
    ['a tablet that asks for the page of a computer', LINUX, 5, true],
    ['a kiosk browser', `Mozilla/5.0 (Linux; Android 12; SM-T500 Build/SP1A.210812.016; wv) ${KHTML} Version/4.0 Chrome/120.0.0.0 Safari/537.36`, 5, true],
    ['a computer with Linux', LINUX, 0, false],
    ['a laptop with a touch screen', `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${KHTML} Chrome/143.0.0.0 Safari/537.36`, 10, false],
    ['an iPad', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', 5, false],
  ]
  const wrong = []
  for (const [name, agent, touch, own] of who) if ((await q.evaluate(([a, t]) => window.__homescape.samples(a, t), [agent, touch])).own !== own) wrong.push(name)
  ok(!wrong.length, `Devices with Android draw the home into a picture of its own, others leave it to the browser (${who.length} devices${wrong.length ? `, wrong: ${wrong.join(', ')}` : ''})`)

  /** Draws a frame and says where its things went: into a picture with 4 samples and a fine depth, straight onto the canvas, into others (shadows) */
  const frame = (p) =>
    p.evaluate(async () => {
      const { gl, scene, camera } = await window.__homescape.three()
      const c = gl.getContext()
      const seen = { own: 0, canvas: 0, others: 0, put: 0 }
      const names = ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'blitFramebuffer']
      const was = names.map((f) => c[f])
      names.forEach((f, i) => {
        c[f] = (...a) => {
          const into = c.getParameter(c.DRAW_FRAMEBUFFER_BINDING)
          if (f === 'blitFramebuffer') seen.put += into ? 0 : 1
          else seen[!into ? 'canvas' : c.getParameter(c.SAMPLES) === 4 && c.getParameter(c.DEPTH_BITS) >= 24 ? 'own' : 'others']++
          return was[i].apply(c, a)
        }
      })
      gl.render(scene, camera)
      names.forEach((f, i) => (c[f] = was[i]))
      return { ...(await window.__homescape.samples()), ...seen, error: c.getError(), smooth: c.getContextAttributes().antialias, size: [gl.domElement.width, gl.domElement.height] }
    })
  const f = await frame(q)
  ok(f.own > 50 && !f.canvas && f.put === 1 && !f.error, `All things of a frame go into that picture, with 4 samples and a depth of 24 bits, and then it goes onto the canvas (${f.own} things, ${f.canvas} past it, put there ${f.put} time)`)
  ok(f.off >= 0 && f.off < 0.02, `It is the same picture as without it (${(f.off * 100).toFixed(1)}% differ)`)
  await q.setViewportSize({ width: 640, height: 360 })
  await q.waitForTimeout(900)
  const g = await frame(q)
  ok(g.width > g.height && g.width === g.size[0] && g.height === g.size[1] && g.own > 50, `It always has the size of the canvas (${f.size.join(' x ')}, turned ${g.width} x ${g.height})`)
  // Without shadows it is the first thing that is drawn at all
  await q.evaluate(() => localStorage.setItem('homescape-quality', 'lite'))
  await q.reload()
  await q.waitForSelector('body[data-ready="1"]', { timeout: 60_000 })
  const l = await frame(q)
  ok(l.own > 50 && !l.canvas && !l.others && l.off >= 0 && l.off < 0.02, `The same in the Lite quality, without shadows (${l.own} things, ${(l.off * 100).toFixed(1)}% differ)`)
  await q.context().close()

  // A chip that puts nothing onto the canvas: the page notices it with the first picture, and remembers it
  const r = await device({ agent: PHONE, home: false, store, broken: () => (WebGL2RenderingContext.prototype.blitFramebuffer = function () {}) })
  const h = await frame(r)
  await r.reload()
  await r.waitForSelector('body[data-ready="1"]', { timeout: 60_000 })
  const again = await frame(r)
  ok(h.off > 0.3 && [h, again].every((x) => x.smooth && x.canvas > 50 && !x.own) && !again.made, `Where that does not work the browser smooths the edges as before, after a reload right away (${(h.off * 100).toFixed(0)}% differed, ${h.canvas} things straight onto the canvas)`)
  await r.context().close()
}

/* ---------- 3. the resolution while the camera moves ---------- */

if (part('resolution')) {
  /** Widths of the canvas while the camera is turned, and at rest afterwards */
  const turn = async (store) => {
    const p = await device({ width: 360, height: 400, scale: 2, home: false, store: { 'homescape-roof-v2': 'off', ...store } })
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
