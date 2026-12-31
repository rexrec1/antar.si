// The waste collection (user request, December 2026: "the tablet reminds you the evening before, and the bins stand in front
// of the house"): the days read from the calendars and sensors of Home Assistant, the reminder and "Bins are out", what is
// shared with other devices, the bins in the 3D home and their way to the street. On a fake live home (dev/fakeLive.ts), then
// in the sample home; and the days entered in the app itself (user report: "I cannot find where to add a calendar for the
// waste"), from the home's card, the list and the settings. The clock is moved with the test hook waste(). Run with the dev
// server open: `npm run check:waste`; one part alone: `npm run check:waste -- own` (days, scene, tag, own, ways, sample)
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
/** The sample home. Without a graphics card one picture of it takes a second and more, and every press waits for several: more patience there */
const sampleHome = async (p) => {
  p.setDefaultTimeout(60_000)
  await p.evaluate(() => window.__homescape.loadDemo('american'))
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

/* ---------- the tag above the bins ---------- */
/** The tag, where the bins below it stand on the screen, and which names of rooms are to be read, lie on it or on the bins */
const tagNow = (p) =>
  p.evaluate(async () => {
    const H = window.__homescape
    const { bins } = await H.waste()
    const el = document.querySelector('[data-bins-tag]')
    if (!el || !bins.length) return null
    const r = el.getBoundingClientRect()
    const on = bins.map((b) => H.project(b.x, 0.6, b.z))
    const names = [...document.querySelectorAll('[data-room-tag]')]
      .filter((n) => getComputedStyle(n.parentElement).visibility === 'visible' && !(Number(getComputedStyle(n.parentElement).opacity) < 0.5))
      .map((n) => ({ name: n.textContent, r: n.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0)
    const over = names.filter(({ r: n }) => (n.right > r.left && n.left < r.right && n.bottom > r.top && n.top < r.bottom) || on.some((q) => q.x > n.left && q.x < n.right && q.y > n.top && q.y < n.bottom))
    const top = H.project(bins.reduce((a, b) => a + b.x, 0) / bins.length, 1.3, bins.reduce((a, b) => a + b.z, 0) / bins.length)
    return { x: r.x, y: r.y, w: r.width, h: r.height, off: Math.hypot(r.x + r.width / 2 - top.x, r.bottom - top.y), names: names.map((n) => n.name), over: over.map((n) => n.name), text: el.textContent }
  })
/** The evening before the next collection, with the tag at its place */
const evening = async (p) => {
  const s = await until(p, async () => {
    const x = await waste(p)
    return x.next ? x : null
  }, 40_000)
  await waste(p, s.next.day - 4 * HOUR)
  return until(p, async () => {
    const x = await tagNow(p)
    return x && x.off < 14 && !x.over.length ? x : null
  }, 30_000)
}

const tag = async () => {
  // In the sample home the bins stand between a driveway, gardens and a carport with names of their own
  const p = await device()
  await sampleHome(p)
  const at = await evening(p)
  ok(at && /Put the bins out/.test(at.text) && at.h >= 34, `The tag hangs right above the bins (${at?.off.toFixed(0)} px from them, ${at?.w.toFixed(0)} x ${at?.h.toFixed(0)} px)`)
  const over = []
  for (let i = 0; i < 4; i++) {
    await p.keyboard.press('KeyE')
    await p.waitForTimeout(1100)
    const x = await until(p, async () => {
      const x = await tagNow(p)
      return x && !x.over.length ? x : null
    }, 4000)
    if (!x) over.push(...((await tagNow(p))?.over ?? ['no tag']))
  }
  ok(!over.length, `No name of a room lies on it or on the bins, from four sides${over.length ? `: ${over.join(', ')}` : ''}`)
  await p.screenshot({ path: 'shots/waste-tag.png' })

  const { x, y, w, h, names: before } = await tagNow(p)
  await p.mouse.click(x + w / 2, y + h / 2)
  ok(await until(p, () => shows(p, '#waste-card'), 40_000), 'A press on it opens the list')
  await p.click('#waste-out')
  const after = await until(p, async () => {
    const names = await p.evaluate(() => (document.querySelector('[data-bins-tag]') ? null : [...document.querySelectorAll('[data-room-tag]')].filter((n) => getComputedStyle(n.parentElement).visibility === 'visible' && Number(getComputedStyle(n.parentElement).opacity) > 0.9).map((n) => n.textContent)))
    return names && names.length > before.length ? names : null
  }, 40_000)
  ok(after, `"Bins are out": it is gone, and the names that made way are back (${after?.filter((n) => !before.includes(n)).join(', ')})`)
  await p.context().close()

  // Nobody is home: those who wait at the front door stand next to the bins, and their names (part of the picture) must not lie under the tag
  const q = await device()
  const day = await live(q)
  await until(q, async () => (await waste(q)).days.length >= 4)
  await q.evaluate(() => {
    const H = window.__homescape
    H.getState().layout.setHousehold([
      { id: 'r1', name: 'Ana', gender: 'female' },
      { id: 'r2', name: 'Marko', gender: 'male' },
      { id: 'r3', name: 'Tina', gender: 'female', age: 'teen' },
    ])
    const now = new Date().toISOString()
    return H.fakeEntity({ entity_id: 'alarm_control_panel.home', state: 'armed_away', attributes: { friendly_name: 'Home alarm', supported_features: 3 }, last_changed: now, last_updated: now })
  })
  await waste(q, day - 4 * HOUR)
  const under = () =>
    q.evaluate(async () => {
      const r = document.querySelector('[data-bins-tag]')?.getBoundingClientRect()
      const { width, height } = document.querySelector('canvas').getBoundingClientRect()
      const names = await window.__homescape.nameTags()
      const lie = (n) => {
        const [x, foot] = [width / 2 + n.x * height, height / 2 - n.y * height]
        return Math.abs(x - r.x - r.width / 2) < (n.w * height + r.width) / 2 && foot > r.top + 1 && foot - n.h * height < r.bottom
      }
      return { names: names.length, lie: r ? names.filter(lie).length : -1 }
    })
  const waiting = await until(q, async () => (await under()).names === 3 && (await under()).lie >= 0, 60_000)
  let lie = 0
  for (let i = 0; i < 8; i++) {
    await q.keyboard.press('KeyE')
    await q.waitForTimeout(900)
    // Names slide to their place
    if (!(await until(q, async () => (await under()).lie === 0, 4000))) lie += 1
  }
  ok(waiting && !lie, `The names of people who wait beside them are not under it, from eight sides${lie ? ` (under it from ${lie})` : ''}`)
  // On the heat map only the values count; the walk has no labels, there the tag is part of the picture
  await q.keyboard.press('KeyH')
  ok(await until(q, async () => !(await q.locator('[data-bins-tag]').count())), 'The heat map does without it')
  await q.keyboard.press('KeyH')
  await until(q, () => q.locator('[data-bins-tag]').count())
  const known = (await under()).names
  await q.click('#fps-toggle')
  ok(await until(q, async () => !(await q.locator('[data-bins-tag]').count()) && (await waste(q)).tag), `In the walk it hangs above the bins as well (${known})`)
  await q.context().close()

  // On a phone it is as large as anywhere: a finger finds it
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'en', hasTouch: true, isMobile: true })
  await ctx.addInitScript(() => {
    for (const [k, v] of Object.entries({ 'homescape-lang': 'en', 'homescape-quality': 'lite', 'homescape-hint-controls': '1', 'homescape-street': JSON.stringify({ cars: false, walkers: false, kids: false }) })) localStorage.setItem(k, v)
  })
  const phone = await ctx.newPage()
  phone.setDefaultTimeout(12_000)
  phone.on('pageerror', (e) => errors.push(e.message))
  await phone.goto(BASE)
  await phone.waitForSelector('body[data-ready="1"]', { timeout: 60_000 })
  await live(phone)
  const small = await evening(phone)
  const reach = small && (await phone.evaluate(({ x, y, w, h }) => [y - 3, y + h + 3].every((v) => document.elementFromPoint(x + w / 4, v)?.closest('[data-bins-tag]')), small))
  ok(small && small.w <= 390 * 0.8 && reach, `On a phone it can be read and pressed (${small?.w.toFixed(0)} x ${small?.h.toFixed(0)} px, and a little beyond)`)
  await phone.screenshot({ path: 'shots/waste-tag-phone.png' })
  if (small) await phone.touchscreen.tap(small.x + small.w / 2, small.y + small.h / 2)
  ok(await until(phone, () => shows(phone, '#waste-card')), 'with the list behind it')
  await ctx.close()
}

/* ---------- days entered in the app itself ---------- */
const DAY_MS = 86_400_000
/** Midnight so many days from today, as the app counts them, and its name in the plan */
const from = (n) => {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
}
const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const rounds = (p) => p.evaluate(() => window.__homescape.getState().layout.layout.waste ?? null)
/** Shows the month of a day in the window */
const turnTo = async (p, d) => {
  const want = key(d).slice(0, 7)
  for (let i = 0; i < 20; i++) {
    const now = await p.locator('[data-waste-month]').getAttribute('data-waste-month')
    if (now === want) return
    await p.click(now < want ? '#waste-month-next' : '#waste-month-back')
  }
}
/** What the month shows on a day */
const onDay = async (p, n) => {
  await turnTo(p, from(n))
  return p.locator(`#waste-plan [data-day="${key(from(n))}"]`).getAttribute('data-kinds')
}
const press = async (p, n) => {
  await turnTo(p, from(n))
  await p.click(`#waste-plan [data-day="${key(from(n))}"]`)
}
const often = (p, kind, value) => p.selectOption(`[data-waste-round="${kind}"] [data-waste-every]`, value)

const own = async () => {
  const p = await device({ store: { 'homescape-roof-v2': 'off' } })
  await p.evaluate(() => window.__homescape.fakeLive())
  ok(await until(p, () => shows(p, '#overview-waste')), 'Nobody knows the days: the card of the home offers to enter them')
  ok(!(await p.locator('#kpi-waste').count()), 'and no chip speaks of a collection')
  await p.click('#overview-waste')
  ok(await shows(p, '#waste-plan'), 'A press opens a month')
  const heads = await p.evaluate(() => [document.querySelector('#waste-plan [aria-current="date"]')?.dataset.day, document.querySelectorAll('#waste-plan [data-day]').length])
  ok(heads[0] === key(new Date()) && heads[1] >= 28, `with every day of it, today marked (${heads.join(', ')})`)

  await press(p, 2)
  await p.click('[data-waste-kind="paper"]')
  ok(JSON.stringify((await rounds(p)).map(({ kind, from, every }) => ({ kind, from, every }))) === JSON.stringify([{ kind: 'paper', from: key(from(2)), every: 2 }]), 'A day and a bin: collected from that day on, every two weeks')
  const two = [await onDay(p, 2), await onDay(p, 9), await onDay(p, 16), await onDay(p, 30)]
  ok(two.join('|') === 'paper||paper|paper', `The month shows them (${two.join('|')})`)
  await press(p, 2)
  await often(p, 'paper', '4')
  const four = [await onDay(p, 2), await onDay(p, 16), await onDay(p, 30)]
  ok(four.join('|') === 'paper||paper', 'Another rhythm: every four weeks')
  await press(p, 9)
  await p.click('[data-waste-kind="packaging"]')
  ok((await rounds(p))[1].every === 4, 'The next bin begins with the rhythm chosen last')
  await often(p, 'packaging', '1')
  // The same weekday of every month: worked out here once more
  await press(p, 5)
  await p.click('[data-waste-kind="glass"]')
  await often(p, 'glass', 'month')
  const nth = Math.ceil(from(5).getDate() / 7)
  const next = new Date(from(5).getFullYear(), from(5).getMonth() + 1, 1)
  const list = []
  for (let d = next; d.getMonth() === next.getMonth(); d = new Date(d.getTime() + DAY_MS + 7_200_000)) {
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate())
    if (d.getDay() === from(5).getDay()) list.push(d)
  }
  await turnTo(p, next)
  const glass = await p.evaluate(() => [...document.querySelectorAll('#waste-plan [data-day]')].filter((e) => e.dataset.kinds.split(' ').includes('glass')).map((e) => e.dataset.day))
  ok(glass.join() === key(nth === 5 ? list.at(-1) : list[nth - 1]), `Every month: the same weekday of the next one (${glass.join()})`)

  // A holiday: one day is left out, and comes back
  await press(p, 23)
  await p.click('[data-waste-kind="packaging"]')
  ok(await shows(p, '#waste-ask'), 'Taking a bin off a day that comes again asks: this day or all of them')
  await p.click('#waste-drop-day')
  const left = [await onDay(p, 16), await onDay(p, 23), await onDay(p, 30)]
  ok(left.join('|') === 'packaging||packaging paper', `Only this day: the others stay (${left.join('|')})`)
  await press(p, 23)
  await p.click('[data-waste-kind="packaging"]')
  ok((await onDay(p, 23)) === 'packaging' && (await rounds(p)).filter((r) => r.kind === 'packaging').length === 1 && !(await rounds(p))[1].skip, 'Pressed again it is back in its round')

  // Something else, with a name
  await press(p, 3)
  await p.click('[data-waste-kind="other"]')
  await often(p, 'other', '0')
  await p.fill('[data-waste-name]', 'Bulky waste')
  await p.press('[data-waste-name]', 'Enter')
  const lines = await p.locator('[data-waste-line]').allInnerTexts()
  ok(lines.length === 4 && /Paper\s+Every 4 weeks/.test(lines[0]) && /Bulky waste/.test(lines[1]) && /Glass\s+Every month/.test(lines[2]) && /Packaging\s+Every week/.test(lines[3]), `The list below says what was entered, the next one first (${lines.map((l) => l.replace(/\s+/g, ' ')).join(' | ')})`)
  await p.keyboard.press('Escape')
  ok(!(await p.locator('#waste-plan').count()) && !(await p.locator('#overview-waste').count()), 'Escape closes the window, and the card has nothing left to offer')

  // They count like those of Home Assistant
  const w = await waste(p)
  ok(w.days.slice(0, 4).map((d) => d.bins.map((x) => x.kind).join('+')).join(' ') === 'paper other glass packaging', `The app knows the coming days (${w.days.map((d) => d.bins.map((x) => x.kind).join('+')).join(' ')})`)
  await p.click('#kpi-waste')
  const rows = await p.locator('#waste-card [data-waste-day]').allInnerTexts()
  ok(/Paper/.test(rows[0]) && /Bulky waste/.test(rows[1]), 'The chip lists them, what has a name with its name')
  await p.keyboard.press('Escape')
  await waste(p, from(2).getTime() - 4 * HOUR)
  ok((await waste(p)).due && /Put the bins out/.test(await text(p, '#kpi-waste')), 'The evening before the app reminds')
  ok(await until(p, async () => (await waste(p)).bins.some((x) => x.at === 'home' && x.size === 1)), 'and the bin stands in front of the house')
  await p.click('#kpi-waste')
  await p.click('#waste-out')
  ok(await until(p, async () => (await waste(p)).isOut && Boolean((await kept(p))?.out)), '"Bins are out" ends it, on the other devices too')

  // The plan carries them: this browser, and Home Assistant for the other devices
  const plan = await until(p, () => p.evaluate(async () => (await window.__homescape.fakeRemote())?.homes?.find((h) => h.layout.waste)?.layout.waste ?? null))
  ok(plan?.length === 4, 'Other devices get the days with the plan')
  const calls = await p.evaluate(async () => (await window.__homescape.fakeLiveCalls()).map((c) => `${c.domain}.${c.service}`))
  ok(!calls.length, 'In Home Assistant itself nothing is changed')
  await p.reload()
  await p.waitForSelector('body[data-ready="1"]', { timeout: 60_000 })
  ok((await rounds(p))?.length === 4, 'After a reload they are still there')

  // Away again
  await until(p, () => shows(p, '#kpi-waste'))
  await p.click('#kpi-waste')
  await p.click('#waste-days')
  const bin = p.locator('[data-waste-line="paper"] [data-waste-remove]')
  await bin.click()
  ok((await rounds(p)).length === 4, 'One press on the bin next to a line removes nothing')
  await bin.click()
  ok((await rounds(p)).map((r) => r.kind).join() === 'packaging,glass,other', 'the second one removes it')
  await press(p, 9)
  await p.click('[data-waste-kind="packaging"]')
  await p.click('#waste-drop-all')
  ok((await rounds(p)).map((r) => r.kind).join() === 'glass,other', 'All days of a bin go at once')
  await p.evaluate(() => window.__homescape.getState().layout.undo())
  ok((await rounds(p)).length === 3, 'and come back with undo')
  await p.context().close()
}

