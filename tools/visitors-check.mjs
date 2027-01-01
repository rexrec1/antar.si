// Who was at the door (user request, December 2026: "when somebody rings, the tablet keeps a picture and shows it in the
// house log, so one sees who was at the door while nobody was home"): the pictures of a ring, where they stand (house log,
// alert, clock, doorbell's card, Dashboard, the live picture, settings), the large picture with its buttons, when a visitor
// counts as met, what is left out, how long they stay, a camera that fails or sleeps, a phone, the sample home. Nothing is
// written to Home Assistant. On a fake live home (dev/fakeLive.ts). Run with the dev server open: `npm run check:visitors`;
// single parts by their name: `node tools/visitors-check.mjs ring seen`
import { chromium } from 'playwright'
import { daytime } from './daytime.mjs'
import { openSettings } from './settings.mjs'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'
const only = process.argv.slice(2)
let failures = 0
const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}
const b = daytime(await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }))
const errors = []

/** What the camera at the door sees: another picture every time it is asked, drawn once. 1600 x 1200, as doorbells have them. */
const pictures = await (async () => {
  const q = await b.newPage()
  const list = await q.evaluate(() =>
    Array.from({ length: 9 }, (_, n) => {
      const c = document.createElement('canvas')
      c.width = 1600
      c.height = 1200
      const g = c.getContext('2d')
      const sky = g.createLinearGradient(0, 0, 0, 1200)
      sky.addColorStop(0, '#a8cdea')
      sky.addColorStop(0.55, '#eef4f4')
      g.fillStyle = sky
      g.fillRect(0, 0, 1600, 1200)
      g.fillStyle = '#7fae63'
      g.fillRect(0, 660, 1600, 540)
      g.fillStyle = '#c9c5bd'
      g.beginPath()
      g.moveTo(560, 1200)
      g.lineTo(740, 660)
      g.lineTo(860, 660)
      g.lineTo(1040, 1200)
      g.fill()
      // Somebody with a parcel, a step farther away each time
      const k = 1 - (n % 3) * 0.16
      const x = 800 + (n % 3) * 90
      g.fillStyle = ['#c0392b', '#2c5f9e', '#3d8b5f'][Math.floor(n / 3)]
      g.beginPath()
      g.roundRect(x - 210 * k, 1200 - 660 * k, 420 * k, 700 * k, 120 * k)
      g.fill()
      g.fillStyle = '#e3b48f'
      g.beginPath()
      g.arc(x, 1200 - 800 * k, 130 * k, 0, 7)
      g.fill()
      g.fillStyle = '#b98b5a'
      g.fillRect(x - 170 * k, 1200 - 420 * k, 340 * k, 230 * k)
      return c.toDataURL('image/jpeg', 0.85).split(',')[1]
    }),
  )
  await q.close()
  return list.map((d) => Buffer.from(d, 'base64'))
})()

const open = async ({ width = 1180, height = 760, touch = false, store = {} } = {}) => {
  const ctx = await b.newContext({ viewport: { width, height }, hasTouch: touch, locale: 'en', acceptDownloads: true })
  await ctx.addInitScript((store) => {
    if (localStorage.getItem('homescape-lang')) return
    for (const [k, v] of Object.entries({ 'homescape-lang': 'en', 'homescape-hint-controls': '1', 'homescape-lite': '1', ...store })) localStorage.setItem(k, v)
  }, store)
  const p = await ctx.newPage()
  p.setDefaultTimeout(12_000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => m.type() === 'error' && !/the server responded with a status of 503/.test(m.text()) && errors.push(m.text().slice(0, 300)))
  // turn: which picture comes next; camera: 'works', 'sleeps' (always the same), 'down'
  p.door = { turn: 0, camera: 'works', asked: 0 }
  await p.route('**/api/camera_proxy/**', async (r) => {
    p.door.asked += 1
    if (p.door.camera === 'down') return r.fulfill({ status: 503, body: 'no picture' })
    await r.fulfill({ contentType: 'image/jpeg', body: pictures[(p.door.camera === 'sleeps' ? 0 : p.door.turn++) % pictures.length] })
  })
  await p.goto(BASE)
  await p.waitForSelector('body[data-ready="1"]', { timeout: 60_000 })
  return p
}
/** A busy computer draws the page slowly: waits for what should be there instead of a fixed time */
const until = async (p, fn, ms = 12_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await p.waitForTimeout(80)) {
    const got = await fn()
    if (got) return got
  }
  return null
}
const shows = (p, sel) => p.locator(sel).first().isVisible()
const seen = (p, sel, ms) => until(p, () => shows(p, sel), ms)
const gone = (p, sel, ms) => until(p, async () => !(await shows(p, sel)), ms)
const text = async (p, sel) => (await p.locator(sel).first().innerText()).replace(/\s+/g, ' ')
const visitors = (p, older) => p.evaluate((o) => window.__homescape.visitors(o), older)
const list = async (p) => (await visitors(p)).list
const shots = (v) => v?.shots.length ?? 0
/** Who stands at the door of the 3D home */
const caller = (p) => p.evaluate(() => window.__homescape.caller())

