// Household regression test (user request, 17 Dec 2026: "choose how many people live in the plan and their gender, which
// animals and how many, give people and animals names, and link people and animals to the bed they sleep in").
// `npm run dev` must be running first. Run: node tools/household-check.mjs
// Works on the sample home (never synced); screenshots: shots/household-*.png.
import { chromium } from 'playwright'
import { daytime } from './daytime.mjs'
import { roofOff } from './roof-off.mjs'
import { untilPage } from './until.mjs'
import { mkdirSync } from 'node:fs'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'

mkdirSync('shots', { recursive: true })
let failures = 0
const b = daytime(roofOff(await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })))
const p = await b.newPage({ viewport: { width: 1200, height: 760 }, locale: 'en-US' })
// The household made by hand; Home Assistant's people adding themselves have their own check (tools/persons-check.mjs)
await p.addInitScript(() => {
  localStorage.setItem('homescape-auto-people', '0')
  // Lite mode without street life and with the people hidden: this check does not look at the graphics, and the sample home
  // draws much faster (every step waits for a frame)
  localStorage.setItem('homescape-lite', '1')
  localStorage.setItem('homescape-people', '0')
  localStorage.setItem('homescape-street', JSON.stringify({ cars: false, walkers: false, kids: false }))
})
const errors = []
p.on('pageerror', (e) => errors.push(`${e.message} ${(e.stack ?? '').split('\n').slice(1, 3).join(' ')}`))
p.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text())
})
await p.goto(BASE)
await p.waitForSelector('body[data-ready="1"]')
await p.evaluate(() => window.__homescape.loadDemo('american'))
await p.waitForTimeout(2500)
// The sample home comes with its family; the checks start without a household
const family = await p.evaluate(() => {
  const s = window.__homescape.getState().layout
  const people = s.layout.household?.people ?? []
  s.setHousehold(null)
  return people.map((q) => q.name).join()
})

const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}
const layout = () => p.evaluate(() => JSON.parse(JSON.stringify(window.__homescape.getState().layout.layout)))
const shot = (name) => p.screenshot({ path: `shots/household-${name}.png` })
const UP = 'us-lvl-1'
const MASTER = 'us-u-bed-1'
const ETHAN = 'us-u-bed-2'

// --- Pure logic: beds at night on the sample home's upper floor (no motion, alarm on Night) ---
{
  const r = await p.evaluate(
    ([UP, MASTER, ETHAN]) =>
      import('/src/model/people.ts').then((m) => {
        const L = window.__homescape.getState().layout.layout.levels.find((l) => l.id === UP)
        const plan = (residents, beds, level = L) => m.planPeople({ level, entities: {}, alarm: 'armed_night', now: Date.now(), residents, beds })
        // Ethan's bed made a single bed (0.9 m wide)
        const narrow = { ...L, items: L.items.map((i) => (i.id === ETHAN ? { ...i, len: 0.9 } : i)) }
        const two = plan(2, [{ bed: MASTER }, { bed: MASTER }])
        const away = plan(3, [{ bed: MASTER }, { elsewhere: true }, { bed: ETHAN }])
        const free = plan(2, [{ bed: MASTER }, undefined])
        const single = plan(2, [{ bed: ETHAN }, { bed: ETHAN }], narrow)
        const s = (pl) => pl.spots.map((q) => ({ who: q.who, bed: q.bedId, x: q.x, z: q.z }))
        return { mode: two.mode, two: s(two), away: s(away), awayAsleep: away.asleep, free: s(free), single: s(single) }
      }),
    [UP, MASTER, ETHAN],
  )
  const [a, c] = r.two
  ok(r.mode === 'sleep' && r.two.length === 2 && a.who === 0 && c.who === 1 && a.bed === MASTER && c.bed === MASTER && Math.hypot(a.x - c.x, a.z - c.z) > 0.5, `Two people with the same double bed sleep side by side in it (${JSON.stringify(r.two.map((q) => [q.who, q.bed]))})`)
  ok(r.away.length === 2 && !r.away.some((q) => q.who === 1) && r.away.find((q) => q.who === 2)?.bed === ETHAN && r.awayAsleep?.join() === '0,1,2', `Someone whose bed is on another floor is not on this one at night; the others are in their own beds (${JSON.stringify(r.away.map((q) => [q.who, q.bed]))}, asleep ${r.awayAsleep})`)
  ok(r.free.find((q) => q.who === 1)?.bed && r.free.find((q) => q.who === 1).bed !== MASTER, `Someone without a bed takes a free one nobody has (${r.free.find((q) => q.who === 1)?.bed})`)
  ok(r.single.length === 2 && r.single.filter((q) => q.bed === ETHAN).length === 1, `A single bed holds one; the second person given it sleeps in another bed (${JSON.stringify(r.single.map((q) => q.bed))})`)
}

