// The house log (user request, December 2026: "who came or left, which doors were opened, when somebody rang; with a slider
// one could see in the 3D home what happened during the day"): what it lists, what it asks Home Assistant for (only reading),
// the 3D home at a moment of the past, that nothing can be switched there and the present goes on underneath, the day as a
// film, other days, a recorder that has nothing or does not answer, what ends it, phones, the wall tablet. On a fake live
// home (dev/fakeLive.ts) whose recorder is written here, then in the sample home. Run with the dev server open:
// `npm run check:log`; single parts by their name: `node tools/log-check.mjs list past`
import { chromium } from 'playwright'
import { daytime } from './daytime.mjs'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'

let failures = 0
const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}
const b = daytime(await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }))
const errors = []
const device = async ({ width = 1280, height = 800, touch = false, store = {} } = {}) => {
  const ctx = await b.newContext({ viewport: { width, height }, hasTouch: touch, locale: 'en' })
  await ctx.addInitScript((store) => {
    if (localStorage.getItem('homescape-lang')) return
    const street = JSON.stringify({ cars: false, walkers: false, kids: false })
    for (const [k, v] of Object.entries({ 'homescape-lang': 'en', 'homescape-hint-controls': '1', 'homescape-street': street, ...store })) localStorage.setItem(k, v)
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
const log = (p, what) => p.evaluate((w) => window.__homescape.houseLog(w), what)
const shows = (p, sel) => p.locator(sel).first().isVisible()
const text = async (p, sel) => (await p.locator(sel).first().innerText()).replace(/\s+/g, ' ')
const entity = (p, id) => p.evaluate((id) => window.__homescape.entity(id), id)
const lines = async (p) => (await p.locator('[data-log-entry]').allInnerTexts()).map((x) => x.replace(/\s*\n\s*/g, ' | ').replace(/\u202f/g, ' '))
const ready = (p) => until(p, () => p.locator('#log-list[data-status="ready"]').count())
/** Where the slider's thumb stands, as an hour of the day */
const thumb = (p) => p.evaluate(() => Number(document.querySelector('#log-slider').getAttribute('aria-valuenow')) / 60)

const AREAS = [
  ['hall', 'Hallway'],
  ['living', 'Living room'],
  ['kitchen', 'Kitchen'],
  ['bedroom', 'Bedroom'],
]
/**
 * A home of two with a day written down in its recorder. The days before it had only an open window at ten. `broken`: the
 * recorder does not answer; `empty`: it keeps nothing
 */
const live = async (p, { broken = false, empty = false, extra = [] } = {}) => {
  await p.evaluate(
    async ({ AREAS, broken, empty, extra }) => {
      const H = window.__homescape
      const midnight = new Date().setHours(0, 0, 0, 0)
      const at = (h, m = 0, s = 0) => midnight + ((h * 60 + m) * 60 + s) * 1000
      const now = Date.now()
      const list = []
      const areas = {}
      const add = (entity_id, area, state, attributes) => {
        const since = new Date(now - 60_000).toISOString()
        list.push({ entity_id, state: String(state), attributes, last_changed: since, last_updated: since })
        if (area) areas[entity_id] = area
      }
      add('sun.sun', null, 'above_horizon', { friendly_name: 'Sun', elevation: 20 })
      add('person.ana', null, 'home', { friendly_name: 'Ana' })
      add('person.bor', null, 'home', { friendly_name: 'Bor' })
      add('alarm_control_panel.home', 'hall', 'disarmed', { friendly_name: 'Home alarm', supported_features: 7 })
      add('binary_sensor.front_door', 'hall', 'off', { friendly_name: 'Front door', device_class: 'door' })
      add('lock.front_door', 'hall', 'locked', { friendly_name: 'Front door lock' })
      add('event.doorbell', 'hall', new Date(at(10, 15)).toISOString(), { friendly_name: 'Doorbell', device_class: 'doorbell', event_type: 'ring', event_types: ['ring'] })
      add('binary_sensor.kitchen_window', 'kitchen', 'off', { friendly_name: 'Kitchen window', device_class: 'window' })
      add('light.kitchen_ceiling', 'kitchen', 'off', { friendly_name: 'Kitchen ceiling', supported_color_modes: ['brightness'], color_mode: null })
      add('light.kitchen_counter', 'kitchen', 'off', { friendly_name: 'Kitchen counter', supported_color_modes: ['onoff'], color_mode: null })
      add('light.living_lamp', 'living', 'off', { friendly_name: 'Living room lamp', supported_color_modes: ['brightness'], color_mode: null })
      add('binary_sensor.kitchen_motion', 'kitchen', 'off', { friendly_name: 'Kitchen motion', device_class: 'motion' })
      add('sensor.living_temperature', 'living', 22.5, { friendly_name: 'Living room temperature', device_class: 'temperature', unit_of_measurement: '°C', state_class: 'measurement' })
      add('sensor.phone_battery', null, 71, { friendly_name: 'Phone battery', device_class: 'battery', unit_of_measurement: '%' })
      add('switch.hidden_thing', 'kitchen', 'off', { friendly_name: 'Hidden thing' })
      for (const [id, area, state, attributes] of extra) add(id, area, state, attributes)
      /** What the recorder keeps of today */
      const day = {
        'sun.sun': [[at(0), 'below_horizon'], [at(7, 10), 'above_horizon']],
        'person.ana': [[at(0), 'home'], [at(8, 2, 10), 'not_home'], [at(12, 30), 'home']],
        'person.bor': [[at(0), 'home'], [at(8, 0, 10), 'not_home'], [at(12, 0, 20), 'home']],
        'alarm_control_panel.home': [[at(0), 'armed_night'], [at(6, 30), 'disarmed'], [at(8, 4), 'arming'], [at(8, 5), 'armed_away'], [at(12, 0, 30), 'disarmed']],
        'binary_sensor.front_door': [[at(0), 'off'], [at(8), 'on'], [at(8, 0, 20), 'off'], [at(8, 2), 'on'], [at(8, 2, 30), 'off'], [at(12), 'on'], [at(12, 0, 15), 'off'], [at(12, 29, 50), 'on'], [at(12, 30, 10), 'off']],
        'lock.front_door': [[at(0), 'locked'], [at(11, 59, 50), 'unlocked'], [at(12, 0, 40), 'locked']],
        // It was out of reach for two minutes: nothing that happened in the home
        'event.doorbell': [[at(0), new Date(at(0) - 86_400_000).toISOString()], [at(9), 'unavailable'], [at(9, 2), new Date(at(0) - 86_400_000).toISOString()], [at(10, 15), new Date(at(10, 15)).toISOString()]],
        'binary_sensor.kitchen_window': [[at(0), 'off'], [at(7), 'on'], [at(7, 25), 'off']],
        'light.kitchen_ceiling': [[at(0), 'off'], [at(6, 40), 'on', { brightness: 200, color_mode: 'brightness' }], [at(7, 50), 'off']],
        'light.kitchen_counter': [[at(0), 'off'], [at(6, 40, 2), 'on', { color_mode: 'onoff' }], [at(7, 49), 'off']],
        'light.living_lamp': [[at(0), 'off'], [at(13), 'on', { brightness: 120, color_mode: 'brightness' }], [at(13, 20), 'off']],
        'binary_sensor.kitchen_motion': [[at(0), 'off'], [at(6, 41), 'on'], [at(6, 43), 'off'], [at(6, 45), 'on'], [at(7, 48), 'off']],
      }
      const answers = {
        'history/history_during_period': (m) => {
          if (window.__broken) throw new Error('The recorder is not running')
          if (empty) return {}
          const start = Date.parse(m.start_time)
          const end = Date.parse(m.end_time)
          return Object.fromEntries(
            m.entity_ids.map((id) => {
              const before = [[midnight - 86_400_000 + 10 * 3_600_000, 'on'], [midnight - 86_400_000 + 10.5 * 3_600_000, 'off']]
              const all = [...(id === 'binary_sensor.kitchen_window' ? before : []), ...(day[id] ?? [[midnight, list.find((e) => e.entity_id === id).state]])]
              const rows = all.filter(([t]) => t >= start && t < end)
              const first = all.findLast(([t]) => t < start) ?? [start, day[id]?.[0][1] ?? 'off']
              return [id, (rows[0]?.[0] === start ? rows : [[start, first[1], first[2]], ...rows]).map(([t, s, a]) => ({ s, lu: t / 1000, ...(m.no_attributes ? {} : { a: a ?? {} }) }))]
            }),
          )
        },
        'recorder/statistics_during_period': (m) => {
          if (window.__broken) throw new Error('The recorder is not running')
          if (empty) return {}
          const start = Date.parse(m.start_time)
          const end = Date.parse(m.end_time)
          const hours = []
          for (let t = start; t < Math.min(end, now - 3_600_000); t += 3_600_000) hours.push({ start: t, end: t + 3_600_000, mean: t < at(8) ? 18 : 22 })
          return Object.fromEntries(m.statistic_ids.map((id) => [id, hours]))
        },
      }
      window.__broken = broken
      window.__at = at
      await H.fakeHome({ entities: Object.fromEntries(list.map((x) => [x.entity_id, x])), areas, skip: ['switch.hidden_thing'], answers })
      await H.fakeLive(AREAS.map(([area_id, name]) => ({ area_id, name })))
      H.getState().layout.clearAll()
    },
    { AREAS, broken, empty, extra },
  )
  await p.locator('button:has-text("automatically from the Home Assistant areas")').click()
  await until(p, () => p.evaluate(() => window.__homescape.getState().layout.layout.levels[0].rooms.some((r) => r.name === 'Kitchen')))
  await p.evaluate(() => {
    const L = window.__homescape.getState().layout
    L.setMode('view')
    L.select(null)
  })
  await until(p, () => shows(p, '#log-toggle').catch(() => false), 4000)
}
/** Another state of a device of the home, as Home Assistant reports it */
const becomes = (p, id, state, attributes = {}) =>
  p.evaluate(
    async ({ id, state, attributes }) => {
      const now = new Date().toISOString()
      const e = await window.__homescape.entity(id, true)
      await window.__homescape.fakeEntity({ ...e, state, attributes: { ...e.attributes, ...attributes }, last_changed: now, last_updated: now })
    },
    { id, state, attributes },
  )
const asked = (p) => p.evaluate(async () => (await window.__homescape.fakeHome()).filter((m) => /history|recorder/.test(m.type)))
const calls = (p) => p.evaluate(() => window.__homescape.fakeLiveCalls())
const itemOf = (p, id) => p.evaluate((id) => window.__homescape.getState().layout.layout.levels.flatMap((l) => l.items).find((i) => i.entityId === id || i.extras?.includes(id)), id)

/* ---------- what it lists ---------- */
const list = async () => {
  const p = await device()
  await live(p)
  const lid = async (at) => until(p, async () => (await p.evaluate(() => window.__homescape.roof())).lid === at)
  await lid(1)
  await p.locator('#log-toggle').click()
  ok((await shows(p, '#log-panel')) && (await shows(p, '#log-bar')), 'One press on the clock in the tool column opens the log and its slider')
  ok(!(await p.locator('#kpi-tiles').count()) && !(await p.locator('[data-wheel-row="rooms"]').count()), 'They take the place of the chips and the room bar')
  ok(await lid(0), 'The roof opens for it')
  await ready(p)
  const got = await lines(p)
  const want = [
    '12:30 PM | A | Ana | Came home',
    '12:29 PM | Front door | Opened · Hallway',
    '12:00 PM | Home alarm | Disarmed · Hallway',
    '12:00 PM | B | Bor | Came home',
    '12:00 PM | Front door | Opened · Hallway',
    '10:15 AM | Doorbell | Someone rang · Hallway',
    '8:05 AM | Home alarm | Armed away · until 12:00 PM · Hallway',
    '8:02 AM | A | Ana | Left home · until 12:30 PM',
    '8:02 AM | Front door | Opened · Hallway',
    '8:00 AM | B | Bor | Left home · until 12:00 PM',
    '8:00 AM | Front door | Opened · Hallway',
    '7:00 AM | Kitchen window | Opened · until 7:25 AM',
    '6:30 AM | Home alarm | Disarmed · Hallway',
  ]
  ok(JSON.stringify(got) === JSON.stringify(want), `What matters stands in the list, the newest first: ${got.length} events${JSON.stringify(got) === JSON.stringify(want) ? '' : `\n${got.join('\n')}`}`)
  await p.locator('[data-log-filter="security"]').click()
  ok((await lines(p)).some((x) => /11:59 AM \| Front door \| Unlocked/.test(x)), `A lock that was opened for a door stands only under Security: ${(await lines(p))[1]}`)
  await p.locator('[data-log-filter="lights"]').click()
  const lights = await lines(p)
  ok(lights.length === 2 && /6:40 AM \| Kitchen \| 2 lights on · until 7:50 AM/.test(lights[1]) && /1:00 PM \| Living room lamp \| Switched on · until 1:20 PM/.test(lights[0]), `Lamps of a room that go on together are one line: ${lights.join(' / ')}`)
  await p.locator('[data-log-filter="motion"]').click()
  ok(/6:41 AM \| Kitchen \| Motion · until 7:48 AM/.test((await lines(p)).join()), `Motion in a room is one stay, not every step: ${(await lines(p)).join(' / ')}`)

  const messages = await asked(p)
  const ids = messages.flatMap((m) => m.entity_ids ?? m.statistic_ids)
  ok(messages.every((m) => ['history/history_during_period', 'recorder/statistics_during_period'].includes(m.type)) && messages.every((m) => (m.entity_ids ?? m.statistic_ids).length <= 50), `It only reads, in small parts: ${messages.length} questions for ${ids.length} devices`)
  ok(!ids.includes('sensor.phone_battery') && !ids.includes('switch.hidden_thing') && ids.includes('person.ana') && ids.includes('sensor.living_temperature'), 'and not about what is hidden or tells nothing about the home')
  await p.locator('#log-panel-close').click()
  ok(!(await p.locator('#log-panel').count()) && !(await p.locator('#log-bar').count()) && (await until(p, () => shows(p, '#kpi-tiles'))), 'The X closes it, chips and rooms are back')
  await p.keyboard.press('l')
  ok(await until(p, () => shows(p, '#log-panel')), 'The key L opens it')
  await p.keyboard.press('l')
  ok(await until(p, async () => !(await p.locator('#log-panel').count())), 'and closes it')
  await p.locator('#overview-log').click()
  ok(await until(p, () => shows(p, '#log-panel')), "So does the button in the home's card")
  ok(!(await calls(p)).length, 'Nothing was switched')
  await p.context().close()
}

/* ---------- a moment of the past ---------- */
const past = async () => {
  const p = await device()
  await live(p)
  await p.evaluate(() => window.__homescape.setTheme('auto'))
  await log(p, 'open')
  await ready(p)
  await p.locator('[data-log-entry]', { hasText: 'Kitchen window' }).click()
  ok((await log(p)).at === (await p.evaluate(() => window.__at(7))) + 900 && /7:00/.test(await text(p, '#log-time')), `A press on a line takes the home to that moment: ${await text(p, '#log-time')}`)
  ok((await entity(p, 'binary_sensor.kitchen_window')).state === 'on' && (await entity(p, 'light.kitchen_ceiling')).state === 'on' && (await entity(p, 'light.kitchen_ceiling')).attributes.brightness === 200, 'The window is open and the lamps are on, as they were')
  ok(await until(p, () => shows(p, '[data-log-tag]')), 'A tag over the place says what is happening')
  const tag = await p.locator('[data-log-tag]').boundingBox()
  const win = await itemOf(p, 'binary_sensor.kitchen_window')
  const spot = await p.evaluate((w) => window.__homescape.project(w.x, 1.5, w.z), win)
  ok(/Kitchen window Opened/.test(await text(p, '[data-log-tag]')) && Math.abs(tag.x + tag.width / 2 - spot.x) < 90 && Math.abs(tag.y + tag.height / 2 - spot.y) < 130, `at the window itself: ${await text(p, '[data-log-tag]')}`)
  const center = await p.evaluate(() => window.__homescape.camera().target)
  ok(Math.hypot(center[0] - win.x, center[2] - win.z) < 5, 'and the camera has gone to its room')

  // The slider: to a quarter to seven, before sunrise
  const slider = await p.locator('#log-slider').boundingBox()
  const to = async (hour) => {
    await p.mouse.move(slider.x + (slider.width * hour) / 24, slider.y + 18)
    await p.mouse.down()
    await p.mouse.up()
  }
  await to(6.8)
  ok(Math.abs((await thumb(p)) - 6.8) < 0.1, `The slider goes to any moment: ${await text(p, '#log-time')}`)
  ok(await until(p, async () => p.evaluate(() => document.body.dataset.night === '1')), 'Before sunrise the picture is dark')
  const lamps = await p.evaluate(async () => (await window.__homescape.roomLights()).filter((l) => l.energy > 0).length)
  ok(lamps > 0, `with the lamps of the kitchen: ${lamps} lights`)
  const living = await p.evaluate(() => window.__homescape.getState().layout.layout.levels[0].rooms.find((r) => r.name === 'Living room').id)
  ok(/18\.0°/.test(await text(p, `[data-room-tag="${living}"]`)), `The temperature is the one of then: ${await text(p, `[data-room-tag="${living}"]`)}`)
  const early = await p.evaluate(() => window.__homescape.people())
  ok(early.plan.mode === 'home' && early.persons.length === 2, `and both were at home: ${early.plan.mode}, ${early.persons.length}`)
  await to(9.5)
  const away = await until(p, async () => {
    const x = await p.evaluate(() => window.__homescape.people())
    return x.plan.mode === 'away' && !x.persons.length ? x : null
  })
  ok(away, 'At half past nine everyone is out')
  ok(await until(p, async () => p.evaluate(() => document.body.dataset.night !== '1')), 'and it is day')
  await p.locator('#log-slider').focus()
  const before = await thumb(p)
  await p.keyboard.press('ArrowRight')
  await p.keyboard.press('PageDown')
  ok(Math.abs((await thumb(p)) - before + 55 / 60) < 0.05, 'The arrow keys go on by five minutes, page up and down by an hour')
  await p.locator('#log-next').click()
  const next = (await log(p)).at
  await p.locator('#log-prev').click()
  ok(next === (await p.evaluate(() => window.__at(10, 15))) + 900 && (await log(p)).at < next, 'The arrows beside the play button go from event to event')

  // Nothing can be switched in the past, and the present goes on underneath
  await to(7.1)
  const lamp = await itemOf(p, 'light.living_lamp')
  const press = async (item, y = 1.2) => {
    const q = await p.evaluate(([w, y]) => window.__homescape.project(w.x, y, w.z), [item, y])
    await p.mouse.click(q.x, q.y)
  }
  await p.evaluate(() => window.__homescape.focusRoom('Living room'))
  await p.waitForTimeout(1200)
  await p.evaluate((id) => window.__homescape.select({ type: 'item', id }), lamp.id)
  ok((await until(p, () => shows(p, '#log-scope'))) && /Living room lamp/.test(await text(p, '#log-scope')) && (await lines(p)).length === 1, `A device that is selected has its own list: ${await text(p, '#log-scope')}`)
  await p.evaluate(() => window.__homescape.select(null))
  await press(lamp, 2.2)
  await press(lamp, 1.2)
  ok(!(await calls(p)).length && !(await p.locator('[data-quick-toggle]').count()), 'A press in the home of the past switches nothing')
  await p.keyboard.press('Escape')
  await becomes(p, 'light.living_lamp', 'on', { brightness: 255, color_mode: 'brightness' })
  await p.waitForTimeout(500)
  ok((await entity(p, 'light.living_lamp')).state === 'off', 'A lamp that is switched on meanwhile does not change the picture of the past')
  await until(p, () => shows(p, '#log-now'))
  await p.locator('#log-now').click()
  ok((await entity(p, 'light.living_lamp')).state === 'on' && (await log(p)).at === null && !(await p.locator('#log-now').count()), 'Back in the present it is on')
  ok(await until(p, async () => (await log(p)).entries.some((x) => x.ids[0] === 'light.living_lamp' && x.until === null)), 'and stands in the list of today')
  await p.keyboard.press('Escape')
  ok(await until(p, async () => !(await log(p)).open), 'Esc closes the log')
  ok(!(await calls(p)).length, 'Nothing was switched all the while')
  await p.context().close()
}

/* ---------- the day as a film, other days ---------- */
const film = async () => {
  const p = await device()
  await live(p)
  await log(p, 'open')
  await ready(p)
  await p.locator('#log-play').click()
  const start = (await log(p)).at
  ok(start < (await p.evaluate(() => window.__at(6, 30))) && start > (await p.evaluate(() => window.__at(6))), `The day starts a little before the first event: ${await text(p, '#log-time')}`)
  ok(await until(p, async () => (await log(p)).at === (await p.evaluate(() => window.__at(6, 30))) + 900), 'It stops for a moment where something happens')
  ok((await p.locator('#log-play').getAttribute('aria-pressed')) === 'true' && (await until(p, async () => /Home alarm Disarmed/.test(await text(p, '#log-caption')))), `and says what it is: ${await text(p, '#log-caption')}`)
  await p.locator('#log-speed').click()
  await p.locator('#log-speed').click()
  ok(/4×/.test(await text(p, '#log-speed')), 'It can run four times as fast')
  const row = () => p.locator('[data-log-entry][aria-current="true"]')
  ok(await until(p, async () => (await row().count()) && /Kitchen window/.test(await row().innerText()), 20_000), 'The list goes along')
  await p.locator('#log-play').click()
  const held = (await log(p)).at
  await p.waitForTimeout(700)
  ok((await log(p)).at === held && !(await log(p)).playing, 'It can be paused')
  await log(p, 13.4)
  await log(p, 'play')
  ok(await until(p, async () => (await log(p)).at === null && !(await log(p)).playing, 30_000), 'At the end it has caught up with the present')

  await p.locator('#log-day-before').click()
  await ready(p)
  ok(/Yesterday/.test(await text(p, '#log-day')) && (await lines(p)).join() === '10:00 AM | Kitchen window | Opened · until 10:30 AM', `The day before: ${(await lines(p)).join()}`)
  ok(/Yesterday/.test(await text(p, '#log-bar')), 'The slider says which day it is')
  await log(p, 10.2)
  ok((await entity(p, 'binary_sensor.kitchen_window')).state === 'on', 'and takes the home there')
  await p.locator('#log-day-after').click()
  await ready(p)
  ok(/Today/.test(await text(p, '#log-day')) && Math.abs((await thumb(p)) - 10.2) < 0.05 && (await entity(p, 'binary_sensor.kitchen_window')).state === 'off', 'Another day keeps the time of day')
  for (let i = 0; i < 9; i++) await p.locator('#log-day-before').click()
  ok(await p.locator('#log-day-before').isDisabled(), 'It goes back as far as Home Assistant keeps: nine days')
  await p.locator('#log-now').click()
  ok(await until(p, async () => /Today/.test(await text(p, '#log-day'))), '"Now" leads back to today')
  await p.context().close()
}

/* ---------- what ends it ---------- */
const ends = async () => {
  const p = await device()
  await live(p, { extra: [['binary_sensor.hall_smoke', 'hall', 'off', { friendly_name: 'Smoke detector', device_class: 'smoke' }]] })
  const open = async () => {
    await log(p, 'open')
    await ready(p)
    await log(p, 9.5)
    return (await log(p)).at !== null
  }
  const over = () => until(p, async () => !(await log(p)).open && (await log(p)).at === null)
  await open()
  await becomes(p, 'binary_sensor.hall_smoke', 'on')
  ok((await over()) && (await entity(p, 'binary_sensor.hall_smoke')).state === 'on', 'Smoke ends the look back at once')
  await becomes(p, 'binary_sensor.hall_smoke', 'off')
  await open()
  await becomes(p, 'alarm_control_panel.home', 'triggered')
  ok((await over()) && (await until(p, () => shows(p, '#alarm-banner').catch(() => false), 4000)) !== undefined, 'So does the alarm')
  await becomes(p, 'alarm_control_panel.home', 'disarmed')
  await open()
  await p.keyboard.press('Control+k')
  ok(await over(), 'and the search, which switches the devices of now')
  await p.keyboard.press('Escape')
  await open()
  await p.evaluate(() => window.__homescape.setMode('edit'))
  ok(await over(), 'and the edit mode')
  await p.evaluate(() => window.__homescape.setMode('view'))
  await open()
  await p.evaluate(() => window.__homescape.fakeLive([{ area_id: 'kitchen', name: 'Kitchen' }]))
  ok(await over(), 'and another connection')
  await p.context().close()

  // A recorder that does not answer, and one that has nothing
  const q = await device()
  await live(q, { broken: true })
  await log(q, 'open')
  ok(await until(q, () => shows(q, '#log-retry').catch(() => false)), 'A recorder that does not answer: the log says so')
  await q.evaluate(() => (window.__broken = false))
  await q.locator('#log-retry').click()
  ok(await until(q, async () => (await lines(q)).length > 5), 'and "Try again" reads the day')
  await q.context().close()
  const r = await device()
  await live(r, { empty: true })
  await log(r, 'open')
  ok(await until(r, async () => /has nothing stored for this day/.test(await text(r, '#log-list'))), 'A recorder without a past is said too')
  await r.context().close()
}

/* ---------- phone, wall tablet ---------- */
const small = async () => {
  const p = await device({ width: 390, height: 844, touch: true })
  await live(p)
  await p.locator('[title="More"]').first().tap()
  await p.locator('#log-toggle-mobile').tap()
  ok((await shows(p, '#log-panel')) && (await shows(p, '#log-bar')), 'Phone: it opens from the menu')
  await ready(p)
  await log(p, 7.1)
  await p.waitForTimeout(600)
  const box = async (sel) => p.locator(sel).first().boundingBox()
  const [panel, bar] = [await box('#log-panel'), await box('#log-bar')]
  ok(panel.y + panel.height <= bar.y && bar.y + bar.height <= 844 && bar.x >= 0 && bar.x + bar.width <= 390, `The list ends above the slider: ${Math.round(panel.y + panel.height)} / ${Math.round(bar.y)}`)
  const low = await p.evaluate(() =>
    [...document.querySelectorAll('#log-bar button, #log-panel button')]
      .filter((e) => e.offsetParent)
      .map((e) => [e.id || e.dataset.logFilter || e.dataset.logEntry, e.getBoundingClientRect()])
      .filter(([, r]) => r.width && (r.height < 43.5 || r.width < 43.5))
      .map(([id, r]) => `${id} ${Math.round(r.width)}x${Math.round(r.height)}`),
  )
  ok(!low.length, `Every button is large enough for a finger${low.length ? `: ${low.join(', ')}` : ''}`)
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.querySelector('#log-panel').scrollWidth <= document.querySelector('#log-panel').clientWidth), 'and nothing sticks out')
  await p.locator('#panel-close-sheet').tap()
  ok((await until(p, () => shows(p, '#log-close'))) && (await log(p)).open, 'Without the list the slider has the X')
  await p.locator('#log-close').tap()
  ok(await until(p, async () => !(await log(p)).open), 'which closes the log')
  await p.context().close()

  const w = await device({ width: 1280, height: 800, touch: true, store: { 'homescape-tablet': JSON.stringify({ goHome: 2 }) } })
  await live(w)
  await log(w, 'open')
  await ready(w)
  await log(w, 9.5)
  await w.evaluate(() => window.__homescape.idle(3))
  ok(await until(w, async () => !(await log(w)).open && (await log(w)).at === null), 'Wall tablet: when nobody touches it the home of now is back')
  await w.context().close()
}

/* ---------- the sample home ---------- */
const sample = async () => {
  const p = await device({ store: { 'homescape-quality': 'lite' } })
  await sampleHome(p)
  await p.waitForTimeout(2500)
  await log(p, 'open')
  await ready(p)
  await p.locator('#log-day-before').click()
  await ready(p)
  const { entries, devices } = await log(p)
  const of = (kind) => entries.filter((x) => x.kind === kind)
  ok(devices > 150 && of('people').length >= 6 && of('openings').length >= 10 && of('visits').length >= 1 && of('lights').length >= 20, `The sample home has a day of its own: ${entries.length} events of ${devices} devices`)
  ok(of('people').every((x) => x.what !== 'came' || entries.some((o) => o.kind === 'openings' && Math.abs(o.at - x.at) < 120_000)), 'Whoever comes home opens a door')
  const alarm = entries.find((x) => x.what === 'alarm').ids[0]
  await log(p, 3)
  ok((await entity(p, alarm)).state === 'armed_night', 'At three in the morning the alarm is set for the night')
  const asleep = await until(p, async () => {
    const x = await p.evaluate(() => window.__homescape.people())
    return x.plan.mode === 'sleep' || x.plan.mode === 'asleep' ? x.plan.mode : null
  })
  ok(asleep, `and the family sleeps: ${asleep}`)
  await log(p, 'close')
  ok(await until(p, async () => (await p.evaluate(() => window.__homescape.people())).plan.mode === 'home'), 'Closed, everyone is up again')
  await p.context().close()
}

const parts = { list, past, film, ends, small, sample }
const wanted = process.argv.slice(2).filter((a) => parts[a])
for (const name of wanted.length ? wanted : Object.keys(parts)) {
  try {
    await parts[name]()
  } catch (e) {
    ok(false, `${name}: ${e.message.slice(0, 400)}`)
  }
}
ok(!errors.length, `No errors in the console${errors.length ? `: ${[...new Set(errors)].slice(0, 5).join(' | ')}` : ''}`)
await b.close()
console.log(failures ? `\n${failures} checks failed` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
