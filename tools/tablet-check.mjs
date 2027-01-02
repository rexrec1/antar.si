// Wall tablet regression test (user request, 21 Dec 2026: "the whole house will be controlled from an Android tablet"): the
// switch that makes a tablet a wall tablet, the clock, photos, the way back to the whole home, the PIN, the library of a
// player, timers and their bell, to-do lists, the calendar, alerts and messages, forecast, history, energy, Assist, a lost
// connection. Works on a small plan with a fake Home Assistant (dev/fakeLive.ts); nothing real is contacted. `npm run dev` must be running first. Run: npm run check:tablet
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { roofOff } from './roof-off.mjs'
import { openSettings } from './settings.mjs'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'
mkdirSync('shots', { recursive: true })
let failures = 0
const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}
const b = roofOff(await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }))
const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' })
await ctx.addInitScript(() => {
  localStorage.setItem('homescape-hint-controls', '1')
  localStorage.setItem('homescape-lite', '1')
})
const p = await ctx.newPage()
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
await p.goto(BASE)
await p.waitForSelector('body[data-ready="1"]')

/** The fake home: a hall with the front door, a kitchen with a memo board and a window, sensors on the wall */
const start = () =>
  p.evaluate(async () => {
    const H = window.__homescape
    const hour = 3_600_000
    const ago = (h) => new Date(Date.now() - h * hour).toISOString()
    const e = (entity_id, state, attributes = {}, last_changed = ago(5)) => ({ entity_id, state, attributes, last_changed })
    const list = [
      e('light.kitchen', 'off', { friendly_name: 'Kitchen light' }),
      e('light.hall', 'off', { friendly_name: 'Hall light' }),
      e('lock.front', 'locked', { friendly_name: 'Front lock' }),
      // A setting of a thermostat, and a gate somebody hid in Home Assistant: "Leaving" does not touch them
      e('lock.child', 'unlocked', { friendly_name: 'Child lock' }),
      e('cover.old_gate', 'open', { friendly_name: 'Old gate', device_class: 'gate' }),
      e('binary_sensor.front_door', 'on', { friendly_name: 'Front door', device_class: 'door' }, ago(2)),
      e('sensor.motion_battery', '8', { friendly_name: 'Motion sensor battery', device_class: 'battery', unit_of_measurement: '%' }),
      e('binary_sensor.sink_leak', 'off', { friendly_name: 'Sink', device_class: 'moisture' }),
      e('binary_sensor.by_the_tablet', 'off', { friendly_name: 'By the tablet', device_class: 'motion' }),
      e('timer.kitchen', 'idle', { friendly_name: 'Kitchen timer', duration: '0:10:00' }),
      e('todo.shopping', '2', { friendly_name: 'Shopping' }),
      e('calendar.family', 'off', { friendly_name: 'Family' }),
      e('weather.home', 'sunny', { friendly_name: 'Home', temperature: 21.4, temperature_unit: '°C', supported_features: 3 }),
      e('sensor.kitchen_temperature', '22.4', { friendly_name: 'Kitchen temperature', device_class: 'temperature', unit_of_measurement: '°C', state_class: 'measurement' }),
      e('sensor.solar_power', '3000', { friendly_name: 'Solar power', device_class: 'power', unit_of_measurement: 'W', state_class: 'measurement' }),
      e('sensor.grid_power', '-1200', { friendly_name: 'Grid power', device_class: 'power', unit_of_measurement: 'W', state_class: 'measurement' }),
      e('alarm_control_panel.home', 'armed_home', { friendly_name: 'Alarm', supported_features: 15, code_format: null }),
      // The relay of an old garage door: only the item tells that it opens the house
      e('switch.garage_relay', 'off', { friendly_name: 'Garage relay' }),
      e('cover.driveway', 'closed', { friendly_name: 'Driveway', supported_features: 15, current_position: 0 }),
      // A washing machine on a plug with a power meter; a dishwasher that tells its state in words
      e('switch.washer', 'on', { friendly_name: 'Washer' }),
      e('sensor.washer_power', '1.2', { friendly_name: 'Washer power', device_class: 'power', unit_of_measurement: 'W', state_class: 'measurement' }),
      e('sensor.dishwasher_state', 'inactive', { friendly_name: 'Dishwasher' }),
      e('binary_sensor.dishwasher_door', 'off', { friendly_name: 'Dishwasher door', device_class: 'door' }),
      // Two speakers with a library that can play together
      ...['kitchen', 'bathroom'].map((x) => e(`media_player.${x}`, 'idle', { friendly_name: `${x[0].toUpperCase()}${x.slice(1)} speaker`, supported_features: 676799, volume_level: 0.3 })),
    ]
    // Media: photos of one color each (one upright, one broken), radio stations, a playlist, spoken text
    const media = (media_content_id, title, media_class, more = {}) => ({ title, media_class, media_content_type: media_class, media_content_id, can_play: false, can_expand: false, thumbnail: null, ...more })
    const folder = (id, title, children) => media(id, title, 'directory', { can_expand: true, ...(children ? { children } : {}) })
    const LOCAL = 'media-source://media_source'
    const photo = (name, type = 'image/svg+xml') => media(`${LOCAL}/local/${name}`, name, 'image', { media_content_type: type, can_play: true })
    const color = (w, h, fill) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${fill}"/></svg>`)}`
    const PHOTOS = { 'broken.jpg': 'data:image/jpeg,nothing', 'wide.svg': color(1600, 1000, '#c02020'), 'upright.svg': color(600, 1200, '#2040c0') }
    const stations = Array.from({ length: 30 }, (_, i) => media(`media-source://radio/${i}`, `Station ${i + 1}`, 'channel', { media_content_type: 'audio/mpeg', can_play: true }))
    const day = (n) => new Date(Date.now() + n * 24 * hour)
    const date = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const items = [
      { uid: 'a', summary: 'Milk', status: 'needs_action' },
      { uid: 'b', summary: 'Bread', status: 'needs_action' },
      { uid: 'c', summary: 'Coffee', status: 'completed' },
    ]
    await H.fakeHome({
      entities: Object.fromEntries(list.map((x) => [x.entity_id, x])),
      skip: ['lock.child', 'cover.old_gate'],
      answers: {
        'todo/item/list': () => ({ items: items.map((x) => ({ ...x })) }),
        call_service: (m) =>
          m.domain === 'calendar' && m.service === 'get_events'
            ? {
                response: {
                  'calendar.family': {
                    events: [
                      { start: new Date(Date.now() + 60_000).toISOString(), end: new Date(Date.now() + hour).toISOString(), summary: 'Football' },
                      { start: date(day(1)), end: date(day(2)), summary: 'School trip' },
                    ],
                  },
                },
              }
            : {},
        'weather/subscribe_forecast': (m) => ({
          type: m.forecast_type,
          forecast:
            m.forecast_type === 'daily'
              ? [0, 1, 2, 3].map((n) => ({ datetime: day(n).toISOString(), condition: n ? 'rainy' : 'sunny', temperature: 24 - n, templow: 14 - n }))
              : [0, 1, 2, 3, 4, 5].map((n) => ({ datetime: new Date(Date.now() + n * hour).toISOString(), condition: 'cloudy', temperature: 20 + n })),
        }),
        'persistent_notification/subscribe': { type: 'current', notifications: { washer: { notification_id: 'washer', title: 'Laundry', message: 'The **washing machine** is done', created_at: ago(0.2) } } },
        // The washing machine ran until 40 minutes ago, by the averages of 5 minutes
        'recorder/statistics_during_period': (m) =>
          Object.fromEntries(
            m.statistic_ids.map((id) => [
              id,
              id === 'sensor.washer_power'
                ? Array.from({ length: 40 }, (_, i) => ({ start: Date.now() - (40 - i) * 300_000, mean: i >= 14 && i < 32 ? 380 : 1.2 }))
                : Array.from({ length: 24 }, (_, i) => ({ start: Date.now() - (24 - i) * hour, mean: 21 + Math.sin(i / 4), change: 0.5 })),
            ]),
          ),
        // Home Assistant's own words for the states of an integration
        'frontend/get_translations': (m) => ({ resources: m.integration?.includes('homely') ? { 'component.homely.entity.sensor.operation.state.inactive': `Has a rest (${m.language})` } : {} }),
        'history/history_during_period': {},
        'media_source/browse_media': (m) =>
          ({
            '': folder('', 'Media', [folder(LOCAL, 'My media')]),
            [LOCAL]: folder(LOCAL, 'My media', [folder(`${LOCAL}/local/family`, 'Family'), photo('IMG_1.HEIC', 'image/heic'), media(`${LOCAL}/local/film.mp4`, 'film.mp4', 'video', { can_play: true })]),
            [`${LOCAL}/local/family`]: folder(`${LOCAL}/local/family`, 'Family', Object.keys(PHOTOS).map((x) => photo(x))),
          })[m.media_content_id],
        'media_source/resolve_media': (m) => {
          window.__asked = (window.__asked ?? 0) + 1
          if (window.__starting) throw new Error('Unknown command')
          return { url: PHOTOS[m.media_content_id.split('/').at(-1)], mime_type: 'image/svg+xml' }
        },
        'media_player/browse_media': (m) =>
          m.media_content_id === 'media-source://radio'
            ? folder(m.media_content_id, 'Radio', stations)
            : folder('', 'Library', [folder('media-source://radio', 'Radio'), media('list:1', 'Evening', 'playlist', { can_play: true, can_expand: true, thumbnail: PHOTOS['wide.svg'] }), folder('media-source://tts', 'Text-to-speech')]),
        'energy/get_prefs': { energy_sources: [{ type: 'solar', stat_energy_from: 'sensor.solar_total' }, { type: 'grid', flow_from: [{ stat_energy_from: 'sensor.bought' }], flow_to: [{ stat_energy_to: 'sensor.sold' }] }] },
        'conversation/process': (m) => ({ response: { response_type: 'action_done', speech: { plain: { speech: `Turned on (${m.language}: ${m.text})` } } } }),
      },
      words: { 'sensor.dishwasher_state': 'homely.operation' },
    })
    await H.fakeLive([])
    H.getState().layout.setLayout({
      version: 1,
      levels: [
        {
          id: 'l0',
          name: '',
          rooms: [
            { id: 'hall', name: 'Hall', x: 0, z: 0, w: 4, d: 4, floor: 'parquet' },
            { id: 'kitchen', name: 'Kitchen', x: 4, z: 0, w: 5, d: 4, floor: 'tile' },
          ],
          items: [
            { id: 'door', kind: 'door', x: 2, z: 3.79, rot: Math.PI, entityId: 'lock.front', extras: ['binary_sensor.front_door'] },
            { id: 'lamp', kind: 'pendant', x: 6.5, z: 2, rot: 0, entityId: 'light.kitchen' },
            { id: 'hallLamp', kind: 'pendant', x: 2, z: 2, rot: 0, entityId: 'light.hall' },
            { id: 'thermo', kind: 'tempSensor', x: 5, z: 0.07, rot: 0, entityId: 'sensor.kitchen_temperature' },
            { id: 'meter', kind: 'powerMeter', x: 0.8, z: 0.12, rot: 0, entityId: 'sensor.grid_power', extras: ['sensor.solar_power'] },
            { id: 'washer', kind: 'washer', x: 3.4, z: 0.36, rot: 0, entityId: 'switch.washer', extras: ['sensor.washer_power'] },
            { id: 'dishes', kind: 'dishwasher', x: 8.4, z: 0.36, rot: 0, entityId: 'sensor.dishwasher_state', extras: ['binary_sensor.dishwasher_door'] },
            { id: 'garage', kind: 'garageDoor', x: 7, z: 3.79, rot: Math.PI, entityId: 'switch.garage_relay' },
            { id: 'speaker', kind: 'speaker', x: 5, z: 0.3, rot: 0, entityId: 'media_player.kitchen' },
            { id: 'gate', kind: 'drivewayGate', x: 2, z: 7, rot: 0, entityId: 'cover.driveway' },
          ],
        },
      ],
    })
    H.setMode('view')
  })
