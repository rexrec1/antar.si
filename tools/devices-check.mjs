// Devices regression test (user request, 21 Dec 2026: "a complete set of models so the app works with everything"): the
// automatic plan makes one item of each device however many entities it has, in English and in the home's own language, and
// the cards control it: lights and moods, blinds, locks, alarm, fans, robots and single rooms, plants, the closed house.
// Works with a fake Home Assistant (dev/fakeLive.ts); nothing real is contacted. `npm run dev` must be running first.
// Run: npm run check:devices
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { roofOff } from './roof-off.mjs'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'
mkdirSync('shots', { recursive: true })
let failures = 0
const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}
const b = roofOff(await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }))
const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' })
await ctx.addInitScript(() => {
  localStorage.setItem('homescape-hint-controls', '1')
  localStorage.setItem('homescape-lite', '1')
  localStorage.setItem('homescape-units', 'metric')
})
const p = await ctx.newPage()
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
await p.goto(BASE)
await p.waitForSelector('body[data-ready="1"]')

const until = async (fn, ms = 6000) => {
  for (const end = Date.now() + ms; ; ) {
    const v = await fn()
    if (v) return v
    if (Date.now() > end) return false
    await p.waitForTimeout(100)
  }
}
const calls = () => p.evaluate(() => window.__homescape.fakeLiveCalls())
/** Runs an action and gives the calls it made (waits for the first one, then a moment for its companions) */
const made = async (act, ms = 4000) => {
  const n = (await calls()).length
  await act()
  await until(async () => (await calls()).length > n, ms)
  await p.waitForTimeout(150)
  return (await calls()).slice(n)
}
const select = (id, type = 'item') => p.evaluate(([type, id]) => window.__homescape.select(id ? { type, id } : null), [type, id])
const selection = () => p.evaluate(() => window.__homescape.getState().layout.selection)
/** Changes an entity and waits until it is on the screen: the readings of a home are gathered for a moment (src/ha/gather.ts) */
const entity = (e) =>
  p.evaluate(async (x) => {
    const H = window.__homescape
    const was = H.entity(x.entity_id)
    await H.fakeEntity({ ...was, ...x, last_changed: new Date().toISOString() })
    for (let i = 0; H.entity(x.entity_id) === was && i < 100; i++) await new Promise((r) => setTimeout(r, 20))
  }, e)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
/** Presses and holds */
const hold = async (sel, ms) => {
  const box = await p.locator(sel).boundingBox()
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await p.mouse.down()
  await p.waitForTimeout(ms)
  await p.mouse.up()
}

