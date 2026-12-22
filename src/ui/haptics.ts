import { useTablet } from './tablet'

/*
 * A short buzz under the finger where the device has one (Android tablets and phones; iOS browsers have no such call).
 * Browsers allow it only after the user has touched the page.
 */

const buzz = (pattern: number | number[]) => {
  if (!useTablet.getState().haptics) return
  try {
    navigator.vibrate?.(pattern)
  } catch {
    // not allowed here: silent
  }
}

/** A button was pressed */
export const tick = () => buzz(8)
/** A held button went off, or something important happened */
export const thud = () => buzz([14, 40, 22])
