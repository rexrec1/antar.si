import { useMemo } from 'react'
import { ofClass } from '@/ha/states'
import { useHa } from '@/ha/store'
import { t } from '@/i18n'
import { isOutdoor } from '@/model/geometry'
import { fromCelsius, HEAT_KINDS, type HeatKind, heatColor, inFahrenheit, noHeat, toCelsius } from '@/model/heat'
import { activeLevel, useLayout } from '@/model/layoutStore'
import type { Room } from '@/model/types'
import { useView } from '@/scene/camera'
import { useNight } from '@/scene/useNight'
import { isWide, usePanel } from './panelState'
import { fmt, useRoomStats } from './useHome'

/* The heat map: which one is shown and the rooms of the open floor in it (scene/HeatLayer.tsx draws it, ui/HeatMap.tsx explains it). */

export interface HeatRoom {
  room: Room
  /** °C, % or ppm; null: nothing measures it */
  value: number | null
  color: string
}

/** The heat map that is shown: only over the home in view mode (scene/HeatLayer.tsx ends it when the plan is edited, the walk by itself) */
export const useHeatKind = (): HeatKind | null => useView((s) => s.heat)

/** On with the temperatures, or off */
export function toggleHeat() {
  const view = useView.getState()
  if (view.heat) return view.setHeat(null)
  if (view.dashboard) view.setDashboard(false)
  view.setHeat('temperature')
  // The sheet of a narrow screen would lie over half of the map
  if (!isWide()) usePanel.getState().setOpen(false)
}

/** A value as it is written: 21.4°, 48%, 612 ppm */
export function heatText(kind: HeatKind, value: number, fahrenheit: boolean, digits = 1) {
  if (kind === 'temperature') return `${fmt(fromCelsius(value, fahrenheit), digits)}°`
  return kind === 'humidity' ? t('{percent}%', { percent: fmt(value, 0) }) : t('{amount} ppm', { amount: fmt(value, 0) })
}

export interface HeatRooms {
  /** The indoor rooms of the open floor */
  rooms: HeatRoom[]
  fahrenheit: boolean
  /** What can be shown: carbon dioxide only where something measures it */
  kinds: HeatKind[]
}

export function useHeatRooms(kind: HeatKind | null): HeatRooms {
  const level = useLayout((s) => activeLevel(s))
  const stats = useRoomStats()
  const night = useNight()
  const fahrenheit = useHa((s) => inFahrenheit(ofClass(s.entities, 'sensor', 'temperature')))
  return useMemo(() => {
    const indoor = kind ? (level?.rooms ?? []).filter((r) => !isOutdoor(r)) : []
    const valueOf = (id: string) => {
      const s = stats[id]
      if (kind === 'temperature') return s?.temp == null ? null : toCelsius(s.temp, fahrenheit)
      return (kind === 'humidity' ? s?.humidity : s?.co2) ?? null
    }
    return {
      rooms: indoor.map((room) => {
        const value = valueOf(room.id)
        return { room, value, color: value == null || !kind ? noHeat(night) : heatColor(kind, value, night) }
      }),
      fahrenheit,
      kinds: HEAT_KINDS.filter((k) => k !== 'co2' || k === kind || indoor.some((r) => stats[r.id]?.co2 != null)),
    }
  }, [kind, level, stats, night, fahrenheit])
}
