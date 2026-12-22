import { domainOf, isActive, isUnavailable, num, stateLabel, supportsBrightness } from '@/ha/derive'
import type { HassEntity } from '@/ha/types'
import { formatNumber, t } from '@/i18n'
import type { Item } from '@/model/types'
import { itemStateLabel } from './Bindings'
import { mediaWords } from './MediaControl'

/** Short state for a tile: how bright, how warm, what plays; else the state in words */
export function tileState(item: Item, e: HassEntity) {
  if (isUnavailable(e)) return stateLabel(e)
  const d = domainOf(e.entity_id)
  if (d === 'light' && isActive(e) && supportsBrightness(e)) return t('{percent}%', { percent: Math.round(((num(e.attributes.brightness) ?? 255) / 255) * 100) })
  if (d === 'climate' || d === 'water_heater') {
    const now = num(e.attributes.current_temperature)
    return [now != null ? `${formatNumber(now, 1)}°` : null, stateLabel(e)].filter(Boolean).join(' · ')
  }
  if (d === 'media_player' && isActive(e)) return mediaWords(e).title ?? stateLabel(e)
  if (d === 'cover') {
    const at = num(e.attributes.current_position)
    if (at != null && at > 0 && at < 100) return t('{percent}% open', { percent: Math.round(at) })
  }
  return itemStateLabel(item, e)
}
