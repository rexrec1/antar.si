// A whole house from Home Assistant, and how it looks from outside: the automatic plan of a home with floors (hall, stairs, doors,
// windows, garage with its driveway, basement, stairs above stairs), and the closed house (all floors with the roof on top whichever
// one is open, a press on a wall or window opens the room behind it, the camera does not jump, cameras on it open their picture,
// lit windows at night, the exterior preview in edit mode, no floors above in a flat or with the roof hidden).
// User request (December 2026): "the 3D house should have very good modern graphics" and the home is run from a wall tablet.
// Works with a fake Home Assistant (dev/fakeLive.ts); nothing real is contacted. `npm run dev` must be running first.
// Run: node tools/house-check.mjs
import { chromium } from 'playwright'
import { daytime } from './daytime.mjs'
import { mkdirSync } from 'node:fs'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'
mkdirSync('shots', { recursive: true })
let failures = 0
const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}
const b = daytime(await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }))
const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' })
await ctx.addInitScript(() => {
  localStorage.setItem('homescape-hint-controls', '1')
  localStorage.setItem('homescape-street', JSON.stringify({ cars: false, walkers: false, kids: false }))
})
const p = await ctx.newPage()
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
await p.goto(BASE)
await p.waitForSelector('body[data-ready="1"]')

const until = async (fn, ms = 15000) => {
  for (const end = Date.now() + ms; ; ) {
    const v = await fn()
    if (v) return v
    if (Date.now() > end) return false
    await p.waitForTimeout(120)
  }
}
const H = (fn, ...a) => p.evaluate(([f, args]) => window.__homescape[f](...args), [fn, a])
const calls = () => H('fakeLiveCalls')
const layout = () => p.evaluate(() => window.__homescape.getState().layout.layout)
const levelId = () => p.evaluate(() => window.__homescape.getState().layout.levelId)
const setLevel = (id) => p.evaluate((x) => window.__homescape.getState().layout.setLevel(x), id)
const home = () => p.click('button[title="Whole home (F)"]')
const closed = (ms) => until(async () => { const r = await H('roof'); return r.covered && r.lid === 1 }, ms)
const open = (ms) => until(async () => { const r = await H('roof'); return !r.covered && r.lid === 0 }, ms)

/** Builds the home of these areas ({ floor name: [level, 'Area, Area'] }) as "Build from Home Assistant" does */
async function build(floors, entities = []) {
  await p.evaluate(
    async ([floors, entities]) => {
      const H = window.__homescape
      const slug = (s) => s.toLowerCase().replace(/ /g, '_')
      const areas = Object.entries(floors).flatMap(([floor, [, list]]) => list.split(', ').map((name) => ({ area_id: slug(name), name, icon: null, ...(floor ? { floor_id: slug(floor) } : {}) })))
      const e = Object.fromEntries(entities.map(([entity_id, , state, attributes = {}]) => [entity_id, { entity_id, state, attributes, last_changed: '2026-01-01T00:00:00+00:00' }]))
      await H.fakeHome({
        entities: e,
        devices: {},
        areas: Object.fromEntries(entities.map(([id, area]) => [id, area && slug(area)])),
        floors: Object.entries(floors).flatMap(([name, [level]]) => (name ? [{ floor_id: slug(name), name, level }] : [])),
        models: {},
      })
      await H.fakeLive(areas)
      H.getState().layout.clearAll()
    },
    [floors, entities],
  )
  await p.waitForSelector('button:has-text("automatically from the Home Assistant areas")')
  await p.click('button:has-text("automatically from the Home Assistant areas")')
  await until(async () => (await layout()).levels.some((l) => l.rooms.length > 0))
  return layout()
}

