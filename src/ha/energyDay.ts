import { useEffect, useState } from 'react'
import { useLayout } from '@/model/layoutStore'
import { homeSource, useHa } from './store'

/*
 * Energy of today, from Home Assistant's energy dashboard: its settings name the meters (grid, sun, battery), its long-term
 * statistics tell what came together since midnight. Only read, again every ten minutes. null: the energy dashboard is not
 * set up, or its meters have nothing yet.
 */

export interface EnergyDay {
  /** kWh since midnight; null when no meter tells it */
  solar: number | null
  bought: number | null
  sold: number | null
  charged: number | null
  given: number | null
  /** What the home used: everything that came in, less what went out */
  used: number | null
  /** Hourly use of the home, from midnight */
  hours: { t: number; kwh: number }[]
}

interface GridPart {
  stat_energy_from?: string
  stat_energy_to?: string
}
interface Source {
  type: string
  stat_energy_from?: string | null
  stat_energy_to?: string | null
  flow_from?: GridPart[]
  flow_to?: GridPart[]
}
type Stat = { start: number | string; change?: number | null }

/** The meters of each role; the grid lists them inside (older settings) or directly (since 2026) */
export function metersOf(sources: Source[]) {
  const ids = (list: (string | null | undefined)[]) => [...new Set(list.filter((x): x is string => typeof x === 'string' && x !== ''))]
  const of = (type: string) => sources.filter((s) => s.type === type)
  return {
    solar: ids(of('solar').map((s) => s.stat_energy_from)),
    bought: ids(of('grid').flatMap((s) => [s.stat_energy_from, ...(s.flow_from ?? []).map((f) => f.stat_energy_from)])),
    sold: ids(of('grid').flatMap((s) => [s.stat_energy_to, ...(s.flow_to ?? []).map((f) => f.stat_energy_to)])),
    given: ids(of('battery').map((s) => s.stat_energy_from)),
    charged: ids(of('battery').map((s) => s.stat_energy_to)),
  }
}

const HOUR = 3_600_000

export async function loadEnergyDay(now = Date.now()): Promise<EnergyDay | null> {
  const source = homeSource()
  const prefs = await source?.message?.<{ energy_sources?: Source[] } | null>({ type: 'energy/get_prefs' })
  if (!prefs?.energy_sources?.length) return null
  const m = metersOf(prefs.energy_sources)
  const all = [...new Set(Object.values(m).flat())]
  if (!all.length) return null
  const start = new Date(now).setHours(0, 0, 0, 0)
  const stats = await source?.message?.<Record<string, Stat[]>>({
    type: 'recorder/statistics_during_period',
    start_time: new Date(start).toISOString(),
    end_time: new Date(now).toISOString(),
    statistic_ids: all,
    period: 'hour',
    types: ['change'],
    units: { energy: 'kWh' },
  })
  if (!stats) return null
  const at = (r: Stat) => (typeof r.start === 'number' ? (r.start < 1e12 ? r.start * 1000 : r.start) : Date.parse(r.start))
  const rows = (ids: string[]) => ids.flatMap((id) => stats[id] ?? []).filter((r) => typeof r.change === 'number' && at(r) >= start)
  const sum = (ids: string[]) => (ids.length && ids.some((id) => stats[id]?.length) ? rows(ids).reduce((a, r) => a + (r.change ?? 0), 0) : null)
  const day = { solar: sum(m.solar), bought: sum(m.bought), sold: sum(m.sold), charged: sum(m.charged), given: sum(m.given) }
  if (Object.values(day).every((v) => v == null)) return null
  const flow: [string[], 1 | -1][] = [
    [m.solar, 1],
    [m.bought, 1],
    [m.given, 1],
    [m.sold, -1],
    [m.charged, -1],
  ]
  const hours = Array.from({ length: Math.ceil((now - start) / HOUR) }, (_, i) => ({ t: start + i * HOUR, kwh: 0 }))
  for (const [ids, sign] of flow)
    for (const r of rows(ids)) {
      const h = hours[Math.floor((at(r) - start) / HOUR)]
      if (h) h.kwh += sign * (r.change ?? 0)
    }
  // Without a meter for the grid nobody knows what the home used
  const used = day.bought == null ? null : Math.max(0, day.bought + (day.solar ?? 0) + (day.given ?? 0) - (day.sold ?? 0) - (day.charged ?? 0))
  return { ...day, used, hours: used == null ? [] : hours.map((h) => ({ ...h, kwh: Math.max(0, h.kwh) })) }
}

/** How much of what the home used did not come from the grid, 0-1 */
export const ownShare = (d: EnergyDay): number | null => (d.used && d.bought != null && d.solar != null ? Math.min(1, Math.max(0, 1 - d.bought / d.used)) : null)

const EVERY = 10 * 60_000
export function useEnergyDay(): EnergyDay | null {
  const source = useHa((s) => s.source)
  // The sample home has meters of its own
  const home = useLayout((s) => s.homeId)
  const [day, setDay] = useState<EnergyDay | null>(null)
  useEffect(() => {
    let ended = false
    const load = (first = false) =>
      loadEnergyDay().then(
        (d) => !ended && setDay(d),
        // Home Assistant is starting: what was read before still holds
        () => !ended && first && setDay(null),
      )
    void load(true)
    const timer = setInterval(() => !document.hidden && void load(), EVERY)
    return () => {
      ended = true
      clearInterval(timer)
    }
  }, [source, home])
  return day
}
