// Helpers and automations regression test (ha/helpers.ts, ui/Values.tsx, ui/EntityRow.tsx): what Home Assistant calls helpers
// (a switch, a number, a choice, a time, a text, a counter, a schedule), automations, scenes and scripts on the Dashboard, on
// the card of their room, on a device's card and in the search; favorites on the card of the home. Every control is checked by
// the service call it sends. A fake Home Assistant (dev/fakeLive.ts); nothing real is contacted.
// Run with the dev server open: `npm run check:helpers`
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { roofOff } from './roof-off.mjs'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'
mkdirSync('shots', { recursive: true })
let failures = 0
const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}
const b = roofOff(await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }))
const ctx = await b.newContext({ viewport: { width: 1366, height: 900 }, locale: 'en-US' })
await ctx.addInitScript(() => {
  localStorage.setItem('homescape-hint-controls', '1')
  localStorage.setItem('homescape-lite', '1')
})
const p = await ctx.newPage()
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
await p.goto(BASE)
await p.waitForSelector('body[data-ready="1"]')

/** A bedroom, a kitchen and a yard with a gate; helpers in the bedroom's area and in none, automations, scenes, a washing machine with settings of its own */
await p.evaluate(async () => {
  const H = window.__homescape
  const ago = (h) => new Date(Date.now() - h * 3_600_000).toISOString()
  const e = (entity_id, state, attributes = {}) => ({ entity_id, state, attributes, last_changed: ago(5) })
  const many = Array.from({ length: 14 }, (_, i) => e(`automation.rule_${i}`, 'on', { friendly_name: `Rule ${i + 1}`, last_triggered: ago(i + 2) }))
  const list = [
    e('light.bed', 'on', { friendly_name: 'Bed light', brightness: 128, supported_color_modes: ['brightness'] }),
    e('switch.washer', 'on', { friendly_name: 'Washer' }),
    e('select.washer_program', 'cotton_eco', { friendly_name: 'Washer program', options: ['cotton_eco', 'quick', 'wool', 'silk'] }),
    e('number.washer_spin', '1200', { friendly_name: 'Washer spin', min: 400, max: 1400, step: 200, mode: 'auto', unit_of_measurement: 'rpm' }),
    // of the bedroom
    e('input_datetime.wake_up', '06:45:00', { friendly_name: 'Bedroom wake-up time', has_date: false, has_time: true }),
    e('input_number.volume', '40', { friendly_name: 'Alarm clock volume', min: 0, max: 100, step: 5, mode: 'slider', unit_of_measurement: '%' }),
    // of the home
    e('input_boolean.guests', 'off', { friendly_name: 'Guests' }),
    e('input_select.mode', 'Normal days', { friendly_name: 'House mode', options: ['Normal days', 'Holidays', 'Party'] }),
    e('input_number.price', '0.18', { friendly_name: 'Price of electricity', min: 0, max: 1, step: 0.01, mode: 'box', unit_of_measurement: '€' }),
    e('input_text.note', 'Milk', { friendly_name: 'Note', min: 2, max: 40, mode: 'text' }),
    e('counter.parcels', '2', { friendly_name: 'Parcels', initial: 0, step: 1, minimum: 0, maximum: 3 }),
    e('schedule.heating', 'on', { friendly_name: 'Heating schedule', next_event: new Date(Date.now() + 2 * 24 * 3_600_000).toISOString() }),
    e('input_button.bell', 'unknown', { friendly_name: 'Dinner bell' }),
    e('input_boolean.hidden', 'off', { friendly_name: 'Hidden in Home Assistant' }),
    e('scene.movie', 'unknown', { friendly_name: 'Movie night' }),
    e('script.goodbye', 'off', { friendly_name: 'Goodbye', last_triggered: ago(30) }),
    // hidden in Home Assistant, or only a setting of a device
    e('script.secret', 'off', { friendly_name: 'Secret script' }),
    e('lock.child', 'unlocked', { friendly_name: 'Child lock' }),
    e('automation.sunset', 'on', { friendly_name: 'Lights at sunset', last_triggered: ago(3) }),
    e('automation.never', 'off', { friendly_name: 'Never ran', last_triggered: null }),
    ...many,
    // not in the plan
    e('fan.attic', 'off', { friendly_name: 'Attic fan', supported_features: 1 }),
    e('sensor.pond', '14.5', { friendly_name: 'Pond temperature', device_class: 'temperature', unit_of_measurement: '°C' }),
    e('cover.garage', 'closed', { friendly_name: 'Garage', device_class: 'garage', supported_features: 3 }),
    e('switch.gate_relay', 'off', { friendly_name: 'Gate relay' }),
    e('datetime.holiday', 'unknown', { friendly_name: 'Holiday starts' }),
    e('vacuum.old_one', 'waiting_for_help', { friendly_name: 'Old vacuum' }),
    e('select.pool_program', 'quick_30', { friendly_name: 'Pool program', options: ['quick_30', 'eco_40_60'] }),
  ]
  await H.fakeHome({
    entities: Object.fromEntries(list.map((x) => [x.entity_id, x])),
    areas: { 'input_datetime.wake_up': 'bedroom', 'input_number.volume': 'bedroom', 'fan.attic': 'attic' },
    skip: ['script.secret', 'lock.child'],
    // It tells of changes of its areas, devices and entities (src/ha/followRegistry.ts)
    answers: {
      subscribe_events: null,
      'frontend/get_translations': (m) => ({ resources: m.category === 'entity_component' ? { 'component.vacuum.entity_component._.state.waiting_for_help': `Needs a hand (${m.language})` } : {} }),
    },
  })
  await H.fakeLive([
    { area_id: 'bedroom', name: 'Bedroom' },
    { area_id: 'attic', name: 'Attic' },
  ])
  H.getState().layout.setLayout({
    version: 1,
    levels: [
      {
        id: 'l0',
        name: '',
        rooms: [
          { id: 'bedroom', name: 'Bedroom', x: 0, z: 0, w: 5, d: 4, floor: 'parquet', areaId: 'bedroom' },
          { id: 'kitchen', name: 'Kitchen', x: 5, z: 0, w: 4, d: 4, floor: 'tile' },
          { id: 'yard', name: 'Yard', x: 0, z: 4, w: 9, d: 5, floor: 'grass', type: 'garden' },
        ],
        items: [
          { id: 'lamp', kind: 'pendant', x: 2, z: 2, rot: 0, entityId: 'light.bed' },
          { id: 'washer', kind: 'washer', x: 8.4, z: 0.4, rot: 0, entityId: 'switch.washer', extras: ['select.washer_program', 'number.washer_spin'] },
          { id: 'gate', kind: 'drivewayGate', x: 2, z: 7, rot: 0, entityId: 'switch.gate_relay' },
        ],
      },
    ],
  })
  H.setMode('view')
})
await p.waitForTimeout(1000)

