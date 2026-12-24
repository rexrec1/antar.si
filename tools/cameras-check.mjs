// Live cameras regression test (user request, 21 Dec 2026: "a click on a camera shows the live camera"): the click in the
// 3D home, WebRTC video, moving on to the next kind of stream when one fails, single pictures, the small window, the grid,
// switches and the lock next to the picture, the doorbell that opens by itself, cameras without a connection (the 3D home
// from where they hang). Works on a small plan with a fake Home Assistant (dev/fakeLive.ts); nothing real is contacted.
// `npm run dev` must be running first. Run: npm run check:cameras
import { chromium } from 'playwright'
import { roofOff } from './roof-off.mjs'
import { mkdirSync } from 'node:fs'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'
mkdirSync('shots', { recursive: true })
let failures = 0
const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}
const b = roofOff(await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] }))
const ctx = await b.newContext({ viewport: { width: 1100, height: 700 }, locale: 'en-US' })
await ctx.addInitScript(() => {
  localStorage.setItem('homescape-hint-controls', '1')
  localStorage.setItem('homescape-lite', '1')
})
const p = await ctx.newPage()
const errors = []
p.on('pageerror', (e) => errors.push(e.message))

// A 32 x 18 gray picture for the camera's still address; counts how often it is asked for
const pixel = await (async () => {
  const q = await ctx.newPage()
  const d = await q.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 32
    c.height = 18
    c.getContext('2d').fillStyle = '#789'
    c.getContext('2d').fillRect(0, 0, 32, 18)
    return c.toDataURL('image/png').split(',')[1]
  })
  await q.close()
  return Buffer.from(d, 'base64')
})()
const asked = { still: 0, mjpeg: 0 }
await p.route('**/api/camera_proxy/**', (r) => (asked.still++, r.fulfill({ contentType: 'image/png', body: pixel })))
await p.route('**/api/camera_proxy_stream/**', (r) => (asked.mjpeg++, r.fulfill({ contentType: 'image/png', body: pixel })))

await p.goto(BASE)
await p.waitForSelector('body[data-ready="1"]')

const cam = (id, name, extra = {}, state = 'idle') => ({ entity_id: id, state, attributes: { friendly_name: name, entity_picture: `/api/camera_proxy/${id}?token=x`, access_token: 'x', supported_features: 2, ...extra } })
const HOME = {
  'camera.yard': cam('camera.yard', 'Yard camera'),
  'camera.hall': cam('camera.hall', 'Hall camera'),
  'camera.front_door': cam('camera.front_door', 'Front door camera'),
  'camera.gone': cam('camera.gone', 'Shed camera', {}, 'unavailable'),
  'light.yard_spot': { entity_id: 'light.yard_spot', state: 'off', attributes: { friendly_name: 'Yard spotlight' } },
  // In a home set up in another language ids and names are in it: the key of the integration tells which button it is
  'button.yard_levo': { entity_id: 'button.yard_levo', state: 'unknown', attributes: { friendly_name: 'Dvorišče Levo' } },
  'button.yard_ptz_stop': { entity_id: 'button.yard_ptz_stop', state: 'unknown', attributes: { friendly_name: 'Pan stop' } },
  'lock.front': { entity_id: 'lock.front', state: 'locked', attributes: { friendly_name: 'Front lock' } },
  'binary_sensor.vhod_oseba': { entity_id: 'binary_sensor.vhod_oseba', state: 'off', attributes: { friendly_name: 'Vhod Oseba' } },
  'event.front_door_ding': { entity_id: 'event.front_door_ding', state: new Date(Date.now() - 6e5).toISOString(), attributes: { friendly_name: 'Doorbell', device_class: 'doorbell' } },
}
await p.evaluate(async (entities) => {
  const H = window.__homescape
  await H.fakeHome({ entities, devices: { 'camera.yard': 'd1', 'light.yard_spot': 'd1', 'button.yard_levo': 'd1', 'button.yard_ptz_stop': 'd1', 'camera.front_door': 'd2', 'binary_sensor.vhod_oseba': 'd2', 'event.front_door_ding': 'd2' }, words: { 'button.yard_levo': 'reolink.ptz_left' } })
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
          { id: 'c-yard', kind: 'camera', x: 3.8, z: 4.2, rot: 0, entityId: 'camera.yard' },
          { id: 'c-hall', kind: 'camera', x: 2.5, z: 0.19, rot: 0, entityId: 'camera.hall' },
          { id: 'bell', kind: 'doorbell', x: 2.2, z: 4.1, rot: 0, entityId: 'camera.front_door', extras: ['binary_sensor.vhod_oseba'] },
          { id: 'door', kind: 'door', x: 1.2, z: 3.79, rot: Math.PI, entityId: 'lock.front' },
          { id: 'c-new', kind: 'camera', x: 4.2, z: 0.19, rot: 0 },
        ],
      },
    ],
  })
  H.setMode('view')
}, HOME)
await p.waitForTimeout(1200)