// --- One device, one item ---
{
  /** device: [area, model, what it becomes ('' nothing, two words two items), entities [id, name, class, state, attributes]] */
  const devices = {
    'Yard camera': ['Garden', 'Reolink RLC-810A', 'camera floodlight', [['camera.yard_fluent', 'Yard Fluent'], ['camera.yard_clear', 'Yard Clear'], ['binary_sensor.yard_motion', 'Yard Motion', 'motion'], ['binary_sensor.yard_person', 'Yard Person', 'occupancy'], ['light.yard_floodlight', 'Yard Floodlight'], ['switch.yard_record_audio', 'Yard Record audio']]],
    Car: ['Garage', 'Skoda Enyaq', 'car', [['device_tracker.enyaq', 'Škoda Enyaq Location', undefined, 'home'], ['lock.enyaq_doors', 'Škoda Enyaq Doors', undefined, 'locked'], ['sensor.enyaq_battery', 'Škoda Enyaq Battery', 'battery', '64'], ['binary_sensor.enyaq_charging', 'Škoda Enyaq Charging', 'battery_charging'], ['climate.enyaq', 'Škoda Enyaq Climate', undefined, 'off', { hvac_modes: ['off', 'heat_cool'] }]]],
    Fridge: ['Kuhinja', 'Samsung RS68', 'fridge', [['binary_sensor.fridge_door', 'Refrigerator Fridge door', 'door'], ['binary_sensor.fridge_freezer_door', 'Refrigerator Freezer door', 'door'], ['sensor.fridge_temperature', 'Refrigerator Fridge temperature', 'temperature', '3.5'], ['switch.fridge_power_cool', 'Refrigerator Power cool']]],
    Phone: [null, 'Google Pixel 9', '', [['device_tracker.pixel', 'Pixel 9', undefined, 'home'], ['sensor.pixel_battery', 'Pixel 9 Battery level', 'battery', '80'], ['binary_sensor.pixel_charging', 'Pixel 9 Is charging', 'battery_charging']]],
    Tablet: ['Hodnik', 'Lenovo Tab M10', 'wallPanel', [['media_player.tablet', 'Tablica', undefined, 'idle'], ['light.tablet_screen', 'Tablica Screen'], ['switch.tablet_screensaver', 'Tablica Screensaver'], ['switch.tablet_kiosk_lock', 'Tablica Kiosk lock'], ['sensor.tablet_battery', 'Tablica Battery', 'battery', '100']]],
    'Washer plug': ['Kopalnica', 'Shelly Plug S', 'washer', [['switch.pralni_stroj', 'Pralni stroj', undefined, 'on'], ['sensor.pralni_stroj_moc', 'Pralni stroj moč', 'power', '3']]],
    Dishwasher: ['Kuhinja', 'Bosch SMV', 'dishwasher', [['switch.dishwasher_power', 'Dishwasher Power'], ['sensor.dishwasher_operation_state', 'Dishwasher Operation state', 'enum', 'run'], ['binary_sensor.dishwasher_door', 'Dishwasher Door', 'door'], ['switch.dishwasher_child_lock', 'Dishwasher Child lock']]],
    Robot: ['Dnevna soba', 'Roborock S8', 'robotVacuum', [['vacuum.robot', 'Robotski sesalnik', undefined, 'docked'], ['image.robot_map', 'Robotski sesalnik Map'], ['sensor.robot_battery', 'Robotski sesalnik Battery', 'battery', '100'], ['switch.robot_dnd', 'Robotski sesalnik Do not disturb']]],
    'Litter box': ['Kopalnica', 'Whisker Litter-Robot 4', 'litterBox', [['vacuum.litter', 'Litter-Robot Litter box', undefined, 'docked'], ['sensor.litter_waste', 'Litter-Robot Waste drawer', undefined, '40'], ['button.litter_reset', 'Litter-Robot Reset']]],
    'Roof window': ['Spalnica', 'Velux GGL', 'skylight', [['cover.roof_window', 'Strešno okno', 'window', 'closed']]],
    'Heat pump': ['Kotlovnica', 'Kronoterm', 'heatPump', [['climate.toplotna_crpalka', 'Toplotna črpalka', undefined, 'heat', { hvac_modes: ['off', 'heat'] }], ['sensor.toplotna_crpalka_zunanja', 'Toplotna črpalka zunanja temperatura', 'temperature', '-3'], ['sensor.toplotna_crpalka_moc', 'Toplotna črpalka moč', 'power', '900']]],
    Ventilation: ['Kotlovnica', 'Lunos', 'ventilation', [['fan.rekuperator', 'Rekuperator', undefined, 'on', { percentage: 40, percentage_step: 10 }]]],
    Wallbox: ['Garage', 'go-eCharger', 'evCharger', [['switch.polnilnica', 'Polnilnica Charging'], ['sensor.polnilnica_power', 'Polnilnica Power', 'power', '0'], ['sensor.polnilnica_status', 'Polnilnica Status', 'enum', 'idle']]],
    Remote: ['Dnevna soba', 'Hue dimmer switch', 'smartButton', [1, 2, 3, 4].map((n) => [`event.stikalo_${n}`, `Stikalo Button ${n}`, 'button', '2026-01-01T00:00:00+00:00'])],
    'Ceiling light': ['Dnevna soba', 'Shelly Dimmer 2', 'ceilingLight', [['light.dnevna', 'Dnevna soba stropna luč', undefined, 'off', { supported_color_modes: ['brightness'] }], ['sensor.dnevna_dimmer_temperature', 'Dnevna soba stropna luč Temperature', 'temperature', '51'], ['sensor.dnevna_dimmer_power', 'Dnevna soba stropna luč Power', 'power', '0']]],
    'Garage light': ['Garage', 'Shelly 1', 'utilityLight', [['light.garage', 'Garage light']]],
    Thermometer: ['Dnevna soba', 'Aqara WSDCGQ11LM', 'tempSensor', [['sensor.dnevna_temperature', 'Dnevna soba Temperature', 'temperature', '21.5'], ['sensor.dnevna_humidity', 'Dnevna soba Humidity', 'humidity', '48'], ['sensor.dnevna_battery', 'Dnevna soba Battery', 'battery', '90']]],
    // Named in the language of the home: their integrations still say what they are (keys below)
    'Front camera': ['Hodnik', 'Reolink Duo', 'camera', [['camera.vhod_tekoce', 'Vhod Tekoče'], ['camera.vhod_jasno', 'Vhod Jasno'], ['binary_sensor.vhod_oseba', 'Vhod Oseba'], ['switch.vhod_snemanje', 'Vhod Snemanje']]],
    Dryer: ['Kotlovnica', 'Samsung DV90', 'dryer', [['sensor.perilo_stanje_naprave', 'Perilo Stanje naprave', 'enum', 'stop'], ['sensor.perilo_moc', 'Perilo Moč', 'power', '0'], ['switch.perilo_mehcanje', 'Perilo Mehčanje']]],
    Wifi: ['Hodnik', 'FRITZ!Box 7590', 'router', [['binary_sensor.fritz_connection', 'FRITZ!Box 7590 Connection', 'connectivity', 'on'], ['switch.fritz_wifi', 'FRITZ!Box 7590 Wi-Fi 5 GHz'], ['switch.fritz_pixel_internet', 'Pixel 9 Internet access']]],
  }
  const keys = {
    'camera.vhod_tekoce': 'reolink.sub', 'camera.vhod_jasno': 'reolink.main', 'binary_sensor.vhod_oseba': 'reolink.person', 'switch.vhod_snemanje': 'reolink.record',
    'sensor.perilo_stanje_naprave': 'smartthings.dryer_machine_state', 'switch.perilo_mehcanje': 'smartthings.bubble_soak_mode',
  }
  await p.evaluate(async ([devices, words]) => {
    const H = window.__homescape
    const slug = (s) => s.toLowerCase().replace(/ /g, '_')
    const names = [...new Set(Object.values(devices).flatMap((d) => d[0] ?? []))]
    const areas = names.map((name) => ({ area_id: slug(name), name, icon: null }))
    const unit = { power: 'W', temperature: '°C', humidity: '%', battery: '%' }
    const home = { entities: {}, devices: {}, areas: {}, models: {}, words }
    for (const [device, [area, model, , list]] of Object.entries(devices))
      for (const [entity_id, friendly_name, cls, state, more] of list) {
        const measured = entity_id.startsWith('sensor.') && unit[cls]
        home.entities[entity_id] = { entity_id, state: state ?? 'off', attributes: { friendly_name, ...(cls ? { device_class: cls } : {}), ...(measured ? { unit_of_measurement: unit[cls] } : {}), ...more }, last_changed: '2026-01-01T00:00:00+00:00' }
        home.devices[entity_id] = device
        home.models[entity_id] = model
        home.areas[entity_id] = area && slug(area)
      }
    await H.fakeHome(home)
    await H.fakeLive(areas)
    H.getState().layout.clearAll()
  }, [devices, keys])
  await p.waitForSelector('button:has-text("automatically from the Home Assistant areas")')
  await p.click('button:has-text("automatically from the Home Assistant areas")')
  await until(() => p.evaluate(() => window.__homescape.getState().layout.layout.levels[0].rooms.length > 0))
  const plan = await p.evaluate(async () => {
    const { checkItem } = await import('/src/model/rules.ts')
    const l = window.__homescape.getState().layout.layout.levels[0]
    const wrong = l.items.flatMap((it) => {
      const r = checkItem({ ...l, items: l.items.filter((o) => o.id !== it.id) }, it)
      return r.ok ? [] : [`${it.kind}: ${r.reason}`]
    })
    return { rooms: l.rooms.map((r) => r.name).sort(), wrong, items: l.items.filter((i) => i.entityId).map((i) => ({ id: i.id, kind: i.kind, name: i.name, bound: [i.entityId, ...(i.extras ?? [])] })) }
  })
  ok(same(plan.rooms, ['Dnevna soba', 'Driveway', 'Garage', 'Garden', 'Hodnik', 'Kopalnica', 'Kotlovnica', 'Kuhinja', 'Spalnica']), `One press on an empty plan builds the home from Home Assistant's areas, with a driveway for the garage (${plan.rooms.join(', ')})`)
  const odd = Object.entries(devices).flatMap(([device, [, , kind, list]]) => {
    const ids = list.map((e) => e[0])
    const own = plan.items.filter((i) => i.bound.some((id) => ids.includes(id))).map((i) => i.kind).sort()
    return own.join(' ') === kind ? [] : [`${device}: ${own.join(' + ') || 'nothing'}`]
  })
  ok(!odd.length, `${Object.keys(devices).length} devices with ${Object.values(devices).flatMap((d) => d[3]).length} entities become one item each, of the right kind (a camera with a lamp two, a phone none): ${odd.join('; ') || 'all as expected'}`)
  ok(!plan.wrong.length, `Nothing in the automatic plan overlaps or breaks a placement rule (${plan.wrong.join('; ') || `${plan.items.length} devices placed`})`)
  const bound = (id) => plan.items.find((i) => i.bound[0] === id || i.bound.includes(id))
  const camera = bound('camera.yard_clear') ?? bound('camera.yard_fluent')
  ok(camera?.bound.includes('binary_sensor.yard_motion') && camera.bound.includes('binary_sensor.yard_person') && !(camera.bound.includes('camera.yard_clear') && camera.bound.includes('camera.yard_fluent')), `The camera carries its motion and person sensors and only one of its two streams (${camera?.bound.join(', ')})`)
  const extras = ['switch.fridge_power_cool', 'switch.dishwasher_child_lock', 'switch.robot_dnd', 'switch.tablet_kiosk_lock', 'switch.fritz_pixel_internet', 'switch.yard_record_audio', 'switch.vhod_snemanje', 'switch.perilo_mehcanje']
  ok(!extras.some((id) => plan.items.some((i) => i.bound[0] === id)), 'The settings of a device (child lock, kiosk lock, do not disturb, internet access) are no devices of their own')

  await p.click('button[role="tab"][aria-label="Edit"]')
  await select(null)
  await p.waitForSelector('aside >> text=Edit', { state: 'attached' })
  await p.waitForTimeout(300)
  /** Devices Edit offers for placing (the fake home's own lamp stands in no area) */
  const unbound = async () => (await p.locator('[data-unbound]').evaluateAll((list) => list.map((x) => x.dataset.unbound))).filter((id) => id !== 'light.real_lamp')
  const offered = await unbound()
  ok(!offered.length, `With every device placed Edit offers nothing more: no phone, no setting (${offered.join(', ') || 'none'})`)
  // A device removed from the plan is offered as one entry, and comes back with its parts
  const washer = bound('switch.pralni_stroj')
  await p.evaluate((id) => window.__homescape.getState().layout.deleteItem(id), washer.id)
  const back = await until(async () => {
    const list = await unbound()
    return list.length ? list : false
  })
  ok(back && back.length === 1 && washer.bound.includes(back[0]), `A washing machine taken out of the plan is offered once, not once per entity (${back && back.join(', ')})`)
  await p.evaluate(() => window.__homescape.getState().layout.undo())

  await p.click('button[role="tab"][aria-label="View"]')
  const temperature = await until(async () => /Average temperature\s*(-?[\d.]+)°/.exec((await p.textContent('#kpi-tiles')) ?? '')?.[1])
  ok(temperature === '21.5', `The home's temperature is the thermometer's (${temperature}°), not the fridge's (3.5°), a dimmer's (51°) or the outside's (-3°)`)
  const cameras = (await p.textContent('#kpi-cameras'))?.trim()
  ok(/\b2$/.test(cameras), `Two cameras with two streams each are two in the list of cameras ("${cameras}")`)
}

