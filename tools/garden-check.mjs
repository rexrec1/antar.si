// The garden through the year (user request, December 2026: "trees blossom in spring, turn yellow in autumn and lose their
// leaves in winter"): which time of the year it is by the date and the place of the home, what trees, lawn and the ground below
// them look like, the setting, the pictures of the build bar, what is heard and seen only in the warm months, and that all of
// it costs no frames and does not flicker. Run with the dev server open: `npm run check:garden`
import { chromium } from 'playwright'
import { daytime } from './daytime.mjs'
import { openSettings } from './settings.mjs'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'

let failures = 0
const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}
const b = daytime(await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }))
const errors = []
const device = async ({ width = 1000, height = 620, store = {}, reducedMotion = 'no-preference' } = {}) => {
  const ctx = await b.newContext({ viewport: { width, height }, locale: 'en', reducedMotion })
  await ctx.addInitScript((store) => {
    if (localStorage.getItem('homescape-lang')) return
    for (const [k, v] of Object.entries({ 'homescape-lang': 'en', 'homescape-quality': 'standard', 'homescape-hint-controls': '1', 'homescape-people': '0', ...store })) localStorage.setItem(k, v)
  }, store)
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(BASE)
  await p.waitForSelector('body[data-ready="1"]')
  return p
}
/** A busy computer draws the page slowly: waits for what should be there instead of a fixed time */
const until = async (p, fn, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await p.waitForTimeout(100)) {
    const got = await fn()
    if (got) return got
  }
  return null
}
/** Two frames later whatever was asked for is on the screen */
const drawn = (p, ms = 250) => p.evaluate((ms) => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, ms)))), ms)
const garden = (p, to) => p.evaluate((to) => window.__homescape.garden(to ?? undefined), to)

/* ---------- a small garden: five broadleaf trees, a pine, a house and a glazed yard with grass in it ---------- */
const item = (id, kind, x, z, rest = {}) => ({ id, kind, x, z, rot: 0, entityId: null, ...rest })
const TREES = { oak: -8, maple: -4, blossom: 0, fruit: 4, birch: 8 }
const PLAN = {
  version: 1,
  levels: [
    {
      id: 'g0',
      name: '',
      elevation: 0,
      rooms: [
        { id: 'g-lawn', name: 'Lawn', x: -12, z: -4, w: 24, d: 14, floor: 'grass', areaId: null, type: 'garden' },
        { id: 'g-yard', name: 'Indoor garden', x: 12, z: 0, w: 4, d: 4, floor: 'grass', areaId: null },
        { id: 'g-path', name: 'Path', x: -12, z: 10, w: 24, d: 2, floor: 'paving', areaId: null, type: 'garden' },
        { id: 'g-pond', name: 'Pond', x: -12, z: 14, w: 3, d: 3, floor: 'water', areaId: null, type: 'garden' },
      ],
      items: [
        ...Object.entries(TREES).map(([variant, x]) => item(`g-${variant}`, 'tree', x, 0, { variant })),
        item('g-pine', 'tree', 2, 5, { variant: 'pine' }),
        item('g-edge', 'tree', 11, 3, { variant: 'maple' }),
        item('g-street', 'streetTree', 6, 10.8, { variant: 'round' }),
        item('g-bed', 'flowerBed', -2, 7, { len: 2.4, variant: 'wood' }),
      ],
    },
  ],
  unplaced: [],
}
/** Without the pond, whose water keeps moving */
const DRY = { ...PLAN, levels: [{ ...PLAN.levels[0], rooms: PLAN.levels[0].rooms.filter((r) => r.floor !== 'water') }] }
const plant = async (p, plan = PLAN) => {
  await p.evaluate((plan) => window.__homescape.getState().layout.setLayout(plan), plan)
  await p.addStyleTag({ content: '#hide-ui, body *:not(canvas):not(:has(canvas)) { visibility: hidden !important }' })
  await p.evaluate(() => window.__homescape.setTheme('day'))
  await p.waitForTimeout(700)
}
/** Camera and target; where nothing moves no frame would be drawn by itself */
const turnTo = (p, at) =>
  p.evaluate(async (at) => {
    ;(await import('/src/scene/camera.ts')).cameraApi.look(...at)
    ;(await import('/src/scene/frame.ts')).kick()
  }, at)
