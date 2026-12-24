import { lower } from '@/i18n'
import { APERTURE_INSET, doorSides, isOutdoor, rectsOf, sharedEdge, type Side } from './geometry'
import { uid } from './ids'
import { checkItem } from './rules'
import type { Item, Level, Rect, Room } from './types'
import { STANDARD_DOOR_WALL_MIN } from './catalog'

/*
 * Interior doors: puts doors between neighbor rooms so that every room can be reached.
 * The house grows like a tree: it starts at the entrance (else the living room) and every room gets a door from its best
 * neighbor. Bathrooms and bedrooms do not lead on to other rooms (leaves); hallways and living rooms do.
 * Existing doors are kept; only rooms that cannot reach each other are connected. Two outdoor rooms next to each other
 * (terrace and garden) have no wall between them and need no door.
 */

/** A shared wall must be at least this long for a door (frame + corner margins) */
const MIN_SHARED = 1.3

/** Lower case for keyword matching: the Turkish dotted and dotless i match the same in every UI language. */
export const foldName = (s: string) => lower(s).replace(/\u0307/g, '').replace(/ı/g, 'i')
/** Keyword pattern for text folded with foldName */
export const keywords = (r: RegExp) => new RegExp(r.source.replace(/ı/g, 'i'), r.flags)
const LATIN: Record<string, string> = { ł: 'l', ß: 'ss', ø: 'o', đ: 'd', æ: 'ae', œ: 'oe' }
/** Plain words of a name: lower case, Latin letters without accents, spaces for underscores and dots */
export const plainName = (s: string) =>
  foldName(s)
    .replace(/[łßøđæœ]/g, (c) => LATIN[c])
    .normalize('NFD')
    .replace(/([a-z])\p{M}+/gu, '$1')
    .normalize('NFC')
    .replace(/[_.]+/g, ' ')
/** A name for keyword matching, folded and plain: a word of the tables matches written with or without its accents */
export const nameText = (s: string) => `${foldName(s)} | ${plainName(s)}`

