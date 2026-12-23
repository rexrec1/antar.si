import { useEffect, useState } from 'react'
import { num } from './derive'
import { sourceOf, useHa } from './store'
import { type Sky, skyOf, useWeatherPref, weatherEntity } from './weather'

/*
 * The weather forecast of the home's weather entity (Home Assistant's weather/subscribe_forecast: a subscription that sends
 * a new forecast whenever there is one). Older Home Assistant versions kept it in the attributes of the entity.
 */

export interface ForecastStep {
  at: number
  sky: Sky
  high: number | null
  /** Lowest temperature of the day (daily forecast) */
  low: number | null
  /** Chance of rain or snow in percent, when the service tells it */
  wet: number | null
}
export type ForecastType = 'daily' | 'hourly'

/** WeatherEntityFeature of Home Assistant: what the entity can forecast */
const BIT: Record<ForecastType, number> = { daily: 1, hourly: 2 }

const stepsOf = (list: unknown): ForecastStep[] =>
  (Array.isArray(list) ? list : []).flatMap((f: Record<string, unknown>) => {
    const at = Date.parse(String(f.datetime ?? ''))
    return Number.isFinite(at) ? [{ at, sky: skyOf(String(f.condition ?? '')), high: num(f.temperature), low: num(f.templow), wet: num(f.precipitation_probability) }] : []
  })

/** The coming days or hours; empty while unknown or when the entity has no such forecast */
export function useForecast(type: ForecastType): ForecastStep[] {
  const pick = useWeatherPref((s) => s.entity)
  const id = useHa((s) => weatherEntity(s.entities, pick)?.entity_id ?? null)
  const bits = useHa((s) => (id ? num(s.entities[id]?.attributes.supported_features) : null))
  // While Home Assistant starts, or its weather service is loaded again, there is nothing to ask yet
  const there = useHa((s) => id != null && s.entities[id]?.state !== 'unavailable')
  // A new connection asks again
  const connection = useHa((s) => s.source)
  const [got, setGot] = useState<{ key: string; steps: ForecastStep[] } | null>(null)
  const key = `${id}|${type}`
  const can = bits == null || (bits & BIT[type]) !== 0
  useEffect(() => {
    if (!id || !there || !can || !connection) return
    let off: (() => void) | null = null
    let ended = false
    void sourceOf(id)
      ?.listen?.<{ forecast?: unknown }>({ type: 'weather/subscribe_forecast', entity_id: id, forecast_type: type }, (ev) => {
        if (!ended) setGot({ key, steps: stepsOf(ev.forecast) })
      })
      .then(
        (stop) => (ended ? stop() : (off = stop)),
        // Before Home Assistant 2023.9: the attribute
        () => !ended && setGot({ key, steps: type === 'daily' ? stepsOf(useHa.getState().entities[id]?.attributes.forecast) : [] }),
      )
    return () => {
      ended = true
      off?.()
    }
  }, [id, there, can, type, key, connection])
  return got?.key === key ? got.steps : []
}