// --- Nobody has made areas in Home Assistant yet: the usual rooms, a device in the one its name tells, else where its kind belongs ---
{
  const at = { 'light.kitchen_lamp': 'Kitchen', 'light.spalnica': 'Bedroom', 'media_player.tv': 'Living room', 'switch.washer': 'Bathroom', 'lock.yale': 'Hallway', 'light.lamp_7': null }
  await p.evaluate(async () => {
    const H = window.__homescape
    const e = (entity_id, friendly_name, attributes = {}) => [entity_id, { entity_id, state: 'off', attributes: { friendly_name, ...attributes }, last_changed: '2026-01-01T00:00:00+00:00' }]
    const entities = Object.fromEntries([e('light.kitchen_lamp', 'Kitchen lamp'), e('light.spalnica', 'Lu\u010d spalnica'), e('media_player.tv', 'Television', { device_class: 'tv' }), e('switch.washer', 'Washing machine'), e('lock.yale', 'Front door'), e('light.lamp_7', 'Lamp 7')])
    await H.fakeHome({ entities, devices: {}, areas: {}, models: {}, words: {} })
    await H.fakeLive([])
    H.getState().layout.clearAll()
  })
  await p.waitForSelector('button:has-text("automatically from the Home Assistant areas")')
  await p.click('button:has-text("automatically from the Home Assistant areas")')
  await until(() => p.evaluate(() => window.__homescape.getState().layout.layout.levels[0].rooms.length > 0))
  const got = await p.evaluate((ids) => {
    const l = window.__homescape.getState().layout.layout.levels[0]
    const roomOf = (id) => {
      const it = l.items.find((i) => i.entityId === id)
      return it ? l.rooms.find((r) => it.x >= r.x && it.x <= r.x + r.w && it.z >= r.z && it.z <= r.z + r.d)?.name : null
    }
    return { rooms: l.rooms.map((r) => r.name).sort(), areas: l.rooms.filter((r) => r.areaId).length, at: Object.fromEntries(ids.map((id) => [id, roomOf(id)])) }
  }, Object.keys(at))
  ok(
    same(got.rooms, ['Bathroom', 'Bedroom', 'Hallway', 'Kitchen', 'Living room']) && !got.areas && same(got.at, at),
    `Without areas in Home Assistant the plan gets the usual rooms (${got.rooms.join(', ')}), and a device the one its name or kind tells (${Object.entries(got.at).map(([id, room]) => `${id}: ${room ?? 'by hand'}`).join(', ')})`,
  )
}