// --- Pure logic: at night the sensors outside get nobody out of bed ---
{
  const r = await p.evaluate(() =>
    import('/src/model/people.ts').then((m) => {
      const L = window.__homescape.getState().layout.layout.levels[0]
      const at = (type) => L.rooms.find((r) => (r.type ?? 'room') === type)
      const sensor = (id, r) => ({ id, kind: 'motionSensor', x: r.x + r.w / 2, z: r.z + r.d / 2, rot: 0, entityId: `binary_sensor.${id}` })
      const level = { ...L, items: [...L.items.map((i) => ({ ...i, entityId: undefined, extras: undefined })), sensor('outside', at('garden')), sensor('inside', at('room'))] }
      const now = new Date().setHours(3, 0, 0, 0)
      const on = (id) => ({ entity_id: `binary_sensor.${id}`, state: 'on', attributes: { device_class: 'motion' }, last_changed: new Date(now - 5000).toISOString() })
      const plan = (ids, alarm, hour) => {
        const q = m.planPeople({ level, entities: Object.fromEntries(ids.map((id) => [`binary_sensor.${id}`, on(id)])), alarm, now: hour ? new Date(now).setHours(hour) : now, residents: 3 })
        return [q.mode, q.active.length].join(' ')
      }
      return [plan(['outside']), plan(['outside'], 'armed_night'), plan(['inside']), plan(['outside', 'inside']), plan(['outside'], undefined, 15)]
    }),
  )
  ok(r.join() === 'sleep 0,sleep 0,home 1,home 2,home 1', `A cat in the garden at night wakes nobody; someone up inside may go out, and by day the garden counts (${r.join(', ')})`)
}

// --- Looks: women, men, teenage girls and boys ---
{
  const r = await p.evaluate(async () => {
    const m = await import('/src/scene/humanLook.ts')
    const { FRAMES } = await import('/src/scene/humanFrame.ts')
    const of = (text) => text.split(' ').map((k) => ({ gender: k === 'man' || k === 'boy' ? 'male' : 'female', ...(k === 'girl' || k === 'boy' ? { age: 'teen' } : {}) }))
    const def = m.residentLooks(of('woman woman man man'), 6)
    const family = m.residentLooks(of('man woman girl boy girl'), 8)
    const full = m.residentLooks(of('girl girl girl girl girl girl'), 6)
    return {
      same: def.slice(0, 4).every((l, i) => l === m.LOOKS[i]),
      kinds: family.slice(0, 5).map((l) => l.kind).join(),
      guests: family.slice(5).map((l) => l.kind).join(),
      unique: new Set(family).size,
      girls: new Set(full).size,
      size: Object.fromEntries(Object.entries(FRAMES).map(([k, f]) => [k, f.scale])),
    }
  })
  ok(r.same, 'The default household keeps the looks it always had')
  ok(r.kinds === 'man,woman,girl,boy,girl' && /^(woman|man)(,(woman|man)){2}$/.test(r.guests) && r.unique === 8 && r.girls === 6, `Everyone looks like who they are, guests are grown up, nobody shares a look (${r.kinds}; guests ${r.guests})`)
  const { woman, man, girl, boy, child } = r.size
  ok(girl < woman && boy < man && girl > woman * 0.88 && boy > man * 0.86 && child < girl * 0.75, `Teenagers are a little smaller than grown-ups and much taller than children (${JSON.stringify(r.size)})`)
}

