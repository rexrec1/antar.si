import type { WasteKind, WasteRound } from './types'

/*
 * Days of waste collection the user entered in the app (Layout.waste): a round is one kind of waste, the day it is collected
 * first and how often it comes back. Single days can be left out of a round (a holiday), a single day is a round of its own.
 * Pure: read by model/waste.ts together with what Home Assistant knows, edited in ui/WasteDialog.tsx.
 */

/** How often a round comes: once, every so many weeks, or on the same weekday of every month ("the first Tuesday") */
export type Every = WasteRound['every']
export const EVERY: Every[] = [0, 1, 2, 3, 4, 'month']

export const dayKey = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
/** Midnight at the start of the day of a key; NaN for anything else */
export function keyDay(key: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)
  if (!m) return NaN
  const at = new Date(+m[1], +m[2] - 1, +m[3])
  // No "31 April"
  return at.getMonth() === +m[2] - 1 ? at.getTime() : NaN
}

/** Days between two midnights: whole ones, also over the change of the clocks */
const daysBetween = (a: number, b: number) => Math.round((b - a) / 86_400_000)
const lastOf = (d: Date) => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
/** Which of its weekday in the month a day is: 1 to 4, or the last one */
export const nthOf = (d: Date) => (d.getDate() + 7 > lastOf(d) && d.getDate() > 28 ? 5 : Math.ceil(d.getDate() / 7))

/** Whether a round collects on a day (midnight) */
export function comesOn(r: WasteRound, day: number) {
  const first = keyDay(r.from)
  if (!(day >= first) || r.skip?.includes(dayKey(day))) return false
  if (day === first) return true
  if (r.every === 'month') {
    const [a, b] = [new Date(first), new Date(day)]
    if (a.getDay() !== b.getDay()) return false
    // The fifth Tuesday is the last one of every month
    return nthOf(a) === 5 ? b.getDate() + 7 > lastOf(b) : Math.ceil(b.getDate() / 7) === nthOf(a)
  }
  return r.every > 0 && daysBetween(first, day) % (7 * r.every) === 0
}

/** The days of a round from one midnight to another, both included */
export function daysOf(r: WasteRound, from: number, to: number) {
  const out: number[] = []
  const first = keyDay(r.from)
  if (Number.isNaN(first)) return out
  const start = new Date(Math.max(first, from))
  for (let d = new Date(start.getFullYear(), start.getMonth(), start.getDate()); d.getTime() <= to; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) if (comesOn(r, d.getTime())) out.push(d.getTime())
  return out
}

/** The next day of a round from today on, within the next year */
export function nextOf(r: WasteRound, today: number) {
  const d = new Date(today)
  return daysOf(r, today, new Date(d.getFullYear() + 1, d.getMonth(), d.getDate()).getTime())[0] ?? null
}

/** The round that collects this kind on a day */
export const roundOn = (rounds: WasteRound[], kind: WasteKind, day: number) => rounds.find((r) => r.kind === kind && comesOn(r, day))

/** Single days of a whole year fit in */
const MOST = 400
/** What is long over goes: single days, and days left out of a round */
function tidy(rounds: WasteRound[], today: number): WasteRound[] {
  const t = new Date(today)
  const old = dayKey(new Date(t.getFullYear(), t.getMonth(), t.getDate() - 31).getTime())
  return rounds
    .filter((r) => r.every !== 0 || r.from >= old)
    .map(({ skip, ...r }) => {
      const left = skip?.filter((k) => k >= old)
      return left?.length ? { ...r, skip: left } : r
    })
    .slice(-MOST)
}

/** This kind is collected on a day from now on, so often */
export function withRound(rounds: WasteRound[], id: string, kind: WasteKind, day: number, every: Every, today: number) {
  const key = dayKey(day)
  // A single day that was left out of its round is simply back in it
  const back = every === 0 ? rounds.find((r) => r.kind === kind && r.skip?.includes(key)) : undefined
  if (back) return tidy(rounds.map((r) => (r === back ? { ...r, skip: r.skip!.filter((k) => k !== key) } : r)), today)
  return tidy([...rounds, { id, kind, from: key, every }], today)
}

/** Another rhythm for a round; it still collects on this day, and begins no earlier than it did */
export function withEvery(rounds: WasteRound[], id: string, day: number, every: Every, today: number) {
  return tidy(
    rounds.map((r) => {
      if (r.id !== id) return r
      const next: WasteRound = { ...r, every, from: dayKey(day) }
      const start = new Date(keyDay(r.from))
      if (every !== 0)
        for (let d = start; d.getTime() < day; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1))
          if (comesOn({ ...next, from: dayKey(d.getTime()), skip: undefined }, day)) {
            next.from = dayKey(d.getTime())
            break
          }
      return next
    }),
    today,
  )
}

/** What a round of something else is called ("Bulky waste") */
export const withName = (rounds: WasteRound[], id: string, name: string) =>
  rounds.map((r) => {
    if (r.id !== id) return r
    const { name: _, ...rest } = r
    return name.trim() ? { ...rest, name: name.trim().slice(0, 40) } : rest
  })

/** A round without one of its days, or (null) no round at all */
export function without(rounds: WasteRound[], id: string, day: number | null, today: number) {
  const r = rounds.find((x) => x.id === id)
  if (!r) return rounds
  if (day == null || r.every === 0) return tidy(rounds.filter((x) => x !== r), today)
  return tidy(rounds.map((x) => (x === r ? { ...r, skip: [...new Set([...(r.skip ?? []), dayKey(day)])].sort() } : x)), today)
}
