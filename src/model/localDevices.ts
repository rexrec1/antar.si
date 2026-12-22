import { create } from 'zustand'
import type { HassEntity } from '@/ha/types'
import { isBound } from './bindings'
import { CATALOG } from './catalog'
import type { Item } from './types'

/*
 * Devices with no Home Assistant entity (GitHub issue #26): in view mode (and in walk mode) a click switches an unbound
 * light, plug, fan, TV or cover on and off on this screen only, to try a plan before anything is connected. Nothing is
 * stored, synced or sent: it lasts until the page is reloaded, and a bound entity takes over. A switched on item gets a
 * local entity (localEntity) that the scene draws like a real one (Scene > Levels, roomLights.ts).
 */

/** The on state of each domain an unbound item can be switched as */
const ON_STATE: Record<string, string> = { light: 'on', switch: 'on', fan: 'on', humidifier: 'on', media_player: 'on', cover: 'open' }

/** Items switched on, by id; switching one off removes it, so it looks unbound again */
export const useLocalDevices = create<{ on: Record<string, true> }>(() => ({ on: {} }))

/** The domain an unbound item is switched as (the first one it can be bound to), or null when it cannot be switched */
export function localDomain(item: Item): string | null {
  if (isBound(item)) return null
  // These turn on by themselves at night (roomLights.ts)
  if (item.kind === 'streetLamp' || (item.kind === 'gardenLight' && item.powerSource === 'solar')) return null
  // Stairs have a light only when one is bound
  if (item.kind === 'stairs') return null
  const domain = CATALOG[item.kind]?.domains[0]
  return domain && domain in ON_STATE ? domain : null
}

export function toggleLocal(item: Item) {
  if (!localDomain(item)) return
  useLocalDevices.setState((s) => {
    const on = { ...s.on }
    if (on[item.id]) delete on[item.id]
    else on[item.id] = true
    return { on }
  })
}

// The same entity object while the item stays on: the scene redraws an item only when its entity changes
const made = new Map<string, HassEntity>()

/** The local entity of an unbound item switched on here; undefined otherwise */
export function localEntity(item: Item, on: Record<string, true>): HassEntity | undefined {
  if (!on[item.id]) return undefined
  const domain = localDomain(item)
  if (!domain) return undefined
  const id = `${domain}.homescape_local_${item.id}`
  let e = made.get(id)
  if (!e) {
    e = { entity_id: id, state: ON_STATE[domain], attributes: {}, last_changed: new Date().toISOString() }
    made.set(id, e)
  }
  return e
}

/** Whether an unbound item is switched on here */
export const isLocalOn = (item: Item) => Boolean(useLocalDevices.getState().on[item.id]) && localDomain(item) !== null