// --- Home Assistant's own lists the way its newest versions fill them: devices with parts, areas in front of the ids ---
{
  /** [name, model, area, entities [domain, name, class, state], parts {name: [entities, area]}, connection]; an entity without a name is the device itself */
  const devices = [
    ['Kitchen relay', 'Shelly 2PM Gen3', 'Kitchen', [['sensor', 'Uptime', 'duration', '5', 'diagnostic']], { 'Output 0': [[['switch'], ['sensor', 'Power', 'power', '12']]], 'Output 1': [[['switch'], ['sensor', 'Power', 'power', '30']]] }],
    ['Desk strip', 'Tapo P304M', 'Living room', [], { 'Channel 1': [[['switch', null, 'outlet']]], 'Channel 2': [[['switch', null, 'outlet']]], 'Channel 3': [[['switch', null, 'outlet']]] }],
    ['Yard camera', 'Reolink Duo Floodlight', 'Garden', [['siren', 'Siren']], { 'Lens 0': [[['camera', 'Clear'], ['camera', 'Fluent'], ['binary_sensor', 'Person', 'occupancy']]], 'Lens 1': [[['camera', 'Clear'], ['camera', 'Fluent'], ['binary_sensor', 'Person', 'occupancy']]] }],
    ['Main entry', 'D340P', 'Hallway', [['camera', 'Clear'], ['camera', 'Fluent'], ['binary_sensor', 'Motion', 'motion'], ['binary_sensor', 'Person', 'occupancy'], ['binary_sensor', 'Visitor']], {}],
    ['Doorbell button', 'Aqara D1', 'Hallway', [['event', null, 'doorbell', '2026-01-01T10:00:00+00:00']], {}],
    ['Back doorbell', 'D340P', 'Hallway', [['camera', 'Clear'], ['binary_sensor', 'Visitor']], {}],
    ['Compressor', 'Shelly Plug S', 'Garage', [['switch', null, 'outlet'], ['sensor', 'Power', 'power', '0']], {}, 'aa:01'],
    ['shellyplug-s-77', 'FRITZ!Box Tracked device', null, [['device_tracker', null, undefined, 'home']], {}, 'aa:01'],
    ['Big door', 'Shelly 1', 'Garage', [['cover', null, 'door', 'closed']], {}],
    ['Ceiling light', 'Hue', 'Pool', [['light', null]], {}],
    ['Laundry room thermometer', 'Aqara T1', 'Laundry room', [['sensor', 'Temperature', 'temperature', '21']], {}],
    ['Heating', 'Viessmann Vitocal 200-S', 'Boiler room', [['climate', null, undefined, 'heat']], { 'Room 1': [[['climate', null, undefined, 'heat'], ['sensor', 'Temperature', 'temperature', '21.5']], 'Living room'] }],
  ]
  await p.evaluate(async (devices) => {
    const H = window.__homescape
    const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_')
    const areas = [...new Set(devices.flatMap((d) => d[2] ?? []))].map((name) => ({ area_id: slug(name), name, floor_id: null }))
    const lists = { areas, entities: [], devices: [], floors: [] }
    const entities = {}
    const unit = { power: 'W', temperature: '\u00b0C' }
    const add = (device, area, words, name, list) => {
      for (const [domain, own, device_class, state, entity_category = null] of list) {
        const entity_id = `${domain}.${slug([area, ...words, own].filter(Boolean).join(' '))}`
        lists.entities.push({ entity_id, area_id: null, device_id: device, hidden_by: null, disabled_by: null, entity_category, platform: 'test', translation_key: null, name: null, next_name_part: 'device' })
        entities[entity_id] = { entity_id, state: state ?? 'off', attributes: { friendly_name: [name, own].filter(Boolean).join(' '), ...(device_class ? { device_class } : {}), ...(unit[device_class] ? { unit_of_measurement: unit[device_class] } : {}), ...(domain === 'climate' ? { hvac_modes: ['off', 'heat'] } : {}), ...(domain === 'device_tracker' ? { source_type: 'router' } : {}) }, last_changed: '2026-01-01T00:00:00+00:00' }
      }
    }
    for (const [name, model, area, own, parts, mac] of devices) {
      const device = { area_id: area && slug(area), model, name, name_by_user: null, parent_device_id: null, connections: mac ? [['mac', mac]] : [], identifiers: [['test', name]] }
      lists.devices.push({ id: slug(name), ...device })
      add(slug(name), area, [name], name, own)
      for (const [part, [list, elsewhere]] of Object.entries(parts)) {
        const id = slug(`${name} ${part}`)
        lists.devices.push({ id, ...device, area_id: elsewhere ? slug(elsewhere) : null, model: null, name: part, parent_device_id: slug(name), identifiers: [['test', id]] })
        add(id, elsewhere ?? area, elsewhere ? [part] : [name, part], part, list)
      }
    }
    await H.fakeHome({ entities, lists })
    await H.fakeLive([])
    H.getState().layout.clearAll()
  }, devices)
  await p.waitForSelector('button:has-text("automatically from the Home Assistant areas")')
  await p.click('button:has-text("automatically from the Home Assistant areas")')
  await until(() => p.evaluate(() => window.__homescape.getState().layout.layout.levels[0].rooms.length > 0))
  const got = await p.evaluate(() =>
    window.__homescape
      .getState()
      .layout.layout.levels[0].items.filter((i) => i.entityId)
      .map((i) => ({ kind: i.kind, name: i.name, size: i.variant, bound: [i.entityId, ...(i.extras ?? [])] })),
  )
  const of = (id) => got.find((i) => i.bound.includes(id))
  const [out0, out1] = [0, 1].map((n) => of(`switch.kitchen_kitchen_relay_output_${n}`))
  ok(
    out0 && out1 && out0 !== out1 && out0.kind === 'plug' && out0.name === 'Kitchen relay Output 0' && out1.name === 'Kitchen relay Output 1' && out0.bound.includes('sensor.kitchen_kitchen_relay_output_0_power') && out1.bound.includes('sensor.kitchen_kitchen_relay_output_1_power'),
    `Each output of a relay is a thing of its own with the power it measures, named with its device (${[out0, out1].map((i) => i && `${i.name}: ${i.bound.join(', ')}`).join(' | ')})`,
  )
  const strip = of('switch.living_room_desk_strip_channel_1')
  ok(strip?.kind === 'powerStrip' && strip.size === '3' && ['1', '2', '3'].every((n, i) => strip.bound[i] === `switch.living_room_desk_strip_channel_${n}`), `The sockets of a strip are one power strip (${strip?.size} outlets: ${strip?.bound.join(', ')})`)
  const lenses = got.filter((i) => i.kind === 'camera')
  ok(
    same(lenses.map((i) => i.name).sort(), ['Yard camera 1', 'Yard camera 2']) && lenses.every((i, k) => i.bound.some((id) => id.endsWith('_person') && id.includes(i.bound[0].match(/lens_\d/)[0])) && lenses.findIndex((x) => x.bound[0] === i.bound[0]) === k),
    `A camera with two lenses is two cameras, each with what it sees (${lenses.map((i) => `${i.name}: ${i.bound.join(', ')}`).join(' | ')})`,
  )
  const bell = of('camera.hallway_main_entry_clear')
  ok(bell?.kind === 'doorbell' && bell.bound.includes('binary_sensor.hallway_main_entry_visitor'), `A camera with a sensor for visitors is a doorbell, whatever it is called (${bell?.kind}: ${bell?.bound.join(', ')})`)
  const bells = got.filter((i) => i.kind === 'doorbell').map((i) => i.bound[0])
  ok(bell?.bound.includes('event.hallway_doorbell_button') && bells.length === 2, `A button beside it belongs to it, a second one with a camera is one of its own (${bells.join(', ')})`)
  const where = await p.evaluate(() => {
    const { rooms, items } = window.__homescape.getState().layout.layout.levels[0]
    const it = items.find((i) => i.entityId === 'camera.hallway_main_entry_clear')
    const inside = rooms.filter((r) => !['garden', 'terrace', 'balcony'].includes(r.type)).some((r) => [r, ...(r.parts ?? [])].some((q) => it.x > q.x && it.x < q.x + q.w && it.z > q.z && it.z < q.z + q.d))
    return { inside, door: Math.min(...items.filter((i) => i.kind === 'door').map((d) => Math.hypot(d.x - it.x, d.z - it.z))) }
  })
  ok(!where.inside && where.door < 1.3, `It hangs outside beside the front door, though Home Assistant has it in the hall (${where.inside ? 'inside' : 'outside'}, ${where.door.toFixed(2)} m from a door)`)
  const kinds = { 'switch.garage_compressor': 'plug', 'cover.garage_big_door': 'garageDoor', 'light.pool_ceiling_light': 'ceilingLight', 'sensor.laundry_room_laundry_room_thermometer_temperature': 'tempSensor', 'climate.boiler_room_heating': 'heatPump', 'climate.living_room_room_1': 'radiator' }
  const is = Object.fromEntries(Object.keys(kinds).map((id) => [id, of(id)?.kind ?? null]))
  ok(same(is, kinds), `The area in front of an id and the name of a room do not make a device something else (${Object.entries(is).map(([id, kind]) => `${id}: ${kind}`).join(', ')})`)
  ok(!got.some((i) => i.bound.some((id) => id.startsWith('device_tracker.'))), 'What the router knows about a plug is no device of its own')
  await p.evaluate(() => window.__homescape.fakeHome({ lists: null }))
}

