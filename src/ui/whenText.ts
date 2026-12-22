import type { AgendaEvent } from '@/ha/agenda'
import { currentLang, t } from '@/i18n'

/* When an event is, in words: "Today 18:00", "Tomorrow", "Friday 9:30" */

const DAY = 24 * 3_600_000
const midnight = (ms: number) => new Date(ms).setHours(0, 0, 0, 0)
const daysTo = (ms: number, now: number) => Math.round((midnight(ms) - midnight(now)) / DAY)

const clock = (ms: number) => new Date(ms).toLocaleTimeString(currentLang(), { hour: 'numeric', minute: '2-digit' })

/** Name of the day of a moment: today, tomorrow, the weekday, later the date */
export function dayName(ms: number, now: number): string {
  const n = daysTo(ms, now)
  if (n <= 0) return t('Today')
  if (n === 1) return t('Tomorrow')
  return new Date(ms).toLocaleDateString(currentLang(), n < 7 ? { weekday: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' })
}

/** Hours of an event on its day; whole day when it has none */
export const hoursOf = (e: AgendaEvent) => (e.allDay ? t('All day') : clock(e.start))

/** Day and hour together, for one line */
export function whenText(e: AgendaEvent, now: number): string {
  if (e.start <= now && !e.allDay) return t('Now')
  const day = dayName(e.start, now)
  return e.allDay ? day : daysTo(e.start, now) <= 0 ? clock(e.start) : t('{day}, {time}', { day, time: clock(e.start) })
}