/** What is wrong with a plan: broken rules, windows in inner walls, rooms no door leads to, doors in the open */
const study = () =>
  p.evaluate(async () => {
    const g = await import('/src/model/geometry.ts')
    const { checkItem } = await import('/src/model/rules.ts')
    const { isWallOpening } = await import('/src/model/catalog.ts')
    const { layout } = window.__homescape.getState().layout
    return layout.levels.map((l) => {
      const wrong = []
      const out = (r) => !r || g.isOutdoor(r)
      l.rooms.forEach((a, i) => l.rooms.slice(i + 1).forEach((o) => g.rectsOf(a).some((r) => g.rectsOf(o).some((q) => Math.min(r.x + r.w, q.x + q.w) - Math.max(r.x, q.x) > 0.01 && Math.min(r.z + r.d, q.z + q.d) - Math.max(r.z, q.z) > 0.01)) && wrong.push(`${a.name} over ${o.name}`)))
      let front = 0
      for (const it of l.items) {
        const r = checkItem({ ...l, items: l.items.filter((o) => o.id !== it.id) }, it)
        if (!r.ok) wrong.push(`${it.kind}: ${r.reason}`)
        if (it.kind !== 'door' && it.kind !== 'window') continue
        const s = g.doorSides(it, l.rooms)
        if (it.kind === 'window' && out(s.front) === out(s.back)) wrong.push(`window between ${s.front?.name} and ${s.back?.name}`)
        if (it.kind === 'door' && out(s.front) && out(s.back)) wrong.push(`door outdoors by ${s.front?.name ?? s.back?.name}`)
        if (it.kind === 'door' && out(s.front) !== out(s.back) && it.variant !== 'sliding' && !isWallOpening(it)) front += 1
      }
      // Every indoor room is reached from the one with the stairs or the front door
      const inside = l.rooms.filter((r) => !g.isOutdoor(r))
      const stairs = l.items.find((i) => i.kind === 'stairs')
      const start = (stairs && g.roomAt(inside, stairs.x, stairs.z)) ?? inside.find((r) => /Hall/.test(r.name)) ?? inside[0]
      const seen = new Set([start?.id])
      for (let n = -1; n !== seen.size; ) {
        n = seen.size
        for (const d of l.items)
          if (d.kind === 'door') {
            const s = g.doorSides(d, l.rooms)
            if (out(s.front) || out(s.back)) continue
            if (seen.has(s.front.id)) seen.add(s.back.id)
            if (seen.has(s.back.id)) seen.add(s.front.id)
          }
      }
      return { id: l.id, name: l.name, elevation: l.elevation ?? 0, rooms: l.rooms.map((r) => r.name), stairs: l.items.filter((i) => i.kind === 'stairs').map((i) => [i.x, i.z, i.rot]), front, wrong, lost: inside.filter((r) => !seen.has(r.id)).map((r) => r.name) }
    })
  })

const LAMPS = [
  ['light.living', 'Living room', 'on', { friendly_name: 'Living room lamp', supported_color_modes: ['onoff'], color_mode: 'onoff' }],
  ['light.bedroom', 'Bedroom', 'on', { friendly_name: 'Bedroom lamp', supported_color_modes: ['onoff'], color_mode: 'onoff' }],
  ['light.kids', 'Kids room', 'off', { friendly_name: 'Kids room lamp', supported_color_modes: ['onoff'] }],
  ['cover.garage', 'Garage', 'closed', { friendly_name: 'Garage door', device_class: 'garage', supported_features: 11 }],
]