await start()
await p.waitForTimeout(1200)

const calls = () => p.evaluate(() => window.__homescape.fakeLiveCalls())
const lastCall = async () => (await calls()).at(-1)
const selected = () => p.evaluate(() => window.__homescape.getState().layout.selection?.id ?? null)
const select = (id) => p.evaluate((x) => window.__homescape.select(x ? { type: 'item', id: x } : null), id)
const idle = (min) => p.evaluate((m) => window.__homescape.idle(m), min)
/** Changes a state and waits until it is on the screen: the readings of a home are gathered for a moment (src/ha/gather.ts) */
const change = (id, state, attributes) =>
  p.evaluate(
    async ([id, state, attributes]) => {
      const H = window.__homescape
      const e = H.entity(id)
      await H.fakeEntity({ ...e, state, attributes: { ...e.attributes, ...attributes }, last_changed: new Date().toISOString() })
      for (let i = 0; H.entity(id) === e && i < 100; i++) await new Promise((r) => setTimeout(r, 20))
    },
    [id, state, attributes ?? {}],
  )
const until = async (fn, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (await fn()) return true
    await p.waitForTimeout(100)
  }
  return false
}
const gone = (sel) => until(async () => !(await p.isVisible(sel)))
const seen = (sel) => p.waitForSelector(sel, { timeout: 5000 }).then(() => true, () => false)
const stored = (key) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), key)

// --- One switch makes the tablet a wall tablet ---
{
  await openSettings(p, 'tablet')
  await p.click('#wall-tablet')
  const s = await stored('homescape-tablet')
  ok(s?.awake && s.saver === 5 && s.goHome === 2, `"This tablet hangs on the wall" keeps the screen on, shows the clock after 5 minutes and returns after 2 (${JSON.stringify({ awake: s?.awake, saver: s?.saver, goHome: s?.goHome })})`)
  await p.selectOption('#tablet-wake', 'binary_sensor.by_the_tablet')
  await p.screenshot({ path: 'shots/tablet-settings.png' })
  await p.click('#settings-close')
  ok(await gone('#settings'), 'The settings close')
}

// --- Nobody touches it: the open card closes, later the clock covers everything ---
{
  await select('lamp')
  await p.waitForTimeout(300)
  await idle(3)
  ok((await until(async () => (await selected()) === null)) && !(await p.isVisible('#saver')), 'After two minutes without a touch the open card closes, the clock waits')
  await idle(6)
  const shown = await seen('#saver')
  const time = shown ? (await p.locator('[data-saver-time]').innerText()).replace(/\s+/g, '') : ''
  const now = await p.evaluate(() => new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s+/g, ''))
  ok(shown && (time === now || Math.abs(Number(time.replace(/\D/g, '')) - Number(now.replace(/\D/g, ''))) <= 1), `After five minutes a large clock shows the time (${time})`)
  const text = await p.locator('#saver').innerText()
  ok(/21°/.test(text) && /Football/.test(text) && /Front door/i.test(text) && /washing machine is done/.test(text), 'The clock shows the weather, the next event, what needs a look and the message of Home Assistant')
  await p.waitForTimeout(1000)
  await p.screenshot({ path: 'shots/tablet-clock.png' })
  // The touch that ends the clock must not press what is underneath
  const before = (await calls()).length
  const at = await p.evaluate(() => window.__homescape.project(6.5, 2, 2))
  await p.mouse.click(at.x, at.y)
  ok((await gone('#saver')) && (await selected()) === null && (await calls()).length === before, 'A touch ends the clock and presses nothing underneath')
  await idle(6)
  await seen('#saver')
  await change('binary_sensor.by_the_tablet', 'on')
  ok(await gone('#saver'), 'Motion in front of the tablet ends the clock')
}

