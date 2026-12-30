// Building with a finger (user report, December 2026: "on a phone or tablet the furniture cannot be moved left and right"):
// a swipe scrolls every row of Edit sideways, an upward pull or a held finger takes a card out of it, a tap chooses it and
// the next tap in the scene puts it there. Real touches through the browser, on a phone and on a tablet. Run with the dev
// server open: `npm run check:touch`
import { chromium } from 'playwright'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'
let failures = 0
const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const errors = []

const device = async (name, width, height) => {
  const ctx = await b.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, locale: 'en' })
  await ctx.addInitScript(() => {
    for (const [k, v] of Object.entries({ 'homescape-lang': 'en', 'homescape-quality': 'lite', 'homescape-hint-controls': '1', 'homescape-roof-v2': 'off' })) localStorage.setItem(k, v)
  })
  const p = await ctx.newPage()
  p.setDefaultTimeout(12_000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(BASE)
  await p.waitForSelector('body[data-ready="1"]', { timeout: 60_000 })
  await p.evaluate(() => window.__homescape.setMode('edit'))
  await p.waitForTimeout(700)

  const cdp = await ctx.newCDPSession(p)
  const touch = (type, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [{ x: Math.round(at.x), y: Math.round(at.y) }] : [] })
  /** A finger goes down, stays for a while, moves through the points and leaves */
  const finger = async (points, { hold = 0, steps = 8, rest = 0 } = {}) => {
    await touch('touchStart', points[0])
    if (hold) await p.waitForTimeout(hold)
    for (let i = 1; i < points.length; i++)
      for (let s = 1; s <= steps; s++) {
        const [a, c] = [points[i - 1], points[i]]
        await touch('touchMove', { x: a.x + ((c.x - a.x) * s) / steps, y: a.y + ((c.y - a.y) * s) / steps })
        await p.waitForTimeout(16)
      }
    if (rest) await p.waitForTimeout(rest)
    await touch('touchEnd')
  }
  const row = (id) => p.locator(`[data-wheel-row="${id}"]`)
  const left = (id) => row(id).evaluate((el) => Math.round(el.scrollLeft))
  const items = () => p.evaluate(() => window.__homescape.getState().layout.layout.levels[0].items.map((i) => ({ id: i.id, kind: i.kind, x: i.x, z: i.z })))
  const placing = () => p.evaluate(() => window.__homescape.placement())
  const undo = () => p.evaluate(() => window.__homescape.getState().layout.undo())
  /** Middle of the n-th card in the row, on the screen */
  const card = async (n) => {
    const box = await row('cards').locator('button').nth(n).boundingBox()
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const nameOf = (n) => row('cards').locator('button').nth(n).locator('span.text-center').innerText()
  return { name, p, finger, row, left, items, placing, undo, card, nameOf, width, height }
}

/** A place on the floor of the living room where a small thing fits, on the screen and free of the interface */
const freeSpot = (p) =>
  p.evaluate(() => {
    const H = window.__homescape
    const level = H.getState().layout.layout.levels[0]
    const spots = []
    for (const r of level.rooms)
      for (let x = r.x + 0.8; x < r.x + r.w - 0.8; x += 0.4)
        for (let z = r.z + 0.8; z < r.z + r.d - 0.8; z += 0.4) {
          const near = Math.min(...level.items.map((i) => Math.hypot(i.x - x, i.z - z)))
          const s = H.project(x, 0, z)
          if (near > 1.1 && document.elementFromPoint(s.x, s.y)?.tagName === 'CANVAS') spots.push({ ...s, world: { x, z }, near })
        }
    return spots.sort((a, b) => b.near - a.near)[0] ?? null
  })

const only = process.argv[2]
for (const [name, w, h] of [['phone', 390, 844], ['tablet', 1280, 800]].filter(([x]) => !only || x === only)) {
  const d = await device(name, w, h)
  const { p } = d
  // Sideways: both rows go along with the finger, nothing is picked up
  for (const id of ['tabs', 'cards']) {
    const box = await d.row(id).boundingBox()
    const y = box.y + box.height / 2
    const over = await d.row(id).evaluate((el) => el.scrollWidth - el.clientWidth)
    if (over < 40) {
      ok(true, `${name}: the ${id} fit the screen, nothing to scroll`)
      continue
    }
    const from = { x: box.x + box.width * 0.8, y }
    const before = await d.items()
    await d.finger([from, { x: box.x + box.width * 0.2, y: y + 3 }])
    await p.waitForTimeout(500)
    const there = await d.left(id)
    await d.finger([{ x: box.x + box.width * 0.2, y }, { x: box.x + box.width * 0.95, y }])
    await p.waitForTimeout(500)
    const back = await d.left(id)
    ok(there > 60 && back < there && !(await d.placing()).target && (await d.items()).length === before.length, `${name}: a finger moves the ${id} left and right (0, ${there}, ${back} of ${over} px), nothing is picked up`)
  }

  // Up and out of the row: the card comes along and stands where the finger lets go
  await p.locator('[data-build-tab="decor"]').first().evaluate((el) => el.click())
  await p.fill('#build-search', 'plant')
  await p.waitForTimeout(400)
  const names = await d.row('cards').locator('button span.text-center').allInnerTexts()
  const n = names.findIndex((x) => /^(Plant|Houseplant|Potted plant)$/i.test(x))
  const at = Math.max(0, n)
  await d.row('cards').locator('button').nth(at).scrollIntoViewIfNeeded()
  const spot = await freeSpot(p)
  const had = (await d.items()).length
  const c = await d.card(at)
  await d.finger([c, { x: c.x + 2, y: c.y - 60 }, spot], { rest: 350 })
  await p.waitForTimeout(400)
  let now = await d.items()
  ok(now.length === had + 1 && !(await d.placing()).target, `${name}: pulled up out of the row, "${await d.nameOf(at)}" stands in the room (${had} -> ${now.length} items)`)
  if (now.length > had) await d.undo()

  // Held for a moment it can be taken in any direction
  const c2 = await d.card(at)
  const l0 = await d.left('cards')
  await d.finger([c2, { x: c2.x + (c2.x > w / 2 ? -90 : 90), y: c2.y }, spot], { hold: 700, rest: 350 })
  await p.waitForTimeout(400)
  now = await d.items()
  ok(now.length === had + 1 && (await d.left('cards')) === l0, `${name}: held for a moment it comes along sideways too, the row stays (${had} -> ${now.length} items)`)
  if (now.length > had) await d.undo()

  // Tap the card, tap the place
  const c3 = await d.card(at)
  await d.finger([c3])
  await p.waitForTimeout(250)
  const chosen = await d.placing()
  ok(chosen.target && chosen.via === 'click', `${name}: a tap chooses the card (${chosen.via})`)
  await d.finger([spot], { hold: 60 })
  await p.waitForTimeout(500)
  now = await d.items()
  const put = now.at(-1)
  ok(now.length === had + 1 && Math.hypot(put.x - spot.world.x, put.z - spot.world.z) < 0.5, `${name}: a tap in the room puts it there (${had} -> ${now.length} items)`)
  if (now.length > had) await d.undo()

  // A finger that changes its mind
  const c4 = await d.card(at)
  await d.finger([c4, { x: c4.x, y: c4.y - 70 }, { x: c4.x, y: c4.y }])
  await p.waitForTimeout(250)
  ok((await d.items()).length === had && !(await d.placing()).target, `${name}: brought back to the bar it is put away`)
  await p.context().close()
}

ok(!errors.length, `No page errors${errors.length ? `: ${errors[0]}` : ''}`)
await b.close()
console.log(failures ? `\n${failures} checks failed` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
