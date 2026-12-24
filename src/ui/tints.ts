import { domainOf, isUnavailable, kelvinToHex, lightColor, num } from '@/ha/derive'
import type { HassEntity } from '@/ha/types'
import { itemLightIds } from '@/model/bindings'
import type { Item } from '@/model/types'

/*
 * Device colors: what a device does has one color everywhere (tiles, sliders, chips), so a wall tablet reads from afar.
 * Lights are warm yellow, heating orange, cooling blue, covers teal, media purple, moving air cyan, safe green, alarm red;
 * everything else takes the brand color. The values live in index.css (day and night).
 */

const BY_DOMAIN: Record<string, string> = {
  light: 'var(--sun)',
  cover: 'var(--cover)',
  valve: 'var(--cool)',
  media_player: 'var(--media)',
  remote: 'var(--media)',
  fan: 'var(--air)',
  humidifier: 'var(--air)',
  vacuum: 'var(--air)',
  lawn_mower: 'var(--ok)',
  water_heater: 'var(--heat)',
  camera: 'var(--brand)',
  siren: 'var(--miss)',
}

const CLIMATE: Record<string, string> = { heat: 'var(--heat)', cool: 'var(--cool)', heat_cool: 'var(--ok)', auto: 'var(--ok)', dry: 'var(--sun)', fan_only: 'var(--air)' }

/** Color of a device; some depend on the state: a lock is green when locked and red when not, the climate follows its mode */
export function tintOf(e?: HassEntity): string {
  if (!e || isUnavailable(e)) return 'var(--ink-3)'
  const d = domainOf(e.entity_id)
  if (d === 'climate') return CLIMATE[e.state] ?? 'var(--ink-3)'
  if (d === 'lock') return e.state === 'locked' ? 'var(--ok)' : 'var(--miss)'
  if (d === 'alarm_control_panel') return e.state === 'triggered' ? 'var(--miss)' : e.state === 'disarmed' ? 'var(--ink-2)' : 'var(--ok)'
  return BY_DOMAIN[d] ?? 'var(--brand)'
}

/** Color of a device of the plan: a plug that switches a lamp (a desk lamp, a light strip behind a TV) is a light */
export const tintIn = (item: Item | undefined, e?: HassEntity) => (item && e && !isUnavailable(e) && itemLightIds(item).includes(e.entity_id) ? 'var(--sun)' : tintOf(e))

/** Color of a sign or text on a filled device color */
export const onTint = (tint: string) => (tint === 'var(--sun)' ? 'var(--on-sun)' : tint === 'var(--brand)' ? 'var(--on-brand)' : 'var(--on-tint)')

/** Dark or light text on a hex color */
export function inkOn(hex: string) {
  const v = Number.parseInt(hex.slice(1, 7), 16)
  if (!Number.isFinite(v)) return '#17130a'
  const [r, g, b] = [(v >> 16) & 255, (v >> 8) & 255, v & 255]
  return 0.299 * r + 0.587 * g + 0.114 * b > 140 ? '#17130a' : '#ffffff'
}

const rgbOf = (hex: string) => {
  const v = Number.parseInt(hex.slice(1), 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}
const hexOf = (c: number[]) => `#${c.map((x) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, '0')).join('')}`

/** A white as the eye sees it: the plain formula (ha/derive.ts, used for the light in the 3D) looks orange on a flat card */
export const softWhite = (k: number) => hexOf(rgbOf(kelvinToHex(k)).map((c) => c + (255 - c) * 0.42))

/** Color of a light in the interface */
const hueOf = (e: HassEntity) => {
  const k = num(e.attributes.color_temp_kelvin)
  return k && (e.attributes.color_mode === 'color_temp' || !Array.isArray(e.attributes.rgb_color)) ? softWhite(k) : lightColor(e)
}

/** Fill of a light's slider: its own color, deeper the closer it is to white, so the filled part stands out on a white card */
export const lightFill = (e: HassEntity) => fillOf(hueOf(e))

function fillOf(hex: string) {
  const [r, g, b] = rgbOf(hex)
  const near = Math.min(1, Math.max(0, (Math.min(r, g, b) - 170) / 60))
  // Warm whites turn golden, cold ones a light blue
  const warm = Math.min(1, Math.max(0, (r - b) / 60))
  const by = (cold: number, gold: number) => 1 - near * (1 - (cold + (gold - cold) * warm))
  return hexOf([r * by(0.83, 0.97), g * by(0.9, 0.9), b * by(1, 0.8)])
}

/** Fill for several lit lights together: their average while they are alike, else plain lamp yellow (blue and orange would mix to mud) */
export function lightsFill(lit: HassEntity[]): { fill: string; ink: string } {
  const all = lit.map((e) => rgbOf(hueOf(e)))
  const mid = [0, 1, 2].map((k) => all.reduce((a, c) => a + c[k], 0) / Math.max(1, all.length))
  if (!all.length || all.some((c) => Math.hypot(c[0] - mid[0], c[1] - mid[1], c[2] - mid[2]) > 48)) return { fill: 'var(--sun)', ink: 'var(--on-sun)' }
  const fill = fillOf(hexOf(mid))
  return { fill, ink: inkOn(fill) }
}
