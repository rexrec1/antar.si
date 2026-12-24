import type { Kind } from './humanFrame'

/*
 * What people look like: hair, clothes and colors as data (the shapes are sculpted from it in humanBody.ts, in a worker, so
 * nothing here may need three.js or the page). Modern everyday clothes: oversized knits, hoodies, open shirts, blazers and
 * bombers over a tee, straight or wide trousers, joggers, sneakers.
 */

export type HairStyle =
  // long and tied hair
  | 'waves' | 'long' | 'bob' | 'ponytail' | 'bun' | 'curls' | 'braids' | 'buns'
  // short hair
  | 'quiff' | 'crop' | 'part' | 'curly' | 'buzz' | 'swept' | 'curtains' | 'fluffy'

export type TopStyle = 'tee' | 'knit' | 'hoodie' | 'sweat' | 'roll'
export type OverStyle = 'shirt' | 'blazer' | 'bomber' | 'cardigan' | 'denim'
export type LegStyle = 'straight' | 'slim' | 'wide' | 'joggers' | 'skirt' | 'shorts'
export type ShoeStyle = 'sneaker' | 'runner' | 'high' | 'boot'

export interface Look {
  kind: Kind
  skin: string
  hair: string
  hairStyle: HairStyle
  eyes: string
  beard?: 'stubble' | 'short' | 'full'
  top: { style: TopStyle; color: string; /** Print, stripes, collar */ accent?: string; stripes?: boolean }
  /** Worn open over the top */
  over?: { style: OverStyle; color: string }
  legs: { style: LegStyle; color: string; denim?: boolean }
  shoes: { style: ShoeStyle; color: string; sole: string; accent: string }
  glasses?: string
  hat?: { style: 'cap' | 'beanie'; color: string }
  /** Headphones around the neck */
  phones?: string
  earrings?: string
  watch?: string
  /** Color of their blanket in bed */
  blanket: string
}

/** Skin from light to dark */
const SKIN = ['#f6d5bf', '#efc2a2', '#e2ab86', '#c98d68', '#a86e4c', '#7d4d34', '#5d3828']

const WOMEN: Look[] = [
  {
    kind: 'woman', skin: SKIN[1], hair: '#6b4229', hairStyle: 'waves', eyes: '#5a7a52',
    top: { style: 'knit', color: '#ece2d2' }, legs: { style: 'straight', color: '#7f9cc0', denim: true },
    shoes: { style: 'sneaker', color: '#f6f5f2', sole: '#ffffff', accent: '#d9a58c' }, earrings: '#e7c57a', blanket: '#d6e2f2',
  },
  {
    kind: 'woman', skin: SKIN[3], hair: '#2b1d17', hairStyle: 'ponytail', eyes: '#4a2f1f',
    top: { style: 'tee', color: '#f4f2ee' }, over: { style: 'blazer', color: '#5f7f78' }, legs: { style: 'wide', color: '#2f3440' },
    shoes: { style: 'sneaker', color: '#f3f1ec', sole: '#ffffff', accent: '#5f7f78' }, earrings: '#e7c57a', blanket: '#e6dcef',
  },
  {
    kind: 'woman', skin: SKIN[0], hair: '#e0bd7d', hairStyle: 'bob', eyes: '#5b86a8',
    top: { style: 'tee', color: '#fbfaf7', accent: '#30496b', stripes: true }, over: { style: 'denim', color: '#6c8fb8' }, legs: { style: 'slim', color: '#262a33' },
    shoes: { style: 'boot', color: '#7a4e34', sole: '#4a3022', accent: '#5a3826' }, blanket: '#f2dde2',
  },
  {
    kind: 'woman', skin: SKIN[5], hair: '#241a18', hairStyle: 'curls', eyes: '#3b2418',
    top: { style: 'roll', color: '#d9663f' }, legs: { style: 'wide', color: '#e6ddcc' },
    shoes: { style: 'sneaker', color: '#ffffff', sole: '#f1ede4', accent: '#d9663f' }, earrings: '#e7c57a', blanket: '#dcefe7',
  },
  {
    kind: 'woman', skin: SKIN[0], hair: '#b0532c', hairStyle: 'bun', eyes: '#4f8a6d',
    top: { style: 'sweat', color: '#8f86c4' }, legs: { style: 'joggers', color: '#c9c6cf' },
    shoes: { style: 'runner', color: '#f4f4f6', sole: '#ffffff', accent: '#8f86c4' }, blanket: '#e7def2',
  },
  {
    kind: 'woman', skin: SKIN[2], hair: '#4a2c1f', hairStyle: 'long', eyes: '#6b4a2f',
    top: { style: 'tee', color: '#f0ebe3' }, over: { style: 'cardigan', color: '#b56576' }, legs: { style: 'straight', color: '#51698c', denim: true },
    shoes: { style: 'sneaker', color: '#f5f1ea', sole: '#ffffff', accent: '#b56576' }, glasses: '#3a2a22', blanket: '#f0e4d6',
  },
]

