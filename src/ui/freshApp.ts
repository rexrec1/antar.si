import { useHa } from '@/ha/store'
import { t } from '@/i18n'
import { isWall, useTablet } from './tablet'

/*
 * After an update of the app on the server its open pages stay old, and nobody reloads a tablet on the wall by hand. Every
 * hour the address of the main script in the page is read again (it carries a hash of the content, so every build has its
 * own); when it changed, a wall tablet loads the new app while nobody uses it (ui/idle.ts), other devices are told once.
 */

const HOUR = 3_600_000
/** The script this page was reloaded for (session storage): an old page from a cache must not reload again and again */
const TRIED = 'homescape-reloaded-for'

let fresh: string | null = null
let told = false

const scriptOf = (html: string) => /<script[^>]*\stype="module"[^>]*\ssrc="([^"]+)"/.exec(html)?.[1] ?? null

/** Whether a newer app waits on the server */
export const freshWaits = () => fresh !== null

/** Loads the newer app; the plan and all settings are in the browser's storage */
export function loadFresh() {
  if (!fresh) return
  sessionStorage.setItem(TRIED, fresh)
  location.reload()
}

async function look(mine: string) {
  try {
    const page = await fetch(location.href.split(/[?#]/)[0], { cache: 'no-store' })
    const theirs = page.ok ? scriptOf(await page.text()) : null
    if (!theirs || theirs === mine || sessionStorage.getItem(TRIED) === theirs) return
    fresh = theirs
    if (told || isWall(useTablet.getState())) return
    told = true
    useHa.setState({ notice: t('Moj dom 3D was updated. Reload the page to use the new version.') })
  } catch {
    // Offline, or the page is not served by itself: the next hour
  }
}

/** Starts looking; returns the function that ends it (App). In development Vite replaces modules by itself. */
export function startFresh() {
  const mine = import.meta.env.PROD ? document.querySelector('script[type="module"][src]')?.getAttribute('src') : null
  if (!mine) return () => {}
  const timer = setInterval(() => void look(mine), HOUR)
  return () => clearInterval(timer)
}
