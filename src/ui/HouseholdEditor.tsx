import { BedDouble, Cat, Dog, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { t } from '@/i18n'
import { CATALOG, OPTIONS, sizeOf } from '@/model/catalog'
import { activeLevel, levelName, useLayout } from '@/model/layoutStore'
import { bedChoices, MAX_PETS, MAX_RESIDENTS, newResident, PET_BEDS, petHome, petsOf, residentsOf, type BedChoice } from '@/model/residents'
import type { Gender, Item, Layout, Level, Resident } from '@/model/types'
import { useView } from '@/scene/camera'

/*
 * Household editor in the People panel (ui/MapControls.tsx): who lives in the home (Layout.household: name, gender and
 * bed of each person, up to MAX_RESIDENTS) and the pets (cat and dog items on every floor: name, coat or breed, bed). The
 * first change turns the default household (the size chosen earlier, model/residents.ts > residentsOf) into the plan's own.
 * Saved with the plan: synced to Home Assistant, in backups and plan files; every change is one undo step.
 */

const field = 'min-w-0 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[13px] outline-none focus:border-brand'
const iconBtn = 'grid size-8 shrink-0 place-items-center rounded-lg text-ink-3 hover:bg-surface hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent'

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

function PersonRow({ person, index, count, beds, floors, onChange, onRemove }: { person: Resident; index: number; count: number; beds: BedChoice[]; floors: boolean; onChange: (p: Resident) => void; onRemove: () => void }) {
  const seg = (on: boolean) => `min-h-8 px-2.5 text-[12px] font-semibold ${on ? 'bg-brand text-white' : 'bg-surface text-ink-2 hover:text-ink'}`
  const gender = (g: Gender) => g !== person.gender && onChange({ ...person, gender: g })
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5 rounded-xl bg-surface-2 p-2" id={`resident-${index}`}>
      <div className="flex items-center gap-1.5">
        <NameField id={`resident-name-${index}`} label={t('Name')} value={person.name} placeholder={t('Name')} onSave={(name) => onChange({ ...person, name })} />
        <div className="flex shrink-0 overflow-hidden rounded-lg border border-line" role="group" aria-label={t('Gender')}>
          <button type="button" id={`resident-female-${index}`} className={seg(person.gender === 'female')} aria-pressed={person.gender === 'female'} onClick={() => gender('female')}>
            {t('Woman')}
          </button>
          <button type="button" id={`resident-male-${index}`} className={seg(person.gender === 'male')} aria-pressed={person.gender === 'male'} onClick={() => gender('male')}>
            {t('Man')}
          </button>
        </div>
        <button type="button" className={iconBtn} onClick={onRemove} disabled={count <= 1} title={t('Remove')} aria-label={t('Remove')}>
          <Trash2 size={14} />
        </button>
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
  const count = useView((s) => s.residents)
  const names = useView((s) => s.names)
  const setNames = useView((s) => s.setNames)
  const people = useMemo(() => residentsOf(layout, count), [layout, count])
  const beds = useMemo(() => bedChoices(layout, ['bed']), [layout])
  const pets = useMemo(() => petsOf(layout), [layout])
  if (!layout) return null
  const floors = layout.levels.length > 1
  const save = (next: Resident[]) => setHousehold(next)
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
  const addBtn = 'flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-surface-2 text-[12.5px] font-semibold text-ink-2 hover:text-ink disabled:opacity-40'
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3" id="household-editor">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
        <span className="text-[12px] font-semibold text-ink-2">{t('Household')}</span>
        {people.map((p, i) => (
          <PersonRow
            key={p.id}
            person={p}
            index={i}
            count={people.length}
            beds={beds}
            floors={floors}
            onChange={(next) => save(people.map((q) => (q.id === p.id ? next : q)))}
            onRemove={() => save(people.filter((q) => q.id !== p.id))}
          />
        ))}
        <button type="button" id="resident-add" className={addBtn} disabled={people.length >= MAX_RESIDENTS} onClick={() => save([...people, newResident(people.length)])}>
          <Plus size={15} />
          {t('Add a person')}
        </button>
        {!beds.length && <p className="text-[11px] leading-relaxed text-ink-3">{t('Add beds in edit mode (Furniture) to choose where everyone sleeps.')}</p>}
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
      <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
        <span className={`text-[12.5px] ${names ? 'text-ink' : 'text-ink-3'}`}>{t('Names above people and pets')}</span>
        <button
          type="button"
          id="names-toggle"
          role="switch"
          aria-checked={names}
          aria-label={t('Names above people and pets')}
          onClick={() => setNames(!names)}
          className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${names ? 'bg-brand' : 'bg-line'}`}
        >
          <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-[left] ${names ? 'left-[18px]' : 'left-0.5'}`} />
        </button>
      </div>
    </div>
  )
}