const MEN: Look[] = [
  {
    kind: 'man', skin: SKIN[1], hair: '#8a4f2a', hairStyle: 'quiff', eyes: '#4d7a8c', beard: 'short',
    top: { style: 'tee', color: '#f5f3ef' }, over: { style: 'shirt', color: '#3f5f7d' }, legs: { style: 'slim', color: '#c2ab86' },
    shoes: { style: 'sneaker', color: '#f6f5f2', sole: '#ffffff', accent: '#3f5f7d' }, watch: '#2a2d33', blanket: '#d5e5ee',
  },
  {
    kind: 'man', skin: SKIN[4], hair: '#1d1714', hairStyle: 'curly', eyes: '#3b2418', beard: 'stubble',
    top: { style: 'hoodie', color: '#6f8f6a' }, legs: { style: 'straight', color: '#3c4a5e', denim: true },
    shoes: { style: 'runner', color: '#e9ebee', sole: '#ffffff', accent: '#6f8f6a' }, blanket: '#e5edd8',
  },
  {
    kind: 'man', skin: SKIN[0], hair: '#d8b06c', hairStyle: 'part', eyes: '#5b86a8',
    top: { style: 'knit', color: '#2f4a6b' }, legs: { style: 'straight', color: '#8a8f99' },
    shoes: { style: 'boot', color: '#7b5238', sole: '#4b3223', accent: '#5b3a27' }, glasses: '#2b2b30', blanket: '#dde7f0',
  },
  {
    kind: 'man', skin: SKIN[2], hair: '#231b18', hairStyle: 'crop', eyes: '#4a2f1f',
    top: { style: 'tee', color: '#2b2e36' }, over: { style: 'bomber', color: '#8c3f3c' }, legs: { style: 'slim', color: '#30343d', denim: true },
    shoes: { style: 'high', color: '#f3f2ee', sole: '#ffffff', accent: '#8c3f3c' }, blanket: '#efe0dc',
  },
  {
    kind: 'man', skin: SKIN[6], hair: '#171210', hairStyle: 'buzz', eyes: '#2f1d14', beard: 'full',
    top: { style: 'roll', color: '#e9e2d4' }, over: { style: 'blazer', color: '#6d5644' }, legs: { style: 'slim', color: '#2e3440' },
    shoes: { style: 'sneaker', color: '#f6f5f2', sole: '#ffffff', accent: '#6d5644' }, watch: '#c9a35c', blanket: '#e2e8dc',
  },
  {
    kind: 'man', skin: SKIN[1], hair: '#8d8983', hairStyle: 'swept', eyes: '#5e7d86', beard: 'full',
    top: { style: 'sweat', color: '#c98f4a' }, legs: { style: 'straight', color: '#46587a', denim: true },
    shoes: { style: 'sneaker', color: '#e8e4dc', sole: '#ffffff', accent: '#46587a' }, blanket: '#e9e4d6',
  },
]

