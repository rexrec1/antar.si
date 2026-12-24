import type { RoomUse } from './generate'
import { U_SIZE } from './stairs'
import type { Rect } from './types'

/*
 * Rooms of a whole house for the automatic plan (generate.ts), the way an architect would start: a front row and a back row
 * of rooms with a hall between them. The hall is a corridor along the house with an arm to the front, where the front door
 * is and, in a house with several floors, the staircase (at the same place on every floor). So every room has an outer wall
 * for its windows and a way to the hall. The living rooms are at the front right, where the usual view looks, with the
 * terrace before them and the garden in front; the garage is on the left, with a driveway and a walk to the front door.
 *
 * Coordinates: z = 0 is the front of the house (outdoors z > 0) and x = 0 the left edge of the hall's arm, on every floor;
 * everything on a grid of 25 cm. generate.ts centers the house and gives the rooms their names, floors and furniture.
 */

/** A room to be placed: what it is for and its natural size (m) */
export interface Wish {
  id: string
  use: RoomUse
  w: number
  d: number
}

export interface FloorWish {
  /** Indoor rooms without the halls and garages */
  rooms: Wish[]
  hall: string
  /** A room of its own for the arm with the front door; the hall is the corridor behind it then */
  entry?: string
  garages: Wish[]
  /** Terraces and balconies */
  decks: Wish[]
  gardens: Wish[]
  /** The yard in front of the garage (only laid out with a garage and something outdoors) */
  driveway?: string
}

export type Placed = Rect & { parts?: Rect[] }

export interface HousePlan {
  /** Every room by its id */
  rooms: Map<string, Placed>
  /** Neighbors that belong together (kitchen, dining and living room; the entry and its corridor): a wide passage joins them */
  joined: [string, string][]
  /** A terrace or balcony and the room it lies in front of */
  decks: [string, string][]
  /** A hall and the first of the day rooms beside it: the door between them is in the side wall, away from the kitchen's back wall */
  doors: [string, string][]
  /** Living rooms with the kitchen behind them: the wall beside the hall is the one for the television */
  aside: string[]
  /** Middle of the front door along the front wall */
  door: number
  /** The same on every floor with a floor above it; null in a house with one floor */
  stairs: { x: number; z: number; rot: number; variant: string } | null
}

const CORRIDOR = 1.5
const GARDEN_DEPTH = 6
/** The walk from the driveway to the front door */
const WALK = 1.5
/** A longer house than this does not fit the screen (nor a plot) */
const MAX_LENGTH = 27
const MAX_ROOMS = 13

/** How badly a room suits a row, 0 is best: front left, front right, back */
const SUITS: Partial<Record<RoomUse, [number, number, number]>> = {
  living: [1.5, 0, 3],
  kitchen: [1.5, 0, 3],
  dining: [1.5, 0, 3],
  entrance: [0, 1, 1],
  office: [0, 0.5, 0.2],
  laundry: [0, 1, 0.2],
  tech: [0, 1, 0.2],
  storage: [0, 1, 0.2],
  bathroom: [2, 2.5, 0],
  wc: [2, 2.5, 0],
}
const suits = (use: RoomUse) => SUITS[use] ?? [0.4, 0.6, 0]

/** Small ones are next to the front door and in the middle of the back row, large ones at the ends of the house */
const FAR: Partial<Record<RoomUse, number>> = { entrance: 0, wc: 0, storage: 1, bathroom: 1, laundry: 2, office: 3, tech: 4, kitchen: 5, dining: 6, kids: 7, bedroom: 8, living: 9 }
const far = (w: Wish) => FAR[w.use] ?? 5
const DAY: RoomUse[] = ['kitchen', 'dining', 'living']
const isDay = (w?: Wish) => Boolean(w && DAY.includes(w.use))

const ROWS = ['left', 'right', 'back'] as const
type Row = (typeof ROWS)[number]
type Lengths = Record<Row, number>
interface Split extends Record<Row, Wish[]> {
  /** Day rooms at the right end of the back row, right behind the living room: no corridor between them */
  behind: Wish[]
  cost: number
}

const natural = (row: Wish[]) => row.reduce((s, r) => s + r.w, 0)

