// The kitchen (user request, January 2027: "rework the kitchen units, there are only three of them"): counters, islands and wall
// cabinets made of elements that are chosen on a card which shows the front of the kitchen, or with a press in the home; every card of
// the Kitchen tab; pieces that stick together and take the look of the kitchen they join; one look for all of it; doors and drawers that
// open one by one; wall cabinets that go with a wall that is cut away; lamps, hob, oven, dishwasher and hood that show what is bound to
// them; where people stand; plans of older versions; the automatic plan; a phone.
// Run with the dev server open: `npm run check:kitchen`, one part alone: `-- model`, `-- card`, `-- place`, `-- doors`, `-- walls`,
// `-- life`, `-- plans` or `-- phone`
import { chromium } from 'playwright'
import { daytime } from './daytime.mjs'
import { roofOff } from './roof-off.mjs'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'
const part = process.argv[2]
const wanted = (name) => !part || part === name
let failures = 0
const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}
const b = daytime(roofOff(await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })))
const errors = []

/* ---------- a home with three rooms ---------- */

const room = (id, name, x, z, w, d) => ({ id, name, x, z, w, d, floor: 'tile', areaId: null })
const item = (id, kind, x, z, rot = 0, more = {}) => ({ id, kind, x, z, rot, entityId: null, ...more })
const LED = 'light.t_kitchen_led'
const HOB = 'sensor.t_hob_power'
const HOOD = 'fan.t_cooker_hood'
const PLAN = {
  version: 1,
  levels: [
    {
      id: 'l0',
      name: 'Home',
      rooms: [room('k', 'Kitchen', 0, 0, 9, 5), room('b', 'Bare room', 9, 0, 6, 5), room('s', 'Second kitchen', 0, 5, 15, 4), room('n', 'Kitchenette', 0, 9, 2.4, 3)],
      items: [
        // A row of elements with wall cabinets, an old counter that knows nothing of them, an island
        item('c', 'kitchenCounter', 2, 0.36, 0, { len: 2.4, body: '#3f5747', top: '#f1f0ed', kitchen: { base: ['drawers', 'sink', 'drawers', 'hob'], wall: ['door', 'glass', 'none', 'hood'], front: 'shaker', metal: 'brass' } }),
        item('old', 'kitchenCounter', 6.5, 0.36, 0, { len: 2 }),
        item('island', 'kitchenIsland', 3, 3.2, 0, { len: 2 }),
        // On the wall between the two kitchens: a wall cabinet, a cooker with a hood, a corner
        item('w', 'wallCabinet', 2, 5.24, 0, { len: 1.2, kitchen: { wall: ['door', 'glass'] } }),
        item('stove', 'stove', 4, 5.37, 0, { entityId: 'sensor.t_cooker_power' }),
        item('h', 'cookerHood', 4, 5.31, 0, { len: 0.75 }),
        // From wall to wall
        item('n1', 'kitchenCounter', 1.2, 9.36, 0, { len: 2.28, kitchen: { base: ['drawers', 'sink', 'hob'], wall: ['door', 'door', 'hood'] } }),
        item('L', 'kitchenCounter', 13.15, 5.36, 0, { variant: 'lRight', len: 3.6, len2: 1.8, kitchen: { base: ['doors', 'dishwasher', 'oven', 'drawers', 'doors'], wall: ['none', 'none', 'none', 'none', 'none'], right: ['drawers', 'doors'] } }),
      ],
    },
  ],
}

