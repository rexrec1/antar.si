import { groupFamily, heatingSummary } from '@/model/groups'
import { activeLevel, useLayout } from '@/model/layoutStore'
import type { Item } from '@/model/types'

/** Number of members in the item's group (0 when not grouped). */
export const useGroupSize = (item: Item) => useLayout((s) => (item.group ? (activeLevel(s)?.items.filter((i) => i.group === item.group).length ?? 0) : 0))
/** Summary of the heating group ("1 boiler, 3 radiators"); empty when not in a heating group. */
export const useHeatingSummary = (item: Item) =>
  useLayout((s) => (item.group && groupFamily(item.kind) === 'heating' ? heatingSummary(activeLevel(s)?.items.filter((i) => i.group === item.group) ?? []) : ''))
