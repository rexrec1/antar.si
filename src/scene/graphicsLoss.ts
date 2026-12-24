/*
 * Android takes the graphics memory away from a page now and then: the tablet slept, another app needed it, the driver
 * started again. The browser gives it back after a moment, but what was computed there once is gone (reflections, shadows),
 * and a picture that is only drawn when something changes would stay empty. So the scene is built again as soon as it is
 * back (Scene.tsx). When it does not come back the page is loaded again: on a wall nobody does that by hand, and the plan
 * is saved with every change.
 */

/** Without graphics for so long while somebody looks (ms) */
const PATIENCE = 20_000
/** A page that was loaded again for this a moment ago is left alone (ms) */
const PAUSE = 5 * 60_000
const KEY = 'homescape-graphics-reload'

/** For pictures that are drawn once and kept (signs, labels, road markings): in the memory of the page, which nobody takes away */
export const KEPT: CanvasRenderingContext2DSettings = { willReadFrequently: true }

/** Loads the page again; false when that was tried a moment ago */
export function loadAgain() {
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < PAUSE) return false
    sessionStorage.setItem(KEY, String(Date.now()))
  } catch {
    // Nowhere to remember it: rather an empty picture than a page that loads forever
    return false
  }
  location.reload()
  return true
}

/** Watches the graphics of a canvas: `back` is called when they were taken away and given back */
export function watchGraphics(canvas: HTMLCanvasElement, back: () => void, patience = PATIENCE, reload: () => unknown = loadAgain) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const wait = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (!canvas.isConnected) return
      // A hidden page gets its graphics back when it is shown again: only then does the time count
      if (document.hidden) document.addEventListener('visibilitychange', wait, { once: true })
      else reload()
    }, patience)
  }
  canvas.addEventListener('webglcontextlost', () => {
    // A scene that is taken down (another picture quality) returns its graphics the same way
    if (canvas.isConnected) wait()
  })
  canvas.addEventListener('webglcontextrestored', () => {
    clearTimeout(timer)
    if (canvas.isConnected) back()
  })
}