const view = () => p.evaluate(() => ({ large: document.getElementById('camera-viewer')?.getAttribute('aria-label') ?? null, mini: Boolean(document.getElementById('camera-mini')), grid: Boolean(document.getElementById('camera-grid')), status: document.querySelector('[data-live-status]')?.getAttribute('data-live-status') ?? null }))
const status = (s, timeout = 9000) => p.waitForSelector(`[data-live-status="${s}"]`, { timeout }).then(() => true, () => false)
const press = (sel) => p.evaluate((q) => document.querySelector(q)?.click(), sel)
/** Until the view stands still: on a busy computer its flight to the home takes longer than any fixed wait */
const calm = () =>
  p.evaluate(async () => {
    const at = () => JSON.stringify(window.__homescape.camera())
    for (let i = 0, last = at(); i < 60; i++) {
      await new Promise((r) => setTimeout(r, 200))
      const now = at()
      if (now === last) return
      last = now
    }
  })
const clickItem = async (id, y) => {
  await calm()
  const at = await p.evaluate(([id, y]) => {
    const it = window.__homescape.getState().layout.layout.levels[0].items.find((i) => i.id === id)
    return window.__homescape.project(it.x, y, it.z)
  }, [id, y])
  await p.mouse.move(at.x, at.y)
  await p.mouse.click(at.x, at.y)
  await p.waitForSelector('#camera-viewer', { timeout: 4000 }).catch(() => {})
}

// --- The click in the 3D home opens the live video ---
await clickItem('c-yard', 2.25)
let v = await view()
ok(v.large === 'Yard camera', `A click on a camera in the 3D home opens its picture large (${v.large})`)
ok(await status('live'), 'The WebRTC video plays')
const video = await p.evaluate(() => {
  const el = document.querySelector('video[data-live-video="webrtc"]')
  return el ? { w: el.videoWidth, paused: el.paused, muted: el.muted } : null
})
ok(video && video.w > 0 && !video.paused && video.muted, `The video element has a moving, muted picture (${JSON.stringify(video)})`)
await p.screenshot({ path: 'shots/cameras-live.png' })

// --- Its spotlight and the pan button next to the picture ---
const lamp = (await p.locator('[data-camera-switch="light.yard_spot"]').innerText()).split('\n')[0]
await press('[data-camera-switch="light.yard_spot"]')
// Pressed, then the finger slides off the button before it is lifted: the camera has to stop all the same
const pad = await p.locator('[data-ptz="left"]').boundingBox()
await p.mouse.move(pad.x + pad.width / 2, pad.y + pad.height / 2)
await p.mouse.down()
await p.waitForTimeout(150)
await p.mouse.move(pad.x - 120, pad.y - 60, { steps: 3 })
await p.mouse.up()
await p.waitForTimeout(200)
let calls = await p.evaluate(() => window.__homescape.fakeLiveCalls())
const turned = calls.filter((c) => c.service === 'press').map((c) => String(c.data.entity_id).split('_').at(-1))
ok(calls.some((c) => c.domain === 'light' && c.data.entity_id === 'light.yard_spot') && turned.join() === 'levo,stop' && lamp === 'Spotlight', `The camera's own light ("${lamp}") works from the window; it turns while its button is held and stops wherever the finger is lifted (${turned.join(', ')})`)