// --- The controls, on a small plan ---
const COLOR = { supported_color_modes: ['color_temp', 'rgb'], min_color_temp_kelvin: 2000, max_color_temp_kelvin: 6500 }
await p.evaluate(async (COLOR) => {
  const H = window.__homescape
  const e = (entity_id, state, attributes = {}) => ({ entity_id, state, attributes, last_changed: '2026-01-01T00:00:00+00:00' })
  const picture = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60" fill="#cfe0ff"/></svg>')
  const list = [
    e('light.living_room_ceiling', 'on', { friendly_name: 'Living room ceiling', supported_color_modes: ['color_temp'], color_mode: 'color_temp', brightness: 200, color_temp_kelvin: 3000, min_color_temp_kelvin: 2200, max_color_temp_kelvin: 6500 }),
    e('light.living_room_corner', 'on', { friendly_name: 'Living room corner', ...COLOR, color_mode: 'color_temp', brightness: 128, color_temp_kelvin: 2700, effect_list: ['None', 'Candle', 'Fireplace'], effect: 'None' }),
    e('switch.living_room_table', 'off', { friendly_name: 'Living room table lamp' }),
    e('light.stairs', 'on', { friendly_name: 'Stairs', supported_color_modes: ['onoff'], color_mode: 'onoff' }),
    e('lock.front', 'locked', { friendly_name: 'Front door' }),
    e('cover.blind', 'open', { friendly_name: 'Living room blind', device_class: 'shutter', current_position: 60, supported_features: 15 }),
    e('cover.garage', 'closed', { friendly_name: 'Garage door', device_class: 'garage', supported_features: 11 }),
    e('alarm_control_panel.home', 'disarmed', { friendly_name: 'Alarm', supported_features: 15, code_format: 'number', code_arm_required: true }),
    e('fan.living', 'off', { friendly_name: 'Living room fan', percentage: 0, percentage_step: 33.3333, supported_features: 1 }),
    e('vacuum.robot', 'docked', { friendly_name: 'Robot', battery_level: 100, supported_features: 16384 | 12828, fan_speed: 'balanced', fan_speed_list: ['quiet', 'balanced', 'max'] }),
    e('image.robot_map', '2026-01-01T00:00:00+00:00', { friendly_name: 'Robot Map', entity_picture: picture }),
    e('sensor.ficus_moisture', '9', { friendly_name: 'Ficus moisture', device_class: 'moisture', unit_of_measurement: '%' }),
    e('sensor.solar', '2400', { friendly_name: 'Solar power', device_class: 'power', unit_of_measurement: 'W' }),
  ]
  await H.fakeHome({
    entities: Object.fromEntries(list.map((x) => [x.entity_id, x])),
    devices: { 'vacuum.robot': 'robot', 'image.robot_map': 'robot' },
    areas: {},
    models: {},
    cleanAreas: { 'vacuum.robot': ['living', 'kitchen'] },
  })
  await H.fakeLive([
    { area_id: 'living', name: 'Living room', icon: null },
    { area_id: 'kitchen', name: 'Kitchen', icon: null },
  ])
  H.getState().layout.setLayout({
    version: 1,
    levels: [
      {
        id: 'l0',
        name: '',
        rooms: [
          { id: 'living', name: 'Living room', areaId: 'living', x: 0, z: 0, w: 6, d: 5, floor: 'parquet' },
          { id: 'kitchen', name: 'Kitchen', areaId: 'kitchen', x: 6, z: 0, w: 4, d: 5, floor: 'tile' },
          { id: 'hall', name: 'Hall', x: 0, z: 5, w: 6, d: 4, floor: 'parquet' },
          { id: 'garage', name: 'Garage', type: 'garage', x: 6, z: 5, w: 4, d: 6, floor: 'concrete' },
        ],
        items: [
          { id: 'ceiling', kind: 'pendant', x: 3, z: 2.5, rot: 0, entityId: 'light.living_room_ceiling' },
          { id: 'corner', kind: 'floorLamp', x: 5.5, z: 0.5, rot: 0, entityId: 'light.living_room_corner' },
          { id: 'table', kind: 'floorLamp', x: 0.5, z: 0.5, rot: 0, entityId: 'switch.living_room_table' },
          { id: 'window', kind: 'window', variant: 'roller', x: 3, z: 0.21, rot: 0, entityId: 'cover.blind' },
          { id: 'fan', kind: 'fan', x: 0.5, z: 4.2, rot: 0, entityId: 'fan.living' },
          { id: 'plant', kind: 'plant', x: 5.4, z: 4.4, rot: 0, entityId: 'sensor.ficus_moisture' },
          { id: 'robot', kind: 'robotVacuum', x: 1.6, z: 4.6, rot: Math.PI, entityId: 'vacuum.robot' },
          { id: 'stairs', kind: 'stairs', x: 5.3, z: 7, rot: 0, entityId: 'light.stairs' },
          { id: 'door', kind: 'door', x: 2, z: 8.79, rot: Math.PI, entityId: 'lock.front' },
          { id: 'alarm', kind: 'alarmPanel', x: 3.4, z: 8.92, rot: Math.PI, entityId: 'alarm_control_panel.home' },
          { id: 'garageDoor', kind: 'garageDoor', x: 8, z: 10.79, rot: Math.PI, entityId: 'cover.garage' },
          { id: 'inverter', kind: 'solarInverter', x: 9.86, z: 7, rot: -Math.PI / 2, entityId: 'sensor.solar' },
        ],
      },
    ],
  })
  H.setMode('view')
}, COLOR)
await p.waitForTimeout(800)