const look = async (p, at) => {
  await turnTo(p, at)
  await drawn(p, 700)
}
/**
 * Round spots on the screen ([x, y, z, radius] in m): their mean color, how many of their pixels are orange, red or yellow like
 * fallen leaves, and how much darker they are than the light floor behind them (seen at `behind`): how dense a crown is
 */
const spots = async (p, list, behind = [-2, 5.2, 0, 0.3]) => {
  const at = await p.evaluate((list) => list.map(([x, y, z, r]) => [window.__homescape.project(x, y, z), window.__homescape.project(x, y + r, z)]), [behind, ...list])
  const png = (await p.screenshot()).toString('base64')
  return p.evaluate(
    async ([b64, at]) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob())
      const g = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height }).getContext('2d')
      g.drawImage(bmp, 0, 0)
      let back = 0
      const out = at.map(([c, top]) => {
        const R = Math.max(4, Math.abs(top.y - c.y))
        if (c.x < R || c.y < R || c.x > bmp.width - R || c.y > bmp.height - R) throw new Error(`a spot is outside of the picture: ${Math.round(c.x)}, ${Math.round(c.y)}`)
        const x0 = Math.round(c.x - R)
        const y0 = Math.round(c.y - R)
        const n = Math.ceil(R * 2)
        const d = g.getImageData(x0, y0, n, n).data
        const sum = [0, 0, 0]
        let all = 0
        let leaves = 0
        let dark = 0
        for (let j = 0; j < n; j++)
          for (let i = 0; i < n; i++) {
            if (Math.hypot(i - R, j - R) > R) continue
            const o = (j * n + i) * 4
            all += 1
            // Orange, red or yellow: leaves on a lawn or on stone
            if (d[o] > d[o + 1] + 12 && d[o] > d[o + 2] + 55) leaves += 1
            const light = d[o] + d[o + 1] + d[o + 2]
            if (back) dark += Math.max(0, back - light) / back
            for (let k = 0; k < 3; k++) sum[k] += d[o + k]
          }
        const c3 = sum.map((v) => Math.round(v / all))
        back ||= c3[0] + c3[1] + c3[2]
        return { dense: dark / all, leaves: leaves / all, c: c3 }
      })
      return out.slice(1)
    },
    [png, at],
  )
}
const pct = (v) => `${Math.round(v * 100)}%`

/* ---------- which time of the year it is ---------- */
const dates = async () => {
  const p = await device({ store: { 'homescape-quality': 'lite' } })
  ok((await garden(p)).phase === null, 'An automated browser sees the garden without seasons')
  const at = async (day, latitude) => (await garden(p, { now: new Date(`2027-${day}T12:00:00`).getTime(), latitude })).phase
  const year = async (days, latitude) => {
    const out = []
    for (const d of days) out.push(await at(d, latitude))
    return out.join(' ')
  }
  const home = await year(['01-10', '03-15', '04-15', '05-20', '07-15', '09-20', '10-20', '11-15', '12-24'], 46)
  ok(home === 'winter buds bloom spring summer late autumn fall winter', `In the middle of Europe the year goes from bare trees over blossom and green to autumn (${home})`)
  const north = [await at('04-15', 60), await at('09-25', 60), await at('11-15', 60)].join(' ')
  ok(north === 'buds autumn winter', `Toward the pole spring comes later and autumn earlier (${north})`)
  const south = [await at('01-10', -34), await at('07-10', -34), await at('10-10', -34), await at('05-05', -34)].join(' ')
  ok(/^summer winter (bloom|spring) (autumn|fall)$/.test(south), `South of the equator the year is turned around (${south})`)
  const tropics = await year(['01-10', '04-15', '07-15', '10-20'], 1.3)
  ok(tropics === 'summer summer summer summer', 'Near the equator it stays green')
  await p.evaluate(() => window.__homescape.fakeLive())
  await garden(p, { now: new Date('2027-01-10T12:00:00').getTime() })
  const zone = (latitude) => p.evaluate((latitude) => window.__homescape.fakeEntity({ entity_id: 'zone.home', state: '0', attributes: { friendly_name: 'Home', latitude, longitude: 14.5 }, last_changed: '', last_updated: '' }), latitude)
  await zone(-33.9)
  ok(Boolean(await until(p, async () => (await garden(p)).phase === 'summer')), "The place of the home comes from Home Assistant's own zone: in Sydney January is summer")
  await zone(46.05)
  ok(Boolean(await until(p, async () => (await garden(p)).phase === 'winter')), 'In Ljubljana it is winter then')
  await p.context().close()
}