/** Puts every room into a row: the split that suits the rooms best and costs least in lengths */
function spread(rooms: Wish[], rows: readonly Row[], cost: (len: Lengths) => number) {
  let least = Infinity
  let best: Row[] = []
  const now: Row[] = []
  const len: Lengths = { left: 0, right: 0, back: 0 }
  const visit = (i: number, sum: number) => {
    if (sum >= least) return
    if (i === rooms.length) {
      const all = sum + cost(len)
      if (all < least) [least, best] = [all, [...now]]
      return
    }
    ROWS.forEach((row, k) => {
      if (!rows.includes(row)) return
      now[i] = row
      len[row] += rooms[i].w
      visit(i + 1, sum + suits(rooms[i].use)[k])
      len[row] -= rooms[i].w
    })
  }
  visit(0, 0)
  const of = (row: Row) => rooms.filter((_, i) => best[i] === row).sort((a, b) => far(a) - far(b))
  return { left: of('left'), right: of('right'), back: of('back'), cost: least }
}

/** Back row: the largest at both ends, where there are windows on two sides */
function endsLarge(row: Wish[]) {
  const [start, end]: Wish[][] = [[], []]
  ;[...row].reverse().forEach((w, i) => (i % 2 ? end.unshift(w) : start.push(w)))
  return [...start, ...end]
}

/**
 * The rows of a floor. The day rooms (one living room, kitchen, dining room) are either side by side along the front, or
 * the living room is in front and the others right behind it: shorter, and usual in a house with several floors.
 */
function split(rooms: Wish[], arm: number, lengths: (front: { left: number; right: number }, back: number) => number): Split {
  const day = DAY.flatMap((use) => rooms.filter((r) => r.use === use).slice(0, 1))
  const rest = rooms.filter((r) => !day.includes(r))
  const wide = natural(day)
  const row = spread(rest, ROWS, (s) => lengths({ left: s.left, right: s.right + wide }, s.back))
  const inRow: Split = { ...row, back: endsLarge(row.back), right: [...row.right, ...day], behind: [] }
  const front = day.find((r) => r.use === 'living') ?? day.find((r) => r.use === 'dining')
  if (!front || day.length < 2) return inRow
  const behind = day.filter((r) => r !== front).reverse()
  // The back row before them has to be along the corridor, which ends at the living room
  const block = spread(rest, ['left', 'back'], (s) => lengths({ left: s.left, right: front.w }, s.back + natural(behind)) + Math.max(0, s.back - s.left - arm - 0.4) * 9)
  return block.cost + 0.3 < inRow.cost ? { ...block, back: block.back.reverse(), right: [front], behind } : inRow
}

const grid = (v: number) => Math.round(v * 4) / 4
const total = (list: number[]) => list.reduce((s, v) => s + v, 0)
const MOST = 1.35
const LEAST = 0.85

/** Widths that fill a length exactly when stretching (or squeezing a little) gets there, else about the natural ones */
function fill(rooms: Wish[], length: number, most = MOST): number[] {
  const sum = natural(rooms)
  if (!sum) return []
  const k = length / sum
  const exact = k >= LEAST && k <= most
  const widths = rooms.map((r) => grid(r.w * (exact ? k : k > most ? Math.min(most, 1.15) : LEAST)))
  if (exact) widths[widths.indexOf(Math.max(...widths))] += grid(length) - total(widths)
  return widths
}

