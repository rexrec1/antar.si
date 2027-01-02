import { deviceClass, domainOf, friendlyName } from '@/ha/derive'
import { idName } from '@/ha/names'
import { countOf } from '@/ha/states'
import type { Entities, HaRegistry, HassEntity } from '@/ha/types'
import { keyName } from '@/ha/words'
import { TV_BACKLIGHT } from './bindings'
import { saysVisitor } from './cameras'
import { plainName, thingText } from './doors'
import { isSoil } from './plants'
import { machineOf } from './recognize'
import type { Item, ItemKind } from './types'

/*
 * One device, many entities. A camera reports its picture in two sizes, sees movement, people, cars and parcels, has a siren
 * and a dozen switches; a car has doors, a climate and a player; a fridge a switch for its ice maker. In the home each of
 * them is one thing. Which entity of a Home Assistant device stands for it, which others are worth having on its card and
 * which are only settings or say something about its own electronics is decided here, device by device; the automatic plan
 * (generate.ts), the list of unbound devices and the list of cameras go by it. Settings stay out of these only: "All
 * entities" offers every entity for every item.
 *
 * Entities without a device (helpers, the demo, users who may not read the registry) are judged one by one as before.
 *
 * The words are data, not UI text, matched against doors.ts > plainName (lower case, Latin letters without accents).
 */

export interface DeviceRole {
  /** thing: an item of the home; part: one more entity of its device's item; setting: neither */
  as: 'thing' | 'part' | 'setting'
  /** The thing a part belongs to */
  of?: string
  /** What the thing is, when its entity alone does not tell: a printer, a tablet on the wall */
  kind?: ItemKind
  extra?: Partial<Item>
  /** What the names of all entities of the device have in common ("G4 Doorbell High resolution channel" and "G4 Doorbell Motion") */
  name?: string
  /** Something people carry around (a phone, a watch, the collar of a cat): its battery is no battery of the home */
  carried?: true
}

/** The item kind of an entity on its own (generate.ts > kindFor) */
type KindOf = (e: HassEntity, model: string) => ItemKind | null

interface Device {
  /** Every entity of the device, also those Home Assistant calls settings: they tell what the device is */
  all: HassEntity[]
  /** Those that may come into the plan */
  list: HassEntity[]
  /** Manufacturer and model (plainName) */
  model: string
  kind: (e: HassEntity) => ItemKind | null
  /** The part of the device an entity sits on, if it has any: a channel, a lens (HaRegistry.entityPart) */
  part: (e: HassEntity) => string | undefined
}

/** What goes to a thing: a domain, its device class, words of its name or a test, and how many of them (1 unless told) */
type Part = [domain: string, what?: string | RegExp | ((e: HassEntity) => boolean), most?: number]
interface Found {
  things: { e: HassEntity; kind?: ItemKind; extra?: Partial<Item>; name?: string }[]
  /** Best first */
  parts?: Part[]
  /** Entities that are things of their own beside these */
  own?: (e: HassEntity) => boolean
  carried?: true
  /** Its parts are no things of their own: the lenses of a camera, the work areas of a mower. Otherwise each part is judged by itself */
  whole?: boolean
}

/** An item takes this many entities of its device beside the main one */
const MOST = 7

const text = (e: HassEntity) => thingText(plainName(`${keyName(e.entity_id)} ${friendlyName(e)} ${idName(e.entity_id)}`))
const isA = (e: HassEntity, domain: string, ...classes: string[]) => domainOf(e.entity_id) === domain && (!classes.length || classes.includes(deviceClass(e) ?? ''))
const matches = (e: HassEntity, [domain, what]: Part) =>
  domainOf(e.entity_id) === domain && (what === undefined || (typeof what === 'string' ? deviceClass(e) === what : typeof what === 'function' ? what(e) : what.test(text(e))))
/** The first entity that fits the earliest of these descriptions */
function pick(list: HassEntity[], ...wants: Part[]) {
  for (const w of wants) {
    const e = list.find((x) => matches(x, w))
    if (e) return e
  }
  return undefined
}

/* ---------- words ---------- */

/** A switch that sets something up: no lamp and no plug */
const SETTING =
  /child ?lock|do not disturb|\bdnd\b|\bled\b|indicator|status light|sync|\bauto\b|automatic|beep|buzz|\bsound|\bmute|loudness|crossfade|surround|shuffle|repeat|notif|\bpush\b|e ?mail|\bftp\b|record|detect|privacy|infrared|\bir\b|\bhdr\b|\bwdr\b|\bosd\b|overlay|update|firmware|reboot|restart|export|\beco\b|boost|turbo|schedule|vacation|holiday|enabled?\b|\bmode\b|calibrat|permit|pairing|parental|adblock|\bvpn\b|standby|protect|inching|remote (control|start)|screen ?saver|kiosk|maintenance|bypass|smart grid|sentry|tracking|kindersicherung|nicht storen|bloqueo|enfant|bambini|kinderslot|blokada|otrosk|zaklep|ne moti|nastavit/
