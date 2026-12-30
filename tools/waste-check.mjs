// The waste collection (user request, December 2026: "the tablet reminds you the evening before, and the bins stand in front
// of the house"): the days read from the calendars and sensors of Home Assistant, the reminder and "Bins are out", what is
// shared with other devices, the bins in the 3D home and their way to the street. On a fake live home (dev/fakeLive.ts), then
// in the sample home. The clock is moved with the test hook waste(). Run with the dev server open: `npm run check:waste`
import { chromium } from 'playwright'
import { openSettings } from './settings.mjs'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'
const HOUR = 3_600_000

let failures = 0
const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const errors = []
const device = async ({ width = 1180, height = 700, store = {} } = {}) => {
  const ctx = await b.newContext({ viewport: { width, height }, locale: 'en' })
  await ctx.addInitScript((store) => {
    if (localStorage.getItem('homescape-lang')) return
    const street = JSON.stringify({ cars: false, walkers: false, kids: false })
    for (const [k, v] of Object.entries({ 'homescape-lang': 'en', 'homescape-quality': 'lite', 'homescape-hint-controls': '1', 'homescape-street': street, ...store })) localStorage.setItem(k, v)
  }, store)
  const p = await ctx.newPage()
  p.setDefaultTimeout(12_000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(BASE)
  await p.waitForSelector('body[data-ready="1"]', { timeout: 60_000 })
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
const waste = (p, at) => p.evaluate((at) => window.__homescape.waste(at), at)
const shows = (p, sel) => p.locator(sel).first().isVisible()
const text = (p, sel) => p.locator(sel).first().innerText()
const toasts = (p) => p.evaluate(() => [...document.querySelectorAll('[role="status"]')].map((e) => e.textContent).join(' | '))

/** What Home Assistant keeps for the user about it; a value: written on another device */
const kept = (p, value) => p.evaluate((v) => window.__homescape.fakeRemote(v, 'homescape-waste'), value)

/**
 * A live home with a calendar of its own for the collections, one of the family that has another one among its appointments,
 * and a sensor for the glass. Returns midnight of the day so many days from today.
 */
const live = async (p) =>
  p.evaluate(async () => {
    const H = window.__homescape
    const day = (n) => {
      const d = new Date()
      d.setHours(0, 0, 0, 0)
      d.setDate(d.getDate() + n)
      return d
    }
    const date = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const all = (n, summary) => ({ start: date(day(n)), end: date(day(n + 1)), summary })
    const at = (n, h, summary) => ({ start: new Date(day(n).getTime() + h * 3_600_000).toISOString(), end: new Date(day(n).getTime() + (h + 1) * 3_600_000).toISOString(), summary })
    const events = {
      'calendar.odvoz': [all(2, 'Embalaža'), all(3, 'Biološki odpadki'), all(9, 'Embalaža')],
      'calendar.family': [at(1, 18, 'Football'), all(2, 'Paper collection'), all(4, 'Müller family visits')],
    }
    const e = (entity_id, state, attributes) => ({ entity_id, state, attributes, last_changed: new Date().toISOString(), last_updated: new Date().toISOString() })
    const list = [
      e('calendar.odvoz', 'off', { friendly_name: 'Odvoz smeti' }),
      e('calendar.family', 'off', { friendly_name: 'Family' }),
      e('sensor.glass_pickup', date(day(5)), { friendly_name: 'Glass pickup', device_class: 'date' }),
      e('light.hall', 'off', { friendly_name: 'Hall' }),
    ]
    await H.fakeHome({
      entities: Object.fromEntries(list.map((x) => [x.entity_id, x])),
      areas: { 'light.hall': 'hall' },
      answers: {
        call_service: (m) => (m.domain === 'calendar' && m.service === 'get_events' ? { response: Object.fromEntries([m.target.entity_id].flat().map((id) => [id, { events: events[id] ?? [] }])) } : {}),
      },
    })
    await H.fakeLive([
      { area_id: 'living', name: 'Living room' },
      { area_id: 'kitchen', name: 'Kitchen' },
      { area_id: 'hall', name: 'Hallway' },
    ])
    return day(2).getTime()
  })

/* ---------- the days and the reminder ---------- */
const days = async () => {
  const p = await device()
  const day = await live(p)
  const found = await until(p, async () => {
    const w = await waste(p)
    return w.days.length >= 4 ? w : null
  })
  const kinds = (d) => d.bins.map((x) => x.kind).join('+')
  ok(found && found.days.map(kinds).join(' ') === 'packaging+paper bio glass packaging', `Calendars and sensors give the days, two on the same day together (${found?.days.map(kinds).join(' ')})`)
  await waste(p, day - 8 * HOUR)
  ok(/Tomorrow/i.test(await text(p, '#kpi-waste')) && !(await waste(p)).due, 'In the afternoon before the chip only says that it is tomorrow')
  await p.click('#kpi-waste')
  const rows = await p.locator('#waste-card [data-waste-day]').allInnerTexts()
  ok(rows.length === 4 && /Packaging/.test(rows[0]) && /Paper/.test(rows[0]) && /Organic waste/.test(rows[1]) && /Glass/.test(rows[2]), `Its list has the coming days (${rows.length})`)
  await p.click('#kpi-waste')
  await p.click('#kpi-agenda')
  const agenda = await text(p, '[data-agenda]')
  ok(/Football/.test(agenda) && /Müller/.test(agenda) && !/Paper collection|Embalaža/.test(agenda), 'The calendar chip leaves the collections out')
  await p.click('#kpi-agenda')

  // The evening comes: half a minute later the app says so
  await waste(p, day - 7 * HOUR - 5000)
  ok(!(await waste(p)).due, 'Until five nobody is reminded')
  await waste(p, day - 7 * HOUR + 1000)
  ok((await waste(p)).due && /Put the bins out: Packaging, Paper/.test((await until(p, async () => (/bins/.test(await toasts(p)) ? toasts(p) : null))) ?? ''), 'At five in the evening the app says which bins go out')
  ok(/Put the bins out/.test(await text(p, '#kpi-waste')), 'The chip says it until they are out')
  ok(!(await p.locator('#kpi-attention').count()) || !/bin/i.test(await text(p, '#kpi-attention')), 'It does not stand among the alerts a second time')
  await p.click('button[role="tab"][aria-label="Dashboard"]')
  ok(await until(p, () => shows(p, '#dash-waste-out')), 'The Dashboard has a card for it with the button')
  await p.click('button[role="tab"][aria-label="View"]')

  // Said and taken back, shared through Home Assistant
  await p.click('#kpi-waste')
  await p.click('#waste-out')
  const said = await kept(p)
  ok((await waste(p)).isOut && said?.out && (await shows(p, '[data-bins-done]')), `"Bins are out" ends the reminder and is kept for the other devices (${said?.out})`)
  ok(/Tomorrow/i.test(await text(p, '#kpi-waste')), 'The chip says the day again')
  await p.click('#waste-out-undo')
  ok(!(await waste(p)).isOut && (await kept(p)).out === null, 'Undo takes it back')
  await kept(p, { out: said.out, calendar: null })
  ok(await until(p, async () => (await waste(p)).isOut), 'Somebody says it on the phone: this device knows')
  await p.keyboard.press('Escape')

  // The next one
  await waste(p, day + 13.9 * HOUR)
  ok((await waste(p)).next.key === said.out, 'Until two in the afternoon the day still counts')
  await waste(p, day + 14.1 * HOUR)
  const after = await waste(p)
  ok(after.next.key !== said.out && kinds(after.next) === 'bio' && !after.isOut && !after.due, 'Then the next collection is the one that counts')

  // Settings
  await waste(p, day + 19 * HOUR)
  ok((await waste(p)).due && /Put the bins out/.test(await text(p, '#kpi-waste')), 'And in its evening the reminder is back')
  await openSettings(p, 'sound')
  await p.click('#settings-waste')
  await p.click('#settings-close')
  ok(/Tomorrow/i.test(await text(p, '#kpi-waste')) && (await waste(p)).bins.length === 0, 'Switched off in the settings nothing reminds on this device, the day still shows')
  const only = await p.evaluate(async () => {
    const m = await window.__homescape.fakeHome()
    return { calls: (await window.__homescape.fakeLiveCalls()).map((c) => `${c.domain}.${c.service}`), services: [...new Set(m.filter((x) => x.type === 'call_service').map((x) => `${x.domain}.${x.service}`))] }
  })
  ok(!only.calls.length && only.services.join() === 'calendar.get_events', `Home Assistant is only read (${[...only.calls, ...only.services].join(', ')})`)
  await p.context().close()
}

/* ---------- the bins of a home in the 3D view ---------- */
const scene = async () => {
  const p = await device({ store: { 'homescape-roof-v2': 'off' } })
  const day = await live(p)
  await until(p, async () => (await waste(p)).days.length >= 4)
  await waste(p, day - 9 * HOUR)
  ok((await waste(p)).bins.length === 0, 'By day no bins stand in front of the house')
  await waste(p, day - 4 * HOUR)
  const at = await until(p, async () => {
    const w = await waste(p)
    return w.bins.length === 2 && w.bins.every((x) => x.size === 1) && !w.moving ? w : null
  })
  ok(at && at.bins.every((x) => x.at === 'home' && x.lean === 0) && at.tag, 'In the evening those of tomorrow wait by the house, with a tag above them')
  const outside = await p.evaluate((bins) => {
    const { layout, levelId } = window.__homescape.getState().layout
    const rooms = layout.levels.find((l) => l.id === levelId).rooms.filter((r) => !r.type || r.type === 'room' || r.type === 'garage')
    const gap = (b, r) => Math.hypot(Math.max(r.x - b.x, 0, b.x - r.x - r.w), Math.max(r.z - b.z, 0, b.z - r.z - r.d))
    return bins.map((b) => Math.min(...rooms.flatMap((r) => [r, ...(r.parts ?? [])]).map((r) => gap(b, r))))
  }, at?.bins ?? [])
  ok(outside.length === 2 && outside.every((d) => d > 0.4 && d < 1.2), `They stand outside along the wall (${outside.map((d) => d.toFixed(2)).join(', ')} m from it)`)
  const [one, two] = at?.bins ?? []
  ok(Math.hypot(one.x - two.x, one.z - two.z) > 0.65, 'Next to each other, not in each other')

  // A press opens the list
  const spot = await p.evaluate(([x, z]) => window.__homescape.project(x, 0.7, z), [one.x, one.z])
  await p.mouse.click(spot.x, spot.y)
  ok(await until(p, () => shows(p, '#waste-card')), 'A press on a bin opens the list')
  await p.click('#waste-out')
  const way = await until(p, async () => {
    const w = await waste(p)
    return w.bins.some((x) => x.at === 'way' && x.lean > 0.9) ? w : null
  })
  ok(way && !way.tag, '"Bins are out": they roll off, leaned back on their wheels, and the tag is gone')
  const there = await until(p, async () => {
    const w = await waste(p)
    return w.bins.length === 2 && w.bins.every((x) => x.at === 'street') && !w.moving ? w : null
  }, 40_000)
  ok(there && there.bins.every((x) => x.lean === 0), 'They stand upright again')
  const far = (there?.bins ?? []).map((x, i) => Math.hypot(x.x - at.bins[i].x, x.z - at.bins[i].z))
  ok(far.length === 2 && far.every((d) => d > 2), `Away from the house, on the way out (${far.map((d) => d.toFixed(1)).join(', ')} m)`)

  // Who looks later finds them there
  await p.evaluate(() => window.__homescape.setMode('edit'))
  ok(await until(p, async () => (await waste(p)).bins.length === 0), 'In edit mode there are none')
  await p.evaluate(() => window.__homescape.setMode('view'))
  ok(await until(p, async () => (await waste(p)).bins.length === 2 && (await waste(p)).bins.every((x) => x.at === 'street')), 'Afterwards they stand at the street right away')
  await waste(p, day + 14.5 * HOUR)
  ok(await until(p, async () => (await waste(p)).bins.some((x) => x.at === 'way')), 'When the day is over the empty ones roll back')
  ok(await until(p, async () => (await waste(p)).bins.length === 0, 40_000), 'and are gone')

  // A flat has no house in front of which they could stand
  await waste(p, day + 20 * HOUR)
  ok(await until(p, async () => (await waste(p)).bins.length === 1), 'The next evening the next one waits')
  await p.evaluate(() => window.__homescape.getState().layout.setApartment({ floor: 2 }))
  ok(await until(p, async () => (await waste(p)).bins.length === 0), 'In a flat only the interface reminds')
  await p.context().close()
}

/* ---------- the sample home and a phone ---------- */
const sample = async () => {
  const p = await device({ store: { 'homescape-roof-v2': 'off' } })
  await p.evaluate(() => window.__homescape.loadDemo('american'))
  const w = await until(p, async () => {
    const x = await waste(p)
    return x.next ? x : null
  })
  ok(w && w.days.length >= 8, `The sample home has a calendar of collections (${w?.days.length} days ahead)`)
  await waste(p, w.next.day - 4 * HOUR)
  const own = await until(p, async () => {
    const x = await waste(p)
    return x.bins.length ? x : null
  })
  ok(own && own.bins.every((x) => x.item && x.at === 'home'), 'The bins of the plan in the right colors are the bins')
  const top = (x, z) => p.evaluate(([x, z]) => window.__homescape.pick(x, 6, z, 0, -1, 0), [x, z])
  const hit = await until(p, async () => {
    const h = await top(own.bins[0].x, own.bins[0].z)
    return h && h.y > 0.8 ? h : null
  })
  ok(Boolean(hit), 'They stand where the plan has them')
  await p.evaluate(() => document.querySelector('#kpi-waste').click())
  await p.click('#waste-out')
  ok(await until(p, async () => (await waste(p)).bins.every((x) => x.at === 'street') && !(await waste(p)).moving, 60_000), 'They roll to the street')
  const empty = await until(p, async () => {
    const h = await top(own.bins[0].x, own.bins[0].z)
    return h && h.y < 0.3 ? h : null
  })
  ok(Boolean(empty), 'Their place beside the garage is empty meanwhile')
  ok(!JSON.parse((await p.evaluate(() => localStorage.getItem('homescape-waste'))) ?? '{}').out, 'What is said in the sample home is not kept')
  await p.context().close()

  const phone = await device({ width: 390, height: 844 })
  await phone.evaluate(() => window.__homescape.loadDemo('american'))
  const s = await until(phone, async () => {
    const x = await waste(phone)
    return x.next ? x : null
  })
  await waste(phone, s.next.day - 4 * HOUR)
  await phone.locator('#kpi-waste').scrollIntoViewIfNeeded()
  await phone.click('#kpi-waste')
  const box = await phone.locator('#waste-card').boundingBox()
  ok(box && box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844, 'On a phone the list fits the screen')
  const button = await phone.locator('#waste-out').boundingBox()
  ok(button && button.height >= 44 && button.width >= 200, 'with a button large enough for a thumb')
  await phone.context().close()
}

const parts = { days, scene, sample }
const only = process.argv.slice(2)
for (const [name, run] of Object.entries(parts)) if (!only.length || only.includes(name)) await run()

ok(!errors.length, `No console errors${errors.length ? `: ${errors[0]}` : ''}`)
await b.close()
console.log(failures ? `\n${failures} checks failed` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
