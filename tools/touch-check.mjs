// Building with a finger, with real touches through the browser, on a phone and on a tablet. Two user reports:
// December 2026, "on a phone or tablet the furniture cannot be moved left and right": a swipe scrolls every row of Edit
// sideways, an upward pull or a held finger takes a card out of it, a tap chooses it and the next tap in the scene puts it there.
// January 2027, "when I want to zoom or turn the camera, I grab things by accident and then move them somewhere": over an item,
// selected or not, and over a room a finger only moves the camera; things move by the round grip or after a finger has rested on
// them, a second finger puts them back; a phone shows a low card instead of half a screen of settings.
// Run with the dev server open: `npm run check:touch`, one part alone: `-- cards`, `-- items`, `-- rooms` or `-- phone`
import { chromium } from 'playwright'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'
let failures = 0
const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const errors = []

const PHONE = ['phone', 390, 844]
const TABLET = ['tablet', 1280, 800]

const device = async ([name, width, height]) => {
  const ctx = await b.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, locale: 'en' })
  await ctx.addInitScript(() => {
    for (const [k, v] of Object.entries({ 'homescape-lang': 'en', 'homescape-quality': 'lite', 'homescape-hint-controls': '1', 'homescape-roof-v2': 'off' })) localStorage.setItem(k, v)
  })
  const p = await ctx.newPage()
  p.setDefaultTimeout(12_000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(BASE)
  await p.waitForSelector('body[data-ready="1"]', { timeout: 60_000 })
  await p.evaluate(async () => {
    window.__homescape.setMode('edit')
    const three = await window.__homescape.three()
    /** What a finger at a point of the screen meets in the scene, the way the scene finds it out: the item's id and how high the point is */
    window.__under = (x, y) => {
      if (document.elementFromPoint(x, y)?.tagName !== 'CANVAS') return null
      const { raycaster, camera, size, internal } = three
      raycaster.setFromCamera({ x: (x / size.width) * 2 - 1, y: 1 - (y / size.height) * 2 }, camera)
      const shown = (o) => !o || (o.visible && shown(o.parent))
      const hit = raycaster.intersectObjects(internal.interaction, true).find((h) => shown(h.object))
      let o = hit?.object
      while (o && typeof o.userData.itemId !== 'string') o = o.parent
      return hit ? { item: o?.userData.itemId ?? null, height: hit.point.y } : null
    }
  })
  await p.waitForTimeout(700)

  const cdp = await ctx.newCDPSession(p)
  /** All fingers on the screen, each {x, y}; none: they left */
  const fingers = (type, ...at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.map((q, id) => ({ x: Math.round(q.x), y: Math.round(q.y), id })) })
  const touch = (type, at) => fingers(type, ...(at ? [at] : []))
  /** Fingers that are down go from where they are to other places */
  const slide = async (from, to, steps = 8) => {
    for (let i = 1; i <= steps; i++) {
      await fingers('touchMove', ...from.map((a, k) => ({ x: a.x + ((to[k].x - a.x) * i) / steps, y: a.y + ((to[k].y - a.y) * i) / steps })))
      await p.waitForTimeout(16)
    }
  }
  /** A finger goes down, stays for a while, moves through the points and leaves */
  const finger = async (points, { hold = 0, steps = 8, rest = 0 } = {}) => {
    await touch('touchStart', points[0])
    if (hold) await p.waitForTimeout(hold)
    for (let i = 1; i < points.length; i++)
      for (let s = 1; s <= steps; s++) {
        const [a, c] = [points[i - 1], points[i]]
        await touch('touchMove', { x: a.x + ((c.x - a.x) * s) / steps, y: a.y + ((c.y - a.y) * s) / steps })
        await p.waitForTimeout(16)
      }
    if (rest) await p.waitForTimeout(rest)
    await touch('touchEnd')
  }
  const row = (id) => p.locator(`[data-wheel-row="${id}"]`)
  const left = (id) => row(id).evaluate((el) => Math.round(el.scrollLeft))
  const items = () => p.evaluate(() => window.__homescape.getState().layout.layout.levels[0].items.map((i) => ({ id: i.id, kind: i.kind, x: i.x, z: i.z })))
  const placing = () => p.evaluate(() => window.__homescape.placement())
  const undo = () => p.evaluate(() => window.__homescape.getState().layout.undo())
  /** Middle of the n-th card in the row, on the screen */
  const card = async (n) => {
    const box = await row('cards').locator('button').nth(n).boundingBox()
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const nameOf = (n) => row('cards').locator('button').nth(n).locator('span.text-center').innerText()
  const H = (fn, arg) => p.evaluate(fn, arg)
  const view = async () => {
    const c = await H(() => window.__homescape.camera())
    return { turn: c.azimuth, tilt: c.polar, far: c.distance, at: c.target }
  }
  const selected = () => H(() => window.__homescape.getState().layout.selection)
  const select = (type, id) => H(([t, i]) => window.__homescape.getState().layout.select(t ? { type: t, id: i } : null), [type, id])
  const steps = () => H(() => window.__homescape.getState().layout.past.length)
  const level = () => H(() => window.__homescape.getState().layout.layout.levels[0])
  /** Middle of an element on the screen, and whether a finger there meets it */
  const button = (css) =>
    H((q) => {
      const el = [...document.querySelectorAll(q)].find((e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).visibility !== 'hidden')
      if (!el) return null
      const r = el.getBoundingClientRect()
      const [x, y] = [r.x + r.width / 2, r.y + r.height / 2]
      return { x, y, w: r.width, h: r.height, free: el.contains(document.elementFromPoint(x, y)) }
    }, css)
  /** Until the camera has come to rest */
  const settled = async () => {
    await p.waitForTimeout(350)
    for (let i = 0, last = await view(); i < 20; i++) {
      await p.waitForTimeout(150)
      const now = await view()
      if (Math.abs(now.far - last.far) < 0.03 && Math.abs(now.turn - last.turn) < 0.002) return
      last = now
    }
  }
  return { name, p, H, finger, fingers, slide, row, left, items, placing, undo, card, nameOf, width, height, view, selected, select, steps, level, button, settled }
}