/* ---------- what it looks like ---------- */
const picture = async () => {
  const p = await device({ store: { 'homescape-street': JSON.stringify({ cars: false, walkers: false, kids: false }) } })
  await plant(p)
  const crowns = [...Object.values(TREES).map((x) => [x, 3, 0, 0.95]), [2, 1.5, 5, 0.4]]
  const names = [...Object.keys(TREES), 'pine']
  const seen = {}
  await look(p, [0, 3.2, 21, 0, 2.6, 0])
  for (const phase of ['winter', 'bloom', 'summer', 'autumn', 'fall']) {
    await garden(p, { phase })
    await drawn(p, 700)
    const s = await spots(p, crowns)
    seen[phase] = Object.fromEntries(names.map((n, i) => [n, s[i]]))
  }
  const broad = Object.keys(TREES)
  const all = (fn) => broad.every(fn)
  const say = (phase, fn) => broad.map((n) => `${n} ${fn(seen[phase][n])}`).join(', ')
  ok(all((n) => seen.winter[n].dense < seen.summer[n].dense * 0.7 && seen.winter[n].dense > 0.05), `In winter one sees through the bare crowns, in summer they are full (${say('winter', (s) => pct(s.dense))} against ${say('summer', (s) => pct(s.dense))})`)
  ok(all((n) => seen.summer[n].c[1] > seen.summer[n].c[0] + 8), `Green in summer (${say('summer', (s) => s.c)})`)
  ok(all((n) => seen.winter[n].c[1] <= seen.winter[n].c[0] + 3), `Nothing green on them in winter (${say('winter', (s) => s.c)})`)
  ok(all((n) => (n === 'fruit' ? seen.autumn[n].c[0] > seen.summer[n].c[0] + 25 : seen.autumn[n].c[0] > seen.autumn[n].c[1] + 12) && seen.autumn[n].leaves > 0.25), `Yellow, orange and red in autumn (${say('autumn', (s) => s.c)})`)
  const [pink, white] = [seen.bloom.blossom.c, seen.bloom.fruit.c]
  ok(pink[0] > pink[1] + 12 && pink[2] >= pink[1] - 6 && Math.min(...white) > 120 && Math.max(...white) - Math.min(...white) < 40, `In April the cherry blossoms pink and the apple tree white (${pink} and ${white})`)
  ok(all((n) => seen.fall[n].leaves < seen.autumn[n].leaves * 0.75 && seen.fall[n].leaves > 0.01), `In November most of the leaves are down (${say('fall', (s) => pct(s.leaves))} of the crown is colored, ${say('autumn', (s) => pct(s.leaves))} in October)`)
  const pine = Object.values(seen).map((s) => s.pine.c)
  ok(pine.every((c) => c.every((v, k) => Math.abs(v - pine[0][k]) < 7) && c[1] > c[0]), `The pine stays as it is all year (${pine.join(' / ')})`)

  // The ground, from above: under the maple, far from every tree, on the path below the linden, and indoors next to a maple
  const ground = [[-4, 0, 1.6, 0.5], [-6, 0, 7.4, 0.5], [4.9, 0, 11.3, 0.35], [12.7, 0, 2.6, 0.35]]
  await look(p, [2, 21, 24, 2, 0, 5])
  const floor = {}
  for (const phase of ['summer', 'autumn', 'winter']) {
    await garden(p, { phase })
    await drawn(p, 700)
    floor[phase] = await spots(p, ground)
  }
  const [maple, far, path, indoors] = [0, 1, 2, 3].map((i) => Object.fromEntries(Object.entries(floor).map(([k, v]) => [k, v[i]])))
  ok(maple.summer.leaves < 0.01 && maple.autumn.leaves > 0.12 && maple.winter.leaves < maple.autumn.leaves / 2, `Fallen leaves lie under the trees (${pct(maple.summer.leaves)} in summer, ${pct(maple.autumn.leaves)} in autumn, ${pct(maple.winter.leaves)} left in winter)`)
  ok(far.autumn.leaves < 0.01, `None far from them (${pct(far.autumn.leaves)})`)
  ok(path.autumn.leaves > 0.05 && path.summer.leaves < 0.01, `On paths too (${pct(path.autumn.leaves)})`)
  ok(indoors.autumn.leaves < 0.01, `And none on the floor of a room, though a tree stands right next to it (${pct(indoors.autumn.leaves)})`)
  const dull = (c) => c[1] - c[2]
  ok(far.summer.c[1] > far.summer.c[0] + 15 && far.winter.c[1] - far.winter.c[0] < far.summer.c[1] - far.summer.c[0] - 12 && dull(far.winter.c) < dull(far.summer.c), `The lawn is fresh in summer and dull in winter (${far.summer.c} and ${far.winter.c})`)
  await garden(p, { phase: 'autumn' })
  await p.evaluate(() => window.__homescape.weatherPreview('snow', true))
  await p.waitForTimeout(600)
  await p.evaluate(() => window.__homescape.weatherPreview('cloudy'))
  await drawn(p, 900)
  const snow = (await spots(p, ground))[0]
  ok(snow.leaves < 0.02, `Snow covers them (${pct(snow.leaves)})`)
  await p.context().close()
}