/** What a rings' store on the device holds */
const stored = (p) =>
  p.evaluate(
    () =>
      new Promise((done) => {
        const r = indexedDB.open('homescape-visitors', 1)
        r.onerror = () => done(null)
        r.onsuccess = () => {
          const q = r.result.transaction('visits').objectStore('visits').getAll()
          q.onsuccess = () => {
            r.result.close()
            done(q.result.map((v) => ({ id: v.id, shots: v.shots.length, seen: v.seen })))
          }
        }
      }),
  )

const live = async (p) => {
  await p.evaluate(async () => {
    const H = window.__homescape
    const e = (entity_id, state, attributes, ago = 3600_000) => ({ entity_id, state, attributes, last_changed: new Date(Date.now() - ago).toISOString(), last_updated: new Date(Date.now() - ago).toISOString() })
    const door = { friendly_name: 'Front door camera', entity_picture: '/api/camera_proxy/camera.front_door?token=x', access_token: 'x', supported_features: 0 }
    const list = [
      e('sun.sun', 'above_horizon', { friendly_name: 'Sun', elevation: 30 }),
      e('camera.front_door', 'idle', door),
      e('event.front_door_ding', new Date(Date.now() - 2 * 3600_000).toISOString(), { friendly_name: 'Doorbell', device_class: 'doorbell', event_type: 'ring' }),
      e('binary_sensor.front_door', 'off', { friendly_name: 'Front door', device_class: 'door' }),
      e('lock.front_door', 'locked', { friendly_name: 'Front door lock' }),
      e('binary_sensor.back_door', 'off', { friendly_name: 'Back door', device_class: 'door' }),
      e('light.hall', 'off', { friendly_name: 'Hall light', supported_color_modes: ['onoff'] }),
    ]
    // The recorder: the rings that came (window.__keeps: whether it writes the bell down), and one in the morning without a picture
    window.__keeps = true
    window.__rings = []
    const midnight = new Date().setHours(0, 0, 0, 0)
    const morning = midnight + 9 * 3600_000
    const answers = {
      'history/history_during_period': (m) => {
        const start = Date.parse(m.start_time)
        const end = Date.parse(m.end_time)
        return Object.fromEntries(
          m.entity_ids.map((id) => {
            const now = list.find((x) => x.entity_id === id)
            const first = { s: id.startsWith('event.') ? new Date(midnight - 9e7).toISOString() : (now?.state ?? 'off'), lu: start / 1000, a: {} }
            const rings = id === 'event.front_door_ding' && window.__keeps ? [morning, ...window.__rings].filter((t) => t >= start && t < end) : []
            return [id, [first, ...rings.map((t) => ({ s: new Date(t).toISOString(), lu: t / 1000, a: { event_type: 'ring' } }))]]
          }),
        )
      },
      'recorder/statistics_during_period': () => ({}),
    }
    await H.fakeHome({ entities: Object.fromEntries(list.map((x) => [x.entity_id, x])), devices: { 'camera.front_door': 'd1', 'event.front_door_ding': 'd1', 'binary_sensor.vto_button_pressed': 'd1' }, answers, camera: { types: [], webrtc: false } })
    await H.fakeLive([])
    H.getState().layout.setLayout({
      version: 1,
      levels: [
        {
          id: 'l0',
          name: '',
          rooms: [
            { id: 'hall', name: 'Hall', x: 0, z: 0, w: 5, d: 4, floor: 'parquet' },
            { id: 'yard', name: 'Yard', x: 0, z: 4, w: 5, d: 4, floor: 'grass', type: 'garden' },
          ],
          items: [
            { id: 'bell', kind: 'doorbell', x: 2.2, z: 4.1, rot: 0, entityId: 'camera.front_door', extras: ['event.front_door_ding'] },
            { id: 'chime', kind: 'chime', x: 3.4, z: 0.1, rot: 0, entityId: 'event.front_door_ding' },
            { id: 'door', kind: 'door', x: 1.2, z: 3.79, rot: Math.PI, entityId: 'lock.front_door', extras: ['binary_sensor.front_door'] },
            // To the back of the house, for nobody who rings
            { id: 'back', kind: 'door', x: 4, z: 0.21, rot: 0, entityId: 'binary_sensor.back_door' },
            { id: 'lamp', kind: 'pendant', x: 2.5, z: 2, rot: 0, entityId: 'light.hall' },
          ],
        },
      ],
    })
    H.setMode('view')
  })
  await p.waitForTimeout(600)
}
/** Somebody presses the button at the door */
const ring = (p) =>
  p.evaluate(() => {
    const t = Date.now()
    window.__rings.push(t)
    window.__homescape.fakeEntity({ entity_id: 'event.front_door_ding', state: new Date(t).toISOString(), attributes: { friendly_name: 'Doorbell', device_class: 'doorbell', event_type: 'ring' }, last_changed: new Date(t).toISOString() })
    return t
  })