// --- Photos instead of the clock: a folder of Home Assistant's media, dark while the home sleeps ---
{
  await openSettings(p, 'tablet')
  await p.click('#settings [data-segment="photos"]')
  await p.click('#photos-change')
  await seen('#photos-chooser [data-photo-place]')
  const all = await p.locator('#photos-chooser').innerText()
  await p.click('[data-photo-place$="/family"]')
  await until(async () => /3 photos/.test(await p.locator('#photos-chooser').innerText()))
  const inside = await p.locator('#photos-chooser').innerText()
  await p.screenshot({ path: 'shots/tablet-photos-settings.png' })
  await p.click('#photos-use')
  const chosen = (await stored('homescape-tablet'))?.photos
  ok(/My media/.test(all) && /Family/.test(all) && /3 photos/.test(inside) && chosen?.name === 'Family' && chosen.id.endsWith('/family'), `The folder with the photos is chosen in the settings (${JSON.stringify(chosen)})`)
  // Independent of the hour this test runs at
  await p.click('#tablet-dim')
  await p.click('#settings-close')
  await idle(6)
  const framed = await seen('#saver[data-look="photos"] [data-photo-frame="0"]')
  await p.waitForTimeout(1800)
  // A wide photo fills the screen; an upright one stands whole on its own darkened colors
  const pixels = await p.evaluate(() => {
    const c = document.querySelector('[data-photo-frame] canvas')
    const at = (x) => [...c.getContext('2d').getImageData(Math.round(c.width * x), Math.round(c.height / 2), 1, 1).data].slice(0, 3)
    return { middle: at(0.5), edge: at(0.03), full: c.width >= innerWidth && c.height >= innerHeight }
  })
  const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 12)
  const wide = near(pixels.middle, [192, 32, 32]) && near(pixels.edge, pixels.middle)
  const upright = near(pixels.middle, [32, 64, 192]) && !near(pixels.edge, pixels.middle) && pixels.edge[2] > pixels.edge[0]
  ok(framed && pixels.full && (wide || upright), `After five minutes the photos take the screen, one that cannot be opened is skipped (${wide ? 'wide' : 'upright'}: ${JSON.stringify(pixels)})`)
  const words = await p.locator('#saver').innerText()
  ok(/\d:\d\d/.test(words) && /21°/.test(words) && /Front door/i.test(words), 'The photo carries the time, the weather and what needs a look')
  await p.screenshot({ path: 'shots/tablet-photos.png' })
  // Home Assistant starts again: the photo waits for it, and the next one comes when it answers
  await p.evaluate(() => Object.assign(window, { __starting: true, __asked: 0 }))
  await p.waitForFunction(() => window.__asked >= 3, null, { timeout: 70_000 })
  await p.waitForTimeout(1500)
  const waits = await p.evaluate(() => ({ look: document.querySelector('#saver')?.dataset.look, front: document.querySelector('[data-photo-frame]')?.dataset.photoFrame, asked: window.__asked }))
  await p.evaluate(() => (window.__starting = false))
  const goes = await p.waitForSelector('[data-photo-frame="1"]', { timeout: 40_000 }).then(() => true, () => false)
  ok(waits.look === 'photos' && waits.front === '0' && waits.asked === 3 && goes, `While Home Assistant starts again the photo stays, and the next one comes when it answers (${JSON.stringify(waits)}, ${goes})`)
  await p.mouse.click(600, 400)
  await gone('#saver')

  await openSettings(p, 'tablet')
  await p.click('#tablet-dim')
  await p.click('#settings-close')
  await change('alarm_control_panel.home', 'armed_night')
  await idle(6)
  ok((await seen('#saver[data-look="clock"].saver-night')) && (await p.evaluate(() => Number(document.querySelector('#saver > div').style.opacity))) < 0.6, 'While the alarm is set to night the dark clock takes the place of the photos')
  await p.mouse.click(600, 400)
  await gone('#saver')
  await change('alarm_control_panel.home', 'armed_home')

  // The living home: without the cards around it, it stands in the middle of the screen, and goes back to its place
  await openSettings(p, 'tablet')
  await p.click('#settings [role="group"][aria-label="What it shows"] [data-segment="home"]')
  await p.click('#settings-close')
  const middle = () => p.evaluate(() => Math.round(window.__homescape.project(...window.__homescape.camera().target).x - innerWidth / 2))
  await until(async () => (await middle()) < -80)
  const beside = await middle()
  await idle(6)
  await seen('#saver[data-look="home"]')
  const alone = await until(async () => Math.abs(await middle()) < 12, 15000)
  await p.screenshot({ path: 'shots/tablet-home-clock.png' })
  await p.mouse.click(600, 400)
  await gone('#saver')
  const again = await until(async () => Math.abs((await middle()) - beside) < 12, 15000)
  ok(beside < -80 && alone && again, `The clock over the living home has the home in the middle of the screen, which goes back beside the card at a touch (${beside} px, ${alone}, ${again})`)
  await openSettings(p, 'tablet')
  await p.click('#settings [role="group"][aria-label="What it shows"] [data-segment="clock"]')
  await p.click('#settings-close')
}

// --- The library of a player, what was chosen last, speakers that play together ---
{
  await select('speaker')
  await p.click('#media-library')
  await seen('#media-browser [data-media]')
  const first = await p.evaluate(() => [...document.querySelectorAll('#media-browser [data-media]')].map((x) => x.dataset.media))
  await p.click('[data-media="media-source://radio"]')
  await until(async () => (await p.locator('#media-browser [data-media]').count()) === 30)
  await p.fill('#media-search', 'station 17')
  const found = await p.evaluate(() => [...document.querySelectorAll('#media-browser [data-media]')].map((x) => x.innerText.trim()))
  await p.screenshot({ path: 'shots/tablet-library.png' })
  ok(first.join() === 'media-source://radio,list:1' && found.join() === 'Station 17', `The library of the speaker opens, a search finds a station, spoken text is left out (${first.join(', ')}; ${found.join(', ')})`)
  await p.click('#media-browser [data-media]')
  const played = await lastCall()
  ok((await gone('#media-browser')) && played?.service === 'play_media' && played.data.media_content_id === 'media-source://radio/16' && played.data.media_content_type === 'audio/mpeg' && played.data.entity_id === 'media_player.kitchen', `A press plays it (${JSON.stringify(played?.data)})`)

  // A playlist can be opened and played as it is
  await p.click('#media-library')
  await seen('[data-media-play="list:1"]')
  await p.click('[data-media-play="list:1"]')
  await gone('#media-browser')
  const again = await p.evaluate(() => [...document.querySelectorAll('[data-chosen]')].map((x) => x.dataset.chosen))
  await p.click('[data-chosen="media-source://radio/16"]')
  const second = await lastCall()
  ok(again.join() === 'list:1,media-source://radio/16' && second?.data.media_content_id === 'media-source://radio/16', `What was chosen last stays on the card and plays again with one press (${again.join(', ')})`)

  await p.click('[data-join="media_player.bathroom"]')
  const join = await lastCall()
  await change('media_player.kitchen', 'playing', { group_members: ['media_player.kitchen', 'media_player.bathroom'] })
  await until(async () => (await p.getAttribute('[data-join="media_player.bathroom"]', 'aria-pressed')) === 'true')
  await p.screenshot({ path: 'shots/tablet-player.png' })
  await p.click('[data-join="media_player.bathroom"]')
  const leave = await lastCall()
  ok(join?.service === 'join' && join.data.group_members.join() === 'media_player.bathroom' && leave?.service === 'unjoin' && leave.data.entity_id === 'media_player.bathroom', 'Another speaker joins in and leaves again')
  await change('media_player.kitchen', 'idle', { group_members: null })
  await select(null)
}

