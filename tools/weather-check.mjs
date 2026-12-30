// Weather regression test (ha/weather.ts, scene/Weather.tsx, ui/WeatherTile.tsx): the weather in the scene follows the weather
// entity in Home Assistant (rain, snow, storm and lightning, fog, wind), the "Weather" tile at the top, preview, entity choice, sound.
// `npm run dev` must be running first. Run: npm run check:weather  (all at once: npm run check)
// Intermediate screenshots: shots/weather-*.png
import { chromium } from 'playwright'
import { pickQuality } from './settings.mjs'
import { roofOff } from './roof-off.mjs'
import { mkdirSync } from 'node:fs'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'

mkdirSync('shots', { recursive: true })
let failures = 0
const b = roofOff(await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }))
const p = await b.newPage({ viewport: { width: 1600, height: 900 }, locale: 'en-US' })
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
// Daytime (at night the people and the sky differ)
await p.clock.setFixedTime(new Date('2026-10-27T13:00:00'))
await p.goto(BASE)
await p.waitForSelector('body[data-ready="1"]')
await p.waitForTimeout(1500)

const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}
const weather = () => p.evaluate(() => window.__homescape.weather())
const lighting = () => p.evaluate(() => window.__homescape.lighting())
const snd = () => p.evaluate(() => window.__homescape.sound())
const shot = (name) => p.screenshot({ path: `shots/weather-${name}.png` })
const tile = () => p.locator('#kpi-weather').innerText()
const setWeather = (id, state, attributes = {}) =>
  p.evaluate(
    ([id, state, attributes]) =>
      window.__homescape.setEntity({ entity_id: id, state, attributes: { friendly_name: id, temperature_unit: '°C', wind_speed_unit: 'km/h', ...attributes } }),
    [id, state, attributes],
  )

// --- With no weather entity in HA: clear sky, no precipitation; the tile shows only its icon and opens the preview ---
{
  const ids = await p.evaluate(() => window.__homescape.entityIds().filter((i) => i.startsWith('weather.')))
  const w = await weather()
  ok(ids.length === 0 && w.sky === 'clear' && !w.preview && !w.drawn && w.rain === 0, `The sample home has no weather entity: the scene is clear, no precipitation is drawn (${w.sky})`)
  const t = await tile()
  await p.click('#kpi-weather')
  const list = await p.locator('[data-weather-picker]').innerText()
  await p.click('#kpi-weather')
  ok(/Weather/.test(t) && !/\d/.test(t) && /no entity/.test(list), `The "Weather" tile has no value then, and its list says that there is no entity (${t.replace(/\n/g, ' | ')})`)
}
const clear = await lighting()

// Turn the sound on (for the rain sound and the thunder)
await p.click('#sound-toggle')
await p.waitForTimeout(600)
await p.mouse.click(800, 500)
await p.waitForTimeout(400)

// --- HA's weather is rainy: rain in the scene, the sun dims, the sky greys, the ground gets wet; temperature on the tile; rain sound ---
{
  ok(await setWeather('weather.home', 'rainy', { temperature: 12.4, wind_speed: 8 }), 'A HA weather entity is written in demo mode (weather.home: rainy)')
  await p.waitForTimeout(4500)
  const w = await weather()
  const l = await lighting()
  ok(w.sky === 'rain' && !w.preview && w.drawn && w.rain > 500 && w.snow === 0, `When HA says "rainy", it rains in the scene (${w.rain} drops)`)
  ok(w.light.cloud > 0.6 && l.sunI < clear.sunI * 0.6, `Clouds dim the sun (sun ${clear.sunI.toFixed(2)} -> ${l.sunI.toFixed(2)})`)
  ok(w.light.wet > 0.05, `The ground gets wet in the rain (${w.light.wet.toFixed(2)})`)
  const t = await tile()
  ok(/12°C/.test(t) && /Rainy/.test(t), `HA's temperature and condition on the tile (${t.replace(/\n/g, ' | ')})`)
  const s = await snd()
  ok(s.wanted.some((x) => x.voice === 'rain'), 'The rain sound follows the same weather')
  await shot('rain')
}