// --- The plan of a house with a basement and two floors ---
{
  await build(
    {
      Cellar: [-1, 'Utility room, Storage room'],
      'Ground floor': [0, 'Living room, Kitchen, Dining room, Hallway, Toilet, Garage, Driveway, Terrace, Garden'],
      Upstairs: [1, 'Bedroom, Kids room, Bathroom, Office'],
    },
    LAMPS,
  )
  const plan = await study()
  const by = Object.fromEntries(plan.map((l) => [l.elevation, l]))
  const has = (e, list) => list.every((n) => by[e]?.rooms.includes(n))
  ok(plan.length === 3 && has(-1, ['Utility room', 'Storage room']) && has(0, ['Living room', 'Kitchen', 'Garage', 'Garden']) && has(1, ['Bedroom', 'Kids room', 'Bathroom', 'Office']), `The floors of Home Assistant become the floors of the plan (${plan.map((l) => `${l.name} ${l.elevation}: ${l.rooms.length} rooms`).join('; ')})`)
  ok(by[0]?.name === 'Ground floor' && by[1]?.name === 'Upstairs' && by[-1]?.name === 'Cellar' && (await levelId()) === by[0].id, `They keep their names, and the ground floor is open`)
  const [low, ground] = [by[-1].stairs[0], by[0].stairs[0]]
  ok(low && ground && Math.hypot(low[0] - ground[0], low[1] - ground[1]) < 0.3 && !by[1].stairs.length, `Stairs lead from floor to floor, one above the other (cellar ${low}, ground floor ${ground})`)
  const wrong = plan.flatMap((l) => l.wrong.map((w) => `${l.name}: ${w}`))
  ok(!wrong.length, `Nothing breaks a placement rule, windows are only in outer walls and no door stands in the open (${wrong.join('; ') || 'nothing wrong'})`)
  const lost = plan.flatMap((l) => l.lost)
  ok(!lost.length, `Every room is reached from the hall (${lost.join(', ') || 'all'})`)
  ok(by[0].front === 1 && !by[1].front && !by[-1].front, `The house has one front door (${plan.map((l) => l.front).join('/')})`)
  const outside = await p.evaluate(async () => {
    const g = await import('/src/model/geometry.ts')
    const l = window.__homescape.getState().layout.layout.levels.find((x) => (x.elevation ?? 0) === 0)
    const door = l.items.find((i) => i.kind === 'garageDoor')
    const s = door && g.doorSides(door, l.rooms)
    return { bound: door?.entityId, sides: [s?.front?.name, s?.back?.name], outdoor: l.rooms.filter((r) => g.isOutdoor(r)).map((r) => r.name) }
  })
  // Up and down in the walk: the flight up and the one from the cellar are above each other
  const st = await p.evaluate(() => window.__homescape.getState().layout.layout.levels.find((x) => (x.elevation ?? 0) === 0).items.find((i) => i.kind === 'stairs'))
  const at = (lx, lz) => [st.x + lx * Math.cos(st.rot) + lz * Math.sin(st.rot), st.z - lx * Math.sin(st.rot) + lz * Math.cos(st.rot)]
  /** Walks straight on from a point beside the stairs until `done` */
  const walk = async (lx, lz, turn, done) => {
    await H('fpsTeleport', ...at(lx, lz), st.rot + turn, 0)
    await p.waitForTimeout(300)
    await p.keyboard.down('KeyW')
    const there = await until(done, 90_000)
    await p.keyboard.up('KeyW')
    return there
  }
  await setLevel(by[0].id)
  await p.click('#fps-toggle')
  await p.waitForSelector('#fps-hud')
  await p.waitForTimeout(500)
  const landing = await walk(-0.55, 1.7, 0, async () => (await H('fps')).h > 1.35)
  const up = await walk(0.55, -0.7, Math.PI, async () => (await levelId()) === by[1].id)
  await setLevel(by[0].id)
  const down = await walk(0.55, 1.75, 0, async () => (await levelId()) === by[-1].id)
  ok(landing && up && down, `In the walk the stairs lead up from the ground floor and down into the cellar (landing ${landing}, up ${up}, down ${down})`)
  await p.click('#fps-toggle')
  await p.waitForSelector('#fps-hud', { state: 'detached' })
  await setLevel(by[0].id)
  ok(outside.bound === 'cover.garage' && outside.sides.includes('Garage') && outside.sides.includes('Driveway'), `The garage door opens onto the driveway (${outside.sides.join(' / ')}, ${outside.bound})`)
}

// --- A home without floors in Home Assistant: rows as before for a few rooms, a house with a hall for many ---
{
  await build({ '': [0, 'Living room, Kitchen, Bedroom, Bathroom, Hallway'] })
  const [small] = await study()
  ok(!small.wrong.length && !small.lost.length && !small.stairs.length, `A flat of five rooms stays on one floor without stairs (${[...small.wrong, ...small.lost].join('; ') || 'nothing wrong'})`)
  await build({ '': [0, 'Living room, Kitchen, Dining room, Bedroom, Kids room, Guest room, Bathroom, Toilet, Office, Hallway, Garage, Terrace'] })
  const [big] = await study()
  ok(!big.wrong.length && !big.lost.length && big.front === 1, `A house of eleven rooms on one floor: every room reachable, one front door (${[...big.wrong, ...big.lost].join('; ') || 'nothing wrong'}, ${big.front})`)
}

