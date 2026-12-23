// The promo video of the sample home (1920x1080 MP4 with music, 52 s) for the README, the demo page and feeds: hard cuts on
// the beat of the music and a caption on every shot, since feeds play videos without sound.
//
// Every shot is recorded by itself, frame by frame on a clock that stands still in between (page.clock), so it is smooth
// however slowly the scene is drawn; a computer without a graphics card needs about an hour for all of them. What is touched
// is really touched: the app does what the video shows. Captions, music and sounds are added at the end: a new text needs
// no new recording. The music and the sounds are the app's own
// (public/sounds). Run it against a dev server that was just started and has no HA_URL (automated browsers use the sample
// data anyway); needs ffmpeg.
//
//   npm run promo:x                    records what is missing in shots/promo and joins everything to shots/promo-x-en.mp4
//   npm run promo:x -- lamps family    records these shots again, then joins
//   PROMO_LANG=sl npm run promo:x      in another language (TEXT below); only the shots that show the interface are recorded again
//   DRAFT=1 npm run promo:x            small and at 3 pictures a second, to look at the shots
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'
const LANG = process.env.PROMO_LANG ?? 'en'
const DRAFT = Boolean(process.env.DRAFT)
const DIR = DRAFT ? 'shots/promo/draft' : 'shots/promo'
const OUT = process.env.PROMO_OUT ?? `${DRAFT ? DIR : 'shots'}/promo-x-${LANG}.mp4`
const [W, H] = [1280, 720]
/** Pixels per CSS pixel; frames per second of the clock, and how many of them are kept */
const SCALE = DRAFT ? 0.5 : 1.5
const FPS = 24
const EVERY = DRAFT ? 8 : 1

/** Music at 120 beats a minute (public/sounds/music-4.m4a): a bar is 2 s, the first one starts here (s) */
const MUSIC = { file: 'public/sounds/music-4.m4a', from: 0.964 }

const TEXT = {
  en: {
    open: 'Your Home Assistant as a living 3D home',
    lamps: 'Tap a lamp and the real one turns on',
    camera: 'Tap a camera and see it live',
    family: 'Your family moves in by itself, teenagers too',
    color: 'Every light in every color',
    weather: 'The weather outside is the real one',
    walk: 'Walk through your own home',
    build: 'Build and furnish it like in a game',
    night: '“Good night”: one press for the whole house',
    claim: 'Your home in 3D on the tablet on your wall',
    install: 'Install in Home Assistant',
    free: 'Free and open source',
  },
  sl: {
    open: 'Tvoj Home Assistant kot živ 3D-dom',
    lamps: 'Dotakni se luči in prižge se prava',
    camera: 'Dotakni se kamere in glej v živo',
    family: 'Družina se doda sama, tudi najstniki',
    color: 'Vsaka luč v vsaki barvi',
    weather: 'Zunaj je pravo vreme',
    walk: 'Sprehodi se po svojem domu',
    build: 'Zgradi in opremi ga kot v igri',
    night: '»Lahko noč«: en pritisk za vso hišo',
    claim: 'Tvoj dom v 3D na tablici na steni',
    install: 'Namesti v Home Assistant',
    free: 'Brezplačno in odprtokodno',
  },
}
const SITE = 'rexrec1.github.io/antar.si'
const say = TEXT[LANG] ?? TEXT.en

const mix = (a, b, t) => a + (b - a) * t
const clamp = (x) => Math.min(1, Math.max(0, x))
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/** The values at time t on a smooth curve through the points [t, ...values]; two points at the same time are a cut */
function curve(points, t) {
  const i = Math.max(0, points.findLastIndex(([at]) => at <= t))
  const [before, a, b, after] = [points[i - 1], points[i], points[i + 1], points[i + 2]]
  if (!b || b[0] === a[0]) return a.slice(1)
  const [d, u] = [b[0] - a[0], (t - a[0]) / (b[0] - a[0])]
  return a.slice(1).map((v, j) => {
    const slope = (p, q) => (q[j + 1] - p[j + 1]) / (q[0] - p[0])
    const s = slope(a, b)
    const from = before && before[0] < a[0] ? (slope(before, a) + s) / 2 : s
    const to = after && after[0] > b[0] ? (s + slope(b, after)) / 2 : s
    return v * (1 + 2 * u) * (1 - u) ** 2 + from * d * u * (1 - u) ** 2 + b[j + 1] * u * u * (3 - 2 * u) + to * d * u * u * (u - 1)
  })
}