const calls = () => p.evaluate(() => window.__homescape.fakeLiveCalls())
const until = async (fn, ms = 6000) => {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (await fn()) return true
    await p.waitForTimeout(80)
  }
  return false
}
const gone = (sel) => until(async () => !(await p.isVisible(sel)))
/** Does something and returns the service call it sent, as text: "domain.service {data}" */
const sent = async (act, ms = 6000) => {
  const n = (await calls()).length
  await act()
  await until(async () => (await calls()).length > n, ms)
  const c = (await calls())[n]
  return c ? `${c.domain}.${c.service} ${JSON.stringify(c.data)}` : 'nothing'
}
/** Changes a state and waits until it is on the screen: the readings of a home are gathered for a moment (src/ha/gather.ts) */
const change = (id, state, attributes = {}) =>
  p.evaluate(
    async ([id, state, attributes]) => {
      const H = window.__homescape
      const e = H.entity(id)
      await H.fakeEntity({ ...e, state, attributes: { ...e.attributes, ...attributes }, last_changed: new Date().toISOString() })
      for (let i = 0; H.entity(id) === e && i < 100; i++) await new Promise((r) => setTimeout(r, 20))
    },
    [id, state, attributes],
  )
const select = (sel) => p.evaluate((x) => window.__homescape.select(x), sel)
const tab = async (name) => {
  await p.click(`button[role="tab"][aria-label="${name}"]`)
  await p.waitForTimeout(500)
}
const row = (id, where = '#dashboard') => p.locator(`${where} [data-entity-row="${id}"]`)
const names = (sel) => p.$$eval(`${sel} [data-entity-row]`, (els) => els.map((x) => x.getAttribute('data-entity-row')))

