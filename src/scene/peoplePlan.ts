import { useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useShownNow, useShownTime } from '@/ha/shownTime'
import { ofDomain } from '@/ha/states'
import { useHa } from '@/ha/store'
import { isApartment } from '@/model/apartment'
import { boundThings, homeAlarm } from '@/model/bindings'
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
  const registry = useHa((s) => s.registry)
  // Clock for the wait after motion ends and for bedtime (every 15 s). In the house log it is the moment that is looked at
  const now = useShownNow(15_000)
  const past = useShownTime((s) => s.at !== null)
  const [pace, setPace] = useState(() => Date.now())
  useEffect(() => {
    if (!past) return
    const id = window.setInterval(() => setPace(Date.now()), 15_000)
    return () => window.clearInterval(id)
  }, [past])
  const alarm = useHa((s) => homeAlarm(s.entities, layout?.levels)?.state)
  const apartment = useLayout((s) => isApartment(s.layout))
  // Home or away, and the room a presence sensor sees them in (model/persons.ts)
  const sensors = useRoomSensors(people, persons)
  const seen = useHa(useShallow((s) => Object.values(sensors).flatMap((ids) => ids.map((id) => s.entities[id]?.state))))
  const places = useMemo(() => {
    void [persons, seen]
    return placesOf(people, sensors, useHa.getState().entities, layout, level, registry)
  }, [people, persons, sensors, seen, layout, level, registry])
  // What people go by: the things of this floor, motion and computers, lights that are not in the plan
  const things = useHa((s) => boundThings(s.entities, level))
  const contacts = useHa((s) => ofDomain(s.entities, 'binary_sensor'))
  const lights = useHa((s) => ofDomain(s.entities, 'light'))
  const plan = useMemo(() => {
    void [things, contacts, lights]
    return level ? planPeople({ level, entities: useHa.getState().entities, registry, alarm, now, pace: past ? pace : undefined, residents, beds, places, apartment }) : null
  }, [level, things, contacts, lights, registry, alarm, now, past, pace, residents, beds, places, apartment])
  const stairs = useMemo(() => (layout && level ? stairsPoint(layout.levels, level) : null), [layout, level])
  // Names above the heads: of a household the user set up and of Home Assistant's people (not "Person 1")
  const nameKey = people.map((p) => (household || p.entity ? p.name.trim() : '')).join('\u0001')
  return { plan, level, apartment, people, stairs, nameKey }
}
