import { useEffect, useState } from 'react'
import { currentLang } from '@/i18n'

/** The time now, redrawn when the minute changes (clock on the panel and the screensaver) */
export function useClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    let timer = 0
    const next = () => {
      timer = window.setTimeout(
        () => {
          setNow(new Date())
          next()
        },
        60_000 - (Date.now() % 60_000) + 20,
      )
    }
    next()
    // A tablet that slept wakes up with an old time
    const wake = () => {
      if (document.hidden) return
      clearTimeout(timer)
      setNow(new Date())
      next()
    }
    document.addEventListener('visibilitychange', wake)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [])
  return now
}

export const clockText = (d: Date) => d.toLocaleTimeString(currentLang(), { hour: 'numeric', minute: '2-digit' })
export const dayText = (d: Date) => d.toLocaleDateString(currentLang(), { weekday: 'long', day: 'numeric', month: 'long' })