/* ---------- the stage: the app on a clock of its own ---------- */

const errors = []

async function openStage(browser, { time = '2026-10-27T18:40:00', theme = 'night', roof = 'off', panel = false, names = false, edit = false, css = '' }) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE, locale: LANG, timezoneId: 'UTC', hasTouch: true })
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
      // Frames nobody will see are worked out but not painted
      for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
        const draw = WebGL2RenderingContext.prototype[name]
        WebGL2RenderingContext.prototype[name] = function (...a) {
          if (!window.__dry) draw.apply(this, a)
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
    [LANG, SCALE, roof, panel, names ? '1' : '0'],
  )
  await p.goto(BASE)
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
    // The build bar draws a picture of every card first: until all the cards one sees have theirs
    await hook('setMode', 'edit')
    await p.waitForFunction(() => window.__plan.getState().mode === 'edit')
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
    const to = Math.round((frames * 1000) / FPS)
    await p.clock.runFor(to - clock)
    clock = to
    await p.evaluate((d) => window.__frame(d), dry)
  }
  /** Time that passes unseen; afterwards the shadows are drawn anew */
  s.pass = async (sec) => {
    for (let i = 0; i < Math.round(sec * FPS); i++) await s.step(true)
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
    for (let i = 0; i < Math.round(sec * FPS); i++) {
      if (i % FPS === 0) await s.quiet()
      await s.step(true)
    }
  }
  /** Somebody large in the picture has a finer shape, made in the background when it is first needed: look at everybody once and wait for it */
  s.visit = async () => {
    for (const q of (await hook('people')).persons) {
      if (q.pose === 'away') continue
      await s.look([q.x + 1, 1.5, q.z + 1.5, q.x, 1.1, q.z])
      await s.step(true)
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

/* ---------- recording ---------- */

/**
 * The finger at time t. touches: { at, to } a tap, { at, to, hold, along } a drag of so many seconds: along(s, k) is where the
 * finger is after the share k of it; { still: true } only shows the finger.
 */
async function finger(s, touches, t) {
  if (!touches) return null
  const last = touches.at(-1)
  const [from, until] = [touches[0].at - 0.45, last.at + (last.hold ?? 0) + 0.4]
  if (t < from || t > until) return { alpha: 0 }
  const alpha = clamp((t - from) / 0.2) * clamp((until - t) / 0.2)
  const spot = (x, k) => (x.along ? x.along(s, k) : s.at(x.to))
  const i = touches.findLastIndex((x) => t >= x.at)
  const [now, next] = [touches[i], touches[i + 1]]
  if (!now) {
    const [q, u] = [await spot(touches[0], 0), ease(clamp((t - from) / 0.45))]
    return { x: q.x + 60 * (1 - u), y: q.y + 90 * (1 - u), alpha }
  }
  const press = t - now.at
  const end = now.at + (now.hold ?? 0.12)
  if (t <= end) return { ...(await spot(now, now.hold ? ease(clamp(press / now.hold)) : 1)), alpha, press, down: now }
  const a = await spot(now, 1)
  if (!next) return { ...a, alpha, press }
  const [b, u] = [await spot(next, 0), ease(clamp((t - end) / (next.at - end)))]
  return { x: mix(a.x, b.x, u), y: mix(a.y, b.y, u), alpha, press }
}

async function record(browser, id, file) {
  const shot = SHOTS[id]
  const s = await openStage(browser, { ...shot.stage, css: `${(shot.show ?? []).map((q) => `body[data-bare] ${q},body[data-bare] ${q} *{visibility:visible}`).join('\n')}\n${shot.css ?? ''}` })
  await s.p.evaluate((x) => document.body.toggleAttribute('data-bare', x), !shot.whole)
  await s.visit()
  if (shot.camera) await s.look(curve(shot.camera, 0))
  await shot.before?.(s)
  if (shot.camera) {
    // Whoever has come meanwhile
    await s.visit()
    await s.look(curve(shot.camera, 0))
  }
  await s.pass(shot.rest ?? 0.5)
  const tmp = file.replace('.mp4', '.tmp.mp4')
  const args = ['-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS / EVERY), '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '10', '-pix_fmt', 'yuv420p', tmp]
  const ffmpeg = spawn('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: ['pipe', 'inherit', 'inherit'] })
  const done = new Promise((ok, bad) => ffmpeg.on('close', (code) => (code ? bad(new Error(`ffmpeg ended with ${code}`)) : ok())))
  const events = [...(shot.events ?? [])]
  let held = null
  let pressed = null
  for (let k = 0; k < Math.round(shot.seconds * FPS); k++) {
    const t = k / FPS
    while (events.length && t >= events[0][0]) await events.shift()[1](s)
    if (shot.camera) await s.look(curve(shot.camera, t))
    await shot.each?.(s, t)
    const f = await finger(s, shot.touches, t)
    if (held && f?.down !== held) {
      held = null
      await s.p.mouse.up()
      await s.p.mouse.move(W - 2, H / 2)
    }
    if (f?.down && !f.down.still) {
      if (f.down !== pressed) {
        pressed = f.down
        if (!pressed.hold) await s.tap(f)
        else {
          held = pressed
          await s.p.mouse.move(f.x, f.y)
          await s.p.mouse.down()
        }
      } else if (held) await s.p.mouse.move(f.x, f.y)
    }
    const kept = k % EVERY === 0
    if (f && kept)
      await s.p.evaluate((f) => {
        const [dot, ring] = ['promo-touch', 'promo-ring'].map((x) => document.getElementById(x))
        dot.style.opacity = f.alpha
        if (f.x === undefined) return void (ring.style.opacity = 0)
        dot.style.transform = `translate(${f.x}px, ${f.y}px) scale(${f.down ? 0.84 : 1})`
        const r = f.press === undefined ? 1 : Math.min(1, f.press / 0.5)
        ring.style.opacity = f.alpha * 0.9 * (1 - r)
        ring.style.transform = `translate(${f.x}px, ${f.y}px) scale(${0.6 + r})`
      }, { ...f, down: Boolean(f.down) })
    await s.step(!kept && !shot.wet)
    if (kept) {
      const picture = await s.p.screenshot({ type: 'jpeg', quality: 96 })
      if (!ffmpeg.stdin.write(picture)) await new Promise((r) => ffmpeg.stdin.once('drain', r))
    }
  }
  ffmpeg.stdin.end()
  await done
  renameSync(tmp, file)
  await s.close()
}

/* ---------- the shots ---------- */

const DAY = { time: '2026-10-27T10:30:00', theme: 'day' }

/**
 * seconds (a bar of the music is 2 s); stage: how the app starts; camera: [time, from x y z, to x y z]; touches: what the
 * finger does; events: [time, what happens]; sounds: [time, name in samples.json, loudness, seconds of a loop]. show: parts
 * of the interface that are in the picture (whole: all of it); such a shot is recorded for every language.
 */
const SHOTS = {
  // The closed house in the evening: its windows light up one after another, then it opens like a dollhouse
  open: {
    seconds: 6,
    stage: { roof: 'on' },
    camera: [
      [0, -4.5, 4.9, 26.5, 0.6, 2.9, 5],
      [2.1, 0.6, 6, 27, 1.4, 2.4, 5],
      [6, 11.5, 15, 21.5, 2.6, 0.2, 4.2],
    ],
    before: async (s) => {
      s.dark = await s.p.evaluate(() => window.__homescape.entityIds().filter((e) => e.startsWith('light.us_') && !/porch|garden|street|deck|pool/.test(e)).map((e) => e.slice(9)))
      s.lit = await s.p.evaluate((ids) => ids.filter((e) => window.__homescape.entity(`light.us_${e}`).state === 'on'), s.dark)
      await s.lights(false, s.dark)
    },
    events: [
      [0.25, (s) => s.lights(true, ['living_floor_lamp', 'living_table_lamp', 'living_downlights'])],
      [0.5, (s) => s.lights(true, ['office_track', 'office_desk_lamp'])],
      [0.75, (s) => s.lights(true, ['master_headboard', 'master_bedside_left', 'master_fan_light'])],
      [1, (s) => s.lights(true, ['ethan_rgb', 'ethan_led', 'ethan_panels'])],
      [1.25, (s) => s.lights(true, ['reading_lamp', 'upstairs_hall', 'stairs', 'foyer_chandelier'])],
      [1.5, (s) => s.lights(true, ['bonus', 'bonus_neon'])],
      [1.75, (s) => s.lights(true, s.lit)],
      [2, (s) => s.view('setRoof', 'off')],
    ],
    sounds: [[0.25, 'click', 0.5], [0.5, 'click', 0.5], [0.75, 'click', 0.5], [1, 'click', 0.5], [1.25, 'click', 0.5], [1.5, 'click', 0.5], [1.75, 'click', 0.5]],
  },

  // The living room: every tap lights another lamp
  lamps: {
    seconds: 4,
    camera: [
      [0, -5.8, 5.2, 14.3, -4.9, 0.5, 7.8],
      [4, -3.8, 4.8, 13.7, -4.7, 0.6, 7.8],
    ],
    before: (s) => s.lights(false, ['living_floor_lamp', 'living_table_lamp', 'living_downlights', 'foyer_chandelier']),
    touches: [
      { at: 0.5, to: [-3.55, 1.45, 9.4] },
      { at: 1.5, to: [-6.55, 0.8, 9.45] },
      { at: 2.5, to: [-4, 2.58, 9] },
    ],
    sounds: [[0.5, 'click', 1], [1.5, 'click', 1], [2.5, 'click', 1]],
  },

  // The camera at the front door
  camera: {
    seconds: 4,
    caption: { top: true },
    stage: { ...DAY, roof: 'on' },
    show: ['.cam-shade'],
    camera: [
      [0, -4.6, 2.6, 17.6, -0.9, 1.9, 10.2],
      [1.5, -3.6, 2.5, 15.6, -1.4, 2, 10.2],
      [4, -3.6, 2.5, 15.6, -1.4, 2, 10.2],
    ],
    // The pictures of the cameras are drawn a little later than the home
    wet: true,
    touches: [{ at: 1, to: [-2.1, 2.27, 10.12] }],
    sounds: [[1, 'button', 1], [1.4, 'birds', 0.5, 2.6]],
  },

  // Everybody of the family: James comes home, Emma works, Mia and Ethan watch a film with popcorn, James joins them
  family: {
    seconds: 8,
    stage: { names: true, time: '2026-10-27T18:45:24' },
    camera: [
      [0, 0.35, 1.35, 5.4, 0.45, 1.2, 9.6],
      [2, 0.3, 1.4, 5.2, 0.45, 1.25, 9.4],
      [2, 4.1, 1.98, 7.08, 4.3, 1.05, 8.08],
      [4, 4.25, 1.86, 7.2, 4.3, 1.07, 8.08],
      [4, -4.1, 1.5, 5, -5.3, 0.9, 2],
      [8, -4.8, 1.42, 4.6, -5.25, 0.95, 2],
    ],
    before: async (s) => {
      await s.wait(14)
      await s.set('person.us_james', 'home')
    },
    each: (s, t) => t % 1 === 0 && s.quiet(),
    // He needs a little longer to the sofa than Emma is in the picture
    events: [[4, (s) => s.wait(4.5)]],
    sounds: [[0.1, 'door-open', 0.8], [0.6, 'step-wood', 0.7], [1.1, 'step-wood', 0.7], [1.6, 'step-wood', 0.7], [2, 'typing', 0.9, 2], [4, 'tv-show', 0.35, 4]],
  },

  // The color wheel of the light in Ethan's room
  color: {
    seconds: 4,
    stage: { panel: true },
    show: ['#side-panel'],
    camera: [
      [0, 1.9, 4.6, 12.9, 5.3, 0.9, 7.6],
      [4, 2.7, 4.3, 12.6, 5.3, 0.9, 7.6],
    ],
    before: async (s) => {
      await s.plan('setLevel', 'us-lvl-1')
      await s.plan('select', { type: 'item', id: 'us-u-ceilingStrip-1' })
    },
    touches: [
      {
        at: 0.5,
        hold: 3,
        along: async (s, k) => {
          const b = await s.p.locator('[data-color-wheel]').boundingBox()
          const a = ((265 + 330 * k) * Math.PI) / 180
          return { x: b.x + b.width * (0.5 + 0.4 * Math.cos(a)), y: b.y + b.height * (0.5 + 0.4 * Math.sin(a)) }
        },
      },
    ],
    sounds: [[0.5, 'button', 0.8]],
  },

  // Thunder and rain, then snow
  weather: {
    seconds: 4,
    stage: { roof: 'on' },
    camera: [
      [0, 9.5, 6.6, 25.5, 1.8, 2.5, 5],
      [2, 8.2, 6.2, 25, 1.7, 2.5, 5],
      [2, -6.6, 5.4, 25, 0.8, 2.6, 5],
      [4, -5.2, 5.2, 24.5, 0.8, 2.6, 5],
    ],
    before: async (s) => {
      await s.hook('weatherPreview', 'storm', true)
      await s.pass(1)
    },
    events: [
      [
        2,
        async (s) => {
          await s.hook('weatherPreview', 'snow', true)
          await s.pass(1)
        },
      ],
    ],
    sounds: [[0, 'rain-heavy', 0.7, 2], [0.4, 'thunder', 0.8], [2, 'wind', 0.5, 2]],
  },

  // First person: through the hall into the kitchen
  walk: {
    seconds: 4,
    stage: { ...DAY, names: true },
    path: [
      [0, 0.25, 9.6, 0.12, -0.04],
      [2, 0.42, 5.9, -0.05, -0.05],
      [3, 0.45, 4.6, -0.35, -0.08],
      [4, 0.35, 3.7, -0.8, -0.1],
    ],
    before: async (s) => {
      await s.view('setFps', true)
      await s.pass(0.5)
      await s.hook('fpsTeleport', ...curve(SHOTS.walk.path, 0))
    },
    each: (s, t) => s.hook('fpsTeleport', ...curve(SHOTS.walk.path, t)),
    sounds: [0.2, 0.7, 1.2, 1.7, 2.2, 2.7, 3.2, 3.7].map((at) => [at, 'step-wood', 0.7]),
  },

  // A room and its furniture from the cards of the build bar
  build: {
    seconds: 6,
    caption: { top: true },
    stage: { ...DAY, edit: true },
    show: ['nav[aria-label]', '.ring-ok'],
    camera: [
      [0, -10.2, 8.2, 14.2, -4.1, 0, 7.6],
      [6, -8.9, 7.7, 14.5, -4.1, 0, 7.6],
    ],
    before: async (s) => {
      await s.plan('deleteRoom', 'us-g-living')
      await s.press('[data-build-tab="room"]')
    },
    touches: [
      { at: 0.5, hold: 0.9, along: drop('room', 3, [-4, 0, 7.5]) },
      { at: 2, to: '[data-build-tab="furniture"]' },
      { at: 2.5, hold: 0.9, along: drop('sofa', 0, [-5.3, 0, 6.1]) },
      { at: 4, hold: 0.9, along: drop('rug', 4, [-5.2, 0, 7.7]) },
    ],
    sounds: [[1.4, 'place-room', 1], [2, 'button', 0.8], [3.4, 'place', 1], [4.9, 'place', 1]],
  },

  // One press on "Good night"
  night: {
    seconds: 4,
    caption: { x: 0.28 },
    stage: { panel: true },
    show: ['#routine'],
    css: '#routine{translate:330px 0;box-shadow:0 30px 80px rgba(0,0,0,.5)}',
    camera: [
      [0, 12, 15.5, 21, 5.4, 0.2, 5],
      [4, 11, 15.2, 21.4, 5.4, 0.2, 5],
    ],
    before: async (s) => {
      await s.press('[data-routine="night"]')
      await s.until('#routine-go')
      await s.pass(0.6)
    },
    touches: [{ at: 0.75, to: '#routine-go' }],
    sounds: [[0.75, 'button', 1], [0.95, 'click', 0.8], [1.5, 'lock', 0.9], [2, 'motor-blinds', 0.35, 1.6]],
  },

  // The whole app becomes a tablet on the wall; its name and how to get it
  outro: {
    seconds: 8,
    whole: true,
    stage: { panel: true },
    camera: [
      [0, 16.5, 19.5, 26.5, 2.4, 0.2, 4.6],
      [8, 12.5, 19, 28, 2.4, 0.2, 4.6],
    ],
    css: `body{background:linear-gradient(105deg,#ded8cd,#d0c8bc 48%,#b7afa2)!important}
body::before{content:'';position:fixed;inset:0;background:linear-gradient(112deg,transparent 52%,rgba(255,248,232,.42) 52.4% 63%,transparent 63.4% 65.4%,rgba(255,248,232,.42) 65.8% 77%,transparent 77.4%)}
#root{position:fixed;inset:0;overflow:hidden;transform-origin:0 0;background:#11141a}
#promo-end{position:fixed;left:862px;top:0;width:372px;height:720px;display:flex;flex-direction:column;justify-content:center;gap:20px;color:#1c2230}
#promo-end>*{opacity:0}
#promo-end svg.logo{width:104px;height:104px;border-radius:25px;box-shadow:0 18px 40px rgba(40,34,24,.3)}
#promo-end b{font-size:54px;line-height:1.05;letter-spacing:-.03em;font-weight:800;white-space:nowrap}
#promo-end p{margin:0;font-size:25px;line-height:1.32;letter-spacing:-.012em;font-weight:600;color:#454b5a}
#promo-install{display:flex;align-items:center;justify-content:center;gap:12px;height:68px;border-radius:22px;background:#3355ff;color:#fff;font-size:23px;font-weight:700;letter-spacing:-.012em;white-space:nowrap;box-shadow:0 16px 34px rgba(51,85,255,.36)}
#promo-end small{font-size:19px;line-height:1.5;font-weight:600;color:#5b6170}`,
    before: (s) =>
      s.p.evaluate(
        ([logo, claim, install, free, site]) => {
          const e = document.createElement('div')
          e.id = 'promo-end'
          e.innerHTML = `${logo.replace('<svg', '<svg class="logo"')}<b>Moj dom 3D</b><p>${claim}</p><div id="promo-install"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14"/></svg>${install}</div><small>${free}<br>${site}</small>`
          document.getElementById('promo').prepend(e)
        },
        [readFileSync('public/favicon.svg', 'utf8'), say.claim, say.install, say.free, SITE],
      ),
    each: (s, t) =>
      s.p.evaluate(
        ([k, shown, down]) => {
          const [root, end] = [document.getElementById('root'), document.getElementById('promo-end')]
          const scale = 1 + (0.575 - 1) * k
          root.style.transform = k ? `translate(${62 * k}px, ${153 * k}px) scale(${scale})` : 'none'
          root.style.borderRadius = `${40 * k}px`
          root.style.boxShadow = k ? `0 0 0 ${24 * k}px #0b0d12, 0 0 0 ${27 * k}px #2c3038, 0 ${70 * k}px ${130 * k}px rgba(48,40,28,${0.55 * k})` : 'none'
          for (const [i, el] of [...end.children].entries()) {
            el.style.opacity = shown[i]
            el.style.transform = `translateY(${(1 - shown[i]) * 22}px)${el.id === 'promo-install' ? ` scale(${1 - 0.05 * down})` : ''}`
          }
        },
        [ease(clamp((t - 0.5) / 1.4)), [1.5, 1.7, 2.1, 3, 3.6].map((at) => 1 - (1 - clamp((t - at) / 0.5)) ** 3), clamp((t - 4.4) / 0.1) * clamp((4.95 - t) / 0.25)],
      ),
    touches: [{ at: 4.5, to: '#promo-install', still: true }],
    sounds: [[4.5, 'button', 1]],
  },
}

/** A card of the build bar dragged to a point of the home */
function drop(_what, n, to) {
  return async (s, k) => {
    const [a, b] = [await s.at(`[data-wheel-row="cards"] button >> nth=${n}`), await s.at(to)]
    return { x: mix(a.x, b.x, k), y: mix(a.y, b.y, k) - 60 * Math.sin(Math.PI * k) }
  }
}

/* ---------- captions, music, sounds ---------- */

const font = `data:font/woff2;base64,${readFileSync('node_modules/@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-ext-wght-normal.woff2').toString('base64')}`
const latin = `data:font/woff2;base64,${readFileSync('node_modules/@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2').toString('base64')}`

/** Every caption as a transparent picture */
async function captions(browser, ids) {
  const p = await browser.newPage({ viewport: { width: W, height: 200 }, deviceScaleFactor: SCALE })
  await p.setContent(`<style>
@font-face{font-family:J;src:url(${font});unicode-range:U+0100-02BA,U+1E00-1E9F;font-weight:200 800}
@font-face{font-family:J;src:url(${latin});unicode-range:U+0000-00FF,U+2018-201E,U+20AC;font-weight:200 800}
html,body{margin:0;background:transparent}
#c{display:inline-block;margin:30px;padding:15px 30px 17px;border-radius:22px;background:rgba(13,16,26,.84);color:#fff;font:700 34px/1.2 J;letter-spacing:-.018em;white-space:nowrap;box-shadow:0 10px 26px rgba(0,0,0,.3)}
</style><div id="w" style="display:inline-block"><div id="c"></div></div>`)
  for (const id of ids) {
    await p.evaluate((x) => ((document.getElementById('c').textContent = x), document.fonts.ready.then(() => null)), say[id])
    await p.locator('#w').screenshot({ path: `${DIR}/caption-${LANG}-${id}.png`, omitBackground: true })
  }
  await p.close()
}

function join(ids) {
  const starts = []
  let total = 0
  for (const id of ids) {
    starts.push(total)
    total += SHOTS[id].seconds
  }
  const inputs = []
  const add = (...a) => (inputs.push(...a), inputs.filter((x) => x === '-i').length - 1)
  const video = ids.map((id) => add('-i', fileOf(id)))
  const f = [`${video.map((i) => `[${i}:v]`).join('')}concat=n=${ids.length}:v=1:a=0[v0]`]
  let v = 'v0'
  ids.forEach((id, k) => {
    if (!say[id]) return
    const i = add('-loop', '1', '-framerate', String(FPS / EVERY), '-t', String(SHOTS[id].seconds), '-i', `${DIR}/caption-${LANG}-${id}.png`)
    const [a, d] = [starts[k], SHOTS[id].seconds]
    f.push(`[${i}:v]format=rgba,fade=in:st=0.1:d=0.25:alpha=1,fade=out:st=${d - 0.2}:d=0.2:alpha=1,setpts=PTS+${a}/TB[c${k}]`)
    const { x = 0.5, top = false } = SHOTS[id].caption ?? {}
    const y = `${top ? Math.round(14 * SCALE) : `H-h-${Math.round(14 * SCALE)}`}${top ? '-' : '+'}${Math.round(16 * SCALE)}*pow(max(0,1-(t-${a}-0.1)/0.3),3)`
    f.push(`[${v}][c${k}]overlay=x=W*${x}-w/2:y='${y}':enable='between(t,${a},${a + d})':eof_action=pass[v${k + 1}x]`)
    v = `v${k + 1}x`
  })
  const music = add('-ss', String(MUSIC.from), '-t', String(total), '-i', MUSIC.file)
  f.push(`[${music}:a]aresample=48000,volume=0.85,afade=in:d=0.05,afade=out:st=${total - 2.5}:d=2.5[m]`)
  const heard = ['[m]']
  ids.forEach((id, k) =>
    (SHOTS[id].sounds ?? []).forEach(([at, name, gain, sec], j) => {
      const sample = JSON.parse(readFileSync('src/audio/samples.json', 'utf8'))[name]
      const i = add(...(sec ? ['-t', String(sec)] : []), '-i', `public/sounds/${sample.files[j % sample.files.length]}`)
      const ms = Math.round((starts[k] + at) * 1000)
      f.push(`[${i}:a]aresample=48000,volume=${gain}${sec ? `,afade=in:d=0.2,afade=out:st=${sec - 0.4}:d=0.4` : ''},adelay=${ms}:all=1[s${k}_${j}]`)
      heard.push(`[s${k}_${j}]`)
    }),
  )
  f.push(`${heard.join('')}amix=inputs=${heard.length}:duration=first:normalize=0,volume=5dB,alimiter=limit=0.84:level=false[a]`)
  const tmp = OUT.replace('.mp4', '.tmp.mp4')
  const r = spawnSync(
    'ffmpeg',
    ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', f.join(';'), '-map', `[${v}]`, '-map', '[a]',
      // aq-mode 3 keeps the soft light of the evening from showing steps
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-x264-params', 'aq-mode=3', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-t', String(total), '-movflags', '+faststart', tmp],
    { stdio: 'inherit' },
  )
  if (r.status) throw new Error('ffmpeg could not join the shots')
  renameSync(tmp, OUT)
  console.log(`${OUT}: ${total} s, ${(statSync(OUT).size / 1e6).toFixed(1)} MB`)
}

/* ---------- */

const fileOf = (id) => `${DIR}/${SHOTS[id].show || SHOTS[id].whole ? LANG : 'all'}-${id}.mp4`
const asked = process.argv.slice(2)
const unknown = asked.filter((id) => !SHOTS[id])
if (unknown.length) throw new Error(`No such shot: ${unknown.join(', ')} (there are ${Object.keys(SHOTS).join(', ')})`)
mkdirSync(DIR, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const all = Object.keys(SHOTS)
for (const id of asked.length ? asked : all.filter((x) => !existsSync(fileOf(x)))) {
  const from = Date.now()
  await record(browser, id, fileOf(id))
  console.log(`${id}: ${SHOTS[id].seconds} s recorded in ${Math.round((Date.now() - from) / 1000)} s`)
}
const missing = all.filter((id) => !existsSync(fileOf(id)))
if (!process.env.PROMO_PART) {
  if (missing.length) console.log(`Not joined: ${missing.join(', ')} not recorded yet`)
  else {
    await captions(browser, all.filter((id) => say[id]))
    join(all)
  }
}
await browser.close()
if (errors.length) console.log(`Page errors: ${[...new Set(errors)].join(' | ')}`)
writeFileSync(`${DIR}/last.json`, JSON.stringify({ lang: LANG, shots: all }))
