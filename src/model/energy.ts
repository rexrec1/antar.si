import { deviceClass, domainOf, friendlyName, num, watts } from '@/ha/derive'
import { idName } from '@/ha/names'
import { ofClass } from '@/ha/states'
import type { Entities, HassEntity } from '@/ha/types'
import { keyName } from '@/ha/words'
import { plainName } from './doors'

/*
 * Where electricity comes from and where it goes, worked out from Home Assistant's power sensors: their names say whether
 * they measure the solar panels, the grid, a battery, the whole home, the car charger or a single device. Used by the
 * panels on the roof (they shine while they produce), the energy card and the "Power now" tile.
 *
 * The words are data, not UI text, matched against doors.ts > plainName (lower case, Latin letters without accents).
 */

export type PowerRole = 'solar' | 'wind' | 'grid' | 'battery' | 'home' | 'car' | 'device'
interface Role {
  role: PowerRole
  /** Counts the other way around: fed into the grid, charged into the battery */
  out?: true
  /** Named after both directions, the charging first ("charge/discharge power"): above zero it charges, below zero it gives */
  flip?: true
  /** One phase, string or socket of something bigger */
  part?: true
  total?: true
}

/** Forecasts and records are no power that flows now */
const NOT_NOW = /forecast|predict|estimat|expected|potential|\bpeak\b|maxim|\bmax\b|\bmin\b|average|\bavg\b|limit|rated|nominal|setpoint|target|vorhersage|prognos|erwartet|maximal|durchschnitt|pronostic|previs|prevision|napoved|ocenjen|najvec|povprec|omejitev|nazivn|tahmin|ortalama|прогноз|средн|予測|예측|预测/
const SOLAR = /gunes|solar|\bpv\b|photovolt|fotovolt|fotowolt|\bpanneaux|zonne|slonecz|\bsonne|\bstring ?\d|soncn|elektrarn|солнечн|太陽光|ソーラー|태양광|光伏|太阳能|सौर|सोलर/
const INVERTER = /\binvert|wechselrichter|onduleur|omvormer|falownik|razsmernik|инвертор|パワコン|인버터|逆变器|इन्वर्टर/
const WIND = /wind ?(turbine|power|energy|generator)|windrad|windkraft|eolic|eolien|windmolen|wiatr|vetrn|ruzgar|ветр|風力|풍력|风力/
const BATTERY = /batter|\bakku|akumul|baterij|\baccu\b|powerwall|power ?bank|speicher|bateria|batteria|\bpil\b|\baku\b|hranilnik|аккумулятор|батаре|蓄電|배터리|电池|बैटरी/
const CAR = /\bev\b|wall ?box|car charg|charger|charging station|ladestation|ladesaule|cargador|\bborne\b|colonnina|laadpaal|ladowark|carregador|sarj istasyon|elektricn[aeio] (avto|vozil)|poln(ilnic|jenje)|\bavto\b|zaryad|зарядн|充電器|충전기|充电桩|चार्जर|easee|go-?e\b|zappi|ohme/
const GRID = /\bgrid\b|\bmains?\b|netzbezug|netz(leistung|einspeis)|\bnetz\b|einspeis|\bbezug\b|\bred electrica|\bde la red\b|\breseau|\brete\b|\bnet (import|export|power)|teruglever|\bnetto\b|\bdsmr\b|\bp1\b|smart ?meter|feed ?in|omrezj|\bmrez|prevzem|\boddaj|viski|\bsiec|\bsieci|\brede\b|sebeke|сеть|сети|電力網|買電|売電|계통|电网|ग्रिड/
const EXPORT = /export|feed ?in|einspeis|teruglever|return|inject|verso (la )?rete|oddaj|viski|oddan|exportac|satis|отдач|売電|판매|上网/
const IMPORT = /import|bezug|consum|prevzem|odvzem|prejet|买电|買電/
const CHARGE = /\bcharg(e|ing)\b|\bladen\b|\bladeleistung|carga\b|en charge|\bcarica\b|\bopladen|ladowani|polnjenj|sarj\b|зарядк|充電|충전|充电/
const DISCHARGE = /discharg|entlad|descarga|decharge|scarica|ontlad|rozladow|praznjenj|desarj|разряд|放電|방전|放电/
const FLIP = /(charg\w*|laden|lade|carga|carica|opladen|ladowani\w*|polnjenj\w*)\W{0,3}(and|or|und|oder|y|e|et|en|in|ali)?\W{0,3}(discharg|entlad|descarg|decharg|scaric|ontlad|rozladow|praznjenj)/
const HOME =
  /\b(home|house|household|whole|total|overall|building|load)\b.{0,14}\b(power|consumption|usage|load|demand)|(power|consumption|usage) (of )?(the )?(home|house|total)|hausverbrauch|gesamt(verbrauch|leistung)|verbrauch (haus|gesamt)|haushalt|consumo (de )?(la )?(casa|hogar|total|general)|consommation (maison|totale)|consumo (casa|totale)|huisverbruik|totaal ?verbruik|zuzycie (domu|calkowite)|consumo (da )?casa|(skupna|trenutna|hisna|celotna) (poraba|moc)|poraba (hise|doma|skup)|(ev|toplam) (guc|tuketim)|потреблен(ие|ия) (дом|общ)|家全体|主幹|전체|总功率|总用电/