// --- Snow: snowflakes, the rain stops; a snow cover starts to build up ---
{
  await setWeather('weather.home', 'snowy', { temperature: -2 })
  await p.waitForTimeout(3000)
  const a = await weather()
  await p.waitForTimeout(3000)
  const c = await weather()
  ok(c.sky === 'snow' && c.snow > 500 && c.rain === 0, `HA "snowy": it snows, the rain stopped (${c.snow} flakes)`)
  ok(c.light.snow > a.light.snow && c.light.snow > 0.02, `The snow cover builds up (${a.light.snow.toFixed(3)} -> ${c.light.snow.toFixed(3)})`)
  const s = await snd()
  ok(!s.wanted.some((x) => x.voice === 'rain'), 'No rain sound in the snow')
  await shot('snow')
}

// --- Rain and snow together: wet flakes; streaks of rain in front of all that white would only flicker ---
{
  await setWeather('weather.home', 'snowy-rainy', { temperature: 1 })
  await p.waitForTimeout(2500)
  const w = await weather()
  ok(w.sky === 'sleet' && w.snow > 500 && w.rain === 0, `HA "snowy-rainy": sleet falls as flakes, without streaks (${w.snow} flakes, ${w.rain} streaks)`)
  await shot('sleet')
}

// --- Snow lies on everything under the open sky and not indoors; in edit mode the garden keeps its colors ---
{
  // Beside the names of the rooms
  const spots = await p.evaluate(() => {
    const s = window.__homescape.getState().layout
    const id = s.addRoom({ name: 'Snow lawn', floor: 'grass', type: 'garden', x: -4, z: 60, w: 8, d: 8 })
    s.addRoom({ name: 'Snow room', floor: 'walnut', x: 5, z: 60, w: 5, d: 5 })
    window.__homescape.focusRoom(id)
    return { lawn: [-2, 0, 62], room: [6.2, 0, 63.8] }
  })
  /** Mean color of a small patch of the picture around a point of the home */
  const color = async ([x, y, z]) => {
    const at = await p.evaluate(([x, y, z]) => window.__homescape.project(x, y, z), [x, y, z])
    const png = await p.screenshot({ clip: { x: at.x - 12, y: at.y - 12, width: 24, height: 24 } })
    return p.evaluate(async (b64) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob())
      const g = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height }).getContext('2d')
      g.drawImage(bmp, 0, 0)
      const d = g.getImageData(0, 0, bmp.width, bmp.height).data
      const sum = [0, 0, 0]
      for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += d[i + k]
      return sum.map((v) => Math.round((v / d.length) * 4))
    }, png.toString('base64'))
  }
  const look = async (sky) => {
    await p.evaluate((sky) => window.__homescape.weatherPreview(sky, true), sky)
    await p.waitForTimeout(2500)
    return { lawn: await color(spots.lawn), room: await color(spots.room) }
  }
  await p.waitForTimeout(1500)
  const bare = await look('cloudy')
  const wet = await look('rain')
  const white = await look('snow')
  await shot('snow-cover')
  const spread = (c) => Math.max(...c) - Math.min(...c)
  const light = (c) => (c[0] + c[1] + c[2]) / 3
  ok(spread(bare.lawn) > 40 && spread(white.lawn) < 25 && light(white.lawn) > light(bare.lawn) + 40, `The lawn turns white under the snow (${bare.lawn} -> ${white.lawn})`)
  ok(light(wet.lawn) < light(bare.lawn) - 6, `Rain makes it darker (${wet.lawn})`)
  ok(spread(white.room) > 25 && Math.abs(light(white.room) - light(bare.room)) < 30, `No snow on the floor of a room (${bare.room} -> ${white.room})`)

  // White next to something dark that is thinner than a pixel breaks up into dots and dashes, which flicker while the camera turns
  const quiet = await p.addStyleTag({ content: 'body *:not(canvas):not(:has(canvas)) { visibility: hidden !important }' })
  /** Brightness along the front edge of the lawn: the darkest point against the usual one */
  const rim = async () => {
    const [a, b] = await p.evaluate(() => [window.__homescape.project(-3.6, 0, 68), window.__homescape.project(3.6, 0, 68)])
    const box = { x: Math.floor(Math.min(a.x, b.x)) - 8, y: Math.floor(Math.min(a.y, b.y)) - 8, width: Math.ceil(Math.abs(a.x - b.x)) + 16, height: Math.ceil(Math.abs(a.y - b.y)) + 24 }
    const png = await p.screenshot({ clip: box })
    return p.evaluate(
      async ([b64, a, b]) => {
        const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob())
        const g = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height }).getContext('2d')
        g.drawImage(bmp, 0, 0)
        const d = g.getImageData(0, 0, bmp.width, bmp.height).data
        const all = []
        for (let t = 0; t <= 1; t += 1 / 300)
          for (let k = -4; k <= 12; k++) {
            const [x, y] = [Math.round(a.x + (b.x - a.x) * t), Math.round(a.y + (b.y - a.y) * t) + k]
            const i = (y * bmp.width + x) * 4
            all.push((d[i] + d[i + 1] + d[i + 2]) / 3)
          }
        all.sort((p, q) => p - q)
        return [all[0], all[all.length >> 1]].map(Math.round)
      },
      [png.toString('base64'), { x: a.x - box.x, y: a.y - box.y }, { x: b.x - box.x, y: b.y - box.y }],
    )
  }
  const [dark, usual] = await rim()
  ok(dark > usual - 22, `The edge of the lawn sinks into the snow, no dark line shows its side (darkest ${dark}, usual ${usual})`)
  await quiet.evaluate((e) => e.remove())
  await p.evaluate(() => window.__homescape.setMode('edit'))
  await p.waitForTimeout(1500)
  await p.evaluate(() => window.__homescape.focusRoom(window.__homescape.getState().layout.layout.levels.flatMap((l) => l.rooms).find((r) => r.name === 'Snow lawn').id))
  await p.waitForTimeout(2000)
  const edit = await color(spots.lawn)
  ok(spread(edit) > 40, `In edit mode the lawn stays green (${edit})`)
  await p.evaluate(() => {
    const s = window.__homescape.getState().layout
    for (const r of s.layout.levels.flatMap((l) => l.rooms).filter((r) => r.name.startsWith('Snow '))) s.deleteRoom(r.id)
    window.__homescape.setMode('view')
    window.__homescape.weatherPreview('clear', true)
  })
  await p.waitForTimeout(600)
  await p.evaluate(() => window.__homescape.weatherPreview(null))
  await p.evaluate(() => window.__homescape.focusRoom(null))
  await p.waitForTimeout(1500)
}

