// Home Assistant's people regression test (user request, 21 Dec 2026: "people should be added by themselves"): person.*
// entities join the household on their own (names, photos, at home or away), someone who leaves walks out of the front door
// and someone who comes home walks in, a room presence sensor (Bermuda, ESPresense) puts them in their room, new people
// appear, removed ones stay out, and nothing is written to the plan before the user edits the household.
// Works on a small plan with a fake Home Assistant (dev/fakeLive.ts); nothing real is contacted.
// `npm run dev` must be running first. Run: npm run check:persons
import { chromium } from 'playwright'
import { daytime } from './daytime.mjs'
import { roofOff } from './roof-off.mjs'
import { mkdirSync } from 'node:fs'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'
mkdirSync('shots', { recursive: true })
let failures = 0
const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}
const b = daytime(roofOff(await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })))
const ctx = await b.newContext({ viewport: { width: 1100, height: 700 }, locale: 'en-US' })
await ctx.addInitScript(() => {
  localStorage.setItem('homescape-hint-controls', '1')
  localStorage.setItem('homescape-lite', '1')
})
const p = await ctx.newPage()
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkqP9fDwAEhQGAh3sYJwAAAABJRU5ErkJggg==', 'base64')
let photos = 0
await p.route('**/api/image/**', (r) => (photos++, r.fulfill({ contentType: 'image/png', body: pixel })))
await p.goto(BASE)
await p.waitForSelector('body[data-ready="1"]')

// --- Pure logic: who is in the household ---
{
  const r = await p.evaluate(async () => {
    const m = await import('/src/model/persons.ts')
    const e = (id, name, state = 'home') => ({ entity_id: `person.${id}`, state, attributes: { friendly_name: name } })
    const ana = e('ana', 'Ana Novak')
    const marko = e('marko', 'Marko')
    const who = (h) => h.map((p) => `${p.name}${p.entity ? `=${p.entity.slice(7)}` : ''}`).join()
    const own = (people, ignored) => ({ people: people.map((name, i) => ({ id: `r${i}`, name, gender: 'female', bed: `b${i}` })), ignored })
    return {
      none: who(m.householdOf(undefined, 2, [])),
      fresh: who(m.householdOf(undefined, 2, [ana, marko])),
      named: who(m.householdOf(own(['ana', 'Guest']), 2, [ana, marko])),
      placeholder: who(m.householdOf(own(['Person 1', 'Person 2']), 2, [ana, marko])),
      bed: m.householdOf(own(['Person 1']), 2, [ana])[0].bed,
      ignored: who(m.householdOf(own(['Ana Novak'], ['person.marko']), 2, [ana, marko])),
      max: m.householdOf(undefined, 2, Array.from({ length: 9 }, (_, k) => e(`p${k}`, `P${k}`))).length,
      zone: [m.zoneOf(e('x', 'X', 'Work')), m.isAway(e('x', 'X', 'not_home')), m.isAway(e('x', 'X', 'unknown'))],
    }
  })
  ok(r.none === 'Person 1,Person 2', `Without person entities the household is the default one (${r.none})`)
  ok(r.fresh === 'Ana Novak=ana,Marko=marko', `Home Assistant's people are the household of a plan without one (${r.fresh})`)
  ok(r.named === 'ana=ana,Guest,Marko=marko', `Someone with the same name is that person, the others are added (${r.named})`)
  ok(r.placeholder === 'Ana Novak=ana,Marko=marko' && r.bed === 'b0', `Default people ("Person 1") become Home Assistant's people and keep their beds (${r.placeholder})`)
  ok(r.ignored === 'Ana Novak=ana', `A person the user removed is not added again (${r.ignored})`)
  ok(r.max === 6 && r.zone[0] === 'Work' && r.zone[1] === true && r.zone[2] === false, `At most six; a zone means away, an unknown state counts as at home (${r.max}, ${r.zone})`)
}

