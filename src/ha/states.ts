import type { Entities, HassEntity } from './types'

/*
 * A large home has well over a thousand entities and sends several changes a second, and a tablet on the wall has little time
 * for each. So nothing goes through all of them on its own:
 * - the states are sorted by domain and class once (ofDomain, ofClass), and such a list stays the same object while nothing in
 *   it changes; the same goes for what is bound in the plan (model/bindings.ts > boundStates);
 * - what is worked out from them is worked out again only when one of these lists changed, once for everybody who asks (keep).
 * Asked for in a selector of useHa, a component is then drawn again only when what it shows may have changed.
 */

type Lists = Map<string, HassEntity[]>

const NONE: HassEntity[] = []
const sorted = new WeakMap<Entities, { count: number; lists: Lists }>()
/** The lists of the states that came last: those in which nothing changed go on */
let newest: Lists = new Map()

/** Whether two lists hold the same things */
export const sameList = (a: readonly unknown[], b: readonly unknown[]) => a === b || (a.length === b.length && a.every((x, i) => x === b[i]))
/** Whether two records say the same */
export const sameRecord = (a: object, b: object) => sameList(Object.keys(a), Object.keys(b)) && sameList(Object.values(a), Object.values(b))
/** Whether two lists of records say the same */
export const sameRecords = (a: readonly object[], b: readonly object[]) => a.length === b.length && a.every((x, i) => sameRecord(x, b[i]))

function sort(entities: Entities) {
  const had = sorted.get(entities)
  if (had) return had
  const lists: Lists = new Map()
  const put = (key: string, e: HassEntity) => {
    const list = lists.get(key)
    if (list) list.push(e)
    else lists.set(key, [e])
  }
  let count = 0
  for (const id in entities) {
    const e = entities[id]
    const domain = id.slice(0, id.indexOf('.'))
    count += 1
    put(domain, e)
    const { device_class: kind, unit_of_measurement: unit } = e.attributes
    if (typeof kind === 'string') put(`${domain}/${kind}`, e)
    // A power sensor that only its unit tells
    if (kind !== 'power' && domain === 'sensor' && (unit === 'W' || unit === 'kW')) put('sensor/power', e)
  }
  for (const [key, list] of lists) {
    const before = newest.get(key)
    if (before && sameList(before, list)) lists.set(key, before)
  }
  newest = lists
  const all = { count, lists }
  sorted.set(entities, all)
  return all
}

/** How many entities there are */
export const countOf = (entities: Entities) => sort(entities).count
/** The entities of a domain, in the order of Home Assistant */
export const ofDomain = (entities: Entities, domain: string): HassEntity[] => sort(entities).lists.get(domain) ?? NONE
/** The entities of a domain with a device class: "sensor", "temperature" */
export const ofClass = (entities: Entities, domain: string, deviceClass: string): HassEntity[] => sort(entities).lists.get(`${domain}/${deviceClass}`) ?? NONE

/**
 * Remembers what was worked out until something it reads changes. parts: the lists above and whatever else `work` looks at.
 * When the new answer says the same as the last one (same), the last one stays, and nothing that shows it is drawn again.
 */
export function keep<A extends unknown[], R>(parts: (...args: A) => readonly unknown[], work: (...args: A) => R, same?: (a: R, b: R) => boolean): (...args: A) => R {
  // A few of them: two places may ask about different floors
  let known: { parts: readonly unknown[]; answer: R }[] = []
  return (...args) => {
    const now = parts(...args)
    const hit = known.find((k) => sameList(k.parts, now))
    if (hit) return hit.answer
    let answer = work(...args)
    const twin = same && known.find((k) => same(k.answer, answer))
    if (twin) answer = twin.answer
    known = [{ parts: now, answer }, ...known.slice(0, 7)]
    return answer
  }
}
