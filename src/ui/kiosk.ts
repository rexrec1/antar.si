/*
 * Fully Kiosk Browser (a popular Android browser for wall tablets) gives a page a few controls of the device once
 * "JavaScript Interface" is on in its settings: the screen, its brightness, the tablet's motion detection by camera.
 * Everything here does nothing in other browsers.
 */

interface Fully {
  turnScreenOn?: () => void
  turnScreenOff?: () => void
  getScreenOn?: () => boolean
  setScreenBrightness?: (level: number) => void
  getScreenBrightness?: () => number
  bind?: (event: string, code: string) => void
}

const fully = () => (window as unknown as { fully?: Fully }).fully ?? null

/** Whether the page runs in Fully Kiosk Browser with its JavaScript interface on */
export const hasKiosk = () => typeof fully()?.setScreenBrightness === 'function'

/** Motion in front of the tablet's camera, as an event of the window */
export const MOTION = 'homescape:kiosk-motion'
let bound = false
export function listenKiosk() {
  const f = fully()
  if (bound || !f?.bind) return
  bound = true
  // Fully runs the text as code when the event happens
  f.bind('onMotion', `window.dispatchEvent(new Event('${MOTION}'))`)
}

const attempt = <T,>(fn: () => T): T | null => {
  try {
    return fn()
  } catch {
    // A version without this call
    return null
  }
}

export const screenOn = () => void attempt(() => fully()?.turnScreenOn?.())
export const screenOff = () => void attempt(() => fully()?.turnScreenOff?.())

let before: number | null = null
/** Dims the real screen (0-255); null brings the earlier brightness back */
export function screenDim(level: number | null) {
  const f = fully()
  if (!f?.setScreenBrightness) return
  if (level == null) {
    if (before != null) attempt(() => f.setScreenBrightness!(before!))
    before = null
    return
  }
  if (before == null) {
    const now = attempt(() => Number(f.getScreenBrightness?.()))
    before = now != null && Number.isFinite(now) && now > 0 ? now : 180
  }
  attempt(() => f.setScreenBrightness!(level))
}
