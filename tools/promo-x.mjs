// The promo video of the sample home (1920x1080 MP4 with music, 48 s) for the README, the demo page and feeds: hard cuts on
// the beat of the music and a caption on every shot, since feeds play videos without sound.
//
// Every shot is recorded by itself, frame by frame on a clock that stands still in between (page.clock), so it is smooth
// however slowly the scene is drawn; a computer without a graphics card needs about an hour for all of them. Captions, music
// and sounds are added at the end: a new text needs no new recording. The music and the sounds are the app's own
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
    open: 'Your Home Assistant, as a living 3D home',
    lamps: 'Tap a lamp: the real one turns on',
    camera: 'Tap a camera: its live picture',
    family: 'Your family moves in by itself, teenagers too',
    color: 'Every light in every color',
    weather: 'The weather outside, live',
    walk: 'Walk through your home',
    build: 'Build and furnish it like in a game',
    night: '“Good night”: one press for the whole home',
    name: 'Moj dom 3D',
    claim: 'Your home in 3D, on the tablet on your wall',
    install: 'Install in Home Assistant',
    press: 'one press, free and open source',
  },
  sl: {
    open: 'Tvoj Home Assistant kot živ 3D-dom',
    lamps: 'Dotik v hiši prižge pravo luč',
    camera: 'Dotik kamere odpre živo sliko',
    family: 'Družina se doda sama, tudi najstniki',
    color: 'Vsaka luč v vsaki barvi',
    weather: 'Zunaj je pravo vreme',
    walk: 'Sprehodi se po svojem domu',
    build: 'Zgradi in opremi ga kot v igri',
    night: '»Lahko noč«: en pritisk za vso hišo',
    name: 'Moj dom 3D',
    claim: 'Tvoj dom v 3D na tablici na steni',
    install: 'Namesti v Home Assistant',
    press: 'en pritisk, brezplačno in odprtokodno',
  },
}
const SITE = 'rexrec1.github.io/antar.si'
const say = TEXT[LANG] ?? TEXT.en

const mix = (a, b, t) => a + (b - a) * t
const clamp = (x) => Math.min(1, Math.max(0, x))
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
const smooth = (t) => t * t * (3 - 2 * t)

/* ---------- the stage: the app on a clock of its own ---------- */

const errors = []

async function openStage(browser, { time = '2026-10-27T18:40:00', theme = 'night', roof = 'off', panel = false, rest = 3 }) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE, locale: LANG, timezoneId: 'UTC' })
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  await p.clock.install({ time: new Date(time + 'Z') })
  await p.addInitScript(
    ([lang, scale, roof, panel]) => {
      for (const [k, v] of Object.entries({ lang, 'hint-controls': '1', labels: '0', names: '1', quality: 'high', capture: scale, 'roof-v2': roof, panel: JSON.stringify({ open: panel }) })) localStorage.setItem(`homescape-${k}`, String(v))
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
    [LANG, SCALE, roof, panel],
  )
  await p.goto(BASE)
  await p.waitForSelector('body[data-ready="1"]', { timeout: 120_000 })
  const hook = (fn, ...a) => p.evaluate(([f, args]) => window.__homescape[f](...args), [fn, a])
  await p.evaluate(async () => {
    // The modules of the running app (same address, same copy)
    const camera = await import('/src/scene/camera.ts')
    window.__cam = camera.cameraApi
    window.__view = camera.useView
    window.__shadows = (await import('/src/scene/frame.ts')).markShadows
    window.__shapes = (await import('/src/scene/humanShape.ts')).shapesPending
    window.__homescape.loadDemo('american', true)
  })
  await hook('setTheme', theme)
  await p.addStyleTag({
    content: `body[data-bare] *{visibility:hidden}
body[data-bare] canvas,body[data-bare] #promo,body[data-bare] #promo *{visibility:visible}
nav[aria-label="Rooms"],nav[aria-label="Prostori"],[data-toast]{display:none!important}
#promo-touch{position:fixed;left:0;top:0;width:58px;height:58px;margin:-29px 0 0 -29px;border-radius:50%;background:radial-gradient(circle,rgba(255,255,255,.92) 0,rgba(255,255,255,.7) 62%,rgba(255,255,255,.25) 100%);box-shadow:0 0 0 2px rgba(20,24,40,.18),0 6px 22px rgba(0,0,0,.4);opacity:0}
#promo-ring{position:fixed;left:0;top:0;width:76px;height:76px;margin:-38px 0 0 -38px;border-radius:50%;border:4px solid #fff;box-shadow:0 0 18px rgba(255,255,255,.6);opacity:0}
#promo{position:fixed;inset:0;pointer-events:none;z-index:2147483647;font-family:var(--font-sans)}`,
  })
  await p.evaluate(() => {
    const o = document.createElement('div')
    o.id = 'promo'
    o.innerHTML = '<div id="promo-ring"></div><div id="promo-touch"></div>'
    document.body.append(o)
  })
  // People take their places, their shapes are made, the notice about the sample home goes
  await p.waitForTimeout(rest * 1000)
  await p.waitForFunction(() => !window.__shapes(), null, { timeout: 120_000 })
  await p.clock.pauseAt(new Date(await p.evaluate(() => Date.now() + 50)))
  await p.evaluate(() => window.__own())

  let clock = 0
  let frames = 0
  const s = { p, hook }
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
  s.bare = (on) => p.evaluate((x) => document.body.toggleAttribute('data-bare', x), on)
  s.look = (from, to) => p.evaluate((c) => window.__cam.look(...c), [...from, ...to])
  s.at = (x, y, z) => hook('project', x, y, z)
  s.middle = async (selector, dx = 0.5, dy = 0.5) => {
    const b = await p.locator(selector).first().boundingBox()
    return { x: b.x + b.width * dx, y: b.y + b.height * dy }
  }
  s.call = (domain, service, entity_id, data = {}) => hook('call', domain, service, { entity_id, ...data })
  s.lights = () => p.evaluate(() => window.__homescape.entityIds().filter((e) => e.startsWith('light.us_')))
  s.close = () => ctx.close()
  return s
}

