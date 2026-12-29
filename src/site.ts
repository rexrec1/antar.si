/*
 * Where the app comes from and how to get it. The public demo site (GitHub Pages, .github/workflows/pages.yml) is the same
 * app built with `npm run build:site` (vite --mode site): the sample home opens on every visit, an intro card explains
 * Moj dom 3D (ui/SiteIntro.tsx), and the top bar offers the installation instead of the connection dialog: a public page
 * cannot reach a Home Assistant on someone's home network. In every other build SITE is false and these parts are left out.
 */
export const SITE = import.meta.env.MODE === 'site'

export const REPO_URL = 'https://github.com/rexrec1/antar.si'

/** Where GitHub Pages publishes the ready-made files of every release, and version.json with the number of the newest one */
export const PACKAGES_URL = 'https://rexrec1.github.io/antar.si/app'

/** The project this one is based on, named in the settings next to the source code */
export const ORIGIN = { name: 'Homescape', author: 'Murat Öztürk' }

/**
 * The id of the app in everybody's Home Assistant: the first 8 characters of the SHA-1 of REPO_URL (in lower case), then
 * the slug in homescape/config.yaml. `npm run release:check` makes sure that it fits.
 */
export const HA_APP = '4a200cee_homescape'

/*
 * One press to install it, in two ways: My Home Assistant opens the visitor's own Home Assistant on the page with the install
 * button, and offers to add this repository first when it is not there yet.
 */

const [owner, repository] = REPO_URL.split('/').slice(-2)

/**
 * The way that works everywhere, also on a tablet that runs Home Assistant itself: the integration in custom_components/homescape,
 * from the Marketplace of Home Assistant (since 2026.11, before that HACS; both answer to this link)
 */
export const MARKETPLACE_URL = `https://my.home-assistant.io/redirect/hacs_repository/?owner=${owner}&repository=${repository}&category=integration`

/** As an app (homescape/), which only Home Assistant OS has */
export const INSTALL_URL = `https://my.home-assistant.io/redirect/supervisor_addon/?addon=${HA_APP}&repository_url=${encodeURIComponent(REPO_URL)}`

/** The promo video that lies beside the demo page (vite.config.ts > siteMeta): with Slovenian captions, else with English ones */
export const promoVideo = (lang: string) => (lang === 'sl' ? './promo-sl.mp4' : './promo.mp4')