/** The light of a display, a button or a status LED: no lamp */
const STATUS_LIGHT = /display|indicator|status|\bled ?(ring|bar|light|indicator)?$|\bring\b|panel|screen|backlight|button|\blogo\b|zaslon|anzeige|pantalla|ecran|schermo|ekran|ambient light$|night ?vision|infrared|\bir\b/
/** One of several sockets or channels: a thing of its own even when the device has a main switch */
const CHANNEL = /(socket|outlet|relay|channel|output|gang|zone|port|steckdose|enchufe|prise|presa|stopcontact|gniazd\w*|tomada|vticnic\w*|rele|kanal|izhod|priz)s? ?\d+$|\bl\d$|\b(left|right|center|middle|top|bottom|links|rechts|mitte|lev[aio]|desn[aio]|sredin\w*|zgornj\w*|spodnj\w*)$/
/** Temperature of the electronics, not of the air */
const CHIP = /device temp|chip|internal|\bcpu\b|processor|board|module|\besp\b|gerat|dispositiv|appareil|naprav|interna|notranja temp/
export const VEHICLES: ItemKind[] = ['car', 'motorcycle', 'eScooter', 'tractor', 'caravan', 'bicycle']
/** What a phone or a watch tells about itself (the Home Assistant app) */
const PHONE = /geocoded|\bssid\b|\bbssid\b|\bsim ?\d|connection type|last update trigger|app version|\bfocus\b|detected activity|next alarm|ringer mode|do not disturb sensor|audio output|battery state|charger type|step(s| count)|heart rate/
const PRINTER_3D = /nozzle|hotend|extruder|print ?(status|progress|state|job|stage|speed)|hot ?bed|bed temp|bambu|prusa|creality|\bender ?\d|voron|anycubic|elegoo|octoprint|moonraker|klipper|ultimaker|flashforge|\bqidi\b/
const PRINTER = /printer|laserjet|officejet|deskjet|\benvy\b|ecotank|workforce|\bpixma\b|\b(hl|dcp|mfc) ?\w*\d{3,}|drucker|imprimante|impresora|stampante|drukarka|impressora|yazici|tiskalnik/
const INK = /\bink\b|toner|drum|cartridge|tinta|tinte|encre|inchiostro|barv|crnil|kartus/
/** Programs and extras of a machine: no plug */
const PROGRAM = /program|\bcool\b|freez|\bice\b|super|\bquick|\brapid|steam|\brinse|\bdry\b|extra|half load|silen|hygien|\bstart\b|delay|vario|speed|favou?rite/
const CHARGER = /wall ?box|\bev ?charg|car charg|charging station|charge ?point|zappi|easee|zaptec|\bkeba\b|openwb|go ?e ?charger|wall connector|ladestation|ladesaule|punto de recarga|borne de recharge|colonnina|laadpaal|stacja ladow|polniln|elli\b|chargepoint|juicebox/
/** Heat pumps by model: their thermostat has the name of the system, not what it is */
const HEAT_PUMP = /altherma|ecodan|aquarea|arotherm|\bnibe\b|vitocal|ctc eco|thermia|kronoterm|therma ?v|\behs\b|logatherm|yutaki|estia|waterstage|luxtronik|\bidm\b|ochsner|waterkotte|stiebel|wolf cha|heat ?pump|warmepumpe|waermepumpe|warmtepomp|pompe a chaleur|bomba de calor|pompa (di calore|ciepla)|toplotna crpalka/
const NAS = /synology|diskstation|\bqnap\b|truenas|unraid|openmediavault|\bnas\b|\basustor\b|terramaster/
const ROUTER = /fritz.?box|\brouter\b|routeur|dream (machine|router|wall)|\budm\b|\bucg\b|\beero\b|mikrotik|openwrt|pfsense|opnsense|speedport|livebox|freebox|orbi|netgear (r|n|rax)|archer|\bdeco\b|asuswrt|\brt (ac|ax|be)\d|modem|usmerjevalnik/
const OUTDOORS = /outdoor|outside|exterior|\bausse?n|draussen|zunaj|zunanj|disari|\bdis\b|estern|exterieur|buiten|zewnetrz/
const INDOORS = /indoor|inside|innen|interior|interieur|binnen|wewnetrz|notranj|\bic\b/
/** Words at the end of a name that tell the pictures of one camera apart, not the cameras of one device */
const STREAM = /^(clear|fluent|balanced|(main|sub)?stream\w*|main|sub|high|medium|low|hd|sd|uhd|4k|resolution|channel|profile\d*|insecure|snapshots?|rtsps?|live|view|last|latest|recording|event|image|\d{3,4}p|\d)$/
const BEST_STREAM = /clear|\bmain|high|\buhd\b|\bhd\b|4k|1080|2160|live/
const POOR_STREAM = /fluent|\bsub|\blow\b|medium|\bsd\b|snapshot|insecure|360p|480p|recording|\blast\b|latest|event|image/
/** Boxes for cats that clean themselves report as robots */
const LITTER = /litter|katzen(klo|toilette)|arenero|litiere|lettiera|kattenbak|kuwet|stranisc|petkit pu/
/** Pages and apps that play: no speakers and no televisions */
const NO_BODY = /browser ?mod|\bspotify\b/
const ACCESS_POINT = /access ?point|fritz.?(repeater|powerline)|wi-?fi (repeater|extender)|\bu[67][ -]?(lite|pro|lr|mesh|plus|iw|enterprise|in ?wall|outdoor)|\bu[ap]ap?\b|nanohd|\beap ?\d{3}|\bwax?\d{3}|\breyee\b/

