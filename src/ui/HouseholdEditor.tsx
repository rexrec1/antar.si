import { BedDouble, Cat, Dog, Lock, Plus, Trash2, UserPlus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { msg, t } from '@/i18n'
import { CATALOG, OPTIONS, sizeOf } from '@/model/catalog'
import { activeLevel, levelName, useLayout } from '@/model/layoutStore'
import { nameOfPerson } from '@/model/persons'
import { bedChoices, MAX_PETS, MAX_RESIDENTS, newResident, PET_BEDS, petHome, petsOf, type BedChoice } from '@/model/residents'
import type { Gender, Item, Layout, Level, Resident } from '@/model/types'
import { useView } from '@/scene/camera'
import { PersonAvatar } from './PersonAvatar'
import { guarded, usePin } from './pin'
import { Switch } from './Switch'
import { useHousehold, useWhereabouts, type Whereabouts } from './useHousehold'

/*
 * Household editor in the People panel (ui/MapControls.tsx): who lives in the home (Layout.household: name, bed and what
 * each person is, a woman, a man, a teenage girl or boy, up to MAX_RESIDENTS) and the pets (cat and dog items on every floor: name, coat or breed, bed). Home
 * Assistant's people are in the list by themselves with their photo and whether they are home (model/persons.ts); someone
 * removed stays out until added back here. The first change turns the household shown into the plan's own. Saved with the
 * plan: synced to Home Assistant, in backups and plan files; every change is one undo step.
 */

const field = 'min-w-0 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[13px] outline-none focus:border-brand pointer-coarse:min-h-11'
const iconBtn = 'grid size-8 pointer-coarse:size-11 shrink-0 place-items-center rounded-lg text-ink-3 hover:bg-surface hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent'

/** Text field that saves when it loses focus or on Enter (one undo step per name, not per key); Escape restores it. */
function NameField({ id, value, placeholder, label, onSave }: { id: string; value: string; placeholder: string; label: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value)
  // a new value from the plan (undo, another device) replaces what is shown
  const [shown, setShown] = useState(value)
  if (shown !== value) {
    setShown(value)
    setV(value)
  }
  return (
    <input
      id={id}
      aria-label={label}
      value={v}
      maxLength={40}
      placeholder={placeholder}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v.trim() !== value && onSave(v.trim())}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          setV(value)
          e.currentTarget.blur()
        }
      }}
      className={`${field} w-0 flex-1`}
    />
  )
}

/** "Double bed · Bedroom · Floor 1": the bed's own name or its kind, its room, and its floor when the home has several */
function bedLabel(b: BedChoice, floors: boolean) {
  const own = b.item.name?.trim()
  const kind = b.item.kind === 'bed' ? (sizeOf('bed', b.item.len)[0] >= 1.3 ? t('Double bed') : t('Single bed')) : CATALOG[b.item.kind].label
  return [own || kind, b.room, floors ? levelName(b.level) : ''].filter(Boolean).join(' · ')
}

/** An on / off switch with its text on the left */
function SwitchRow({ id, label, on, onChange }: { id: string; label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="flex min-h-10 items-center justify-between gap-3">
      <span className={`text-[13px] ${on ? 'text-ink' : 'text-ink-3'}`}>{label}</span>
      <Switch id={id} on={on} onChange={() => onChange(!on)} label={label} />
    </div>
  )
}

/** What someone can be: their look (scene/humanLook.ts) follows from it */
const KINDS: { id: string; label: string; gender: Gender; age?: 'teen' }[] = [
  { id: 'female', label: msg('Woman'), gender: 'female' },
  { id: 'male', label: msg('Man'), gender: 'male' },
  { id: 'girl', label: msg('Teen girl'), gender: 'female', age: 'teen' },
  { id: 'boy', label: msg('Teen boy'), gender: 'male', age: 'teen' },
]

interface PersonRowProps {
  person: Resident
  /** Where Home Assistant sees them (nothing for someone it does not follow) */
  where?: Whereabouts
  index: number
  count: number
  beds: BedChoice[]
  floors: boolean
  onChange: (p: Resident) => void
  onRemove: () => void
}