// --- Where they stand: with their room, in the card "Helpers", automations in their own card ---
{
  await tab('Dashboard')
  await p.waitForSelector('#dashboard')
  const bedroom = await names('[data-dash-room="Bedroom"]')
  ok(bedroom.join() === 'light.bed,input_datetime.wake_up,input_number.volume', `Helpers in the area of a room stand in its card, below its devices (${bedroom.join(', ')})`)
  ok((await row('input_datetime.wake_up').innerText()).startsWith('Wake-up time'), 'In the card of the bedroom the name goes without the room')
  const home = await names('[data-list-card="side:helpers"]')
  const folded = !(await p.isVisible('[data-list-card="side:automations"] [data-entity-row]'))
  if (home.length === 0) await p.click('[data-list-card="side:helpers"] button[aria-expanded]')
  const shown = await names('[data-list-card="side:helpers"]')
  ok(shown.length === 8 && !shown.includes('input_datetime.wake_up'), `The others stand in the card "Helpers" (${shown.length}: ${shown.join(', ')})`)
  ok(folded && /16/.test(await p.locator('[data-list-card="side:automations"] button').first().innerText()), 'The automations stay folded, with their number (16)')
}

// --- Each kind has its control; the command that goes out is the one Home Assistant knows ---
{
  let c = await sent(() => row('input_boolean.guests').locator('[role="switch"]').click())
  ok(c === 'input_boolean.toggle {"entity_id":"input_boolean.guests"}', `A switch: ${c}`)

  await row('input_select.mode').locator('[data-value-open]').click()
  const options = await p.$$eval('[role="listbox"] [data-value-choice]', (els) => els.map((x) => x.getAttribute('data-value-choice')))
  c = await sent(() => p.click('[data-value-choice="Holidays"]'))
  ok(options.join() === 'Normal days,Holidays,Party' && c === 'input_select.select_option {"entity_id":"input_select.mode","option":"Holidays"}' && (await gone('[role="listbox"]')), `A choice opens its list and sends the picked one: ${c}`)

  const price = row('input_number.price')
  c = await sent(() => price.locator('[data-value-up]').click())
  ok(c === 'input_number.set_value {"entity_id":"input_number.price","value":0.19}', `A number has minus and plus with its step: ${c}`)
  c = await sent(async () => {
    await price.locator('[data-value-field]').fill('0,25')
    await price.locator('[data-value-field]').press('Enter')
  })
  ok(c === 'input_number.set_value {"entity_id":"input_number.price","value":0.25}', `A number can be typed, with a comma too: ${c}`)
  c = await sent(async () => {
    await price.locator('[data-value-field]').fill('7')
    await price.locator('[data-value-field]').press('Enter')
  })
  ok(c.endsWith('"value":1}'), `A number beyond the range stops at its end: ${c}`)

  const note = row('input_text.note').locator('[data-value-text]')
  c = await sent(async () => {
    await note.fill('Milk and bread')
    await note.press('Enter')
  })
  ok(c === 'input_text.set_value {"entity_id":"input_text.note","value":"Milk and bread"}', `A text: ${c}`)
  const n = (await calls()).length
  await p.waitForTimeout(200)
  await note.fill('x')
  await note.press('Enter')
  await p.waitForTimeout(500)
  ok((await calls()).length === n, 'A text shorter than Home Assistant allows is not sent')

  const parcels = row('counter.parcels')
  c = await sent(() => parcels.locator('[data-value-up]').click())
  await change('counter.parcels', '3')
  await p.waitForTimeout(200)
  ok(c === 'counter.increment {"entity_id":"counter.parcels"}' && (await parcels.locator('[data-value-up]').isDisabled()), `A counter counts up and stops at its maximum: ${c}`)

  c = await sent(() => row('input_datetime.wake_up').locator('[data-value-time]').fill('07:15'))
  ok(c === 'input_datetime.set_datetime {"entity_id":"input_datetime.wake_up","time":"07:15:00"}', `A time goes out by itself, a moment after it was set (the clock of a tablet has no Enter): ${c}`)

  const slider = row('input_number.volume').locator('[role="slider"]')
  await slider.scrollIntoViewIfNeeded()
  const box = await slider.boundingBox()
  c = await sent(() => p.mouse.click(box.x + box.width * 0.8, box.y + box.height / 2))
  ok(/^input_number\.set_value .*"value":(75|80|85)\}$/.test(c), `A number with a slider: ${c}`)

  c = await sent(() => row('input_button.bell').locator('[data-run]').click())
  ok(c === 'input_button.press {"entity_id":"input_button.bell"}' && (await row('input_button.bell').locator('[data-run="ran"]').isVisible()), `A button that was never pressed runs and says so for a moment: ${c}`)
  ok(/Has not run yet/.test(await row('input_button.bell').innerText()), 'Its row says that it has not run yet')
  const schedule = await row('schedule.heating').innerText()
  ok(/On until .*\d/.test(schedule) && (await row('schedule.heating').locator('button:enabled, input').count()) === 0, `A schedule only says until when it is on (${schedule.replace(/\n/g, ' ')})`)
  await p.screenshot({ path: 'shots/helpers-dashboard.png' })
}

