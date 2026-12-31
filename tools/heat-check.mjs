// The heat map (user request, December 2026: "one press colors the rooms by temperature or humidity, so you see at once which
// one is cold"): the rooms in the color of their value, in the 3D picture as well as on the scale, the values in the room tags,
// the coldest and the warmest room, humidity and CO₂, °F, other floors, what happens to the roof, phones, the wall tablet. On
// a fake live home (dev/fakeLive.ts), then in the sample home. Run with the dev server open: `npm run check:heat`
import { chromium } from 'playwright'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'

let failures = 0
const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const errors = []
const device = async ({ width = 1280, height = 800, touch = false, store = {} } = {}) => {
  const ctx = await b.newContext({ viewport: { width, height }, hasTouch: touch, locale: 'en' })
  await ctx.addInitScript((store) => {
    if (localStorage.getItem('homescape-lang')) return
    const street = JSON.stringify({ cars: false, walkers: false, kids: false })
    for (const [k, v] of Object.entries({ ...store, 'homescape-lang': 'en', 'homescape-quality': 'lite', 'homescape-hint-controls': '1', 'homescape-street': street, 'homescape-people': '0' })) localStorage.setItem(k, v)
  }, store)
  const p = await ctx.newPage()
  p.setDefaultTimeout(12_000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)))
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
const heat = (p, kind) => p.evaluate((k) => window.__homescape.heat(k), kind)
const settled = (p, on = 1) => until(p, async () => (await heat(p)).on === on)
const shows = (p, sel) => p.locator(sel).first().isVisible()
const text = (p, sel) => p.locator(sel).first().innerText()

/** A room of the open floor by its name */
const room = (p, name) =>
  p.evaluate((name) => {
    const s = window.__homescape.getState().layout
    const level = s.layout.levels.find((l) => l.id === s.levelId) ?? s.layout.levels[0]
    return level.rooms.find((r) => r.name === name)
  }, name)
/** Color of a room on the map by its name: #rrggbb as three numbers, and as it is drawn on the screen (average of the free floor) */
const colorOf = async (p, name) => {
  const { rooms } = await heat(p)
  const hex = rooms[(await room(p, name)).id]?.color ?? '#000000'
  return [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16))
}
const drawn = async (p, name) => {
  const r = await room(p, name)
  const pts = []
  for (const kx of [0.25, 0.4, 0.55, 0.7]) for (const kz of [0.35, 0.5, 0.65]) pts.push(await p.evaluate(([x, z]) => window.__homescape.project(x, 0, z), [r.x + r.w * kx, r.z + r.d * kz]))
  // Only the scene: the names lie over the middle of the rooms
  const bare = await p.addStyleTag({ content: '*{visibility:hidden!important} canvas{visibility:visible!important}' })
  const shot = await p.screenshot({ type: 'png' })
  await bare.evaluate((e) => e.remove())
  return p.evaluate(
    async ([data, pts]) => {
      const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())
      const c = new OffscreenCanvas(img.width, img.height).getContext('2d', { willReadFrequently: true })
      c.drawImage(img, 0, 0)
      const k = img.width / window.innerWidth
      // The middle one of all the points: what stands in the room covers only a few
      const all = pts.map((q) => [...c.getImageData(Math.round(q.x * k), Math.round(q.y * k), 1, 1).data.slice(0, 3)])
      return [0, 1, 2].map((i) => all.map((a) => a[i]).sort((a, b) => a - b)[all.length >> 1])
    },
    [shot.toString('base64'), pts],
  )
}
/** Red minus blue: above 0 warm, below 0 cold */
const warmth = ([r, , b]) => r - b

const AREAS = [
  ['living', 'Living room'],
  ['kitchen', 'Kitchen'],
  ['bedroom', 'Bedroom'],
  ['bathroom', 'Bathroom'],
  ['hall', 'Hallway'],
  ['garage', 'Garage'],
]
/** A live home with its plan built from the areas: temperatures by area (°C or °F), humidity, and CO₂ in the bedroom if wanted */
const live = async (p, { temps, unit = '°C', humidity = {}, co2 }) => {
  await p.evaluate(
    async ({ temps, unit, humidity, co2, AREAS }) => {
      const H = window.__homescape
      const list = []
      const areas = {}
      const add = (id, area, state, attributes) => {
        list.push({ entity_id: id, state: String(state), attributes, last_changed: new Date().toISOString(), last_updated: new Date().toISOString() })
        areas[id] = area
      }
      for (const [area, n] of Object.entries(temps)) add(`sensor.${area}_temperature`, area, n, { friendly_name: `${area} temperature`, device_class: 'temperature', unit_of_measurement: unit })
      for (const [area, n] of Object.entries(humidity)) add(`sensor.${area}_humidity`, area, n, { friendly_name: `${area} humidity`, device_class: 'humidity', unit_of_measurement: '%' })
      if (co2) add('sensor.bedroom_co2', 'bedroom', co2, { friendly_name: 'bedroom CO2', device_class: 'carbon_dioxide', unit_of_measurement: 'ppm' })
      await H.fakeHome({ entities: Object.fromEntries(list.map((x) => [x.entity_id, x])), areas })
      await H.fakeLive(AREAS.map(([area_id, name]) => ({ area_id, name })))
      H.getState().layout.clearAll()
    },
    { temps, unit, humidity, co2, AREAS },
  )
  await p.locator('button:has-text("automatically from the Home Assistant areas")').click()
  await until(p, () => room(p, 'Garage'))
  await p.evaluate(() => {
    const L = window.__homescape.getState().layout
    L.setMode('view')
    L.select(null)
  })
}
/** Another reading of a sensor */
const reads = (p, id, state) =>
  p.evaluate(
    async ({ id, state }) => {
      const H = window.__homescape
      const now = new Date().toISOString()
      const e = await H.entity(id)
      await H.fakeEntity({ ...e, state: String(state), last_changed: now, last_updated: now })
    },
    { id, state },
  )

