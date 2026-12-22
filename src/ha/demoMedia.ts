import { t } from '@/i18n'
import { MY_MEDIA, MY_MEDIA_NAME } from './media'

/*
 * Something to look at and to listen to in the demo: a small library for the players and a few "photos" for the frame on
 * the wall (painted landscapes, drawn here as SVG). Nothing is played; the player only says so.
 */

const svg = (w: number, h: number, body: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`)}`

/** A cover from two colors: rings, a wave or a sun, by its number */
function cover(n: number, a: string, b: string) {
  const forms = [
    [90, 66, 42, 18].map((r) => `<circle cx="100" cy="100" r="${r}" fill="none" stroke="#fff" stroke-opacity=".${95 - r}" stroke-width="7"/>`).join(''),
    [60, 95, 130].map((y, i) => `<path d="M0 ${y} C40 ${y - 45} 70 ${y + 45} 110 ${y} S180 ${y - 45} 200 ${y} V200 H0Z" fill="#fff" fill-opacity="${0.14 + i * 0.07}"/>`).join(''),
    '<circle cx="100" cy="92" r="46" fill="#fff" fill-opacity=".85"/><path d="M0 128h200M0 146h200M0 164h200M0 182h200" stroke="#fff" stroke-opacity=".5" stroke-width="6"/>',
    '<path d="M100 28l62 108H38z" fill="#fff" fill-opacity=".8"/><path d="M100 78l40 70H60z" fill="#000" fill-opacity=".18"/>',
  ]
  return svg(200, 200, `<defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="200" height="200" fill="url(#g)"/>${forms[n % forms.length]}`)
}

const STATIONS = ['Radio Aurora', 'Nova Jazz', 'Rock Harbor', 'Classic Garden', 'Sunset Lounge', 'Dance Loft']
const PLAYLISTS: [string, string, string][] = [
  ['Sunday Morning', '#f7a34b', '#e0567a'],
  ['Cooking Together', '#1fa38a', '#0c5f8f'],
  ['Deep Focus', '#3b4cca', '#141a4a'],
  ['Dinner with Friends', '#b5455c', '#4a1942'],
  ['Garden Party', '#6cae3e', '#1d6b57'],
  ['Good Night', '#54479c', '#16193b'],
]

type Raw = { title: string; media_class: string; media_content_type: string; media_content_id: string; can_play: boolean; can_expand: boolean; thumbnail: string | null; children?: Raw[] }
const entry = (id: string, title: string, media_class: string, more: Partial<Raw> = {}): Raw => ({ title, media_class, media_content_type: media_class, media_content_id: id, can_play: true, can_expand: false, thumbnail: null, ...more })
const stations = () => STATIONS.map((name, i) => entry(`demo:radio/${i}`, name, 'channel'))
const playlists = () => PLAYLISTS.map(([name, a, b], i) => entry(`demo:playlist/${i}`, name, 'playlist', { thumbnail: cover(i, a, b) }))

/** A page of the players' library; undefined: there is no such place */
export function demoLibrary(id: string | undefined): Raw | undefined {
  const folder = (at: string, title: string, children?: Raw[]) => entry(at, title, 'directory', { can_play: false, can_expand: true, ...(children ? { children } : {}) })
  if (!id) return folder('', t('Media'), [folder('demo:radio', t('Radio stations')), folder('demo:playlist', t('Playlists'))])
  if (id === 'demo:radio') return folder(id, t('Radio stations'), stations())
  if (id === 'demo:playlist') return folder(id, t('Playlists'), playlists())
  return undefined
}
export const demoTitle = (id: string) => [...stations(), ...playlists()].find((e) => e.media_content_id === id)
/** The one before or after it in its list; the first one when nothing of the library is playing */
export function demoNeighbor(title: unknown, step: number): Raw {
  const list = STATIONS.includes(String(title)) ? stations() : playlists()
  const at = list.findIndex((e) => e.title === title)
  return list[(Math.max(at, step > 0 ? -1 : 0) + step + list.length) % list.length]
}

/* ---------- photos ---------- */

/** Sky from top to horizon, sun or moon (color, place), far to near hills, forest on the nearest one */
const VIEWS: { sky: string[]; orb: [string, number, number, number]; hills: string[]; water?: boolean; stars?: boolean }[] = [
  { sky: ['#2f5f9e', '#8fb7d9', '#ffe0b5'], orb: ['#fff3d2', 1130, 520, 44], hills: ['#a9bccb', '#7f9db0', '#4f7480', '#24444a', '#10262a'] },
  { sky: ['#3a2a63', '#b8557a', '#ffb163'], orb: ['#ffe1a8', 620, 560, 62], hills: ['#a45c7c', '#733f6c', '#4a2d5b', '#2b1c40', '#150e24'], water: true },
  { sky: ['#2b86d1', '#7cc1ec', '#e2f3f7'], orb: ['#ffffff', 1260, 190, 40], hills: ['#b2cfd6', '#8fb9a4', '#5f9a62', '#3d7a40', '#1f4d29'] },
  { sky: ['#070b1f', '#15224a', '#3b4f82'], orb: ['#f4f1de', 380, 220, 46], hills: ['#2c3c69', '#202c52', '#151e3c', '#0c1328', '#060a17'], stars: true, water: true },
  { sky: ['#c65b2e', '#f0a25a', '#ffe3a9'], orb: ['#fff5cf', 960, 430, 54], hills: ['#d99a5b', '#b86f37', '#8a4a25', '#5a2c18', '#2f170d'] },
]
const W = 1600
const H = 1000

function view(n: number): string {
  const v = VIEWS[n % VIEWS.length]
  // Repeatable: the same view on every look
  let seed = 97 * (n + 1)
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const ridge = (base: number, high: number) => {
    const waves = Array.from({ length: 4 }, (_, i) => [high / (i + 1), (0.7 + random() * 0.8) * (i + 1), random() * 6.3])
    return (x: number) => base - waves.reduce((sum, [a, f, p]) => sum + a * Math.sin((x / W) * Math.PI * 2 * f + p), 0) * 0.5
  }
  const hills = v.hills.map((color, i) => {
    const near = i === v.hills.length - 1
    const y = ridge(560 + i * 88, 150 - i * 22)
    let d = `M0 ${H}`
    for (let x = 0; x <= W; x += near ? 14 : 40) {
      // A forest stands on the nearest ridge
      const tree = near ? 26 + random() * 46 : 0
      d += near ? `L${x} ${(y(x) + 12).toFixed(0)}L${x + 7} ${(y(x) - tree).toFixed(0)}` : `L${x} ${y(x).toFixed(0)}`
    }
    return `<path d="${d}L${W} ${H}Z" fill="${color}"/>`
  })
  const [orb, ox, oy, or] = v.orb
  const stars = v.stars ? Array.from({ length: 90 }, () => `<circle cx="${(random() * W).toFixed(0)}" cy="${(random() * 520).toFixed(0)}" r="${(0.8 + random() * 1.8).toFixed(1)}" fill="#fff" fill-opacity="${(0.35 + random() * 0.6).toFixed(2)}"/>`).join('') : ''
  // A lake between the hills mirrors the light
  const lake = v.water
    ? `<rect y="745" width="${W}" height="255" fill="url(#s)" opacity=".8" transform="matrix(1 0 0 -1 0 1745)"/>${Array.from({ length: 13 }, (_, i) => `<rect x="${(ox - 90 + random() * 60).toFixed(0)}" y="${756 + i * 11}" width="${(60 + random() * 90).toFixed(0)}" height="4" rx="2" fill="${orb}" fill-opacity=".5"/>`).join('')}`
    : ''
  const stops = v.sky.map((c, i) => `<stop offset="${i / (v.sky.length - 1)}" stop-color="${c}"/>`).join('')
  return svg(
    W,
    H,
    `<defs><linearGradient id="s" x2="0" y2="1">${stops}</linearGradient><radialGradient id="o"><stop stop-color="${orb}" stop-opacity=".75"/><stop offset="1" stop-color="${orb}" stop-opacity="0"/></radialGradient></defs><rect width="${W}" height="${H}" fill="url(#s)"/>${stars}<circle cx="${ox}" cy="${oy}" r="${or * 6}" fill="url(#o)"/><circle cx="${ox}" cy="${oy}" r="${or}" fill="${orb}"/>${hills.slice(0, 3).join('')}${lake}${hills.slice(3).join('')}`,
  )
}

const PHOTO = 'media-source://media_source/local/'
/** The media folders of the demo: a few photos and an album */
export function demoFolder(id: string): Raw | undefined {
  const photo = (i: number) => entry(`${PHOTO}${i}.svg`, `IMG_${2041 + i * 7}`, 'image', { media_content_type: 'image/svg+xml' })
  const folder = (at: string, title: string, children?: Raw[]) => entry(at, title, 'directory', { media_content_type: '', can_play: false, can_expand: true, ...(children ? { children } : {}) })
  const album = folder(`${PHOTO}trip`, t('Trip to the mountains'))
  if (!id) return folder('', 'Home Assistant', [folder(MY_MEDIA, MY_MEDIA_NAME)])
  if (id === MY_MEDIA) return folder(id, MY_MEDIA_NAME, [album, photo(1), photo(3)])
  if (id === album.media_content_id) return { ...album, children: [photo(0), photo(2), photo(4)] }
  return undefined
}
export function demoPhoto(id: string): string | undefined {
  const n = new RegExp(`^${PHOTO}(\\d)\\.svg$`).exec(id)
  return n ? view(Number(n[1])) : undefined
}