// --- The closed house in the snow: no dots and dashes between the solar panels, along the edges of the roof and on the boards of a fence ---
{
  const width = () => p.evaluate(() => Math.max(...[...document.querySelectorAll('canvas')].map((c) => c.width)))
  let full = 0
  /** Pixels that go dark and bright again while the camera turns by a hair's breadth: on the roof and on the fence */
  const flicker = async () => {
    const pics = []
    for (let i = 0; i < 5; i++) {
      await p.evaluate(async (i) => {
        const { cameraApi } = await import('/src/scene/camera.ts')
        const c = window.__homescape.camera()
        const w = (window.__turn ??= { a: c.azimuth, p: c.polar, d: c.distance, t: c.target })
        const [x, y, z] = w.t
        const a = w.a + i * 0.0012
        cameraApi.look(x + w.d * Math.sin(w.p) * Math.sin(a), y + w.d * Math.cos(w.p), z + w.d * Math.sin(w.p) * Math.cos(a), x, y, z)
      }, i)
      // The resolution drops while the camera moves: wait until it is back and drawn
      await p.waitForTimeout(500)
      for (let k = 0; k < 120 && (await width()) < full; k++) await p.waitForTimeout(250)
      await p.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 150)))))
      pics.push((await p.screenshot({ clip: { x: 0, y: 0, width: 1100, height: 900 } })).toString('base64'))
    }
    return p.evaluate(async ([pics, parts]) => {
      const g = Object.assign(document.createElement('canvas'), { width: 1100, height: 900 }).getContext('2d', { willReadFrequently: true })
      const gray = []
      for (const b64 of pics) {
        g.drawImage(await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()), 0, 0, 1100, 900)
        const d = g.getImageData(0, 0, 1100, 900).data
        gray.push(Float32Array.from({ length: d.length / 4 }, (_, i) => (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3))
      }
      // Only these parts: a door opens in the sample home, and a cat may walk by
      const inside = (part, x, y) => part.every((a, i) => {
        const b = part[(i + 1) % part.length]
        return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) > 0
      })
      return parts.map((part) => {
        let n = 0
        for (let i = 0; i < gray[0].length; i++) {
          if (!inside(part, i % 1100, Math.floor(i / 1100))) continue
          let s = 0
          for (let k = 1; k < 4; k++) s += Math.abs(gray[k - 1][i] - 2 * gray[k][i] + gray[k + 1][i])
          if (s / 3 > 25) n += 1
        }
        return n
      })
    }, [pics, await partsAt()])
  }
  /** Where the house stands (m), its garden left out */
  const house = await p.evaluate(() => {
    const rooms = window.__homescape.getState().layout.layout.levels[0].rooms
    return { x0: Math.min(...rooms.map((r) => r.x)), z0: Math.min(...rooms.map((r) => r.z)), x1: Math.max(...rooms.map((r) => r.x + r.w)), z1: Math.max(...rooms.map((r) => r.z + r.d)) }
  })
  /** The corners of the roof (along the inside of its eaves) and of the fence on the screen, clockwise */
  const partsAt = () =>
    p.evaluate(({ x0, z0, x1, z1 }) => {
      const at = (list) => list.map((q) => window.__homescape.project(...q))
      const x = (x0 + x1) / 2
      return [
        at([[x0, 2.8, z0], [x1, 2.8, z0], [x1, 2.8, z1], [x0, 2.8, z1]]),
        at([[x - 3.9, 1.04, z1 + 3], [x + 3.9, 1.04, z1 + 3], [x + 3.9, 0.1, z1 + 3], [x - 3.9, 0.1, z1 + 3]]),
      ]
    }, house)
  const quiet = await p.addStyleTag({ content: 'body *:not(canvas):not(:has(canvas)) { visibility: hidden !important }' })
  await p.evaluate(async ({ x0, x1, z1 }) => {
    const { useView } = await import('/src/scene/camera.ts')
    useView.getState().setPeople(false)
    window.__homescape.getState().layout.setLook({ solar: 'all' })
    window.__homescape.getState().layout.addRoom({ name: 'Snow yard', floor: 'grass', type: 'garden', x: (x0 + x1) / 2 - 5, z: z1, w: 10, d: 4 })
    window.__homescape.getState().layout.addItem('fence', (x0 + x1) / 2, z1 + 3, 0, null, undefined, { len: 8 })
    window.__homescape.select(null)
    useView.getState().request({ kind: 'house' })
  }, house)
  await p.keyboard.press('t')
  await p.evaluate(() => window.__homescape.weatherPreview('cloudy', true))
  await p.waitForTimeout(3500)
  const covered = (await p.evaluate(() => window.__homescape.roof())).covered
  for (let i = 0; i < 8; i++) {
    full = Math.max(full, await width())
    await p.waitForTimeout(250)
  }
  const [plain, boards] = await flicker()
  // It has snowed and stopped: the snow lies, no flakes in front of it
  await p.evaluate(() => window.__homescape.weatherPreview('snow', true))
  await p.waitForTimeout(500)
  await p.evaluate(() => window.__homescape.weatherPreview('cloudy'))
  await p.waitForTimeout(1500)
  const [snowy, white] = await flicker()
  const lies = (await weather()).light.snow
  await shot('snow-roof')
  ok(covered && lies > 0.6 && snowy < plain * 1.35 + 60, `A roof with solar panels under snow flickers no more than without it while the camera turns (${plain} pixels, with snow ${snowy}; snow cover ${lies.toFixed(2)})`)
  ok(white < boards * 1.35 + 60, `A fence of boards in the snow flickers no more than without it (${boards} pixels, with snow ${white})`)
  await p.keyboard.press('t')
  await p.evaluate(async () => {
    const { useView } = await import('/src/scene/camera.ts')
    useView.getState().setPeople(true)
    const s = window.__homescape.getState().layout
    s.setLook({ solar: 'none' })
    s.deleteRoom(s.layout.levels[0].rooms.find((r) => r.name === 'Snow yard').id)
    useView.getState().request({ kind: 'house' })
    window.__homescape.weatherPreview('clear', true)
  })
  await p.waitForTimeout(600)
  await p.evaluate(() => window.__homescape.weatherPreview(null))
  await quiet.evaluate((e) => e.remove())
}

