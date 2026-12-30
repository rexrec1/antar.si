import type { AgendaEvent } from '@/ha/agenda'
import { deviceClass, friendlyName, isUnavailable, num } from '@/ha/derive'
import type { HassEntity } from '@/ha/types'
import { keywords, nameText } from './doors'
import type { WasteKind, WasteRound } from './types'
import { dayKey, daysOf } from './wasteRounds'

/*
 * Waste collection: which bin is emptied on which day. The days are entered in the app (model/wasteRounds.ts), or read from
 * what Home Assistant knows: a calendar (one of the town or of an integration, or the family's own with "Paper" in it), or
 * sensors of an integration (Waste Collection Schedule, Twente Milieu, ROVA, ReCollect, Garbage Collection, Afvalwijzer...),
 * each of which tells the day in its own way.
 * Pure: read by ui/waste.ts, shown by ui/WasteChip.tsx and, as bins in front of the house, by scene/WasteBins.tsx.
 */

export type { WasteKind }
export const WASTE_KINDS: WasteKind[] = ['mixed', 'packaging', 'paper', 'bio', 'glass', 'other']

export interface WasteBin {
  kind: WasteKind
  /** What Home Assistant calls it, where the kind alone does not say it ("Christmas tree", "Trash day") */
  label: string | null
}

export interface WasteDay {
  /** Midnight at the start of the day of the collection (ms) */
  day: number
  /** The day as text, the same on every device: "2026-12-31" */
  key: string
  bins: WasteBin[]
  /** The calendar or sensor that says so; OWN: entered in the app */
  entity: string
}
export const OWN = 'own'

/** The bins are put out from this hour of the evening before */
export const EVENING = 17
/** They have been emptied by this hour of the day itself */
export const EMPTIED = 14
/** Days ahead that are read and shown at most */
export const AHEAD = 45

/*
 * Words that tell the kinds apart, matched on nameText (with and without accents), in the languages of the app: data, not
 * UI text. The first that matches wins: a glass bottle is no packaging, a paper box is paper.
 */
const word = (...parts: RegExp[]) => keywords(new RegExp(parts.map((r) => r.source).join('|')))
const KINDS: [WasteKind, RegExp][] = [
  ['glass', word(/\b(alt)?glas(s|container|tonne)?\b|vidrio|\bverre\b|\bvetro\b|szklo|\bvidro\b|стекл|steklo|steklen|\bcam\b/, /कांच|びん|ビン類|瓶|ガラス|유리|玻璃/)],
  [
    'paper',
    word(
      /papier|paper|\bpapel|\bcarta\b|\bcart(one?|ons?|ao)\b|karton|cardboard|\bpappe\b|\bpapir|makulatur|tektur|бумаг|картон|макулатур|\bkagit/,
      /blaue tonne|blue bin|\b(modr|moder|rdec)[aei]? (kant|zaboj)|(bac|poubelle|contenedor) (bleu|azul)/,
      /कागज|古紙|新聞|雑誌|段ボール|紙|종이|폐지|纸/,
    ),
  ],
  [
    'bio',
    word(
      /\bbio(?!log|gra|psi|psy|metr)|\borgani(c|k|que|sch)|\borgansk|kompost|compost|(food|garden|green|yard) waste|grunschnitt|gruenschnitt|gartenabf|\blaub\b/,
      /braune tonne|brown bin|\brjav[aei] (kant|zaboj)|\bumido\b|\bsfalci|\bverde\b|\bvegeta(l|ux)|dechets verts|\bgft\b|groente|tuinafval|zielon|\bpoda\b/,
      /zeleni (odrez|odpad)|vrtni od|mutfak ati|органик|пищев|биоотход|गीला|जैविक|生ごみ|生ゴミ|草木|剪定|음식물|厨余|湿垃圾|有机/,
    ),
  ],
  ['mixed', word(/non[- ]?recycl/)],
  [
    'packaging',
    word(
      /packag|\bplasti|recycl|recicl|\bcans\b|gelber? sack|gelbe (tonne|sacke)|wertstoff|verpackung|\blvp\b|kunststoff|envases|emballage|\btri\b|(bacs?|sacs?|poubelles?) jaune/,
      /lattine|imballagg|multimaterial|\bpmd\b|\bpbd\b|verpakking|\bblik\b|tworzyw|zolt[ya] (worek|pojemnik)|embalage|embalaz|\brumen[aei] (kant|zaboj|vrec)|yellow (bin|bag)|contenedor amarillo/,
      /ambalaj|geri donusum|пластик|упаков|вторсыр|प्लास्टिक|रीसाइक|सूखा|プラスチック|プラ(ごみ|ゴミ)|ペットボトル|容器包装|資源|플라스틱|비닐|재활용|塑料|可回收/,
    ),
  ],
  [
    'mixed',
    word(
      /residual|(general|mixed|household) waste|\brefuse\b|landfill|(black|gr[ae]y) bin|restm|restabfall|\brest\b|restafval|hausmu?e?ll|(graue|schwarze) tonne/,
      /\brestos?\b|indiferenciad|indifferenziat|\bsecco\b|ordures menageres|\bomr?\b|residuel|huisvuil|grijze|zmieszan|komunaln|lixo comum/,
      /mesan|\bmko\b|ostan(ek|ki) odpad|preostan|\b(crn|siv)[aei] (kant|zaboj)|evsel|karisik|смешан|бытов|(^|[^а-я])тко([^а-я]|$)|मिश्रित|燃える|燃やす|可燃|もえる|일반|종량|其他垃圾|干垃圾/,
    ),
  ],
]