const TOTAL = /total|gesamt|totaal|totale|calkowit|skupn|celotn|toplam|общ|合計|총|总/
const PART = /\b(phase|phasen?|fase|faza|faz|l) ?[123abc]\b|\bl[123]\b|\bstring ?\d|\bchannel ?\d|\bmppt ?\d|фаза/

const roles = new Map<string, Role | null>()

/** All that names the sensor: the key of its integration, its name, its id */
const said = (e: HassEntity) => `${keyName(e.entity_id)} ${friendlyName(e)} ${idName(e.entity_id)}`

/** What a power sensor measures; null for everything that is no power sensor */
export function powerRole(e: HassEntity): Role | null {
  if (domainOf(e.entity_id) !== 'sensor') return null
  const unit = String(e.attributes.unit_of_measurement ?? '')
  if (deviceClass(e) !== 'power' && !['W', 'kW'].includes(unit)) return null
  const key = said(e)
  let r = roles.get(key)
  if (r === undefined) {
    r = roleOf(plainName(key))
    roles.set(key, r)
  }
  return r
}

function roleOf(name: string): Role | null {
  if (NOT_NOW.test(name)) return null
  const more = { ...(PART.test(name) ? { part: true as const } : {}), ...(TOTAL.test(name) ? { total: true as const } : {}) }
  const out = EXPORT.test(name) && !IMPORT.test(name)
  // The battery of a solar system carries the name of the system: ask for it first
  if (BATTERY.test(name)) return { role: 'battery', ...(FLIP.test(name) ? { flip: true as const } : CHARGE.test(name) && !DISCHARGE.test(name) ? { out: true as const } : {}), ...more }
  if (CAR.test(name)) return { role: 'car', ...more }
  if (HOME.test(name) && !SOLAR.test(name)) return { role: 'home', ...more }
  if (GRID.test(name) || (out && !SOLAR.test(name))) return { role: 'grid', ...(out ? { out: true as const } : {}), ...more }
  if (SOLAR.test(name)) return { role: 'solar', ...more }
  if (WIND.test(name)) return { role: 'wind', ...more }
  if (INVERTER.test(name)) return { role: 'solar', ...more }
  return { role: 'device', ...more }
}

/** The sensors that together tell one role: a total if there is one, else those that are not parts, else all parts */
function telling(list: { e: HassEntity; r: Role }[]) {
  const total = list.filter((x) => x.r.total && !x.r.part)
  if (total.length) return total.slice(0, 1)
  const whole = list.filter((x) => !x.r.part)
  return whole.length ? whole : list
}

export interface EnergyNow {
  /** Watts; null when no sensor tells it. grid: + bought, - fed in; battery: + it gives, - it charges */
  solar: number | null
  wind: number | null
  grid: number | null
  battery: number | null
  /** What the home uses: its own sensor, else the balance of the others, else the sum of the devices */
  home: number | null
  car: number | null
  /** Charge of the home battery in percent */
  stored: number | null
  devices: { entity: HassEntity; watts: number }[]
}

/** Charge of the battery that feeds the home (not of a phone or a sensor): by the name of its system */
const STORE = /powerwall|(home|house|storage|solar|inverter|energy) ?batter|batter\w* (storage|home|soc|state of charge)|(haus|heim|solar|strom)(speicher|batterie|akku)|batteriespeicher|speicher|bateria (domestica|solar|de casa)|batterie (domestique|solaire|maison)|batteria (domestica|casa|fotovolt|solare)|thuisbatterij|magazyn energii|hisn[aei] bateri|hranilnik|pylontech|luna ?2000|\bbyd\b|encharge|ev bataryasi|ev aku|накопител|домашн.. батаре|蓄電池|가정용 ?배터리|储能|होम बैटरी/
const charge = new Map<string, boolean>()
/** Whether a sensor tells how full the battery of the home is */
export function isHomeStore(e: HassEntity): boolean {
  if (domainOf(e.entity_id) !== 'sensor' || deviceClass(e) !== 'battery' || e.attributes.unit_of_measurement !== '%') return false
  const key = said(e)
  let is = charge.get(key)
  if (is === undefined) {
    const name = plainName(key)
    is = STORE.test(name) && !NOT_NOW.test(name)
    charge.set(key, is)
  }
  return is
}