const person = (id, name, state, extra = {}) => ({ entity_id: `person.${id}`, state, attributes: { friendly_name: name, ...extra }, last_changed: new Date().toISOString() })
await p.evaluate(
  async (entities) => {
    const H = window.__homescape
    await H.fakeHome({ entities: Object.fromEntries(entities.map((e) => [e.entity_id, e])), devices: { 'device_tracker.ana_phone': 'phone', 'sensor.ana_phone_area': 'phone', 'sensor.ana_phone_battery': 'phone' } })
    await H.fakeLive([{ area_id: 'living', name: 'Living room' }])
    H.getState().layout.setLayout({
      version: 1,
      levels: [
        {
          id: 'l0',
          name: '',
          rooms: [
            { id: 'hall', name: 'Hall', x: 0, z: 0, w: 3, d: 4, floor: 'parquet' },
            { id: 'living', name: 'Living room', x: 3, z: 0, w: 5, d: 4, floor: 'parquet' },
            { id: 'kitchen', name: 'Kitchen', x: 0, z: -3.5, w: 4, d: 3.5, floor: 'tile' },
          ],
          items: [
            { id: 'front', kind: 'door', x: 1.5, z: 3.79, rot: Math.PI, entityId: null },
            { id: 'd1', kind: 'door', x: 3.21, z: 2, rot: Math.PI / 2, entityId: null },
            { id: 'd2', kind: 'door', x: 1.5, z: 0.21, rot: 0, entityId: null },
            { id: 'sofa', kind: 'sofa', x: 5.5, z: 0.6, rot: 0, entityId: null },
            { id: 'chair', kind: 'armchair', x: 7, z: 2.8, rot: -Math.PI / 2, entityId: null },
            { id: 'fridge', kind: 'fridge', x: 0.45, z: -3.1, rot: 0, entityId: null },
          ],
        },
      ],
    })
    H.setMode('view')
  },
  [
    person('ana', 'Ana', 'home', { device_trackers: ['device_tracker.ana_phone'], entity_picture: '/api/image/serve/ana/512x512' }),
    person('eva', 'Eva', 'Work'),
    person('marko', 'Marko', 'home'),
    { entity_id: 'device_tracker.ana_phone', state: 'home', attributes: { friendly_name: 'Ana phone' } },
    { entity_id: 'sensor.ana_phone_area', state: 'Kitchen', attributes: { friendly_name: 'Ana phone area' } },
    { entity_id: 'sensor.ana_phone_battery', state: '80', attributes: { friendly_name: 'Ana phone battery' } },
  ],
)
const people = () => p.evaluate(() => window.__homescape.people())
const until = async (test, ms = 12000) => {
  const end = Date.now() + ms
  for (;;) {
    const v = await people()
    if (test(v) || Date.now() > end) return v
    await p.waitForTimeout(100)
  }
}
/** Changes an entity and waits until it is on the screen: the readings of a home are gathered for a moment (src/ha/gather.ts) */
const set = (e) =>
  p.evaluate(async (e) => {
    const H = window.__homescape
    const was = H.entity(e.entity_id)
    await H.fakeEntity(e)
    for (let i = 0; H.entity(e.entity_id) === was && i < 100; i++) await new Promise((r) => setTimeout(r, 20))
  }, e)
const slots = (v) => v.persons.map((q) => q.slot).join()
const household = () => p.evaluate(() => window.__homescape.getState().layout.layout.household ?? null)

// --- In the scene: the ones at home, by name, the one away not ---
let v = await until((q) => q.persons.length === 2 && q.persons.find((s) => s.slot === 0)?.roomId === 'kitchen')
ok(v.plan.count === 2 && slots(v) === '0,2' && v.plan.out?.join() === '1', `The two people at home are drawn, the one at work is not (slots ${slots(v)}, away ${v.plan.out})`)
ok(v.persons.find((q) => q.slot === 0)?.roomId === 'kitchen', `Ana is in the room her phone's area sensor names (${v.persons.find((q) => q.slot === 0)?.roomId})`)
ok((await household()) === null, 'Nothing is written to the plan for it')

// --- Moving to another room (an ESPresense style name) ---
await set({ entity_id: 'sensor.ana_phone_area', state: 'living_room', attributes: { friendly_name: 'Ana phone area' } })
v = await until((q) => q.persons.find((s) => s.slot === 0)?.roomId === 'living' && !q.persons.find((s) => s.slot === 0)?.walking)
const ana = v.persons.find((q) => q.slot === 0)
ok(ana?.roomId === 'living' && ana.x > 3, `She walks to the living room when the sensor says so (x ${ana?.x.toFixed(1)})`)

// --- Leaving through the front door, coming home through it ---
await set(person('marko', 'Marko', 'not_home'))
v = await until((q) => q.leaving.some((s) => s.slot === 2), 4000)
const left = v.leaving.length > 0
let door = null
for (const end = Date.now() + 30000; Date.now() < end; ) {
  v = await people()
  if (!v.leaving.length) break
  door = v.leaving[0]
  await p.waitForTimeout(60)
}
ok(left && !v.leaving.length && !v.persons.some((q) => q.slot === 2) && door && Math.hypot(door.x - 1.5, door.z - 4.4) < 1.6, `Someone who leaves walks out of the front door and is gone (last seen at ${door?.x.toFixed(1)}, ${door?.z.toFixed(1)})`)
await set(person('eva', 'Eva', 'home'))
v = await until((q) => q.persons.some((s) => s.slot === 1), 4000)
const eva = v.persons.find((q) => q.slot === 1)
ok(eva && eva.walking && eva.z > 2.4, `Someone who comes home walks in through the front door (at ${eva?.x.toFixed(1)}, ${eva?.z.toFixed(1)})`)

