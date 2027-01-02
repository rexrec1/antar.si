// Pictures of the sample home in docs/screenshots: overview.png (the Home Assistant app page shows it too,
// homescape/README.md), night.png, evening.png, winter.png, kitchen.png, building.png, people.png, dashboard.png,
// cameras.png, visitors.png and clock.png (README.md) and social-preview.png (what a link to the demo page shows: og.png,
// vite.config.ts). Run with a dev server that was just started and has no HA_URL (automated browsers use the sample data
// anyway): `npm run media`; `npm run media -- night clock` takes only these. The README video comes from `npm run promo:x`
// (tools/promo-x.mjs).
import { chromium } from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'
import { errors, openStage } from './stage.mjs'
import { untilPage } from './until.mjs'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'
const DIR = 'docs/screenshots'
const only = process.argv.slice(2)
const wanted = (name) => !only.length || only.includes(name)

mkdirSync(DIR, { recursive: true })
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })

/** Drawn at twice the size and made smaller: thin wires, fences and roof edges stay whole lines */
async function save(page, name) {
  const { width, height } = page.viewportSize()
  const scale = (await page.evaluate(() => devicePixelRatio)) / 2
  const big = await page.screenshot()
  const q = await b.newPage({ viewport: { width, height }, deviceScaleFactor: scale })
  await q.setContent(`<body style="margin:0"><img src="data:image/png;base64,${big.toString('base64')}" style="display:block;width:${width}px;height:${height}px">`)
  await q.locator('img').evaluate((img) => img.decode())
  await q.screenshot({ path: `${DIR}/${name}.png` })
  await q.close()
  console.log(`${DIR}/${name}.png`)
}

/* ---------- the scene alone, on a clock that stands still ---------- */

async function picture(name, options, make) {
  if (!wanted(name)) return
  const s = await openStage(b, { base: BASE, scale: 2.5, ...options })
  await s.p.evaluate(() => document.body.toggleAttribute('data-bare', true))
  await make(s)
  await s.p.evaluate(() => window.__shadows(4))
  for (let i = 0; i < 3; i++) await s.step()
  await save(s.p, name)
  await s.close()
}

// The whole family in front of the television
await picture('people', { time: '2026-10-27T18:45:00', names: true }, async (s) => {
  await s.quiet()
  await s.set('person.us_james', 'home')
  for (const id of ['light.us_office_track', 'light.us_office_desk_lamp', 'switch.us_office_monitor', 'binary_sensor.us_office_motion', 'binary_sensor.us_office_pc', 'binary_sensor.us_family_motion']) await s.set(id, 'off')
  // Until everyone has sat down, the dog and the cat beside the table
  await s.wait(16)
  const PETS = { dog: [-3.6, 4.2], cat: [-4.7, 3.8] }
  await s.p.evaluate(async (at) => {
    const h = await window.__homescape.pets()
    for (const x of h.pets) h.command(x.id, 'sit', ...at[x.species])
  }, PETS)
  for (let i = 0; i < 24; i++) {
    await s.wait(1)
    if (await s.p.evaluate(async (at) => (await window.__homescape.pets()).pets.every((x) => x.pose === 'sit' && Math.hypot(x.x - at[x.species][0], x.z - at[x.species][1]) < 0.35), PETS)) break
  }
  await s.visit()
  await s.look([-8.8, 2.15, 4.5, -4.35, 0.82, 2.4])
  // The wall behind the camera goes down
  for (let i = 0; i < 40; i++) await s.step(true)
})

// Snow in the evening, light in the windows, bare trees
await picture('winter', { roof: 'on' }, async (s) => {
  await s.hook('garden', { phase: 'winter' })
  await s.hook('weatherPreview', 'snow', true)
  await s.set('valve.us_front_sprinkler', 'closed')
  await s.pass(1)
  await s.look([-9.5, 9.5, 29, 1.6, 2.2, 4])
})

// A low sun in autumn: warm light on the house, long shadows over the lawn
await picture('evening', { time: '2026-10-27T16:40:00', theme: 'auto', roof: 'on' }, async (s) => {
  await s.hook('garden', { phase: 'autumn' })
  // Too early for it
  await s.plan('deleteItemAnywhere', 'us-g-snowman-1')
  await s.sun(4, 245)
  await s.look([-15, 8.5, 27, 1.2, 2.2, 4])
})

