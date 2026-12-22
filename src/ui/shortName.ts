import { currentLang, lower } from '@/i18n'

/**
 * A device's name where its room is clear anyway: names in Home Assistant often start with the room, so "Living Room TV"
 * among the devices of the living room is just "TV". Only whole words go, and never the whole name.
 */
export function nameIn(name: string, room?: { name: string } | null) {
  const r = room?.name.trim()
  if (!r || lower(name.slice(0, r.length)) !== lower(r)) return name
  const rest = name.slice(r.length)
  if (!/^[\s\p{P}]/u.test(rest)) return name
  const short = rest.replace(/^[\s\p{P}]+/u, '')
  return short ? short.charAt(0).toLocaleUpperCase(currentLang()) + short.slice(1) : name
}