/* ---------- which device it is ---------- */

const split = (e: HassEntity) => friendlyName(e).split(/\s+/)

/** Whether a switch or a lamp sets something up: by its own name (its id may still carry an older one) and the key of its integration */
const isSetting = (e: HassEntity) => SETTING.test(plainName(`${keyName(e.entity_id)} ${friendlyName(e)}`))
/** Not a lamp or a plug of its own: what the name adds to the thing's name is a function of it ("Kitchen Loudness" of "Kitchen") */
function featureOf(thing: HassEntity, e: HassEntity) {
  const own = plainName(friendlyName(thing))
  const name = plainName(friendlyName(e))
  return name === own || isSetting(e) || (name.startsWith(`${own} `) && !CHANNEL.test(name))
}
/** Beside a thing: a real lamp and a switch that is no setting of it stay things of their own */
const besides = (thing: HassEntity) => (e: HassEntity) =>
  (isA(e, 'light') && !STATUS_LIGHT.test(text(e))) || (isA(e, 'switch') && !featureOf(thing, e)) || isA(e, 'cover') || isA(e, 'climate') || isA(e, 'lock') || isA(e, 'media_player')

/** Air a device measures: worth reading on its card, and it counts for the room */
const WARMTH: Part = ['sensor', (e) => deviceClass(e) === 'temperature' && !CHIP.test(text(e))]
const AIR: Part[] = [WARMTH, ['sensor', 'humidity'], ['sensor', 'carbon_dioxide'], ['sensor', 'pm25'], ['sensor', 'aqi'], ['sensor', 'volatile_organic_compounds'], ['sensor', 'volatile_organic_compounds_parts'], ['sensor', 'pm10'], ['sensor', 'atmospheric_pressure'], ['sensor', 'illuminance']]
const QUALITY = ['carbon_dioxide', 'pm25', 'aqi', 'volatile_organic_compounds', 'volatile_organic_compounds_parts', 'pm10', 'pm1', 'radon']
const CONTACTS = ['door', 'window', 'opening', 'garage_door']
const MOVEMENT = ['motion', 'occupancy', 'presence']
const DANGER = ['smoke', 'gas', 'carbon_monoxide']
const SKY = ['wind_speed', 'wind_direction', 'precipitation', 'precipitation_intensity', 'irradiance']
const ENERGY: ItemKind[] = ['solarInverter', 'homeBattery', 'powerMeter', 'windTurbine', 'ups', 'generator']

const domain = (d: Device, ...of: string[]) => d.list.filter((e) => of.includes(domainOf(e.entity_id)))
const sensors = (d: Device, classes: string[]) => d.list.filter((e) => isA(e, 'sensor', ...classes))
const contacts = (d: Device, classes: string[]) => d.list.filter((e) => isA(e, 'binary_sensor', ...classes))