// --- Small window: the same video goes on; the home can be used; a tap makes it large again ---
await p.evaluate(() => (document.querySelector('video').dataset.same = '1'))
await press('#camera-to-mini')
await p.waitForTimeout(300)
v = await view()
const same = await p.evaluate(() => document.querySelector('#camera-mini video')?.dataset.same === '1')
ok(v.mini && !v.large && same, 'The small floating window keeps the same video running')
const m0 = await p.locator('#camera-mini').boundingBox()
await p.mouse.move(m0.x + 100, m0.y + 90)
await p.mouse.down()
await p.mouse.move(m0.x + 300, m0.y - 60, { steps: 5 })
await p.mouse.up()
const m1 = await p.locator('#camera-mini').boundingBox()
ok(Math.abs(m1.x - m0.x - 200) < 12 && Math.abs(m1.y - m0.y + 150) < 12 && (await view()).mini, `It can be dragged away (${Math.round(m1.x - m0.x)}, ${Math.round(m1.y - m0.y)} px)`)
await p.mouse.click(m1.x + 100, m1.y + 90)
await p.waitForTimeout(250)
ok((await view()).large === 'Yard camera', 'A tap on the small window makes it large again')

// --- Next camera with the arrow key, Esc closes ---
await p.keyboard.press('ArrowRight')
await p.waitForTimeout(250)
const next = (await view()).large
await p.keyboard.press('Escape')
await p.waitForTimeout(250)
ok(next && next !== 'Yard camera' && !(await view()).large, `The arrow key goes to the next camera (${next}), Esc closes the window`)

// --- A stream that does not work: the next kind takes over ---
await p.evaluate(() => window.__homescape.fakeHome({ camera: { types: ['web_rtc', 'hls'], webrtc: false } }))
await clickItem('c-hall', 2.25)
ok((await view()).large === 'Hall camera' && (await status('live', 12000)) && (await p.evaluate(() => Boolean(document.querySelector('img[data-live-video="mjpeg"]')))) && asked.mjpeg > 0, `WebRTC and HLS fail: the picture stream takes over (${asked.mjpeg} requests)`)

// --- Home Assistant was away for a while: the video starts over with the best kind ---
await p.evaluate(async () => {
  const H = window.__homescape
  await H.fakeHome({ camera: { types: ['web_rtc'], webrtc: true } })
  await H.fakeStatus('lost')
})
await p.waitForTimeout(600)
const frozen = await p.evaluate(() => Boolean(document.querySelector('img[data-live-video="mjpeg"]')))
await p.evaluate(() => window.__homescape.fakeStatus('ready'))
const again = await p.waitForSelector('video[data-live-video="webrtc"]', { timeout: 6000 }).then(() => true, () => false)
ok(frozen && again && (await status('live', 12000)), 'When Home Assistant comes back, the live video starts again by itself')
await p.keyboard.press('Escape')

// --- Doorbell: someone rings, the picture opens by itself with the lock next to it ---
await p.evaluate(() => window.__homescape.fakeHome({ camera: { types: ['web_rtc'], webrtc: true } }))
ok(!(await view()).large, 'Nothing opens before someone rings')
await p.evaluate(() => window.__homescape.fakeEntity({ entity_id: 'binary_sensor.vhod_oseba', state: 'on', attributes: { friendly_name: 'Vhod Oseba' } }))
await p.waitForTimeout(700)
ok(!(await view()).large, 'nor when the doorbell only sees a person, whatever its sensor is called')
await p.evaluate(() => window.__homescape.fakeEntity({ entity_id: 'event.front_door_ding', state: new Date().toISOString(), attributes: { friendly_name: 'Doorbell', device_class: 'doorbell' } }))
await p.waitForSelector('#camera-ring', { timeout: 4000 }).catch(() => {})
v = await view()
ok(v.large === 'Front door camera' && (await p.isVisible('#camera-ring')), `Someone rings: the doorbell's camera opens by itself (${v.large})`)
await p.screenshot({ path: 'shots/cameras-ring.png' })
const lock = '[data-camera-switch="lock.front"]'
const locks = async () => (await p.evaluate(() => window.__homescape.fakeLiveCalls())).filter((c) => c.domain === 'lock')
await p.locator(lock).click()
await p.waitForTimeout(150)
const first = (await locks()).length
const asks = await p.locator(lock).textContent()
// Held: the button fills, then it acts
const at = await p.locator(lock).boundingBox()
await p.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
await p.mouse.down()
await p.waitForTimeout(1100)
await p.mouse.up()
await p.waitForTimeout(400)
const second = await locks()
ok(first === 0 && /hold/i.test(asks ?? '') && second.length === 1 && second[0].service === 'unlock', `The door opens only with a held button ("${asks?.trim()}", then ${second[0]?.service})`)
await p.keyboard.press('Escape')