/* ---------- the ways to that window, next to Home Assistant's days, with a PIN and on a phone ---------- */
const ways = async () => {
  const p = await device()
  await live(p)
  await until(p, async () => (await waste(p)).days.length >= 4)
  ok(!(await p.locator('#overview-waste').count()), 'Home Assistant knows the days: the card offers nothing')
  await openSettings(p, 'sound')
  await p.click('#settings-waste-days')
  await press(p, 2)
  const there = await p.evaluate(() => [...document.querySelectorAll('[data-waste-kind]')].filter((e) => e.getAttribute('aria-pressed') === 'true').map((e) => `${e.dataset.wasteKind}${e.disabled ? ' fixed' : ''}`).join(', '))
  ok((await onDay(p, 2)) === 'packaging paper' && there === 'packaging fixed, paper fixed' && /Home Assistant/.test(await text(p, '#waste-plan')), `The settings lead to it too; what Home Assistant says is shown, not changed (${there})`)
  await p.click('[data-waste-kind="mixed"]')
  ok(await until(p, async () => (await waste(p)).days[0].bins.length === 3), 'A bin that Home Assistant forgot is added to its day')
  await p.keyboard.press('Escape')
  ok(!(await p.locator('#waste-plan').count()) && (await shows(p, '#settings')), 'Escape goes back to the settings')

  // A tablet for everybody: the days belong to whoever has the PIN
  await openSettings(p, 'tablet')
  await p.click('#pin-set')
  const type = async (pin) => {
    for (const d of pin) await p.click(`[data-pin-keys] button[aria-label="${d}"]`)
  }
  await type('1234')
  await type('1234')
  await p.click('#settings-close')
  await p.reload()
  await p.waitForSelector('body[data-ready="1"]', { timeout: 60_000 })
  await until(p, () => shows(p, '#kpi-waste'))
  await p.click('#kpi-waste')
  await p.click('#waste-days')
  ok((await shows(p, '#pin-pad')) && !(await p.locator('#waste-plan').count()), 'With a PIN on the tablet the window asks for it first')
  await type('1234')
  ok(await until(p, () => shows(p, '#waste-plan')), 'and opens with the right one')
  await p.context().close()

  const phone = await device({ width: 390, height: 844 })
  await phone.evaluate(() => window.__homescape.fakeLive())
  await until(phone, () => shows(phone, '#overview-waste'))
  await phone.click('[data-waste-hint-close]')
  await phone.reload()
  await phone.waitForSelector('body[data-ready="1"]', { timeout: 60_000 })
  await phone.evaluate(() => window.__homescape.fakeLive())
  await phone.waitForTimeout(1500)
  ok(!(await phone.locator('#overview-waste').count()), 'Whoever does not want it is not asked again')
  await openSettings(phone, 'sound')
  await phone.click('#settings-waste-days')
  await press(phone, 1)
  await phone.click('[data-waste-kind="bio"]')
  const fit = await phone.evaluate(() => {
    const box = document.querySelector('#waste-plan').getBoundingClientRect()
    const wide = [...document.querySelectorAll('#waste-plan *')].filter((e) => e.getBoundingClientRect().right > box.right + 0.5).length
    const small = [...document.querySelectorAll('#waste-plan button, #waste-plan select')].filter((e) => {
      const r = e.getBoundingClientRect()
      return (r.height < 44 || r.width < 44) && e.getAttribute('role') !== 'switch'
    })
    return { inside: box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight + 0.5 && box.top >= 0, wide, small: small.map((e) => e.id || e.dataset.day || e.textContent) }
  })
  ok(fit.inside && !fit.wide && !fit.small.length, `On a phone the window fits and every button is large enough for a thumb (${JSON.stringify(fit)})`)
  await phone.context().close()
}

/* ---------- the sample home and a phone ---------- */
const sample = async () => {
  const p = await device({ store: { 'homescape-roof-v2': 'off' } })
  await sampleHome(p)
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
  await sampleHome(phone)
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

const parts = { days, scene, tag, own, ways, sample }
const only = process.argv.slice(2)
for (const [name, run] of Object.entries(parts)) if (!only.length || only.includes(name)) await run()

ok(!errors.length, `No console errors${errors.length ? `: ${errors[0]}` : ''}`)
await b.close()
console.log(failures ? `\n${failures} checks failed` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