/** The rules in the order they are tried; the first that knows the device decides about all its entities */
const RULES: ((d: Device) => Found | null)[] = [
  (d) => (NO_BODY.test(d.model) ? { whole: true, things: [] } : null),
  // The readings of a plant are gathered by plants.ts > potsOf
  (d) => (d.list.some((e) => isA(e, 'plant') || isSoil(e)) ? { things: [], own: () => true } : null),
  // Robots first: some know where they are, like a phone
  (d) => {
    const robots = domain(d, 'vacuum', 'lawn_mower')
    if (robots.length && (LITTER.test(d.model) || robots.some((e) => LITTER.test(text(e)))))
      return { whole: true, things: [{ e: robots[0], kind: 'litterBox', extra: { variant: 'robot' } }], parts: [['sensor', /waste|drawer|\bbin\b|abfall|odpad/], ['sensor', /litter (level|amount)|sand/], ['sensor', 'weight'], ['sensor', 'enum']] }
    return robots.length ? { whole: true, things: robots.map((e) => ({ e })), parts: [['sensor', 'battery']] } : null
  },
  // Something that moves about with a position: a vehicle, else a phone, a watch, the collar of a cat
  (d) => {
    const tracker = d.list.find((e) => isA(e, 'device_tracker') && !['router', 'bluetooth', 'bluetooth_le'].includes(String(e.attributes.source_type)))
    if (!tracker) return d.all.filter((e) => PHONE.test(text(e))).length > 1 ? { whole: true, things: [], carried: true } : null
    const kind = d.kind({ ...tracker, attributes: { ...tracker.attributes, friendly_name: `${friendlyName(tracker)} ${d.model}` } })
    if (!kind || !VEHICLES.includes(kind)) return { whole: true, things: [], carried: true }
    return {
      whole: true,
      things: [{ e: tracker, kind }],
      parts: [['lock'], ['binary_sensor', 'battery_charging'], ['binary_sensor', 'plug'], ['sensor', 'battery'], ['sensor', 'distance', 2], ['climate'], ['switch', /charg|laden|laad|polnj|sarj/], ['sensor', 'temperature'], ['binary_sensor', 'door']],
    }
  },
  // The tablet on the wall (Fully Kiosk): its screen
  (d) => {
    if (!d.all.some((e) => /kiosk|screen ?saver|maintenance mode/.test(text(e))) && !/fully/.test(d.model)) return null
    const e = pick(d.list, ['switch', /screen$|screen on/], ['media_player'], ['light', /screen/], ['sensor', 'battery'])
    return { whole: true, things: e ? [{ e, kind: 'wallPanel' }] : [], parts: [['sensor', 'battery'], ['binary_sensor', 'plug'], ['media_player']] }
  },
  (d) => {
    const all = `${d.model} ${d.all.map(text).join(' | ')}`
    const solid = PRINTER_3D.test(all)
    if (!solid && !(PRINTER.test(all) && !d.list.some((e) => isA(e, 'switch') && !SETTING.test(text(e))))) return null
    const e = pick(d.list, ['sensor', /(print|printer|current)? ?(status|state|stage)$/], ['sensor', 'enum'], ['binary_sensor', /printing/], ['sensor', /progress/], ['sensor'], ['binary_sensor'])
    if (!e) return null
    return {
      whole: true,
      things: [{ e, kind: 'printer', extra: solid ? { variant: '3d' } : undefined }],
      parts: solid ? [['sensor', /progress/], ['sensor', /remaining|time left|end time/], ['camera'], ['sensor', /nozzle|hotend|extruder/], ['sensor', /bed/], ['light']] : [['sensor', INK, 6]],
    }
  },
  // A voice assistant plays and glows, and is neither a television nor a lamp
  (d) => {
    const e = domain(d, 'assist_satellite')[0]
    return e ? { things: [{ e }], parts: [['media_player']] } : null
  },
  // Washing machine, fridge, oven...: whatever carries its name belongs to it. A sensor before the switch: a stray tap on the
  // running washing machine must not cut its power
  (d) => {
    const mine = d.list.filter((e) => machineOf(e) !== undefined)
    const kind = mine.map(machineOf).sort((a, b, all = mine.map(machineOf)) => all.filter((k) => k === b).length - all.filter((k) => k === a).length)[0]
    if (!kind || !mine.some((e) => d.kind(e) === kind)) return null
    const e = pick(mine, ['sensor', 'enum'], ['sensor', /status|state$|stanje/], ['binary_sensor', 'running'], ['binary_sensor', 'door'], ['binary_sensor', 'opening'], ['climate'], ['sensor', 'temperature'], ['sensor', 'power'], ['fan'], ['switch', /power|plug|vticni/], ['switch'], ['binary_sensor'], ['light'])
    if (!e) return null
    return {
      // Not the machine behind one channel of a relay
      whole: mine.some((x) => !d.part(x)),
      things: [{ e, kind }],
      parts: [
        ['sensor', 'enum'], ['sensor', /remaining|time left|finish|end time|restzeit|preostal|konec/], ['binary_sensor', 'running'], ['binary_sensor', 'door', 3], ['binary_sensor', 'opening', 2],
        ['sensor', 'power'], ['sensor', 'temperature', 2], ...(kind === 'cookerHood' ? ([['light'], ['fan']] as Part[]) : []), ['binary_sensor', 'problem'], ['switch', (x) => !SETTING.test(text(x)) && !PROGRAM.test(text(x))],
      ],
      own: (x) => !mine.includes(x) && (isA(x, 'light') || isA(x, 'switch')) && !featureOf(e, x) && !PROGRAM.test(text(x)),
    }
  },
  (d) => {
    if (!CHARGER.test(d.model) && !d.all.some((e) => CHARGER.test(text(e)))) return null
    const e = pick(d.list, ['binary_sensor', 'battery_charging'], ['switch', /charg|laden|laad|polnj|sarj/], ['sensor', 'enum'], ['sensor', /status|state$|stanje/], ['switch'], ['sensor', 'power'])
    return e ? { whole: true, things: [{ e, kind: 'evCharger' }], parts: [['sensor', 'power'], ['switch', /charg|laden|laad|polnj|sarj/], ['sensor', 'enum'], ['sensor', 'energy'], ['binary_sensor', 'plug']] } : null
  },
  // The panel of an alarm and what is wired to it: every contact and every siren is where it is
  (d) => {
    const e = domain(d, 'alarm_control_panel')[0]
    return e ? { things: [{ e }], parts: [['sensor', 'battery']], own: (x) => isA(x, 'siren') || isA(x, 'binary_sensor', ...CONTACTS, ...MOVEMENT, ...DANGER, 'moisture', 'vibration') || besides(e)(x) } : null
  },
  // A controller with half of the house on it (a wired board, a bus): every entity on its own
  (d) => {
    const several = [
      domain(d, 'light').filter((e) => !STATUS_LIGHT.test(text(e))).length > 1, domain(d, 'switch').filter((e) => !SETTING.test(text(e))).length > 2, domain(d, 'cover').length > 1,
      domain(d, 'climate').length > 1, contacts(d, CONTACTS).length > 2, contacts(d, MOVEMENT).length > 2, domain(d, 'lock').length > 1,
    ]
    return several.filter(Boolean).length > 1 ? { things: [], own: () => true } : null
  },
  // Cameras: one per picture, the best stream of each
  (d) => {
    const cams = domain(d, 'camera')
    if (!cams.length) return null
    // The key of the integration tells its pictures apart in every language: "main" and "snapshots_sub" are one camera, "sub_lens_1" is its second lens
    const device = d.all.map(split).reduce(common).join(' ')
    const lenses = [...new Set(cams.flatMap((e) => d.part(e) ?? []))]
    const stem = (e: HassEntity) => {
      const part = d.part(e)
      if (part && lenses.length > 1) return device ? `${device} ${lenses.indexOf(part) + 1}` : d.all.filter((x) => d.part(x) === part).map(split).reduce(common).join(' ')
      const key = keyName(e.entity_id)
      const rest = key.replace(/(^|_)(main|sub|ext|snapshots)(?=_|$)/g, '')
      if (device && rest !== key) {
        if (!rest) return device
        const lens = rest.match(/^_?lens_(\d)$/)
        if (lens) return `${device} ${Number(lens[1]) + 1}`
      }
      const words = split(e)
      while (words.length > 1 && STREAM.test(plainName(words[words.length - 1]))) words.pop()
      return words.join(' ')
    }
    const rank = (e: HassEntity) => (POOR_STREAM.test(text(e)) ? 2 : BEST_STREAM.test(text(e)) ? 0 : 1)
    const best = new Map<string, HassEntity>()
    for (const e of [...cams].sort((a, b) => rank(a) - rank(b))) if (!best.has(stem(e))) best.set(stem(e), e)
    const bell = /doorbell|turklingel|zvonec|sonnette|timbre|campanello/
    const ring = bell.test(d.model) || d.all.some((e) => isA(e, 'event', 'doorbell') || saysVisitor(e, true) || bell.test(text(e)))
    const lamps = domain(d, 'light').filter((e) => !STATUS_LIGHT.test(text(e)))
    return {
      whole: true,
      things: [
        ...[...best].map(([name, e], i) => ({ e, ...(best.size > 1 || name !== friendlyName(e) ? { name } : {}), ...(ring && i === 0 && d.kind(e) === 'camera' ? { kind: 'doorbell' as const } : {}) })),
        ...lamps.map((e) => ({ e, ...(d.kind(e) === 'pendant' ? { kind: 'floodlight' as const } : {}) })),
      ],
      parts: [['event', 'doorbell'], ['binary_sensor', (e) => saysVisitor(e, true)], ['binary_sensor', /person|human|oseb|mensch|humain/, best.size], ['binary_sensor', 'motion', best.size], ['sensor', 'battery'], ['lock'], ['siren']],
      own: (e) => isA(e, 'media_player') || isA(e, 'cover'),
    }
  },
  (d) => {
    const e = contacts(d, DANGER)[0]
    return e ? { things: [{ e }], parts: [...DANGER.map((c): Part => ['binary_sensor', c]), ['sensor', 'carbon_monoxide'], ['siren'], WARMTH, ['sensor', 'humidity'], ['sensor', 'battery']] } : null
  },
  // Heating and cooling; a heat pump is known by its model
  (d) => {
    const own = domain(d, 'climate')
    const heatPump = HEAT_PUMP.test(d.model)
    const tank = domain(d, 'water_heater')
    if (!own.length && !(heatPump && tank.length)) return null
    if (heatPump && !/air ?con|split|klima/.test(d.model))
      return {
        // Its heating circuits may be parts of it
        whole: ![...own, ...tank].some((e) => !d.part(e)),
        things: [...own.slice(0, 1).map((e) => ({ e, kind: 'heatPump' as const })), ...tank.map((e) => ({ e }))],
        parts: [['sensor', 'power'], ['binary_sensor', 'running'], ['sensor', OUTDOORS], ['sensor', 'temperature', 2], ['climate']],
      }
    if (!own.length) return null
    return { things: [...own, ...tank].map((e) => ({ e })), parts: [['sensor', 'temperature'], ['sensor', 'humidity'], ['sensor', 'power'], ['sensor', 'battery']], own: (e) => !isA(e, 'media_player') && besides(own[0])(e) }
  },
  // Inverter, battery, meter: several things of one box; its switches set it up. The phases of a meter and the strings of an
  // inverter are in its total
  (d) => {
    const mine = d.list.filter((e) => ENERGY.includes(d.kind(e)!))
    if (!mine.some((e) => isA(e, 'sensor'))) return null
    const total = mine.some((e) => !d.part(e))
    return { whole: true, things: [], own: (e) => (mine.includes(e) && !(total && d.part(e))) || (isA(e, 'switch') && CHANNEL.test(text(e))) }
  },
  (d) => {
    if (!NAS.test(d.model) && !d.all.some((e) => NAS.test(text(e)))) return null
    const e = pick(d.list, ['sensor', /volume used|storage|disk usage|space|used/], ['sensor', /cpu|processor/], ['binary_sensor', 'connectivity'], ['sensor'], ['binary_sensor'], ['switch'])
    return e && !isA(e, 'switch') ? { whole: true, things: [{ e, kind: 'nas' }], parts: [['sensor', /cpu (util|usage|load)|processor/], ['sensor', /memory/], ['sensor', 'temperature'], ['binary_sensor', 'problem'], ['switch', /\bhome mode\b/]] } : null
  },
  (d) => {
    if (!ACCESS_POINT.test(d.model) && !d.all.some((e) => d.kind(e) === 'accessPoint')) return null
    const e = pick(d.list, ['sensor', /clients|connected|stations/], ['device_tracker'], ['binary_sensor', 'connectivity'], ['sensor', /uptime/], ['update'], ['sensor'])
    return e ? { whole: true, things: [{ e, kind: 'accessPoint' }] } : null
  },
  (d) => {
    if (!ROUTER.test(d.model) && !d.all.some((e) => ROUTER.test(plainName(friendlyName(e))))) return null
    const e = pick(d.list, ['binary_sensor', 'connectivity'], ['sensor', 'data_rate'], ['sensor', /uptime|clients|connected/], ['sensor'])
    return e ? { whole: true, things: [{ e, kind: 'router' }], parts: [['sensor', 'data_rate', 2], ['switch', /guest|gast|invit|ospit|gosc|gost|misafir/], ['sensor', /clients|connected devices/]] } : null
  },
  // A fan with a lamp hangs from the ceiling; a purifier shows the air it cleans
  (d) => {
    const fans = domain(d, 'fan', 'humidifier')
    if (!fans.length) return null
    const e = fans.find((x) => isA(x, 'fan')) ?? fans[0]
    const lamp = isA(e, 'fan') && ['fan', 'ceilingFan'].includes(d.kind(e)!) ? d.list.find((x) => isA(x, 'light') && !STATUS_LIGHT.test(text(x))) : undefined
    const wind = lamp ? { e, kind: 'ceilingFan' as const, extra: { led: 'under' as const } } : { e }
    return { things: [wind], parts: [['light', (x) => x === lamp], ['humidifier'], ...AIR, ['sensor', 'power']], own: (x) => x !== lamp && !isA(x, 'media_player') && besides(e)(x) }
  },
  // Television, speaker, receiver: the rest are its settings; the light behind the screen goes to it by name (generate.ts)
  (d) => {
    const players = domain(d, 'media_player')
    const e = players[0]
    return e ? { things: players.map((x) => ({ e: x })), parts: [['remote'], ['sensor', 'power'], ['sensor', 'battery']], own: (x) => (isA(x, 'light') && TV_BACKLIGHT.test(text(x))) || besides(e)(x) || (isA(x, 'binary_sensor', ...MOVEMENT) && !featureOf(e, x)) } : null
  },
  (d) => {
    const locks = domain(d, 'lock')
    const e = locks[0]
    if (!e || domain(d, 'cover').length) return null
    return { things: locks.map((x) => ({ e: x })), parts: [['binary_sensor', 'door'], ['binary_sensor', 'opening'], ...(d.kind(e) === 'door' ? [] : ([['binary_sensor']] as Part[])), ['sensor', 'battery']], own: (x) => (isA(x, 'light') || isA(x, 'switch')) && besides(e)(x) }
  },
  // Shades, garage doors, gates: a lock among them locks its remote controls
  (d) => {
    const covers = domain(d, 'cover')
    const e = covers[0]
    return e ? { things: covers.map((x) => ({ e: x })), parts: CONTACTS.map((c): Part => ['binary_sensor', c]), own: (x) => !isA(x, 'lock') && (besides(e)(x) || isA(x, 'binary_sensor', ...MOVEMENT)) } : null
  },
  (d) => {
    const sky = sensors(d, SKY)
    if (!sky.length) return null
    const outside = (e: HassEntity) => !INDOORS.test(text(e))
    const temps = sensors(d, ['temperature']).filter((e) => outside(e) && !/dew|feels|apparent|chill|heat index|taupunkt|rosisc|obcut/.test(text(e)))
    const e = temps.find((x) => OUTDOORS.test(text(x))) ?? temps[0] ?? sky[0]
    return {
      things: [{ e, kind: 'weatherStation' }],
      parts: [['sensor', 'wind_speed'], ['sensor', 'wind_direction'], ['sensor', /^(?!.*(indoor|inside|innen|notranj)).*(humid|vlaz|feucht)/], ['sensor', 'precipitation_intensity'], ['sensor', 'precipitation'], ['sensor', 'atmospheric_pressure'], ['sensor', 'irradiance'], ['sensor', 'illuminance']],
      own: (x) => isA(x, 'sensor', 'temperature') && !outside(x) && !CHIP.test(text(x)),
    }
  },
  (d) => {
    const air = QUALITY.flatMap((c) => sensors(d, [c]))
    return air.length ? { things: [{ e: air[0], kind: 'airQuality' }], parts: AIR, own: (x) => besides(air[0])(x) || isA(x, 'binary_sensor', ...MOVEMENT) } : null
  },
  // Movement and presence: the zones of a radar are one sensor
  (d) => {
    const seen = contacts(d, MOVEMENT)
    const e = seen[0]
    return e ? { whole: d.list.every((x) => seen.includes(x) || isA(x, 'sensor')), things: [{ e }], parts: [...MOVEMENT.map((c): Part => ['binary_sensor', c, 3]), ...AIR.slice(0, 2), ['sensor', 'illuminance'], ['sensor', 'battery']], own: besides(e) } : null
  },
  (d) => {
    const all = contacts(d, [...CONTACTS, 'moisture'])
    return all.length ? { things: all.map((e) => ({ e })), parts: [WARMTH, ['sensor', 'humidity'], ['siren'], ['sensor', 'battery']], own: besides(all[0]) } : null
  },
  // Several buttons of one remote control
  (d) => {
    const keys = domain(d, 'event')
    return keys.length > 1 && !domain(d, 'light', 'switch').length ? { things: [{ e: keys[0] }], parts: [['event', undefined, MOST], ['sensor', 'battery']] } : null
  },
  // Lamps, plugs and relays: each its own, a plug with what flows through it
  (d) => {
    const lit = domain(d, 'light', 'switch')
    if (!lit.length) return null
    const lamps = lit.filter((e) => isA(e, 'light') && (lit.length === 1 || !STATUS_LIGHT.test(text(e))))
    // The switches of a lamp's own functions ("WLED Nightlight" of "WLED")
    const plugs = lit.filter((e) => isA(e, 'switch') && (lit.length === 1 || !isSetting(e)) && !lamps.some((l) => featureOf(l, e)))
    const things = [...lamps, ...plugs]
    if (!things.length) return null
    // "Ceiling light Temperature" of "Ceiling light" is how warm the dimmer gets; some plugs measure the air beside them
    const inside = (x: HassEntity) => isA(x, 'sensor', 'temperature') && (CHIP.test(text(x)) || things.some((e) => plainName(friendlyName(x)).startsWith(`${plainName(friendlyName(e))} `)))
    return {
      things: things.map((e) => ({ e })),
      parts: [['sensor', 'power', things.length], ...(lamps.length ? [] : [WARMTH])],
      own: (x) => (isA(x, 'sensor', 'temperature') && !inside(x)) || isA(x, 'binary_sensor', 'moisture', ...DANGER),
    }
  },
  // A thermometer knows the humidity too
  (d) => {
    const e = sensors(d, ['temperature']).find((x) => d.kind(x) === 'tempSensor')
    return e ? { things: [{ e }], parts: AIR.slice(1), own: (x) => isA(x, 'sensor', 'temperature') } : null
  },
]

