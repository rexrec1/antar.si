// The sample home on a clock of its own, for pictures that do not depend on how fast this computer draws them: a frame comes
// when the script asks for it, and nothing moves in between. Used by the video (tools/promo-x.mjs) and by the pictures of the
// README (tools/readme-media.mjs). Needs a dev server that was just started, without HA_URL.
//
// openStage(browser, options) opens the page and gives back what one can do there: s.look([x, y, z, to x, y, z]) places the
// camera, s.step() draws one frame, s.pass(s) and s.wait(s) let time go by, s.sun(elevation, azimuth) moves the sun, s.set and
// s.call change the devices, s.tap and s.press touch the interface.

export const errors = []

export async function openStage(
  browser,
  { base = 'http://localhost:5190/', width = 1280, height = 720, scale = 1, fps = 24, lang = 'en', time = '2026-10-27T18:40:00', theme = 'night', roof = 'off', panel = false, names = false, edit = false, css = '' },
) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, locale: lang, timezoneId: 'UTC', hasTouch: true })
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  await p.clock.install({ time: new Date(`${time}Z`) })
  await p.addInitScript(
    ([lang, scale, roof, panel, names]) => {
      const kept = { lang, 'hint-controls': '1', labels: '0', names, quality: 'high', capture: scale, 'roof-v2': roof, panel: JSON.stringify({ open: panel }) }
      for (const [k, v] of Object.entries(kept)) localStorage.setItem(`homescape-${k}`, String(v))
      // One picture for every frame of the video: what waits for the next frame runs when the recorder says so
      const waiting = new Map()
      let n = 0
      let own = false
      const [raf, stop] = [window.requestAnimationFrame.bind(window), window.cancelAnimationFrame.bind(window)]
      window.requestAnimationFrame = (f) => (own ? (waiting.set(--n, f), n) : raf(f))
      window.cancelAnimationFrame = (id) => (id < 0 ? waiting.delete(id) : stop(id))
      // Frames nobody will see are worked out but not painted. Small pictures of their own are: what the home mirrors of a
      // light that has changed is made once (scene/environment.ts) and would stay empty
      const web = WebGL2RenderingContext.prototype
      const { bindFramebuffer, viewport } = web
      web.bindFramebuffer = function (to, buffer) {
        if (to !== this.READ_FRAMEBUFFER) this.__into = buffer
        bindFramebuffer.call(this, to, buffer)
      }
      web.viewport = function (x, y, w, h) {
        this.__size = w * h
        viewport.call(this, x, y, w, h)
      }
      for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
        const draw = web[name]
        web[name] = function (...a) {
          if (!window.__dry || (this.__into && this.__size < 4e5)) draw.apply(this, a)
        }
      }
      window.__own = () => (own = true)
      window.__frame = (dry) => {
        window.__dry = dry
        const all = [...waiting.values()]
        waiting.clear()
        const now = performance.now()
        for (const f of all) f(now)
        // Transitions and animations of the style sheets follow the same clock
        for (const a of document.getAnimations()) {
          if (a.__from === undefined) {
            a.pause()
            a.__from = now - (Number(a.currentTime) || 0)
          }
          const end = a.effect?.getComputedTiming().endTime ?? 0
          if (Number.isFinite(end) && now - a.__from >= end) a.finish()
          else a.currentTime = now - a.__from
        }
      }
    },
    [lang, scale, roof, panel, names ? '1' : '0'],
  )
  await p.goto(base)
  await p.waitForSelector('body[data-ready="1"]', { timeout: 120_000 })
  const hook = (fn, ...a) => p.evaluate(([f, args]) => window.__homescape[f](...args), [fn, a])
  await p.evaluate(async () => {
    // The modules of the running app (same address, same copy)
    const camera = await import('/src/scene/camera.ts')
    window.__cam = camera.cameraApi
    window.__view = camera.useView
    window.__plan = (await import('/src/model/layoutStore.ts')).useLayout
    window.__shadows = (await import('/src/scene/frame.ts')).markShadows
    window.__shapes = (await import('/src/scene/humanShape.ts')).shapesPending
    window.__homescape.loadDemo('american', true)
    // Its flag would hang in front of the house
    window.__plan.getState().deleteItemAnywhere('us-g-flagpole-1')
  })
  await hook('setTheme', theme)
  await p.addStyleTag({
    content: `body[data-bare] *{visibility:hidden}
body[data-bare] canvas,body[data-bare] #promo,body[data-bare] #promo *{visibility:visible}
#promo{position:fixed;inset:0;pointer-events:none;z-index:2147483647;font-family:var(--font-sans)}
#promo-touch{position:fixed;left:0;top:0;width:54px;height:54px;margin:-27px 0 0 -27px;border-radius:50%;background:rgba(255,255,255,.62);border:2.5px solid #fff;box-shadow:0 0 0 1px rgba(20,24,40,.2),0 8px 24px rgba(0,0,0,.4);opacity:0}
#promo-ring{position:fixed;left:0;top:0;width:76px;height:76px;margin:-38px 0 0 -38px;border-radius:50%;border:4px solid #fff;box-shadow:0 0 18px rgba(255,255,255,.6);opacity:0}
${css}`,
  })
  await p.evaluate(() => {
    const o = document.createElement('div')
    o.id = 'promo'
    o.innerHTML = '<div id="promo-ring"></div><div id="promo-touch"></div>'
    document.body.append(o)
  })
  if (edit) {
    // The build bar draws a picture of every card first: until all the cards one sees have theirs. The camera looks away
    // from the home meanwhile, or every frame of it would hold them up
    await hook('setMode', 'edit')
    await p.waitForFunction(() => window.__plan.getState().mode === 'edit')
    await p.waitForTimeout(2000)
    await p.evaluate(() => window.__cam.look(500, 2, 500, 600, 2, 600))
    await p.waitForFunction(() => [...document.querySelectorAll('[data-wheel-row="cards"] > *')].slice(0, 15).every((card) => card.querySelector('img')), null, { timeout: 1_500_000 })
  }
  // People take their places, their shapes are made
  await p.waitForTimeout(3000)
  await p.waitForFunction(() => !window.__shapes(), null, { timeout: 120_000 })
  await p.clock.pauseAt(new Date(await p.evaluate(() => Date.now() + 2000)))
  // Loading takes as long as it takes: the clock on the wall starts at the time the shot asks for
  await p.clock.setSystemTime(new Date(`${time}Z`))
  await p.evaluate(() => window.__own())
  const cdp = await ctx.newCDPSession(p)

  let clock = 0
  let frames = 0
  const s = { p, hook, seen: {} }
  /** The clock goes on by one frame of the video */
  s.step = async (dry = false) => {
    frames += 1
    const to = Math.round((frames * 1000) / fps)
    await p.clock.runFor(to - clock)
    clock = to
    await p.evaluate((d) => window.__frame(d), dry)
  }
  /** Time that passes unseen; afterwards the shadows are drawn anew */
  s.pass = async (sec) => {
    for (let i = 0; i < Math.round(sec * fps); i++) await s.step(true)
    await p.evaluate(() => window.__shadows(4))
    for (let i = 0; i < 3; i++) await s.step()
  }
  /** Until an element is there: parts of the app are only loaded when they are opened, and nothing happens while the clock stands still */
  s.until = async (selector) => {
    for (let i = 0; i < 400; i++) {
      if (await p.locator(selector).count()) return
      await s.step(true)
      await p.evaluate(() => new Promise((ok) => new MessageChannel().port1.postMessage(ok())))
    }
    throw new Error(`${selector} did not come`)
  }
  s.look = (c) => p.evaluate((c) => window.__cam.look(...c), c)
  s.view = (fn, ...a) => p.evaluate(([f, a]) => window.__view.getState()[f](...a), [fn, a])
  s.plan = (fn, ...a) => p.evaluate(([f, a]) => void window.__plan.getState()[f](...a), [fn, a])
  s.press = (selector) => p.evaluate((q) => document.querySelector(q).click(), selector)
  s.call = (domain, service, id, data = {}) => hook('call', domain, service, { entity_id: id, ...data })
  s.set = (id, state, attributes) =>
    p.evaluate(([id, state, attributes]) => {
      const e = window.__homescape.entity(id)
      window.__homescape.setEntity({ ...e, state, attributes: { ...e.attributes, ...attributes }, last_changed: new Date().toISOString() })
    }, [id, state, attributes ?? {}])
  /** The sun stands there (degrees); needs the theme 'auto' */
  s.sun = async (elevation, azimuth) => {
    await hook('sunlight', true)
    await hook('setEntity', { entity_id: 'sun.sun', state: elevation > -0.833 ? 'above_horizon' : 'below_horizon', attributes: { friendly_name: 'Sun', elevation, azimuth } })
    await s.pass(1)
  }
  /** Nobody moved for an hour: people stay where they are, whatever the sensors of the sample home do by themselves */
  s.quiet = () =>
    p.evaluate(() => {
      const h = window.__homescape
      const old = new Date(Date.now() - 36e5).toISOString()
      for (const id of h.entityIds()) {
        const e = h.entity(id)
        if (!/^(light|switch|binary_sensor)\.us_/.test(id) || e.last_changed < old) continue
        h.setEntity({ ...e, state: /motion|occupancy|presence/.test(e.attributes.device_class ?? '') ? 'off' : e.state, last_changed: old, last_updated: old })
      }
    })
  /** Seconds in which people go on with what they do, unseen */
  s.wait = async (sec) => {
    for (let i = 0; i < Math.round(sec * fps); i++) {
      if (i % fps === 0) await s.quiet()
      await s.step(true)
    }
  }
  /** Somebody large in the picture has a finer shape, made in the background when it is first needed: look at everybody once and wait for it */
  s.visit = async () => {
    for (const q of (await hook('people')).persons) {
      if (q.pose === 'away') continue
      await s.look([q.x + 1, 1.5, q.z + 1.5, q.x, 1.1, q.z])
      // The camera is there in the next frame
      for (let i = 0; i < 2; i++) await s.step(true)
    }
    for (let i = 0; i < 240 && (await p.evaluate(() => window.__shapes())); i++) await new Promise((r) => setTimeout(r, 500))
  }
  s.lights = (on, ids) => Promise.all(ids.map((id) => s.call('light', on ? 'turn_on' : 'turn_off', `light.us_${id}`)))
  /** Where something is on the screen: a point of the home [x, y, z], an element, or worked out */
  s.at = async (to) => {
    if (Array.isArray(to)) return hook('project', ...to)
    if (typeof to === 'function') return to(s)
    // What was pressed may be gone by now
    const b = (await p.locator(to).count()) && (await p.locator(to).first().boundingBox())
    if (b) s.seen[to] = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    return s.seen[to]
  }
  /** A tap of a finger. Both halves at once: a picture takes longer to draw than a long press */
  s.tap = async ({ x, y }) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  s.close = () => ctx.close()
  return s
}
