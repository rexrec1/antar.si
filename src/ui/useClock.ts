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

/** The hours and minutes apart from "AM" and "PM", which a large clock shows small; first: before the time (Korean, Chinese) */
export function clockParts(d: Date): { time: string; half: string; first: boolean } {
  const parts = new Intl.DateTimeFormat(currentLang(), { hour: 'numeric', minute: '2-digit' }).formatToParts(d)
  const at = parts.findIndex((p) => p.type === 'dayPeriod')
  const time = parts
    .filter((_, i) => i !== at)
    .map((p) => p.value)
    .join('')
    .trim()
  return { time, half: at < 0 ? '' : parts[at].value, first: at === 0 }
}
