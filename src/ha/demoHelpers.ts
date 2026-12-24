import type { HassEntity } from './types'

/*
 * Helpers, scenes, scripts and automations of the demo source (demoSource.ts): what a value becomes when it is set, and what
 * the scenes of the sample homes do. In a real home Home Assistant keeps both. The data are entity ids and service calls.
 */

export type DemoStep = [entity: string, service: string, data?: Record<string, unknown>]

/** Several entities, the same command */
const all = (ids: string[], service: string, data?: Record<string, unknown>) => ids.map((id): DemoStep => [id, service, data])
const LAMPS_DOWNSTAIRS = ['foyer_chandelier', 'living_floor_lamp', 'living_table_lamp', 'living_downlights', 'family_fan_light', 'family_floor_lamp', 'kitchen_island', 'kitchen_dining', 'kitchen_downlights'].map((x) => `light.us_${x}`)
const OUTSIDE = ['light.us_porch', 'light.us_garden_path', 'light.us_deck_light', 'light.us_deck_string_lights']

export const DEMO_STEPS: Record<string, DemoStep[]> = {
  /* the American house (demo/american.ts) */
  'scene.us_movie_night': [
    ...all(['light.us_family_fan_light', 'light.us_foyer_chandelier', 'light.us_kitchen_downlights', 'light.us_kitchen_dining'], 'turn_off'),
    ['light.us_family_floor_lamp', 'turn_on', { brightness_pct: 20, color_temp_kelvin: 2200 }],
    ['light.us_family_tv_backlight', 'turn_on', { brightness_pct: 60, rgb_color: [90, 120, 255] }],
    ['cover.us_living_blinds', 'close_cover'],
    ['switch.us_fireplace', 'turn_on'],
    ['media_player.us_family_tv', 'media_play'],
  ],
  'scene.us_good_morning': [
    ...all(['cover.us_master_shades', 'cover.us_living_blinds'], 'open_cover'),
    ...all(['light.us_kitchen_downlights', 'light.us_kitchen_island'], 'turn_on', { brightness_pct: 100, color_temp_kelvin: 4500 }),
    ['switch.us_coffee_machine', 'turn_on'],
    ['media_player.us_kitchen_echo', 'media_play'],
  ],
  'scene.us_dinner': [
    ['light.us_kitchen_dining', 'turn_on', { brightness_pct: 55, color_temp_kelvin: 2200 }],
    ['light.us_kitchen_island', 'turn_on', { brightness_pct: 30, color_temp_kelvin: 2400 }],
    ['light.us_kitchen_downlights', 'turn_off'],
    ['media_player.us_living_sonos', 'media_play'],
  ],
  'script.us_cleaning_time': [...all(LAMPS_DOWNSTAIRS, 'turn_on', { brightness_pct: 100, color_temp_kelvin: 5000 }), ['vacuum.us_robot', 'start']],
  'input_button.us_dinner_bell': all(['media_player.us_kitchen_echo', 'media_player.us_living_sonos'], 'media_play'),
  'automation.us_sunset': all(OUTSIDE, 'turn_on'),
  'automation.us_shades': all(['cover.us_master_shades', 'cover.us_living_blinds'], 'close_cover'),
  'automation.us_vacuum': [['vacuum.us_robot', 'start']],
  'automation.us_christmas': [['light.us_christmas_tree', 'turn_on']],
  /* the small sample (demo/sample-snapshot.json) */
  'scene.movie_night': [
    ['light.living_room_chandelier', 'turn_off'],
    ['light.living_room_floor_lamp', 'turn_on', { brightness_pct: 20, color_temp_kelvin: 2200 }],
    ['light.living_room_tv_led', 'turn_on', { brightness_pct: 70, rgb_color: [90, 120, 255] }],
    ['media_player.living_room_tv', 'media_play'],
  ],
  'scene.good_morning': [
    ['cover.bedroom_curtain', 'open_cover'],
    ['light.kitchen_ceiling', 'turn_on', { brightness_pct: 100, color_temp_kelvin: 4500 }],
  ],
  'script.cleaning_time': [...all(['light.living_room_chandelier', 'light.kitchen_ceiling', 'light.bedroom_chandelier'], 'turn_on', { brightness_pct: 100 }), ['vacuum.robot_vacuum', 'start']],
  'automation.entrance_light': [['light.entrance_wall_light', 'turn_on']],
  'automation.curtain': [['cover.bedroom_curtain', 'open_cover']],
}

/** Whether this command runs something: an automation is triggered, a script or scene turned on, a button pressed */
export const runsSteps = (domain: string, service: string) => (domain === 'automation' ? service === 'trigger' : ['scene', 'script'].includes(domain) ? service === 'turn_on' : ['button', 'input_button'].includes(domain) && service === 'press')

const text = (v: unknown) => (v == null ? '' : String(v))
/** "7:30" and "07:30:00" as Home Assistant keeps them */
const clock = (v: string) => (/^\d\d:\d\d$/.test(v) ? `${v}:00` : v)

/** State of a helper after a command, undefined when the command does nothing to it */
export function demoValue(e: HassEntity, service: string, data: Record<string, unknown>): string | undefined {
  const d = e.entity_id.split('.')[0]
  if (d === 'counter') {
    const { step = 1, minimum, maximum, initial = 0 } = e.attributes as { step?: number; minimum?: number | null; maximum?: number | null; initial?: number }
    const by = { increment: step, decrement: -step }[service]
    const next = by != null ? Number(e.state) + by : service === 'reset' ? initial : service === 'set_value' ? Number(data.value) : null
    return next == null ? undefined : String(Math.min(maximum ?? Infinity, Math.max(minimum ?? -Infinity, next)))
  }
  if (d === 'input_datetime' && service === 'set_datetime') {
    const { has_date, has_time } = e.attributes
    const day = text(data.date) || (/\d{4}-\d\d-\d\d/.exec(e.state)?.[0] ?? '')
    const time = clock(text(data.time)) || (/\d\d:\d\d(:\d\d)?/.exec(e.state)?.[0] ?? '')
    return [has_date ? day : '', has_time ? time : ''].filter(Boolean).join(' ')
  }
  if (service !== 'set_value') return undefined
  return text(data.value ?? data.datetime ?? data.date ?? clock(text(data.time)))
}
