import { useCallback, useEffect, useRef, useState } from 'react'

/** How long a value the user picked is shown after release, until the device answers (ms) */
const HOLD = 1100

/**
 * A value under the finger (sliders, color wheel). While it moves, the picked value shows at once and goes to the device at
 * most every `every` ms (null: only on release); the last one always goes on release. It stays shown for a moment, so the
 * control does not jump back before the device answers.
 */
export function useLive<T>(value: T, send: (v: T) => void, every: number | null = 220) {
  const [draft, setDraft] = useState<T | null>(null)
  const latest = useRef(send)
  const sent = useRef(0)
  const timer = useRef<number | undefined>(undefined)
  const hold = useRef<number | undefined>(undefined)
  useEffect(() => {
    latest.current = send
  })
  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
      window.clearTimeout(hold.current)
    },
    [],
  )
  const change = useCallback(
    (v: T, final: boolean) => {
      setDraft(v)
      window.clearTimeout(timer.current)
      window.clearTimeout(hold.current)
      if (final) {
        latest.current(v)
        sent.current = 0
        hold.current = window.setTimeout(() => setDraft(null), HOLD)
        return
      }
      if (every == null) return
      const wait = sent.current + every - performance.now()
      const go = () => {
        sent.current = performance.now()
        latest.current(v)
      }
      if (wait <= 0) go()
      else timer.current = window.setTimeout(go, wait)
    },
    [every],
  )
  /** The gesture was taken over (the page scrolls): back to the device's value */
  const cancel = useCallback(() => {
    window.clearTimeout(timer.current)
    setDraft(null)
  }, [])
  return { shown: draft ?? value, active: draft !== null, change, cancel }
}