// --- The closed house ---
await build({ 'Ground floor': [0, 'Living room, Kitchen, Dining room, Hallway, Toilet, Garage, Driveway, Terrace, Garden'], Upstairs: [1, 'Bedroom, Kids room, Bathroom, Office'] }, [
  ...LAMPS,
  ['camera.house', 'Bedroom', 'streaming', { friendly_name: 'House camera', supported_features: 0 }],
])
const ids = await p.evaluate(async () => {
  const g = await import('/src/model/geometry.ts')
  const s = window.__homescape.getState().layout
  const [l0, l1] = [0, 1].map((e) => s.layout.levels.find((l) => (l.elevation ?? 0) === e))
  const room = (l, n) => l.rooms.find((r) => r.name === n)
  // The camera hangs outside on the wall of the upper floor that faces the viewer: moved there by hand
  const wall = l1.rooms.flatMap((r) => g.wallRuns(r, l1.rooms).filter((w) => !w.interior && w.side === 'front').map((w) => ({ w, r }))).sort((a, b) => b.w.a1 - b.w.a0 - (a.w.a1 - a.w.a0))[0]
  s.setMode('view')
  return { l0: l0.id, l1: l1.id, bed: l1.items.find((i) => i.kind === 'bed').id, living: room(l0, 'Living room').id, kids: room(l1, 'Kids room').id, wall: wall && { z: wall.w.line, x0: wall.w.a0, x1: wall.w.a1, room: wall.r.id } }
})
await home()
{
  const shut = await closed()
  const roof = await H('roof')
  const bed = await H('itemObject', ids.bed)
  ok(shut && roof.alpha[ids.l0] > 0.99 && roof.alpha[ids.l1] > 0.99 && bed.visible && Math.abs(bed.y - 2.8) < 0.1, `From afar the house is complete while the ground floor is open: the upper floor stands on it, both with their roofs (${JSON.stringify(roof.alpha)}, bed at ${bed.y.toFixed(2)} m)`)
  const top = await p.evaluate(() => window.__homescape.project(0, 8.2, -4))
  ok(top.y > 60, `The picture leaves room for its roof (${Math.round(top.y)} px from the top)`)
  const names = await until(async () => {
    const list = await p.locator('[data-room-tag]').evaluateAll((l) => l.filter((x) => getComputedStyle(x).visibility !== 'hidden' && Number(getComputedStyle(x).opacity) > 0.5).map((x) => x.textContent))
    return !list.some((n) => /Kitchen|Living|Hallway/.test(n)) && list
  })
  ok(names, `The names of the rooms inside are not written on another floor's windows (${names || 'they are'})`)
  await p.screenshot({ path: 'shots/house-closed.png' })
}

/** A point of an outer wall of the upper floor that the camera sees, away from its windows and the interface */
const spotOn = (kind) =>
  p.evaluate(
    async ([l1, kind]) => {
      const H = window.__homescape
      const g = await import('/src/model/geometry.ts')
      const s = H.getState().layout
      const level = s.layout.levels.find((l) => l.id === l1)
      const y0 = ((level.elevation ?? 0) - (s.layout.levels.find((l) => l.id === s.levelId).elevation ?? 0)) * 2.8
      const [cx, cy, cz] = H.camera().at
      const seen = async (x, y, z) => {
        const at = H.project(x, y, z)
        if (document.elementFromPoint(at.x, at.y)?.tagName !== 'CANVAS') return null
        const d = Math.hypot(x - cx, y - cy, z - cz)
        const hit = await H.pick(cx, cy, cz, (x - cx) / d, (y - cy) / d, (z - cz) / d)
        return hit && Math.abs(hit.distance - d) < 0.35 ? at : null
      }
      const wins = level.items.filter((i) => i.kind === 'window').map((i) => ({ i, a: g.apertureOf(i) }))
      for (const r of level.rooms) {
        if (g.isOutdoor(r)) continue
        for (const w of g.wallRuns(r, level.rooms)) {
          if (w.interior) continue
          const own = wins.filter(({ i, a }) => a && a.horizontal === w.horizontal && Math.abs(a.line - w.line) < 0.05 && a.along > w.a0 && a.along < w.a1 && !i.entityId)
          const out = w.side === 'back' || w.side === 'left' ? -1 : 1
          const spots = kind === 'window' ? own.map(({ a }) => [a.along, (a.y0 + a.y1) / 2]) : [0.2, 0.35, 0.65, 0.8].map((k) => w.a0 + (w.a1 - w.a0) * k).filter((a) => !own.some((o) => Math.abs(o.a.along - a) < o.a.half + 0.3)).map((a) => [a, 1.2])
          for (const [a, h] of spots) {
            const at = await seen(w.horizontal ? a : w.line + out * 0.05, y0 + h, w.horizontal ? w.line + out * 0.05 : a)
            if (at) return { ...at, room: r.id, name: r.name }
          }
        }
      }
      return null
    },
    [ids.l1, kind],
  )