/** A point on the screen where a finger meets the item itself (not a wall, a label or a panel in front of it), or null */
const pointOn = (d, id) =>
  d.H((id) => {
    const H = window.__homescape
    const it = H.getState().layout.layout.levels[0].items.find((i) => i.id === id)
    for (const y of [0.45, 0.25, 0.7, 0.1])
      for (const [dx, dz] of [[0, 0], [0.25, 0], [-0.25, 0], [0, 0.25], [0, -0.25]]) {
        const s = H.project(it.x + dx, y, it.z + dz)
        if (window.__under(s.x, s.y)?.item === id) return s
      }
    return null
  }, id)

const turned = (a, b) => Math.abs(a.turn - b.turn) + Math.abs(a.tilt - b.tilt)
const near = (a, b, e = 0.011) => Math.abs(a.x - b.x) < e && Math.abs(a.z - b.z) < e

/** A place on the floor of the living room where a small thing fits, on the screen and free of the interface */
const freeSpot = (p) =>
  p.evaluate(() => {
    const H = window.__homescape
    const level = H.getState().layout.layout.levels[0]
    const spots = []
    for (const r of level.rooms)
      for (let x = r.x + 0.8; x < r.x + r.w - 0.8; x += 0.4)
        for (let z = r.z + 0.8; z < r.z + r.d - 0.8; z += 0.4) {
          const near = Math.min(...level.items.map((i) => Math.hypot(i.x - x, i.z - z)))
          const s = H.project(x, 0, z)
          if (near > 1.1 && document.elementFromPoint(s.x, s.y)?.tagName === 'CANVAS') spots.push({ ...s, world: { x, z }, near })
        }
    return spots.sort((a, b) => b.near - a.near)[0] ?? null
  })

const only = process.argv[2]
const part = (name) => !only || only === name