// The kitchen in the evening: what its counters are made of, light under the wall cabinets, something in both ovens
await picture('kitchen', { time: '2026-10-27T18:45:00' }, async (s) => {
  // The lamp over the dining table hangs right in front of the cooker
  await s.p.evaluate(() => {
    const plan = window.__plan.getState()
    const lamp = plan.layout.levels.flatMap((l) => l.items).find((i) => i.kind === 'pendant' && Math.hypot(i.x - 1.6, i.z - 3.6) < 0.1)
    plan.deleteItemAnywhere(lamp.id)
  })
  await s.quiet()
  await s.wait(3)
  await s.look([4.2, 2.4, 5.3, 0.5, 0.85, 0.7])
  for (let i = 0; i < 40; i++) await s.step(true)
})

// What a link to the project shows: the name beside the open house
await picture('social-preview', { width: 1280, height: 640, scale: 2 }, async (s) => {
  await s.quiet()
  await s.wait(3)
  await s.look([8.5, 15.5, 25, -4.4, 0, 2.2])
  await s.p.evaluate((logo) => {
    const e = document.createElement('div')
    e.style.cssText = 'position:fixed;inset:0;display:flex;flex-direction:column;justify-content:center;gap:22px;padding-left:64px;color:#fff;background:linear-gradient(90deg,rgba(14,18,28,.94) 0,rgba(14,18,28,.86) 27%,rgba(14,18,28,0) 56%)'
    e.innerHTML = `${logo.replace('<svg', '<svg style="width:112px;height:112px;border-radius:27px;box-shadow:0 14px 40px rgba(0,0,0,.45)"')}<b style="font-size:68px;line-height:1;letter-spacing:-.03em;font-weight:800">Moj dom 3D</b><p style="margin:0;width:400px;font-size:28px;line-height:1.32;letter-spacing:-.012em;font-weight:600;color:#d5dbe8">Your Home Assistant home as a live 3D dollhouse</p>`
    document.getElementById('promo').prepend(e)
  }, readFileSync('public/favicon.svg', 'utf8'))
})

/* ---------- with the interface, as it is ---------- */

if (only.length && !only.some((name) => ['overview', 'night', 'building', 'dashboard', 'cameras', 'visitors', 'clock'].includes(name))) {
  await b.close()
  if (errors.length) console.log(`Page errors: ${errors.join(' | ')}`)
  process.exit()
}

const p = await b.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2, locale: 'en-US' })
p.on('pageerror', (e) => errors.push(e.message))
// Without a graphics card the first picture takes its time
p.setDefaultTimeout(240_000)
// In the afternoon: until two o'clock the bins of the sample home wait for the collection, their tag among the names of the rooms
await p.clock.install({ time: new Date('2026-10-27T15:00:00') })
// The best picture, whatever this computer would choose for itself
await p.addInitScript(() => localStorage.setItem('homescape-quality', 'high'))
await p.goto(BASE)
await p.waitForSelector('body[data-ready="1"]')
await p.evaluate(() => window.__homescape.loadDemo('american', true))
const shot = (name) => save(p, name)
const theme = (t) => p.evaluate((x) => window.__homescape.setTheme(x), t)
/** Until what was asked for is really on the screen: reading a pixel waits for the graphics, which a busy computer leaves far behind */
const drawn = async () => {
  for (let i = 0; i < 4; i++)
    await p.evaluate(async () => {
      const gl = [...document.querySelectorAll('canvas')].sort((x, y) => y.width * y.height - x.width * x.height)[0].getContext('webgl2')
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
    })
}
await theme('day')
// The notice "Sample home opened" goes away after 4.5 s
await p.waitForTimeout(5500)

if (wanted('overview')) {
  await drawn()
  await shot('overview')
}

if (wanted('night')) {
  // The open house: without its roof the lamps show what they light; no room names over it
  const lid = (to) => untilPage(p, async (x) => (await window.__homescape.roof()).lid === x, to, { timeout: 120_000 })
  await theme('night')
  await p.click('#roof-toggle')
  await p.click('#labels-toggle')
  await p.mouse.move(520, 440)
  await p.mouse.wheel(0, -240)
  await lid(0)
  // Until the camera and the light have come to rest
  await p.waitForTimeout(10_000)
  await drawn()
  await shot('night')
  await theme('day')
  await p.click('#labels-toggle')
  await p.click('#roof-toggle')
  await p.keyboard.press('f')
  await lid(1)
  await p.waitForTimeout(2000)
}