/* ---------- recording ---------- */

/** The camera at time t on its way through the points [t, from, to] */
function way(points, t) {
  const i = points.findIndex(([at], k) => k === points.length - 1 || points[k + 1][0] >= t)
  const [a, b] = [points[i], points[Math.min(i + 1, points.length - 1)]]
  const u = b === a ? 0 : smooth(clamp((t - a[0]) / (b[0] - a[0])))
  return [1, 2].map((k) => a[k].map((x, j) => mix(x, b[k][j], u)))
}

/** How the finger moves: from touch to touch, it lies on the glass while it drags (touches: { at, to, along?, hold?, real? }) */
async function finger(s, touches, t) {
  if (!touches?.length) return null
  const last = touches.at(-1)
  const [from, until] = [touches[0].at - 0.45, last.at + (last.hold ?? 0) + 0.35]
  if (t < from || t > until) return { alpha: 0 }
  const i = touches.findLastIndex((x) => t >= x.at)
  const now = touches[i]
  const next = touches[i + 1]
  const spot = async (x, k = 1) => (x.along && k > 0 ? x.along(s, k) : typeof x.to === 'function' ? x.to(s) : x.to)
  const alpha = clamp((t - from) / 0.2) * clamp((until - t) / 0.2)
  if (!now) {
    const q = await spot(touches[0], 0)
    const u = ease(clamp((t - from) / 0.45))
    return { x: q.x + 60 * (1 - u), y: q.y + 90 * (1 - u), alpha }
  }
  const held = now.at + (now.hold ?? 0)
  if (t <= held) return { ...(await spot(now, now.hold ? ease(clamp((t - now.at) / now.hold)) : 1)), alpha, down: true, press: t - now.at }
  const a = await spot(now)
  if (!next) return { ...a, alpha, press: t - now.at }
  const b = await spot(next, 0)
  const u = ease(clamp((t - held - 0.08) / (next.at - held - 0.08)))
  return { x: mix(a.x, b.x, u), y: mix(a.y, b.y, u), alpha, press: t - now.at }
}