// --- Lights: moods for the room, a color wheel, whites, effects ---
{
  await select('living', 'room')
  await p.waitForSelector('[data-mood="cozy"]')
  const cozy = await made(() => p.click('[data-mood="cozy"]'))
  const lamps = cozy.filter((c) => c.domain === 'light')
  ok(
    lamps.length === 1 && same(lamps[0].data, { entity_id: ['light.living_room_ceiling', 'light.living_room_corner'], brightness_pct: 45, transition: 1, color_temp_kelvin: 2400 }) && cozy.some((c) => c.domain === 'switch' && c.service === 'turn_on'),
    `The mood Cozy sets every lamp of the room with one command: 45% at 2400 K, the plug lamp on (${JSON.stringify(cozy.map((c) => [c.domain, c.service, c.data]))})`,
  )
  const ocean = await made(() => p.click('[data-mood="ocean"]'))
  const blue = ocean.find((c) => c.data.rgb_color)
  const cold = ocean.find((c) => c.data.color_temp_kelvin)
  ok(same(blue?.data.entity_id, ['light.living_room_corner']) && same(cold?.data.entity_id, ['light.living_room_ceiling']) && cold.data.color_temp_kelvin === 6000, `Ocean gives the color lamp a color (${blue?.data.rgb_color}) and the white one a matching white (${cold?.data.color_temp_kelvin} K)`)
  const tiles = await p.locator('aside [data-device-tile]').evaluateAll((l) => Object.fromEntries(l.map((x) => [x.dataset.deviceTile, x.innerText.split('\n')[0]])))
  ok(tiles.ceiling === 'Ceiling' && tiles.corner === 'Corner' && tiles.table === 'Table lamp', `In the room's card a device drops the room's name: "${tiles.ceiling}", "${tiles.corner}", "${tiles.table}"`)

  await select('corner')
  await p.waitForSelector('aside [data-segment="color"]')
  await p.click('aside [data-segment="color"]')
  const wheel = await p.locator('[data-color-wheel]').boundingBox()
  const red = await made(() => p.mouse.click(wheel.x + wheel.width * 0.95, wheel.y + wheel.height / 2))
  const c = red.at(-1)?.data.rgb_color
  ok(red.at(-1)?.service === 'turn_on' && c?.[0] === 255 && c[1] < 40 && c[2] < 40, `The right edge of the color wheel is red (${c})`)
  const swatch = await p.locator('[data-light-color]').nth(3).getAttribute('data-light-color')
  const picked = await made(() => p.locator('[data-light-color]').nth(3).click())
  ok(picked.at(-1)?.data.rgb_color?.join() === swatch, `A swatch sends its own color (${swatch})`)
  await p.click('aside [data-segment="effects"]')
  const effect = await made(() => p.click('[data-light-effect="Candle"]'))
  ok(effect.at(-1)?.data.effect === 'Candle', `A lamp's own effects are there: ${effect.at(-1)?.data.effect}`)
  await p.focus('[id="light-level-light.living_room_corner"]')
  const brighter = await made(() => p.keyboard.press('ArrowUp'))
  ok(brighter.at(-1)?.data.brightness_pct > 50 && brighter.at(-1).data.brightness_pct < 65, `The brightness slider answers to the arrow keys (50% to ${brighter.at(-1)?.data.brightness_pct}%)`)
}

// --- What a stray touch must not do: a lock, a garage door ---
{
  await select('door')
  await p.waitForSelector('aside button[data-hold]')
  const short = await made(() => hold('aside button[data-hold]', 120), 700)
  const said = await p.textContent('aside button[data-hold]')
  const long = await made(() => hold('aside button[data-hold]', 1100))
  ok(!short.length && /Hold the button/.test(said) && long[0]?.domain === 'lock' && long[0].service === 'unlock', `The front door unlocks only when the button is held; a short press just says so ("${said?.trim()}", then ${long[0]?.domain}.${long[0]?.service})`)

  await select('garageDoor')
  await p.waitForSelector('aside [data-cover-picture="garage"]')
  const tap = await made(() => p.click('aside button[data-hold]'), 700)
  const lift = await made(() => hold('aside button[data-hold]', 1100))
  ok(!tap.length && lift[0]?.service === 'open_cover', `So does the garage door (${lift[0]?.service})`)
}

// --- Blinds by their picture, fans by speed ---
{
  await select('window')
  await p.waitForSelector('[data-cover-picture]')
  const box = await p.locator('[data-cover-picture]').boundingBox()
  const pull = await made(async () => {
    await p.mouse.move(box.x + box.width / 2, box.y + box.height * 0.42)
    await p.mouse.down()
    await p.mouse.move(box.x + box.width / 2, box.y + box.height * 0.6, { steps: 4 })
    await p.mouse.move(box.x + box.width / 2, box.y + box.height * 0.75, { steps: 4 })
    await p.mouse.up()
  })
  const at = pull.at(-1)
  ok(pull.length === 1 && at.service === 'set_cover_position' && at.data.position === 25, `Pulling the blind in its picture down to three quarters sends one command: ${at?.service} ${at?.data.position}`)

  await select('fan')
  await p.waitForSelector('aside button[aria-label="Speed 2"]')
  const speed = await made(() => p.click('aside button[aria-label="Speed 2"]'))
  ok(speed[0]?.service === 'set_percentage' && Math.round(speed[0].data.percentage) === 67, `A fan with three speeds has three buttons, the second one asks for two thirds (${speed[0]?.data.percentage}%)`)
}

