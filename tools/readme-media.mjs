// README screenshots of the sample home in docs/screenshots: overview.png (the Home Assistant app page shows it too,
// homescape/README.md), night.png, dashboard.png, cameras.png and clock.png (README.md). Run with a dev server that has no
// HA_URL (automated browsers use the sample data anyway): `npm run media`; `npm run media -- night clock` takes only
// these. The README video comes from `npm run promo:x` (tools/promo-x.mjs).
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'
const DIR = 'docs/screenshots'
const only = process.argv.slice(2)
const wanted = (name) => !only.length || only.includes(name)

mkdirSync(DIR, { recursive: true })
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const errors = []

const p = await b.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, locale: 'en-US' })
p.on('pageerror', (e) => errors.push(e.message))
await p.clock.install({ time: new Date('2026-10-27T13:00:00') })
// The best picture, whatever this computer would choose for itself
await p.addInitScript(() => localStorage.setItem('homescape-quality', 'high'))
await p.goto(BASE)
await p.waitForSelector('body[data-ready="1"]')
await p.evaluate(() => window.__homescape.loadDemo('american', true))
const shot = async (name) => {
  await p.screenshot({ path: `${DIR}/${name}.png` })
  console.log(`${DIR}/${name}.png`)
}
const theme = (t) => p.evaluate((x) => window.__homescape.setTheme(x), t)
await theme('day')
// The notice "Sample home opened" goes away after 4.5 s
await p.waitForTimeout(5500)

if (wanted('overview')) await shot('overview')

if (wanted('night')) {
  // The open house: without its roof the lamps show what they light; no room names over it
  const lid = (to) => p.waitForFunction(async (x) => (await window.__homescape.roof()).lid === x, to, { timeout: 120_000 })
  await theme('night')
  await p.click('#roof-toggle')
  await p.click('#labels-toggle')
  await p.mouse.move(520, 440)
  await p.mouse.wheel(0, -240)
  await lid(0)
  // A computer without a graphics card draws a frame for seconds
  await p.waitForTimeout(20_000)
  await shot('night')
  await theme('day')
  await p.click('#labels-toggle')
  await p.click('#roof-toggle')
  await p.keyboard.press('f')
  await lid(1)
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
  await p.waitForFunction(() => !document.querySelector('#camera-grid .animate-spin'), null, { timeout: 120_000 })
  await p.waitForTimeout(3000)
  await shot('cameras')
  await p.keyboard.press('Escape')
  await p.waitForSelector('#camera-grid', { state: 'detached' })
}

if (wanted('clock')) {
  await p.click('#settings-open')
  await p.waitForSelector('#settings')
  if ((await p.getAttribute('#wall-tablet', 'aria-checked')) !== 'true') await p.click('#wall-tablet')
  await p.click('#saver-preview')
  await p.waitForSelector('#saver')
  // The forecast comes a moment later
  await p.waitForTimeout(6000)
  await shot('clock')
}

await b.close()
if (errors.length) console.log(`Page errors: ${errors.join(' | ')}`)