/** Words that speak of nothing else but waste, in the name of a calendar or a sensor and in the title of an event */
const WASTE = word(
  /\b(waste|garbage|trash|rubbish|recycling|recyclables|wheelie|kerbside|curbside)\b|\bbins\b|\bbin (day|night|collection|pick)|\b(black|blue|green|brown|yellow|gr[ae]y|red|purple) bin\b/,
  // Not Mueller, nor "mulled"
  /mull(?!e[dr])|muell(?!er)|abfall|abfuhr|entsorgung|\b(gelbe|blaue|braune|grune|gruene|graue|schwarze|rote) tonne|\b(bio|papier|rest|wertstoff)[- ]?tonne|gelber sack|gelbe sacke|altpapier|altglas|wertstoff/,
  // Not "odpade": that is a lesson that does not take place
  /\bsmeti\b|smetnjak|odpad(ek|k[a-z]*|y|ow|ami|ach)\b|\bzabojnik|\bkant[eo] (ven|na)\b|\b(rumen|rjav|modr|moder|crn|zelen|siv|rdec)[aei]? (kant|vrec|zaboj)|\bsmieci|\bwywoz\b/,
  /basura|\bresiduos\b|reciclaje|contenedor (amarillo|azul|marron|verde|gris)|poubelle|\bdechets?\b|\bordures\b|\b(bac|sac)s? (jaune|bleu|vert|marron|noir)|encombrants/,
  /rifiut|spazzatura|immondizia|raccolta (differenziata|carta|plastica|umido|vetro|organico|indifferenziat)|\bafval(?!len)|vuilnis|huisvuil|\bkliko|oud papier|\bgft\b|\bpmd\b|\bpbd\b/,
  /\blixo\b|reciclagem|coleta seletiva|çöp|\bcop (topla|kontey|kutu|gun|kamyon)|\batik (topla|kontey|gun|kutu)|geri donusum|мусор|вторсыр|вывоз отход/,
  /कचरा|कूड़|कूडा|ごみ|ゴミ|資源回収|쓰레기|분리수거|재활용|垃圾|废品/,
)
/** Only in the name of a whole calendar: the company that collects it, or just "Collection" */
const COMPANY = word(/komunal|\bodvoz\b|\bsnaga\b|\bstadtreinigung|\bawb\b|\bawm\b|\bbsr\b/)
/** What stands beside the kind in a title that says nothing else: "Paper collection", "Papir in embalaža" */
const BESIDE = word(
  /^(and|or|und|oder|y|e|o|et|ou|en|of|i|in|ali|oz|ve|и|the|der|die|das|le|la|les|il|lo|de|di|del|von|van|za|z|day|bin|bag|bags|box|collection|collected|pick|pickup|up|out)$/,
  /^(tonne|tonnen|sack|abholung|leerung|container|ophalen|ophaaldag|bak|raccolta|ritiro|bidone|recogida|contenedor|collecte|ramassage|bac|odvoz|pobiranje|zbiranje|kanta|kante|zabojnik|vreca|vrece)$/,
  /^(wywoz|odbior|pojemnik|worek|toplama|kutusu|recolha|coleta|вывоз|сбор|回収|収集|수거|收集|और)$/,
)
/** Places one brings waste to, on the days they are open: nothing is collected at the house */
const YARD = word(/recyclinghof|wertstoffhof|schadstoffmobil|zbirni center|zbirnem centru|recycling cent|milieustraat|decheterie|punto limpio|ecocentro|isola ecologica|ecoponto|pszok|liquid waste/)