// --- PIN: for changes, and if wanted for doors ---
{
  const type = async (pin) => {
    for (const d of pin) await p.click(`[data-pin-keys] button[aria-label="${d}"]`)
  }
  await openSettings(p, 'tablet')
  await p.click('#pin-set')
  await type('1234')
  await type('1234')
  const saved = await until(async () => Boolean(await stored('homescape-pin')))
  ok(saved && !(await p.evaluate(() => localStorage.getItem('homescape-pin'))).includes('1234'), 'A PIN is set by entering it twice; the browser does not store the PIN itself')
  await p.click('#pin-doors')
  await p.click('#settings-close')
  // The clock locks it
  const lock = async () => {
    await idle(6)
    await seen('#saver')
    await p.keyboard.press('Space')
    await gone('#saver')
  }
  await lock()
  await p.click('button[role="tab"][aria-label="Edit"]')
  const asked = await seen('#pin-pad')
  await type('0000')
  const refused = (await p.locator('#pin-pad [role="status"]').innerText()) === 'Wrong PIN, try again' && (await p.evaluate(() => window.__homescape.getState().layout.mode)) === 'view'
  await p.screenshot({ path: 'shots/tablet-pin.png' })
  await type('1234')
  const opened = await until(async () => (await p.evaluate(() => window.__homescape.getState().layout.mode)) === 'edit')
  ok(asked && refused && opened, `Editing asks for the PIN: a wrong one is refused, the right one opens it (asked ${asked}, refused ${refused}, opened ${opened})`)
  await p.click('button[role="tab"][aria-label="View"]')
  await lock()
  // The lock: held, then the PIN, only then the service call
  await select('door')
  const hold = p.locator('aside button[data-hold]').first()
  await hold.waitFor()
  const box = await hold.boundingBox()
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await p.mouse.down()
  await p.waitForTimeout(150)
  await p.mouse.up()
  await p.waitForTimeout(300)
  const short = !(await p.isVisible('#pin-pad')) && !(await calls()).some((c) => c.service === 'unlock')
  await p.mouse.down()
  const pad = await seen('#pin-pad')
  await p.mouse.up()
  const waits = !(await calls()).some((c) => c.service === 'unlock')
  await type('1234')
  const done = await until(async () => (await calls()).some((c) => c.domain === 'lock' && c.service === 'unlock'))
  ok(short && pad && waits && done, `Unlocking: a short press does nothing, a held one asks for the PIN, the right PIN unlocks (short ${short}, asked ${pad}, waited ${waits}, unlocked ${done})`)
  // What opens the house is held also when only the item tells what it is: a relay, a motor without a device class
  const count = async (f) => (await calls()).filter(f).length
  const opening = (c) => c.data?.entity_id === 'switch.garage_relay' || c.data?.entity_id === 'cover.driveway'
  await select('garage')
  await hold.waitFor()
  await hold.click()
  await select('gate')
  await p.waitForSelector('[data-cover-picture="gate"]')
  const picture = await p.locator('[data-cover-picture="gate"]').boundingBox()
  await p.mouse.click(picture.x + picture.width * 0.3, picture.y + picture.height / 2)
  await p.locator('aside button[data-hold]').first().click()
  await p.waitForTimeout(500)
  ok((await count(opening)) === 0, `The relay of a garage door and the picture of a closed gate do nothing at a touch (${await count(opening)} commands)`)
  // The alarm: disarming is held, and the way to stop the siren lies over everything and asks for the PIN too
  await select(null)
  await lock()
  await p.click('#kpi-security')
  await p.waitForSelector('[aria-label="Security mode"] [data-alarm="disarmed"]')
  await p.click('[aria-label="Security mode"] [data-alarm="disarmed"]')
  await p.waitForTimeout(400)
  const stray = await count((c) => c.service === 'alarm_disarm')
  await change('alarm_control_panel.home', 'triggered')
  await seen('[role="alert"] >> text=Alarm is sounding')
  const cleared = await gone('[aria-label="Security mode"]')
  await p.screenshot({ path: 'shots/tablet-alarm.png' })
  await p.click('[role="alert"] button:has-text("Disarm alarm")')
  const asks = await seen('#pin-pad')
  const early = await count((c) => c.service === 'alarm_disarm')
  await type('1234')
  const quiet = await until(async () => (await count((c) => c.service === 'alarm_disarm')) === 1)
  ok(stray === 0 && cleared && asks && early === 0 && quiet, `Alarm: a short press on Disarmed does nothing, the siren's banner lies free and asks for the PIN (${stray} strays, free ${cleared}, asked ${asks}, disarmed ${quiet})`)
  await change('alarm_control_panel.home', 'disarmed')
  await openSettings(p, 'tablet')
  await p.click('#pin-remove')
  ok((await stored('homescape-pin')) === null, 'The PIN can be removed')
  await p.click('#settings-close')
}

// --- Timers: started with one touch, counting down, ringing at the end ---
{
  await p.click('#kpi-timer')
  const five = p.locator('[data-timer-minutes="5"]')
  // The layout size: the card is still growing while it opens
  const height = await five.evaluate((el) => el.offsetHeight)
  await five.click()
  const c = await lastCall()
  ok(height >= 44 && c?.domain === 'timer' && c.service === 'start' && c.data.duration === '00:05:00', `A timer starts with one touch on a finger-sized button (${height} px, ${c?.service}, ${c?.data.duration})`)
  await p.click('#kpi-timer')
  await change('timer.kitchen', 'active', { duration: '0:05:00', finishes_at: new Date(Date.now() + 299_500).toISOString() })
  ok(await until(async () => /4:5\d/.test(await p.locator('#kpi-timer').innerText())), `Its chip counts down (${(await p.locator('#kpi-timer').innerText()).replace(/\s+/g, ' ')})`)
  await change('timer.kitchen', 'idle')
  await p.waitForTimeout(500)
  const quiet = !(await p.isVisible('[data-timer-done]'))
  await change('timer.kitchen', 'active', { finishes_at: new Date(Date.now() + 700).toISOString() })
  await p.waitForTimeout(900)
  await change('timer.kitchen', 'idle')
  const rings = await seen('[data-timer-done="timer.kitchen"]')
  await p.screenshot({ path: 'shots/tablet-timer.png' })
  if (rings) await p.click('[data-timer-ok]')
  ok(quiet && rings && (await gone('[data-timer-done]')), 'A stopped timer is silent, one that ran out rings until it is pressed')
  // A timer an automation started (Home Assistant tells who did it): a light that goes off after two minutes
  const auto = (id, state, ms) =>
    p.evaluate(
      ([entity_id, state, ms]) =>
        window.__homescape.fakeEntity({ entity_id, state, attributes: { friendly_name: 'Hall light off', duration: '0:02:00', ...(ms ? { finishes_at: new Date(Date.now() + ms).toISOString() } : {}) }, context: { id: 'c1', parent_id: 'c0', user_id: null }, last_changed: new Date().toISOString() }),
      [id, state, ms],
    )
  await auto('timer.hall_light', 'active', 700)
  await p.waitForTimeout(300)
  const chip = (await p.locator('#kpi-timer').innerText()).replace(/\s+/g, ' ')
  await p.click('#kpi-timer')
  const listed = await seen('[data-timer="timer.hall_light"][data-timer-state="active"]')
  await p.click('#kpi-timer')
  await p.waitForTimeout(700)
  await auto('timer.hall_light', 'idle')
  await p.waitForTimeout(700)
  ok(!/\d:\d\d/.test(chip) && listed && !(await p.isVisible('[data-timer-done]')), `A timer of an automation stands in the list, but neither on the chip nor does it ring (${chip.trim()})`)
}

// --- To-do list ---
{
  const chip = (await p.locator('#kpi-todo').innerText()).replace(/\s+/g, ' ')
  await p.click('#kpi-todo')
  await seen('[data-todo-item]')
  const rows = await p.locator('[data-todo-item]').evaluateAll((els) => els.map((x) => `${x.innerText.trim()}:${x.getAttribute('aria-checked')}:${Math.round(x.getBoundingClientRect().height)}`))
  ok(/2/.test(chip) && rows.length === 3 && rows[2].startsWith('Coffee:true') && rows.every((r) => Number(r.split(':')[2]) >= 44), `The shopping list: open items first, done ones last, finger-sized (${rows.join(', ')})`)
  await p.click('[data-todo-item="a"]')
  const ticked = await lastCall()
  await p.fill('[data-todo-text]', 'Eggs')
  await p.keyboard.press('Enter')
  const added = await lastCall()
  await p.click('[data-todo-clear]')
  const cleared = await lastCall()
  ok(
    ticked?.service === 'update_item' && ticked.data.item === 'a' && ticked.data.status === 'completed' && added?.service === 'add_item' && added.data.item === 'Eggs' && cleared?.service === 'remove_completed_items',
    `Ticking, adding and clearing go to Home Assistant (${[ticked, added, cleared].map((c) => c?.service).join(', ')})`,
  )
  await p.click('#kpi-todo')
}

