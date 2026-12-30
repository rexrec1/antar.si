// The festive season (user request, December 2026: "lights on the roof in December and fireworks for the new year"): when the
// lights are on the house and their choices, the countdown and the fireworks at midnight, what a wall tablet does then, and the
// fireworks to try out. The clock of the turn of the year is moved (test hook midnightIn). Run with the dev server open:
// `npm run check:festive`
import { chromium } from 'playwright'
import { openSettings } from './settings.mjs'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'
const DAY = 86_400

let failures = 0
const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const errors = []
const device = async ({ width = 1100, height = 660, store = {} } = {}) => {
  const ctx = await b.newContext({ viewport: { width, height }, locale: 'en' })
  await ctx.addInitScript((store) => {
    if (localStorage.getItem('homescape-lang')) return
    for (const [k, v] of Object.entries({ 'homescape-lang': 'en', 'homescape-quality': 'lite', 'homescape-hint-controls': '1', ...store })) localStorage.setItem(k, v)
  }, store)
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(BASE)
  await p.waitForSelector('body[data-ready="1"]')
  return p
}
/** A busy computer draws the page slowly: waits for what should be there instead of a fixed time */
const until = async (p, fn, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await p.waitForTimeout(100)) {
    const got = await fn()
    if (got) return got
  }
  return null
}
const lights = (p, season, look) => p.evaluate(([season, look]) => window.__homescape.festive(season ?? undefined, look ?? undefined), [season, look])
const midnight = (p, s) => p.evaluate((s) => window.__homescape.midnightIn(s), s)
const fire = (p, s, clock) => p.evaluate(([s, clock]) => window.__homescape.fireworks(s, clock), [s, clock])
const shows = (p, sel) => p.locator(sel).isVisible()
const faded = (p) => p.evaluate(() => getComputedStyle(document.querySelector('main > :not([data-scene]):not(#year-end)')).opacity)
const panelOpen = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('homescape-panel') ?? '{"open":true}').open)

/* ---------- the lights ---------- */
const lamps = async () => {
  const p = await device()
  ok((await lights(p)).strings === 0, 'An automated browser sees the house without festive lights')
  const season = async (days) => (await midnight(p, days * DAY), (await lights(p)).season)
  ok((await season(31.5)) === false && (await season(30.5)) === true, 'The lights come on December 1')
  ok((await season(12)) === true && (await season(-5.5)) === true, 'They stay over the holidays')
  ok((await season(-6.5)) === false && (await season(-150)) === false, 'After January 6 they are gone')
  await midnight(p, 12 * DAY)
  const on = await until(p, async () => ((await lights(p)).strings ? lights(p) : null))
  ok(on && on.bulbs > 300, `In the season the roof and the front door are hung with lights (${on?.strings} strings, ${on?.bulbs} bulbs)`)
  await openSettings(p, 'look')
  await p.click('#settings-festive [data-segment="off"]')
  ok(await until(p, async () => (await lights(p)).strings === 0), 'Off in the settings takes them down')
  ok(!(await shows(p, '[data-festive-color="cold"]')), 'Without lights there is no color to choose')
  await midnight(p, 150 * DAY)
  await p.click('#settings-festive [data-segment="on"]')
  ok(await until(p, async () => (await lights(p)).strings > 0), 'On hangs them up outside of the season too')
  await p.click('[data-festive-color="color"]')
  const look = await p.evaluate(() => window.__homescape.getState().layout.layout.look)
  ok(look.festive === 'on' && look.festiveColor === 'color', 'The choice belongs to the plan, so every device shows the same')
  await p.click('#settings-close')
  await p.evaluate(() => window.__homescape.setMode('edit'))
  ok((await p.locator('#exterior-festive').count()) === 1, 'The exterior of the house has the same choice in edit mode')
  await p.keyboard.press('Control+z')
  ok((await p.evaluate(() => window.__homescape.getState().layout.layout.look.festiveColor)) !== 'color', 'Undo takes the color back')
  await p.context().close()
}

/* ---------- midnight ---------- */
const turn = async () => {
  const p = await device()
  await midnight(p, 20 * 3600)
  ok(!(await shows(p, '#kpi-newyear')), 'In the morning of New Year\'s Eve nothing is said yet')
  await midnight(p, 3 * 3600 + 20 * 60 + 5)
  await p.waitForSelector('#kpi-newyear')
  ok(/in 3 h 2[01] min/.test(await p.innerText('#kpi-newyear')), `From noon a chip counts the hours (${(await p.innerText('#kpi-newyear')).trim()})`)
  await midnight(p, 24)
  ok(Boolean(await until(p, async () => /in 0:[12]\d/.test(await p.innerText('#year-soon').catch(() => '')))), 'In the last half minute the seconds show')
  ok((await faded(p)) === '1', 'The interface is still there')
  await fire(p, undefined, { step: 0.15 })
  await midnight(p, 6)
  const n = Number(await p.innerText('#year-count'))
  ok(n >= 4 && n <= 6, `The last seconds are counted in large digits (${n})`)
  ok(Boolean(await until(p, async () => (await faded(p)) === '0')), 'The interface has faded out')
  const low = await until(p, async () => {
    const c = await p.evaluate(() => window.__homescape.camera())
    return c.polar > 1.3 ? c : null
  })
  ok(Boolean(low), 'The camera is low in front of the house, the sky above it is free')
  ok(Boolean(await until(p, () => shows(p, '#year-greeting'))), 'At midnight the new year is welcomed')
  const year = await p.evaluate(() => String(new Date().getFullYear() + 1))
  ok((await p.innerText('#year-greeting')).includes(year), `The greeting names the year (${await p.innerText('#year-greeting')})`)
  const up = await until(p, async () => {
    const f = await fire(p)
    return f.bursts >= 3 ? f : null
  }, 30_000)
  ok(Boolean(up) && up.year === year, `Fireworks go up and write the year first (${up?.bursts} bursts, ${up?.year})`)
  ok(Boolean(up) && up.brightest > 0.2, 'Every burst lights up the home for a moment')
  ok(Boolean(up) && up.up.every((o) => Math.abs(o.x) < 1 && o.y > 0 && o.y < 1), 'They burst in the picture, above the house')
  ok(await p.evaluate(() => document.querySelector('main').dataset.night === 'true' || document.querySelector('main').getAttribute('data-night') === 'true'), 'The sky is dark for them')
  ok((await panelOpen(p)) === true, 'That the panel made room is not remembered')
  await p.click('#fireworks-stop')
  ok(Boolean(await until(p, async () => (await faded(p)) === '1' && !(await fire(p)).on)), 'The button ends them and the interface is back')
  await p.waitForTimeout(1500)
  ok(!(await fire(p)).on, 'They do not start again')
  await p.context().close()
}