// --- Plan files: a household is checked like the rest of the plan ---
{
  const r = await p.evaluate(() =>
    import('/src/model/planFile.ts').then((m) => {
      const L = window.__homescape.getState().layout.layout
      const good = { ...L, household: { people: [{ id: 'a', name: 'Ana', gender: 'female', bed: 'x' }] } }
      const bad = { ...L, household: { people: [{ id: 'a', name: 'Ana', gender: 'robot' }] } }
      const teen = { ...L, household: { people: [{ id: 'a', name: 'Ana', gender: 'female', age: 'teen' }] } }
      return { good: m.isPlan(good) && m.isPlan(teen), bad: m.isPlan(bad), none: m.isPlan(L) }
    }),
  )
  ok(r.good && !r.bad && r.none, `A plan file with a household (and a teenager in it) reads, one with an unknown gender does not (${r.good}, ${r.bad}, ${r.none})`)
}

// --- The household editor in the People panel ---
await p.click('button[title="People: at home and outside (cars, pedestrians)"]')
await p.waitForSelector('#household-editor')
const setName = async (sel, v) => {
  await p.fill(sel, v)
  await p.press(sel, 'Enter')
  await p.waitForTimeout(150)
}
const pick = async (sel, text) => {
  const v = await p.$eval(sel, (s, text) => [...s.options].find((o) => o.text.includes(text))?.value, text)
  await p.selectOption(sel, v)
  await p.waitForTimeout(150)
}
{
  const before = (await layout()).household
  await setName('#resident-name-0', 'Ana')
  await setName('#resident-name-1', 'Marko')
  await p.click('#resident-male-1')
  await p.click('#resident-add')
  await setName('#resident-name-2', 'Luka')
  await pick('#resident-bed-0', 'Master')
  await pick('#resident-bed-1', 'Master')
  await pick('#resident-bed-2', "Ethan's room")
  const h = (await layout()).household?.people ?? []
  ok(!before && h.length === 3, `The first change makes the plan's own household (${before ? 'already one' : 'none before'}, now ${h.length} people)`)
  ok(h.map((q) => `${q.name}:${q.gender}:${q.bed}`).join() === `Ana:female:${MASTER},Marko:male:${MASTER},Luka:male:${ETHAN}`, `Names, genders and beds are saved (${h.map((q) => `${q.name}:${q.gender}:${q.bed}`).join()})`)
  await p.evaluate(() => window.__homescape.getState().layout.undo())
  await p.waitForTimeout(150)
  const undone = (await layout()).household?.people ?? []
  ok(undone[2]?.bed === undefined && undone[2]?.name === 'Luka', `Undo takes back one change (Luka's bed: ${undone[2]?.bed})`)
  await p.evaluate(() => window.__homescape.getState().layout.redo())
  // A teenage boy, a teenage girl, and grown up again
  const who = async (id) => {
    await p.click(`#resident-${id}-2`)
    await p.waitForTimeout(150)
    const q = (await layout()).household.people[2]
    return `${q.gender}${q.age ? ` ${q.age}` : ''}${(await p.getAttribute(`#resident-${id}-2`, 'aria-pressed')) === 'true' ? '' : ' (not pressed)'}`
  }
  const ages = [await who('boy'), await who('girl'), await who('male')].join()
  ok(ages === 'male teen,female teen,male', `A person of the household can be a teenage boy or girl, and grown up again (${ages})`)
  const full = await p.$$eval('#household-editor [id^="resident-name-"]', (els) => els.length)
  for (let k = full; k < 6; k++) await p.click('#resident-add')
  ok((await p.isDisabled('#resident-add')) && ((await layout()).household?.people.length ?? 0) === 6, 'At most six people')
  await p.click('#resident-5 button[aria-label="Remove"]')
  await p.click('#resident-4 button[aria-label="Remove"]')
  await p.click('#resident-3 button[aria-label="Remove"]')
  ok(((await layout()).household?.people.length ?? 0) === 3, 'People can be removed')
}