// --- Calendar ---
{
  const before = (await calls()).length
  const chip = await p.locator('#kpi-agenda').innerText()
  await p.click('#kpi-agenda')
  await seen('[data-agenda]')
  const text = await p.locator('[data-agenda]').innerText()
  ok(/Football/.test(chip) && /Football/.test(text) && /Tomorrow/i.test(text) && /School trip/.test(text) && /All day/i.test(text) && (await calls()).length === before, 'The calendar shows the coming events by day, and only reads')
  await p.click('#kpi-agenda')
}

// --- What needs a look, messages ---
{
  // The home's card shows the first ones too: here the list of the chip
  const list = '[role="dialog"][aria-label="Needs a look"]'
  await p.click('#kpi-attention')
  await seen(`${list} [data-alert]`)
  const ids = await p.locator(`${list} [data-alert]`).evaluateAll((els) => els.map((x) => x.dataset.alert))
  ok(ids.includes('open:binary_sensor.front_door') && ids.includes('battery:sensor.motion_battery') && (await p.locator(`${list} [data-notice="washer"]`).innerText()).includes('The washing machine is done'), `A forgotten door, an empty battery and a message are listed (${ids.join(', ')})`)
  await p.click(`${list} [data-alert="battery:sensor.motion_battery"] button[aria-label="Remind me tomorrow"]`)
  const later = await until(async () => !(await p.isVisible('[data-alert="battery:sensor.motion_battery"]')))
  await p.click(`${list} [data-notice-dismiss]`)
  const c = await lastCall()
  ok(later && c?.domain === 'persistent_notification' && c.service === 'dismiss' && c.data.notification_id === 'washer' && !(await p.isVisible('[data-notice]')), 'An alert can wait until tomorrow, a message is dismissed in Home Assistant too')
  await change('binary_sensor.sink_leak', 'on')
  await seen(`${list} [data-alert-level="danger"]`)
  const first = p.locator(`${list} [data-alert]`).first()
  ok((await first.getAttribute('data-alert')) === 'leak:binary_sensor.sink_leak' && (await first.locator('button[aria-label="Remind me tomorrow"]').count()) === 0, 'Water where none should be comes first and cannot be put off')
  await change('binary_sensor.sink_leak', 'off')
  await p.click('#kpi-attention')
  await p.evaluate(() => window.__homescape.fakeEvent('persistent_notification/subscribe', { type: 'added', notifications: { post: { notification_id: 'post', title: '', message: 'A parcel is at the door', created_at: new Date().toISOString() } } }))
  ok(await seen('[role="status"]:has-text("A parcel is at the door")'), 'A new message appears at the top of the screen')
}

// --- Machines that have finished: from the history, by their power, by their state in words ---
{
  const list = '[role="dialog"][aria-label="Needs a look"]'
  const row = (id) => `${list} [data-alert^="done:${id}:"]`
  const machines = (min) => p.evaluate((m) => window.__homescape.machines(m), min)
  // The digits on the washing machine's display in the 3D home
  const display = () => p.evaluate(async () => (await window.__homescape.pick(3.532, 0.765, 1.5, 0, 0, -1))?.color)
  await p.click('#kpi-attention')
  const found = await seen(row('washer'))
  const text = found ? (await p.locator(row('washer')).innerText()).replace(/\s+/g, ' ') : ''
  const read = !(await calls()).some((c) => c.data?.entity_id === 'switch.washer')
  ok(found && /Washer/.test(text) && /Finished (3\d|4\d) min ago/i.test(text) && read, `A wash that ended before the app was opened is found in the history (${text})`)
  await p.click(`${row('washer')} [data-emptied]`)
  const away = await gone(row('washer'))
  await machines(0)
  const dark = await display()
  ok(away && !(await p.isVisible(row('washer'))), '"Emptied" takes it off the list')
  // The next wash: 70 minutes with rests of the drum, then next to no power
  await change('sensor.washer_power', '390')
  await machines(30)
  await change('sensor.washer_power', '3')
  await machines(3)
  const rests = await p.isVisible(row('washer'))
  await change('sensor.washer_power', '410')
  await machines(40)
  await change('sensor.washer_power', '1.1')
  await machines(6)
  const told = await seen('[role="status"]:has-text("Washer has finished")')
  ok(!rests && told && (await seen(row('washer'))), `A rest during the wash says nothing, the end is told at once (rest ${!rests}, told ${told})`)
  await p.screenshot({ path: 'shots/tablet-finished.png' })
  await p.click('#kpi-attention')
  await select('washer')
  const card = await seen('aside [data-finished]')
  const green = await until(async () => (await display()) === '#7df0a8')
  ok(card && green && dark !== '#7df0a8', `Its card says it too, and its display in the 3D home is green (${dark} before, ${await display()} now)`)
  await idle(6)
  await seen('#saver')
  ok(/Washer\s+Finished/i.test(await p.locator('#saver').innerText()), 'So does the clock')
  await p.keyboard.press('Space')
  await gone('#saver')
  // The dishwasher speaks; its door ends it
  await change('sensor.dishwasher_state', 'run')
  await machines(50)
  await change('sensor.dishwasher_state', 'finished')
  await p.click('#kpi-attention')
  const said = await seen(row('dishes'))
  await change('sensor.dishwasher_state', 'unavailable')
  await change('sensor.dishwasher_state', 'finished')
  const still = await p.isVisible(row('dishes'))
  await p.evaluate(() => {
    const H = window.__homescape
    H.fakeEntity({ ...H.entity('binary_sensor.dishwasher_door'), state: 'on', last_changed: new Date(Date.now() + 120 * 60_000).toISOString() })
  })
  ok(said && still && (await gone(row('dishes'))), `The dishwasher tells its end itself, opening its door is enough (told ${said}, kept after a lost connection ${still})`)
  await p.click('#kpi-attention')
  await openSettings(p, 'tablet')
  const box = p.locator('#settings-machines')
  if (!(await box.isVisible())) await p.click('[data-settings-page="sound"]')
  await box.click()
  await p.click('#settings-close')
  await p.click('#kpi-attention')
  await p.waitForTimeout(400)
  ok(!(await p.isVisible(row('washer'))), 'It can be switched off in the settings')
  await p.click('#kpi-attention')
}

// --- States in Home Assistant's own words ---
{
  await change('sensor.dishwasher_state', 'inactive')
  await select('dishes')
  ok(await until(async () => /Has a rest \(en\)/.test(await p.locator('aside').innerText())), "A state is shown in the words Home Assistant has for it in the user's language")
  await select(null)
}

// --- Forecast, history, energy ---
{
  await p.click('#kpi-weather')
  await seen('[data-forecast]')
  const text = await p.locator('[data-forecast]').innerText()
  ok(/24°/.test(text) && /14°/.test(text) && /25°/.test(text), 'The weather chip opens the forecast by hour and by day')
  await p.click('#kpi-weather')
  await select('thermo')
  await seen('[data-history-plot]')
  await p.focus('[data-history-plot]')
  await p.keyboard.press('ArrowLeft')
  const tip = await p.locator('[data-history-tip]').innerText().catch(() => '')
  ok(/2[0-4](\.\d)?/.test(tip), `The card of a sensor draws its last day; the arrow keys read it (${tip.replace(/\s+/g, ' ')})`)
  await select(null)
  await p.click('#kpi-energy')
  await seen('[data-energy-flow]')
  const flow = await p.evaluate(() => ({ sides: document.querySelector('[data-energy-flow]').dataset.energyFlow, home: document.querySelector('[data-energy-home]').innerText.replace(/\s+/g, ' ') }))
  ok(/sun/.test(flow.sides) && /grid/.test(flow.sides) && /1\.8 kW|1,800 W/.test(flow.home), `The energy chip shows where the power comes from and what the home uses: 3000 W of sun less 1200 W sold (${flow.sides}; ${flow.home})`)
  await p.screenshot({ path: 'shots/tablet-energy.png' })
  await p.click('#kpi-energy')
}

