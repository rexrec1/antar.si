// The app's icon, a small house in isometric view with its lights on, drawn from its measurements like everything else here.
// Writes public/favicon.svg, the PNG icons in public/ (home screen, browser), homescape/ (the app's page in Home Assistant:
// icon.png and logo.png) and custom_components/homescape/brand/ (the same for the integration), and the install buttons of the
// README. Run with: npm run icon
import { chromium } from 'playwright'
import { readFileSync, writeFileSync } from 'node:fs'

const COS = Math.cos(Math.PI / 6)

/** The house around (cx, cy), one of its sides s px long */
function house(cx, cy, s) {
  const at = ([x, y, z]) => `${(cx + (x - z) * COS * s).toFixed(1)} ${(cy + ((x + z - 1) / 2 - (y - 0.42)) * s).toFixed(1)}`
  const face = (points, fill) => `<path d="M${points.map(at).join('L')}z" fill="${fill}"/>`
  const wall = 0.62
  const ridge = 1.04
  const thick = 0.075
  const over = 0.1
  const eave = wall - (over * (ridge - wall)) / 0.5
  const [l, r, f, b] = [-over, 1 + over, 1 + over, -over]
  const pane = (from, to) => face([[1, 0.2, from], [1, 0.2, to], [1, 0.48, to], [1, 0.48, from]], 'url(#lamp)')
  return [
    face([[-0.1, 0, 1.1], [1.24, 0, 1.1], [1.24, 0, -0.1], [1, 0, -0.1]], '#1b2673').replace('/>', ' opacity=".28"/>'),
    // The gable with the door, the long side with two windows
    face([[0, 0, 1], [1, 0, 1], [1, wall, 1], [0.5, ridge - 0.02, 1], [0, wall, 1]], '#f7f8ff'),
    face([[1, 0, 1], [1, 0, 0], [1, wall, 0], [1, wall, 1]], '#cdd6ff'),
    face([[0.33, 0, 1], [0.67, 0, 1], [0.67, 0.5, 1], [0.33, 0.5, 1]], 'url(#lamp)'),
    pane(0.86, 0.58),
    pane(0.42, 0.14),
    // The roof: its two slopes, then their edges
    face([[l, eave + thick, f], [0.5, ridge + thick, f], [0.5, ridge + thick, b], [l, eave + thick, b]], '#3a49b8'),
    face([[r, eave + thick, f], [0.5, ridge + thick, f], [0.5, ridge + thick, b], [r, eave + thick, b]], '#232e86'),
    face([[l, eave, f], [0.5, ridge, f], [r, eave, f], [r, eave + thick, f], [0.5, ridge + thick, f], [l, eave + thick, f]], '#5a6cf0'),
    face([[r, eave, f], [r, eave, b], [r, eave + thick, b], [r, eave + thick, f]], '#18205f'),
  ].join('')
}

const defs =
  '<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6f8bff"/><stop offset="1" stop-color="#3548d6"/></linearGradient>' +
  '<linearGradient id="lamp" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe29a"/><stop offset="1" stop-color="#ffc247"/></linearGradient></defs>'
const svg = (w, h, box, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${box}">${defs}${body}</svg>\n`
const icon = (corner) => svg(32, 32, '512 512', `<rect width="512" height="512" rx="${corner}" fill="url(#sky)"/>${house(247, 262, 186)}`)
const logo = svg(
  500,
  200,
  '1250 500',
  `<rect width="1250" height="500" rx="110" fill="url(#sky)"/>${house(212, 258, 172)}` +
    '<text x="436" y="296" font-family="Plus Jakarta Sans Variable, sans-serif" font-size="126" font-weight="750" letter-spacing="-3" fill="#fff" xml:space="preserve">Moj dom <tspan fill="#ffd97a">3D</tspan></text>',
)
/**
 * A button of the README. GitHub shows it as an image: only fonts every device has. They are not equally wide, so the title
 * always gets the same room (px): in a wide one it would run into the arrow.
 */
const button = (title, room, hint) => `<svg xmlns="http://www.w3.org/2000/svg" width="460" height="88" viewBox="0 0 460 88" role="img" aria-label="${title}">
  <title>${title}</title>
  ${defs}
  <rect x="2" y="2" width="456" height="84" rx="42" fill="url(#sky)"/>
  ${house(54, 45, 35)}
  <g font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif" fill="#ffffff">
    <text x="104" y="41" font-size="23" font-weight="700" textLength="${room}" lengthAdjust="spacingAndGlyphs">${title}</text>
    <text x="104" y="64" font-size="14.5" fill-opacity="0.88">${hint}</text>
  </g>
  <!-- Lucide "arrow-right" -->
  <g transform="translate(413 32)" fill="none" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
    <path d="M5 12h14"/>
    <path d="m12 5 7 7-7 7"/>
  </g>
</svg>
`

writeFileSync('public/favicon.svg', icon(116))
writeFileSync('docs/media/button-marketplace.svg', button('Install from the Marketplace', 297, 'Every Home Assistant, also without apps'))
writeFileSync('docs/media/button-install.svg', button('Install as an app', 175, 'Home Assistant OS'))

const font = readFileSync('node_modules/@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2').toString('base64')
const browser = await chromium.launch({ channel: process.env.SHOT_CHANNEL ?? 'chrome' })
const page = await browser.newPage()
const png = async (source, width, height, file) => {
  await page.setViewportSize({ width, height })
  await page.setContent(
    `<style>@font-face{font-family:'Plus Jakarta Sans Variable';src:url(data:font/woff2;base64,${font});font-weight:200 800}body{margin:0}svg{display:block;width:${width}px;height:${height}px}</style>${source}`,
  )
  await page.evaluate(() => document.fonts.load('700 20px "Plus Jakarta Sans Variable"'))
  await page.screenshot({ path: file, omitBackground: true })
}
// Home screens round the corners themselves
for (const [size, file] of [[512, 'icon-512'], [192, 'icon-192'], [180, 'apple-touch-icon']]) await png(icon(0), size, size, `public/${file}.png`)
await png(icon(116), 128, 128, 'homescape/icon.png')
await png(logo, 500, 200, 'homescape/logo.png')
const brand = 'custom_components/homescape/brand'
for (const [times, name] of [[1, ''], [2, '@2x']]) {
  await png(icon(116), 256 * times, 256 * times, `${brand}/icon${name}.png`)
  await png(logo, 500 * times, 200 * times, `${brand}/logo${name}.png`)
}
await browser.close()
console.log('Icons written to public/, homescape/ and custom_components/homescape/brand/, the install buttons to docs/media/')