// --- Automations: a list with a search, a switch and "Run" on every row ---
{
  await p.click('[data-list-card="side:automations"] button[aria-expanded]')
  const list = p.locator('[data-list-card="side:automations"]')
  await list.locator('input').fill('sunset')
  await p.waitForTimeout(200)
  const found = await names('[data-list-card="side:automations"]')
  ok(found.join() === 'automation.sunset' && /Last run: 3 h ago/.test(await row('automation.sunset').innerText()), `A long list can be searched; a row says when the automation last ran (${found.join()})`)
  let c = await sent(() => row('automation.sunset').locator('[role="switch"]').click())
  ok(c === 'automation.toggle {"entity_id":"automation.sunset"}', `An automation is switched off and on: ${c}`)
  c = await sent(() => row('automation.sunset').locator('[data-run]').click())
  ok(c === 'automation.trigger {"entity_id":"automation.sunset"}', `It can be run right away: ${c}`)
}

// --- Scenes and scripts: what is hidden in Home Assistant is not there, of many the rest is a press away ---
{
  const offered = () => p.$$eval('#dashboard [data-dash-card="scenes"] button, #dashboard section:has([data-more-scenes]) button', (els) => els.map((x) => x.textContent.trim()))
  const text = () => p.locator('#dashboard').innerText()
  const few = await text()
  ok(/Movie night/.test(few) && /Goodbye/.test(few) && !/Secret script|Child lock/.test(few), 'What is hidden in Home Assistant, or only sets a device up, is not on the Dashboard')
  await p.evaluate(async () => {
    for (let i = 1; i <= 20; i++) await window.__homescape.fakeEntity({ entity_id: `script.job_${i}`, state: 'off', attributes: { friendly_name: `Job ${i}` }, last_changed: new Date().toISOString() })
  })
  await p.waitForSelector('[data-more-scenes]')
  const first = await offered()
  await p.click('[data-more-scenes]')
  await gone('[data-more-scenes]')
  const all = await text()
  ok(first.length === 17 && first.at(-1) === '+6' && /Job 20/.test(all), `Of 22 scenes and scripts 16 are shown and the others with a press (${first.length - 1}, ${first.at(-1)})`)
  await p.evaluate(async () => {
    for (let i = 1; i <= 20; i++) await window.__homescape.fakeEntity({ entity_id: `script.job_${i}`, state: 'unavailable', attributes: { friendly_name: `Job ${i}` }, last_changed: new Date().toISOString() })
  })
}

