// The light of the morning and the evening (user request, January 2027: "the view of the home knows only day and night; at
// sunrise and sunset the light should be warm and the shadows long"): what the sun at the home does to the light, measured in
// the picture too; the time of day chosen by hand and remembered, on a desktop and on a phone; clouds, the heat map, the walk,
// the house log and the fireworks; that nothing is drawn while the sun stands still, and that automated browsers see plain day
// and night. Run with the dev server open: `npm run check:light`; single parts by their name: `node tools/daylight-check.mjs sun`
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
/** The demo home with nobody in it, so only the light changes */
const open = async ({ width = 1100, height = 680, touch = false, quality = 'standard' } = {}) => {
  const ctx = await b.newContext({ viewport: { width, height }, hasTouch: touch, locale: 'en', reducedMotion: 'reduce' })
  await ctx.addInitScript((quality) => {
    if (localStorage.getItem('homescape-lang')) return
    const nobody = { 'homescape-people': '0', 'homescape-labels': '0', 'homescape-street': JSON.stringify({ cars: false, walkers: false, kids: false }) }
    for (const [k, v] of Object.entries({ 'homescape-lang': 'en', 'homescape-hint-controls': '1', 'homescape-quality': quality, ...nobody })) localStorage.setItem(k, v)
  }, quality)
  const p = await ctx.newPage()
  p.setDefaultTimeout(20_000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)))
  await p.goto(BASE)
  await p.waitForSelector('body[data-ready="1"]', { timeout: 60_000 })
  return p
}
const until = async (p, fn, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await p.waitForTimeout(100)) {
    const got = await fn()
    if (got) return got
  }
  return null
}
const light = (p) => p.evaluate(() => window.__homescape.lighting())
const sunlight = (p, on) => p.evaluate((on) => window.__homescape.sunlight(on), on)
/** Waits until the light has come to rest */
const rest = async (p) => {
  let last = ''
  return until(p, async () => {
    const now = await light(p)
    const sig = JSON.stringify(now)
    const same = sig === last
    last = sig
    return same ? now : null
  })
}
/** The sun of Home Assistant, then the light it makes */
const sunAt = async (p, elevation, azimuth = 250) => {
  await p.evaluate(
    ([elevation, azimuth]) =>
      window.__homescape.setEntity({ entity_id: 'sun.sun', state: elevation < -0.833 ? 'below_horizon' : 'above_horizon', attributes: { friendly_name: 'Sun', elevation, azimuth } }),
    [elevation, azimuth],
  )
  await p.waitForTimeout(150)
  return rest(p)
}
const dark = (p) => p.evaluate(() => document.body.dataset.night === '1')
const warmth = ([r, , b]) => r / Math.max(0.001, b)
const near = (x, y, d = 0.02) => Math.abs(x - y) <= d
const shows = (p, sel) => p.locator(sel).first().isVisible()
const pressed = (p, sel) => p.evaluate((s) => document.querySelector(s)?.getAttribute('aria-pressed') === 'true', sel)

/** Average colors of the picture around points of the home (m), without the interface over it */
const colors = async (p, points) => {
  const style = await p.addStyleTag({ content: 'header, aside, #kpi-tiles, #sheet, [data-wheel-row], .glass { visibility: hidden !important }' })
  const at = await p.evaluate((pts) => pts.map(([x, y, z]) => window.__homescape.project(x, y, z)), points)
  const png = (await p.screenshot()).toString('base64')
  await style.evaluate((s) => s.remove())
  return p.evaluate(
    async ({ png, at }) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob())
      const g = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')
      g.drawImage(bmp, 0, 0)
      const N = 8
      return at.map((q) => {
        const d = g.getImageData(Math.round(q.x - N / 2), Math.round(q.y - N / 2), N, N).data
        const sum = [0, 0, 0]
        for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += d[i + c]
        return sum.map((v) => v / (N * N))
      })
    },
    { png, at },
  )
}
const bright = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b

