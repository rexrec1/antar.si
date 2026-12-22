import { useEffect, useMemo, useState } from 'react'
import { useHa } from '@/ha/store'
import { isApartment } from '@/model/apartment'
import { homeAlarm } from '@/model/bindings'
import { activeLevel, useLayout } from '@/model/layoutStore'
import { planPeople, stairsPoint } from '@/model/people'
import { placesOf } from '@/model/persons'
import { levelOfItem } from '@/model/residents'
import { useHousehold, useRoomSensors } from '@/ui/useHousehold'

/**
 * The people plan (alarm mode, motion sensors, household, where Home Assistant sees everyone, time). Used by the scene
 * (scene/People.tsx) and the People panel; free of three.js, so the panel stays in the main bundle.
 */
export function usePeoplePlan() {
  const { people, persons, household } = useHousehold()
  const layout = useLayout((s) => s.layout)
  const residents = people.length
  const level = useLayout((s) => activeLevel(s))
  // Each person's bed: on this floor, on another floor (they sleep there), or none (any free bed)
  const beds = useMemo(
    () =>
      people.map((p) => {
        const on = levelOfItem(layout, p.bed)
        if (!on) return undefined
        return on.id === level?.id ? { bed: p.bed } : { elsewhere: true }
      }),
    [people, layout, level?.id],
  )
  const entities = useHa((s) => s.entities)
  const registry = useHa((s) => s.registry)
  // Clock for the wait after motion ends and for bedtime (every 15 s)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(id)
  }, [])
  const alarm = useMemo(() => homeAlarm(entities, layout?.levels)?.state, [entities, layout?.levels])
  const apartment = useLayout((s) => isApartment(s.layout))
  // Home or away, and the room a presence sensor sees them in (model/persons.ts)
  const sensors = useRoomSensors(people, persons)
  const places = useMemo(() => placesOf(people, sensors, entities, layout, level, registry), [people, sensors, entities, layout, level, registry])
  const plan = useMemo(() => (level ? planPeople({ level, entities, registry, alarm, now, residents, beds, places, apartment }) : null), [level, entities, registry, alarm, now, residents, beds, places, apartment])
  const stairs = useMemo(() => (layout && level ? stairsPoint(layout.levels, level) : null), [layout, level])
  // Names above the heads: of a household the user set up and of Home Assistant's people (not "Person 1")
  const nameKey = people.map((p) => (household || p.entity ? p.name.trim() : '')).join('\u0001')
  return { plan, level, apartment, people, stairs, nameKey }
}
