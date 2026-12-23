import type { HaRegistry } from './types'

/*
 * What Home Assistant's lists (ha/registry.ts) tell about the names and ids of single entities. Learned together with the
 * registry, like the keys of words.ts, so that friendlyName and the recognition need nothing but the entity.
 */

let starts: Record<string, [from: string, to: string]> = {}
let areas: Record<string, number> = {}

/** Returns the entities whose names read differently from now on */
export function learnNames(registry: HaRegistry | null): string[] {
  const was = starts
  starts = registry?.entityNames ?? {}
  areas = registry?.idAreas ?? {}
  return [...new Set([...Object.keys(was), ...Object.keys(starts)])].filter((id) => was[id]?.join() !== starts[id]?.join())
}

/** The name with the device it belongs to: "Output 0 Power" of a relay in the kitchen is "Kitchen relay Output 0 Power" */
export function fullName(id: string, name: string) {
  const [from, to] = starts[id] ?? []
  if (!from || !name.startsWith(from)) return name
  return `${to} ${name.slice(from.length).trim()}`.trim() || name
}

/** The words of an id: without the domain, and without the area Home Assistant puts in front of it */
export const idName = (id: string) => id.slice(id.indexOf('.') + 1 + (areas[id] ?? 0))

/** Whether two entities belong to one device, and not to two parts of it (the lenses of a camera, the outputs of a relay) */
export function together(registry: HaRegistry | null | undefined, a: string, b: string) {
  const device = registry?.entityDevice?.[a]
  if (!device || device !== registry!.entityDevice![b]) return false
  const [x, y] = [registry!.entityPart?.[a], registry!.entityPart?.[b]]
  return !x || !y || x === y
}