// --- Customizing: a helper is hidden and an automation pinned like a device ---
{
  await p.click('#dash-customize')
  await p.waitForTimeout(250)
  ok((await names('[data-list-card="side:automations"]')).length === 16, 'A list that was unfolded stays so while customizing')
  await p.locator('[data-dash-card="side:helpers"] [data-dash-row="input_text.note"] [data-dash-row-hide]').click()
  await p.locator('[data-dash-room="Bedroom"] [data-dash-row="input_number.volume"] [data-dash-row-hide]').click()
  for (const id of ['automation.sunset', 'input_select.mode', 'switch.gate_relay']) await p.locator(`#dashboard [data-dash-row="${id}"] [data-dash-pin]`).first().click()
  await p.click('#dash-customize')
  await p.waitForTimeout(250)
  const left = [...(await names('[data-list-card="side:helpers"]')), ...(await names('[data-dash-room="Bedroom"]'))]
  const favorites = await names('#dash-favorites')
  ok(!left.includes('input_text.note') && !left.includes('input_number.volume') && left.includes('input_select.mode'), `Helpers can be hidden one by one, of a room and of the home (${left.length} rows left)`)
  ok(favorites.join() === 'automation.sunset,input_select.mode,switch.gate_relay', `Helpers and automations can be pinned (${favorites.join(', ')})`)
  // The relay of the gate: only the item tells that it opens the property
  const n = (await calls()).length
  const relay = row('switch.gate_relay', '#dash-favorites')
  ok((await relay.locator('[role="switch"]').count()) === 0 && /Hold to open/.test(await relay.innerText()), 'The relay of a gate has to be held among the favorites too')
  await relay.locator('button').last().click()
  await p.waitForTimeout(300)
  ok((await calls()).length === n, 'A short press on it opens nothing')
}

// --- The card of the home shows the favorites, the card of a room its helpers, the star pins ---
{
  await tab('View')
  await gone('#dashboard')
  await select(null)
  await p.waitForSelector('[data-favorites]', { timeout: 5000 }).catch(() => {})
  const fav = await names('[data-favorites]')
  const c = await sent(() => p.locator('[data-favorites] [data-entity-row="automation.sunset"] [data-run]').click())
  ok(fav.length === 3 && c.startsWith('automation.trigger'), `The card of the home shows the favorites with their controls (${fav.join(', ')})`)

  await p.setViewportSize({ width: 1280, height: 620 })
  await p.waitForTimeout(300)
  const tall = await p.$eval('[data-overview] [data-wheel-row="scenes"]', (x) => x.getBoundingClientRect().height)
  ok(tall >= 44, `On a short screen the card scrolls and the row of scenes keeps its height (${Math.round(tall)} px)`)
  await p.setViewportSize({ width: 1366, height: 900 })
  await p.waitForTimeout(300)

  await select({ type: 'room', id: 'bedroom' })
  await p.waitForSelector('[data-room-helpers]', { timeout: 5000 }).catch(() => {})
  ok((await names('[data-room-helpers]')).join() === 'input_datetime.wake_up', 'The card of the bedroom shows its helpers, without the one hidden on the Dashboard')

  await select({ type: 'item', id: 'lamp' })
  await p.waitForSelector('[data-pin-favorite]')
  await p.click('[data-pin-favorite]')
  const pinned = await p.evaluate(() => window.__homescape.getState().layout.layout.dashboard.favorites.includes('light.bed'))
  ok(pinned && (await p.getAttribute('[data-pin-favorite]', 'aria-pressed')) === 'true', 'The star on the card of a device pins it to the favorites')
}