// --- Storm: heavy rain, wind, lightning and a little later thunder ---
{
  await setWeather('weather.home', 'lightning-rainy', { temperature: 16, wind_speed: 20 })
  const t0 = await p.evaluate(() => Math.round(performance.now()))
  const f0 = (await weather()).flashes
  for (let i = 0; i < 300 && (await weather()).flashes === f0; i++) await p.waitForTimeout(100)
  await p.waitForTimeout(1200)
  const w = await weather()
  ok(w.sky === 'storm' && w.rain > 1000 && w.wind >= 0.6, `HA "lightning-rainy": storm, heavy rain, wind (${w.rain} drops, wind ${w.wind})`)
  ok(w.flashes > f0, `Lightning strikes (${w.flashes - f0} times, within ${((await p.evaluate(() => performance.now())) - t0) / 1000 | 0} s)`)
  ok(w.brightest > 0.3 && w.light.flash === 0, `The scene flashes bright for a moment at the lightning (peak ${w.brightest.toFixed(2)}, then ${w.light.flash})`)
  await p.waitForTimeout(2600)
  const thunder = (await snd()).log.filter((e) => e.name === 'thunder' && e.at >= t0)
  ok(thunder.length >= 1, `Thunder plays after the lightning (${thunder.length})`)
  await shot('storm')
}

