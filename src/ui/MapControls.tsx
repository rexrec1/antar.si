import { formatThickness, useUnits, type Units } from '@/model/units'
import { Box, BrickWall, Check, CircleHelp, Ellipsis, Hand, History, House, type LucideIcon, Map, Minus, PanelRightClose, PanelRightOpen, Plus, Rotate3d, RotateCcw, RotateCw, Tag, Thermometer, Users, Warehouse, X } from 'lucide-react'
import { Fragment, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { cameraApi, type StreetKinds, toggleRoof, useView } from '@/scene/camera'
import { usePeoplePlan } from '@/scene/peoplePlan'
import { t, tn } from '@/i18n'
import { isApartment } from '@/model/apartment'
import { useLayout } from '@/model/layoutStore'
import HouseholdEditor from './HouseholdEditor'
import { toggleLog, useLog } from './logState'
import { usePanel } from './panelState'
import { usePeoplePanel } from './peoplePanelState'
import { Switch } from './Switch'
import { toggleHeat, useHeatKind } from './useHeat'
import { useShort, useWide } from './useWide'

// Key names (Q, F, Esc, ...) stay untranslated
const KEYS: [string, string][] = [
  [t('Left click + drag'), t('Rotate (the hand button above switches it to pan)')],
  [t('Right or middle click + drag'), t('Pan')],
  [t('Space + drag'), t('Pan (even over an item)')],
  [t('⌥ or ⇧ + left drag'), t('Rotate (in hand mode)')],
  [t('Trackpad: two fingers sideways'), t('Rotate')],
  [t('Wheel / pinch'), t('Zoom (toward the cursor)')],
  [t('WASD / arrow keys'), t('Pan (faster with ⇧)')],
  ['Q / E', t('Rotate 45°')],
  ['+ / -', t('Zoom in / out')],
  [t('Double click'), t('Focus on a room or item')],
  ['F', t('Focus on the selected room or the home')],
  ['H', t('Heat map')],
  ['Esc', t('Leave placement, the tool or the selection')],
]

/** Steps the arrow keys move an item by, also with Shift (App.tsx) */
const editKeys = (units: Units): [string, string][] => {
  const steps = { step: formatThickness(0.05, units), large: formatThickness(0.25, units) }
  return [
  [t('Drag a card from the bottom bar'), t('Place it (green fits, red does not)')],
  [t('Click a card, then the scene'), t('Click to place; several in a row with ⇧')],
  [t('Right click'), t('Cancel placement')],
  [t('Drag an item'), t('Move it (wall items stick to the wall)')],
  [t('Select a room, then drag'), t('Move the room with its contents')],
  [t('Arrow keys'), t('Nudge the selected item {step} ({large} with ⇧); a wall item moves ← → along the wall, ↑ ↓ up / down', steps)],
  ['R / ⇧R', t('Rotate 90° (the placement ghost or the selection)')],
  ['Page Up / Page Down', t('Move the selected wall item {step} up / down ({large} with ⇧); you can also drag the arrow next to it', steps)],
  ['Delete', t('Delete (a selected room goes with its contents)')],
  [t('Area select tool + drag'), t('Select the rooms and items in the area; Delete removes them all')],
  ['⌘Z / ⇧⌘Z', t('Undo / redo')],
]
}

function Help({ onClose }: { onClose: () => void }) {
  const units = useUnits()
  return (
    <div className="glass pop-in absolute right-[calc(100%+8px)] top-0 max-h-[calc(100dvh-10.5rem)] w-[320px] overflow-y-auto overscroll-contain rounded-3xl p-4">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-[13px] font-semibold">{t('Controls')}</p>
        <button type="button" onClick={onClose} className="grid size-11 place-items-center rounded-full text-ink-2 hover:bg-surface-2" title={t('Close')}>
          <X size={17} />
        </button>
      </div>
      {[
        [t('Navigation'), KEYS],
        [t('In edit mode'), editKeys(units)],
      ].map(([title, rows]) => (
        <div key={title as string} className="mb-2.5 last:mb-0">
          <p className="mb-1 text-[12px] font-semibold text-ink-3">{title as string}</p>
          <dl className="grid gap-1">
            {(rows as [string, string][]).map(([k, v]) => (
              <div key={k} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-2 text-[12px]">
                <dt className="font-semibold text-ink">{k}</dt>
                <dd className="m-0 text-ink-2">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  )
}

const MODE_LABEL = { home: t('At home'), sleep: t('Asleep'), away: t('Out') } as const

/** Kinds of street life that turn on and off separately (scene/StreetLife.tsx) */
const STREET_ROWS: [keyof StreetKinds, string][] = [
  ['cars', t('Passing cars')],
  ['walkers', t('Pedestrians and dog walkers')],
  ['kids', t('Children at the playground')],
]

/**
 * People in the home (scene/People.tsx, model/people.ts): show / hide, the household and the pets (ui/HouseholdEditor.tsx:
 * names, genders, beds) and the current state: mode, how many people, rooms with motion. Next to the tool column on wide
 * screens; a sheet at the bottom on phones and tablets (`sheet`, opened from the top bar's "More" menu).
 */
function PeoplePanel({ onClose, sheet = false }: { onClose: () => void; sheet?: boolean }) {
  const show = useView((s) => s.people)
  const setShow = useView((s) => s.setPeople)
  const street = useView((s) => s.street)
  const setStreet = useView((s) => s.setStreet)
  const { plan, level, people } = usePeoplePlan()
  const out = (plan?.out ?? []).map((i) => people[i]?.name).filter(Boolean)
  const nameOf = (id: string) => level?.rooms.find((r) => r.id === id)?.name
  const names = (plan?.active ?? []).map((id) => nameOf(id) && (plan?.desk.includes(id) ? t('{room} (at the computer)', { room: nameOf(id)! }) : nameOf(id))).filter(Boolean)
  const litNames = (plan?.lit ?? []).map(nameOf).filter(Boolean)
  const seg = (on: boolean) => `min-h-9 pointer-coarse:min-h-11 flex-1 rounded-lg text-[12.5px] font-semibold ${on ? 'bg-brand text-on-brand' : 'bg-surface-2 text-ink-2 hover:text-ink'}`
  return (
    <div
      className={`glass grid grid-cols-[minmax(0,1fr)] gap-3 overflow-y-auto overscroll-contain rounded-3xl p-4 ${
        sheet
          ? 'absolute inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] mx-auto max-h-[min(85dvh,calc(100dvh-1rem))] max-w-[460px]'
          : 'pop-in absolute right-[calc(100%+8px)] top-0 max-h-[calc(100dvh-10.5rem)] w-[350px]'
      }`}
      id="people-panel"
      role={sheet ? 'dialog' : undefined}
      aria-label={sheet ? t('People') : undefined}
      onPointerDown={sheet ? (e) => e.stopPropagation() : undefined}
    >
      <div className="flex items-center justify-between">
        <p className="text-[13px] font-semibold">{t('People')}</p>
        <button type="button" id="people-close" onClick={onClose} className="grid size-11 place-items-center rounded-full text-ink-2 hover:bg-surface-2" title={t('Close')} aria-label={t('Close')}>
          <X size={17} />
        </button>
      </div>
      <div className="flex gap-1.5">
        <button type="button" className={seg(show)} onClick={() => setShow(true)}>
          {t('Show')}
        </button>
        <button type="button" className={seg(!show)} onClick={() => setShow(false)}>
          {t('Hide')}
        </button>
      </div>
      <HouseholdEditor />
      {plan && (
        <p className="rounded-xl bg-surface-2 px-3 py-2 text-[12px] leading-relaxed text-ink-2" id="people-status">
          <b className="text-ink">{MODE_LABEL[plan.mode]}</b> · {plan.count ? tn(plan.count, '{count} person', '{count} people') : t('nobody home')}
          {plan.count && out.length ? ` · ${t('away: {names}', { names: out.join(', ') })}` : ''}
          {' · '}
          {names.length ? t('activity: {rooms}', { rooms: names.join(', ') }) : t('no activity right now')}
          {litNames.length ? ` · ${t('lights on: {rooms}', { rooms: litNames.join(', ') })}` : ''}
        </p>
      )}
      <p className="text-[11px] leading-relaxed text-ink-3">
        {t(
          'With the alarm set to Away everyone is out; set to Night (or with no motion between 23:00 and 07:00) everyone is in bed. Someone is in every room with motion or a light just turned on (20 min) and leaves when the light goes off. Someone sits at a computer that is on (Ping). With activity in more rooms at once the number of people grows up to 3. Shown in view mode.',
        )}{' '}
        {t('People from Home Assistant are shown while they are home; when a sensor knows their room (Bermuda, ESPresense), they are in it.')}
      </p>
      <div className="grid gap-2 border-t border-line pt-3" id="street-panel">
        <span className="text-[12px] font-semibold text-ink-2">{t('Outside')}</span>
        {STREET_ROWS.map(([k, label]) => (
          <div key={k} className="flex items-center justify-between gap-3">
            <span className={`text-[12.5px] ${street[k] ? 'text-ink' : 'text-ink-3'}`}>{label}</span>
            <Switch id={`street-${k}`} on={street[k]} onChange={() => setStreet(k, !street[k])} label={label} />
          </div>
        ))}
        <p className="text-[11px] leading-relaxed text-ink-3">
          {t(
            'On a plan with a road a car passes now and then; pedestrians and people walking a dog on a leash use the sidewalk; children play at the playground during the day. Less at night, no children in the rain. What you turn off disappears at once.',
          )}
        </p>
      </div>
    </div>
  )
}

const closePeople = () => usePeoplePanel.getState().setOpen(false)

/** The People panel on phones and tablets: a sheet over the scene; a tap beside it or Esc closes it */
function PeopleSheet({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/25" id="people-sheet" onPointerDown={onClose}>
      <PeoplePanel onClose={onClose} sheet />
    </div>,
    document.body,
  )
}

interface Tool {
  key: string
  Icon: LucideIcon
  /** Short name (the list on short screens) */
  label: string
  /** What it does, with its key */
  title: string
  onClick: () => void
  /** On or off; undefined for buttons that do one thing */
  on?: boolean
  id?: string
}

/** The tools, in groups; `main` ones stay in the column on short screens, the others move into a list behind "More" */
function useTools() {
  const plan = useView((s) => s.plan)
  const leftDrag = useView((s) => s.leftDrag)
  const innerWalls = useView((s) => s.innerWalls)
  const roof = useView((s) => s.roof)
  const labels = useView((s) => s.labels)
  // A flat (apartment mode) has no roof, so no roof button either
  const flat = useLayout((s) => isApartment(s.layout))
  const edit = useLayout((s) => s.mode === 'edit')
  const heat = useHeatKind()
  const log = useLog((s) => s.open)
  const V = useView.getState
  const home: Tool[] = [
    { key: 'house', Icon: House, label: t('Whole home'), title: t('Whole home (F)'), onClick: () => V().request({ kind: 'house' }) },
    { key: 'plan', Icon: plan ? Box : Map, label: t('Plan view'), title: plan ? t('3D view') : t("Plan view (bird's-eye)"), onClick: () => V().setPlan(!plan), on: plan },
  ]
  if (!flat)
    // Roof: hide / show with one click (scene/roof.ts > toggleRoof); Automatic is in the floor menu
    home.push({
      key: 'roof',
      id: 'roof-toggle',
      Icon: Warehouse,
      label: t('Roof'),
      title: roof === 'off' ? t('Roof removed. Click to bring it back (visible from afar, lifts as you come closer) (T)') : t('Remove the roof completely (T)'),
      onClick: () => toggleRoof(),
      on: roof !== 'off',
    })
  if (!edit) home.push({ key: 'heat', id: 'heat-toggle', Icon: Thermometer, label: t('Heat map'), title: t('Heat map: every room in the color of its temperature or humidity (H)'), onClick: toggleHeat, on: heat !== null })
  if (!edit) home.push({ key: 'log', id: 'log-toggle', Icon: History, label: t('House log'), title: t('House log: what happened at home, and the home as it was then (L)'), onClick: toggleLog, on: log })
  const camera: Tool[] = [
    { key: 'in', Icon: Plus, label: t('Zoom in'), title: t('Zoom in (+)'), onClick: cameraApi.zoomIn },
    { key: 'out', Icon: Minus, label: t('Zoom out'), title: t('Zoom out (-)'), onClick: cameraApi.zoomOut },
    { key: 'left', Icon: RotateCcw, label: t('Rotate left'), title: t('Rotate left (Q)'), onClick: () => cameraApi.rotate(45) },
    { key: 'right', Icon: RotateCw, label: t('Rotate right'), title: t('Rotate right (E)'), onClick: () => cameraApi.rotate(-45) },
  ]
  // What a left drag does: pan or rotate (remembered)
  const drag: Tool[] = [
    { key: 'rotate', Icon: Rotate3d, label: t('Drag to rotate'), title: t('Left drag: rotate (to pan, drag with the right button or with Space held)'), onClick: () => V().setLeftDrag('rotate'), on: leftDrag === 'rotate' },
    { key: 'pan', Icon: Hand, label: t('Drag to pan'), title: t('Left drag: pan (to rotate, use the right button or ⌥ / ⇧)'), onClick: () => V().setLeftDrag('pan'), on: leftDrag === 'pan' },
  ]
  const look: Tool[] = [
    {
      key: 'walls',
      Icon: BrickWall,
      label: t('Low inner walls'),
      title: innerWalls === 'full' ? t('Inner walls at full height (they hide what is behind). Click: low, like a sketch') : t('Inner walls low (sketch). Click: full height'),
      onClick: () => V().setInnerWalls(innerWalls === 'full' ? 'low' : 'full'),
      on: innerWalls === 'low',
    },
    // Room names in view mode (remembered); edit mode always shows them
    {
      key: 'labels',
      id: 'labels-toggle',
      Icon: Tag,
      label: t('Room names'),
      title: labels ? t('Room names are shown. Click to hide them (edit mode always shows them)') : t('Room names are hidden. Click to show them'),
      onClick: () => V().setLabels(!labels),
      on: labels,
    },
  ]
  return { home, camera, drag, look }
}

const toolBtn = (on?: boolean) => `grid size-10 touch-manipulation place-items-center rounded-full transition-colors pointer-coarse:size-11 ${on ? 'bg-brand-50 text-brand' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'}`

function ToolButton({ tool }: { tool: Tool }) {
  return (
    <button type="button" id={tool.id} className={toolBtn(tool.on)} onClick={tool.onClick} title={tool.title} aria-pressed={tool.on}>
      <tool.Icon size={18} />
    </button>
  )
}

/** A row of the list behind "More": icon, name, a check when it is on */
function ToolRow({ tool }: { tool: Tool }) {
  return (
    <button type="button" id={tool.id} title={tool.title} aria-pressed={tool.on} onClick={tool.onClick} className="flex min-h-11 w-full touch-manipulation items-center gap-3 rounded-xl px-2.5 text-left text-[13.5px] font-medium hover:bg-surface-2">
      <tool.Icon size={18} className={tool.on ? 'text-brand' : 'text-ink-2'} />
      <span className="flex-1">{tool.label}</span>
      {tool.on && <Check size={17} className="text-brand" />}
    </button>
  )
}

const Line = () => <div className="mx-2 my-1 h-px bg-line" />

export default function MapControls() {
  const { home, camera, drag, look } = useTools()
  /** What is open beside the column: the key list, or the tools that did not fit */
  const [open, setOpen] = useState<'help' | 'more' | null>(null)
  // Shared with the top bar's "More" menu, which opens it on narrow screens (ui/peoplePanelState.ts)
  const people = usePeoplePanel((s) => s.open)
  const wide = useWide()
  const short = useShort(useLayout((s) => s.mode))
  const panelOpen = usePanel((s) => s.open)
  const show = (what: 'help' | 'more') => {
    closePeople()
    setOpen((o) => (o === what ? null : what))
  }
  const help: Tool = { key: 'help', Icon: CircleHelp, label: t('Controls and shortcuts'), title: t('Controls and shortcuts'), onClick: () => show('help'), on: open === 'help' }
  return (
    // Left of the right panel; moves with it when the panel closes or narrows (ui/panelState.ts, --panel)
    <div className="pointer-events-auto absolute right-4 top-4 z-30 hidden transition-[right] duration-200 ease-out wide:right-(--panel) wide:block">
      <div className="glass flex flex-col gap-0.5 rounded-full p-1" data-tools>
        {/* Close / open the right panel (P) */}
        <button
          type="button"
          id="panel-toggle"
          className={toolBtn(!panelOpen)}
          onClick={() => usePanel.getState().toggle()}
          title={panelOpen ? t('Close the right panel (P); drag its edge to make it narrower or wider') : t('Open the right panel (P)')}
          aria-pressed={panelOpen}
        >
          {panelOpen ? <PanelRightClose size={18} /> : <PanelRightOpen size={18} />}
        </button>
        <Line />
        {home.map((x) => (
          <ToolButton key={x.key} tool={x} />
        ))}
        {!short &&
          [camera, drag, look].map((group) => (
            <Fragment key={group[0].key}>
              <Line />
              {group.map((x) => (
                <ToolButton key={x.key} tool={x} />
              ))}
            </Fragment>
          ))}
        <Line />
        <button
          type="button"
          className={toolBtn(people)}
          onClick={() => {
            usePeoplePanel.getState().setOpen(!people)
            setOpen(null)
          }}
          title={t('People: at home and outside (cars, pedestrians)')}
          aria-pressed={people}
        >
          <Users size={18} />
        </button>
        {short ? (
          <button type="button" id="tools-more" className={toolBtn(open === 'more')} onClick={() => show('more')} title={t('More')} aria-expanded={open === 'more'}>
            <Ellipsis size={18} />
          </button>
        ) : (
          <ToolButton tool={help} />
        )}
      </div>
      {open === 'more' && short && (
        <div className="pop-in glass absolute right-[calc(100%+8px)] top-0 grid max-h-[calc(100dvh-10.5rem)] w-60 overflow-y-auto overscroll-contain rounded-3xl p-2" id="tools-list">
          {[look, drag, camera].map((group) => (
            <Fragment key={group[0].key}>
              {group.map((x) => (
                <ToolRow key={x.key} tool={x} />
              ))}
              <Line />
            </Fragment>
          ))}
          <ToolRow tool={help} />
        </div>
      )}
      {open === 'help' && <Help onClose={() => setOpen(null)} />}
      {people && wide && <PeoplePanel onClose={closePeople} />}
      {people && !wide && <PeopleSheet onClose={closePeople} />}
    </div>
  )
}