// --- Pets: names, breeds and beds; a new one ---
{
  const pets0 = (await layout()).levels.flatMap((l) => l.items.filter((i) => i.kind === 'cat' || i.kind === 'dog'))
  await setName('#pet-name-0', 'Muri')
  await pick('#pet-bed-0', 'Cat bed')
  await pick('#pet-bed-1', 'Dog house')
  await p.click('#pet-add-dog')
  await p.waitForTimeout(200)
  await setName(`#pet-name-${pets0.length}`, 'Rex')
  await pick(`#pet-variant-${pets0.length}`, 'Dalmatian')
  const L = await layout()
  const pets = L.levels.flatMap((l) => l.items.filter((i) => i.kind === 'cat' || i.kind === 'dog'))
  const cat = pets.find((i) => i.id === pets0[0].id)
  const dog = pets.find((i) => i.id === pets0[1].id)
  const rex = pets.find((i) => i.name === 'Rex')
  const bedKind = (id) => L.levels.flatMap((l) => l.items).find((i) => i.id === id)?.kind
  ok(cat?.name === 'Muri' && bedKind(cat?.bed) === 'catBed' && bedKind(dog?.bed) === 'dogHouse', `Pets get names and beds (${cat?.name}: ${bedKind(cat?.bed)}, ${dog?.name}: ${bedKind(dog?.bed)})`)
  const ground = L.levels.find((l) => l.items.some((i) => i.id === rex?.id))
  const room = ground?.rooms.find((r) => [r, ...(r.parts ?? [])].some((q) => rex && rex.x >= q.x && rex.x <= q.x + q.w && rex.z >= q.z && rex.z <= q.z + q.d))
  ok(pets.length === pets0.length + 1 && rex?.kind === 'dog' && rex.variant === 'dalmatian' && room && room.type !== 'garden', `"+ Dog" adds a dog inside the home (${rex?.variant} in ${room?.name})`)
  const r = await p.evaluate(
    ([dogBed]) =>
      import('/src/model/pets.ts').then((m) => {
        const L = window.__homescape.getState().layout.layout.levels.find((l) => l.items.some((i) => i.id === dogBed))
        const places = m.petPlaces(L, 'dog')
        let k = 0
        const rnd = () => ((k = (k * 9301 + 49297) % 233280) / 233280)
        const goals = Array.from({ length: 8 }, () =>
          m.chooseGoal({ species: 'dog', places, home: { x: 0, z: 0, rot: 0 }, pos: { x: 0, z: 0 }, needs: m.freshNeeds(rnd), mode: 'night', day: false, people: [], taken: [], feeding: false, last: null, wander: () => null, outdoor: true, bed: dogBed, rnd }),
        )
        const sleeps = goals.filter((g) => g.action === 'sleep')
        return { sleeps: sleeps.length, own: sleeps.filter((g) => g.place?.itemId === dogBed).length }
      }),
    [dog.bed],
  )
  ok(r.sleeps > 0 && r.own === r.sleeps, `At night a dog sleeps in its own bed, even a dog house in the garden (${r.own} of ${r.sleeps} sleeps)`)
  await shot('panel')
}

// --- Names above people and pets ---
{
  const on = await p.evaluate(() => localStorage.getItem('homescape-names'))
  await p.click('#names-toggle')
  const off = await p.evaluate(() => localStorage.getItem('homescape-names'))
  await p.click('#names-toggle')
  ok(on !== '0' && off === '0', `The names switch is remembered (${on} -> ${off})`)
  // Two people side by side (a sofa, a double bed): the tags do not lie on each other, from wherever the home is looked at
  const covered = async () => {
    const t = await p.evaluate(() => window.__homescape.nameTags())
    let n = 0
    t.forEach((a, i) => t.slice(i + 1).forEach((b) => (n += Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 1e-4 && Math.abs(a.y - b.y) < Math.min(a.h, b.h) * 0.93 ? 1 : 0)))
    return { tags: t.length, n }
  }
  let seen = 0
  let bad = 0
  for (let k = 0; k < 4; k++) {
    await p.keyboard.press('KeyE')
    await p.waitForTimeout(1500)
    let c = await covered()
    // Somebody may just be walking past: the names slide to their places
    for (const end = Date.now() + 5000; c.n && Date.now() < end; c = await covered()) await p.waitForTimeout(150)
    seen = Math.max(seen, c.tags)
    bad += c.n
  }
  ok(seen > 1 && bad === 0, `The names above people and pets do not cover each other (${seen} names, ${bad} on another one from four sides)`)
  // Nobody can be seen under the closed roof, so no name lies on it; whoever is in the garden keeps theirs
  await p.click('#roof-toggle')
  await p.keyboard.press('KeyF')
  await untilPage(p, async () => (await window.__homescape.roof()).lid === 1).catch(() => {})
  await p.waitForTimeout(1500)
  const under = await p.evaluate(async () => {
    const h = window.__homescape
    const s = h.getState().layout
    const level = s.layout.levels.find((l) => l.id === s.levelId)
    const rects = level.rooms.filter((r) => !['garden', 'balcony', 'terrace'].includes(r.type)).flatMap((r) => [r, ...(r.parts ?? [])])
    const indoors = (o) => rects.some((r) => o.x > r.x && o.x < r.x + r.w && o.z > r.z && o.z < r.z + r.d)
    const all = [...(await h.people()).persons, ...(await h.pets()).pets]
    return { lid: (await h.roof()).lid, tags: (await h.nameTags()).length, inside: all.filter(indoors).length, all: all.length }
  })
  ok(under.lid === 1 && under.inside > 0 && under.tags <= under.all - under.inside, `No name lies on the closed roof (${under.inside} of ${under.all} are under it, ${under.tags} names)`)
  await p.click('#roof-toggle')
}

