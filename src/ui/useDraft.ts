import { useCallback, useEffect, useRef, useState } from 'react'

/** The command goes out this long after the last press (ms) */
const WAIT = 700
/** Once Home Assistant has taken it, the picked value stays for so long, until the device reports it (ms) */
const HOLD = 900

/**
 * A value stepped with minus and plus, or turned on a dial. Quick presses add up, also while the device still answers the
 * first one, and go out as one command a moment after the last press, or at once when what shows them closes before that.
 */
export function useDraft<T>(send: (v: T) => unknown) {
  const [draft, setDraft] = useState<T | null>(null)
  const due = useRef<(() => unknown) | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const sent = useRef(0)
  const flush = useCallback(() => {
    window.clearTimeout(timer.current)
    const go = due.current
    if (!go) return
    due.current = null
    const n = ++sent.current
    void Promise.resolve(go()).finally(() => {
      // Not while a newer value waits or is on its way
      if (n === sent.current && !due.current) timer.current = window.setTimeout(() => setDraft(null), HOLD)
    })
  }, [])
  useEffect(() => flush, [flush])
  const set = (v: T, now = false) => {
    setDraft(v)
    due.current = () => send(v)
    window.clearTimeout(timer.current)
    if (now) flush()
    else timer.current = window.setTimeout(flush, WAIT)
  }
  return { draft, set }
}