async function record(browser, id, file) {
  const shot = SHOTS[id]
  const s = await openStage(browser, shot.stage ?? {})
  await s.bare(!shot.ui)
  if (shot.camera) await s.look(...way(shot.camera, 0))
  await shot.before?.(s)
  await s.pass(shot.rest ?? 0.5)
  const tmp = file.replace('.mp4', '.tmp.mp4')
  const ffmpeg = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS / EVERY), '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '10', '-pix_fmt', 'yuv420p', tmp], { stdio: ['pipe', 'inherit', 'inherit'] })
  const done = new Promise((ok, bad) => ffmpeg.on('close', (code) => (code ? bad(new Error(`ffmpeg ended with ${code}`)) : ok())))
  const n = Math.round(shot.seconds * FPS)
  const events = [...(shot.events ?? [])]
  let down = null
  for (let k = 0; k < n; k++) {
    const t = k / FPS
    if (shot.camera) await s.look(...way(shot.camera, t))
    await shot.each?.(s, t, k)
    while (events.length && t >= events[0][0]) await events.shift()[1](s)
    const f = await finger(s, shot.touches, t)
    // The real pointer goes along where the interface is pressed
    const touch = shot.touches?.findLast((x) => t >= x.at)
    if (f?.down && down !== touch) {
      down = touch
      if (touch.real) {
        await s.p.mouse.move(f.x, f.y)
        await s.p.mouse.down()
      }
      if (touch.real && !touch.hold) await s.p.mouse.up()
      await touch.do?.(s)
    } else if (down?.real && down.hold) {
      if (f?.down) await s.p.mouse.move(f.x, f.y)
      else if (!down.over) {
        down.over = true
        await s.p.mouse.up()
        await s.p.mouse.move(W - 4, H - 4)
      }
    }
    const kept = k % EVERY === 0
    if (f)
      await s.p.evaluate((f) => {
        const [dot, ring] = ['promo-touch', 'promo-ring'].map((x) => document.getElementById(x))
        dot.style.opacity = f.alpha
        if (f.x !== undefined) dot.style.transform = `translate(${f.x}px, ${f.y}px) scale(${f.down ? 0.82 : 1})`
        const r = f.press === undefined ? 1 : Math.min(1, f.press / 0.45)
        if (f.press !== undefined && f.press < 0.05) ring.dataset.at = `translate(${f.x}px, ${f.y}px)`
        ring.style.opacity = f.alpha * 0.9 * (1 - r)
        ring.style.transform = `${ring.dataset.at ?? ''} scale(${0.6 + r * 0.9})`
      }, f)
    await s.step(!kept)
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

const LIVING = 'us-g-living'
const PORCH_LIGHTS = /porch|garden|path|lantern|street|yard|deck|pool|pergola|flood|string|driveway/

/** Seconds (a bar of the music is 2 s), the camera's way, what is touched and what happens; ui: the interface is in the picture */
const SHOTS = {
  // The closed house in the evening: its windows light up one after another, then it opens like a dollhouse
  open: {
    seconds: 6,
    stage: { roof: 'on', rest: 4 },
    camera: [
      [0, [-8, 6.2, 25.5], [1.8, 2.6, 5]],
      [2, [-3.5, 7.6, 25], [2.2, 2.2, 4.6]],
      [6, [12, 14.5, 21.5], [2.6, 0.2, 4.2]],
    ],
    before: async (s) => {
      const lamps = (await s.lights()).filter((e) => !PORCH_LIGHTS.test(e))
      for (const e of lamps) await s.call('light', 'turn_off', e)
      s.lamps = lamps
    },
    each: async (s, t) => {
      // Two lamps on every half beat
      const due = Math.min(s.lamps.length, Math.floor((t - 0.25) / 0.25 + 1) * 2)
      for (let i = s.done ?? 0; i < due; i++) await s.call('light', 'turn_on', s.lamps[i])
      s.done = Math.max(s.done ?? 0, due)
    },
    events: [[2, (s) => s.p.evaluate(() => window.__view.getState().setRoof('off'))]],
    sounds: [[0.25, 'click', 0.5], [0.75, 'click', 0.5], [1.25, 'click', 0.5], [1.75, 'click', 0.5]],
  },

  // The living room: one touch after another lights it up
  lamps: {
    seconds: 4,
    camera: [
      [0, [-5.6, 5.4, 14.2], [-4.9, 0.4, 7.7]],
      [4, [-3.6, 5.0, 13.6], [-4.7, 0.5, 7.7]],
    ],
    before: async (s) => {
      for (const e of ['floor_lamp', 'table_lamp', 'downlights']) await s.call('light', 'turn_off', `light.us_living_${e}`)
      await s.call('light', 'turn_off', 'light.us_foyer_chandelier')
    },
    touches: [
      { at: 0.5, to: (s) => s.at(-3.55, 1.4, 9.4), do: (s) => s.call('light', 'turn_on', 'light.us_living_floor_lamp') },
      { at: 1.5, to: (s) => s.at(-6.55, 0.8, 9.45), do: (s) => s.call('light', 'turn_on', 'light.us_living_table_lamp') },
      { at: 2.5, to: (s) => s.at(-4, 2.55, 7), do: (s) => s.call('light', 'turn_on', 'light.us_living_downlights') },
    ],
    sounds: [[0.5, 'click', 1], [1.5, 'click', 1], [2.5, 'click', 1]],
  },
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
    f.push(`[${v}][c${k}]overlay=x=(W-w)/2:y='H-h-${Math.round(14 * SCALE)}+${Math.round(16 * SCALE)}*pow(max(0,1-(t-${a}-0.1)/0.3),3)':enable='between(t,${a},${a + d})':eof_action=pass[v${k + 1}x]`)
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
  f.push(`${heard.join('')}amix=inputs=${heard.length}:duration=first:normalize=0,alimiter=limit=0.9[a]`)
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

const fileOf = (id) => `${DIR}/${SHOTS[id].ui ? LANG : 'all'}-${id}.mp4`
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