// --- Alarm: not by accident, and with a code of digits ---
{
  // Set by accident it would sound the siren on whoever is still at home
  await select('hall', 'room')
  await p.waitForSelector('aside [data-device-tile="alarm"]')
  const touched = await made(() => p.locator('aside [data-device-tile="alarm"] button').first().click(), 700)
  const card = await until(async () => (await selection())?.id === 'alarm')
  await p.click('button[aria-label="Dashboard"]')
  const row = p.locator('#dashboard [data-entity-row="alarm_control_panel.home"]')
  await row.waitFor()
  const told = (await row.innerText()).replace(/\s+/g, ' ').trim()
  const switches = await row.locator('[role="switch"], [data-hold]').count()
  await p.click('button[aria-label="View"]')
  await p.waitForSelector('#dashboard', { state: 'detached' })
  ok(!touched.length && card && /Disarmed/.test(told) && switches === 0, `A touch on the alarm's tile opens its card and sets nothing, its row on the Dashboard only tells the state ("${told}", ${touched.length} commands)`)

  await select('alarm')
  await p.waitForSelector('aside [data-keypad]')
  for (const k of ['4', '7', '1', '1', 'Delete the last digit', '9']) await p.click(`aside [data-keypad] button[aria-label="${k}"]`)
  const arm = await made(() => p.click('aside [data-alarm="armed_away"]'))
  ok(arm[0]?.service === 'alarm_arm_away' && arm[0].data.code === '4719', `The code is typed on big keys and goes with the command (${arm[0]?.service}, ${arm[0]?.data.code?.length} digits)`)
  const poke = await made(() => p.click('aside [data-alarm="triggered"]'), 700)
  const siren = await made(() => hold('aside [data-alarm="triggered"]', 1100))
  ok(!poke.length && siren[0]?.service === 'alarm_trigger', `The siren needs a held button (${siren[0]?.service})`)
}

// --- Robot: its map, single rooms ---
{
  await select('robot')
  const map = await until(async () => (await p.locator('img[data-robot-map]').count()) === 1)
  const rooms = await p.locator('[data-clean-spot]').evaluateAll((l) => l.map((x) => `${x.dataset.cleanSpot}:${x.textContent}`))
  ok(map && same(rooms, ['living:Living room', 'kitchen:Kitchen']), `The robot's card shows its map and the rooms it knows (${rooms.join(', ')})`)
  await p.click('[data-clean-spot="kitchen"]')
  const go = await made(() => p.click('aside button:has-text("Start")'))
  ok(go[0]?.service === 'clean_area' && same(go[0].data.cleaning_area_id, ['kitchen']), `Start with one room picked cleans only that room (${go[0]?.service} ${JSON.stringify(go[0]?.data.cleaning_area_id)})`)
  await entity({ entity_id: 'vacuum.robot', state: 'cleaning' })
  await select('kitchen', 'room')
  await p.waitForSelector('#room-clean')
  const stop = await until(async () => /Stop/.test((await p.textContent('#room-clean')) ?? ''))
  const home = await made(() => p.click('#room-clean'))
  ok(stop && home[0]?.service === 'return_to_base', `The kitchen's card says the robot is there and sends it home (${home[0]?.service})`)
  await entity({ entity_id: 'vacuum.robot', state: 'docked' })
  await until(async () => /Vacuum this room/.test((await p.textContent('#room-clean')) ?? ''))
  const again = await made(() => p.click('#room-clean'))
  ok(same(again[0]?.data.cleaning_area_id, ['kitchen']), `"Vacuum this room" sends it to that room (${JSON.stringify(again[0]?.data)})`)
  await entity({ entity_id: 'vacuum.robot', state: 'docked' })
}

// --- Things that show by themselves: a thirsty plant, lit stairs, solar panels on the roof ---
{
  await select('plant')
  const dry = await until(async () => /Needs water/.test((await p.textContent('aside')) ?? ''))
  const alert = /Ficus/.test((await p.textContent('#kpi-attention').catch(() => '')) ?? '') || (await p.locator('#kpi-attention').count()) === 1
  await entity({ entity_id: 'sensor.ficus_moisture', state: '45' })
  const wet = await until(async () => /Enough water/.test((await p.textContent('aside')) ?? ''))
  ok(dry && alert && wet, `A plant with dry soil asks for water on its card and among the alerts, and is content once watered (${[dry, alert, wet].join('/')})`)
  const light = () => p.evaluate(async () => (await window.__homescape.roomLights()).filter((l) => l.pos[2] > 5 && l.pos[2] < 9 && l.pos[0] > 4 && l.pos[0] < 6).length)
  await p.evaluate(() => window.__homescape.setTheme('night'))
  const lit = await until(light)
  await entity({ entity_id: 'light.stairs', state: 'off' })
  const dark = await until(async () => (await light()) === 0)
  ok(lit && dark, `A light bound to the stairs lights them (${lit} light on, none when off)`)
  const solar = await p.evaluate(async () => {
    const { solarOf } = await import('/src/model/houseLook.ts')
    return solarOf(window.__homescape.getState().layout.layout)
  })
  ok(solar === 'sun', `A home with a solar inverter gets panels on the sunny side of its roof (${solar})`)
}

// --- The closed house: a press opens the room below and switches nothing ---
{
  await p.evaluate(() => window.__homescape.setTheme('day'))
  await select(null)
  await p.click('button[title="Whole home (F)"]')
  if (!(await p.locator('#roof-toggle').isVisible())) await p.click('#tools-more')
  await p.click('#roof-toggle')
  await p.mouse.move(5, 400)
  const closed = await until(() => p.evaluate(async () => (await window.__homescape.roof()).covered), 12000)
  await p.waitForTimeout(600)
  const at = await p.evaluate(() => window.__homescape.project(3, 2.9, 2.5))
  const n = (await calls()).length
  await p.mouse.click(at.x, at.y)
  const opened = await until(async () => (await selection())?.type === 'room')
  const room = (await selection())?.id
  await p.waitForTimeout(400)
  ok(closed && opened && ['living', 'hall'].includes(room) && (await calls()).length === n, `A press on the closed roof opens the room below it (${room}) and switches nothing (${(await calls()).length - n} commands)`)
  const off = await until(() => p.evaluate(async () => !(await window.__homescape.roof()).covered), 12000)
  ok(off, 'and the roof lifts for it')
  await p.evaluate(() => localStorage.setItem('homescape-roof-v2', 'off'))
}

