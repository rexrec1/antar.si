import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { hasDemoExtras, isDemoExtra } from '@/ha/demoSource'
import { useHa } from '@/ha/store'
import type { Entities, HaRegistry, HassEntity } from '@/ha/types'
import { t } from '@/i18n'
import { useLayout } from '@/model/layoutStore'
import { householdOf, isAway, nameOfPerson, personEntities, roomOfPerson, roomSensors, zoneOf } from '@/model/persons'
import { residentsOf } from '@/model/residents'
import type { Resident } from '@/model/types'
import { useView } from '@/scene/camera'

/*
 * The household as shown: the plan's people (Layout.household) with Home Assistant's people added by themselves
 * (model/persons.ts), and where each of them is. For the people in the scene (scene/People.tsx), the People panel, the
 * info tiles and the Dashboard.
 */

/** The people of the open home: while the sample home is open only its own family, never the people of the connected Home Assistant */
const peopleHere = (entities: Entities, registry: HaRegistry | null) => {
  const all = personEntities(entities, registry)
  return hasDemoExtras() ? all.filter((e) => isDemoExtra(e.entity_id)) : all
}

export function useHousehold() {
  const household = useLayout((s) => s.layout?.household)
  const count = useView((s) => s.residents)
  const auto = useView((s) => s.autoPeople)
  const persons = useHa(useShallow((s) => peopleHere(s.entities, s.registry)))
  const people = useMemo(() => (auto ? householdOf(household, count, persons) : residentsOf({ household }, count)), [auto, household, count, persons])
  return { people, persons, household }
}

/** Sensors that may name the room of each linked person (by person entity); worked out again only when entities come or go */
export function useRoomSensors(people: Resident[], persons: HassEntity[]) {
  const registry = useHa((s) => s.registry)
  const total = useHa((s) => Object.keys(s.entities).length)
  // Only what the search reads: which people are linked and their trackers (a moving phone changes the person's attributes all the time)
  const key = people.map((p) => (p.entity ? `${p.entity}=${JSON.stringify(persons.find((e) => e.entity_id === p.entity)?.attributes.device_trackers ?? '')}` : '')).join('|')
  return useMemo(() => {
    void key
    void total
    const { entities } = useHa.getState()
    return Object.fromEntries(people.flatMap((p) => (p.entity && entities[p.entity] ? [[p.entity, roomSensors(entities[p.entity], entities, registry)]] : [])))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, total, registry])
}

export interface Whereabouts {
  person: Resident
  /** Their person entity; undefined for someone Home Assistant does not follow */
  entity?: HassEntity
  away: boolean
  /** "At home", "Away", a zone's name or the room they are in; empty when Home Assistant does not know */
  label: string
  /** Address of their photo */
  photo: string | null
}

/** Address of a person's photo (entity_picture is a path on the Home Assistant server) */
function photoOf(entity: HassEntity | undefined, url?: (path: string) => string) {
  const picture = entity?.attributes.entity_picture
  if (typeof picture !== 'string' || !picture) return null
  return /^(https?:|data:)/.test(picture) ? picture : (url?.(picture) ?? null)
}

/**
 * Who is home: every person of the household with their state in words and their photo. everyone: also the people of Home
 * Assistant who are not in the household (removed from it, or too many), for the Dashboard.
 */
export function useWhereabouts(everyone = false): Whereabouts[] {
  const { people: household, persons } = useHousehold()
  const people = useMemo(
    () => (everyone ? [...household.filter((p) => p.entity), ...persons.filter((e) => !household.some((p) => p.entity === e.entity_id)).map((e): Resident => ({ id: e.entity_id, name: nameOfPerson(e), gender: 'female', entity: e.entity_id }))] : household),
    [everyone, household, persons],
  )
  const layout = useLayout((s) => s.layout)
  const registry = useHa((s) => s.registry)
  const source = useHa((s) => s.source)
  const sensors = useRoomSensors(people, persons)
  const ids = useMemo(() => [...new Set(Object.values(sensors).flat())], [sensors])
  const rooms = useHa(useShallow((s) => ids.map((id) => s.entities[id]?.state)))
  return useMemo(() => {
    void rooms
    const { entities } = useHa.getState()
    return people.map((person) => {
      const entity = person.entity ? persons.find((e) => e.entity_id === person.entity) : undefined
      const away = isAway(entity)
      const at = entity && !away ? roomOfPerson(sensors[entity.entity_id] ?? [], entities, layout, registry) : null
      const known = entity && !['unknown', 'unavailable'].includes(entity.state)
      return {
        person,
        entity,
        away,
        label: !known ? '' : (zoneOf(entity) ?? (away ? t('Away') : (at?.room.name ?? t('At home')))),
        photo: photoOf(entity, source?.url),
      }
    })
  }, [people, persons, sensors, rooms, layout, registry, source])
}