for (const size of part('cards') ? [PHONE, TABLET] : []) {
  const d = await device(size)
  const { p, name, width: w } = d
  // Sideways: both rows go along with the finger, nothing is picked up
  for (const id of ['tabs', 'cards']) {
    const box = await d.row(id).boundingBox()
    const y = box.y + box.height / 2
    const over = await d.row(id).evaluate((el) => el.scrollWidth - el.clientWidth)
    if (over < 40) {
      ok(true, `${name}: the ${id} fit the screen, nothing to scroll`)
      continue
    }
    const from = { x: box.x + box.width * 0.8, y }
    const before = await d.items()
    await d.finger([from, { x: box.x + box.width * 0.2, y: y + 3 }])
    await p.waitForTimeout(500)
    const there = await d.left(id)
    await d.finger([{ x: box.x + box.width * 0.2, y }, { x: box.x + box.width * 0.95, y }])
    await p.waitForTimeout(500)
    const back = await d.left(id)
    ok(there > 60 && back < there && !(await d.placing()).target && (await d.items()).length === before.length, `${name}: a finger moves the ${id} left and right (0, ${there}, ${back} of ${over} px), nothing is picked up`)
  }

  // On a phone the search is a button until it is needed: the tabs have the width
  if (size === PHONE) {
    const look = () => d.H(() => {
      const r = document.querySelector('#build-search').closest('label').getBoundingClientRect()
      const row = document.querySelector('[data-wheel-row="tabs"]').getBoundingClientRect()
      return { w: Math.round(r.width), h: Math.round(r.height), tabs: [...document.querySelectorAll('[data-build-tab]')].filter((b) => b.offsetParent && b.getBoundingClientRect().left >= row.left - 1 && b.getBoundingClientRect().right <= row.right + 1).length, on: document.activeElement?.id === 'build-search' }
    })
    await d.row('tabs').evaluate((el) => (el.scrollLeft = 0))
    const shut = await look()
    await p.locator('label:has(#build-search)').tap()
    await p.waitForTimeout(200)
    const wide = await look()
    await p.keyboard.type('oven')
    await p.waitForTimeout(300)
    const hits = await d.row('cards').locator('button span.text-center').allInnerTexts()
    await p.getByRole('button', { name: 'Clear search' }).tap()
    await p.evaluate(() => document.activeElement?.blur())
    await p.waitForTimeout(200)
    const again = await look()
    ok(shut.w >= 44 && shut.w <= 46 && shut.tabs >= 2 && wide.on && wide.w > 230 && !wide.tabs && hits.some((x) => /oven/i.test(x)) && again.w === shut.w && again.tabs === shut.tabs, `${name}: the search is a button beside ${shut.tabs} tabs (${shut.w} px), pressed it takes the row (${wide.w} px) and finds ${hits.length} ovens, cleared the tabs are back`)
  }

  // Up and out of the row: the card comes along and stands where the finger lets go
  await p.locator('[data-build-tab="decor"]').first().evaluate((el) => el.click())
  await p.fill('#build-search', 'plant')
  await p.waitForTimeout(400)
  const names = await d.row('cards').locator('button span.text-center').allInnerTexts()
  const n = names.findIndex((x) => /^(Plant|Houseplant|Potted plant)$/i.test(x))
  const at = Math.max(0, n)
  await d.row('cards').locator('button').nth(at).scrollIntoViewIfNeeded()
  const spot = await freeSpot(p)
  const had = (await d.items()).length
  const c = await d.card(at)
  await d.finger([c, { x: c.x + 2, y: c.y - 60 }, spot], { rest: 350 })
  await p.waitForTimeout(400)
  let now = await d.items()
  ok(now.length === had + 1 && !(await d.placing()).target, `${name}: pulled up out of the row, "${await d.nameOf(at)}" stands in the room (${had} -> ${now.length} items)`)
  if (now.length > had) await d.undo()

  // Held for a moment it can be taken in any direction
  const c2 = await d.card(at)
  const l0 = await d.left('cards')
  await d.finger([c2, { x: c2.x + (c2.x > w / 2 ? -90 : 90), y: c2.y }, spot], { hold: 700, rest: 350 })
  await p.waitForTimeout(400)
  now = await d.items()
  ok(now.length === had + 1 && (await d.left('cards')) === l0, `${name}: held for a moment it comes along sideways too, the row stays (${had} -> ${now.length} items)`)
  if (now.length > had) await d.undo()

  // Tap the card, tap the place
  const c3 = await d.card(at)
  await d.finger([c3])
  await p.waitForTimeout(250)
  const chosen = await d.placing()
  ok(chosen.target && chosen.via === 'click', `${name}: a tap chooses the card (${chosen.via})`)
  await d.finger([spot], { hold: 60 })
  await p.waitForTimeout(500)
  now = await d.items()
  const put = now.at(-1)
  ok(now.length === had + 1 && Math.hypot(put.x - spot.world.x, put.z - spot.world.z) < 0.5, `${name}: a tap in the room puts it there (${had} -> ${now.length} items)`)
  if (now.length > had) await d.undo()

  // A finger that changes its mind
  const c4 = await d.card(at)
  await d.finger([c4, { x: c4.x, y: c4.y - 70 }, { x: c4.x, y: c4.y }])
  await p.waitForTimeout(250)
  ok((await d.items()).length === had && !(await d.placing()).target, `${name}: brought back to the bar it is put away`)
  await p.context().close()
}