// --- A large home sends many readings a second ---
{
  await change('binary_sensor.by_the_tablet', 'off')
  await idle(6)
  await seen('#saver')
  // Sixty readings in about a second; between two of them someone passes the motion sensor for an instant
  const many = await p.evaluate(async () => {
    const H = window.__homescape
    const chip = document.querySelector('#kpi-energy')
    let drawn = 0
    const watch = new MutationObserver(() => drawn++)
    watch.observe(chip, { subtree: true, characterData: true, childList: true })
    const send = (id, state) => H.fakeEntity({ ...H.entity(id), state, last_changed: new Date().toISOString() })
    for (let i = 1; i <= 60; i++) {
      await send('sensor.solar_power', String(3000 + i * 50))
      if (i === 30) await send('binary_sensor.by_the_tablet', 'on')
      if (i === 30) await send('binary_sensor.by_the_tablet', 'off')
      await new Promise((r) => setTimeout(r, 15))
    }
    await new Promise((r) => setTimeout(r, 500))
    watch.disconnect()
    return { drawn, last: H.entity('sensor.solar_power').state, text: chip.textContent }
  })
  ok(many.drawn > 0 && many.drawn <= 25 && many.last === '6000', `Sixty readings in a second are drawn a few times, the last one counts (${many.drawn} times, ${many.last} W, chip ${many.text})`)
  ok(await gone('#saver'), 'A motion of an instant among them still wakes the tablet')
  await change('sensor.solar_power', '3000')
}

// --- Assist in the search ---
{
  await p.keyboard.press('ControlOrMeta+k')
  await p.fill('#search-palette', 'turn on something nice')
  await p.keyboard.press('Enter')
  const answered = await seen('[data-assist-answer]')
  const text = answered ? await p.locator('[data-assist-answer]').innerText() : ''
  ok(text === 'Turned on (en: turn on something nice)', `The search asks Assist when nothing in the plan fits (${text})`)
  await p.keyboard.press('Escape')
}

// --- "Leaving" and "Good night": the whole home with one press ---
{
  // What they leave alone and what they are sure of, by the rules alone
  const r = await p.evaluate(async () => {
    const [m, b] = await Promise.all([import('/src/model/routines.ts'), import('/src/model/bindings.ts')])
    const items = [
      { id: 'car', kind: 'car', x: 3, z: 3, rot: 0, entityId: 'device_tracker.car', extras: ['lock.car', 'climate.car'] },
      { id: 'side', kind: 'door', x: 3, z: 0.2, rot: 0, entityId: 'lock.side' },
      { id: 'panel', kind: 'alarmPanel', x: 1, z: 0.1, rot: 0, entityId: 'alarm_control_panel.house' },
    ]
    const level = { id: 'l', name: '', rooms: [{ id: 'g', name: 'Garage', type: 'garage', x: 0, z: 0, w: 6, d: 6, floor: 'concrete' }], items }
    const states = { 'device_tracker.car': 'home', 'lock.car': 'unlocked', 'climate.car': 'cool', 'lock.side': 'unlocked', 'alarm_control_panel.garden': 'disarmed', 'alarm_control_panel.house': 'disarmed' }
    const entities = Object.fromEntries(Object.entries(states).map(([entity_id, state]) => [entity_id, { entity_id, state, attributes: {} }]))
    const list = (id) => Object.entries(m.devicesOf(id, [level], entities, () => items, [])).map(([k, l]) => `${k}: ${l.map((d) => d.e.entity_id).join('+')}`).join(', ')
    return { leave: list('leave'), night: list('night'), sure: ['locks', 'garage', 'alarm', 'blinds'].map((task) => m.saysNothing(task, { state: 'unknown' })).join(), alarm: b.homeAlarm(entities, [level]).entity_id, first: b.homeAlarm(entities).entity_id }
  })
  ok(r.leave === 'locks: lock.side' && r.night === 'locks: lock.car+lock.side', `"Leaving" leaves the car alone, someone may be about to drive it; "Good night" locks it (${r.leave} / ${r.night})`)
  ok(r.sure === 'false,false,false,true', `A lock, a garage door or an alarm that does not say what it did gets no check mark, a radio blind does (${r.sure})`)
  ok(r.alarm === 'alarm_control_panel.house' && r.first === 'alarm_control_panel.garden', `With several alarm panels the one in the plan is the alarm of the home (${r.alarm})`)

  await change('light.kitchen', 'on')
  await change('light.hall', 'on')
  await change('media_player.kitchen', 'playing')
  await change('lock.front', 'unlocked')
  await change('binary_sensor.front_door', 'on')
  await change('alarm_control_panel.home', 'disarmed')
  const row = (task) => `#routine [data-task="${task}"]`
  const states = () => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#routine [data-task]')].map((x) => [x.dataset.task, x.dataset.state])))
  const run = () => p.getAttribute('#routine', 'data-run')
  await p.click('aside [data-routine="leave"]')
  await seen('#routine')
  const s = await states()
  const text = (await p.locator('#routine').innerText()).replace(/\s+/g, ' ')
  await p.waitForTimeout(400)
  await p.screenshot({ path: 'shots/tablet-leaving.png' })
  ok(
    s.lights === 'todo' && s.players === 'todo' && s.locks === 'todo' && s.garage === 'settled' && s.alarm === 'todo' && /2 lights on/.test(text) && /Unlocked: Front lock/.test(text) && !/Child lock|Old gate/.test(text) && /Kitchen speaker/.test(text) && /Still open Hall/.test(text),
    `"Leaving" shows what is still on, unlocked and open, without what is hidden in Home Assistant (${JSON.stringify(s)})`,
  )
  // The music may go on, the kitchen lamp stays as it is: both are remembered
  await p.click('#routine-players')
  await p.click(`${row('lights')} [aria-expanded]`)
  await p.click('[data-routine-device="light.kitchen"]')
  await p.click('#routine-close')
  await gone('#routine')
  await p.click('aside [data-routine="leave"]')
  await seen('#routine')
  const kept = await p.locator(row('lights')).innerText()
  ok((await states()).players === 'off' && /1 light on · 1 stays as it is/.test(kept.replace(/\s+/g, ' ')), `A line that was switched off and a lamp that was left out are remembered (${kept.replace(/\s+/g, ' ')})`)

  // On the wall the lock, the light in the hall and the alarm wait until the door has closed behind whoever leaves
  await p.click(`${row('lights')} [aria-expanded]`)
  await p.click('[data-routine-device="light.kitchen"]')
  await change('binary_sensor.front_door', 'off')
  let from = (await calls()).length
  const sent = async () => (await calls()).slice(from).map((c) => `${c.domain}.${c.service}:${[c.data.entity_id].flat().join('+')}`)
  await p.click('#routine-go')
  const first = await sent()
  const rest = await p.locator('#routine-rest').innerText()
  const waits = await run()
  await change('light.kitchen', 'off')
  await change('binary_sensor.front_door', 'on')
  await p.waitForTimeout(1200)
  // Its contact is out of reach for a moment: the door still stands open
  await change('binary_sensor.front_door', 'unavailable')
  await p.waitForTimeout(2500)
  const outside = await sent()
  await change('binary_sensor.front_door', 'on')
  await change('binary_sensor.front_door', 'off')
  await until(async () => (await sent()).length >= 3, 6000)
  const closed = await sent()
  ok(
    first.join() === 'light.turn_off:light.kitchen' && waits === 'waits' && /closed behind you/.test(rest) && outside.length === 1 && closed.join() === 'light.turn_off:light.kitchen,light.turn_off:light.hall,lock.lock:lock.front',
    `Whoever leaves is not locked in: the light in the hall and the lock follow when the door has closed (${first.join()} / ${closed.slice(1).join()})`,
  )
  await change('light.hall', 'off')
  await p.waitForTimeout(700)
  const early = (await sent()).length
  await change('lock.front', 'locked')
  await until(async () => (await sent()).length > early)
  const armed = (await sent()).at(-1)
  await change('alarm_control_panel.home', 'arming')
  const over = await until(async () => (await run()) === 'over')
  await p.screenshot({ path: 'shots/tablet-left.png' })
  ok(early === 3 && armed === 'alarm_control_panel.alarm_arm_away:alarm_control_panel.home' && over && (await until(async () => !(await p.isVisible('#routine')), 9000)), `The alarm comes last, then the window closes by itself (${armed})`)

  // Whoever stays after all stops it: the door is not locked, the alarm not set
  await change('alarm_control_panel.home', 'disarmed')
  await change('lock.front', 'unlocked')
  await p.click('aside [data-routine="leave"]')
  await seen('#routine')
  from = (await calls()).length
  await p.click('#routine-go')
  await p.click('#routine-stop')
  await change('binary_sensor.front_door', 'on')
  await p.waitForTimeout(700)
  await change('binary_sensor.front_door', 'off')
  await p.waitForTimeout(2600)
  ok((await gone('#routine')) && (await sent()).length === 0, `Stopped in time, nothing is locked and no alarm set (${(await sent()).join() || 'no commands'})`)

  // At night: with the code of the alarm, a lamp that does not follow is named, then the tablet goes dark
  await change('light.kitchen', 'on')
  await change('alarm_control_panel.home', 'disarmed', { code_format: 'number' })
  await p.click('aside [data-routine="night"]')
  await seen('#routine')
  await p.click('#routine-go')
  const asks = (await run()) === '' && (await p.isVisible('#routine [data-keypad]'))
  for (const n of '1234') await p.click(`#routine [data-keypad] button:has-text("${n}")`)
  await p.screenshot({ path: 'shots/tablet-night.png' })
  from = (await calls()).length
  await p.click('#routine-go')
  await until(async () => (await sent()).some((c) => c.startsWith('lock.')))
  await change('media_player.kitchen', 'off')
  await change('lock.front', 'locked')
  await until(async () => (await sent()).some((c) => c.startsWith('alarm')))
  const arm = (await calls()).at(-1)
  await change('alarm_control_panel.home', 'armed_night')
  const late = await until(async () => (await states()).lights === 'late', 25_000)
  const names = (await p.locator(row('lights')).innerText()).replace(/\s+/g, ' ')
  ok(asks && arm?.service === 'alarm_arm_night' && arm.data.code === '1234' && (await sent()).some((c) => c.startsWith('media_player.turn_off')) && late && /Does not answer: Kitchen light/.test(names), `"Good night" asks for the code, sets the alarm and says what does not follow (${arm?.service}, ${names})`)
  await p.click('#routine-done')
  ok(await seen('#saver.saver-night'), 'After "Good night" the tablet shows the dark clock')
  await p.mouse.click(600, 400)
  await gone('#saver')
  await change('light.kitchen', 'off')
  await change('alarm_control_panel.home', 'disarmed', { code_format: null })
}