const becomes = (p, id, state, attributes) => p.evaluate(({ id, state, attributes }) => window.__homescape.fakeEntity({ entity_id: id, state, attributes, last_changed: new Date().toISOString() }), { id, state, attributes })
const contact = (p, state) => becomes(p, 'binary_sensor.front_door', state, { friendly_name: 'Front door', device_class: 'door' })
const calls = (p) => p.evaluate(async () => (await window.__homescape.fakeLiveCalls()).length)
/** As if the visitors had come so many minutes ago: whoever rang is only missed after a while */
const later = (p, minutes) => visitors(p, minutes * 60_000)
/** Closes the live picture that a ring opens, without touching it */
const unseen = (p) => p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))

const parts = {
  /* ---------- a ring, its pictures, the large picture ---------- */
  async ring() {
    const p = await open()
    await live(p)
    ok((await list(p)).length === 0 && p.door.asked === 0, 'Before anybody rings nothing is kept, and the camera is left alone')
    const at = await ring(p)
    ok(await seen(p, '#camera-ring'), 'Somebody rings: the live picture opens by itself, as before')
    const first = await until(p, async () => (await list(p))[0])
    ok(first && first.at === at && first.bell === 'event.front_door_ding' && first.camera === 'camera.front_door' && !first.seen, `and a picture of who is there is kept right away (${JSON.stringify(first && { bell: first.bell, camera: first.camera, seen: first.seen })})`)
    const all = await until(p, async () => (shots((await list(p))[0]) === 3 ? (await list(p))[0] : null), 20_000)
    const gaps = all?.shots.map((s) => Math.round((s.at - at) / 1000))
    ok(all && gaps[0] <= 1 && gaps[1] >= 3 && gaps[2] >= 8, `More follow while they wait and when they go (after ${gaps} s)`)
    ok(all?.shots.every((s) => s.type === 'image/jpeg' && s.size > 5000 && s.size < 600_000) && all.thumb < 60_000, `They are small enough to keep many (${all?.shots.map((s) => Math.round(s.size / 1024))} KB)`)
    const kept = await until(p, async () => ((await stored(p))?.[0]?.shots === 3 ? stored(p) : null))
    ok(kept?.length === 1, `and lie in the storage of this device (${JSON.stringify(kept)})`)
    ok((await calls(p)) === 0, 'Home Assistant was only asked for the picture: no service was called')
    const who = await until(p, async () => ((await caller(p)).there ? caller(p) : null), 15_000)
    const turned = who && Math.cos(who.rot - Math.atan2(2.2 - who.x, 4.1 - who.z))
    ok(who && who.z > 4.5 && who.z < 5.4 && Math.abs(who.x - 2.2) < 0.6 && turned > 0.95, `In the 3D home somebody stands at the bell, outside and facing it (${JSON.stringify(who && [who.x.toFixed(2), who.z.toFixed(2)])})`)

    await unseen(p)
    await gone(p, '#camera-viewer')
    await p.click('#log-toggle')
    ok(await seen(p, '#log-panel [data-visitor]'), 'The line of the ring in the house log shows who it was')
    const rows = await p.evaluate(() => [...document.querySelectorAll('[data-log-entry="visits"]')].map((x) => [x.innerText.replace(/\s+/g, ' '), Boolean(x.parentElement.querySelector('[data-visitor]'))]))
    ok(rows.length === 2 && rows[0][1] && !rows[1][1] && /Someone rang/.test(rows[0][0]), `a ring without a picture stays as it was (${JSON.stringify(rows)})`)
    await p.screenshot({ path: 'shots/visitors-log.png' })
    await p.click('#log-panel [data-visitor]')
    ok(await seen(p, '#visitor-viewer'), 'A press on the picture opens it large')
    const shown = () => p.evaluate(() => ({ n: document.querySelector('[data-visitor-picture]')?.dataset.visitorPicture, w: document.querySelector('[data-visitor-picture]')?.naturalWidth, h: document.querySelector('[data-visitor-picture]')?.naturalHeight, at: Number(document.querySelector('[data-visitor-when]')?.dataset.visitorWhen) }))
    const big = await until(p, async () => ((await shown()).w ? shown() : null))
    ok(big?.n === '0' && big.w === 1280 && big.h === 960 && big.at === at, `with the picture of the ring in its own shape (${JSON.stringify(big)})`)
    ok(/Front door camera/.test(await text(p, '[data-visitor-when]')), `the door and the time: "${await text(p, '[data-visitor-when]')}"`)
    await p.screenshot({ path: 'shots/visitors-large.png' })
    await p.click('#visitor-next')
    const two = await shown()
    await p.click('[data-visitor-shot="2"]')
    const three = await shown()
    ok(two.n === '1' && three.n === '2' && !(await shows(p, '#visitor-next')) && (await shows(p, '#visitor-prev')), 'The arrows and the times go through the pictures of a ring')
    const [file] = await Promise.all([p.waitForEvent('download'), p.click('#visitor-save')])
    ok(/^Front-door-camera-\d{4}-.*\.jpg$/.test(file.suggestedFilename()), `A picture can be saved (${file.suggestedFilename()})`)
    await p.keyboard.press('Escape')
    ok((await gone(p, '#visitor-viewer')) && (await shows(p, '#log-panel')), 'Escape closes only the picture, the log stays')

    // While the day is played the picture shows at the door
    await p.click('#log-panel [data-log-entry="visits"]')
    ok(await seen(p, '[data-log-tag] img'), 'A press on the line goes there, and the tag at the door shows the picture')
    const again = await until(p, async () => ((await caller(p)).there ? caller(p) : null), 15_000)
    ok(again && again.look === who?.look, 'and whoever rang stands there again, the same person')
    await p.screenshot({ path: 'shots/visitors-tag.png' })
    await p.evaluate(() => window.__homescape.houseLog('close'))

    // Another ring, one that Home Assistant does not write down
    await p.evaluate(() => (window.__keeps = false))
    await later(p, 30)
    await ring(p)
    await until(p, async () => (await list(p)).length === 2)
    const waits = await until(p, async () => ((await caller(p)).there ? caller(p) : null), 15_000)
    await p.evaluate(() => window.__homescape.caller(true))
    const off = await until(p, async () => ((await caller(p)).z > waits.z + 2 ? caller(p) : null), 20_000)
    ok(waits && off?.leaving, `Nobody opens: they turn around and walk off (${waits?.z.toFixed(1)} m to ${off?.z.toFixed(1)} m)`)
    await unseen(p)
    await p.click('#log-toggle')
    ok(await until(p, async () => (await p.locator('#log-panel [data-visitor]').count()) === 2), 'A ring that Home Assistant did not keep stands in the log too')
    await p.evaluate(() => window.__homescape.houseLog('close'))

    // The live picture leads to them
    await p.click('#kpi-cameras')
    await p.click('#camera-visitors')
    ok((await seen(p, '#visitor-viewer')) && !(await shows(p, '#camera-viewer')), 'The live picture of the door has a button to who rang')
    ok((await p.locator('#visitor-viewer [data-visitor]').count()) === 2, 'Below the picture stand all who rang')
    await p.locator('#visitor-viewer [data-visitor]').nth(1).click()
    ok((await shown()).at !== (await list(p))[0].at, 'a press shows another one')
    await p.click('#visitor-live')
    ok((await seen(p, '#camera-viewer')) && !(await shows(p, '#visitor-viewer')), '"Live picture" goes back to the camera')
    await p.click('#camera-close')

    // Deleting, with a second press
    await p.evaluate(() => window.__homescape.houseLog('close'))
    await p.click('#log-toggle')
    await p.locator('#log-panel [data-visitor]').first().click()
    await p.click('#visitor-delete')
    ok((await list(p)).length === 2 && (await seen(p, '#visitor-delete-yes')), 'Deleting asks first')
    await p.click('#visitor-delete-yes')
    ok((await until(p, async () => (await list(p)).length === 1)) && (await until(p, async () => (await stored(p)).length === 1)), 'then the visitor is gone, from the storage too')
    await p.context().close()
  },

  /* ---------- who was missed ---------- */
  async seen() {
    const p = await open()
    await live(p)
    await ring(p)
    await until(p, async () => (await list(p)).length === 1)
    await unseen(p)
    ok(!(await shows(p, '#kpi-attention')), 'Right after the ring there is no alert: somebody may be at the door')
    await later(p, 4)
    ok((await seen(p, '#kpi-attention')) && /Someone rang/.test(await text(p, '#kpi-attention')), 'Nobody went to the door: the home says that someone rang')
    ok((await p.locator('#kpi-attention img').count()) === 1, 'with the picture in the chip')
    await p.click('#kpi-attention')
    ok(/Someone rang.*(min ago|just now)/.test(await text(p, '[data-alert^="visitor:"]')), `and when: "${await text(p, '[data-alert^="visitor:"]')}"`)
    await p.screenshot({ path: 'shots/visitors-alert.png' })
    await p.locator('[data-alert^="visitor:"] button').first().click()
    ok(await seen(p, '#visitor-viewer'), 'A press on the line opens the picture')
    await p.click('#visitor-close')
    ok((await gone(p, '#kpi-attention')) && (await until(p, async () => (await stored(p))[0].seen)), 'Whoever has looked at it is not told again')

    await ring(p)
    await until(p, async () => (await list(p)).length === 2)
    await unseen(p)
    await later(p, 30)
    await ring(p)
    await until(p, async () => (await list(p)).length === 3)
    await unseen(p)
    await later(p, 5)
    await seen(p, '#kpi-attention')
    await p.click('#kpi-attention')
    ok(/Someone rang 2 times/.test(await text(p, '[data-alert^="visitor:"]')), `Several are one line (${await text(p, '[data-alert^="visitor:"]')})`)
    await p.click('[data-visitors-seen]')
    ok((await gone(p, '[data-alert^="visitor:"]')) && (await list(p)).every((v) => v.seen), '"Seen" ends it for all of them')
    await p.keyboard.press('Escape')

    // Met: the door was opened
    await ring(p)
    await until(p, async () => (await list(p)).length === 4)
    await unseen(p)
    const there = await until(p, async () => ((await caller(p)).there ? caller(p) : null), 15_000)
    await becomes(p, 'binary_sensor.back_door', 'on', { friendly_name: 'Back door', device_class: 'door' })
    await p.waitForTimeout(600)
    ok(!(await list(p))[0].seen && (await caller(p)).there, 'Somebody goes out at the back of the house: whoever rang still waits at the front')
    await contact(p, 'on')
    ok(await until(p, async () => (await list(p))[0].seen), 'The door opens after the ring: whoever rang was met')
    const inside = await until(p, async () => (!(await caller(p)).there ? caller(p) : null))
    ok(there && inside && Math.hypot(inside.x - there.x, inside.z - there.z) < 0.2, 'whoever stood at the door of the 3D home goes in')
    await contact(p, 'off')
    await later(p, 30)
    // Met: the lock
    await ring(p)
    await until(p, async () => (await list(p)).length === 5)
    await becomes(p, 'lock.front_door', 'unlocked', { friendly_name: 'Front door lock' })
    ok(await until(p, async () => (await list(p))[0].seen), 'or its lock')
    await becomes(p, 'lock.front_door', 'locked', { friendly_name: 'Front door lock' })
    await unseen(p)
    await later(p, 30)
    // Met: a touch of the live picture
    await ring(p)
    await seen(p, '#camera-ring')
    await p.mouse.click(600, 300)
    ok(await until(p, async () => (await list(p)).length === 6 && (await list(p))[0].seen), 'Somebody touched the live picture: they have seen it')
    await unseen(p)
    await later(p, 5)
    await p.waitForTimeout(400)
    ok(!(await shows(p, '#kpi-attention')), 'None of these is told again')

    // The card of the chime, the Dashboard
    await p.evaluate(() => window.__homescape.select({ type: 'item', id: 'chime' }))
    ok((await seen(p, '[data-visitors]')) && (await p.locator('[data-visitors] [data-visitor]').count()) === 6, 'The card of the chime shows who rang')
    await p.screenshot({ path: 'shots/visitors-card.png' })
    await p.evaluate(() => window.__homescape.select(null))
    await p.click('header button:has-text("Dashboard")')
    ok(await seen(p, '[data-card="side:cameras"] [data-visitors], [data-visitors]'), 'and the Dashboard below the cameras')
    await p.context().close()
  },

  /* ---------- doorbells that do not say "doorbell" ---------- */
  async words() {
    const p = await open()
    await live(p)
    /** Whether somebody is at the door when this turns on (becomes `to`) */
    const press = async (id, friendly_name, more = {}, [from, to] = ['off', 'on'], ms = 4000) => {
      const before = (await list(p)).length
      await becomes(p, id, from, { friendly_name, ...more })
      await p.waitForTimeout(250)
      await becomes(p, id, to, { friendly_name, ...more })
      const v = await until(p, async () => ((await list(p)).length > before ? (await list(p))[0] : null), ms)
      await becomes(p, id, from, { friendly_name, ...more })
      await unseen(p)
      // The next one is another visitor
      await later(p, 30)
      return v?.bell === id
    }
    ok(await press('binary_sensor.entrance_visitor', 'Entrance Visitor'), 'The visitor of a Reolink doorbell rings')
    ok(await press('binary_sensor.vhod_obiskovalec', 'Vhod Obiskovalec'), 'in the language of the home too')
    ok(await press('binary_sensor.porch_ding', 'Porch Ding', { device_class: 'occupancy' }), 'The ding of August and Yale rings, though its class says that somebody is there')
    ok(await press('binary_sensor.vto_button_pressed', 'VTO Button Pressed', { device_class: 'sound' }), 'So does the button of a door station that is one device with its camera')
    ok(!(await press('binary_sensor.wall_button_pressed', 'Wall Button Pressed', {}, ['off', 'on'], 1500)), 'A button on the wall does not')
    ok(!(await press('binary_sensor.entrance_person', 'Entrance Person', { device_class: 'occupancy' }, ['off', 'on'], 1500)), 'nor somebody who walks by')
    ok(!(await press('sensor.phone_state', 'Phone state', {}, ['idle', 'ringing'], 1500)), 'A phone that rings is no visitor')
    await p.evaluate(() => window.__homescape.getState().layout.bind('chime', 'sensor.station_call_state'))
    ok(await press('sensor.station_call_state', 'Station Call state', {}, ['idle', 'ringing']), 'The call state of a door station rings where it is bound to the chime')
    await p.context().close()
  },

  /* ---------- what is kept, and how long ---------- */
  async store() {
    const p = await open()
    await live(p)
    // The bell is pressed twice, and heard once more by the page that opens again
    await ring(p)
    await p.waitForTimeout(500)
    await ring(p)
    await until(p, async () => (await list(p)).length >= 1)
    await p.waitForTimeout(1200)
    ok((await list(p)).length === 1, 'The bell pressed twice is one visitor')
    await unseen(p)
    await until(p, async () => shots((await list(p))[0]) === 3, 20_000)
    await later(p, 60)

    // A camera that sleeps hands out the same picture
    p.door.camera = 'sleeps'
    const asked = p.door.asked
    await ring(p)
    await until(p, async () => (await list(p)).length === 2)
    await unseen(p)
    await until(p, () => p.door.asked - asked >= 3, 20_000)
    await p.waitForTimeout(600)
    ok(shots((await list(p))[0]) === 1, 'A camera that always gives the same picture: it is kept once')
    await later(p, 60)
    // One that answers late
    p.door.camera = 'down'
    await ring(p)
    await p.waitForTimeout(1500)
    ok((await list(p)).length === 2, 'A camera that does not answer: nothing empty is kept')
    p.door.camera = 'works'
    ok(await until(p, async () => (await list(p)).length === 3, 15_000), 'when it answers a few seconds later, that picture is kept')
    await unseen(p)
    await later(p, 60)

    // Without the live picture that opens by itself
    await openSettings(p, 'sound')
    await p.click('#settings-doorbell')
    await p.click('#settings-close')
    await ring(p)
    ok((await until(p, async () => (await list(p)).length === 4)) && !(await shows(p, '#camera-viewer')), 'With "Show who is at the door" off nothing opens, the pictures are kept all the same')
    await later(p, 60)
    await openSettings(p, 'sound')
    ok((await seen(p, '#settings-visitors')) && /ten days/.test(await text(p, '#settings')), 'The settings say what is kept and for how long')
    await p.screenshot({ path: 'shots/visitors-settings.png' })
    await p.click('#settings-visitors')
    await p.click('#settings-close')
    // The last one's pictures are still to come
    await until(p, async () => shots((await list(p))[0]) === 3, 20_000)
    const before = p.door.asked
    await ring(p)
    await p.waitForTimeout(1500)
    ok((await list(p)).length === 4 && p.door.asked === before, 'Switched off, nobody is kept and the camera is not asked')

    // The page opens again
    await p.reload()
    await p.waitForSelector('body[data-ready="1"]', { timeout: 60_000 })
    await live(p)
    ok(await until(p, async () => (await list(p)).length === 4), 'After a reload they are all there')
    await p.evaluate(() => window.__homescape.demo())
    await p.waitForTimeout(400)
    ok(!(await p.locator('[data-visitor]').count()) && !(await shows(p, '#kpi-attention img')), 'In the demo nobody of them shows')
    await live(p)

    // Nine days later, and eleven
    await later(p, 9 * 24 * 60)
    ok((await list(p)).length === 4 && !(await shows(p, '#kpi-attention')), 'Nine days later they can still be looked at, without an alert')
    await later(p, 2 * 24 * 60)
    ok((await list(p)).length === 0 && (await until(p, async () => (await stored(p)).length === 0)), 'After ten days they are deleted by themselves')

    // All at once
    await openSettings(p, 'sound')
    await p.click('#settings-visitors')
    await p.click('#settings-close')
    await ring(p)
    await until(p, async () => (await list(p)).length === 1)
    await openSettings(p, 'sound')
    await p.click('#settings-visitors-delete')
    await p.click('#settings-visitors-delete')
    ok((await until(p, async () => (await list(p)).length === 0)) && (await until(p, async () => (await stored(p)).length === 0)) && !(await shows(p, '#settings-visitors-delete')), 'The settings delete all of them, with a second press')
    await p.waitForTimeout(9000)
    ok((await list(p)).length === 0, 'and the pictures that were still to come do not bring the visitor back')
    await p.context().close()
  },

  /* ---------- the wall tablet, a phone ---------- */
  async tablet() {
    const p = await open({ store: { 'homescape-tablet': JSON.stringify({ awake: true, saver: 5, goHome: 2, look: 'clock', dim: false }) } })
    await live(p)
    await p.evaluate(() => window.__homescape.idle(6))
    await seen(p, '#saver')
    await ring(p)
    ok((await gone(p, '#saver')) && (await seen(p, '#camera-ring')), 'The clock of a wall tablet makes way for the live picture')
    await until(p, async () => (await list(p)).length === 1)
    await unseen(p)
    await later(p, 4)
    await p.evaluate(() => window.__homescape.idle(6))
    ok((await seen(p, '#saver')) && (await until(p, async () => /Someone rang/.test(await text(p, '#saver')))), 'Later the clock says that someone rang')
    ok((await p.locator('#saver img').count()) >= 1, 'and shows who it was')
    await p.screenshot({ path: 'shots/visitors-clock.png' })
    await p.context().close()

    const q = await open({ width: 390, height: 844, touch: true })
    await live(q)
    await ring(q)
    await until(q, async () => shots((await list(q))[0]) === 3, 20_000)
    await unseen(q)
    await later(q, 4)
    await q.tap('#kpi-attention')
    await q.locator('[data-alert^="visitor:"] button').first().tap()
    await seen(q, '#visitor-viewer')
    await q.waitForTimeout(400)
    const fits = await q.evaluate(() => {
      const box = document.getElementById('visitor-viewer').getBoundingClientRect()
      const small = [...document.querySelectorAll('#visitor-viewer button')].filter((x) => !x.matches('.reach')).map((x) => [x.id || x.title, x.getBoundingClientRect()]).filter(([, r]) => r.height < 44 || r.left < 0 || r.right > innerWidth + 0.5)
      return { in: box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight, small: small.map(([n]) => n), wide: document.documentElement.scrollWidth <= innerWidth }
    })
    ok(fits.in && fits.wide && !fits.small.length, `On a phone the window fits and its buttons are finger sized (${JSON.stringify(fits)})`)
    await q.screenshot({ path: 'shots/visitors-phone.png' })
    await q.context().close()
  },

  /* ---------- the sample home ---------- */
  async sample() {
    const p = await open()
    p.setDefaultTimeout(60_000)
    await p.evaluate(() => window.__homescape.loadDemo('american'))
    await p.waitForTimeout(1500)
    // The demo opens a door every now and then: at the front somebody would have met them before the picture is taken
    await p.evaluate(() => {
      const H = window.__homescape
      for (const id of ['binary_sensor.us_front_door', 'binary_sensor.us_front_gate']) H.setEntity({ ...H.entity(id), state: 'unavailable' })
    })
    await p.evaluate(() => window.__homescape.setEntity({ entity_id: 'event.us_doorbell_press', state: new Date().toISOString(), attributes: { friendly_name: 'Doorbell Press', event_type: 'ring', event_types: ['ring'] } }))
    const v = await until(p, async () => (await list(p))[0], 40_000)
    ok(v?.demo && v.shots[0].size > 10_000, `In the sample home the picture is the 3D home from the door (${v ? Math.round(v.shots[0].size / 1024) : 0} KB)`)
    ok((await caller(p)).there, 'taken when whoever rang stands there')
    ok(p.door.asked === 0 && !(await stored(p)).length, 'no camera is asked and nothing is stored')
    // Their picture in the tag at the door is large: no name of the family looks out from behind it
    await p.keyboard.press('Escape')
    await p.click('#log-toggle')
    await p.click('#log-panel [data-log-entry="visits"]')
    await seen(p, '[data-log-tag] img')
    await p.waitForTimeout(1500)
    const names = await p.evaluate(async () => {
      const box = document.querySelector('[data-log-tag]').getBoundingClientRect()
      // Shares of the height of the screen, from its center
      return (await window.__homescape.nameTags()).map((n) => {
        const [x, low, w, h] = [innerWidth / 2 + n.x * innerHeight, innerHeight / 2 - n.y * innerHeight, n.w * innerHeight, n.h * innerHeight]
        return Math.min(x + w / 2, box.right) - Math.max(x - w / 2, box.left) > 1 && Math.min(low, box.bottom) - Math.max(low - h, box.top) > 1
      })
    })
    ok(!names.some(Boolean), `The tag at the door lies over none of the names (${names.length} in the picture)`)
    await p.context().close()
  },
}

for (const [name, run] of Object.entries(parts)) {
  if (only.length && !only.includes(name)) continue
  try {
    await run()
  } catch (e) {
    ok(false, `${name}: ${String(e.message ?? e).split('\n')[0]}`)
  }
}
const serious = [...new Set(errors)].filter((e) => !/Failed to load resource|WebGL|GPU stall/.test(e))
ok(!serious.length, `No errors in the console${serious.length ? `: ${serious.slice(0, 3).join(' | ')}` : ''}`)
await b.close()
console.log(failures ? `\n${failures} failed` : '\nAll passed')
process.exit(failures ? 1 : 0)
