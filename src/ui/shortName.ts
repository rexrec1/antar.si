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

/**
 * An entity's name beside the device it belongs to: "Yard camera Siren" next to the picture of "Yard camera" is "Siren".
 * What both names start with goes, but never the whole name, and "Outlet 2" does not become "2". The device can have two
 * names, its own and one from the plan.
 */
export function nameBeside(name: string, ...device: string[]) {
  const words = (s: string) => s.trim().split(/\s+/)
  const own = words(name)
  let shared = 0
  for (const other of device) {
    if (lower(other) === lower(name)) return name
    const its = words(other)
    let n = 0
    while (n < own.length - 1 && n < its.length && lower(own[n]) === lower(its[n])) n++
    shared = Math.max(shared, n)
  }
  const rest = shared ? nameIn(name, { name: own.slice(0, shared).join(' ') }) : name
  return /\p{L}{2}|\p{Lo}/u.test(rest) ? rest : name
}