/* ---------- the colors ---------- */
const map = async () => {
  const p = await device()
  await live(p, { temps: { living: 25.6, kitchen: 21, bedroom: 17, garage: 8.4 }, humidity: { living: 46, bedroom: 52, bathroom: 76 }, co2: 1350 })
  const lid = async (at) => until(p, async () => (await p.evaluate(() => window.__homescape.roof())).lid === at)
  ok(await lid(1), 'The house is closed at first')
  await p.locator('#heat-toggle').click()
  ok((await settled(p)) && (await shows(p, '#heat-map')), 'One press on the thermometer brings the map with its key')
  ok(await lid(0), 'The roof opens for it')
  const { rooms } = await heat(p)
  const by = Object.fromEntries(await Promise.all(AREAS.map(async ([, name]) => [name, await colorOf(p, name)])))
  ok(warmth(by.Bedroom) < -60 && warmth(by.Garage) < warmth(by.Bedroom), `A cold room is blue, a colder one bluer: ${by.Bedroom} / ${by.Garage}`)
  ok(warmth(by['Living room']) > 60, `A warm room is orange: ${by['Living room']}`)
  ok(Math.abs(warmth(by.Kitchen)) < 12 && by.Kitchen[0] > 215, `A comfortable room is neutral and light: ${by.Kitchen}`)
  ok(Math.abs(warmth(by.Bathroom)) < 12 && by.Bathroom[0] < 185 && rooms[(await room(p, 'Bathroom')).id].value === null, `A room without a sensor is gray, not a comfortable one: ${by.Bathroom}`)

  // From above no wall stands in the way; the camera needs a moment to get there
  await p.evaluate(() => window.__homescape.planView(true))
  await p.waitForTimeout(2200)
  const [cold, warm, fine, none] = [await drawn(p, 'Bedroom'), await drawn(p, 'Living room'), await drawn(p, 'Kitchen'), await drawn(p, 'Bathroom')]
  ok(warmth(cold) < -35 && warmth(warm) > 35, `So does the 3D picture: the cold room ${cold}, the warm one ${warm}`)
  ok(Math.abs(warmth(fine)) < 26 && Math.abs(warmth(none)) < 16 && fine[0] - none[0] > 25, `and the other two have no color: comfortable ${fine}, no sensor ${none}`)
  await p.evaluate(() => window.__homescape.setTheme('night'))
  await p.waitForTimeout(1800)
  const [coldN, warmN] = [await drawn(p, 'Bedroom'), await drawn(p, 'Living room')]
  ok(warmth(coldN) < -35 && warmth(warmN) > 35, `At night the colors say the same: ${coldN} / ${warmN}`)
  await p.evaluate(() => window.__homescape.setTheme('day'))
  await p.evaluate(() => window.__homescape.planView(false))

  const tag = await text(p, `[data-room-tag="${(await room(p, 'Living room')).id}"]`)
  ok(/25\.6°/.test(tag), `The value stands in the tag of the room: ${tag.replace(/\s+/g, ' ')}`)
  const ends = await p.locator('[data-heat-end]').allInnerTexts()
  ok(ends.length === 2 && /17\.0°/.test(ends[0]) && /Bedroom/.test(ends[0]) && /25\.6°/.test(ends[1]) && /Living room/.test(ends[1]), `The key names the coldest and the warmest room, a garage does not count: ${ends.map((e) => e.replace(/\s+/g, ' ')).join(' / ')}`)
  ok((await p.locator('[data-heat-dot]').count()) === 4, 'Every room with a sensor has its dot on the scale')
  ok(/25\.6°/.test(await text(p, `[data-room-button="${(await room(p, 'Living room')).id}"]`)), 'The bar with the rooms shows it too')

  await reads(p, 'sensor.bedroom_temperature', 21.4)
  ok(await until(p, async () => Math.abs(warmth(await colorOf(p, 'Bedroom'))) < 12), 'A room that has warmed up changes its color by itself')

  await p.locator('#heat-map [data-segment="humidity"]').click()
  ok(await until(p, async () => warmth(await colorOf(p, 'Bathroom')) < -60), `Humidity: the damp bathroom is blue, ${await colorOf(p, 'Bathroom')}`)
  ok(/76%/.test(await text(p, `[data-room-tag="${(await room(p, 'Bathroom')).id}"]`)) && /Bathroom/.test((await p.locator('[data-heat-end]').allInnerTexts())[1]), 'with its value, and the key names it as the most humid room')
  await p.locator('#heat-map [data-segment="co2"]').click()
  ok(await until(p, async () => warmth(await colorOf(p, 'Bedroom')) > 40), `CO₂: stale air in the bedroom is orange, ${await colorOf(p, 'Bedroom')}`)
  ok(/1,?350 ppm/.test(await text(p, `[data-room-tag="${(await room(p, 'Bedroom')).id}"]`)) && (await p.locator('[data-heat-end]').count()) === 0, 'with its value; with one sensor there is nothing to compare')

  await p.locator('#heat-close').click()
  ok((await settled(p, 0)) && !(await shows(p, '#heat-map')), 'The cross takes the colors away')
  ok(await lid(1), 'and the roof is back')
  ok(!/21\.4/.test(await text(p, `[data-room-tag="${(await room(p, 'Garage')).id}"]`)) && !(await p.locator('[data-heat-tag]').count()), 'Room tags are the usual ones again')
  await p.context().close()
}