{
  const spot = await spotOn('wall')
  const n = (await calls()).length
  // How high the house stands against the camera's target, in every frame while the floors change
  await p.evaluate((bed) => {
    window.__heights = []
    window.__rec = true
    const step = async () => {
      const o = await window.__homescape.itemObject(bed)
      window.__heights.push(o.y - window.__homescape.camera().target[1])
      if (window.__rec) requestAnimationFrame(step)
    }
    void step()
  }, ids.bed)
  if (spot) await p.mouse.click(spot.x, spot.y)
  const picked = await until(() => p.evaluate(() => window.__homescape.getState().layout.selection))
  ok(spot && picked?.type === 'room' && picked.id === spot.room && (await levelId()) === ids.l1 && (await calls()).length === n, `A press on a wall of the upper floor opens the room behind it (${spot?.name}) and switches nothing`)
  const lifted = await open()
  await p.waitForTimeout(400)
  const heights = await p.evaluate(() => {
    window.__rec = false
    return window.__heights
  })
  ok(lifted && Math.min(...heights) > -0.5 && Math.max(...heights) < 1.9, `The roof lifts, and the house does not jump under the camera while its floors change (${Math.min(...heights).toFixed(2)} to ${Math.max(...heights).toFixed(2)} m, ${heights.length} frames)`)
}
{
  await home()
  await closed()
  const spot = await spotOn('window')
  if (spot) await p.mouse.click(spot.x, spot.y)
  const picked = await until(() => p.evaluate(() => window.__homescape.getState().layout.selection))
  ok(spot && picked?.type === 'room' && picked.id === spot.room, `So does a press on a window (${spot?.name})`)
}
{
  await setLevel(ids.l0)
  await p.evaluate((id) => window.__homescape.focusRoom(id), ids.living)
  const lifted = await open()
  const bed = await H('itemObject', ids.bed)
  await home()
  await closed()
  const again = await H('itemObject', ids.bed)
  ok(lifted && !bed.visible && again.visible && again.uuid === bed.uuid, 'A room of the ground floor lifts the upper floor off with the roof; it waits hidden and comes back as it was, nothing is built again')
}

// --- A camera on the outside of the upper floor opens its live picture ---
if (ids.wall) {
  const at = await p.evaluate(
    async ([l1, w]) => {
      const H = window.__homescape
      const s = H.getState().layout
      const cam = s.layout.levels.flatMap((l) => l.items).find((i) => i.entityId === 'camera.house')
      const level = s.layout.levels.find((l) => l.id === l1)
      // Next to a corner, where no window is, and below the shadow of the eaves: from above they hide the top of the wall
      const x = w.x0 + 0.5
      const item = { ...cam, kind: 'camera', x, z: w.z + 0.13, rot: 0, y: -0.9 }
      s.setLayout({ ...s.layout, levels: s.layout.levels.map((l) => (l.id === level.id ? { ...l, items: [...l.items.filter((i) => i.id !== cam.id), item] } : { ...l, items: l.items.filter((i) => i.id !== cam.id) })) })
      H.setMode('view')
      return { id: cam.id, x, z: item.z }
    },
    [ids.l1, ids.wall],
  )
  await setLevel(ids.l0)
  await home()
  await closed()
  // Where the ray of the viewer meets it
  const spot = await p.evaluate(async ({ id, x, z }) => {
    const H = window.__homescape
    const [cx, cy, cz] = H.camera().at
    for (let y = 2.8 + 0.6; y < 2.8 + 2.4; y += 0.04)
      for (const dz of [0, 0.06, 0.12]) {
        const d = Math.hypot(x - cx, y - cy, z + dz - cz)
        const hit = await H.pick(cx, cy, cz, (x - cx) / d, (y - cy) / d, (z + dz - cz) / d)
        if (hit?.itemId === id) return H.project(x, y, z + dz)
      }
    return null
  }, at)
  if (spot) await p.mouse.click(spot.x, spot.y)
  const live = await until(async () => (await p.locator('#camera-viewer').count()) > 0, 6000)
  ok(spot && live, `A camera on the wall of the upper floor opens its live picture while the ground floor is open (${spot ? 'pressed' : 'not in sight'})`)
  await p.keyboard.press('Escape')
}