// --- Fog: the surroundings sink into it, the home stays visible however large it is; wind: HA's wind speed tilts the precipitation ---
{
  await setWeather('weather.home', 'fog', { temperature: 9 })
  await p.waitForTimeout(7000)
  const l = await lighting()
  const w = await weather()
  ok(w.sky === 'fog' && !w.drawn && l.fog[1] < clear.fog[1] * 0.75, `HA "fog": the fog closes in (far limit ${clear.fog[1] | 0} -> ${l.fog[1] | 0} m), no precipitation`)
  await shot('fog')
  /** How much of the picture is fog at a distance (three.js: smoothstep from near to far) */
  const veil = ([near, far], d) => {
    const x = Math.min(1, Math.max(0, (d - near) / (far - near)))
    return x * x * (3 - 2 * x)
  }
  const look = async () => {
    const d = (await p.evaluate(() => window.__homescape.camera())).distance
    return { d, fog: (await lighting()).fog }
  }
  const small = await look()
  // A large house beside it: the camera looks at them from much farther away
  const ids = await p.evaluate(() => {
    const s = window.__homescape.getState().layout
    const ids = [0, 1].map((i) => s.addRoom({ name: `Fog hall ${i}`, floor: 'walnut', x: 20 + i * 22, z: 16, w: 22, d: 30 }))
    window.__homescape.focusRoom(ids[0])
    return ids
  })
  await p.waitForTimeout(2500)
  await p.evaluate(() => window.__homescape.focusRoom(null))
  await p.waitForTimeout(3500)
  const large = await look()
  await shot('fog-large')
  ok(large.d > small.d * 1.8, `A large home is seen from farther away (${small.d.toFixed(0)} m, ${large.d.toFixed(0)} m)`)
  for (const [name, v] of Object.entries({ small, large }))
    ok(veil(v.fog, v.d) < 0.25 && veil(v.fog, v.d * 1.2) < 0.4 && veil(v.fog, v.d * 2.2) > 0.8, `The ${name} home stands in a light haze, what lies behind it is gone (${[1, 1.2, 2.2].map((k) => Math.round(veil(v.fog, v.d * k) * 100)).join(', ')} % at 1, 1.2 and 2.2 times ${v.d.toFixed(0)} m)`)
  await p.evaluate((ids) => {
    for (const id of ids) window.__homescape.getState().layout.deleteRoom(id)
    window.__homescape.focusRoom(null)
  }, ids)
  await p.waitForTimeout(1500)
  await setWeather('weather.home', 'rainy', { temperature: 10, wind_speed: 60 })
  await p.waitForTimeout(800)
  ok((await weather()).wind === 1, 'HA wind speed 60 km/h: the rain tilts fully')
  // Wind from the north (wind_bearing 0): the precipitation drifts toward the south of the plan (the plan's north is Layout.up)
  await setWeather('weather.home', 'rainy', { temperature: 10, wind_speed: 30, wind_bearing: 0 })
  await p.waitForTimeout(800)
  const up = await p.evaluate(() => window.__homescape.getState().layout.layout.up ?? 0)
  const v = (await weather()).windVec
  const want = [-Math.sin((-up * Math.PI) / 180), Math.cos((-up * Math.PI) / 180)]
  const len = Math.hypot(v[0], v[1])
  ok(len > 1 && Math.abs(v[0] / len - want[0]) < 0.05 && Math.abs(v[1] / len - want[1]) < 0.05, `HA's wind direction (from the north) tilts the precipitation south (${v.map((n) => n.toFixed(2)).join(', ')})`)
  // HA's cloud coverage: cloudy but a sky 20% covered darkens only a little
  await setWeather('weather.home', 'cloudy', { temperature: 14, cloud_coverage: 20 })
  await p.waitForTimeout(5000)
  const c = (await weather()).light.cloud
  ok(c < 0.3, `HA cloud coverage 20%: the sky is barely overcast (${c.toFixed(2)}; cloudy without a coverage value is 0.75)`)
  await setWeather('weather.home', 'fog', { temperature: 9 })
  await p.waitForTimeout(500)
}

