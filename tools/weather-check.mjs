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

// --- Storm: heavy rain, wind, lightning and a little later thunder ---
{
  await setWeather('weather.home', 'lightning-rainy', { temperature: 16, wind_speed: 20 })
  const t0 = await p.evaluate(() => Math.round(performance.now()))
  // Looked at in every frame: the flashes last half a second, which is only a few frames where a computer draws slowly
  const strike = await p.evaluate(async () => {
    const before = (await window.__homescape.weather()).flashes
    let peak = 0
    let flashes = 0
    for (let end = performance.now() + 60000; performance.now() < end; ) {
      await new Promise(requestAnimationFrame)
      const now = await window.__homescape.weather()
      if (!flashes && now.flashes > before) end = performance.now() + 700
      flashes = now.flashes - before
      peak = Math.max(peak, now.light.flash)
    }
    return { peak, flashes, seconds: Math.round(performance.now() / 1000) }
  })
  const w = await weather()
  ok(w.sky === 'storm' && w.rain > 1000 && w.wind >= 0.6, `HA "lightning-rainy": storm, heavy rain, wind (${w.rain} drops, wind ${w.wind})`)
  ok(strike.flashes > 0, `Lightning strikes (${strike.flashes} times, within ${strike.seconds - Math.round(t0 / 1000)} s)`)
  ok(strike.peak > 0.3, `The scene flashes bright for a moment at the lightning (peak ${strike.peak.toFixed(2)})`)
  await p.waitForTimeout(2600)
  const thunder = (await snd()).log.filter((e) => e.name === 'thunder' && e.at >= t0)
  ok(thunder.length >= 1, `Thunder plays after the lightning (${thunder.length})`)
  await shot('storm')
}

// --- Fog: the fog closes in; wind: HA's wind speed tilts the precipitation ---
{
  await setWeather('weather.home', 'fog', { temperature: 9 })
  await p.waitForTimeout(5000)
  const l = await lighting()
  const w = await weather()
  ok(w.sky === 'fog' && !w.drawn && l.fog[1] < clear.fog[1] * 0.6, `HA "fog": the fog closes in (far limit ${clear.fog[1] | 0} -> ${l.fog[1] | 0} m), no precipitation`)
  await shot('fog')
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