// --- A new person in Home Assistant is added by itself ---
await set(person('zala', 'Zala', 'home'))
v = await until((q) => q.persons.some((s) => s.slot === 3), 4000)
ok(v.persons.some((q) => q.slot === 3) && (await household()) === null, 'A person added in Home Assistant appears by itself')

// --- The info tile and the panel ---
const press = (sel) => p.evaluate((q) => document.querySelector(q)?.click(), sel)
const tile = await p.locator('#kpi-people').innerText()
await press('#kpi-people')
await p.waitForSelector('#household-editor')
const rows = await p.$$eval('#household-editor [data-person]', (els) => els.map((el) => `${el.querySelector('input').value}:${el.querySelector('[data-where]')?.textContent}`))
ok(/3\/4/.test(tile), `The tile says who is home (${tile.replace(/\s+/g, ' ')})`)
ok(rows.join() === 'Ana:Living room,Eva:At home,Marko:Away,Zala:At home', `The panel lists everyone with where they are (${rows.join()})`)
ok(photos > 0 && (await p.$eval('#resident-where-0 img', (i) => i.naturalWidth > 0).catch(() => false)), 'With their Home Assistant photo')
await p.screenshot({ path: 'shots/persons-panel.png' })

// --- Editing keeps the link; removing someone keeps them out; adding them back ---
await p.fill('#resident-name-0', 'Mum')
await p.press('#resident-name-0', 'Enter')
await p.waitForTimeout(150)
let h = await household()
ok(h?.people.map((q) => `${q.name}=${q.entity}`).join() === 'Mum=person.ana,Eva=person.eva,Marko=person.marko,Zala=person.zala', `The first edit saves the household with its links (${h?.people.map((q) => q.name).join()})`)
await press('#resident-3 button[aria-label="Remove"]')
await p.waitForTimeout(200)
h = await household()
v = await until((q) => !q.persons.some((s) => s.slot === 3), 3000)
ok(h.people.length === 3 && h.ignored?.join() === 'person.zala' && !v.persons.some((q) => q.slot === 3), `Someone removed is not added again (${h.people.map((q) => q.name).join()}; removed ${h.ignored})`)
await press('[data-add-person="person.zala"]')
await p.waitForTimeout(200)
h = await household()
ok(h.people.length === 4 && !h.ignored && h.people[3].entity === 'person.zala', 'A button brings them back')

// --- Switched off: only the plan's household ---
await p.evaluate(() => window.__homescape.getState().layout.setHousehold(null))
await press('#people-auto')
await p.waitForTimeout(200)
const plain = await p.$$eval('#household-editor [id^="resident-name-"]', (els) => els.map((el) => el.value))
await press('#people-auto')
await p.waitForTimeout(200)
const again = await p.$$eval('#household-editor [id^="resident-name-"]', (els) => els.map((el) => el.value))
ok(plain.join() === 'Person 1,Person 2' && again.length === 4, `The switch turns adding by themselves off and on (${plain.join()}; ${again.join()})`)

// --- Nobody home; the Dashboard's card ---
for (const [id, name] of [['ana', 'Ana'], ['eva', 'Eva'], ['zala', 'Zala']]) await set(person(id, name, 'not_home'))
v = await until((q) => !q.persons.length && !q.leaving.length, 9000)
const status = await p.locator('#people-status').innerText()
ok(v.plan.mode === 'away' && !v.plan.spots.length && /Out · nobody home/.test(status), `When everybody left the home is empty (${status.replace(/\s+/g, ' ')})`)
await p.evaluate(() => document.querySelector('#people-close')?.click())
await p.evaluate(() => [...document.querySelectorAll('button')].find((el) => el.textContent.trim() === 'Dashboard')?.click())
await p.waitForSelector('[data-who]', { timeout: 5000 }).catch(() => {})
const card = await p.$$eval('[data-who]', (els) => els.map((el) => el.textContent))
ok(card.length === 4 && card.every((s) => /Away · since/.test(s)), `The Dashboard's People card says where everyone is and since when (${card[0]})`)
await p.screenshot({ path: 'shots/persons-dashboard.png' })

ok(errors.length === 0, `No page errors${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`)
await b.close()
if (failures) {
  console.log(`\n${failures} checks failed`)
  process.exit(1)
}
console.log('\nAll checks passed')