// --- A device's own settings can be changed on its card ---
{
  await select({ type: 'item', id: 'washer' })
  const program = p.locator('aside [data-extra="select.washer_program"]')
  await program.waitFor({ timeout: 5000 }).catch(() => {})
  await program.locator('button').first().click()
  let c = await sent(() => program.locator('text=Quick').click())
  ok(c === 'select.select_option {"entity_id":"select.washer_program","option":"quick"}', `The program of a washing machine is picked on its card: ${c}`)
  const spin = p.locator('aside [data-extra="number.washer_spin"]')
  await spin.locator('button').first().click()
  const slider = spin.locator('[role="slider"]')
  await slider.waitFor({ timeout: 3000 }).catch(() => {})
  c = await sent(() => slider.press('ArrowLeft'))
  ok(c === 'number.set_value {"entity_id":"number.washer_spin","value":1000}', `Its spin speed too: ${c}`)
}

// --- The search finds what is not in the plan and uses it ---
{
  const search = async (text) => {
    await p.keyboard.press('Escape')
    await p.evaluate(() => window.dispatchEvent(new Event('homescape:search')))
    await p.fill('#search-palette', text)
    await p.waitForTimeout(250)
    return p.$$eval('[data-search-entity]', (els) => els.map((x) => x.getAttribute('data-search-entity')))
  }
  let hits = await search('movie')
  let c = await sent(() => p.press('#search-palette', 'Enter'))
  ok(hits.join() === 'scene.movie' && c === 'scene.turn_on {"entity_id":"scene.movie"}', `Enter runs a scene that was found: ${c}`)
  ok(await p.locator('[data-search-entity="scene.movie"] [data-run="ran"]').isVisible(), 'and its button says that it ran')

  hits = await search('attic')
  const text = await p.locator('[data-search-entity="fan.attic"]').innerText().catch(() => '')
  await p.press('#search-palette', 'Enter')
  const open = await p.waitForSelector('[data-search-entity="fan.attic"] [data-entity-row] > div:last-child button', { timeout: 3000 }).then(() => true, () => false)
  c = await sent(() => p.locator('[data-search-entity="fan.attic"] [role="switch"]').first().click())
  ok(hits.join() === 'fan.attic' && /Attic$/.test(text.split('\n')[1] ?? '') && open && c === 'fan.toggle {"entity_id":"fan.attic"}', `A device without a place in the plan is found by its area, opens its controls and is switched: ${c}`)

  hits = await search('holiday starts')
  c = await sent(() => p.locator('[data-search-entity="datetime.holiday"] [data-value-date]').first().fill('2027-07-01'))
  const at = /"datetime":"([^"]+)"/.exec(c)?.[1]
  const noon = at && (await p.evaluate((x) => new Date(x).getTime() === new Date('2027-07-01T12:00').getTime(), at))
  ok(hits.join() === 'datetime.holiday' && c.startsWith('datetime.set_value ') && noon, `A day and time nobody has set yet: the day, at noon (${c})`)

  ok((await search('note')).join() === 'input_text.note', 'A helper is found by its name')
  ok((await search('hidden in')).join() === 'input_boolean.hidden', 'So is one that no card shows')
  hits = await search('pond')
  ok(hits.join() === 'sensor.pond' && /14\.5 °C/.test(await p.locator('[data-search-entity="sensor.pond"]').innerText()), 'A sensor without a place says its value')
  await search('old vacuum')
  const vacuum = await p.locator('[data-search-entity="vacuum.old_one"]').innerText()
  await search('pool')
  const program = await p.locator('[data-search-entity="select.pool_program"]').innerText()
  ok(/Needs a hand \(en\)/.test(vacuum) && /Quick 30/.test(program), "A state without a word of ours is told in Home Assistant's, or at least made readable")
  hits = await search('garage')
  const n = (await calls()).length
  await p.press('#search-palette', 'Enter')
  await p.waitForTimeout(400)
  ok(hits.join() === 'cover.garage' && (await calls()).length === n && /Hold to open/.test(await p.locator('[data-search-entity="cover.garage"]').innerText()), 'A garage door that was found opens only when it is held')
  await p.screenshot({ path: 'shots/helpers-search.png' })
  ok((await search('washer')).length === 0 && (await p.locator('[data-search-hit]').count()) === 1, 'What is bound in the plan is found once, as its item')
  await p.keyboard.press('Escape')
}

