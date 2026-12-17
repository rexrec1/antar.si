import { t } from '@/i18n'
import { isOutdoor, rectsOf, roomAt } from './geometry'
import { uid } from './ids'
import { buildPetGrid, gridRoom, nearestFree } from './pets'
import type { Gender, Item, ItemKind, Layout, Level, Resident } from './types'

/*
 * Who lives in the home (Layout.household): each person's name, gender (their look) and bed, and which bed each pet sleeps
 * in (Item.bed on the cat or dog). Pure helpers for the People panel (ui/HouseholdEditor.tsx), the people plan
 * (model/people.ts) and the pets (scene/Pets.tsx).
 */

/** At most this many people live in a home (scene/People.tsx draws this many plus guests) */
export const MAX_RESIDENTS = 6
/** At most this many pets per floor are animated (scene/Pets.tsx > MAX_PETS) */
export const MAX_PETS = 6

/**
 * Genders of the default household, in the order of the default looks (scene/humanModel.ts > LOOKS: bun, ponytail, spiky,
 * tousled), so a home without a household keeps the looks it always had.
 */
const DEFAULT_GENDERS: Gender[] = ['female', 'female', 'male', 'male', 'female', 'male']

/** Default name of person n (1-based) */
export const personName = (n: number) => t('Person {n}', { n })

/** A new person: the next default gender and name */
export function newResident(k: number, gender: Gender = DEFAULT_GENDERS[k % DEFAULT_GENDERS.length]): Resident {
  return { id: uid('res'), name: personName(k + 1), gender }
}

/** The people of the home: the household of the plan, else `count` people with the default genders and names */
export function residentsOf(layout: Pick<Layout, 'household'> | null | undefined, count: number): Resident[] {
  const people = layout?.household?.people
  if (people) return people.slice(0, MAX_RESIDENTS)
  return Array.from({ length: Math.max(1, Math.min(MAX_RESIDENTS, count)) }, (_, k) => ({ id: `default-${k}`, name: personName(k + 1), gender: DEFAULT_GENDERS[k] }))
}

/** A bed someone or something can sleep in, with where it is (for the choice lists) */
export interface BedChoice {
  item: Item
  level: Level
  /** Room name, or '' outside rooms */
  room: string
}

/** Item kinds a pet can be given as its bed: its own beds and a person's bed */
export const PET_BEDS: Record<'cat' | 'dog', ItemKind[]> = { cat: ['catBed', 'dogBed', 'bed'], dog: ['dogBed', 'dogHouse', 'bed'] }

/** Beds of the kinds, on every floor or on one floor, in plan order */
export function bedChoices(layout: Layout | null | undefined, kinds: ItemKind[], levelId?: string): BedChoice[] {
  const out: BedChoice[] = []
  for (const level of layout?.levels ?? []) {
    if (levelId && level.id !== levelId) continue
    for (const item of level.items) if (kinds.includes(item.kind)) out.push({ item, level, room: roomAt(level.rooms, item.x, item.z)?.name ?? '' })
  }
  return out
}

/** The level of an item (null when it is not in the plan) */
export const levelOfItem = (layout: Layout | null | undefined, id: string | undefined) => (id ? (layout?.levels.find((l) => l.items.some((i) => i.id === id)) ?? null) : null)

/** Pets (cats and dogs) on every floor, with their floor */
export function petsOf(layout: Layout | null | undefined): { item: Item; level: Level }[] {
  return (layout?.levels ?? []).flatMap((level) => level.items.filter((i) => i.kind === 'cat' || i.kind === 'dog').map((item) => ({ item, level })))
}

/**
 * Where a new pet of this species lives on the floor: in the room of one of its beds, else of a sofa (the living room),
 * else the first indoor room; on the nearest free point of its walking grid near the room's middle. null without rooms.
 */
export function petHome(level: Level, species: 'cat' | 'dog'): { x: number; z: number } | null {
  const indoor = level.rooms.filter((r) => !isOutdoor(r))
  if (!indoor.length) return null
  const roomWith = (kinds: ItemKind[]) => indoor.find((r) => level.items.some((i) => kinds.includes(i.kind) && roomAt([r], i.x, i.z)))
  const room = roomWith(PET_BEDS[species].filter((k) => k !== 'bed')) ?? roomWith(['sofa']) ?? indoor[0]
  const r = rectsOf(room).sort((a, b) => b.w * b.d - a.w * a.d)[0]
  const c = { x: r.x + r.w / 2, z: r.z + r.d / 2 }
  const g = buildPetGrid(level, species)
  const max = Math.max(r.w, r.d)
  return nearestFree(g, c.x, c.z, { room: gridRoom(g, c.x, c.z), max }) ?? nearestFree(g, c.x, c.z, { max }) ?? c
}