// --- Old rings after a reconnect do not open anything ---
await p.evaluate(() => window.__homescape.fakeEntity({ entity_id: 'event.front_door_ding', state: new Date(Date.now() - 3e5).toISOString(), attributes: { friendly_name: 'Doorbell', device_class: 'doorbell' } }))
await p.waitForTimeout(300)
ok(!(await view()).large, 'A ring from five minutes ago opens nothing')

// --- All cameras: tiles, a camera that is gone, one that is not connected yet ---
await press('#kpi-cameras')
await p.waitForSelector('#camera-grid')
await p.waitForTimeout(1500)
const tiles = await p.$$eval('[data-camera-tile]', (els) => els.map((e) => `${e.getAttribute('data-camera-tile')}${/not available/.test(e.textContent) ? ' (gone)' : ''}`))
ok(tiles.length === 4 && tiles.includes('camera.gone (gone)') && !tiles.includes('c-new'), `The grid shows every camera of Home Assistant once (${tiles.join(', ')})`)
const before = asked.still
await press('#camera-grid-live')
await p.waitForTimeout(1500)
ok((await p.$$eval('#camera-grid video', (els) => els.length)) === 0 && asked.still > before && (await p.evaluate(() => localStorage.getItem('homescape-camera-grid-live'))) === '0', `Without live video the grid loads single pictures (${asked.still - before} requests), remembered`)
await p.screenshot({ path: 'shots/cameras-grid.png' })
await p.evaluate(() => localStorage.removeItem('homescape-camera-grid-live'))
await p.keyboard.press('Escape')

// --- A camera that is not connected yet shows the 3D home from where it hangs ---
await p.evaluate(() => window.__homescape.focusRoom('hall'))
await p.waitForTimeout(1500)
await clickItem('c-new', 2.25)
ok(await status('simulated', 9000), 'A camera without a connection shows the 3D home from where it hangs')
const drawn = await p.evaluate(() => {
  const c = document.querySelector('#camera-viewer canvas')
  if (!c) return 0
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
  const seen = new Set()
  for (let i = 0; i < d.length; i += 4 * 997) seen.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`)
  return seen.size
})
ok(drawn > 6, `Its picture is a real view with many colors (${drawn})`)
await p.screenshot({ path: 'shots/cameras-3d.png' })
await p.keyboard.press('Escape')

// --- Dashboard: previews open the window; phone width fits ---
await p.evaluate(() => document.querySelector('button[role="tab"][aria-label="Dashboard"]').click())
await p.waitForSelector('#dashboard')
await p.waitForTimeout(500)
await press('[data-camera-preview="camera.hall"]')
await p.waitForTimeout(300)
ok((await view()).large === 'Hall camera', 'A camera picture on the Dashboard opens the window')
await p.setViewportSize({ width: 390, height: 844 })
await p.waitForTimeout(400)
const fits = await p.evaluate(() => {
  const r = document.getElementById('camera-viewer').getBoundingClientRect()
  const small = [...document.querySelectorAll('#camera-viewer button')].filter((x) => x.offsetParent && !x.dataset.cameraThumb).filter((x) => x.getBoundingClientRect().height < 40)
  return { in: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, small: small.map((x) => x.id || x.textContent) }
})
ok(fits.in && fits.small.length === 0, `On a phone the window fits and its buttons are finger sized (${JSON.stringify(fits)})`)
await p.screenshot({ path: 'shots/cameras-phone.png' })

const real = errors.filter((e) => !/THREE\.Clock/.test(e))
ok(real.length === 0, `No page errors (${real.slice(0, 3).join(' | ')})`)
await b.close()
console.log(failures ? `${failures} checks failed` : 'All camera checks passed')
process.exit(failures ? 1 : 0)