/** Power flows of the home right now */
export function energyNow(entities: Iterable<HassEntity>): EnergyNow {
  const by = new Map<PowerRole, { e: HassEntity; r: Role }[]>()
  let stored: number | null = null
  for (const e of entities) {
    stored ??= isHomeStore(e) ? num(e.state) : null
    const r = powerRole(e)
    if (!r) continue
    const list = by.get(r.role)
    if (list) list.push({ e, r })
    else by.set(r.role, [{ e, r }])
  }
  /** Sum of one direction (or of a sensor that tells both by its sign) */
  const sum = (list: { e: HassEntity; r: Role }[]) => {
    const vals = telling(list).map((x) => watts(x.e)).filter((n) => n != null)
    return vals.length ? vals.reduce((a, b) => a + b, 0) : null
  }
  const signed = (role: PowerRole) => {
    const list = by.get(role) ?? []
    const flipped = sum(list.filter((x) => x.r.flip))
    if (flipped != null) return -flipped
    const plus = sum(list.filter((x) => !x.r.out))
    const minus = sum(list.filter((x) => x.r.out))
    if (plus == null && minus == null) return null
    // A meter with a sensor for each direction and one with a sign: the one with the sign is enough
    return (plus ?? 0) - (plus != null && plus < 0 ? 0 : Math.abs(minus ?? 0))
  }
  const single = (role: PowerRole) => sum(by.get(role) ?? [])
  const solar = single('solar')
  const wind = single('wind')
  const grid = signed('grid')
  const battery = signed('battery')
  const car = single('car')
  const devices = (by.get('device') ?? []).flatMap(({ e }) => {
    const w = watts(e)
    return w == null ? [] : [{ entity: e, watts: w }]
  })
  let home = single('home')
  // Without its own sensor: what comes in from all sides, once the grid is known
  if (home == null && grid != null) home = Math.max(0, grid + (solar ?? 0) + (wind ?? 0) + (battery ?? 0))
  if (home == null && (devices.length || car != null)) home = devices.reduce((a, d) => a + d.watts, car ?? 0)
  return { solar, wind, grid, battery, home, car, stored, devices }
}

/** Less than this is the battery's own electronics */
const REST_W = 25
/**
 * What a home battery does by the entities of its item, in watts: above zero it charges, below zero it gives, 0 at rest;
 * null when nothing tells it. A sensor of its power first, then a state in words or a charging contact (which know no number:
 * ANY_W).
 */
const ANY_W = 1500
export function batteryFlow(list: HassEntity[]): number | null {
  const words = list.find((e) => domainOf(e.entity_id) === 'sensor' && /charg|entlad|lädt|laden/i.test(e.state))
  const gives = words && /discharg|entlad/i.test(words.state)
  const fills = words && !gives && /^(battery |grid |solar )?(charging|lädt|laden)\b/i.test(words.state.replaceAll('_', ' '))
  const named = energyNow(list).battery
  // A sensor that is only called "Power": its sign tells the direction, unless the state in words does
  const power = list.find((e) => domainOf(e.entity_id) === 'sensor' && deviceClass(e) === 'power' && watts(e) != null)
  const w = named ?? (power ? (fills ? -Math.abs(watts(power)!) : gives ? Math.abs(watts(power)!) : watts(power)!) : null)
  if (w != null) return Math.abs(w) < REST_W ? 0 : -w
  if (words) return gives ? -ANY_W : fills ? ANY_W : 0
  const contact = list.find((e) => domainOf(e.entity_id) === 'binary_sensor' && deviceClass(e) === 'battery_charging')
  return contact ? (contact.state === 'on' ? ANY_W : 0) : null
}

/** Every sensor that may tell something about the power of the home (energyNow) */
export const powerSensors = (entities: Entities) => [...ofClass(entities, 'sensor', 'battery'), ...ofClass(entities, 'sensor', 'power')]

/** Whether the panels produce right now (more than their standby) */
export const producing = (entities: Entities) => ofClass(entities, 'sensor', 'power').some((e) => powerRole(e)?.role === 'solar' && (watts(e) ?? 0) > 15)