/* ---------- roles ---------- */

/** The words two names start with */
const common = (a: string[], b: string[]) => {
  let n = 0
  while (n < a.length && n < b.length && a[n].toLowerCase() === b[n].toLowerCase()) n++
  return a.slice(0, n)
}

function judge(d: Device) {
  for (const rule of RULES) {
    const found = rule(d)
    if (found) return found
  }
  return null
}

function giveRoles(d: Device, found: Found, areas: Set<string>, out: Map<string, DeviceRole>) {
  const { things, parts = [], own } = found
  const isThing = new Set(things.map((x) => x.e))
  // What all names have in common names the only thing of the device, unless that is just the room it is in
  const alone = d.list.length > 1 && (things.length === 1 || things[0]?.kind === 'heatPump')
  const words = alone ? d.list.map(split).reduce(common) : []
  // A router lists the switches of other people's phones: then what it shares with most of the others
  if (alone && !words.length) words.push(...d.list.filter((e) => e !== things[0].e).map((e) => common(split(things[0].e), split(e))).reduce((a, b) => (b.length > a.length ? b : a), []))
  const shared = words.join(' ')
  for (const [i, { e, kind, extra, name = i ? '' : shared }] of things.entries())
    out.set(e.entity_id, { as: 'thing', ...(kind ? { kind } : {}), ...(extra ? { extra } : {}), ...(name.length > 2 && !areas.has(plainName(name)) ? { name } : {}) })
  const rest = d.list.filter((e) => !isThing.has(e))
  const room = new Map(things.map((x) => [x.e.entity_id, MOST]))
  const taken = new Set<HassEntity>()
  for (const p of parts) {
    let left = p[2] ?? 1
    for (const e of rest) {
      if (!left) break
      if (taken.has(e) || own?.(e) || !matches(e, p)) continue
      // The thing on the same part of the device, else the one it shares most of its name with
      const at = things
        .map((x) => ({ id: x.e.entity_id, n: (d.part(e) && d.part(e) === d.part(x.e) ? 99 : 0) + common(plainName(friendlyName(x.e)).split(' '), plainName(friendlyName(e)).split(' ')).length }))
        .sort((a, b) => b.n - a.n)
        .find((x) => room.get(x.id)! > 0)
      if (!at) break
      taken.add(e)
      left--
      room.set(at.id, room.get(at.id)! - 1)
      out.set(e.entity_id, { as: 'part', of: at.id })
    }
  }
  for (const e of rest) if (!taken.has(e) && !own?.(e)) out.set(e.entity_id, { as: 'setting', ...(found.carried ? { carried: true } : {}) })
}