// A finger over the things in a room, then a thing that is meant
for (const size of part('items') ? [PHONE, TABLET] : []) {
  const d = await device(size)
  const { p, name } = d
  // Something that stands freely and can be touched, and another one
  const all = (await d.level()).items
  const free = []
  for (const kind of ['coffeeTable', 'armchair', 'diningTable', 'chair', 'bed', 'sofa', 'desk']) {
    const it = all.find((i) => i.kind === kind)
    if (it && (await pointOn(d, it.id))) free.push(it)
  }
  const thing = free[0]
  const where = async (id = thing.id) => (await d.items()).find((i) => i.id === id)
  const home = await where()

  let s = await pointOn(d, thing.id)
  let v0 = await d.view()
  await d.finger([s, { x: s.x + (s.x > d.width / 2 ? -90 : 90), y: s.y + 10 }])
  await d.settled()
  let v1 = await d.view()
  ok(turned(v0, v1) > 0.1 && near(await where(), home) && !(await d.selected()), `${name}: a finger that starts on a ${thing.kind} turns the home (${turned(v0, v1).toFixed(2)} rad), the ${thing.kind} stays and nothing gets selected`)

  s = (await pointOn(d, thing.id)) ?? s
  v0 = v1
  const two = [s, { x: s.x + 34, y: s.y + 12 }]
  await d.fingers('touchStart', two[0])
  await p.waitForTimeout(40)
  await d.fingers('touchStart', ...two)
  await d.slide(two, [{ x: s.x - 60, y: s.y - 10 }, { x: s.x + 95, y: s.y + 22 }])
  await d.fingers('touchEnd')
  await d.settled()
  v1 = await d.view()
  const apart = [36, 158]
  ok(Math.abs(v0.far / v1.far - apart[1] / apart[0]) < 0.9 && near(await where(), home), `${name}: two fingers that start on it bring the home closer as much as they move apart (${v0.far.toFixed(1)} -> ${v1.far.toFixed(1)} m, ${(v0.far / v1.far).toFixed(1)} times), it stays`)

  // A tap selects it, its grip can be taken
  s = await pointOn(d, thing.id)
  await d.finger([s])
  await d.settled()
  let g = await d.button('[data-grip="item"]')
  ok((await d.selected())?.id === thing.id && g?.free && g.w > 43.5 && g.h > 43.5, `${name}: a tap selects it, the grip beside it can be taken (${Math.round(g?.w)} px)`)

  s = await pointOn(d, thing.id)
  v0 = await d.view()
  await d.finger([s, { x: s.x + (s.x > d.width / 2 ? -80 : 80), y: s.y - 12 }])
  await d.settled()
  v1 = await d.view()
  ok(turned(v0, v1) > 0.1 && near(await where(), home), `${name}: a finger over the selected one still turns the home`)

  // By the grip it moves: in the first direction with room for it
  const had = await d.steps()
  let moved = null
  for (const [dx, dy] of [[40, 0], [-40, 0], [0, 30], [0, -30], [30, 24], [-30, -24]]) {
    g = await d.button('[data-grip="item"]')
    v0 = await d.view()
    await d.fingers('touchStart', g)
    await d.slide([g], [{ x: g.x + dx, y: g.y + dy }])
    await p.waitForTimeout(120)
    const away = await d.H(() => ({ on: document.body.dataset.carrying === '1', bar: getComputedStyle(document.querySelector('nav')).opacity, fits: window.__homescape.placement().moving?.ok }))
    const held = await d.button('[data-grip="item"]')
    await d.fingers('touchEnd')
    await d.settled()
    const now = await where()
    if (!near(now, home)) {
      moved = { now, away, held, g, dx, dy, still: turned(v0, await d.view()) }
      break
    }
  }
  ok(moved && moved.still < 0.01 && moved.away.on, `${name}: dragged by its grip it moves ${moved ? Math.hypot(moved.now.x - home.x, moved.now.z - home.z).toFixed(2) : 0} m, the camera keeps still and the panels make way`)
  ok(moved && Math.hypot(moved.held.x - moved.g.x - moved.dx, moved.held.y - moved.g.y - moved.dy) < 26, `${name}: the grip stays under the finger`)
  ok((await d.steps()) === had + 1, `${name}: that is one step to undo`)
  await d.undo()
  ok(near(await where(), home), `${name}: undone it stands where it was`)

  // A finger that rests on the selected one takes it along; a second finger puts it back and has the camera
  s = await pointOn(d, thing.id)
  const to = { x: s.x + moved.dx, y: s.y + moved.dy }
  await d.fingers('touchStart', s)
  await p.waitForTimeout(600)
  await d.slide([s], [to])
  await p.waitForTimeout(80)
  const along = await where()
  const beside = { x: to.x + 70, y: to.y + 30 }
  await d.fingers('touchStart', to, beside)
  await p.waitForTimeout(80)
  const back = await where()
  v0 = await d.view()
  await d.slide([to, beside], [{ x: to.x + 25, y: to.y + 10 }, { x: to.x + 48, y: to.y + 20 }])
  await d.fingers('touchEnd')
  await d.settled()
  v1 = await d.view()
  ok(!near(along, home), `${name}: after a finger has rested on it, it comes along (${Math.hypot(along.x - home.x, along.z - home.z).toFixed(2)} m)`)
  ok(near(back, home) && near(await where(), home) && v1.far > v0.far * 1.2 && (await d.steps()) === had, `${name}: a second finger puts it back and zooms (${v0.far.toFixed(1)} -> ${v1.far.toFixed(1)} m), nothing to undo`)

  // Resting on something else selects that, and no more
  await d.select(null)
  let other = null
  let o = null
  for (const it of [...free.slice(1), ...all.filter((i) => i.id !== thing.id)]) if ((o = await pointOn(d, (other = it).id))) break
  if (o) {
    const was = await where(other.id)
    await d.fingers('touchStart', o)
    await p.waitForTimeout(600)
    await d.slide([o], [{ x: o.x + 50, y: o.y }])
    await d.fingers('touchEnd')
    await d.settled()
    ok((await d.selected())?.id === other.id && near(await where(other.id), was), `${name}: a finger that rests on a ${other.kind} only selects it`)
  } else ok(false, `${name}: no second item in sight`)

  // Every thing of the home has its grip within reach when it is selected, whatever the panels cover
  const grips = await d.H(async () => {
    const H = window.__homescape
    const out = { seen: 0, covered: [], without: [] }
    for (const it of H.getState().layout.layout.levels[0].items) {
      H.getState().layout.select({ type: 'item', id: it.id })
      await new Promise((r) => setTimeout(r, 90))
      const q = H.project(it.x, 0, it.z)
      const inside = q.x > 20 && q.x < innerWidth - 20 && q.y > 70 && q.y < innerHeight * 0.9
      const el = document.querySelector('[data-grip="item"]')
      const r = el?.getBoundingClientRect()
      const box = el?.closest('.absolute')
      if (!r || !box || getComputedStyle(box).visibility === 'hidden') {
        if (inside) out.without.push(it.kind)
        continue
      }
      out.seen += 1
      if (!el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) out.covered.push(it.kind)
    }
    H.getState().layout.select(null)
    return out
  })
  ok(grips.seen > 20 && !grips.covered.length && !grips.without.length, `${name}: each of ${grips.seen} things has its grip within reach${grips.covered.length ? `, covered: ${grips.covered}` : ''}${grips.without.length ? `, without: ${grips.without}` : ''}`)

  // What hangs on a wall: up and down by the arrow beside the grip
  const picture = all.find((i) => ['acUnit', 'painting', 'mirror', 'wallLight', 'thermostat'].includes(i.kind))
  await d.select('item', picture.id)
  await d.H((id) => window.__homescape.getState().layout.selection && window.__homescape.focusRoom?.(id), picture.id)
  await d.settled()
  const up = await d.button('[data-grip="height"]')
  const high = async () => (await d.level()).items.find((i) => i.id === picture.id).y ?? 0
  const y0 = await high()
  if (up) {
    await d.fingers('touchStart', up)
    await d.slide([up], [{ x: up.x, y: up.y + 24 }])
    await d.fingers('touchEnd')
    await d.settled()
    ok(up.free && (await high()) < y0 - 0.05, `${name}: a ${picture.kind} goes lower on its wall by the arrow beside the grip (${(await high()).toFixed(2)} m)`)
  } else ok(false, `${name}: no arrow for the height of a ${picture.kind}`)
  await p.context().close()
}