const kindOf = (text: string) => KINDS.find(([, r]) => r.test(text))?.[0] ?? null
/** One kind after another in a title: "Rest- und Biomüll", "Papir, embalaža" */
const APART = /\s*[,;+&/|・、]\s*|\s+(?:and|und|y|e|et|en|i|in|oz\.?|ve|и|और)\s+|と/

/** The bins a title speaks of; a title without a kind is the trash of an ordinary day, or something of its own */
export function binsOf(title: string): WasteBin[] {
  const found = title
    .split(APART)
    .map((part) => kindOf(nameText(part)))
    .filter((k) => k !== null)
  if (found.length) return [...new Set(found)].map((kind) => ({ kind, label: null }))
  return [{ kind: WASTE.test(nameText(title)) ? 'mixed' : 'other', label: title.trim().slice(0, 60) || null }]
}

/** Whether a name speaks of waste */
export const saysWaste = (name: string) => WASTE.test(nameText(name))
/** Whether everything in a calendar is about waste, by its name */
export const isWasteCalendar = (name: string) => saysWaste(name) || COMPANY.test(nameText(name))

/** Whether an event among others is a collection: a word for waste in it, or a whole day called nothing but "Paper" */
function isCollection(e: AgendaEvent) {
  if (saysWaste(e.title)) return true
  if (!e.allDay) return false
  const words = nameText(e.title).split(' | ')[1].split(/[^\p{L}\p{M}]+/u).filter(Boolean)
  return words.some((w) => kindOf(w)) && words.every((w) => kindOf(w) || BESIDE.test(w))
}

const midnight = (ms: number) => new Date(ms).setHours(0, 0, 0, 0)
const dayAt = (y: number, m: number, d: number) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 ? new Date(y, m - 1, d).getTime() : null)
/** So many days after today: over the change of the clocks as well */
const inDays = (now: number, n: number) => {
  const d = new Date(now)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime()
}