// --- Minus and plus of a thermostat: quick presses add up and go out as one command, also when the card closes at once ---
{
  await p.evaluate(() => {
    const H = window.__homescape
    H.fakeEntity({ entity_id: 'climate.kitchen', state: 'heat', attributes: { friendly_name: 'Kitchen heating', temperature: 20, current_temperature: 19.4, target_temp_step: 0.5, min_temp: 7, max_temp: 21.5, hvac_modes: ['off', 'heat'], supported_features: 1 }, last_changed: new Date().toISOString() })
    window.__thermostat = H.getState().layout.addItem('thermostat', 7, 0.1, 0, 'climate.kitchen')
    H.select(null)
  })
  /** Presses a button several times in quick succession, as a thumb does */
  const presses = (sel, n) =>
    p.evaluate(
      async ([sel, n]) => {
        for (let i = 0; i < n; i++) {
          document.querySelector(sel).click()
          await new Promise((r) => setTimeout(r, 90))
        }
      },
      [sel, n],
    )
  await tab('Dashboard')
  await p.waitForSelector('#dashboard [data-target-steps="climate.kitchen"]')
  let from = (await calls()).length
  await presses('#dashboard [data-target-steps="climate.kitchen"] [data-target-plus]', 4)
  const shown = await p.locator('#dashboard [data-target-steps="climate.kitchen"]').innerText()
  await until(async () => (await calls()).length > from)
  await p.waitForTimeout(1000)
  const out = (await calls()).slice(from).map((c) => `${c.domain}.${c.service} ${c.data.temperature}`)
  ok(out.join() === 'climate.set_temperature 21.5' && /21\.5°/.test(shown), `Four quick presses on plus raise the target up to its limit and send one command (${shown.trim()}: ${out.join() || 'nothing'})`)
  await tab('View')
  await p.evaluate(() => window.__homescape.select({ type: 'item', id: window.__thermostat }))
  await p.waitForSelector('aside button[aria-label="Decrease"]')
  from = (await calls()).length
  await presses('aside button[aria-label="Decrease"]', 2)
  await p.evaluate(() => window.__homescape.select(null))
  await until(async () => (await calls()).length > from)
  const kept = (await calls()).slice(from).map((c) => `${c.service} ${c.data.temperature}`)
  ok(kept.join() === 'set_temperature 19', `What was set on the card goes out also when the card closes right away (${kept.join() || 'nothing'})`)
}

// --- A tablet stays open for months: what is added, moved and hidden in Home Assistant meanwhile ---
{
  await tab('Dashboard')
  await p.waitForSelector('#dashboard')
  const bedroom = () => names('[data-dash-room="Bedroom"]')
  const helpers = () => names('[data-list-card="side:helpers"]')
  const was = [...(await bedroom()), ...(await helpers())]
  await p.evaluate(async () => {
    const H = window.__homescape
    await H.fakeEntity({ entity_id: 'input_boolean.nap', state: 'off', attributes: { friendly_name: 'Nap time' } })
    await H.fakeHome({ areas: { 'input_datetime.wake_up': 'bedroom', 'input_number.volume': 'bedroom', 'fan.attic': 'attic', 'input_boolean.nap': 'bedroom' }, skip: ['script.secret', 'lock.child', 'input_boolean.guests'] })
    await H.fakeEvent('subscribe_events', { event_type: 'entity_registry_updated' })
  })
  const heard = await until(async () => (await bedroom()).includes('input_boolean.nap') && !(await helpers()).includes('input_boolean.guests'), 20_000)
  ok(!was.includes('input_boolean.nap') && was.includes('input_boolean.guests') && heard, 'A helper that got an area and one that was hidden in Home Assistant find their place without a reload')
  // Changed while the connection was lost: nobody told the tablet
  await p.evaluate(async () => {
    const H = window.__homescape
    await H.fakeStatus('lost')
    await H.fakeHome({ skip: ['script.secret', 'lock.child'] })
    await H.fakeStatus('ready')
  })
  ok(await until(async () => (await helpers()).includes('input_boolean.guests'), 25_000), 'After a lost connection it looks again by itself')
}

