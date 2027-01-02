import { deviceClass, domainOf, isActive, isBusy, isUnavailable, tellsWork } from '@/ha/derive'
import type { HassEntity } from '@/ha/types'
import { builtIn, stripLamp } from './kitchen'
import { machineOf } from './recognize'
import type { Item, ItemKind } from './types'

/*
 * The machines built into a kitchen (model/kitchen.ts) and the entities bound to it: an oven, a hob and a dishwasher in one counter
 * share its bindings, so their names tell which is which.
 */

/**
 * The entities of one built-in machine among everything bound to the item: with several machines they are told apart by their
 * names ("Dishwasher power"), a single one has them all. lamp: the entity that drives the LED belongs to none.
 */
export function entitiesOfUnit(want: ItemKind[], present: ItemKind[], bound: HassEntity[], lamp?: string): HassEntity[] {
  const rest = bound.filter((e) => e.entity_id !== lamp && (domainOf(e.entity_id) !== 'light' || want.includes('cookerHood')))
  // A hood hangs there by itself: a lone machine below it keeps what has no name
  const others = present.filter((k) => !want.includes(k) && k !== 'cookerHood')
  return rest.filter((e) => {
    const named = machineOf(e)
    return named && present.includes(named) ? want.includes(named) : !others.length && !want.includes('cookerHood')
  })
}

/** The entity that lights the strip of a kitchen item (kitchen.ts > stripLamp); the first bound one is the main one */
export function lampOfKitchen(present: ItemKind[], bound: HassEntity[], picked?: string): HassEntity | undefined {
  const id = stripLamp(bound.map((e) => e.entity_id), present, picked)
  return bound.find((e) => e.entity_id === id)
}

/** The entities of the machines of these kinds in an item of the plan; of anything but a kitchen item everything bound */
export function entitiesInside(it: Item, want: ItemKind[], bound: HassEntity[]): HassEntity[] {
  const present = builtIn(it)
  return ['kitchenCounter', 'kitchenIsland', 'wallCabinet'].includes(it.kind) ? entitiesOfUnit(want, present, bound, stripLamp(bound.map((e) => e.entity_id), present, it.ledEntity)) : bound
}

export interface UnitState {
  on: boolean
  /** Its door, by a contact */
  open: boolean
}
const CONTACT = ['door', 'opening', 'window']
/** Whether a built-in machine works, and whether its door is open */
export function unitState(all: HassEntity[]): UnitState {
  const live = all.filter((e) => !isUnavailable(e))
  return {
    on: tellsWork(live) ? isBusy(live) : live.some((e) => !['sensor', 'binary_sensor'].includes(domainOf(e.entity_id)) && isActive(e)) || live.some((e) => domainOf(e.entity_id) === 'binary_sensor' && !CONTACT.includes(deviceClass(e) ?? '') && isActive(e)),
    open: live.some((e) => domainOf(e.entity_id) === 'binary_sensor' && e.state === 'on' && CONTACT.includes(deviceClass(e) ?? '')),
  }
}