/* ---------- the setting ---------- */
const setting = async () => {
  let p = await device({ store: { 'homescape-quality': 'lite' } })
  const look = () => p.evaluate(() => window.__homescape.getState().layout.layout.look ?? {})
  await garden(p, { now: new Date('2027-07-15T12:00:00').getTime(), latitude: 46 })
  await openSettings(p, 'look')
  ok(/Automatic: Summer/.test(await p.innerText('#settings-garden [data-garden="auto"]')), 'The setting says which season it is by the date')
  await p.click('#settings-garden [data-garden="autumn"]')
  ok((await garden(p)).phase === 'autumn' && (await look()).garden === 'autumn', 'A season picked in the settings stays, and it belongs to the plan: every device shows the same')
  ok((await p.getAttribute('#settings-garden [data-garden="autumn"]', 'aria-pressed')) === 'true' && (await p.getAttribute('#settings-garden [data-garden="auto"]', 'aria-pressed')) === 'false', 'The picked one is marked')
  await p.click('#settings-close')
  await p.evaluate(() => window.__homescape.setMode('edit'))
  await p.locator('#exterior-garden [data-garden="winter"]').click()
  ok((await garden(p)).phase === 'winter', 'The exterior of the house has the same choice in edit mode')
  await p.keyboard.press('Control+z')
  ok(Boolean(await until(p, async () => (await garden(p)).phase === 'autumn')), 'Undo takes it back')
  await p.evaluate(() => window.__homescape.setMode('view'))
  await p.waitForTimeout(600)
  await p.reload()
  await p.waitForSelector('body[data-ready="1"]')
  await garden(p, { now: new Date('2027-07-15T12:00:00').getTime(), latitude: 46 })
  ok((await garden(p)).phase === 'autumn', 'It is still there after a reload')
  await openSettings(p, 'look')
  await p.click('#settings-garden [data-garden="auto"]')
  ok((await garden(p)).phase === 'summer', 'Automatic goes by the date again')
  await p.context().close()
}