// Rooms: over their floor a finger moves the camera; the grip moves them, the round arrows their walls
for (const size of part('rooms') ? [PHONE, TABLET] : []) {
  const d = await device(size)
  const { p, name } = d
  const rooms = async () => (await d.level()).rooms
  // The room that reaches furthest to the front right: there is open ground beside it
  const room = (await rooms()).filter((r) => !r.parts?.length).sort((a, b) => b.x + b.w + b.z + b.d - (a.x + a.w + a.z + a.d))[0]
  const now = async () => (await rooms()).find((r) => r.id === room.id)
  await d.select('room', room.id)
  await d.settled()
  const floor = await d.H((id) => {
    const H = window.__homescape
    const r = H.getState().layout.layout.levels[0].rooms.find((x) => x.id === id)
    for (let u = 0.15; u < 0.9; u += 0.1)
      for (let w = 0.15; w < 0.9; w += 0.1) {
        const s = H.project(r.x + r.w * u, 0, r.z + r.d * w)
        const hit = window.__under(s.x, s.y)
        if (hit && !hit.item && Math.abs(hit.height) < 0.03) return s
      }
    return null
  }, room.id)
  let v0 = await d.view()
  await d.finger([floor, { x: floor.x + 70, y: floor.y }])
  await d.settled()
  ok(turned(v0, await d.view()) > 0.1 && near(await now(), room), `${name}: a finger over the floor of the selected ${room.name} turns the home, the room stays`)

  const sides = await d.H(() => [...document.querySelectorAll('[data-edge-grip]')].map((el) => {
    const r = el.getBoundingClientRect()
    const shown = r.width > 0 && getComputedStyle(el.closest('.absolute')).visibility !== 'hidden'
    return { side: el.dataset.edgeGrip, x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, shown, free: el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) }
  }))
  const seen = sides.filter((x) => x.shown)
  const apart = seen.every((a, i) => seen.every((b, j) => i === j || Math.hypot(a.x - b.x, a.y - b.y) >= 44))
  ok(seen.length >= 2 && seen.every((x) => x.free && x.w > 43.5) && apart, `${name}: ${seen.length} of its walls have a round arrow a finger can take, none covers another${seen.filter((x) => !x.free).map((x) => `, covered: ${x.side}`)}`)

  // One wall outward, as far as the finger goes
  const wall = seen.find((x) => x.side === '-1-right') ?? seen.find((x) => x.side === '-1-front') ?? seen[0]
  const edge = wall.side.replace('-1-', '')
  const had = await d.steps()
  const pxPerM = await d.H(([id, e]) => {
    const H = window.__homescape
    const r = H.getState().layout.layout.levels[0].rooms.find((x) => x.id === id)
    const m = { left: [r.x, r.z + r.d / 2, -1, 0], right: [r.x + r.w, r.z + r.d / 2, 1, 0], back: [r.x + r.w / 2, r.z, 0, -1], front: [r.x + r.w / 2, r.z + r.d, 0, 1] }[e]
    const [a, b] = [H.project(m[0], 0, m[1]), H.project(m[0] + m[2], 0, m[1] + m[3])]
    return { x: b.x - a.x, y: b.y - a.y }
  }, [room.id, edge])
  await d.fingers('touchStart', wall)
  await d.slide([wall], [{ x: wall.x + pxPerM.x, y: wall.y + pxPerM.y }])
  await d.fingers('touchEnd')
  await d.settled()
  const big = await now()
  const grown = big.w * big.d - room.w * room.d
  ok(Math.abs((edge === 'left' || edge === 'right' ? big.w - room.w : big.d - room.d) - 1) < 0.3, `${name}: the ${edge} wall goes a meter out with the finger (${room.w} x ${room.d} -> ${big.w} x ${big.d} m, ${grown.toFixed(1)} m² more)`)
  ok((await d.steps()) === had + 1, `${name}: one step to undo`)
  await d.undo()

  // The whole room by its grip, away from the others
  const g = await d.button('[data-grip="room"]')
  const off = await d.H((id) => {
    const H = window.__homescape
    const r = H.getState().layout.layout.levels[0].rooms.find((x) => x.id === id)
    const [a, b] = [H.project(r.x, 0, r.z), H.project(r.x + 1, 0, r.z + 1)]
    return { x: b.x - a.x, y: b.y - a.y }
  }, room.id)
  const inside = (await d.items()).filter((i) => i.x > room.x && i.x < room.x + room.w && i.z > room.z && i.z < room.z + room.d)[0]
  await d.fingers('touchStart', g)
  await d.slide([g], [{ x: g.x + off.x, y: g.y + off.y }])
  await d.fingers('touchEnd')
  await d.settled()
  const there = await now()
  const inside2 = (await d.items()).find((i) => i.id === inside?.id)
  ok(g?.free && Math.abs(there.x - room.x - 1) < 0.3 && Math.abs(there.z - room.z - 1) < 0.3, `${name}: by its grip the room goes a meter to the front and the right (${(there.x - room.x).toFixed(2)}, ${(there.z - room.z).toFixed(2)})`)
  ok(!inside || (Math.abs(inside2.x - inside.x - (there.x - room.x)) < 0.01 && Math.abs(inside2.z - inside.z - (there.z - room.z)) < 0.01), `${name}: what stands in it comes along`)
  await d.undo()
  ok(near(await now(), room), `${name}: undone it is back`)
  await p.context().close()
}