/** Rooms called after a machine or a garden (with and without accents, like nameText): laundry, boiler room, TV room, winter garden */
const MACHINE_ROOMS = keywords(
  new RegExp(
    [
      /\b(laundry|boiler|tv|television|media|cinema|fireplace|plant|pump|heating|furnace|drying|game|gaming) ?rooms?\b/,
      /[cç]ama[sş][ıi]r ?(odas[ıi]|hane(si)?)\b|\bkazan (dairesi|odas[ıi])\b|\b(tv|televizyon|[sş][oö]mine) odas[ıi]\b/,
      /\b(pralnic|su[sš]ilnic|kurilnic|kotlovnic|strojnic)[aeio]\b|\b(tv|televizijsk[aeio]|kamin(sk[aeio])?) sob[aeio]\b|\bzimsk(i|ega|em) vrtu?a?\b/,
      /\bwasch(k[uü]che|kueche|keller|raum)\b|\bheiz(ungs)?(raum|keller)\b|\bkessel(raum|haus)\b|\btrocken(raum|keller)\b|\b(tv|fernseh|kamin)[- ]?(zimmer|raum)\b|\bwintergarten\b/,
      /\b(sala|cuarto|habitaci[oó]n|quarto|stanza|locale|vano|salle|local|pi[eè]ce) (d[aei][a-z]* )?(la |las |l')?(calderas?|caldeiras?|caldaia|chaudi[eè]res?|lavado|lavadora|lavatrice|m[aá]quinas|tele|tv|t[eé]l[eé]|televis[a-zãó]+|t[eé]l[eé]vision)(?![a-z])/,
      /\bcasa d(as|e) (caldeiras?|m[aá]quinas)\b|\bcentrale termica\b|\bcamera (matrimoniale|padronale|singola|doppia|ospiti|bimb[aio]|bambin[aio]|ragazz[aio]|d(a|i|el|ella|ei|egli|elle) [a-z]+)\b/,
      /\b(tv|televisie|cv|ketel|stook|was|droog)[- ]?(kamer|ruimte|hok)\b|\b(suszarni|kot[lł]owni)[aeięą]?(?![a-z])|\bpralni[aeęą](?![a-z])|\b(w|do) pralni\b|\bpok[oó]j (tv|telewizyjny)\b/,
      /(прачечн|котельн|бойлерн)[а-я]*|(тв|телевизионн[а-я]+|каминн[а-я]+) (комнат|зал)[а-я]*/,
      /洗濯室|ランドリールーム|ボイラー室|テレビ(室|部屋|ルーム)|세탁실|보일러실|(tv|티비|텔레비전) ?(방|룸|실)|洗衣(房|间|室)|锅炉房|电视(房|间|室)|लॉन्ड्री( रूम)?|(टीवी|बॉयलर) (कमरा|रूम)/,
    ]
      .map((r) => r.source)
      .join('|'),
    'g',
  ),
)
/** Italian: the camera with a lamp or a socket is a bedroom */
const ITALIAN_ROOM = /\b(pres[ae]|luc[ei]|lampad(a|e|ario)|interruttore|ventilatore|ciabatta|comodino|termosifone) camera\b/g
/** The text of a thing (nameText, plainName) without such rooms: the thermometer of the laundry is no washing machine, the plug of the TV room no TV */
export const thingText = (s: string) => s.replace(/_/g, ' ').replace(MACHINE_ROOMS, ' ').replace(ITALIAN_ROOM, '$1')

/**
 * Room kinds recognized from room and area names (as nameText; also used by generate.ts > roomType). Keywords are data,
 * not UI text: Turkish and English, then common words in de, es, fr, it, nl, pl, pt, sl, ru, ja, ko, zh, hi.
 */
export const ROOM_WORDS = {
  entrance:
    keywords(/giriş|giris|antre|hol\b|koridor|entrance|entry|entryway|hall|corridor|foyer|lobby|mudroom|flur|diele|eingang|entrada|recibidor|pasillo|vestíbulo|entrée|entree|couloir|ingresso|corridoio|\bhal\b|\bgang\b|przedpokój|przedpokoj|korytarz|corredor|predsoba|hodnik|vetrolov|\bvhod|\bavla\b|\bveza\b|прихожая|коридор|холл|玄関|廊下|현관|복도|玄关|门厅|走廊|प्रवेश|गलियारा/),
  living:
    keywords(/oturma|salon|living|lounge|wohnzimmer|salón|\bsala\b|séjour|sejour|soggiorno|salotto|woonkamer|pokój dzienny|dnevn[aio]|bivaln|гостиная|зал|リビング|居間|거실|客厅|起居室|बैठक|लिविंग/),
  kitchen: keywords(/mutfak|kitchen|küche|kuche|kueche|cocina|cuisine|cucina|keuken|kuchnia|cozinha|kuhinj|кухня|キッチン|台所|주방|부엌|厨房|रसोई/),
  office:
    keywords(/çalışma|calisma|ofis|office|study|arbeitszimmer|büro|buero|estudio|oficina|despacho|bureau|studio|ufficio|studeerkamer|kantoor|gabinet|biuro|escritório|escritorio|pisarn|delovn[ai] (soba|kabinet)|\bkabinet|кабинет|офис|書斎|オフィス|서재|사무실|书房|办公室|अध्ययन|ऑफिस/),
  bedroom:
    keywords(/yatak|bed|schlafzimmer|dormitorio|habitación|chambre|camera da letto|slaapkamer|sypialnia|quarto|spalnic|otrosk|gostinsk[ai] sob|soba za goste|спальня|寝室|ベッドルーム|침실|卧室|शयनकक्ष|बेडरूम/),
  bathroom:
    keywords(/banyo|bath|wc|tuvalet|toilet|duş|\bbad|dusche|baño|bano|aseo|salle de bain|bagno|łazienka|lazienka|banheiro|casa de banho|kopalnic|stranisc|ванная|туалет|санузел|浴室|トイレ|風呂|욕실|화장실|卫生间|洗手间|बाथरूम|शौचालय/),
}

/** Priority for leading on to other rooms: lower is a better "main room". */
function rankOf(r: Room) {
  const n = nameText(r.name)
  if (ROOM_WORDS.entrance.test(n)) return 0
  if (ROOM_WORDS.living.test(n)) return 1
  if (ROOM_WORDS.kitchen.test(n)) return 2
  if (ROOM_WORDS.office.test(n)) return 4
  if (ROOM_WORDS.bedroom.test(n)) return 5
  if (ROOM_WORDS.bathroom.test(n)) return 9
  return 3
}

type Edge = { part: Rect; side: Side; lo: number; hi: number }

/**
 * Walls room a shares with b, the longest first: which side of which part of a, and the common range.
 * Rooms can have several parts (L, T); every pair of parts is tried.
 */
export function sharedWalls(a: Room, b: Room): Edge[] {
  const walls: Edge[] = []
  for (const pa of rectsOf(a))
    for (const pb of rectsOf(b)) {
      const sh = sharedEdge(pa, pb)
      if (sh && sh.hi - sh.lo >= MIN_SHARED) walls.push({ part: pa, ...sh })
    }
  return walls.sort((p, q) => q.hi - q.lo - (p.hi - p.lo))
}

/** Door on the given wall of the part at position `u` along the wall (the leaf opens into the room). */
export function doorAt(room: Rect, side: Side, u: number): Item {
  const id = uid('it')
  switch (side) {
    case 'back':
      return { id, kind: 'door', x: u, z: room.z + APERTURE_INSET, rot: 0 }
    case 'front':
      return { id, kind: 'door', x: u, z: room.z + room.d - APERTURE_INSET, rot: Math.PI }
    case 'left':
      return { id, kind: 'door', x: room.x + APERTURE_INSET, z: u, rot: Math.PI / 2 }
    case 'right':
      return { id, kind: 'door', x: room.x + room.w - APERTURE_INSET, z: u, rot: -Math.PI / 2 }
  }
}

/**
 * The hinge goes on the side near the corner, so the open leaf rests against the side wall (as in real homes).
 * The local x axis is (cos rot, -sin rot) in the world; hinge left = local -0.46, right = +0.46.
 */
function cornerHinge(d: Item, room: Rect, side: Side): 'left' | 'right' {
  const c = Math.cos(d.rot)
  const s = Math.sin(d.rot)
  const horizontal = side === 'back' || side === 'front'
  const toEnd = (lx: number) => {
    const px = d.x + lx * c
    const pz = d.z - lx * s
    return horizontal ? Math.min(px - room.x, room.x + room.w - px) : Math.min(pz - room.z, room.z + room.d - pz)
  }
  return toEnd(0.46) < toEnd(-0.46) ? 'right' : 'left'
}

/** A door at u along a wall two rooms share, when it is allowed there */
export function doorOn(level: Level, wall: Edge, u: number): Item | null {
  const d = doorAt(wall.part, wall.side, Math.round(u * 100) / 100)
  return checkItem(level, { kind: 'door', x: d.x, z: d.z, rot: d.rot }).ok ? { ...d, hinge: cornerHinge(d, wall.part, wall.side) } : null
}

/**
 * Looks for a free spot on the shared wall. Like in real homes it starts near a corner (alternating between both ends,
 * moving inward in 5 cm steps); it tries a door opening into the child room first, then the other way.
 */
function placeDoor(level: Level, child: Room, parent: Room): Item | null {
  const both = [
    [child, parent],
    [parent, child],
  ].map(([room, other]) => sharedWalls(room, other))
  // The longest wall both ways, then the next one
  for (const sh of both[0].flatMap((_, i) => [both[0][i], both[1][i]])) {
    const lo = sh.lo + STANDARD_DOOR_WALL_MIN / 2
    const hi = sh.hi - STANDARD_DOOR_WALL_MIN / 2
    if (hi < lo) continue
    for (let k = 0; lo + k * 0.05 <= hi - k * 0.05 + 1e-6; k++) {
      // Front/right end first: the templates mostly put furniture along the back and left walls.
      for (const u of [hi - k * 0.05, lo + k * 0.05]) {
        const d = doorOn(level, sh, u)
        if (d) return d
      }
    }
  }
  return null
}

/**
 * New interior doors connecting rooms that cannot reach each other (returned, not added to the plan). halls: rooms that
 * lead on to others whatever they are called (the automatic plan knows them).
 */
export function connectRooms(level: Level, halls: string[] = []): Item[] {
  const rank = (r: Room) => (halls.includes(r.id) ? 0 : rankOf(r))
  const rooms = level.rooms
  if (rooms.length < 2) return []
  const parent = new Map(rooms.map((r) => [r.id, r.id]))
  const find = (id: string): string => {
    const p = parent.get(id)!
    if (p === id) return id
    const root = find(p)
    parent.set(id, root)
    return root
  }
  const union = (a: string, b: string) => parent.set(find(a), find(b))

  const hub = [...rooms].sort((a, b) => rank(a) - rank(b) || b.w * b.d - a.w * a.d)[0]
  type Link = { a: Room; b: Room; len: number }
  const inside: Link[] = []
  const outward: Link[] = []
  const grounds: Link[] = []
  for (let i = 0; i < rooms.length; i++)
    for (let j = i + 1; j < rooms.length; j++) {
      const [sh] = sharedWalls(rooms[i], rooms[j])
      if (!sh) continue
      const out = Number(isOutdoor(rooms[i])) + Number(isOutdoor(rooms[j]))
      ;(out === 2 ? grounds : out ? outward : inside).push({ a: rooms[i], b: rooms[j], len: sh.hi - sh.lo })
    }

  const added: Item[] = []
  const failed = new Set<Link>()
  let work: Level = { ...level, items: [...level.items] }
  const grow = (edges: Link[], outdoors: boolean) => {
    // Existing doors already connect
    for (const it of level.items) {
      if (it.kind !== 'door') continue
      const { front, back } = doorSides(it, rooms)
      if (front && back && front.id !== back.id && (outdoors || (!isOutdoor(front) && !isOutdoor(back)))) union(front.id, back.id)
    }
    for (;;) {
      const hubRoot = find(hub.id)
      let best: { e: Link; par: Room; child: Room; score: number } | null = null
      for (const e of edges) {
        if (failed.has(e) || find(e.a.id) === find(e.b.id)) continue
        const aHub = find(e.a.id) === hubRoot
        const bHub = find(e.b.id) === hubRoot
        // Grow from the hub: the side connected to the hub becomes the "main room".
        const [par, child] = aHub ? [e.a, e.b] : bHub ? [e.b, e.a] : rank(e.a) <= rank(e.b) ? [e.a, e.b] : [e.b, e.a]
        const score = (aHub || bHub ? 0 : 100) + rank(par) * 10 + rank(child) * 0.5 - e.len * 0.1
        if (!best || score < best.score) best = { e, par, child, score }
      }
      if (!best) return
      const door = placeDoor(work, best.child, best.par)
      if (!door) {
        failed.add(best.e)
        continue
      }
      added.push(door)
      work = { ...work, items: [...work.items, door] }
      union(best.e.a.id, best.e.b.id)
    }
  }
  // Inside the house first: a front door and a door to the terrace do not make a way from the hall to the living room.
  // The grounds are one: between a terrace and a garden there is no wall.
  grow(inside, false)
  for (const g of grounds) union(g.a.id, g.b.id)
  grow(outward, true)
  return added
}
