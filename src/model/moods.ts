import { domainOf, isUnavailable, supportsBrightness, supportsColor, supportsColorTemp } from '@/ha/derive'
import type { HassEntity } from '@/ha/types'
import { msg } from '@/i18n'

/*
 * Moods for the lights of a room: one press sets every lamp in it. White moods go by brightness and warmth; color moods give
 * the color lights different colors of one picture and the white ones a matching glow. A lamp that can only be on or off is
 * on in the bright moods and off in the dim ones. Pure: the commands go out in ui/RoomLights.tsx.
 */

export interface Mood {
  id: string
  label: string
  /** Brightness (%) and white (kelvin) */
  pct: number
  kelvin: number
  /** Colors for the lights that have any */
  colors?: [number, number, number][]
  /** CSS picture of the mood on its button */
  look: string
}

export const MOODS: Mood[] = [
  { id: 'bright', label: msg('Bright'), pct: 100, kelvin: 4300, look: 'linear-gradient(140deg, #ffffff, #ffe7b0)' },
  { id: 'cozy', label: msg('Cozy'), pct: 45, kelvin: 2400, look: 'linear-gradient(140deg, #ffd99c, #f79a55)' },
  { id: 'movie', label: msg('Movie'), pct: 14, kelvin: 2200, colors: [[70, 80, 255]], look: 'linear-gradient(140deg, #3d3a8c, #14132b)' },
  { id: 'night', label: msg('Night light'), pct: 4, kelvin: 2000, look: 'linear-gradient(140deg, #6b3a1c, #1f1622)' },
  { id: 'sunset', label: msg('Sunset'), pct: 70, kelvin: 2200, colors: [[255, 120, 45], [255, 65, 105], [190, 80, 255]], look: 'linear-gradient(140deg, #ffb347, #ff5b6b 55%, #9b4dff)' },
  { id: 'ocean', label: msg('Ocean'), pct: 65, kelvin: 6000, colors: [[0, 120, 255], [0, 205, 205], [80, 95, 255]], look: 'linear-gradient(140deg, #38e0d4, #1f8bff 55%, #3a3dd6)' },
  { id: 'forest', label: msg('Forest'), pct: 60, kelvin: 2700, colors: [[45, 205, 95], [165, 225, 60], [255, 190, 90]], look: 'linear-gradient(140deg, #d6ee6a, #3fbf6b 55%, #1d6b46)' },
  { id: 'aurora', label: msg('Northern lights'), pct: 60, kelvin: 4000, colors: [[40, 235, 160], [125, 80, 255], [30, 160, 255]], look: 'linear-gradient(140deg, #43f0b0, #3c8cff 50%, #8a4dff)' },
]

export interface MoodStep {
  ids: string[]
  on: boolean
  data?: Record<string, unknown>
}

/** What each light of the room gets, lights with the same command together */
export function moodSteps(mood: Mood, lights: HassEntity[]): MoodStep[] {
  const steps = new Map<string, MoodStep>()
  let n = 0
  for (const e of lights) {
    if (isUnavailable(e)) continue
    let on = true
    let data: Record<string, unknown> | undefined
    if (domainOf(e.entity_id) !== 'light' || !supportsBrightness(e)) on = mood.pct >= 40
    else if (mood.colors && supportsColor(e)) data = { rgb_color: mood.colors[n++ % mood.colors.length], brightness_pct: mood.pct, transition: 1 }
    else data = { brightness_pct: mood.pct, transition: 1, ...(supportsColorTemp(e) || supportsColor(e) ? { color_temp_kelvin: mood.kelvin } : {}) }
    const key = JSON.stringify([domainOf(e.entity_id), on, data])
    const step = steps.get(key)
    if (step) step.ids.push(e.entity_id)
    else steps.set(key, { ids: [e.entity_id], on, ...(data ? { data } : {}) })
  }
  return [...steps.values()]
}

/** Moods worth showing: the colorful ones need a color light */
export const moodsFor = (lights: HassEntity[]) => (lights.some(supportsColor) ? MOODS : MOODS.filter((m) => !m.colors || m.id === 'movie'))