// A phone: the home keeps most of the screen
if (part('phone')) {
  const d = await device(PHONE)
  const { p } = d
  const table = (await d.level()).items.find((i) => i.kind === 'coffeeTable')
  /** How much of the middle of the screen is the picture of the home (rows of points) */
  const scene = () => d.H(() => {
    let n = 0
    for (let y = 4; y < innerHeight; y += 8) n += document.elementFromPoint(innerWidth * 0.62, y)?.tagName === 'CANVAS' ? 1 : 0
    return n / Math.ceil(innerHeight / 8)
  })
  const bar = () => d.H(() => getComputedStyle(document.querySelector('nav[data-folded], nav')).visibility)
  const plain = await scene()
  await d.select('item', table.id)
  await d.settled()
  const low = await d.button('[data-edit-peek]')
  ok(low && low.h < 150 && (await scene()) > 0.6 && (await bar()) === 'hidden', `phone: a selected thing has a low card (${Math.round(low?.h)} px), ${Math.round((await scene()) * 100)}% of the height shows the home (${Math.round(plain * 100)}% with the build bar)`)

  const at = async () => (await d.level()).items.find((i) => i.id === table.id)
  const t0 = await at()
  const steps = []
  for (const side of ['right', 'left', 'front', 'back']) {
    const a = await at()
    await p.locator(`[data-nudge="${side}"]`).tap()
    await p.waitForTimeout(120)
    const b = await at()
    steps.push(`${side} ${(b.x - a.x).toFixed(2)},${(b.z - a.z).toFixed(2)}`)
  }
  ok(steps.join('; ') === 'right 0.05,0.00; left -0.05,0.00; front 0.00,0.05; back 0.00,-0.05' && near(await at(), t0), `phone: its arrows move it by 5 cm (${steps.join('; ')})`)
  // Each arrow points to where its step goes in the picture
  const points = await d.H((id) => {
    const H = window.__homescape
    const it = H.getState().layout.layout.levels[0].items.find((i) => i.id === id)
    const o = H.project(it.x, 0, it.z)
    return Object.entries({ right: [1, 0], left: [-1, 0], front: [0, 1], back: [0, -1] }).map(([k, [x, z]]) => {
      const q = H.project(it.x + x * 0.3, 0, it.z + z * 0.3)
      const want = (Math.atan2(q.y - o.y, q.x - o.x) * 180) / Math.PI
      const m = new DOMMatrix(getComputedStyle(document.querySelector(`[data-nudge="${k}"] svg`)).rotate === 'none' ? '' : `rotate(${getComputedStyle(document.querySelector(`[data-nudge="${k}"] svg`)).rotate})`)
      const is = (Math.atan2(m.b, m.a) * 180) / Math.PI
      return Math.abs(((want - is + 540) % 360) - 180)
    })
  }, table.id)
  ok(points.every((a) => a < 6), `phone: the arrows point where the steps go (off by ${points.map((a) => a.toFixed(0)).join(', ')} degrees)`)

  await p.locator('#edit-more').tap()
  await d.settled()
  const whole = await d.button('#side-panel')
  ok(whole.h > 250 && (await p.locator('#side-panel input').count()) > 0, `phone: "More" opens the whole card (${Math.round(whole.h)} px)`)
  const grip = await d.button('[data-grip="item"]')
  ok(grip?.free, 'phone: the thing and its grip stay in sight above it')
  // A browser brings the field one types in above the keyboard: only the card may scroll for it, never the whole page
  const moved = await d.H(async () => {
    const field = [...document.querySelectorAll('#side-panel input')].at(-1)
    for (const block of ['center', 'start', 'end']) {
      field.scrollIntoView({ block })
      await new Promise((r) => setTimeout(r, 60))
    }
    const top = [document.documentElement, document.body, document.querySelector('main')].map((e) => Math.round(e.getBoundingClientRect().top))
    document.querySelector('#side-panel input').scrollIntoView({ block: 'center' })
    return top
  })
  ok(moved.every((y) => y === 0), `phone: a field that is brought into sight scrolls the card, not the page (${moved.join(', ')})`)
  await p.locator('#panel-close-sheet').tap()
  await d.settled()
  ok((await p.locator('[data-edit-peek]').count()) === 1, 'phone: its arrow goes back to the low card')
  await p.locator('#edit-done').tap()
  await d.settled()
  ok(!(await d.selected()) && (await bar()) === 'visible', 'phone: closed, the build bar is back')

  await p.locator('#build-fold').tap()
  await d.settled()
  const folded = await scene()
  ok(folded > plain + 0.1 && !(await p.locator('[data-wheel-row="cards"]').isVisible()), `phone: folded, the build bar leaves ${Math.round(folded * 100)}% to the home`)
  await p.locator('[data-wheel-row="tabs"] button').first().tap()
  await p.waitForTimeout(300)
  ok(await p.locator('[data-wheel-row="cards"]').isVisible(), 'phone: one of its tabs opens it again')

  // The tools, by name
  await p.locator('[data-edit-tool="tools"]').tap()
  await p.waitForTimeout(300)
  const tools = await d.H(() => [...document.querySelectorAll('[data-edit-tools] [data-edit-tool]')].map((b) => {
    const r = b.getBoundingClientRect()
    return { key: b.dataset.editTool, text: b.textContent.trim(), inside: r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth, free: b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)), h: r.height }
  }))
  ok(tools.length === 8 && tools.every((x) => x.text && x.inside && x.free && x.h > 43.5), `phone: the tools are a list with names (${tools.map((x) => x.key).join(', ')})`)
  await p.locator('[data-edit-tools] [data-edit-tool="room"]').tap()
  await p.waitForTimeout(300)
  ok((await d.H(() => window.__homescape.getState().layout.tool)) === 'room' && (await p.locator('[data-tool-hint]').isVisible()), 'phone: drawing a room is on and says what to do')

  // Draw a room on the empty ground with a finger
  const n = (await d.level()).rooms.length
  const spot = await d.H(() => {
    const H = window.__homescape
    const rooms = H.getState().layout.layout.levels[0].rooms
    const front = Math.max(...rooms.map((r) => r.z + r.d))
    const left = Math.min(...rooms.map((r) => r.x))
    for (let x = left; x < left + 14; x += 0.5)
      for (let z = front + 1; z < front + 8; z += 0.5) {
        const [a, b] = [H.project(x, 0, z), H.project(x + 3, 0, z + 2)]
        const clear = (q) => q.x > 10 && q.x < innerWidth - 10 && document.elementFromPoint(q.x, q.y)?.tagName === 'CANVAS'
        if (clear(a) && clear(b)) return [a, b]
      }
    return null
  })
  await d.finger(spot, { rest: 80 })
  await d.settled()
  ok((await d.level()).rooms.length === n + 1, `phone: a finger draws a room on the ground (${n} -> ${(await d.level()).rooms.length})`)
  await p.context().close()
}

ok(!errors.length, `No page errors${errors.length ? `: ${errors[0]}` : ''}`)
await b.close()
console.log(failures ? `\n${failures} checks failed` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