// --- Cleanup: the sample home back as it was ---
await p.evaluate(() => {
  const s = window.__homescape.getState().layout
  s.setHousehold(null)
})
await p.evaluate(() => window.__homescape.loadDemo('american', true))
await p.waitForTimeout(500)
const again = (await layout()).household?.people ?? []
const rebuilt = again.map((q) => q.name).join()
const teens = again.filter((q) => q.age === 'teen').map((q) => q.name).join()
ok(family === 'Emma,James,Ethan,Mia' && rebuilt === family && teens === 'Ethan,Mia', `The sample home comes with its family, two of them teenagers, and is rebuilt with it, without the test household (${rebuilt}; ${teens})`)

// --- Phones and tablets: no tool column, so the People panel opens from the "More" menu as a sheet ---
for (const [name, size] of [
  ['portrait', { width: 390, height: 844 }],
  ['landscape', { width: 915, height: 412 }],
]) {
  const ctx = await b.newContext({ viewport: size, locale: 'en-US', hasTouch: true, isMobile: true })
  const q = await ctx.newPage()
  q.on('pageerror', (e) => errors.push(`${name}: ${e.message}`))
  await q.goto(BASE)
  await q.waitForSelector('body[data-ready="1"]')
  await q.click('#more-menu')
  await q.click('#people-open-mobile')
  const sheet = await q.waitForSelector('#people-sheet #people-panel', { timeout: 30000 }).catch(() => null)
  const box = await sheet?.boundingBox()
  const inside = !!box && box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width + 1 && box.y + box.height <= size.height + 1
  ok(!!sheet && inside && (await q.$$('#people-panel')).length === 1, `${name}: the "More" menu opens the People panel as a sheet inside the screen (${box ? `${Math.round(box.width)} x ${Math.round(box.height)}` : 'none'})`)
  await q.tap('#resident-add')
  const n = await q.evaluate(() => window.__homescape.getState().layout.layout.household?.people.length ?? 0)
  ok(n > 0 && (await q.isVisible('#pet-add-cat')), `${name}: people can be added there and the pet buttons are reachable (${n} people)`)
  await q.screenshot({ path: `shots/household-phone-${name}.png` })
  await q.keyboard.press('Escape')
  await q.waitForTimeout(200)
  const shut = !(await q.$('#people-sheet'))
  await q.click('#more-menu')
  await q.click('#people-open-mobile')
  await q.waitForSelector('#people-sheet')
  await q.mouse.click(size.width / 2, 8)
  await q.waitForTimeout(200)
  ok(shut && !(await q.$('#people-sheet')), `${name}: Esc and a tap beside the sheet close it`)
  await q.evaluate(() => window.__homescape.getState().layout.setHousehold(null))
  await ctx.close()
}

const errs = errors.filter((e) => !/THREE\.Clock|deprecated/i.test(e))
ok(errs.length === 0, `No page errors${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`)

await b.close()
if (failures) {
  console.log(`\n${failures} checks failed`)
  process.exit(1)
}
console.log('\nAll checks passed')