// --- Every lamp is a light: also one that stands for its camera or its motion sensor, a neon sign, candles, a Christmas tree ---
{
  const lamps = {
    night: ['nightLight', 'binary_sensor.hall_motion', 'switch.night_light'],
    flood: ['floodlight', 'camera.yard', 'light.yard_flood'],
    panels: ['lightPanels', 'light.panels'],
    neon: ['neonSign', 'light.neon'],
    candles: ['candles', 'light.candles'],
    tree: ['christmasTree', 'switch.tree'],
  }
  const ids = Object.values(lamps).map((l) => l.at(-1))
  for (const entity_id of ids) await entity({ entity_id, state: 'on', attributes: { friendly_name: entity_id, ...(entity_id.startsWith('light.') ? { supported_color_modes: ['brightness'], color_mode: 'brightness', brightness: 255 } : {}) } })
  await entity({ entity_id: 'binary_sensor.hall_motion', state: 'off', attributes: { friendly_name: 'Hall motion', device_class: 'motion' } })
  await entity({ entity_id: 'camera.yard', state: 'idle', attributes: { friendly_name: 'Yard camera' } })
  const rules = await p.evaluate(async (lamps) => {
    const [c, b, r] = await Promise.all([import('/src/model/catalog.ts'), import('/src/model/bindings.ts'), import('/src/model/routines.ts')])
    const H = window.__homescape
    const items = Object.entries(lamps).map(([id, [kind, entityId, ...extras]], i) => ({ id, kind, x: 1 + i, z: 1, rot: 0, entityId, extras }))
    const level = { id: 'l0', name: '', rooms: [{ id: 'hall', name: 'Hall', x: 0, z: 0, w: 8, d: 5, floor: 'parquet' }], items }
    H.select(null)
    H.getState().layout.setLayout({ version: 1, levels: [level] })
    const entities = Object.fromEntries(Object.values(lamps).flat().flatMap((id) => (id.includes('.') ? [[id, H.entity(id)]] : [])))
    const lightsOf = (routine) => (r.devicesOf(routine, [level], entities, () => items, []).lights ?? []).map((d) => d.e.entity_id)
    return {
      left: Object.keys(c.CATALOG).filter((k) => c.CATALOG[k].group === 'light' && !c.isLightKind(k)),
      bound: b.withBinding({ kind: 'floodlight', entityId: 'camera.yard' }, 'light.yard_flood').entityId,
      leave: lightsOf('leave'),
      night: lightsOf('night'),
    }
  }, lamps)
  ok(!rules.left.length && rules.bound === 'light.yard_flood', `Every lamp of the catalog counts as a light (${rules.left.join(', ') || 'none left out'}), and a light bound to a floodlight comes before its camera`)
  ok(same([...rules.leave].sort(), [...ids].sort()) && same([...rules.night].sort(), ids.filter((id) => id !== 'switch.night_light').sort()), `"Leaving" switches all of them off, "Good night" leaves the night light on (${rules.night.length} of ${rules.leave.length})`)

  // How strong its light in the room is, and how bright the model itself is
  const energy = async (id) => (await p.evaluate(() => window.__homescape.roomLights())).filter((l) => !l.portal && Math.hypot(l.pos[0] - 1 - Object.keys(lamps).indexOf(id), l.pos[2] - 1) < 0.5).reduce((sum, l) => sum + l.energy, 0)
  const shine = async (id) => (await p.evaluate((id) => window.__homescape.itemObject(id), id))?.glow
  const full = await until(async () => (await energy('panels')) && { energy: await energy('panels'), shine: await shine('panels') })
  const lit = {}
  for (const id of Object.keys(lamps)) lit[id] = await energy(id)
  ok(Object.values(lit).every((x) => x > 0), `Each of them lights its room (${JSON.stringify(lit)})`)
  await entity({ entity_id: 'light.panels', state: 'on', attributes: { friendly_name: 'light.panels', supported_color_modes: ['brightness'], color_mode: 'brightness', brightness: 64 } })
  const dim = await until(async () => (await energy('panels')) < full.energy * 0.5 && { energy: await energy('panels'), shine: await shine('panels') })
  ok(dim && Math.abs(dim.energy / full.energy - 0.25) < 0.05 && dim.shine < full.shine * 0.7, `Light panels at a quarter of their brightness shine less and light the room less (${JSON.stringify(full)} to ${JSON.stringify(dim)})`)

  await p.waitForSelector('#kpi-lights')
  await p.click('#kpi-lights')
  const title = await p.locator('text=/^\\d+ lights on$/').first().innerText()
  const off = await made(() => p.click('button:text-is("Turn off all")'))
  const gone = off.filter((c) => c.service === 'turn_off').flatMap((c) => c.data.entity_id)
  ok(title === '6 lights on' && same([...gone].sort(), [...ids].sort()), `"Lights on" counts them and switches all of them off, no camera and no sensor (${title}: ${gone.join(', ')})`)
  await p.keyboard.press('Escape')
}

// --- Room names never cover each other; the tools fit a short screen ---
{
  await p.evaluate(() => {
    const L = window.__homescape.getState().layout
    const rooms = Array.from({ length: 12 }, (_, i) => ({ id: `r${i}`, name: `Room with a long name ${i + 1}`, x: (i % 4) * 1.6, z: Math.floor(i / 4) * 1.6, w: 1.6, d: 1.6, floor: 'parquet' }))
    L.setLayout({ version: 1, levels: [{ id: 'l0', name: '', rooms, items: [] }] })
    window.__homescape.select(null)
  })
  await p.click('button[title="Whole home (F)"]').catch(() => {})
  await p.waitForTimeout(1500)
  const over = await until(async () => {
    const n = await p.locator('[data-room-tag]').evaluateAll((l) => {
      // A name that makes room is faded out by the layer that carries it, not by itself
      const seen = (x) => getComputedStyle(x).visibility !== 'hidden' && Number(getComputedStyle(x).opacity) * Number(getComputedStyle(x.parentElement).opacity) > 0.5
      const boxes = l.filter(seen).map((x) => x.getBoundingClientRect()).filter((r) => r.width)
      let hits = 0
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach((c) => (hits += a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1 ? 1 : 0)))
      return { shown: boxes.length, hits }
    })
    return n.shown > 2 && !n.hits ? n : false
  }, 9000)
  ok(over, `Of twelve small rooms with long names those shown never cover each other (${over ? `${over.shown} names` : 'they do'})`)
  await p.setViewportSize({ width: 1024, height: 600 })
  await p.waitForTimeout(500)
  const fits = await p.evaluate(() => {
    const r = document.querySelector('#tools-more')?.closest('nav, div')?.getBoundingClientRect()
    return Boolean(r && r.top >= 0 && r.bottom <= innerHeight)
  })
  await p.click('#tools-more')
  const list = await p.locator('#tools-list button').count()
  ok(fits && list > 3, `On a 1024 x 600 tablet the tools fit, the rest are behind "More" (${list} buttons)`)
}

ok(!errors.length, `No errors on the page (${errors.join(' | ') || 'none'})`)
await b.close()
process.exit(failures ? 1 : 0)