// --- The connection drops and comes back ---
{
  await p.evaluate(() => window.__homescape.fakeStatus('lost'))
  await p.waitForTimeout(1500)
  const patient = !(await p.isVisible('#connection-lost'))
  const told = await p.waitForSelector('#connection-lost', { timeout: 8000 }).then(() => true, () => false)
  await p.evaluate(() => window.__homescape.fakeStatus('ready'))
  ok(patient && told && (await gone('#connection-lost')), `A lost connection is told after a few seconds and the notice goes away by itself (waited ${patient}, told ${told})`)
  // A Home Assistant that has just started does not know its weather yet: the forecast is asked for until it does
  const again = await p.evaluate(async () => {
    const { subscribeTo } = await import('/src/ha/subscription.ts')
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    const on = { disconnected: new Set(), ready: new Set() }
    const home = { knows: true, asked: 0, ended: 0 }
    const conn = {
      addEventListener: (type, f) => on[type].add(f),
      removeEventListener: (type, f) => on[type].delete(f),
      subscribeMessage: async (cb) => {
        home.asked += 1
        if (!home.knows) throw { code: 'invalid_entity_id' }
        cb(home.asked)
        return async () => void (home.ended += 1)
      },
    }
    const seen = []
    const end = await subscribeTo(conn, { type: 'weather/subscribe_forecast' }, (e) => seen.push(e), false, 60)
    home.knows = false
    for (const type of ['disconnected', 'ready']) for (const f of on[type]) f()
    await wait(150)
    const without = seen.length
    home.knows = true
    await wait(400)
    end()
    return { without, seen: seen.length, ended: home.ended, left: on.ready.size + on.disconnected.size }
  })
  ok(again.without === 1 && again.seen === 2 && again.ended === 1 && again.left === 0, `After a restart of Home Assistant its forecast is taken up again, as soon as it knows the weather (${JSON.stringify(again)})`)
}

// --- The settings stay; the app opens with the Dashboard if wanted ---
{
  await openSettings(p, 'tablet')
  await p.click('#settings [role="group"][aria-label="It opens with"] [data-segment="dashboard"]')
  await p.click('#settings-close')
  await p.reload()
  await p.waitForSelector('body[data-ready="1"]')
  ok(await seen('#dashboard'), 'After a restart the tablet opens with the Dashboard')
  await start()
  await seen('[data-todo]')
  await until(async () => /Football/.test(await p.locator('#dashboard').innerText()))
  const cards = await p.evaluate(() => ['[data-timer="timer.kitchen"]', '[data-agenda]', '[data-todo="todo.shopping"]'].filter((q) => document.querySelector(`#dashboard ${q}`)))
  ok(cards.length === 3, `Timers, calendar and lists have cards on the Dashboard (${cards.join(', ')})`)
  await p.screenshot({ path: 'shots/tablet-dashboard.png' })
}