/** The floors, the ground floor first; null when there are too many rooms for a house of two rows */
export function planHouse(floors: FloorWish[]): HousePlan | null {
  if (floors.some((f) => f.rooms.length > MAX_ROOMS)) return null
  const several = floors.length > 1
  const arm = several ? { w: 3.5, d: 4.25 } : { w: 2.5, d: 3.5 }
  const most = several ? 1.6 : MOST

  // Ground floor: front and back about as long, short altogether
  const free = (f: { left: number; right: number }, back: number) => {
    const front = f.left + arm.w + f.right
    return 0.25 * Math.abs(front - back) + 0.15 * Math.max(front, back) + 0.02 * Math.abs(f.left - f.right)
  }
  const longest = (s: Split) => Math.max(natural(s.left) + arm.w + natural(s.right), natural(s.back) + natural(s.behind))
  const first = split(floors[0].rooms, arm.w, free)
  const garages = natural(floors[0].garages)
  // Long enough to carry the floors above, as far as its rooms can be stretched
  const carry = Math.max(0, ...floors.slice(1).map((f) => longest(split(f.rooms, arm.w, free)) * LEAST - garages))
  const long = grid(Math.min(Math.max(longest(first), carry), longest(first) * MOST))
  if (long > MAX_LENGTH) return null

  const widthsOf = (s: Split, len: Lengths) => {
    const back = [...s.back, ...s.behind]
    let b = fill(back, len.back, most)
    // The rooms before the kitchen stay along the corridor
    if (s.behind.length && s.back.length) {
      const own = fill(s.back, Math.min(natural(s.back) * 1.15, len.left + arm.w))
      b = [...own, ...fill(s.behind, len.back - total(own), most)]
    }
    return { left: fill(s.left, len.left, most), right: fill(s.right, len.right, most), back: b }
  }
  // The front row of the ground floor as a whole, then each side of the arm
  const front = fill([...first.left, ...first.right], long - arm.w, most)
  const base: Lengths = { left: total(front.slice(0, first.left.length)), right: total(front.slice(first.left.length)), back: long }
  const splits = [first]
  const widths: Record<Row, number[]>[] = [{ ...widthsOf(first, base), left: front.slice(0, first.left.length), right: front.slice(first.left.length) }]

  // The other floors stay above the ground floor as far as they can; their left rooms may be above the garage
  const above = (len: number, room: number, gap: number) => (len > room / LEAST ? (len - room / LEAST) * 4 : len < room / MOST ? (room / MOST - len) * gap : 0)
  const over = (len: number) => garages > 0 && len > base.left / LEAST
  for (const f of floors.slice(1)) {
    const s = split(f.rooms, arm.w, (len, back) => {
      const left = over(len.left) ? 0.5 + above(len.left, base.left + garages, 0.1) : above(len.left, base.left, 0.1)
      const row = Math.max(base.back, over(len.left) ? len.left + arm.w + len.right : 0)
      return left + above(len.right, base.right, 0.4) + above(back, row, 0.2) + 0.02 * Math.abs(len.left + len.right - back)
    })
    splits.push(s)
    const w = widthsOf(s, { ...base, left: over(natural(s.left)) ? base.left + garages : base.left })
    const wide = total(w.left) + arm.w + total(w.right)
    widths.push(over(total(w.left)) && wide > base.back ? widthsOf(s, { left: total(w.left), right: total(w.right), back: wide }) : w)
  }

  const depth = (rows: (keyof Lengths | 'behind')[]) => Math.max(0, ...splits.flatMap((s) => rows.flatMap((r) => s[r].map((w) => w.d))))
  const frontD = grid(Math.max(arm.d, depth(['left', 'right'])))
  const backD = grid(depth(['back', 'behind']))

  const rooms = new Map<string, Placed>()
  const joined: [string, string][] = []
  const decks: [string, string][] = []
  const doors: [string, string][] = []
  const aside: string[] = []
  floors.forEach((f, n) => {
    const s = splits[n]
    const w = widths[n]
    const z = -frontD
    let left = 0
    s.left.forEach((r, i) => {
      left -= w.left[i]
      rooms.set(r.id, { x: left, z, w: w.left[i], d: frontD })
    })
    let right = arm.w
    // How far the corridor has to reach: to every room that is not entered from the one before it
    let reach = arm.w
    s.right.forEach((r, i) => {
      const chained = isDay(r) && isDay(s.right[i - 1])
      if (chained) joined.push([s.right[i - 1].id, r.id])
      else if (i) reach = Math.max(reach, right + CORRIDOR)
      // With the kitchen right behind it the living room takes the strip of the corridor
      rooms.set(r.id, { x: right, z: s.behind.length ? z - CORRIDOR : z, w: w.right[i], d: s.behind.length ? frontD + CORRIDOR : frontD })
      right += w.right[i]
    })
    const backX = -Math.max(base.left, over(-left) ? -left : 0)
    let back = backX
    ;[...s.back, ...s.behind].forEach((r, i) => {
      rooms.set(r.id, { x: back, z: z - CORRIDOR - backD, w: w.back[i], d: backD })
      back += w.back[i]
    })
    s.behind.forEach((r, i) => {
      if (i) joined.push([s.behind[i - 1].id, r.id])
      const at = rooms.get(r.id)!
      if (Math.min(at.x + at.w, right) - Math.max(at.x, arm.w) >= 1.5) joined.push([s.right[0].id, r.id])
    })
    if (s.behind.length) aside.push(s.right[0].id)
    else if (isDay(s.right[0])) doors.push([f.entry ?? f.hall, s.right[0].id])
    const armRect: Rect = { x: 0, z, w: arm.w, d: frontD }
    const x0 = Math.min(0, backX, left)
    const corridor: Rect | null = s.back.length || s.left.length > 1 || reach > arm.w ? { x: x0, z: z - CORRIDOR, w: (s.behind.length ? arm.w : Math.max(reach, back)) - x0, d: CORRIDOR } : null
    if (corridor && f.entry) {
      rooms.set(f.entry, armRect)
      rooms.set(f.hall, corridor)
      joined.push([f.entry, f.hall])
    } else {
      rooms.set(f.hall, { ...armRect, ...(corridor ? { parts: [corridor] } : {}) })
      // No corridor to be: the entry is a room at the end of the left row
      if (f.entry) {
        left -= 2.5
        rooms.set(f.entry, { x: left, z, w: 2.5, d: frontD })
      }
    }

    // Outdoors: x1 the right end of the house, the garage at the left end
    const x1 = Math.max(right, back)
    const garageD = grid(Math.max(frontD + (corridor ? CORRIDOR : 0), ...f.garages.map((g) => g.d)))
    let garage = Math.min(left, x0)
    for (const g of f.garages) {
      garage -= g.w
      rooms.set(g.id, { x: garage, z: -garageD, w: g.w, d: garageD })
    }
    // Terraces and balconies: before the living rooms from the right, then along the right side of the house
    let free = right
    let side = 0
    let deckD = 0
    let edge = x1
    for (const deck of f.decks) {
      const room = free - arm.w
      const last = s.back[s.back.length - 1]
      if (!s.right.length && last) {
        // Nothing in front on the right: beside the last room of the back row
        const at = rooms.get(last.id)!
        rooms.set(deck.id, { x: at.x + at.w, z: at.z, w: deck.d, d: Math.min(deck.w, at.d) })
        decks.push([deck.id, last.id])
        edge = Math.max(edge, at.x + at.w + deck.d)
      } else if (room >= 2.5) {
        const width = grid(Math.min(room, free === right ? Math.max(deck.w, w.right[w.right.length - 1]) : deck.w))
        free -= width
        deckD = Math.max(deckD, deck.d)
        rooms.set(deck.id, { x: free, z: 0, w: width, d: deck.d })
        const mid = free + width / 2
        const behind = s.right.find((r) => rooms.get(r.id)!.x <= mid && rooms.get(r.id)!.x + rooms.get(r.id)!.w > mid)
        // Before the outermost room that is all behind it, else before the one at its middle
        const outer = s.right[s.right.length - 1]
        const into = free + width === right && w.right[w.right.length - 1] <= width + 0.01 ? outer : behind
        if (into) decks.push([deck.id, into.id])
      } else {
        const d = Math.min(deck.w, frontD)
        rooms.set(deck.id, { x: x1, z: -side - d, w: deck.d, d })
        const into = s.right[s.right.length - 1]
        if (into && !side) decks.push([deck.id, into.id])
        edge = Math.max(edge, x1 + deck.d)
        side += d
      }
    }

    // The grounds: a garden along the front, a driveway before the garage with a walk to the front door
    const start = Math.min(left, x0)
    const yard = f.driveway && f.garages.length && (f.gardens.length || f.decks.length) ? f.driveway : null
    const walkTo = grid(several ? 1.5 : arm.w)
    const from = Math.max(deckD, yard ? WALK : 0)
    const end = from + GARDEN_DEPTH
    if (yard) rooms.set(yard, { x: garage, z: 0, w: start - garage, d: f.gardens.length ? end : Math.max(deckD, 5.5), parts: [{ x: start, z: 0, w: walkTo - start, d: WALK }] })
    f.gardens.forEach((g, i) => {
      if (i) {
        const share = grid((edge - garage) / (f.gardens.length - 1))
        rooms.set(g.id, { x: garage + (i - 1) * share, z: end, w: share, d: 5 })
        return
      }
      const parts: Rect[] = []
      const before = yard ? walkTo : start
      if (from && free - before >= 0.75) parts.push({ x: before, z: 0, w: free - before, d: from })
      if (yard && from > WALK) parts.push({ x: start, z: WALK, w: walkTo - start, d: from - WALK })
      if (from && edge - right >= 0.75) parts.push({ x: right, z: 0, w: edge - right, d: from })
      rooms.set(g.id, { x: start, z: from, w: edge - start, d: GARDEN_DEPTH, ...(parts.length ? { parts } : {}) })
    })
  })

  // Stairs: along the right wall of the arm, the half landing at the front wall, up and down from the corridor
  const stairs = several ? { x: arm.w - 0.07 - U_SIZE.len / 2, z: -0.07 - U_SIZE.len2 / 2, rot: Math.PI, variant: 'uRight' } : null
  return { rooms, joined, decks, doors, aside, door: stairs ? (0.05 + stairs.x - U_SIZE.len / 2) / 2 : arm.w / 2, stairs }
}