/* ---------- who is busy or asleep ---------- */
const quiet = async () => {
  const p = await device()
  await fire(p, undefined, { step: 0.15 })
  await p.evaluate(() => window.__homescape.setMode('edit'))
  await midnight(p, 2)
  ok(Boolean(await until(p, () => shows(p, '#year-greeting'))), 'Who is drawing the plan gets the greeting')
  await p.waitForTimeout(800)
  ok(!(await fire(p)).on && (await faded(p)) === '1', 'But no fireworks over the work')
  await p.evaluate(() => window.__homescape.setMode('view'))
  ok(Boolean(await until(p, async () => (await fire(p)).on)), 'Back in view mode they still see the rest')
  await fire(p, 0)
  await lights(p, null, { festive: 'off' })
  await midnight(p, 2)
  await p.waitForTimeout(3200)
  ok(!(await shows(p, '#year-greeting')) && !(await fire(p)).on, 'With the festive lights switched off nothing happens at midnight')
  await p.evaluate(() => window.__homescape.setEntity({ entity_id: 'alarm_control_panel.night', state: 'armed_night', attributes: { friendly_name: 'Alarm' }, last_changed: '', last_updated: '' }))
  await lights(p, null, { festive: 'auto' })
  await midnight(p, 2)
  await p.waitForTimeout(3200)
  ok(!(await shows(p, '#year-greeting')) && !(await fire(p)).on, 'While the home sleeps (alarm on Night) it stays quiet')
  await p.context().close()
}

/* ---------- a tablet on the wall ---------- */
const wall = async () => {
  const p = await device({ width: 960, height: 600, store: { 'homescape-tablet': JSON.stringify({ awake: true, saver: 5, goHome: 2, start: 'dashboard' }) } })
  await fire(p, undefined, { step: 0.15 })
  await p.evaluate(() => window.__homescape.idle(30))
  ok(Boolean(await until(p, () => shows(p, '#saver'))), 'Nobody has touched the tablet for a while: the clock covers the screen')
  await midnight(p, 28)
  ok(Boolean(await until(p, async () => !(await shows(p, '#saver')))), 'Half a minute before midnight the tablet wakes up')
  ok(!(await shows(p, '#dashboard')), 'It shows the home, not the Dashboard it starts with')
  await midnight(p, 1)
  ok(Boolean(await until(p, async () => (await fire(p)).on, 20_000)), 'At midnight the fireworks go up')
  await p.evaluate(() => window.__homescape.idle(30))
  await p.waitForTimeout(1200)
  ok(!(await shows(p, '#saver')), 'The clock does not cover them')
  await p.context().close()
}

/* ---------- fireworks to try out ---------- */
const rehearsal = async () => {
  const p = await device({ width: 390, height: 844 })
  await fire(p, undefined, { step: 0.15 })
  await p.click('#more-menu')
  await openSettings(p, 'look')
  await p.click('#settings-fireworks')
  ok(Boolean(await until(p, async () => (await fire(p)).on)) && !(await shows(p, '#settings')), 'The button in the settings closes them and starts the fireworks')
  await until(p, async () => (await faded(p)) === '0')
  await p.mouse.click(195, 300)
  ok(Boolean(await until(p, async () => (await faded(p)) === '1')), 'A touch brings the interface back')
  ok((await fire(p)).on, 'The fireworks go on behind it')
  ok(!(await p.evaluate(() => window.__homescape.getState().layout.selection)), 'That touch pressed nothing below')
  await fire(p, 0)
  await fire(p, 2)
  ok(Boolean(await until(p, async () => (await fire(p)).on)), 'They start again')
  ok(Boolean(await until(p, async () => !(await fire(p)).on, 40_000)), 'After the last burst they end by themselves')
  await p.context().close()
}

const parts = { lamps, turn, quiet, wall, rehearsal }
const only = process.argv.slice(2)
for (const [name, run] of Object.entries(parts)) if (!only.length || only.includes(name)) await run()

ok(!errors.length, `No console errors${errors.length ? `: ${errors[0]}` : ''}`)
await b.close()
console.log(failures ? `\n${failures} checks failed` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