const AFTER_TOMORROW = word(/ubermorgen|uebermorgen|overmorgen|day after tomorrow|pojutrisnjem|pasado manana|apres[- ]demain|dopodomani|pojutrze|послезавтра|あさって|明後日|모레|后天/)
const TOMORROW = word(/\b(tomorrow|morgen|jutri|manana|demain|domani|jutro|amanha|yarin)\b|завтра|明日|내일|明天/)
const TODAY = word(/\b(today|heute|danes|vandaag|hoy|aujourd'?hui|oggi|dzis|dzisiaj|hoje|bugun)\b|сегодня|今日|오늘|今天/)
const DAYS = /(\d{1,3}) ?(days?\b|d\b|tage?n?\b|dn[iey]|dan\b|dagen\b|dag\b|dias?\b|jours?\b|giorn[io]\b|gun\b|дн|ден|दिन|日|일|天)/
const DAY_UNIT = /^(d|days?|tage?|dni|dagen|jours?|d[ií]as?|giorni|gün|дн|дней|दिन|日|일|天)$/i

/** The day a text tells: a date, a moment, "in 3 days", "tomorrow"; null when it tells none */
export function dayFrom(v: unknown, now: number): number | null {
  const s = String(v ?? '').trim()
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  if (m) {
    // A moment is the day it has here
    const at = /[T ]\d{2}:/.test(s) ? Date.parse(s.replace(' ', 'T')) : NaN
    return Number.isFinite(at) ? midnight(at) : dayAt(+m[1], +m[2], +m[3])
  }
  m = /^(20\d{2})(\d{2})(\d{2})$/.exec(s)
  if (m) return dayAt(+m[1], +m[2], +m[3])
  m = /(?:^|\D)(\d{1,2})[.-] ?(\d{1,2})[.-] ?(20\d{2})/.exec(s)
  if (m) return dayAt(+m[3], +m[2], +m[1])
  m = /(\d{1,2})\/(\d{1,2})\/(20\d{2})/.exec(s)
  // Written with slashes the day comes first or second, depending on the country: only when it can be nothing else
  if (m) return +m[1] > 12 ? dayAt(+m[3], +m[2], +m[1]) : +m[2] > 12 ? dayAt(+m[3], +m[1], +m[2]) : null
  const text = nameText(s)
  if (AFTER_TOMORROW.test(text)) return inDays(now, 2)
  if (TOMORROW.test(text)) return inDays(now, 1)
  if (TODAY.test(text)) return inDays(now, 0)
  m = DAYS.exec(text)
  return m ? inDays(now, +m[1]) : null
}

const listOf = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : v == null || typeof v === 'object' ? [] : [String(v)]).filter(Boolean)

/** The days a sensor tells, each with what is collected then */
export function sensorDays(e: HassEntity, now: number): { day: number; title: string }[] {
  if (isUnavailable(e) && !Array.isArray(e.attributes.upcoming)) return []
  const a = e.attributes
  const name = friendlyName(e)
  const out: { day: number; title: string }[] = []
  const add = (v: unknown, title: string) => {
    const day = dayFrom(v, now)
    if (day != null) out.push({ day, title: title || name })
  }
  // Waste Collection Schedule: a list of the next ones, days with what is collected, or kinds with their day
  if (Array.isArray(a.upcoming)) for (const x of a.upcoming as Record<string, unknown>[]) add(x?.date ?? x?.start, listOf(x?.types ?? x?.type ?? x?.summary).join(', '))
  else
    for (const [k, v] of Object.entries(a)) {
      if (/^\d{4}-\d{2}-\d{2}/.test(k)) add(k, listOf(v).join(', '))
      else if (!/^(friendly_name|icon|attribution|last|unit_of|device_class|picture|entity_picture)/i.test(k) && (kindOf(nameText(k)) || saysWaste(k))) for (const x of listOf(v)) if (/\d{4}/.test(x)) add(x, k)
    }
  if (out.length) return out
  const types = listOf(a.types ?? a.pickup_types ?? a.waste_types)
  const title = types.length ? types.join(', ') : kindOf(nameText(e.state)) ? e.state : name
  const count = [a.daysTo, a.days_to, a.days, a.days_until_collection_date, a.days_until, a['Days until']].map((v) => num(typeof v === 'number' ? String(v) : typeof v === 'string' ? v : undefined)).find((n) => n != null)
  const date = [a.next_date, a.nextdate, a['Sort-date'], a.sort_date].map((v) => (v == null ? null : dayFrom(v, now))).find((d) => d != null)
  const left = num(e.state)
  const day = date ?? (count != null ? inDays(now, count) : left != null && DAY_UNIT.test(String(a.unit_of_measurement ?? '')) ? inDays(now, left) : dayFrom(e.state, now))
  return day == null ? [] : [{ day, title }]
}

/** Whether a sensor may tell a day of collection. ofWaste: its integration does nothing else */
export function maySay(e: HassEntity, ofWaste: boolean, now: number) {
  if (ofWaste) return true
  const name = `${friendlyName(e)} ${e.entity_id.slice(e.entity_id.indexOf('.') + 1)}`
  if (saysWaste(name)) return true
  // "Paper" with a day as its state
  return (deviceClass(e) === 'date' || deviceClass(e) === 'timestamp' || dayFrom(e.state, now) != null) && Boolean(kindOf(nameText(name)))
}

export interface WasteSources {
  events: AgendaEvent[]
  /** Sensors that may tell a day (maySay) */
  sensors: HassEntity[]
  /** Name of a calendar as Home Assistant shows it */
  nameOf: (id: string) => string
  /** Entities whose integration collects waste and nothing else (HaRegistry.waste) */
  ofWaste: (id: string) => boolean
  /** Entered in the app */
  rounds?: WasteRound[]
  /** The calendar the user picked: everything in it is a collection, and nothing else of Home Assistant counts */
  only?: string | null
  now: number
}

/** Whether an event of a calendar is a collection at the house */
export const isPickup = (e: AgendaEvent, { nameOf, ofWaste, only }: Pick<WasteSources, 'nameOf' | 'ofWaste' | 'only'>) =>
  (only ? e.calendar === only : ofWaste(e.calendar) || isWasteCalendar(`${nameOf(e.calendar)} ${e.calendar.slice(9)}`) || isCollection(e)) && !YARD.test(nameText(e.title))

/** The coming days of collection, the soonest first */
export function collectionDays(from: WasteSources): WasteDay[] {
  const { events, sensors, rounds = [], only, now } = from
  const found: { day: number; title: string; entity: string; sensor?: boolean }[] = []
  for (const e of events) {
    if (!isPickup(e, from)) continue
    // "Put the bins out" at seven in the evening: they are emptied the next day
    const evening = !e.allDay && new Date(e.start).getHours() >= 16
    found.push({ day: evening ? inDays(e.start, 1) : midnight(e.start), title: e.title, entity: e.calendar })
  }
  if (!only) for (const e of sensors) for (const x of sensorDays(e, now)) found.push({ ...x, entity: e.entity_id, sensor: true })

  const today = midnight(now)
  const last = inDays(now, AHEAD)
  const days = new Map<number, WasteDay & { vague: WasteBin[] }>()
  const dayOf = (day: number, entity: string) => {
    const at = days.get(day) ?? { day, key: dayKey(day), bins: [], entity, vague: [] }
    days.set(day, at)
    return at
  }
  for (const r of rounds)
    for (const day of daysOf(r, today, last)) {
      const { bins } = dayOf(day, OWN)
      const label = r.kind === 'other' ? (r.name ?? null) : null
      if (!bins.some((b) => b.kind === r.kind && b.label === label)) bins.push({ kind: r.kind, label })
    }
  for (const { day, title, entity, sensor } of found) {
    if (day < today || day > last) continue
    const at = dayOf(day, entity)
    for (const b of binsOf(title)) {
      // "Trash day" and "Next collection" add nothing where another source tells the bins of the day
      const list = b.kind === 'mixed' && b.label ? at.vague : b.kind === 'other' && sensor ? at.vague : at.bins
      if (!list.some((x) => x.kind === b.kind && (x.kind !== 'other' || x.label?.toLowerCase() === b.label?.toLowerCase()))) list.push(b)
    }
  }
  return [...days.values()]
    .sort((a, b) => a.day - b.day)
    .map(({ vague, bins, ...d }) => ({ ...d, bins: (bins.length ? bins : vague.slice(0, 1)).sort((a, b) => WASTE_KINDS.indexOf(a.kind) - WASTE_KINDS.indexOf(b.kind)) }))
}

const hourOf = (day: number, days: number, hour: number) => {
  const d = new Date(day)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, hour).getTime()
}

/** The next collection, and whether it is time to put its bins out (from the evening before until they have been emptied) */
export function nextCollection(days: WasteDay[], now: number): { next: WasteDay | null; due: boolean } {
  const next = days.find((d) => now < hourOf(d.day, 0, EMPTIED)) ?? null
  return { next, due: next != null && now >= hourOf(next.day, -1, EVENING) }
}