// --- A message for everyone at home: an assistant, an Echo and speakers, each in its own way ---
{
  const mute = await p.isVisible('[data-announce]')
  await p.evaluate(async () => {
    const H = window.__homescape
    const e = (entity_id, state, attributes) => ({ entity_id, state, attributes, last_changed: new Date().toISOString() })
    for (const x of [
      e('tts.english', 'unknown', { friendly_name: 'English voice' }),
      e('tts.house', 'unknown', { friendly_name: 'House voice' }),
      // The assistant in the hall is a player too, the Echo has two ways to speak: each is one speaker
      e('assist_satellite.hall', 'idle', { friendly_name: 'Hall assistant', supported_features: 1 }),
      e('media_player.hall_assistant', 'idle', { friendly_name: 'Hall assistant', supported_features: 512 }),
      e('notify.echo_announce', 'unknown', { friendly_name: 'Bedroom Echo Announce' }),
      e('notify.echo_speak', 'unknown', { friendly_name: 'Bedroom Echo Speak' }),
      e('notify.phone', 'unknown', { friendly_name: 'Phone' }),
      e('media_player.tv', 'off', { friendly_name: 'TV', device_class: 'tv', supported_features: 512 }),
      e('media_player.radio', 'idle', { friendly_name: 'Old radio', supported_features: 1 }),
    ])
      await H.fakeEntity(x)
    await H.fakeHome({
      devices: { 'assist_satellite.hall': 'hall', 'media_player.hall_assistant': 'hall', 'notify.echo_announce': 'echo', 'notify.echo_speak': 'echo' },
      words: { 'sensor.dishwasher_state': 'homely.operation', 'notify.echo_announce': 'alexa_devices.announce', 'notify.echo_speak': 'alexa_devices.speak' },
    })
    await H.fakeHome({
      answers: {
        'tts/engine/list': (m) => ({ providers: [{ engine_id: 'tts.english', supported_languages: m.language === 'en' ? ['en-US'] : [] }] }),
        'assist_pipeline/pipeline/list': { preferred_pipeline: 'b', pipelines: [{ id: 'a', tts_engine: 'tts.english', tts_language: 'en-US', tts_voice: null }, { id: 'b', tts_engine: 'tts.house', tts_language: 'en-GB', tts_voice: 'Alma' }] },
      },
    })
    await H.fakeLive([])
  })
  await seen('#dashboard [data-announce]')
  await p.click('#dashboard [data-announce]')
  await seen('#announce')
  const speakers = await p.$$eval('#announce [data-speaker]', (xs) => xs.map((x) => `${x.innerText.trim()}${x.getAttribute('aria-pressed') === 'true' ? '' : ' (off)'}`))
  ok(!mute && speakers.join() === 'Bathroom speaker,Bedroom Echo,Hall assistant,Kitchen speaker,TV (off)', `Without a voice of Home Assistant there is no announcement; with one every speaker is there once, the television left out until it is picked: ${speakers.join(', ')}`)

  const idleButton = await p.isDisabled('#announce-go')
  await p.click('#announce [data-message="Dinner is ready."]')
  await p.click('#announce [data-speaker="media_player.bathroom"]')
  await p.screenshot({ path: 'shots/tablet-announce.png' })
  const from = (await calls()).length
  await p.click('#announce-go')
  await until(async () => (await calls()).length >= from + 3)
  const sent = Object.fromEntries((await calls()).slice(from).map((c) => [`${c.domain}.${c.service}`, c.data]))
  const { 'assist_satellite.announce': hall, 'notify.send_message': echo, 'tts.speak': voice } = sent
  ok(idleButton && [hall, echo, voice].every((x) => x?.message === 'Dinner is ready.') && hall.entity_id.join() === 'assist_satellite.hall' && echo.entity_id.join() === 'notify.echo_announce' && voice.media_player_entity_id.join() === 'media_player.kitchen', `One press tells it to the assistant, the Echo and the picked speaker (${Object.keys(sent).join(', ')})`)
  ok(voice?.entity_id === 'tts.house' && voice.language === 'en-GB' && voice.options?.voice === 'Alma', `in the voice that was picked for Assist (${voice?.entity_id}, ${voice?.language}, ${voice?.options?.voice})`)
  ok(await gone('#announce'), 'The window closes by itself')

  // An own message; Home Assistant refuses it first
  await p.evaluate(() => window.__homescape.fakeHome({ refuses: { 'tts.speak': 'The speaker is not reachable' } }))
  await p.click('#dashboard [data-announce]')
  await seen('#announce')
  const kept = (await p.getAttribute('#announce [data-speaker="media_player.bathroom"]', 'aria-pressed')) === 'false'
  await p.fill('#announce-text', 'The cake is in the oven')
  await p.press('#announce-text', 'Enter')
  const said = await seen('#announce [role="alert"]')
  const why = said ? await p.locator('#announce [role="alert"]').innerText() : ''
  await p.evaluate(() => window.__homescape.fakeHome({ refuses: {} }))
  await p.click('#announce-go')
  const closed = await gone('#announce')
  ok(kept && /not reachable/.test(why) && closed, `The picked speakers stay; what Home Assistant refuses is told in its words and can be sent again (${why})`)
  await p.click('#dashboard [data-announce]')
  ok(await seen('#announce [data-message="The cake is in the oven"]'), 'The own message is offered again')
  await p.keyboard.press('Escape')
  ok(await gone('#announce'), 'Escape closes the window')
}

// --- Tablets of other sizes: the card beside the home on an 8 inch one, a sheet on an upright one and on a phone ---
{
  await p.evaluate(() => (window.__homescape.select(null), document.querySelector('button[role="tab"][aria-label="View"]').click()))
  const box = (sel) =>
    p.evaluate((sel) => {
      const r = document.querySelector(sel)?.getBoundingClientRect()
      return r && r.width ? { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) } : null
    }, sel)
  const size = async (width, height) => {
    await p.setViewportSize({ width, height })
    await p.waitForTimeout(900)
  }
  await size(961, 601)
  await select('lamp')
  await until(async () => (await box('#side-panel'))?.left > 500)
  const side = await box('#side-panel')
  const tools = await box('[data-tools]')
  const card = await p.locator('#side-panel h2').innerText()
  ok(side.left > 560 && side.bottom - side.top > 380 && tools?.right <= side.left && card === 'Kitchen light', `On an 8 inch tablet (961 x 601) the card stands beside the home, with the tools next to it (${JSON.stringify(side)})`)
  await p.evaluate(() => window.__homescape.setMode('edit'))
  await until(async () => Boolean(await box('nav[aria-label="Build bar"]')))
  await p.waitForTimeout(500)
  const bar = await box('nav[aria-label="Build bar"]')
  const edit = await box('#side-panel')
  await p.screenshot({ path: 'shots/tablet-small-edit.png' })
  ok(bar.right <= edit.left && edit.bottom - edit.top > 460, `There the build bar leaves the card its whole height (${JSON.stringify(edit)}, the bar up to ${bar.right})`)

  // What is selected stays in view above its low card, the scene makes room for the whole one, and goes back when nothing is selected
  await size(800, 1280)
  const at = () => p.evaluate(() => Math.round(window.__homescape.project(6.5, 1.2, 2).y))
  const above = (card) => until(async () => (await at()) > 64 && (await at()) < ((await box(card))?.top ?? 0), 15000)
  const low = await above('[data-edit-peek]')
  const lowTop = (await box('[data-edit-peek]'))?.top ?? 0
  await p.click('#edit-more')
  const whole = await above('#side-panel [id="sheet-resize"]')
  const high = await at()
  await p.screenshot({ path: 'shots/tablet-upright-edit.png' })
  await select(null)
  const back = await until(async () => (await at()) > high + 120, 15000)
  ok(low && lowTop > 900 && whole && back, `On an upright tablet a low card leaves the home ${lowTop} of 1280 px in Edit, for the whole one the scene makes room (${high} px, then ${await at()})`)

  await p.evaluate(() => window.__homescape.setMode('view'))
  await size(915, 412)
  const phone = await box('#side-panel')
  ok(phone.left < 40 && phone.right > 870, `A phone on its side keeps the sheet at the bottom (${JSON.stringify(phone)})`)
  await size(1280, 800)
}

// --- Android takes the graphics memory away from a page that slept, and gives it back: the home is drawn again by itself ---
{
  await p.evaluate(async () => {
    const c = document.querySelector('canvas')
    const memory = c.getContext('webgl2').getExtension('WEBGL_lose_context')
    c.dataset.before = '1'
    document.body.dataset.ready = ''
    memory.loseContext()
    await new Promise((r) => setTimeout(r, 500))
    memory.restoreContext()
  })
  const again = await until(() => p.evaluate(() => document.body.dataset.ready === '1' && document.querySelectorAll('canvas:not([data-before])').length > 0 && !document.querySelector('canvas[data-before]')), 60000)
  ok(again, 'Its graphics taken away and given back, the home is drawn again by itself')
  const calls = await p.evaluate(async () => {
    const { watchGraphics } = await import('/src/scene/graphicsLoss.ts')
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    const c = document.body.appendChild(document.createElement('canvas'))
    const done = { back: 0, loaded: 0 }
    watchGraphics(c, () => (done.back += 1), 80, () => (done.loaded += 1))
    const say = (type) => c.dispatchEvent(new Event(type))
    say('webglcontextlost')
    await wait(20)
    say('webglcontextrestored')
    await wait(200)
    const soon = { ...done }
    say('webglcontextlost')
    await wait(300)
    const never = { ...done }
    c.remove()
    say('webglcontextlost')
    await wait(200)
    return { soon, never, removed: done }
  })
  const is = (x, back, loaded) => x.back === back && x.loaded === loaded
  ok(is(calls.soon, 1, 0) && is(calls.never, 1, 1) && is(calls.removed, 1, 1), `When they do not come back the page is loaded again; a scene that is taken down loses nothing (${JSON.stringify(calls)})`)
}

ok(errors.length === 0, `No page errors${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`)
console.log(`\n${failures ? `${failures} checks failed` : 'All checks passed'}`)
await b.close()
process.exit(failures ? 1 : 0)