/* ---------- the build bar ---------- */
const cards = async () => {
  const card = async (phase) => {
    const p = await device({ store: { 'homescape-quality': 'lite' } })
    if (phase) await garden(p, { phase })
    await p.evaluate((plan) => window.__homescape.getState().layout.setLayout(plan), DRY)
    await p.evaluate(() => window.__homescape.setMode('edit'))
    await p.fill('#build-search', 'tree')
    const src = await until(p, () => p.evaluate(() => [...document.querySelectorAll('button')].find((e) => /^Tree\b/.test(e.innerText.trim()) && e.querySelector('img'))?.querySelector('img').src ?? null), 40_000)
    // The leaves stir a little, so two pictures of the same tree are not equal: how full it is and its color
    const seen = await p.evaluate(async (src) => {
      const bmp = await createImageBitmap(await (await fetch(src)).blob())
      const g = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height }).getContext('2d')
      g.drawImage(bmp, 0, 0)
      const d = g.getImageData(0, 0, bmp.width, bmp.height).data
      const sum = [0, 0, 0, 0]
      for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 4; k++) sum[k] += k < 3 ? (d[i + k] * d[i + 3]) / 255 : d[i + 3] / 255
      return { full: (sum[3] / d.length) * 4, c: sum.slice(0, 3).map((v) => Math.round(v / sum[3])) }
    }, src)
    await p.context().close()
    return seen
  }
  const [plain, winter] = [await card(null), await card('winter')]
  ok(Math.abs(plain.full - winter.full) < 0.02 && plain.c.every((v, k) => Math.abs(v - winter.c[k]) < 5) && winter.c[1] > winter.c[0] + 10, `The pictures of the build bar show a tree in its best look all year (${pct(plain.full)} of the card, ${plain.c}; in winter ${pct(winter.full)}, ${winter.c})`)
}

/* ---------- what lives in it ---------- */
const life = async () => {
  const p = await device({ store: { 'homescape-quality': 'lite' } })
  await plant(p)
  const picks = (warm) =>
    p.evaluate(async (warm) => {
      const { pickVisitor } = await import('/src/model/pets.ts')
      const level = window.__homescape.getState().layout.layout.levels[0]
      return [...new Set(Array.from({ length: 200 }, (_, i) => pickVisitor(level, false, () => (i + 0.5) / 200, warm)))]
    }, warm)
  const [warm, cold] = [await picks(true), await picks(false)]
  ok(warm.includes('butterflies') && !cold.includes('butterflies') && cold.length === warm.length - 1, `Butterflies come only in the warm part of the year (${cold.join(', ')} in the cold one)`)
  await p.evaluate(() => {
    window.__homescape.setTheme('night')
    document.querySelector('#sound-toggle').click()
  })
  await p.evaluate(() => window.__homescape.soundUnlock())
  const voices = async () => (await p.evaluate(() => window.__homescape.sound())).wanted.map((w) => w.voice)
  await garden(p, { phase: 'summer' })
  ok(Boolean(await until(p, async () => { const v = await voices(); return v.includes('crickets') && v.includes('frogs') })), 'On a summer night crickets chirp and frogs croak at the pond')
  await garden(p, { phase: 'winter' })
  ok(Boolean(await until(p, async () => { const v = await voices(); return v.includes('night') && !v.includes('crickets') && !v.includes('frogs') })), 'In winter both are silent')
  await p.context().close()
}

/* ---------- a quiet picture ---------- */
const calm = async () => {
  const p = await device({ store: { 'homescape-street': JSON.stringify({ cars: false, walkers: false, kids: false }) } })
  await plant(p, DRY)
  await garden(p, { phase: 'autumn' })
  await drawn(p, 500)
  ok((await garden(p)).air > 0, `In autumn leaves are on their way down (${(await garden(p)).air})`)
  await look(p, [0, 26, 34, 0, 1.5, 2])
  // Passing animals and other movement ask for frames by themselves; the leaves do not
  const frames = async () => {
    await p.waitForTimeout(1500)
    const from = await p.evaluate(() => window.__homescape.perf())
    await p.waitForTimeout(2500)
    const to = await p.evaluate(() => window.__homescape.perf())
    return to.ambient ? null : to.frames - from.frames
  }
  const quiet = await until(p, async () => { const n = await frames(); return n === null ? null : { n } }, 40_000)
  ok(quiet && quiet.n <= 2, `They ask for no frames of their own: nothing is drawn while nothing else moves (${quiet?.n} frames in 2.5 s)`)
  await p.context().close()

  const still = await device({ reducedMotion: 'reduce' })
  await plant(still, DRY)
  await garden(still, { phase: 'autumn' })
  await drawn(still, 500)
  const g = await garden(still)
  ok(g.litter && g.air === 0, 'With reduced motion no leaves fall, those on the ground stay')
  await still.context().close()
}