// --- The samples have scenes that do something ---
{
  await p.evaluate(() => window.__homescape.demo())
  await p.evaluate(() => window.__homescape.loadDemo('american'))
  await p.waitForTimeout(2500)
  const at = (id) => p.evaluate((x) => window.__homescape.entity(x), id)
  await p.evaluate(() => window.__homescape.call('scene', 'turn_on', { entity_id: 'scene.us_movie_night' }))
  await p.waitForTimeout(300)
  const [fan, lamp, blinds, scene] = await Promise.all(['light.us_family_fan_light', 'light.us_family_floor_lamp', 'cover.us_living_blinds', 'scene.us_movie_night'].map(at))
  ok(fan.state === 'off' && lamp.state === 'on' && blinds.state === 'closed' && Date.now() - Date.parse(scene.state) < 60_000, `"Movie night" of the sample home dims the lights and closes the blinds (${fan.state}, ${lamp.state}, ${blinds.state})`)
  await p.evaluate(async () => {
    const H = window.__homescape
    await H.call('input_datetime', 'set_datetime', { entity_id: 'input_datetime.us_wake_up', time: '07:30:00' })
    await H.call('counter', 'increment', { entity_id: 'counter.us_parcels' })
    await H.call('automation', 'trigger', { entity_id: 'automation.us_shades' })
  })
  await p.waitForTimeout(300)
  const [wake, parcels, shades, rule] = await Promise.all(['input_datetime.us_wake_up', 'counter.us_parcels', 'cover.us_master_shades', 'automation.us_shades'].map(at))
  ok(wake.state === '07:30:00' && parcels.state === '4' && shades.state === 'closed' && Date.now() - Date.parse(rule.attributes.last_triggered) < 60_000, `Its helpers keep what is set, its automations act (${wake.state}, ${parcels.state}, ${shades.state})`)
}

// --- Phone: the rows fit ---
{
  const t = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'en-US' })
  await t.addInitScript(() => localStorage.setItem('homescape-lite', '1'))
  const q = await t.newPage()
  q.on('pageerror', (e) => errors.push(e.message))
  await q.goto(BASE)
  await q.waitForSelector('body[data-ready="1"]')
  await q.waitForTimeout(800)
  await q.tap('button[role="tab"][aria-label="Dashboard"]')
  await q.waitForSelector('[data-list-card="side:helpers"]')
  const m = await q.evaluate(() => {
    const d = document.getElementById('dashboard')
    // The layout size: the cards are still growing while the page opens
    const small = [...d.querySelectorAll('[data-entity-row] button, [data-entity-row] input')].filter((x) => x.offsetParent && !x.disabled && x.offsetHeight < 40 && x.getAttribute('role') !== 'switch')
    const right = (x) => x.getBoundingClientRect().right
    const cut = [...d.querySelectorAll('[data-entity-row]')]
      .filter((x) => [...x.querySelectorAll('button, input, [role="slider"]')].some((c) => right(c) > right(x) + 1) || x.querySelector('button').getBoundingClientRect().width < 140)
      .map((x) => x.getAttribute('data-entity-row'))
    return { over: d.scrollWidth - d.clientWidth, small: small.length, cut }
  })
  ok(m.over <= 0 && m.cut.length === 0 && m.small === 0, `On a phone the rows fit and the controls are finger-sized (sideways ${m.over} px, cut ${m.cut.join(', ') || 'none'}, small ${m.small})`)
  await q.locator('[data-list-card="side:helpers"]').scrollIntoViewIfNeeded()
  await q.screenshot({ path: 'shots/helpers-phone.png' })
  await t.close()
}

ok(errors.length === 0, `No page errors${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`)
await b.close()
console.log(failures ? `${failures} checks failed` : 'All checks passed')
process.exit(failures ? 1 : 0)