const parts = {
  /* ---------- the sun at the home ---------- */
  async sun() {
    const p = await open()
    const day = await sunAt(p, 40)
    const low = await sunAt(p, 3)
    ok(near(day.sunI, 2.5) && day.dark === 0 && JSON.stringify(low) === JSON.stringify(day), 'Automated browsers see plain day at any height of the sun, until a check asks')
    const night = await sunAt(p, -20)
    ok(near(night.sunI, 0.72) && night.dark === 1, 'and plain night after it has set')

    await sunlight(p, true)
    const high = await sunAt(p, 40)
    ok(['sunI', 'hemiI', 'dark'].every((k) => near(high[k], day[k], 0.001)) && high.sunDir.every((v, i) => near(v, day.sunDir[i], 0.001)), 'While the sun is high it is the day the home always had')
    const evening = await sunAt(p, 4)
    ok((await sunlight(p)).part === 'evening' && warmth(evening.sunColor) > 1.6 * warmth(day.sunColor), `In the evening the light is golden (red to blue ${warmth(evening.sunColor).toFixed(1)}, by day ${warmth(day.sunColor).toFixed(1)})`)
    ok(evening.sunDir[1] < 0.3 && evening.sunDir[1] < day.sunDir[1] / 2, `and comes in low (${Math.round((Math.asin(evening.sunDir[1]) * 180) / Math.PI)}°, by day ${Math.round((Math.asin(day.sunDir[1]) * 180) / Math.PI)}°)`)
    ok(!(await dark(p)), 'the interface stays light while the sun is up')
    const morning = await sunAt(p, 4, 120)
    ok((await sunlight(p)).part === 'morning' && evening.sunDir[0] < -0.5 && morning.sunDir[0] > 0.5, 'The morning sun comes from the east, the evening sun from the west')
    await p.evaluate(() => window.__homescape.getState().layout.setBearing(180))
    const turned = await rest(p)
    ok(turned.sunDir[0] < -0.5, 'on a plan whose top points south it is the other way round')
    await p.evaluate(() => window.__homescape.getState().layout.setBearing(0))

    const heights = [14, 11, 9, 7, 5, 3, 1.5, 0, -0.5]
    const way = []
    for (const h of heights) way.push(await sunAt(p, h))
    const steps = way.slice(1).map((l, i) => Math.abs(l.sunDir[1] - way[i].sunDir[1]))
    ok(way.every((l, i) => !i || warmth(l.sunColor) >= warmth(way[i - 1].sunColor) - 0.01), `The lower the sun, the warmer (${way.map((l) => warmth(l.sunColor).toFixed(1)).join(', ')})`)
    ok(Math.max(...steps) < 0.3, 'and the shadows grow little by little')
    const blue = await sunAt(p, -5)
    ok((await dark(p)) && blue.background[2] > 1.15 * blue.background[0] && blue.dark > 0.5 && blue.dark < 1, `After sunset comes the blue hour (background ${blue.background.map((v) => v.toFixed(2)).join(', ')}), and the interface is dark`)
    const late = await sunAt(p, -12)
    ok(['sunI', 'hemiI', 'dark'].every((k) => near(late[k], night[k], 0.001)), 'then the night the home always had')

    // Home Assistant knows when it is day, whatever the numbers say
    await p.evaluate(() => window.__homescape.setEntity({ entity_id: 'sun.sun', state: 'above_horizon', attributes: { friendly_name: 'Sun', elevation: -3, azimuth: 250 } }))
    await p.waitForTimeout(150)
    await rest(p)
    ok(!(await dark(p)) && (await sunlight(p)).pos.elevation > -0.833, 'The light never contradicts Home Assistant about sunrise and sunset')
    await p.context().close()
  },

  /* ---------- what it looks like ---------- */
  async picture() {
    const p = await open()
    await sunlight(p, true)
    await sunAt(p, 40)
    const box = await p.evaluate(() => {
      const { rooms } = window.__homescape.getState().layout.layout.levels[0]
      return { x0: Math.min(...rooms.map((r) => r.x)), x1: Math.max(...rooms.map((r) => r.x + r.w)), z: (Math.min(...rooms.map((r) => r.z)) + Math.max(...rooms.map((r) => r.z + r.d))) / 2 }
    })
    // The ground beside the home: on the side of the evening sun, and on the other one, where the shadow of the home goes
    const spots = [
      [box.x0 - 4.5, 0, box.z + 1],
      [box.x1 + 4.5, 0, box.z - 1],
    ]
    const [west, east] = await colors(p, spots)
    ok(near(bright(east) / bright(west), 1, 0.07), `By day the shadow of the home is short: the ground beside it is as light on both sides (${Math.round(bright(west))}, ${Math.round(bright(east))})`)
    await sunAt(p, 4)
    const [west2, east2] = await colors(p, spots)
    await p.screenshot({ path: 'shots/light-evening.png' })
    // Shade is darker and has the color of the sky, not of the sun
    const shade = (shaded, lit) => bright(shaded) < 0.95 * bright(lit) && warmth(shaded) < warmth(lit) - 0.1
    ok(shade(east2, west2), `In the evening it reaches far over the ground (${Math.round(bright(west2))}, ${Math.round(bright(east2))}; red to blue ${warmth(west2).toFixed(2)}, ${warmth(east2).toFixed(2)})`)
    ok(warmth(west2) > warmth(west) + 0.12, `and what the sun shines on is golden (red to blue ${warmth(west2).toFixed(2)}, by day ${warmth(west).toFixed(2)})`)
    await sunAt(p, 4, 120)
    const [west3, east3] = await colors(p, spots)
    ok(shade(west3, east3), `In the morning it falls to the other side (${Math.round(bright(west3))}, ${Math.round(bright(east3))})`)
    // The home's own cameras see the horizon: there the ground goes over into the sky, towards the sun and away from it
    const edge = await p.evaluate(async () => {
      const { gl, scene, camera } = await window.__homescape.three()
      const { rooms } = window.__homescape.getState().layout.layout.levels[0]
      const eye = camera.clone()
      const [w, h] = [gl.domElement.width, gl.domElement.height]
      const ctx = gl.getContext()
      const steps = [0, 1, 2, 3].map((n) => {
        const way = (n * Math.PI) / 2
        // From beside the home, away from it, as high as a doorbell
        const at = [Math.sin(way), Math.cos(way)]
        const far = Math.max(...rooms.flatMap((r) => [Math.abs(r.x), Math.abs(r.x + r.w), Math.abs(r.z), Math.abs(r.z + r.d)])) + 2
        eye.position.set(at[0] * far, 1.4, at[1] * far)
        eye.lookAt(at[0] * 2 * far, 1.4, at[1] * 2 * far)
        eye.updateMatrixWorld()
        gl.render(scene, eye)
        const row = (y) => {
          const px = new Uint8Array(40 * 2 * 4)
          ctx.readPixels(w / 2 - 20, Math.round(h / 2) + y, 40, 2, ctx.RGBA, ctx.UNSIGNED_BYTE, px)
          return [0, 1, 2].map((c) => px.filter((_, i) => i % 4 === c).reduce((x, v) => x + v, 0) / 80)
        }
        const [sky, ground] = [row(5), row(-7)]
        return { step: Math.max(...sky.map((v, c) => Math.abs(v - ground[c]))), sky }
      })
      return { step: Math.max(...steps.map((x) => x.step)), differ: Math.max(...[0, 1, 2].map((c) => Math.max(...steps.map((x) => x.sky[c])) - Math.min(...steps.map((x) => x.sky[c])))) }
    })
    ok(edge.step < 3 && edge.differ > 10, `There is no edge at the horizon (${edge.step.toFixed(1)} of 255), on no side, though the sky has another color on each (${edge.differ.toFixed(0)})`)
    await p.evaluate(() => window.__homescape.weatherPreview('cloudy', true))
    const grey = await rest(p)
    await p.evaluate(() => window.__homescape.weatherPreview(null))
    const clear = await until(p, async () => {
      const l = await light(p)
      return l.sunI > 3 ? rest(p) : null
    })
    ok(clear && warmth(grey.sunColor) < 0.75 * warmth(clear.sunColor) && grey.sunI < 0.6 * clear.sunI, `Behind clouds it is pale (red to blue ${warmth(grey.sunColor).toFixed(1)} instead of ${warmth(clear?.sunColor ?? [1, 1, 1]).toFixed(1)})`)
    // Lamps show before it is dark
    const lamps = () => p.evaluate(async () => (await window.__homescape.roomLights()).reduce((n, l) => n + l.energy, 0))
    await p.evaluate(() => {
      const H = window.__homescape
      const ids = new Set(H.getState().layout.layout.levels.flatMap((l) => l.items.map((i) => i.entityId)).filter((id) => id?.startsWith('light.')))
      for (const id of ids) void H.call('light', 'turn_on', { entity_id: id })
    })
    await sunAt(p, 40)
    await p.waitForTimeout(1200)
    const byDay = await lamps()
    await sunAt(p, 1)
    await p.waitForTimeout(1200)
    const atDusk = await lamps()
    ok(atDusk > 1.3 * byDay, `Lamps show in the evening already (${byDay.toFixed(1)} by day, ${atDusk.toFixed(1)} at sunset)`)

    // Nothing is drawn while nothing changes
    await sunAt(p, 5)
    const frames = () => p.evaluate(async () => (await window.__homescape.perf()).frames)
    await until(p, async () => {
      const a = await frames()
      await p.waitForTimeout(600)
      return (await frames()) - a < 20 && a
    })
    const ambient = await p.evaluate(async () => (await window.__homescape.perf()).ambient)
    // Now and then the demo opens a door, which does cast another shadow: one quiet stretch in four is enough
    const shadows = () => p.evaluate(async () => (await window.__homescape.perf()).shadowUpdates)
    let drawn = 1
    for (let i = 0; i < 4 && drawn; i++) {
      const was = await shadows()
      await p.waitForTimeout(2500)
      drawn = (await shadows()) - was
    }
    ok(drawn === 0, `The shadows are not drawn again while the sun stands still (${drawn} times, ${ambient} things move by themselves)`)
    await p.context().close()
  },

  /* ---------- chosen by hand ---------- */
  async choice() {
    const p = await open()
    await sunlight(p, true)
    await sunAt(p, 40)
    await p.click('#daylight-open')
    ok((await shows(p, '#daylight-card')) && (await pressed(p, '#daylight-parts [data-daypart="auto"]')), 'The button in the top bar offers the times of day; the sun outside is the one that is on')
    ok(/Automatic: Day/.test(await p.innerText('#daylight-parts [data-daypart="auto"]')), 'and says which one it is now')
    await p.screenshot({ path: 'shots/light-card.png' })
    await p.click('#daylight-parts [data-daypart="evening"]')
    await p.waitForTimeout(150)
    const evening = await rest(p)
    ok((await sunlight(p)).part === 'evening' && warmth(evening.sunColor) > 3 && evening.sunDir[0] < -0.3, '"Evening" at noon: the home stands in the evening sun')
    await p.click('#daylight-parts [data-daypart="morning"]')
    await p.waitForTimeout(150)
    const morning = await rest(p)
    ok(morning.sunDir[0] > 0.3 && !(await dark(p)), '"Morning" comes from the other side')
    await p.reload()
    await p.waitForSelector('body[data-ready="1"]', { timeout: 60_000 })
    await sunlight(p, true)
    const again = await rest(p)
    const kept = await p.evaluate(() => window.__homescape.getState().layout.theme)
    ok((await sunlight(p)).part === 'morning' && near(again.sunI, morning.sunI, 0.05) && kept === 'day', 'It is remembered; for a version without mornings it is the day')
    await openSettings(p, 'look')
    ok(await pressed(p, '#settings-daylight [data-daypart="morning"]'), 'The settings show the same choice')
    await p.locator('#settings-daylight').scrollIntoViewIfNeeded()
    await p.screenshot({ path: 'shots/light-settings.png' })
    await p.click('#settings-daylight [data-daypart="night"]')
    ok(await until(p, () => dark(p)), 'Night is as dark as before, the interface too')
    await p.click('#settings-daylight [data-daypart="day"]')
    await p.waitForTimeout(150)
    const day = await rest(p)
    ok(near(day.sunI, 2.5) && day.dark === 0 && !(await dark(p)), 'Day is plain daylight')
    await sunAt(p, 3)
    ok(near((await light(p)).sunI, 2.5), 'and stays, whatever the sun outside does')
    await p.click('#settings-daylight [data-daypart="auto"]')
    await p.waitForTimeout(150)
    await rest(p)
    ok((await sunlight(p)).part === 'evening', 'Automatic follows the sun again')
    await p.click('#settings-close')
    await p.context().close()
  },

  /* ---------- a phone ---------- */
  async phone() {
    const p = await open({ width: 390, height: 844, touch: true })
    await sunlight(p, true)
    await sunAt(p, 4)
    await p.screenshot({ path: 'shots/light-phone.png' })
    await p.click('header button[title="More"]')
    ok(/Time of day: Automatic: Evening/.test(await p.innerText('#daylight-menu')), 'On a phone the three-dot menu says which light it is')
    await p.click('#daylight-menu')
    const sizes = await p.evaluate(() => [...document.querySelectorAll('#daylight-parts-mobile [data-daypart]')].map((x) => x.getBoundingClientRect()).map((r) => [Math.round(r.width), Math.round(r.height)]))
    ok(sizes.length === 5 && sizes.every(([w, h]) => w >= 44 && h >= 44), `and offers all five, large enough for a finger (${JSON.stringify(sizes)})`)
    await p.screenshot({ path: 'shots/light-phone-menu.png' })
    await p.click('#daylight-parts-mobile [data-daypart="night"]')
    ok(await until(p, () => dark(p)), 'a press changes it at once')
    await p.context().close()
  },

  /* ---------- together with the rest ---------- */
  async others() {
    const p = await open({ quality: 'lite' })
    await sunlight(p, true)
    const evening = await sunAt(p, 4)
    ok(warmth(evening.sunColor) > 3, 'Lite quality has the colors of the evening too')
    await p.evaluate(() => window.__homescape.heat('temperature'))
    await p.waitForTimeout(150)
    const map = await rest(p)
    ok(near(map.sunI, 2.5) && near(warmth(map.sunColor), 1.4, 0.3), 'The heat map has even light: its colors say how warm a room is')
    await p.evaluate(() => window.__homescape.heat(null))
    await p.waitForTimeout(150)
    await rest(p)

    // The walk: the true sun, which comes in through the windows
    await p.evaluate(() => document.querySelector('#fps-toggle').click())
    const walk = await until(p, async () => {
      const l = await light(p)
      return l.fps > 0.99 ? l : null
    })
    ok(walk && near(walk.sunDir[1], Math.sin((4 * Math.PI) / 180), 0.05) && walk.sunDir[1] < 0.6 * evening.sunDir[1], `In the walk the sun stands where it really is (${walk?.sunDir.map((v) => v.toFixed(2))})`)
    await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
    await until(p, async () => (await light(p)).fps < 0.01)

    // The house log: the light of that moment
    await sunAt(p, 40)
    await p.evaluate(() => window.__homescape.houseLog('open'))
    const found = {}
    for (let h = 3; h < 13; h += 0.25) {
      await p.evaluate((h) => window.__homescape.houseLog(h), h)
      const { part, pos } = await sunlight(p)
      found[part] ??= { h, pos }
    }
    ok(found.night && found.morning && found.day && found.night.h < found.morning.h && found.morning.h < found.day.h && found.morning.pos.azimuth < 180, `The house log goes from the night over the morning to the day (${Object.entries(found).map(([k, v]) => `${k} from ${v.h}`).join(', ')})`)
    await p.evaluate(() => window.__homescape.houseLog('close'))
    await p.waitForTimeout(150)
    await rest(p)
    ok((await sunlight(p)).part === 'day', 'and back to now')

    // Fireworks need a dark sky
    await p.evaluate(() => window.__homescape.fireworks(20))
    const sky = await until(p, async () => ((await light(p)).dark > 0.99 ? light(p) : null))
    ok(Boolean(sky), 'The fireworks have a dark sky at any hour')
    await p.evaluate(() => window.__homescape.fireworks(0))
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