/* ---------- branches thinner than a pixel ---------- */
const branches = async () => {
  const p = await device({ width: 900, height: 520, store: { 'homescape-street': JSON.stringify({ cars: false, walkers: false, kids: false }) } })
  await plant(p, DRY)
  const width = () => p.evaluate(() => Math.max(...[...document.querySelectorAll('canvas')].map((c) => c.width)))
  let full = 0
  /** Five pictures while the camera turns by a hair's breadth. A passing animal keeps the picture going, the falling leaves with it, and those are no flicker: taken again without it */
  const turn = async (again = 12) => {
    const pics = []
    let passing = false
    for (let i = 0; i < 5; i++) {
      const a = i * 0.0012
      await turnTo(p, [34 * Math.sin(a), 26, 34 * Math.cos(a), 0, 1.5, 0])
      // The resolution drops while the camera moves: wait until it is back and drawn
      await p.waitForTimeout(450)
      full = Math.max(full, await width())
      for (let k = 0; k < 80 && (await width()) < full; k++) await p.waitForTimeout(100)
      await drawn(p, 120)
      pics.push((await p.screenshot()).toString('base64'))
      passing ||= Boolean((await p.evaluate(() => window.__homescape.perf())).ambient)
    }
    return passing && again ? turn(again - 1) : pics
  }
  /** Pixels that go dark and bright again in them */
  const flicker = async () =>
    p.evaluate(async (pics) => {
      let gray = []
      for (const b64 of pics) {
        const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob())
        const g = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height }).getContext('2d')
        g.drawImage(bmp, 0, 0)
        const d = g.getImageData(0, 0, bmp.width, bmp.height).data
        gray.push(Float32Array.from({ length: d.length / 4 }, (_, i) => (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3))
      }
      let n = 0
      for (let i = 0; i < gray[0].length; i++) {
        let s = 0
        for (let k = 1; k < 4; k++) s += Math.abs(gray[k - 1][i] - 2 * gray[k][i] + gray[k + 1][i])
        if (s / 3 > 25) n += 1
      }
      return n
    }, await turn())
  const turned = {}
  for (const phase of ['summer', 'winter', 'autumn']) {
    await garden(p, { phase })
    await drawn(p, 500)
    turned[phase] = await flicker()
  }
  await garden(p, { phase: 'winter' })
  await p.evaluate(() => window.__homescape.weatherPreview('snow', true))
  await p.waitForTimeout(500)
  await p.evaluate(() => window.__homescape.weatherPreview('cloudy'))
  await p.waitForTimeout(1200)
  turned.snow = await flicker()
  ok(turned.winter < turned.summer * 1.2 + 40 && turned.autumn < turned.summer * 1.35 + 40, `Bare branches and fallen leaves flicker no more than a green garden while the camera turns (${turned.summer} pixels in summer, ${turned.winter} in winter, ${turned.autumn} in autumn)`)
  ok(turned.snow < turned.summer * 1.35 + 60, `Nor do branches with snow on them (${turned.snow})`)
  await p.context().close()
}

const parts = { dates, picture, setting, cards, life, calm, branches }
const only = process.argv.slice(2)
for (const [name, run] of Object.entries(parts)) if (!only.length || only.includes(name)) await run()

ok(!errors.length, `No console errors${errors.length ? `: ${errors[0]}` : ''}`)
await b.close()
console.log(failures ? `\n${failures} checks failed` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
