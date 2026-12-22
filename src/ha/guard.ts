import type { ItemKind } from '@/model/types'
import { deviceClass, domainOf } from './derive'
import type { HassEntity } from './types'

/*
 * What a stray touch must not do on a tablet on the wall: unlock or open the way into the house, disarm the alarm, open a
 * main valve. These wait for a held button (ui/HoldButton.tsx), and a tap on the item in the 3D home opens its card
 * instead of switching it.
 */

/** Covers that let someone (or a car) in; curtains, blinds and awnings are harmless */
export const WAY_IN = ['garage', 'gate', 'door']
/** Items that let someone in: whatever moves them is held, also a motor that does not say what it is and the relay of an old garage door */
export const WAY_ITEMS: ItemKind[] = ['garageDoor', 'gate', 'drivewayGate', 'barrier', 'door', 'intercom']

/** Whether the next press of the device's main button (ha/actions.ts > toggle) needs a held press; kind: the item it is bound to */
export function needsHold(e?: HassEntity, kind?: ItemKind): boolean {
  if (!e) return false
  const way = kind !== undefined && WAY_ITEMS.includes(kind)
  switch (domainOf(e.entity_id)) {
    case 'lock':
      return e.state === 'locked'
    case 'cover':
      return (way || WAY_IN.includes(deviceClass(e))) && e.state !== 'open' && e.state !== 'opening'
    case 'switch':
    case 'button':
    case 'input_button':
    case 'script':
      return way
    case 'alarm_control_panel':
      return e.state !== 'disarmed'
    case 'valve':
      return ['water', 'gas'].includes(deviceClass(e)) && e.state !== 'open' && e.state !== 'opening'
    case 'siren':
      return e.state !== 'on'
    default:
      return false
  }
}