/* ---------- what else happens to it ---------- */
const life = async () => {
  const p = await device({ store: { 'homescape-tablet': JSON.stringify({ goHome: 2 }) } })
  await live(p, { temps: { living: 71, kitchen: 60, bedroom: 80 }, unit: '°F' })
  await p.keyboard.press('h')
  await settled(p)
  ok(Math.abs(warmth(await colorOf(p, 'Living room'))) < 12 && warmth(await colorOf(p, 'Kitchen')) < -60 && warmth(await colorOf(p, 'Bedroom')) > 60, 'In °F 71° is comfortable, 60° cold and 80° warm; the key H turns it on')
  const scale = await text(p, '#heat-map')
  ok(/60°/.test(scale) && /70°/.test(scale) && /80°/.test(scale) && !/ppm|CO₂/.test(scale), 'The scale is in °F, and nobody is offered CO₂ without a sensor')
  await p.locator('[data-heat-end]').first().click()
  const cold = await room(p, 'Kitchen')
  ok(await until(p, () => p.evaluate((id) => window.__homescape.getState().layout.selection?.id === id, cold.id)), 'A press on the coldest room goes there')
  ok((await heat(p)).on === 1 && (await shows(p, '#heat-map')), 'and the map stays')

  await p.evaluate(() => window.__homescape.setMode('edit'))
  ok((await settled(p, 0)) && !(await shows(p, '#heat-map')) && !(await p.locator('#heat-toggle').count()), 'Editing the plan ends it')
  await p.evaluate(() => window.__homescape.setMode('view'))
  await p.keyboard.press('h')
  ok(await settled(p), 'Back in the view it can be turned on again')
  await p.evaluate(() => window.__homescape.idle(30))
  ok(await until(p, async () => (await heat(p)).kind === null, 20_000), 'A wall tablet that goes back to the whole home turns it off')

  // From the list of the temperatures
  await p.locator('#kpi-temperature').click()
  await p.locator('#air-heat').click()
  ok(await settled(p), 'The list of the temperatures has a button for it')
  await p.evaluate(() => window.__homescape.heat(null))
  await p.context().close()

  // Upstairs: the rooms of that floor, and nothing of the one below
  const q = await device()
  await sampleHome(q)
  await until(q, () => q.evaluate(() => window.__homescape.getState().layout.layout.levels.length === 2), 30_000)
  await heat(q, 'temperature')
  const below = Object.keys((await heat(q)).rooms)
  await q.evaluate(() => {
    const s = window.__homescape.getState().layout
    s.setLevel(s.layout.levels[1].id)
  })
  const above = await until(q, async () => {
    const ids = Object.keys((await heat(q)).rooms)
    return ids.length && !ids.some((id) => below.includes(id)) && ids
  })
  ok(below.length > 5 && above?.length > 3 && !below.concat(above).some((id) => /yard|garden|street|road|porch/.test(id)), `Another floor shows its own rooms, gardens and streets have no color (${below.length} / ${above?.length})`)
  await q.context().close()

  const phone = await device({ width: 390, height: 844, touch: true })
  await phone.locator('#more-menu').click()
  await phone.locator('#heat-toggle-mobile').click()
  await settled(phone)
  const box = await phone.locator('#heat-map').boundingBox()
  ok(box && box.x >= 0 && box.x + box.width <= 390 && (await phone.locator('#heat-close').boundingBox()).height >= 44, 'On a phone it is in the menu, its key fits the screen')
  ok(!(await phone.evaluate(() => document.querySelector('#side-panel')?.dataset.open === '1')), 'and the card at the bottom makes room for it')
  await phone.context().close()
}

const parts = { map, life }
const only = process.argv.slice(2)
for (const [name, run] of Object.entries(parts)) if (!only.length || only.includes(name)) await run()
ok(!errors.length, `no console errors${errors.length ? `: ${[...new Set(errors)].slice(0, 3).join(' | ')}` : ''}`)
await b.close()
console.log(failures ? `${failures} FAILED` : 'All passed')
process.exit(failures ? 1 : 0)