const GIRLS: Look[] = [
  {
    kind: 'girl', skin: SKIN[1], hair: '#8c5a34', hairStyle: 'long', eyes: '#4f8f86',
    top: { style: 'hoodie', color: '#b9a5e0' }, legs: { style: 'wide', color: '#8fb0d6', denim: true },
    shoes: { style: 'high', color: '#ffffff', sole: '#ffffff', accent: '#e98fb0' }, blanket: '#e4dbf5',
  },
  {
    kind: 'girl', skin: SKIN[4], hair: '#261a16', hairStyle: 'buns', eyes: '#3b2418',
    top: { style: 'tee', color: '#f7c948', accent: '#e4572e' }, legs: { style: 'joggers', color: '#3d4250' },
    shoes: { style: 'runner', color: '#ffffff', sole: '#ffffff', accent: '#f7c948' }, phones: '#f1f1f4', blanket: '#fbeecb',
  },
  {
    kind: 'girl', skin: SKIN[0], hair: '#d9874a', hairStyle: 'braids', eyes: '#5b86a8',
    top: { style: 'tee', color: '#fdfcf9', accent: '#4f9d8f', stripes: true }, over: { style: 'denim', color: '#86a9cf' }, legs: { style: 'skirt', color: '#39465e' },
    shoes: { style: 'high', color: '#e4572e', sole: '#ffffff', accent: '#ffffff' }, blanket: '#dcefe9',
  },
  {
    kind: 'girl', skin: SKIN[2], hair: '#2c1f1b', hairStyle: 'bob', eyes: '#4a2f1f',
    top: { style: 'sweat', color: '#7fc3b0' }, legs: { style: 'wide', color: '#efe9dd' },
    shoes: { style: 'sneaker', color: '#ffffff', sole: '#ffffff', accent: '#7fc3b0' }, hat: { style: 'beanie', color: '#f08a6c' }, blanket: '#d9efe8',
  },
  {
    kind: 'girl', skin: SKIN[1], hair: '#e2c385', hairStyle: 'ponytail', eyes: '#5a7a9e',
    top: { style: 'knit', color: '#f29bb0' }, legs: { style: 'straight', color: '#5c7ba6', denim: true },
    shoes: { style: 'sneaker', color: '#ffffff', sole: '#ffffff', accent: '#f29bb0' }, blanket: '#fbe0e6',
  },
  {
    kind: 'girl', skin: SKIN[5], hair: '#1f1715', hairStyle: 'curls', eyes: '#2f1d14',
    top: { style: 'hoodie', color: '#f3f0e8' }, legs: { style: 'joggers', color: '#6f8fd0' },
    shoes: { style: 'high', color: '#6f8fd0', sole: '#ffffff', accent: '#ffffff' }, blanket: '#dfe6f7',
  },
]

const BOYS: Look[] = [
  {
    kind: 'boy', skin: SKIN[1], hair: '#5d3a24', hairStyle: 'curtains', eyes: '#5b8f7a',
    top: { style: 'hoodie', color: '#3f73b8' }, legs: { style: 'joggers', color: '#34383f' },
    shoes: { style: 'high', color: '#f7f7f7', sole: '#ffffff', accent: '#3f73b8' }, phones: '#22252b', blanket: '#d6e4f5',
  },
  {
    kind: 'boy', skin: SKIN[3], hair: '#241a16', hairStyle: 'fluffy', eyes: '#4a2f1f',
    top: { style: 'tee', color: '#f3f1ec', accent: '#e4572e' }, over: { style: 'shirt', color: '#d98a3d' }, legs: { style: 'wide', color: '#4c6690', denim: true },
    shoes: { style: 'sneaker', color: '#ffffff', sole: '#ffffff', accent: '#e4572e' }, blanket: '#f6e2cb',
  },
  {
    kind: 'boy', skin: SKIN[0], hair: '#e0b76c', hairStyle: 'fluffy', eyes: '#5b86a8',
    top: { style: 'sweat', color: '#58a18c' }, legs: { style: 'straight', color: '#c8b48e' },
    shoes: { style: 'runner', color: '#eef0f2', sole: '#ffffff', accent: '#58a18c' }, hat: { style: 'cap', color: '#2f3a4d' }, blanket: '#d9eee6',
  },
  {
    kind: 'boy', skin: SKIN[5], hair: '#1a1412', hairStyle: 'curly', eyes: '#2f1d14',
    top: { style: 'tee', color: '#2d3038', accent: '#f7c948' }, over: { style: 'bomber', color: '#4d5fae' }, legs: { style: 'joggers', color: '#9da2ab' },
    shoes: { style: 'high', color: '#ffffff', sole: '#ffffff', accent: '#f7c948' }, blanket: '#dde1f4',
  },
  {
    kind: 'boy', skin: SKIN[2], hair: '#9a4f28', hairStyle: 'crop', eyes: '#6b4a2f',
    top: { style: 'knit', color: '#d8a13c' }, legs: { style: 'straight', color: '#3f506b', denim: true },
    shoes: { style: 'sneaker', color: '#f6f5f2', sole: '#ffffff', accent: '#3f506b' }, glasses: '#4a3426', blanket: '#f4e6c8',
  },
  {
    kind: 'boy', skin: SKIN[1], hair: '#2a211d', hairStyle: 'curtains', eyes: '#4d7a8c',
    top: { style: 'hoodie', color: '#e4e1da' }, legs: { style: 'wide', color: '#6f7f63' },
    shoes: { style: 'runner', color: '#33363d', sole: '#f0f0f0', accent: '#e4e1da' }, blanket: '#e6ead9',
  },
]

