import type { Finish } from './surface'

/** 3D colors. UI tokens live in index.css; the mapping between them is in DESIGN.md. */
export const C = {
  sky: '#e6e8ea',
  skyNight: '#11141a',
  ground: '#d6d9dd',
  groundNight: '#47474a',
  wall: '#f2efe9',
  wallTop: '#5b5e66',
  wallTopNight: '#2b303c',
  woodFloor: '#cfa77a',
  tile: '#e6e3dd',
  concrete: '#c4c2be',

  // Moj dom 3D's own blue: selection, guides and handles, never furniture
  brand: '#3f56e0',
  brandDark: '#2f42b8',
  brandLight: '#8f9ef0',
  brandPale: '#dfe4ff',

  white: '#f7f5f1',
  offWhite: '#ece9e3',
  ink: '#24262b',
  inkSoft: '#4a4d54',
  steel: '#c4c6c9',
  screenOff: '#121418',

  // Fabrics
  sofa: '#636c78',
  sofaSeat: '#747e8b',
  linen: '#e3dccf',
  bedding: '#93a3ae',
  throw: '#c4b096',
  leather: '#a9693f',
  // Cabinet fronts and doors
  front: '#e2dcd2',
  sage: '#93a195',
  oak: '#c99f6e',
  walnut: '#7d583d',
  entry: '#3b4148',
  worktop: '#efece7',

  sun: '#dda63f',
  sunPale: '#f6deb0',
  kraft: '#c79a68',
  kraftDark: '#8a6243',
  coral: '#d4775f',
  terracotta: '#c4704f',
  mint: '#a3bdaa',
  leaf: '#6a9c62',
  leafDark: '#43764c',
  glass: '#d3e4ea',

  ok: '#2fbf71',
  warn: '#f0a63a',
  alarm: '#e2564b',
  cool: '#7cc7ff',
  heat: '#ffa36b',
} as const

/** Color of a street lamp that lights up by itself at night: warm white LED (kit/street.tsx, roomLights.ts) */
export const STREET_LAMP_AUTO = '#ffdcae'

export const BOOK_COLORS = ['#41506b', C.coral, C.sun, C.sage, '#d8cfc0', C.walnut, C.terracotta, C.leafDark, '#2f3338', '#b9a88e']

type Look = { roughness?: number; metalness?: number; finish?: Finish }
const WOOD: Look = { roughness: 0.58, finish: 'wood' }
const FABRIC: Look = { roughness: 0.96, finish: 'fabric' }

/**
 * What a color is made of when the model does not say (primitives.tsx > mat): the woods get grain, fabrics their weave
 * and soft edge, steel its shine. Also the colors offered in the item cards (model/catalog.ts).
 */
export const LOOK_OF: Record<string, Look> = {
  [C.kraft]: WOOD,
  [C.kraftDark]: WOOD,
  [C.oak]: WOOD,
  [C.walnut]: WOOD,
  '#dcb98c': WOOD,
  '#8a5a3b': WOOD,
  '#ecdcc4': WOOD,
  '#c9a27a': WOOD,
  '#7a5236': WOOD,
  [C.sofa]: FABRIC,
  [C.sofaSeat]: FABRIC,
  [C.linen]: FABRIC,
  [C.bedding]: FABRIC,
  [C.throw]: FABRIC,
  // The other fabrics of the cards (catalog.ts > FABRIC_COLORS)
  '#ece5d8': FABRIC,
  '#9aa695': FABRIC,
  '#b8654a': FABRIC,
  '#c9993f': FABRIC,
  '#2f3f5c': FABRIC,
  '#3a3d43': FABRIC,
  [C.leather]: { roughness: 0.5 },
  '#2f3136': { roughness: 0.45 },
  [C.steel]: { roughness: 0.32, metalness: 0.85 },
  [C.ink]: { roughness: 0.45 },
  [C.inkSoft]: { roughness: 0.5 },
  [C.screenOff]: { roughness: 0.12 },
  [C.white]: { roughness: 0.55 },
  [C.front]: { roughness: 0.6 },
  [C.sage]: { roughness: 0.62 },
  [C.entry]: { roughness: 0.5 },
  [C.worktop]: { roughness: 0.28, finish: 'stone' },
  // Worktops of a kitchen (model/catalog.ts > WORKTOP_COLORS): marble, gray and black stone, concrete, steel
  '#f1f0ed': { roughness: 0.16, finish: 'marble' },
  '#a5a49f': { roughness: 0.34, finish: 'stone' },
  '#2a2c30': { roughness: 0.2, finish: 'stone' },
  '#b6b2ab': { roughness: 0.66, finish: 'stone' },
  '#b9bdc2': { roughness: 0.34, metalness: 0.5 },
  // Lacquered fronts (KITCHEN_COLORS)
  '#efe7d9': { roughness: 0.6 },
  '#a2968a': { roughness: 0.6 },
  '#3f5747': { roughness: 0.58 },
  '#30405a': { roughness: 0.56 },
  [C.wall]: { roughness: 0.92, finish: 'wall' },
  // Lamp bodies and fittings: powder coated black, brass, copper, nickel
  '#26282c': { roughness: 0.42, metalness: 0.2 },
  '#b59a56': { roughness: 0.3, metalness: 0.45 },
  '#b87333': { roughness: 0.3, metalness: 0.45 },
  '#b8bcc8': { roughness: 0.28, metalness: 0.45 },
}

/** Colors stored in plans and offered in the cards that are drawn in a neutral, modern shade: "Black" was a dark navy */
export const SHADE: Record<string, string> = {
  '#ffffff': C.white,
  '#1f2440': C.ink,
  '#3a3f5c': C.inkSoft,
  '#c3c8dc': '#b9bbbf',
  // The two woods most items come in, a little richer than the swatches
  '#dcb98c': C.oak,
  '#8a5a3b': C.walnut,
}

const drawn = new Map<string, string>()
/**
 * The color a surface of this color is drawn in: SHADE, and the bluish grays most small parts were drawn in as neutral
 * ones with a hint of blue left, so plastics, metals and dark parts go with every room.
 */
export function shadeOf(hex: string) {
  let out = drawn.get(hex)
  if (out) return out
  out = SHADE[hex] ?? hex
  if (/^#[0-9a-f]{6}$/i.test(out)) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(out!.slice(i, i + 2), 16))
    const max = Math.max(r, g, b)
    const chroma = max - Math.min(r, g, b)
    const hue = b === max && chroma ? 60 * (4 + (r - g) / chroma) : 0
    if (hue >= 205 && hue <= 272 && chroma < 44) {
      const gray = 0.3 * r + 0.55 * g + 0.15 * b
      out = `#${[r, g, b].map((x) => Math.round(gray + (x - gray) * 0.3).toString(16).padStart(2, '0')).join('')}`
    }
  }
  // A lamp that runs through all colors brings a new one every second
  if (drawn.size > 4000) drawn.clear()
  drawn.set(hex, out)
  return out
}

/** What a color is made of, when it says so (LOOK_OF): wood, stone... */
export const finishOf = (hex: string) => (LOOK_OF[shadeOf(hex)] ?? LOOK_OF[hex])?.finish