if (wanted('building')) {
  // Edit mode in the kitchen: an element of the counter is chosen, its card says what else it could be
  await p.evaluate(() => {
    const h = window.__homescape
    h.setMode('edit')
    // By itself it is called after the light strip it has
    h.getState().layout.updateItem('us-g-kitchenCounter-1', { name: 'Kitchen counter' })
    h.focusRoom('us-g-kitchen')
    h.select({ type: 'item', id: 'us-g-kitchenCounter-1' })
  })
  await p.click('nav[aria-label="Build bar"] button:has-text("Kitchen")')
  await p.waitForTimeout(3000)
  await p.mouse.move(600, 215)
  for (let i = 0; i < 3; i++) await p.mouse.wheel(0, -120)
  // Away from the home: what the pointer rests on is marked too
  await p.mouse.move(700, 660)
  // The picture of every card one sees
  await p.waitForFunction(() => [...document.querySelectorAll('[data-wheel-row="cards"] > *')].slice(0, 14).every((card) => card.querySelector('img')), null, { timeout: 240_000 })
  // What is selected has to be marked in the home first, or the element is let go again
  await drawn()
  await p.click('[data-unit="base:0"]')
  await p.waitForSelector('[data-unit-type]')
  await p.waitForTimeout(2000)
  await drawn()
  await shot('building')
  await p.evaluate(() => window.__homescape.setMode('view'))
  await p.keyboard.press('f')
  await p.waitForTimeout(2000)
}

if (wanted('dashboard')) {
  await p.click('button[role="tab"][aria-label="Dashboard"]')
  await p.waitForSelector('#dashboard')
  await p.waitForTimeout(1500)
  await shot('dashboard')
  await p.click('button[role="tab"][aria-label="View"]')
  await p.waitForSelector('#dashboard', { state: 'detached' })
}

if (wanted('cameras')) {
  // Every camera draws its picture from the 3D home
  await p.click('#kpi-cameras')
  await p.waitForSelector('#camera-grid')
  await p.waitForFunction(() => !document.querySelector('#camera-grid .animate-spin'), null, { timeout: 600_000 })
  await p.waitForTimeout(3000)
  await shot('cameras')
  await p.keyboard.press('Escape')
  await p.waitForSelector('#camera-grid', { state: 'detached' })
}

if (wanted('visitors')) {
  // Somebody rang: their picture in the house log and at the door of the home as it was then. In a small window a slow
  // computer has them at the door in time for it
  await p.setViewportSize({ width: 420, height: 236 })
  await untilPage(p, async () => !(await import('/src/scene/humanShape.ts')).shapesPending(), null, { timeout: 240_000 })
  await drawn()
  await p.evaluate(() => window.__homescape.setEntity({ entity_id: 'event.us_doorbell_press', state: new Date().toISOString(), attributes: { friendly_name: 'Doorbell Press', event_type: 'ring', event_types: ['ring'] } }))
  await untilPage(p, async () => (await window.__homescape.visitors()).list[0]?.shots.length > 0, null, { timeout: 120_000 })
  await p.waitForSelector('#camera-viewer')
  await p.keyboard.press('Escape')
  await p.waitForSelector('#camera-viewer', { state: 'detached' })
  await p.setViewportSize({ width: 1600, height: 900 })
  await p.click('#log-toggle')
  await p.click('#log-panel [data-log-entry="visits"]')
  await p.waitForSelector('[data-log-tag] img')
  await p.waitForTimeout(5000)
  await drawn()
  await shot('visitors')
  await p.click('#log-panel-close')
}

if (wanted('clock')) {
  await p.click('#settings-open')
  await p.waitForSelector('#settings')
  if ((await p.getAttribute('#wall-tablet', 'aria-checked')) !== 'true') await p.click('#wall-tablet')
  await p.click('#saver-preview')
  await p.waitForSelector('#saver')
  // The forecast of the next four days comes a moment later
  await p.waitForFunction(() => document.querySelectorAll('#saver .w-12').length === 4)
  await p.waitForTimeout(4000)
  await shot('clock')
}

await b.close()
if (errors.length) console.log(`Page errors: ${errors.join(' | ')}`)