const NONE = new Map<string, DeviceRole>()

const known = new WeakMap<HaRegistry, { count: number; roles: Map<string, DeviceRole> }>()

/**
 * What each entity is to its device. Entities missing here stand for themselves. Worked out once for a registry (names and
 * classes hardly ever change) and again when entities come or go.
 */
export function deviceRoles(registry: HaRegistry | null | undefined, entities: Entities, kindOf: KindOf): Map<string, DeviceRole> {
  if (!registry?.entityDevice) return NONE
  const count = countOf(entities)
  const had = known.get(registry)
  if (had?.count === count) return had.roles
  const roles = new Map<string, DeviceRole>()
  const skip = new Set(registry.skip)
  // Entities of one device put into different rooms (a board with sensors all over the house) are no single thing
  const devices = new Map<string, HassEntity[]>()
  for (const [id, device] of Object.entries(registry.entityDevice)) {
    const e = entities[id]
    if (!e || !device) continue
    const key = `${device}|${registry.entityArea[id] ?? ''}`
    const list = devices.get(key)
    if (list) list.push(e)
    else devices.set(key, [e])
  }
  const areas = new Set(registry.areas.map((a) => plainName(a.name)))
  const part = (e: HassEntity) => registry.entityPart?.[e.entity_id]
  const bodies = new Set([...devices].flatMap(([key, list]) => (list.some((e) => !part(e)) ? [key.split('|')[0]] : [])))
  const device = (all: HassEntity[], model: string): Device => ({ all, list: all.filter((e) => !skip.has(e.entity_id)), model: plainName(model), kind: (e) => kindOf(e, model), part })
  for (const [key, all] of devices) {
    const body = all.find((e) => !part(e))
    // The model says what the device is, not what its parts in other rooms are: the thermostats of a heat pump
    const model = body || !bodies.has(key.split('|')[0]) ? (registry.entityModel?.[(body ?? all[0]).entity_id] ?? '') : ''
    const d = device(all, model)
    if (!d.list.length) continue
    const found = judge(d)
    const pieces = new Set(all.map(part))
    if (found?.whole || pieces.size < 2) {
      if (found) giveRoles(d, found, areas, roles)
      continue
    }
    // Several channels, sockets, boards: each by itself
    const plugs: string[] = []
    for (const p of pieces) {
      const piece = device(all.filter((e) => part(e) === p), p && body ? '' : model)
      const own = piece.list.length ? judge(piece) : null
      if (!own) continue
      giveRoles(piece, own, areas, roles)
      if (p && own.things.length === 1 && isA(own.things[0].e, 'switch', 'outlet')) plugs.push(own.things[0].e.entity_id)
    }
    // Sockets side by side are one power strip
    if (plugs.length > 1) for (const id of plugs) roles.set(id, { ...roles.get(id)!, kind: 'powerStrip' })
  }
  known.set(registry, { count, roles })
  return roles
}

/** The other entities that come into the home with a thing, best first */
export const partsOf = (roles: Map<string, DeviceRole>, id: string) => [...roles].filter(([, r]) => r.as === 'part' && r.of === id).map(([part]) => part)