// --- At night the windows tell where the light is on ---
/** What shines through the windows, with the room behind each */
const windows = () =>
  p.evaluate(async () => {
    const g = await import('/src/model/geometry.ts')
    const { levels } = window.__homescape.getState().layout.layout
    return (await window.__homescape.windows()).flatMap((w) => {
      const l = levels.find((x) => x.id === w.level)
      const i = l?.items.find((x) => x.id === w.id)
      return i ? [{ ...w, room: g.roomAt(l.rooms, i.x, i.z)?.name }] : []
    })
  })
{
  await p.evaluate(() => window.__homescape.setTheme('night'))
  await setLevel(ids.l0)
  await home()
  await closed()
  const lit = await until(async () => {
    const w = await windows()
    const upstairs = w.filter((x) => x.level === ids.l1)
    return upstairs.some((x) => x.room === 'Bedroom' && x.light > 0.2) && upstairs.every((x) => x.room === 'Bedroom' || x.light === 0) && w.some((x) => x.room === 'Living room' && x.light > 0.2) && w
  })
  ok(lit, `At night the windows of the rooms with a lamp on glow, upstairs too, the others stay dark (${lit ? lit.filter((x) => x.light).map((x) => x.room).join(', ') : JSON.stringify(await windows())})`)
  const upper = await until(async () => (await H('roomLights')).filter((l) => l.pos[1] > 2.8).length)
  ok(upper, `The lamps of the upper floor light its rooms too (${upper} lights)`)
  await H('fakeEntity', { entity_id: 'light.bedroom', state: 'off', attributes: { friendly_name: 'Bedroom lamp', supported_color_modes: ['onoff'] }, last_changed: new Date().toISOString() })
  const dark = await until(async () => (await windows()).filter((x) => x.level === ids.l1).every((x) => x.light === 0))
  ok(dark, 'and go dark with the lamp')
  await p.screenshot({ path: 'shots/house-night.png' })
  await p.evaluate(() => window.__homescape.setTheme('day'))
}

// --- Edit mode: the house closes while its exterior is chosen ---
{
  await p.evaluate(() => {
    window.__homescape.select(null)
    window.__homescape.setMode('edit')
  })
  const lifted = await open()
  await p.waitForSelector('#house-exterior')
  await p.locator('#house-exterior [data-roof="metal"]').click()
  const shown = await closed()
  const pressed = await p.getAttribute('#exterior-preview', 'aria-pressed')
  ok(lifted && shown && pressed === 'true', 'Edit mode opens the house; choosing a roof closes it, so it can be seen')
  await p.screenshot({ path: 'shots/house-exterior.png' })
  await p.evaluate((id) => window.__homescape.select({ type: 'room', id }), ids.living)
  ok(await open(), 'and it opens again for everything else')
  await p.evaluate(() => {
    window.__homescape.select(null)
    window.__homescape.setMode('view')
  })
}

// --- Without the roof, and in a flat, there are no floors above ---
{
  await home()
  await closed()
  await p.keyboard.press('t')
  const off = await open()
  const bed = await until(async () => (await H('itemObject', ids.bed)) === null)
  ok(off && bed, 'With the roof hidden (T) only the open floor is there')
  await p.keyboard.press('t')
  await closed()
  await p.evaluate(() => window.__homescape.getState().layout.setApartment({ floor: 2 }))
  const flat = await until(async () => (await H('itemObject', ids.bed)) === null && !(await H('roof')).covered)
  ok(flat, 'A flat has no floors above it and no roof')
  await p.evaluate(() => window.__homescape.getState().layout.undo())
}

ok(!errors.length, `No errors on the page (${errors.join(' | ') || 'none'})`)
await b.close()
process.exit(failures ? 1 : 0)