function PersonRow({ person, where, index, count, beds, floors, onChange, onRemove }: PersonRowProps) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5 rounded-xl bg-surface-2 p-2" id={`resident-${index}`} data-person={person.entity}>
      {where?.entity && (
        <div className="flex items-center gap-2 px-0.5" id={`resident-where-${index}`}>
          <PersonAvatar name={person.name} photo={where.photo} index={index} away={where.away} dot className="size-8 text-[11px]" />
          <span className="min-w-0 flex-1 truncate text-[12px] text-ink-2" data-where>
            {where.label || t('Not known')}
          </span>
          <span className="shrink-0 rounded-full bg-brand-50 px-2 py-0.5 text-[10.5px] font-semibold text-brand-600">Home Assistant</span>
        </div>
      )}
      <div className="flex items-center gap-1.5">
        <NameField id={`resident-name-${index}`} label={t('Name')} value={person.name} placeholder={t('Name')} onSave={(name) => onChange({ ...person, name })} />
        <button type="button" className={iconBtn} onClick={onRemove} disabled={count <= 1} title={t('Remove')} aria-label={t('Remove')}>
          <Trash2 size={14} />
        </button>
      </div>
      <div className="grid grid-cols-4 overflow-hidden rounded-lg border border-line" role="group" aria-label={t('Appearance')}>
        {KINDS.map(({ id, label, gender, age }) => {
          const on = person.gender === gender && person.age === age
          return (
            <button
              key={id}
              type="button"
              id={`resident-${id}-${index}`}
              aria-pressed={on}
              title={t(label)}
              onClick={() => on || onChange({ ...person, gender, age })}
              className={`min-h-9 min-w-0 truncate px-1 text-[12px] font-semibold pointer-coarse:min-h-11 ${on ? 'bg-brand text-on-brand' : 'bg-surface text-ink-2 hover:text-ink'}`}
            >
              {t(label)}
            </button>
          )
        })}
      </div>
      <label className="flex items-center gap-2 text-ink-3" title={t('Bed they sleep in at night')}>
        <BedDouble size={15} className="shrink-0" />
        <select id={`resident-bed-${index}`} value={beds.some((b) => b.item.id === person.bed) ? person.bed : ''} onChange={(e) => onChange({ ...person, bed: e.target.value || undefined })} className={`${field} w-0 flex-1 cursor-pointer`} aria-label={t('Bed they sleep in at night')}>
          <option value="">{t('Any free bed')}</option>
          {beds.map((b) => (
            <option key={b.item.id} value={b.item.id}>
              {bedLabel(b, floors)}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

function PetRow({ pet, level, layout, floors, index }: { pet: Item; level: Level; layout: Layout; floors: boolean; index: number }) {
  const update = useLayout((s) => s.updateItemAnywhere)
  const remove = useLayout((s) => s.deleteItemAnywhere)
  const species = pet.kind === 'cat' ? 'cat' : 'dog'
  const opts = OPTIONS[pet.kind]
  // its beds are on its own floor (it lives there)
  const beds = useMemo(() => bedChoices(layout, PET_BEDS[species], level.id), [layout, species, level.id])
  const Icon = species === 'cat' ? Cat : Dog
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5 rounded-xl bg-surface-2 p-2" id={`pet-${index}`}>
      <div className="flex items-center gap-1.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface text-ink-2" title={CATALOG[pet.kind].label}>
          <Icon size={15} />
        </span>
        <NameField id={`pet-name-${index}`} label={t('Name')} value={pet.name ?? ''} placeholder={t('Name')} onSave={(name) => update(pet.id, { name: name || undefined })} />
        {opts?.variants && (
          <select id={`pet-variant-${index}`} value={pet.variant ?? opts.variantDef ?? ''} onChange={(e) => update(pet.id, { variant: e.target.value })} className={`${field} w-[122px] shrink-0 cursor-pointer`} aria-label={opts.variantLabel}>
            {opts.variants.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        )}
        <button type="button" className={iconBtn} onClick={() => remove(pet.id)} title={t('Remove')} aria-label={t('Remove')}>
          <Trash2 size={14} />
        </button>
      </div>
      <label className="flex items-center gap-2 text-ink-3" title={t('Where it sleeps')}>
        <BedDouble size={15} className="shrink-0" />
        <select id={`pet-bed-${index}`} value={beds.some((b) => b.item.id === pet.bed) ? pet.bed : ''} onChange={(e) => update(pet.id, { bed: e.target.value || undefined })} className={`${field} w-0 flex-1 cursor-pointer`} aria-label={t('Where it sleeps')}>
          <option value="">{t('Picks a bed itself')}</option>
          {beds.map((b) => (
            <option key={b.item.id} value={b.item.id}>
              {bedLabel(b, false)}
            </option>
          ))}
        </select>
      </label>
      {floors && <span className="pl-1 text-[11px] text-ink-3">{levelName(level)}</span>}
    </div>
  )
}

export default function HouseholdEditor() {
  const layout = useLayout((s) => s.layout)
  const level = useLayout((s) => activeLevel(s))
  const setHousehold = useLayout((s) => s.setHousehold)
  const names = useView((s) => s.names)
  const setNames = useView((s) => s.setNames)
  const auto = useView((s) => s.autoPeople)
  const setAuto = useView((s) => s.setAutoPeople)
  const { people, persons, household } = useHousehold()
  const where = useWhereabouts()
  const beds = useMemo(() => bedChoices(layout, ['bed']), [layout])
  const pets = useMemo(() => petsOf(layout), [layout])
  // A tablet with a PIN shows who is home to everyone, and changes the household only for those who know it (ui/pin.ts)
  const locked = usePin((s) => Boolean(s.saved) && !s.open)
  if (!layout) return null
  const floors = layout.levels.length > 1
  const save = (next: Resident[], ignored?: string[]) => setHousehold(next, ignored)
  const ignored = household?.ignored ?? []
  // Home Assistant's people who are not in the household: removed earlier, or not added because that is switched off
  const others = persons.filter((e) => !people.some((p) => p.entity === e.entity_id))
  const remove = (p: Resident) => save(people.filter((q) => q.id !== p.id), p.entity ? [...new Set([...ignored, p.entity])] : ignored)
  const addPerson = (id: string) => {
    const e = persons.find((q) => q.entity_id === id)
    if (e) save([...people, { ...newResident(people.length), name: nameOfPerson(e), entity: id }], ignored.filter((q) => q !== id))
  }
  const petsHere = level ? level.items.filter((i) => i.kind === 'cat' || i.kind === 'dog').length : 0
  const addPet = (kind: 'cat' | 'dog') => {
    const s = useLayout.getState()
    const home = level && petHome(level, kind)
    if (!home) return
    const keep = s.selection
    s.addItem(kind, home.x, home.z, 0, null, undefined, { variant: OPTIONS[kind]?.variantDef })
    // in view mode the new pet is not selected (its card would cover the panel)
    if (s.mode === 'view') useLayout.getState().select(keep)
  }
  const addBtn = 'flex min-h-9 pointer-coarse:min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-surface-2 text-[12.5px] font-semibold text-ink-2 hover:text-ink disabled:opacity-40'
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3" id="household-editor">
      {locked && (
        <button type="button" id="household-unlock" onClick={() => guarded(() => {})} className={`${addBtn} min-h-11`}>
          <Lock size={15} />
          {t('Enter the PIN to make changes')}
        </button>
      )}
      <fieldset disabled={locked} className="contents">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
          <span className="text-[12px] font-semibold text-ink-2">{t('Household')}</span>
          {people.map((p, i) => (
            <PersonRow
              key={p.id}
              person={p}
              where={where.find((w) => w.person.id === p.id)}
              index={i}
              count={people.length}
              beds={beds}
              floors={floors}
              onChange={(next) => save(people.map((q) => (q.id === p.id ? next : q)))}
              onRemove={() => remove(p)}
            />
          ))}
          {others.length > 0 && people.length < MAX_RESIDENTS && (
            <div className="flex flex-wrap gap-1.5" id="resident-others">
              {others.map((e) => (
                <button key={e.entity_id} type="button" data-add-person={e.entity_id} onClick={() => addPerson(e.entity_id)} className="flex min-h-9 pointer-coarse:min-h-11 items-center gap-1.5 rounded-full border border-dashed border-line px-3 text-[12px] font-semibold text-ink-2 hover:border-brand hover:text-brand">
                  <UserPlus size={14} />
                  {nameOfPerson(e)}
                </button>
              ))}
            </div>
          )}
          <button type="button" id="resident-add" className={addBtn} disabled={people.length >= MAX_RESIDENTS} onClick={() => save([...people, newResident(people.length)])}>
            <Plus size={15} />
            {t('Add a person')}
          </button>
          {!beds.length && <p className="text-[11px] leading-relaxed text-ink-3">{t('Add beds in edit mode (Furniture) to choose where everyone sleeps.')}</p>}
          {persons.length > 0 && <SwitchRow id="people-auto" label={t('Add people from Home Assistant by themselves')} on={auto} onChange={setAuto} />}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5 border-t border-line pt-3">
          <span className="text-[12px] font-semibold text-ink-2">{t('Pets')}</span>
          {pets.map(({ item, level: on }, i) => (
            <PetRow key={item.id} pet={item} level={on} layout={layout} floors={floors} index={i} />
          ))}
          <div className="flex gap-1.5">
            <button type="button" id="pet-add-cat" className={addBtn} disabled={!level?.rooms.length || petsHere >= MAX_PETS} onClick={() => addPet('cat')}>
              <Plus size={15} />
              <Cat size={15} />
              {t('Cat')}
            </button>
            <button type="button" id="pet-add-dog" className={addBtn} disabled={!level?.rooms.length || petsHere >= MAX_PETS} onClick={() => addPet('dog')}>
              <Plus size={15} />
              <Dog size={15} />
              {t('Dog')}
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-ink-3">{t('A new pet joins the floor you are viewing; move it in edit mode. Cat and dog beds are in the Pets tab of edit mode.')}</p>
        </div>
        <div className="border-t border-line pt-3">
          <SwitchRow id="names-toggle" label={t('Names above people and pets')} on={names} onChange={setNames} />
        </div>
      </fieldset>
    </div>
  )
}
