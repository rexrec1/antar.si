import type { Entities } from './types'

/** The states of a live home reach the screen together, at most this often (ms) */
const EVERY = 150

/** A number on its way to another is no step anybody waits for */
const isNumber = (s: string) => s.trim() !== '' && Number.isFinite(Number(s))

/**
 * A large home sends dozens of readings a second, and each of them would work out the whole interface again: a tablet feels
 * that. A change goes on right away, those that follow within a moment go on together. No step gets lost: an entity that
 * changes once more meanwhile (a doorbell pressed for an instant, a door that opens and falls shut) first lets out what waited.
 */
export function gather(pass: (entities: Entities) => void) {
  let shown: Entities | null = null
  let waiting: Entities | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let at = 0

  const out = () => {
    clearTimeout(timer)
    timer = undefined
    if (!waiting) return
    shown = waiting
    waiting = null
    at = performance.now()
    pass(shown)
  }
  /** Whether a state that waits would never be seen */
  const skips = (next: Entities) => {
    for (const id in next) {
      const a = waiting?.[id]
      const b = next[id]
      if (!a || a === b || a === shown?.[id] || a.state === b.state || a.state === shown?.[id]?.state) continue
      if (!isNumber(a.state) || !isNumber(b.state)) return true
    }
    return false
  }

  return {
    push(next: Entities) {
      if (waiting && skips(next)) out()
      waiting = next
      // The first states of a connection are waited for
      if (!shown) out()
      else timer ??= setTimeout(out, Math.max(0, at + EVERY - performance.now()))
    },
    stop() {
      clearTimeout(timer)
      timer = undefined
      waiting = null
    },
  }
}