/** A page with a plan in its browser; version: of the plan's format */
const open = async ({ size = [1400, 900], phone = false, plan = PLAN, version = 11, mode = 'view' } = {}) => {
  const c = await b.newContext({ viewport: { width: size[0], height: size[1] }, locale: 'en', ...(phone ? { hasTouch: true, isMobile: true } : {}) })
  await c.addInitScript(
    ([layout, version]) => {
      for (const [k, v] of Object.entries({ 'homescape-lang': 'en', 'homescape-quality': 'lite', 'homescape-hint-controls': '1', 'homescape-hint-touch': '1', 'homescape-labels': '0', 'homescape-names': '0' })) localStorage.setItem(k, v)
      if (!localStorage.getItem('homescape-layout-v1')) localStorage.setItem('homescape-layout-v1', JSON.stringify({ state: { layout, levelId: layout.levels[0].id, theme: 'day', unplaced: [], homes: [], homeId: '' }, version }))
    },
    [plan, version],
  )
  const p = await c.newPage()
  p.setDefaultTimeout(12_000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(BASE)
  await p.waitForSelector('body[data-ready="1"]', { timeout: 60_000 })
  await p.evaluate((mode) => window.__homescape.setMode(mode), mode)
  await p.waitForTimeout(500)
  return p
}
const items = (p) => p.evaluate(() => window.__homescape.getState().layout.layout.levels[0].items)
const the = async (p, id) => (await items(p)).find((i) => i.id === id)
/** A point of an item (its own frame) on the screen */
const at = async (p, id, lx, y, lz) => {
  const i = await the(p, id)
  return p.evaluate(([x, y, z]) => window.__homescape.project(x, y, z), [i.x + lx * Math.cos(i.rot) + lz * Math.sin(i.rot), y, i.z - lx * Math.sin(i.rot) + lz * Math.cos(i.rot)])
}
const notice = (p) => p.$$eval('[role="status"]', (all) => all.map((e) => e.textContent).join(' '))
const near = (x, y, by = 0.011) => Math.abs(x - y) <= by

/* ---------- the rules, without a picture ---------- */

if (wanted('model')) {
  const p = await open({ mode: 'edit' })
  const m = await p.evaluate(async () => {
    const [K, rules, geo, cat, containers] = await Promise.all(['kitchen', 'rules', 'geometry', 'catalog', 'containers'].map((f) => import(`/src/model/${f}.ts`)))
    const lv = window.__homescape.getState().layout.layout.levels[0]
    const get = (id) => lv.items.find((i) => i.id === id)
    const old = get('old')
    const runs = K.kitchenRuns(lv.items, old)[0].sections

    // Every card of the Kitchen tab in the bare room: against its back wall, or in the middle
    const kinds = Object.keys(cat.CATALOG).filter((k) => cat.CATALOG[k].group === 'kitchen')
    const cards = [...kinds.map((kind) => ({ name: kind, kind, extra: cat.PLACED_AS[kind] ?? {} })), ...cat.ITEM_PRESETS.filter((c) => kinds.includes(c.kind)).map((c) => ({ name: c.id, kind: c.kind, extra: c.extra }))]
    const bare = { ...lv, items: [] }
    const refused = cards.flatMap(({ name, kind, extra }) => {
      const [w, d] = cat.sizeOf(kind, extra.len, extra.len2)
      const snap = cat.CATALOG[kind].wall ? geo.wallSnap(lv.rooms, 12, 0.6, kind === 'kitchenCounter' ? 0.6 : d, 1, w) : null
      const r = rules.checkItem(bare, { kind, x: snap?.x ?? 12, z: snap?.z ?? 2.5, rot: snap?.rot ?? 0, ...extra }, undefined, Boolean(snap))
      return r.ok ? [] : [`${name}: ${r.reason}`]
    })

    // Rows of every length: no gap between two elements, none of no width
    const bad = []
    const units = K.BASE_UNITS.map(([id]) => id)
    for (let n = 1; n <= 8; n++)
      for (let len = 0.3; len <= 5; len += 0.13) {
        const list = Array.from({ length: n }, (_, i) => units[(i * 7 + n * 3) % units.length])
        const s = K.layUnits(K.fitUnits(list, len), -len / 2, len / 2)
        const ends = s.map((u) => [u.x - u.w / 2, u.x + u.w / 2])
        if (!s.length || s.some((u) => !(u.w > 0.14)) || Math.abs(ends[0][0] + len / 2) > 1e-6 || Math.abs(ends.at(-1)[1] - len / 2) > 1e-6 || ends.some((e, i) => i && Math.abs(e[0] - ends[i - 1][1]) > 1e-6)) bad.push(`${n} in ${len.toFixed(2)} m`)
      }

    // What opens where one presses is the element whose space lies behind that spot
    const wrong = ['c', 'old', 'island', 'w', 'L'].flatMap((id) => {
      const it = get(id)
      return (containers.interiorOf(it) ?? []).flatMap((comp) => {
        // (the front of a row that runs along another wall lies beside its space)
        const [x, z] = comp.turn ? [comp.cx + 0.3 * Math.sin(comp.turn), comp.cz + 0.3 * Math.cos(comp.turn)] : [comp.cx, 0.3]
        const unit = K.unitAt(lv.items, it, x, comp.y + Math.min(0.1, comp.h / 2), it.kind === 'wallCabinet' || comp.y > 1.4 ? 0 : z)
        return comp.unit && unit !== comp.unit && unit !== null ? [`${id} ${comp.unit} -> ${unit}`] : []
      })
    })

    // A window above the counter: no wall cabinet and no hood before it
    const window2 = { id: 'win', kind: 'window', x: 2.6, z: 0.21, rot: 0, len: 1.1 }
    const before = K.wallSections(get('c'), K.kitchenRuns(lv.items, get('c'))[0], K.wallTaken(lv.items, get('c'))).map((s) => s.type)
    const after = K.wallSections(get('c'), K.kitchenRuns(lv.items, get('c'))[0], K.wallTaken([...lv.items, window2], get('c'))).map((s) => s.type)

    // A free place below the worktop: a washing machine goes there, a fridge is too high, elsewhere the counter is in the way
    const gap = { id: 'g', kind: 'kitchenCounter', x: 12, z: 0.36, rot: 0, entityId: null, len: 2, kitchen: { base: ['doors', 'gap', 'drawers'], wall: ['none', 'none', 'none'] } }
    const free = K.kitchenRuns([gap], gap)[0].sections[1]
    const with1 = { ...lv, items: [gap] }
    const put = (kind, x) => rules.checkItem(with1, { kind, x, z: 0.36, rot: 0 }, undefined, true).ok
    return {
      old: { sections: runs.map((s) => s.type), sink: runs.find((s) => s.type === 'sink')?.x, width: runs.reduce((n, s) => n + s.w, 0), wall: K.unitsOf(lv.items, old).wall, stored: old.kitchen ?? null },
      cards: cards.length,
      refused,
      bad,
      wrong,
      before,
      after,
      gap: [put('washer', 12 + free.x), put('fridge', 12 + free.x), put('washer', 12 - 0.7)],
    }
  })
  ok(m.old.stored === null && m.old.sections.includes('sink') && near(m.old.sink, 0) && near(m.old.width, 2) && m.old.wall.every((w) => w === 'door'), `A counter of an older plan looks as it did, the sink in its middle and cabinets on the wall, and nothing is written to it (${m.old.sections.join(', ')})`)
  ok(m.cards >= 40 && !m.refused.length, `Each of the ${m.cards} cards of the Kitchen tab can stand in a bare room${m.refused.length ? `: ${m.refused.join('; ')}` : ''}`)
  ok(!m.bad.length, `A row of any length is filled from end to end, whatever its elements are${m.bad.length ? `: ${m.bad.slice(0, 6).join('; ')}` : ''}`)
  ok(!m.wrong.length, `The door or drawer that opens belongs to the space behind the spot that is pressed${m.wrong.length ? `: ${m.wrong.slice(0, 6).join('; ')}` : ''}`)
  ok(m.before.join() === 'door,glass,none,hood' && m.after[0] === 'door' && m.after.at(-1) !== 'door' && m.after.filter((t) => t !== 'none').length < 3, `A window leaves no wall cabinet or hood before it (${m.before.join(', ')} -> ${m.after.join(', ')})`)
  ok(m.gap[0] && !m.gap[1] && !m.gap[2], `Below the worktop a washing machine goes into the free place, a fridge does not, and beside it the counter is in the way (${m.gap.join(', ')})`)
  await p.context().close()
}

/* ---------- the card ---------- */

if (wanted('card')) {
  const p = await open({ mode: 'edit' })
  const select = async (id) => {
    await p.evaluate((id) => window.__homescape.select({ type: 'item', id }), id)
    await p.waitForSelector('#kitchen-units')
    await p.waitForTimeout(250)
  }
  const base = async (id) => (await the(p, id)).kitchen?.base?.join()
  const undo = () => p.evaluate(() => window.__homescape.getState().layout.undo())
  await p.evaluate(() => window.__homescape.focusRoom('k'))
  await select('c')
  const shown = await p.$$eval('#kitchen-units [data-unit]', (all) => all.map((e) => e.getAttribute('aria-label')))
  ok(shown.length === 8 && ['Element 2: Sink', 'Element 4: Hob', 'Above element 2: Glass doors', 'Above element 4: Built-in hood'].every((s) => shown.includes(s)), `The card shows the front of the kitchen, the elements below and above (${shown.join(' | ')})`)
  await p.click('[data-unit="base:2"]')
  await p.click('[data-unit-type="wine"]')
  ok((await base('c')) === 'drawers,sink,wine,hob', `An element becomes another one (${await base('c')})`)
  await p.click('#unit-left')
  const moved = await the(p, 'c')
  ok(moved.kitchen.base.join() === 'drawers,wine,sink,hob' && moved.kitchen.wall.join() === 'door,none,glass,hood', `It moves to the left and what hangs above comes along (${moved.kitchen.base.join(', ')}; above ${moved.kitchen.wall.join(', ')})`)
  await undo()
  await undo()
  ok((await base('c')) === 'drawers,sink,drawers,hob', 'Each change is one step to undo')
  // One more: the counter grows and stays where it was at its other end
  await p.click('[data-unit="base:3"]')
  const was = await the(p, 'c')
  await p.click('#unit-add')
  const more = await the(p, 'c')
  ok(more.kitchen.base.length === 5 && more.len > was.len + 0.3 && near(more.x - more.len / 2, was.x - was.len / 2) && near(more.z, was.z), `One more element: the counter gets longer at its free end (${was.len} -> ${more.len} m)`)
  await p.click('#unit-remove')
  const less = await the(p, 'c')
  ok(less.kitchen.base.length === 4 && near(less.len, was.len, 0.02) && near(less.x - less.len / 2, was.x - was.len / 2, 0.02), `Taken away again it is as long as before (${less.len} m)`)
  // Above an element
  await p.click('[data-unit="wall:0"]')
  await p.click('[data-unit-type="shelf"]')
  ok((await the(p, 'c')).kitchen.wall[0] === 'shelf', 'The cabinet above an element becomes an open shelf')
  // Between two walls it cannot grow: the others make room, until nothing fits any more
  await select('n1')
  const counts = []
  for (let i = 0; i < 6; i++) {
    await p.click('#unit-add')
    counts.push((await the(p, 'n1')).kitchen.base.length)
  }
  const full = await the(p, 'n1')
  ok(counts[0] === 4 && counts.at(-1) === counts.at(-2) && full.len === 2.28 && near(full.x, 1.2) && /no room/.test(await notice(p)), `Between two walls the other elements make room, and when nothing fits any more the app says so (${counts.join(', ')} elements; "${await notice(p)}")`)
  // A corner: its two walls
  await select('L')
  const walls = await p.$$eval('#kitchen-units [data-kitchen-row]', (all) => all.map((e) => e.textContent.trim()))
  await p.click('[data-kitchen-row="right"]')
  await p.click('#unit-add')
  const arm = await the(p, 'L')
  ok(walls.join() === 'Back wall,Right wall' && arm.kitchen.right.length === 3 && arm.len2 > 1.8 && arm.len === 3.6, `A corner has two walls on its card, and an element more makes its arm longer (${walls.join(', ')}; ${arm.len2} m, ${arm.kitchen.right.join(', ')})`)
  // The same element, chosen with a press in the home
  await p.evaluate(() => window.__homescape.focusRoom('k'))
  await p.waitForTimeout(1200)
  await select('c')
  const sink = await p.evaluate(async () => {
    const K = await import('/src/model/kitchen.ts')
    const lv = window.__homescape.getState().layout.layout.levels[0]
    const s = K.kitchenRuns(lv.items, lv.items.find((i) => i.id === 'c'))[0].sections
    return s.map((u) => u.x)
  })
  const spot = await at(p, 'c', sink[1], 0.45, 0.31)
  await p.mouse.click(spot.x, spot.y)
  await p.waitForTimeout(350)
  const picked = () => p.$$eval('#kitchen-units [data-unit][aria-pressed="true"]', (all) => all.map((e) => e.dataset.unit).join())
  const first = await picked()
  const above = await at(p, 'c', sink[1], 1.95, 0.03)
  await p.mouse.click(above.x, above.y)
  await p.waitForTimeout(350)
  const second = await picked()
  ok(first === 'base:1' && second === 'wall:1', `A press on an element in the home chooses it on the card, below and above the worktop (${first}, ${second})`)
  // A long row scrolls with a plain mouse wheel
  await p.evaluate(() => window.__homescape.getState().layout.updateItem('old', { x: 6.3, len: 4.6, kitchen: { base: ['drawers', 'doors', 'sink', 'drawers', 'doors', 'drawers', 'doors', 'drawers', 'doors', 'bins', 'rack', 'open'], wall: [] } }))
  await select('old')
  const row = p.locator('[data-wheel-row="kitchen"]')
  const box = await row.boundingBox()
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  const wide = await row.evaluate((e) => e.scrollWidth > e.clientWidth + 20)
  await p.mouse.wheel(0, 260)
  await p.waitForTimeout(400)
  ok(wide && (await row.evaluate((e) => e.scrollLeft)) > 40, 'A long kitchen scrolls sideways on the card with a plain mouse wheel')
  // One look for the whole kitchen
  await select('c')
  await p.click('#kitchen-fronts [data-front="gloss"]')
  await p.click('#kitchen-metal [data-metal="steel"]')
  await p.click('#kitchen-look-all')
  await p.waitForTimeout(250)
  const [c, old, island, w] = await Promise.all(['c', 'old', 'island', 'w'].map((id) => the(p, id)))
  ok([old, island].every((i) => i.kitchen.front === 'gloss' && i.kitchen.metal === 'steel' && i.body === c.body && i.top === c.top) && !w.body && w.kitchen.front === undefined, `One press gives everything in the room this look, and the other kitchen keeps its own (${old.body}, ${island.kitchen.front}; the other one ${w.kitchen.front ?? 'as it was'})`)
  ok(await p.isDisabled('#kitchen-look-all'), 'Then the button says that the whole kitchen looks like this')
  await undo()
  const back = await the(p, 'island')
  ok(!back.body && !back.kitchen?.front && (await the(p, 'c')).kitchen.front === 'gloss', 'It is one step to undo')
  await p.screenshot({ path: 'shots/kitchen-card.png' })
  await p.context().close()
}

/* ---------- placing ---------- */

if (wanted('place')) {
  const p = await open({ mode: 'edit' })
  await p.evaluate(() => window.__homescape.focusRoom('k'))
  await p.waitForTimeout(1200)
  await p.click('nav[aria-label="Build bar"] button:has-text("Kitchen")')
  await p.waitForTimeout(300)
  const card = (text) => p.locator(`nav[aria-label="Build bar"] button:has(span:text-is("${text}"))`).first()
  const hold = async (text, x, z) => {
    await card(text).scrollIntoViewIfNeeded()
    await card(text).click()
    const q = await p.evaluate(([x, z]) => window.__homescape.project(x, 0, z), [x, z])
    await p.mouse.move(q.x, q.y, { steps: 5 })
    await p.waitForTimeout(350)
    return p.evaluate(() => window.__homescape.placement().result)
  }
  const drop = async () => {
    const before = (await items(p)).map((i) => i.id)
    await p.mouse.down()
    await p.mouse.up()
    await p.waitForTimeout(400)
    return (await items(p)).find((i) => !before.includes(i.id))
  }
  // The counter ends at 3.2 m: a base unit near it stands flush beside it, in its colors
  const r = await hold('Base unit with drawers', 3.56, 0.45)
  const unit = await drop()
  ok(r?.ok && near(r.x, 3.5) && near(r.z, 0.36), `A base unit held near a counter stands flush beside it (x ${r?.x?.toFixed(3)} m, the counter ends at 3.2 m)`)
  ok(unit?.body === '#3f5747' && unit.top === '#f1f0ed' && unit.kitchen.front === 'shaker' && unit.kitchen.metal === 'brass', `It has the colors, fronts and handles of the kitchen it joins (${unit?.body}, ${unit?.kitchen?.front})`)
  // A wall cabinet over its edges, a hood over the hob
  await p.evaluate(() => window.__homescape.getState().layout.updateItem('c', { kitchen: { base: ['drawers', 'sink', 'drawers', 'hob'], wall: ['none', 'none', 'none', 'none'] } }))
  const hob = await p.evaluate(async () => {
    const K = await import('/src/model/kitchen.ts')
    const lv = window.__homescape.getState().layout.layout.levels[0]
    return 2 + K.kitchenRuns(lv.items, lv.items.find((i) => i.id === 'c'))[0].sections.at(-1).x
  })
  const hood = await hold('Cooker hood', hob - 0.17, 0.3)
  ok(hood?.ok && near(hood.x, hob), `A hood hangs over the middle of the hob (${hood?.x?.toFixed(3)} m, the hob ${hob.toFixed(3)} m)`)
  await p.keyboard.press('Escape')
  const glass = await hold('Glass wall cabinet', 1.27, 0.3)
  ok(glass?.ok && near(glass.x, 1.2), `A wall cabinet hangs over the edge of what is below (its left side at ${(glass?.x - 0.4)?.toFixed(3)} m, the counter begins at 0.8 m)`)
  await p.keyboard.press('Escape')
  // Something already hangs there
  await p.evaluate(() => window.__homescape.getState().layout.updateItem('c', { kitchen: { base: ['drawers', 'sink', 'drawers', 'hob'], wall: ['door', 'glass', 'none', 'hood'] } }))
  await p.evaluate(() => window.__homescape.focusRoom('b'))
  await p.waitForTimeout(1200)
  const whole = await hold('L-shaped kitchen', 13.4, 0.5)
  const kitchen = await drop()
  ok(whole?.ok && kitchen?.variant === 'lRight' && kitchen.kitchen.base.length >= 4 && kitchen.kitchen.right.length >= 2, `A whole L-shaped kitchen is placed with one card (${kitchen?.kitchen?.base.join(', ')}; ${kitchen?.kitchen?.right?.join(', ')})`)
  await p.screenshot({ path: 'shots/kitchen-place.png' })
  await p.context().close()
}

/* ---------- doors and drawers ---------- */

/** Which doors and drawers stand out of their row, found in the picture: what has moved since `shut` was taken */
const fronts = (p, id) =>
  p.evaluate(async (id) => {
    const { scene } = await window.__homescape.three()
    let g = null
    scene.traverse((o) => {
      if (!g && o.userData.itemId === id) g = o
    })
    g.updateWorldMatrix(true, true)
    const out = {}
    g.traverse((o) => {
      if (!o.isMesh || !o.geometry.userData.unit) return
      const q = g.worldToLocal(o.getWorldPosition(g.position.clone()))
      out[o.uuid] = [q.x, q.y, q.z]
    })
    return out
  }, id)
const openUnits = async (p, id, shut) => {
  const now = await fronts(p, id)
  const moved = Object.keys(shut).filter((k) => now[k] && Math.hypot(...now[k].map((v, i) => v - shut[k][i])) > 0.06)
  return p.evaluate(
    async ([id, spots]) => {
      const K = await import('/src/model/kitchen.ts')
      const lv = window.__homescape.getState().layout.layout.levels[0]
      const it = lv.items.find((i) => i.id === id)
      return [...new Set(spots.map(([x, y, z]) => K.unitAt(lv.items, it, x, y, z)))].sort().join()
    },
    [id, moved.map((k) => shut[k])],
  )
}

if (wanted('doors')) {
  const plan = structuredClone(PLAN)
  plan.levels[0].items.find((i) => i.id === 'c').entityId = LED
  const p = await open({ plan })
  await p.evaluate((id) => window.__homescape.setEntity({ entity_id: id, state: 'off', attributes: { friendly_name: 'Kitchen LED', supported_color_modes: ['onoff'] } }), LED)
  await p.evaluate(() => window.__homescape.focusRoom('k'))
  await p.waitForTimeout(1500)
  const xs = await p.evaluate(async () => {
    const K = await import('/src/model/kitchen.ts')
    const lv = window.__homescape.getState().layout.layout.levels[0]
    return K.kitchenRuns(lv.items, lv.items.find((i) => i.id === 'c'))[0].sections.map((s) => s.x)
  })
  const shut = await fronts(p, 'c')
  const press = async (x, y, z) => {
    const q = await at(p, 'c', x, y, z)
    await p.mouse.click(q.x, q.y)
    await p.waitForTimeout(1100)
    return openUnits(p, 'c', shut)
  }
  const one = await press(xs[0], 0.25, 0.31)
  ok(one === 'b0:0', `A press on a drawer opens this drawer and nothing else (${one})`)
  const two = await press(xs[1], 0.45, 0.31)
  const three = await press(xs[0], 1.95, 0.02)
  ok(two === 'b0:0,b1' && three === 'b0:0,b1,w0', `The cabinet below the sink and the one on the wall open beside it (${two}; ${three})`)
  await p.screenshot({ path: 'shots/kitchen-doors.png' })
  // The open drawer stands out in the room: that is where it is pressed now
  const q = await at(p, 'c', xs[0], 0.25, 0.61)
  await p.mouse.click(q.x, q.y)
  await p.waitForTimeout(1100)
  const shutAgain = await openUnits(p, 'c', shut)
  ok(shutAgain === 'b1,w0', `A second press closes it again (${shutAgain})`)
  // The button of the pill closes everything
  await p.mouse.move(700, 780)
  await p.waitForTimeout(700)
  const over = await at(p, 'c', xs[2], 0.5, 0.31)
  await p.mouse.move(over.x, over.y, { steps: 4 })
  await p.waitForSelector('[data-quick-doors]')
  await p.click('[data-quick-doors]')
  await p.waitForTimeout(1100)
  const all = await openUnits(p, 'c', shut)
  ok(all === '', `The button in the quick pill closes all that is open (${all || 'all shut'})`)
  // In edit mode the element that is picked is open
  await p.evaluate(() => {
    window.__homescape.setMode('edit')
    window.__homescape.select({ type: 'item', id: 'c' })
  })
  await p.click('[data-unit="base:1"]')
  await p.waitForTimeout(1100)
  const edited = await openUnits(p, 'c', shut)
  ok(edited === 'b1', `In edit mode only the element that is being changed is open (${edited})`)
  await p.context().close()
}

/* ---------- a wall that is cut away ---------- */

if (wanted('walls')) {
  const p = await open({})
  await p.evaluate(() => window.__homescape.focusRoom('k'))
  await p.waitForTimeout(1500)
  const hangs = async (id) => (await p.evaluate((id) => window.__homescape.itemObject(id), id))?.parts['on-wall']?.visible
  const front = [await hangs('c'), await hangs('w'), await hangs('h')]
  ok(front.every((v) => v === true), `From the front the wall cabinets and the hood are on their wall (${front.join(', ')})`)
  // Half around the house: the back wall faces the camera and is cut, the wall between the two kitchens stays
  for (let i = 0; i < 4; i++) {
    await p.keyboard.press('q')
    await p.waitForTimeout(500)
  }
  await p.waitForTimeout(900)
  const behind = [await hangs('c'), await hangs('w')]
  ok(behind[0] === false && behind[1] === true, `From behind, where the wall is cut away, the wall cabinets go with it, those on an inner wall stay (${behind.join(', ')})`)
  await p.screenshot({ path: 'shots/kitchen-behind.png' })
  await p.evaluate(() => {
    window.__homescape.setMode('edit')
    window.__homescape.select({ type: 'item', id: 'c' })
  })
  await p.waitForTimeout(600)
  const edit = await hangs('c')
  await p.evaluate(() => {
    window.__homescape.select(null)
    window.__homescape.setMode('view')
    window.__homescape.planView(true)
  })
  await p.waitForTimeout(1500)
  const plan = await hangs('c')
  ok(edit === true && plan === false, `While the counter is being changed they are there, and the plan from above shows the worktop (${edit}, ${plan})`)
  await p.context().close()
}

/* ---------- what it shows ---------- */

if (wanted('life')) {
  const plan = structuredClone(PLAN)
  const of = (id) => plan.levels[0].items.find((i) => i.id === id)
  Object.assign(of('c'), { entityId: LED, extras: [HOB, HOOD], led: 'under' })
  Object.assign(of('L'), { entityId: 'switch.t_oven', extras: ['binary_sensor.t_oven_door', 'sensor.t_dishwasher_power'] })
  const p = await open({ plan })
  const say = (entity_id, state, attributes = {}) => p.evaluate((e) => window.__homescape.setEntity(e), { entity_id, state, attributes })
  const power = { device_class: 'power', unit_of_measurement: 'W' }
  await say(LED, 'off', { friendly_name: 'Kitchen LED', supported_color_modes: ['rgb'] })
  await say(HOB, '0', { friendly_name: 'Hob power', ...power })
  await say(HOOD, 'off', { friendly_name: 'Cooker hood' })
  await say('sensor.t_cooker_power', '0', { friendly_name: 'Cooker power', ...power })
  await say('switch.t_oven', 'off', { friendly_name: 'Oven' })
  await say('binary_sensor.t_oven_door', 'off', { friendly_name: 'Oven door', device_class: 'door' })
  await say('sensor.t_dishwasher_power', '0', { friendly_name: 'Dishwasher power', ...power })
  await p.evaluate(() => window.__homescape.focusRoom('k'))
  await p.waitForTimeout(1200)
  const glow = async (id) => (await p.evaluate((id) => window.__homescape.itemObject(id), id)).glow
  const lights = (x0, x1, z0, z1) => p.evaluate(async ([x0, x1, z0, z1]) => (await window.__homescape.roomLights()).filter((l) => l.pos[0] > x0 && l.pos[0] < x1 && l.pos[2] > z0 && l.pos[2] < z1).map((l) => ({ y: l.pos[1], color: l.color })), [x0, x1, z0, z1])
  const dark = [await glow('c'), (await lights(0.7, 3.3, 0, 1)).length]
  // The strip below the wall cabinets
  const count = async () => (await p.textContent('#kpi-lights').catch(() => '')) ?? ''
  const none = await count()
  await say(LED, 'on', { friendly_name: 'Kitchen LED', supported_color_modes: ['rgb'], color_mode: 'rgb', rgb_color: [255, 120, 60], brightness: 230 })
  await p.waitForTimeout(700)
  const strip = await lights(0.7, 3.3, 0, 1)
  ok(dark[0] === 0 && dark[1] === 0 && strip.length >= 1 && strip.every((l) => l.y > 1.4 && l.y < 1.8), `The LED strip below the wall cabinets lights the worktop (${strip.length} lights at ${strip[0]?.y.toFixed(2)} m)`)
  ok((await count()) !== none, `It counts as a light of the room ("${none}" -> "${await count()}")`)
  await say(LED, 'off', { friendly_name: 'Kitchen LED', supported_color_modes: ['rgb'] })
  await p.waitForTimeout(700)
  // The hob by its power
  await say(HOB, '1450', { friendly_name: 'Hob power', ...power })
  await p.waitForTimeout(600)
  const cooking = await glow('c')
  await say(HOB, '0', { friendly_name: 'Hob power', ...power })
  await p.waitForTimeout(600)
  ok(cooking > 0 && (await glow('c')) === 0, `The hob glows while it draws power (${cooking.toFixed(1)}, then nothing)`)
  // A cooker under a hood that has nothing bound to it
  const still = [await glow('h'), await glow('stove')]
  await say('sensor.t_cooker_power', '2100', { friendly_name: 'Cooker power', ...power })
  await p.waitForTimeout(700)
  const along = [await glow('h'), await glow('stove')]
  ok(still[0] === 0 && along[0] > 0 && along[1] > 0, `A hood with nothing bound to it goes along with the cooker below (light ${still.join(', ')} -> ${along.map((g) => g.toFixed(1)).join(', ')})`)
  // Oven and dishwasher in one counter: each by its own name
  await p.evaluate(() => window.__homescape.focusRoom('s'))
  await p.waitForTimeout(1200)
  const shut = await fronts(p, 'L')
  await say('binary_sensor.t_oven_door', 'on', { friendly_name: 'Oven door', device_class: 'door' })
  await p.waitForTimeout(1200)
  const ajar = await openUnits(p, 'L', shut)
  ok(ajar === 'b2', `The door of the built-in oven opens with its sensor, the dishwasher beside it stays shut (${ajar})`)
  await say('binary_sensor.t_oven_door', 'off', { friendly_name: 'Oven door', device_class: 'door' })
  const cold = await glow('L')
  await say('sensor.t_dishwasher_power', '1900', { friendly_name: 'Dishwasher power', ...power })
  await p.waitForTimeout(700)
  ok((await glow('L')) > cold, `The built-in dishwasher shows that it runs (light ${cold} -> ${(await glow('L')).toFixed(1)})`)
  // Where people stand
  const people = await p.evaluate(async () => {
    const m = await import('/src/model/people.ts')
    const lv = structuredClone(window.__homescape.getState().layout.layout.levels[0])
    lv.items = [...lv.items.filter((i) => i.id !== 'old' && i.id !== 'island'), { id: 'ms', kind: 'motionSensor', x: 4, z: 4.5, rot: 0, entityId: 'binary_sensor.t_motion' }]
    const since = Date.now() - 60 * 60_000
    const ents = { 'binary_sensor.t_motion': { entity_id: 'binary_sensor.t_motion', state: 'on', attributes: { device_class: 'motion' }, last_changed: new Date(since).toISOString() } }
    return [0, 1, 2, 3].map((k) => {
      const s = m.planPeople({ level: lv, entities: ents, registry: null, alarm: 'disarmed', now: since + k * m.WANDER_MS + 1000, residents: 1 }).spots.find((x) => x.roomId === 'k')
      return s && { use: s.use, does: s.activity, x: s.x, z: s.z }
    })
  })
  const uses = new Set(people.map((s) => s?.does))
  ok(['wash', 'stir'].every((a) => uses.has(a)) && people.every((s) => s && s.z > 0.66 && s.z < 1.3 && s.x > 0.7 && s.x < 3.3), `Somebody in the kitchen washes up at the sink, cooks at the hob and chops beside them (${people.map((s) => `${s?.does} ${s?.x.toFixed(2)}`).join(', ')})`)
  await p.context().close()
}

/* ---------- plans of older versions, the automatic plan ---------- */

if (wanted('plans')) {
  // Until version 10 a cooker drew its hood itself, now it is an item
  const before = structuredClone(PLAN)
  before.levels[0].items = before.levels[0].items.filter((i) => ['stove', 'island'].includes(i.id))
  before.levels[0].items.push(item('free', 'stove', 6, 3, 0))
  const p = await open({ plan: before, version: 10 })
  const hoods = async () => (await items(p)).filter((i) => i.kind === 'cookerHood' || i.kind === 'rangeHood')
  const got = await hoods()
  const wall = got.find((h) => h.kind === 'cookerHood')
  ok(got.length === 2 && near(wall?.x, 4) && got.some((h) => h.kind === 'rangeHood' && near(h.x, 6) && near(h.z, 3)), `A plan of an older version gets the hoods that its cookers drew themselves, one on the wall and one from the ceiling (${got.map((h) => `${h.kind} ${h.x}, ${h.z}`).join('; ')})`)
  await p.evaluate((id) => window.__homescape.getState().layout.deleteItem(id), wall.id)
  await p.waitForTimeout(400)
  await p.reload()
  await p.waitForSelector('body[data-ready="1"]', { timeout: 60_000 })
  ok((await hoods()).length === 1, 'A hood that was deleted does not come back')

  const plan = await p.evaluate(async () => {
    const [{ generateLayout }, K, rules] = await Promise.all(['generate', 'kitchen', 'rules'].map((f) => import(`/src/model/${f}.ts`)))
    const e = (entity_id, name, state = 'on', more = {}) => ({ entity_id, state, attributes: { friendly_name: name, ...more }, last_changed: '', last_updated: '' })
    const list = [e('light.led_kuhinja', 'LED trak kuhinja'), e('fan.napa', 'Napa'), e('sensor.pomivalni_stroj', 'Pomivalni stroj', 'running'), e('switch.pecica', 'Pečica'), e('binary_sensor.hladilnik', 'Hladilnik vrata', 'off', { device_class: 'door' })]
    const registry = { areas: [['k', 'Kuhinja'], ['d', 'Dnevna soba'], ['s', 'Spalnica']].map(([area_id, name]) => ({ area_id, name, icon: null, floor_id: null })), floors: [], entityArea: Object.fromEntries(list.map((x) => [x.entity_id, 'k'])), skip: [], entityModel: {}, entityDevice: {}, entityPart: {} }
    const { layout, unplaced } = generateLayout(registry, Object.fromEntries(list.map((x) => [x.entity_id, x])))
    const lv = layout.levels[0]
    const room = lv.rooms.find((r) => r.name === 'Kuhinja')
    const here = lv.items.filter((i) => i.x > room.x && i.x < room.x + room.w && i.z > room.z && i.z < room.z + room.d)
    const counters = here.filter((i) => i.kind === 'kitchenCounter')
    return {
      kinds: here.map((i) => i.kind),
      units: counters.flatMap((c) => K.kitchenRuns(lv.items, c)[0].sections.map((s) => s.type)),
      bound: here.filter((i) => i.entityId).map((i) => `${i.kind}: ${i.entityId}`),
      broken: lv.items.flatMap((i) => {
        const r = rules.checkItem(lv, i, i.id)
        return r.ok ? [] : [`${i.kind}: ${r.reason}`]
      }),
      unplaced,
    }
  })
  ok(['kitchenCounter', 'fridge', 'dishwasher'].every((k) => plan.kinds.includes(k)) && plan.units.includes('sink') && plan.kinds.some((k) => k === 'stove' || k === 'tallCabinet') && !plan.broken.length, `The automatic plan fits a whole kitchen for the devices of Home Assistant (${[...new Set(plan.kinds)].join(', ')}; elements ${plan.units.join(', ')}${plan.broken.length ? `; ${plan.broken.join('; ')}` : ''})`)
  ok(['light.led_kuhinja', 'fan.napa', 'sensor.pomivalni_stroj', 'switch.pecica', 'binary_sensor.hladilnik'].every((id) => plan.bound.some((t) => t.endsWith(id)) || !plan.unplaced.includes(id)), `Each of them has its place in it (${plan.bound.join(', ')})`)
  await p.context().close()
}

/* ---------- a phone ---------- */

if (wanted('phone')) {
  const p = await open({ size: [390, 844], phone: true, mode: 'edit' })
  await p.evaluate(() => window.__homescape.select({ type: 'item', id: 'c' }))
  await p.locator('#edit-more').tap()
  await p.waitForSelector('#kitchen-units')
  await p.locator('[data-unit="base:1"]').scrollIntoViewIfNeeded()
  const sizes = await p.$$eval('#kitchen-units [data-unit], #kitchen-units button[id^="unit-"]', (all) => all.map((e) => e.getBoundingClientRect()).map((r) => [Math.round(r.width), r.height]))
  ok(sizes.length >= 8 && sizes.every(([w, h]) => h > 43.5 && w >= 30), `On a phone the elements and the buttons are large enough for a finger (${sizes.map((s) => s.map(Math.round).join('x')).join(', ')})`)
  await p.locator('[data-unit="base:1"]').tap()
  await p.locator('[data-unit-type="doors"]').scrollIntoViewIfNeeded()
  await p.locator('[data-unit-type="doors"]').tap()
  ok((await the(p, 'c')).kitchen.base.join() === 'drawers,doors,drawers,hob', `An element is changed with two taps (${(await the(p, 'c')).kitchen.base.join(', ')})`)
  const within = await p.evaluate(() => {
    const r = document.querySelector('#kitchen-units').getBoundingClientRect()
    return r.left >= 0 && r.right <= innerWidth + 0.5 && document.documentElement.scrollWidth <= innerWidth
  })
  ok(within, 'Nothing of it stands out of the screen')
  await p.screenshot({ path: 'shots/kitchen-phone.png' })
  await p.context().close()
}

ok(!errors.length, `No errors on the page${errors.length ? `: ${[...new Set(errors)].slice(0, 3).join(' | ')}` : ''}`)
await b.close()
console.log(failures ? `\n${failures} failed` : '\nAll passed')
process.exit(failures ? 1 : 0)
