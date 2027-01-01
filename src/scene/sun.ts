import type { HassEntity } from '@/ha/types'
import { HOME_LATITUDE } from '@/model/seasons'

/*
 * Position of the sun in the sky, for the light of the home from dawn to dusk (daylight.ts) and for walk mode (the ceiling
 * blocks sunlight from above, so it comes in through windows and doors at the sun's angle). Pure helpers: HA's sun.sun
 * entity (azimuth, elevation) or, without it, the sun over the place of the home at a moment; its direction in the scene
 * from the plan orientation (Layout.up: compass direction of the top of the plan); daylight level and sun color.
 */

export interface SunPos {
  /** Compass direction, degrees: 0 north, 90 east, 180 south, 270 west */
  azimuth: number
  /** Height above the horizon, degrees (negative below the horizon) */
  elevation: number
}

const RAD = Math.PI / 180

/** Where a home stands: degrees north and degrees east */
export type Place = readonly [latitude: number, longitude: number]

/** HA's own zone; without it the middle of this device's time zone, at the latitude the garden goes by as well */
export function placeOf(zone: HassEntity | undefined, now = Date.now()): Place {
  const lat = Number(zone?.attributes.latitude)
  const lon = Number(zone?.attributes.longitude)
  if (Number.isFinite(lat) && Number.isFinite(lon) && (lat !== 0 || lon !== 0)) return [lat, lon]
  // Winter time: in summer clocks are an hour ahead of the sun
  const year = new Date(now).getFullYear()
  const offset = Math.max(new Date(year, 0, 1).getTimezoneOffset(), new Date(year, 6, 1).getTimezoneOffset())
  return [HOME_LATITUDE, -offset / 4]
}

/** Where the sun stands over a place at a moment (ms); right to a tenth of a degree (low precision formulas of the Astronomical Almanac) */
export function sunAt(now: number, [latitude, longitude]: Place): SunPos {
  // Days since noon of January 1, 2000
  const d = now / 86_400_000 - 10_957.5
  const g = (357.529 + 0.98560028 * d) * RAD
  const l = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD
  const tilt = (23.439 - 0.00000036 * d) * RAD
  const decl = Math.asin(Math.sin(tilt) * Math.sin(l))
  const ascension = Math.atan2(Math.cos(tilt) * Math.sin(l), Math.cos(l))
  const sidereal = (280.46061837 + 360.98564736629 * d + longitude) * RAD
  const h = sidereal - ascension
  const phi = latitude * RAD
  const elevation = Math.asin(Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(h)) / RAD
  const azimuth = (Math.atan2(Math.sin(h), Math.cos(h) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) / RAD + 540) % 360
  return { azimuth, elevation }
}

/**
 * The sun of a day when it stands `height` degrees high on its way up or down, for "morning" and "evening" at any hour. Where
 * it does not rise that high (winter in the north) it is as high as it gets, where it does not go that low as low.
 */
export function sunOfDay(way: 'up' | 'down', height: number, now: number, place: Place): SunPos {
  const day = new Date(now)
  const noon = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12).getTime()
  let best: SunPos = { azimuth: way === 'up' ? 110 : 250, elevation: height }
  let off = Infinity
  for (let m = 0; m < 720; m += 4) {
    const t = noon + (way === 'up' ? -1 : 1) * m * 60_000
    const p = sunAt(t, place)
    const wrong = Math.abs(p.elevation - height)
    if (wrong < off) [best, off] = [p, wrong]
  }
  return best
}

/** HA's sun; where the clock of the home puts it when azimuth or elevation is missing (an existing elevation is kept). */
export function sunOf(e: HassEntity | undefined, now = Date.now(), place = placeOf(undefined, now)): SunPos {
  const az = Number(e?.attributes.azimuth ?? NaN)
  const el = Number(e?.attributes.elevation ?? NaN)
  const own = sunAt(now, place)
  return { azimuth: Number.isFinite(az) ? az : own.azimuth, elevation: Number.isFinite(el) ? el : own.elevation }
}

/**
 * Unit direction towards the sun in the scene. The top of the plan (-z) is `up` degrees on the compass (0: north); east is
 * right of north (+x). Compass direction A maps to the plan direction rotated by (A - up) degrees: (sin, -cos).
 */
export function sunDirection(sun: SunPos, up = 0): [number, number, number] {
  const b = (sun.azimuth - up) * RAD
  const el = sun.elevation * RAD
  return [Math.sin(b) * Math.cos(el), Math.sin(el), -Math.cos(b) * Math.cos(el)]
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Skylight level 0-1: fills up from civil twilight (-6°) towards noon. */
export const daylight = (elevation: number) => smooth(-6, 14, elevation)
/** Direct sun 0-1: fades out at the horizon (hills, trees, haze), full a few degrees higher. */
export const sunStrength = (elevation: number) => smooth(0, 7, elevation)
/** A low sun is orange and turns white as it rises (0: horizon color, 1: noon). */
export const sunWarmth = (elevation: number) => smooth(2, 32, elevation)

/** The sun in walk mode: position, direction in the scene, skylight level, strength and warmth of the direct sun. */
export interface RealSun {
  pos: SunPos
  dir: [number, number, number]
  level: number
  strength: number
  warmth: number
}

/**
 * Tests and debugging (window.__homescape.lighting; written by Scene > Lights and FogRange): direction to the sun, its color
 * and that of the background (linear, 0-1), intensities, how dark it is (0 day, 1 night), walk mode and indoor blend, how far
 * the shadow camera reaches (m), fog start and end depth (m).
 */
export const lightDebug = { sunDir: [0, 0, 0], sunColor: [0, 0, 0], sunI: 0, hemiI: 0, background: [0, 0, 0], dark: 0, fps: 0, indoor: 0, reach: 0, fog: [0, 0] }