/** Children (only on the playground of the street) */
export const KIDS: Look[] = [
  {
    kind: 'child', skin: SKIN[1], hair: '#b8652f', hairStyle: 'ponytail', eyes: '#4f7a4a',
    top: { style: 'tee', color: '#f2667a' }, legs: { style: 'shorts', color: '#4f74ad', denim: true },
    shoes: { style: 'sneaker', color: '#ffffff', sole: '#ffffff', accent: '#f2667a' }, blanket: '#fbe0e6',
  },
  {
    kind: 'child', skin: SKIN[4], hair: '#1c1512', hairStyle: 'curly', eyes: '#2f1d14',
    top: { style: 'hoodie', color: '#3fae8c' }, legs: { style: 'joggers', color: '#39404d' },
    shoes: { style: 'runner', color: '#f2f2f2', sole: '#ffffff', accent: '#e94f37' }, blanket: '#d9eee6',
  },
  {
    kind: 'child', skin: SKIN[0], hair: '#e3c484', hairStyle: 'buns', eyes: '#5b86a8',
    top: { style: 'sweat', color: '#f4cd4b' }, legs: { style: 'slim', color: '#7f62c4' },
    shoes: { style: 'high', color: '#ffffff', sole: '#ffffff', accent: '#7f62c4' }, blanket: '#e4dbf5',
  },
]

/** The household by default: two women and two men (model/residents.ts > residentsOf) */
export const LOOKS: Look[] = [WOMEN[0], WOMEN[1], MEN[0], MEN[1]]

/** Everyone there is, by kind (the characters lab, the street) */
export const ALL_LOOKS = { woman: WOMEN, man: MEN, girl: GIRLS, boy: BOYS, child: KIDS }

/** Passers-by in the street, grown up and teenagers: the looks a household wears last */
export const PASSERS: Look[] = [5, 4, 3].flatMap((k) => [WOMEN[k], MEN[k], GIRLS[k], BOYS[k]])
/** Who sits on the bench by the playground */
export const PARENT = WOMEN[2]

/** How a person of the household looks: a woman, a man, or a teenager */
export interface Person {
  gender: 'female' | 'male'
  age?: 'teen'
}
export const kindOf = (p: Person): 'woman' | 'man' | 'girl' | 'boy' => (p.age === 'teen' ? (p.gender === 'female' ? 'girl' : 'boy') : p.gender === 'female' ? 'woman' : 'man')

/**
 * Looks of the household (in order, everyone another one) followed by the looks of its guests, whom nobody of the household
 * resembles; `slots` in all. The objects stay the same ones: the shapes are kept by them (humanShape.ts).
 */
export function residentLooks(people: readonly Person[], slots: number): Look[] {
  const next = { woman: 0, man: 0, girl: 0, boy: 0 }
  const out = people.map((p) => {
    const kind = kindOf(p)
    return ALL_LOOKS[kind][next[kind]++ % 6]
  })
  // Guests are grown up: women's and men's looks nobody in the household wears, in turn
  const women = WOMEN.slice(next.woman)
  const men = MEN.slice(next.man)
  const spare: Look[] = []
  for (let k = 0; k < 6; k++) spare.push(...(k < men.length ? [men[k]] : []), ...(k < women.length ? [women[k]] : []))
  for (let k = 0; out.length < slots; k++) out.push(spare[k % Math.max(1, spare.length)] ?? LOOKS[k % LOOKS.length])
  return out
}
