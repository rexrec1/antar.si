import type { HaSource } from './types'

/** Sent when an area, a floor, a device or an entity is added, renamed, moved, hidden or removed (also to users without administrator rights) */
const CHANGES = ['area_registry_updated', 'floor_registry_updated', 'device_registry_updated', 'entity_registry_updated']
/** A new device brings a dozen entities and a restart hundreds of changes: read once the first of them have come in, and not all the time (ms) */
const REST = 3000
const PAUSE = 15_000

/**
 * A tablet on the wall stays open for months, and meanwhile devices are added, renamed and hidden in Home Assistant: calls
 * read a moment after such a change. The returned missed() is for a connection that was lost: what changed meanwhile was not
 * heard.
 */
export function followRegistry(source: HaSource, read: () => Promise<void>) {
  let ended = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let last = 0
  const soon = () => {
    if (ended) return
    timer ??= setTimeout(
      () => {
        timer = undefined
        last = Date.now()
        // Not readable right now: the next change, or the next connection
        read().catch(() => {})
      },
      Math.max(REST, last + PAUSE - Date.now()),
    )
  }
  const offs = CHANGES.map((event_type) => source.listen?.({ type: 'subscribe_events', event_type }, soon).catch(() => null))
  return {
    missed: soon,
    stop() {
      ended = true
      clearTimeout(timer)
      for (const off of offs) void off?.then((end) => end?.())
    },
  }
}