// --- Preview: a weather independent of HA is picked from the tile; Automatic returns to HA ---
{
  await p.click('#kpi-weather')
  await p.waitForSelector('[data-weather-picker]')
  ok((await p.$$('[data-weather-sky]')).length === 13, 'Clicking the tile shows Automatic and 12 weather options')
  await p.click('[data-weather-sky="hail"]')
  await p.waitForTimeout(1500)
  let w = await weather()
  ok(w.preview && w.sky === 'hail' && w.hail > 200, `Hail falls in the preview (${w.hail} pieces), HA's weather did not change (${(await p.evaluate(() => window.__homescape.entity('weather.home').state))})`)
  ok(/preview/.test(await tile()), 'The tile says it is in preview')
  await shot('preview')
  await p.click('[data-weather-sky="auto"]')
  await p.waitForTimeout(800)
  w = await weather()
  ok(!w.preview && w.sky === 'fog', `Automatic: the scene is back on HA's weather (${w.sky})`)
  await p.mouse.click(800, 600)
  await p.waitForTimeout(300)
  ok(!(await p.$('[data-weather-picker]')), 'Clicking outside closes the picker')
}

// --- Several weather entities: the chosen one is used ---
{
  await setWeather('weather.forecast_cottage', 'snowy', { temperature: -5 })
  await p.waitForTimeout(500)
  await p.click('#kpi-weather')
  await p.waitForSelector('[data-weather-picker]')
  ok((await p.$$('[data-weather-entity]')).length === 2, 'With two weather entities, both are listed in the picker')
  await p.click('[data-weather-entity="weather.forecast_cottage"]')
  await p.waitForTimeout(1200)
  const w = await weather()
  const pick = await p.evaluate(() => localStorage.getItem('homescape-weather-entity'))
  ok(w.sky === 'snow' && pick === 'weather.forecast_cottage', `The chosen entity's weather is in the scene (${w.sky}), the choice persists`)
  await p.click('[data-weather-entity="weather.forecast_cottage"]')
  await p.waitForTimeout(800)
  ok((await weather()).sky === 'fog', 'When the choice is cleared, the automatically chosen entity is used (weather.home)')
  await p.mouse.click(800, 600)
}

// --- Lite mode: precipitation is not drawn ---
{
  await setWeather('weather.home', 'pouring', { temperature: 11 })
  await p.waitForTimeout(1500)
  ok((await weather()).drawn, 'Precipitation is drawn in a downpour')
  await pickQuality(p, 'lite')
  await p.waitForSelector('body[data-ready="1"]')
  await p.waitForTimeout(1500)
  const w = await weather()
  ok(!w.drawn && w.rain === 0 && w.sky === 'pour', 'Precipitation is not drawn in lite mode (clouds and fog stay)')
  await pickQuality(p, 'auto')
  await p.waitForTimeout(1000)
}

ok(errors.length === 0, `No page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`)
await b.close()
console.log(failures ? `\n${failures} checks failed` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
