import { AppWindow, ArrowLeft, ArrowRight, CornerDownLeft, CornerDownRight, Paintbrush, Plus, Trash2 } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { useHa } from '@/ha/store'
import { t } from '@/i18n'
import { CATALOG, KITCHEN_COLORS, RESIZABLE, RESIZABLE2 } from '@/model/catalog'
import { backOnWall, roomAt } from '@/model/geometry'
import { armLength, BASE_UNITS, changeUnit, dropUnit, fitted, inLook, KITCHEN_LOOK, kitchenRuns, lookOfKitchen, ownLength, type PickedSection, putUnit, type RunId, roomFor, type Section, swapUnits, UNIT_D, type Units, unitsOf, WALL_UNITS, wallSections, wallTaken, withUnits } from '@/model/kitchen'
import { activeLevel, useLayout } from '@/model/layoutStore'
import { stairsWallRuns } from '@/model/stairs'
import type { Item, Kitchen } from '@/model/types'
import { Swatches } from './Swatches'
import { seg } from './cardStyles'
import { checkPatch, endToKeep, lengthPatch } from './itemPatch'
import { useKitchenPick } from './kitchenPick'
import { useWheelScrollX } from './useWheelScrollX'

/*
 * The sections of a kitchen counter, an island or a wall cabinet on its card (model/kitchen.ts): a drawing of its front, in its
 * own colors. A press on a section chooses it; below it stands what it can be, and it can be moved, taken away or get another one
 * beside it. Then the look of the fronts, for this piece or for the whole kitchen.
 */

/* ---------- drawings: front views in centimeters ---------- */

interface Colors {
  front: string
  top: string
  metal: string
  style?: Kitchen['front']
}
const METAL: Record<NonNullable<Kitchen['metal']>, string> = { black: '#26282c', steel: '#b9bec7', brass: '#b59a56' }
const GLASS = '#23272e'
const STEEL = '#c3c8d1'

/** Whether a color is dark: lines on it have to be light */
const isDark = (hex: string) => {
  const n = Number.parseInt(hex.slice(1), 16)
  return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 < 120
}
const lineOn = (hex: string) => (isDark(hex) ? 'rgb(255 255 255 / 0.34)' : 'rgb(0 0 0 / 0.26)')
const THIN = { vectorEffect: 'non-scaling-stroke', strokeWidth: 1 } as const

/** A front with its joint, and the handle where it has one */
function Panel({ x, y, w, h, c, pull }: { x: number; y: number; w: number; h: number; c: Colors; pull?: 'top' | 'left' | 'right' | 'low-left' | 'low-right' }) {
  const line = lineOn(c.front)
  const grip = c.style === 'handle' || c.style === 'shaker'
  const side = pull?.endsWith('left') ? x + 5 : x + w - 5
  const low = pull?.startsWith('low')
  return (
    <>
      <rect x={x} y={y} width={w} height={h} fill={c.front} stroke={line} {...THIN} />
      {c.style === 'shaker' && w > 14 && h > 14 && <rect x={x + 5} y={y + 5} width={w - 10} height={h - 10} fill="none" stroke={line} {...THIN} />}
      {grip && pull === 'top' && <line x1={x + w * 0.3} x2={x + w * 0.7} y1={y + Math.min(6, h / 2)} y2={y + Math.min(6, h / 2)} stroke={c.metal} {...THIN} strokeWidth={2.5} strokeLinecap="round" />}
      {grip && pull && pull !== 'top' && <line x1={side} x2={side} y1={low ? y + h - 20 : y + 6} y2={low ? y + h - 6 : y + 20} stroke={c.metal} {...THIN} strokeWidth={2.5} strokeLinecap="round" />}
    </>
  )
}
/** One door, or two where it is wide */
function Doors({ y, h, w, c, low }: { y: number; h: number; w: number; c: Colors; low?: boolean }) {
  if (w <= 65) return <Panel x={0} y={y} w={w} h={h} c={c} pull={low ? 'low-right' : 'right'} />
  return (
    <>
      <Panel x={0} y={y} w={w / 2} h={h} c={c} pull={low ? 'low-right' : 'right'} />
      <Panel x={w / 2} y={y} w={w / 2} h={h} c={c} pull={low ? 'low-left' : 'left'} />
    </>
  )
}
const Dash = ({ y, w, h }: { y: number; w: number; h: number }) => <rect x={2} y={y} width={w - 4} height={h} fill="none" stroke="currentColor" strokeDasharray="4 3" {...THIN} />

/** What stands on the floor: 88 high, and 26 above the worktop for a tap or a pot */
function BaseDrawing({ type, w, c }: { type: string; w: number; c: Colors }) {
  const line = lineOn(c.front)
  const mid = w / 2
  const pot = (
    <>
      <rect x={mid - 11} y={-11} width={22} height={11} rx={2} fill={STEEL} stroke="rgb(0 0 0 / 0.35)" {...THIN} />
      <path d={`M${mid - 15} -8H${mid - 11}M${mid + 11} -8H${mid + 15}M${mid - 3} -13H${mid + 3}`} stroke="#6d7480" {...THIN} strokeWidth={2} strokeLinecap="round" />
    </>
  )
  const oven = (y: number, h: number) => (
    <>
      <rect x={1} y={y} width={w - 2} height={h} rx={1.5} fill={GLASS} />
      <path d={`M${mid - w * 0.3} ${y + 13}H${mid + w * 0.3}`} stroke={c.metal === METAL.black ? STEEL : c.metal} {...THIN} strokeWidth={2.5} strokeLinecap="round" />
      <circle cx={mid - w * 0.28} cy={y + 5.5} r={1.8} fill={STEEL} />
      <circle cx={mid + w * 0.28} cy={y + 5.5} r={1.8} fill={STEEL} />
      <rect x={mid - 6} y={y + 3.5} width={12} height={4} rx={1} fill="#f08a3c" />
    </>
  )
  const drawing: Record<string, ReactNode> = {
    doors: <Doors y={4} h={74} w={w} c={c} />,
    drawers: [4, 21, 49].map((y, k) => <Panel key={y} x={0} y={y} w={w} h={[17, 28, 29][k]} c={c} pull="top" />),
    sink: (
      <>
        <path d={`M${mid} 1V-15a6 6 0 0 1 12 0v3`} fill="none" stroke={c.metal === METAL.black ? '#7d848f' : c.metal} {...THIN} strokeWidth={3} strokeLinecap="round" />
        <Doors y={4} h={74} w={w} c={c} />
        <rect x={mid - 20} y={1} width={40} height={3} fill="#8b929d" />
      </>
    ),
    hob: (
      <>
        {pot}
        <rect x={3} y={-0.5} width={w - 6} height={2.5} fill={GLASS} />
        <Panel x={0} y={4} w={w} h={37} c={c} pull="top" />
        <Panel x={0} y={41} w={w} h={37} c={c} pull="top" />
      </>
    ),
    range: (
      <>
        {pot}
        <rect x={3} y={-0.5} width={w - 6} height={2.5} fill={GLASS} />
        <Panel x={0} y={4} w={w} h={74} c={c} />
        {oven(8, 58)}
      </>
    ),
    oven: (
      <>
        <Panel x={0} y={4} w={w} h={74} c={c} />
        {oven(8, 58)}
      </>
    ),
    dishwasher: (
      <>
        <Panel x={0} y={4} w={w} h={74} c={c} pull="top" />
        <rect x={0.5} y={4.5} width={w - 1} height={4} fill={GLASS} />
        {[-9, 0, 9].map((x) => (
          <ellipse key={x} cx={mid + x} cy={42} rx={4} ry={13} fill="none" stroke={line} {...THIN} strokeWidth={2} />
        ))}
      </>
    ),
    wine: (
      <>
        <rect x={0} y={4} width={w} height={74} fill={GLASS} />
        {[18, 34, 50, 66].map((y, r) => [-9, 0, 9].map((x) => <circle key={`${x}${y}`} cx={mid + x * Math.min(1, w / 34)} cy={y} r={3.4} fill={r % 2 ? '#7c3b48' : '#5b7a63'} />))}
      </>
    ),
    open: (
      <>
        <Panel x={0} y={4} w={w} h={74} c={{ ...c, style: 'flat' }} />
        <rect x={4} y={9} width={w - 8} height={31} fill="rgb(0 0 0 / 0.3)" />
        <rect x={4} y={44} width={w - 8} height={31} fill="rgb(0 0 0 / 0.3)" />
        <path d={`M${mid - 9} 40v-9h9v9M${mid + 3} 40v-5h8v5M${mid - 8} 75v-7h16v7`} fill="#e9e2d6" />
      </>
    ),
    rack: (
      <>
        <rect x={0} y={4} width={w} height={74} fill={c.front} stroke={line} {...THIN} />
        {[5, 23.5, 42, 60.5].map((y) => (
          <g key={y}>
            <rect x={3} y={y + 1.5} width={w - 6} height={15} fill="rgb(0 0 0 / 0.3)" />
            <circle cx={mid} cy={y + 9} r={4} fill="#5b7a63" />
          </g>
        ))}
      </>
    ),
    bins: (
      <>
        <Panel x={0} y={4} w={w} h={74} c={c} pull="top" />
        <path d={`M${mid - 9} 32H${mid + 9}M${mid - 3} 32v-4h6v4M${mid - 7} 32l1.5 24h11l1.5 -24`} fill="none" stroke={line} {...THIN} strokeWidth={2} strokeLinejoin="round" />
      </>
    ),
    gap: <Dash y={6} w={w} h={80} />,
  }
  return (
    <svg viewBox={`0 -26 ${w} 114`} preserveAspectRatio="none" aria-hidden className="block size-full">
      {type !== 'gap' && <rect x={0} y={78} width={w} height={10} fill={c.front} stroke={line} {...THIN} />}
      {type !== 'gap' && <rect x={0} y={78} width={w} height={10} fill="rgb(0 0 0 / 0.38)" />}
      {drawing[type] ?? drawing.doors}
      <rect x={0} y={0} width={w} height={4} fill={c.top} stroke={lineOn(c.top)} {...THIN} />
    </svg>
  )
}

/** What hangs on the wall above it, 60 high */
function WallDrawing({ type, w, c }: { type: string; w: number; c: Colors }) {
  const line = lineOn(c.front)
  const mid = w / 2
  const cups = (y: number) => <path d={`M${mid - 13} ${y}v-9h8v9M${mid - 1} ${y}v-9h8v9M${mid + 10} ${y}v-5h6v5`} fill="#9fb6c4" stroke="rgb(0 0 0 / 0.25)" {...THIN} />
  const drawing: Record<string, ReactNode> = {
    door: <Doors y={0} h={60} w={w} c={c} low />,
    glass: (
      <>
        <rect x={0} y={0} width={w} height={60} fill={c.metal} />
        <rect x={3} y={3} width={w - 6} height={54} fill="#dbe7ec" />
        {cups(29)}
        {cups(56)}
        <path d={`M3 30H${w - 3}${w > 65 ? `M${mid} 0V60` : ''}`} stroke={c.metal} {...THIN} strokeWidth={2} />
      </>
    ),
    shelf: (
      <>
        {cups(25)}
        {cups(55)}
        <rect x={0} y={25} width={w} height={3.5} fill={c.front} stroke={line} {...THIN} />
        <rect x={0} y={55} width={w} height={3.5} fill={c.front} stroke={line} {...THIN} />
      </>
    ),
    hood: (
      <>
        <Doors y={0} h={50} w={w} c={c} low />
        <rect x={0} y={50} width={w} height={6} fill={STEEL} stroke="rgb(0 0 0 / 0.3)" {...THIN} />
        <path d={`M${mid - 12} 60q3 -3 0 -4M${mid} 60q3 -3 0 -4M${mid + 12} 60q3 -3 0 -4`} fill="none" stroke="currentColor" {...THIN} strokeWidth={1.5} />
      </>
    ),
    chimney: (
      <path d={`M${mid - 10} 0H${mid + 10}V34L${w - 3} 48V56H3V48L${mid - 10} 34Z`} fill={c.metal} stroke={lineOn(c.metal)} {...THIN} strokeLinejoin="round" />
    ),
    none: <Dash y={2} w={w} h={56} />,
  }
  return (
    <svg viewBox={`0 0 ${w} 60`} preserveAspectRatio="none" aria-hidden className="block size-full">
      {drawing[type] ?? drawing.door}
    </svg>
  )
}

/* ---------- the sections ---------- */

const NAMES: Record<string, string> = Object.fromEntries([...BASE_UNITS, ...WALL_UNITS])

/** Colors as the kind has them without a choice (scene/kit/kitchen.tsx) */
function colorsOf(item: Item): { base: Colors; wall: Colors } {
  const k = item.kitchen
  const look = lookOfKitchen(item)
  const metal = METAL[k?.metal ?? 'black']
  const top = look.top ?? '#efece7'
  const front = look.body ?? look.upper ?? '#e2dcd2'
  return { base: { front, top, metal, style: k?.front }, wall: { front: look.upper ?? front, top, metal, style: k?.front } }
}

/** Most sections a row can have */
const MOST = 12

/** Sections of a counter, an island or a wall cabinet: what they are, in which order, one more, one less */
export function KitchenUnits({ item }: { item: Item }) {
  const [side, setSide] = useState<RunId>('base')
  const picked = useKitchenPick((s) => (s.of === item.id ? s.section : null))
  const setPicked = (section: PickedSection | null) => useKitchenPick.getState().pick(item.id, section)
  const scroll = useWheelScrollX<HTMLDivElement>()
  const level = useLayout((s) => activeLevel(s))
  if (!level) return null
  const hung = item.kind === 'wallCabinet'
  const counter = item.kind === 'kitchenCounter'
  const units = unitsOf(level.items, item)
  const runs = hung ? [] : kitchenRuns(level.items, item)
  // The row that is shown: of the section that is picked (also with a press on it in the home), else the one chosen here
  const shown = picked?.row ?? side
  const row: RunId = runs.some((r) => r.id === shown) ? shown : 'base'
  const setTab = (id: RunId) => {
    setPicked(null)
    setSide(id)
  }
  const run = runs.find((r) => r.id === row)
  const main = row === 'base'
  // Away from a wall a counter has no wall cabinets (scene/ItemNode.tsx > free)
  const withWall = hung || (counter && main && backOnWall(level.rooms, item, stairsWallRuns(level.items)))
  const taken = counter ? wallTaken(level.items, item) : []
  const list = hung ? units.wall : units[row]
  const sel = picked && picked.row === row && picked.i < list.length && (!picked.up || withWall) ? picked : null
  const colors = colorsOf(item)
  const length = item.len ?? CATALOG[item.kind].size[0]

  const notice = (reason?: string) => useHa.setState({ notice: reason ?? t('There is no room for another element here.') })
  /** Changes the sections; a place below the worktop that is free may have something in it, so then the rules are asked */
  const apply = (next: Units, more: Partial<Item> = {}) => {
    const patch = { ...withUnits(item, next), ...more }
    const check = checkPatch(item, patch)
    if (!check.ok && ([...units.base, ...units.left, ...units.right].includes('gap') || Object.keys(more).length)) {
      notice(check.reason && t("This setting doesn't fit: {reason}", { reason: check.reason }))
      return false
    }
    useLayout.getState().updateItem(item.id, patch)
    return true
  }
  const setType = (type: string) => {
    if (!sel) return
    if (sel.up) apply({ ...units, wall: units.wall.map((k, n) => (n === sel.i ? type : k)) })
    else apply(changeUnit(units, row, sel.i, type))
  }
  const move = (by: number) => {
    if (!sel) return
    const next = hung ? { ...units, wall: swapUnits({ ...units, base: units.wall }, 'base', sel.i, sel.i + by).base } : swapUnits(units, row, sel.i, sel.i + by)
    if (apply(next)) setPicked({ ...sel, i: sel.i + by })
  }
  /** One more: the piece gets longer where there is room, else the others make room for it */
  const add = () => {
    const corners = run ? Number(run.corner.left) + Number(run.corner.right) : 0
    const at = sel ? sel.i + 1 : row === 'left' ? 0 : list.length
    const type = hung ? 'door' : list.every((k) => k === 'gap') ? 'gap' : 'drawers'
    const next = hung ? { ...units, wall: putUnit({ ...units, base: units.wall, wall: [] }, 'base', at, type).base } : putUnit(units, row, at, type)
    const more = hung ? length / units.wall.length : ownLength([type])
    const done = (patch: Partial<Item>, u = next) => {
      useLayout.getState().updateItem(item.id, { ...withUnits(item, u), ...patch })
      setPicked({ row, i: at, up: hung })
    }
    if (list.length >= MOST) return notice()
    if (main) {
      const fixed = item.variant === 'lLeft' ? (['left'] as const) : item.variant === 'lRight' ? (['right'] as const) : item.variant === 'u' ? [] : (['left', 'right'] as const)
      const to = Math.round((length + more) * 100) / 100
      if (to <= RESIZABLE[item.kind]!.max)
        for (const keep of fixed) {
          const patch = lengthPatch(item, length, to, keep)
          if (checkPatch(item, { ...withUnits(item, next), ...patch }).ok) return done(patch)
        }
      if ((hung ? length / (list.length + 1) >= 0.3 : roomFor(next[row], length - corners * UNIT_D)) && checkPatch(item, withUnits(item, next)).ok) return done({})
    } else {
      const arm = armLength(item.len2)
      const to = Math.round((arm + more) * 100) / 100
      const grown = { ...next, ...(row === 'left' ? { right: fitted(item, units, { len2: to }).right } : { left: fitted(item, units, { len2: to }).left }) }
      if (to <= RESIZABLE2.kitchenCounter!.max && checkPatch(item, { ...withUnits(item, grown), len2: to }).ok) return done({ len2: to }, grown)
      if (roomFor(next[row], arm - UNIT_D)) return done({})
    }
    notice()
  }
  /** One less: the piece gets shorter at its free end; between two walls the others take its place */
  const remove = () => {
    if (!sel || list.length < 2) return
    const next = hung ? { ...units, wall: dropUnit({ ...units, base: units.wall, wall: [] }, 'base', sel.i).base } : dropUnit(units, row, sel.i)
    setTab(row)
    if (!main) {
      const arm = Math.max(RESIZABLE2.kitchenCounter!.min, Math.round((armLength(item.len2) - run!.sections[sel.i].w) * 100) / 100)
      // Both arms of a U are as long as each other: the other one keeps its length
      return void (item.variant === 'u' ? apply(next) : apply(next, { len2: arm }))
    }
    const less = hung ? length / list.length : run!.sections[sel.i].w
    const to = Math.round((length - less) * 100) / 100
    const keep = item.variant === 'lLeft' ? 'left' : item.variant === 'lRight' ? 'right' : endToKeep(item, length)
    const between = item.variant === 'u' || (item.variant !== 'lLeft' && item.variant !== 'lRight' && keep == null && !checkPatch(item, lengthPatch(item, length, length + 0.06, 'left')).ok)
    if (between || to < RESIZABLE[item.kind]!.min) return void apply(next)
    useLayout.getState().updateItem(item.id, { ...withUnits(item, next), ...lengthPatch(item, length, to, keep ?? 'left') })
  }

  const over = counter && run ? wallSections(item, run, taken).slice(Number(run.corner.left), Number(run.corner.left) + units.wall.length) : []
  const sections: Pick<Section<string>, 'w' | 'type'>[] = hung ? units.wall.map((type) => ({ type, w: length / units.wall.length })) : run!.sections
  const rows: [RunId, string][] = [
    ['left', t('Left wall')],
    ['base', t('Back wall')],
    ['right', t('Right wall')],
  ]
  const choices = sel?.up ? WALL_UNITS.filter(([k]) => !hung || k !== 'none') : BASE_UNITS
  const now = sel ? (sel.up ? units.wall[sel.i] : units[row][sel.i]) : null
  return (
    <div className="grid gap-2.5" id="kitchen-units">
      <span className="text-[12px] font-semibold text-ink-2">{t('Elements')}</span>
      {runs.length > 1 && (
        <div className="flex gap-1.5" role="group" aria-label={t('Side of the kitchen')}>
          {rows
            .filter(([id]) => runs.some((r) => r.id === id))
            .map(([id, label]) => (
              <button key={id} type="button" data-kitchen-row={id} aria-pressed={row === id} className={seg(row === id)} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
        </div>
      )}
      <div ref={scroll} data-wheel-row="kitchen" className="scroll-slim flex justify-center-safe overflow-x-auto rounded-2xl bg-surface-2 px-2 pb-2 pt-2.5 text-ink-3">
        {run?.corner.left && <Corner Icon={CornerDownLeft} label={t('Left wall')} onOpen={() => setTab('left')} />}
        {sections.map((s, i) => {
          const cm = Math.round(s.w * 100)
          const blocked = withWall && !hung && taken.some((k) => k.a < run!.sections[i].x + s.w / 2 - 0.03 && k.b > run!.sections[i].x - s.w / 2 + 0.03)
          const up = hung ? units.wall[i] : over[i]?.type
          return (
            <div key={i} className="flex shrink-0 flex-col" style={{ flexGrow: s.w, flexBasis: Math.max(44, s.w * 80), maxWidth: Math.max(60, s.w * 120) }}>
              {withWall &&
                (blocked ? (
                  <span className="grid h-[54px] place-items-center opacity-60" title={t('Something else is on the wall here')}>
                    <AppWindow size={18} />
                  </span>
                ) : (
                  <Cell id={`wall:${i}`} on={sel?.up === true && sel.i === i} label={t('Above element {n}: {name}', { n: i + 1, name: NAMES[units.wall[i]] ?? '' })} h={hung ? 84 : 54} onPick={() => setPicked({ row, i, up: true })}>
                    <WallDrawing type={up ?? 'door'} w={cm} c={colors.wall} />
                  </Cell>
                ))}
              {!hung && (
                <Cell id={`${row}:${i}`} on={sel?.up === false && sel.i === i} label={t('Element {n}: {name}', { n: i + 1, name: NAMES[s.type] ?? '' })} h={104} onPick={() => setPicked({ row, i, up: false })}>
                  <BaseDrawing type={s.type} w={cm} c={colors.base} />
                </Cell>
              )}
            </div>
          )
        })}
        {run?.corner.right && <Corner Icon={CornerDownRight} label={t('Right wall')} onOpen={() => setTab('right')} />}
      </div>
      <div className="flex gap-1.5">
        <button type="button" id="unit-add" className={`${seg(false)} flex items-center justify-center gap-1.5`} onClick={add}>
          <Plus size={16} className="shrink-0" />
          <span className="truncate">{t('Add an element')}</span>
        </button>
        {sel && (
          <>
            <Small id="unit-left" label={t('Move to the left')} Icon={ArrowLeft} disabled={sel.i === 0 || (sel.up && !hung)} onPress={() => move(-1)} />
            <Small id="unit-right" label={t('Move to the right')} Icon={ArrowRight} disabled={sel.i === list.length - 1 || (sel.up && !hung)} onPress={() => move(1)} />
            <Small id="unit-remove" label={t('Remove this element')} Icon={Trash2} disabled={list.length < 2 || (sel.up && !hung)} onPress={remove} />
          </>
        )}
      </div>
      {!sel && <p className="text-[11px] leading-relaxed text-ink-3">{t('Press an element to change it, move it or take it away.')}</p>}
      {sel && (
        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={t('Type')}>
          {choices.map(([k, label]) => (
            <button
              key={k}
              type="button"
              data-unit-type={k}
              aria-pressed={now === k}
              onClick={() => setType(k)}
              className={`grid min-h-[74px] touch-manipulation justify-items-center gap-1 rounded-xl px-1 pb-1.5 pt-2 text-[11.5px] font-semibold leading-tight transition-colors ${now === k ? 'bg-brand-50 text-ink ring-2 ring-brand' : 'bg-surface-2 text-ink-2 hover:bg-line hover:text-ink'}`}
            >
              <span className={sel.up ? 'h-9 w-9' : 'h-11 w-7'}>{sel.up ? <WallDrawing type={k} w={60} c={colors.wall} /> : <BaseDrawing type={k} w={60} c={colors.base} />}</span>
              <span className="self-center text-center">{label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function Cell({ id, on, label, h, onPick, children }: { id: string; on: boolean; label: string; h: number; onPick: () => void; children: ReactNode }) {
  return (
    <button type="button" data-unit={id} aria-pressed={on} aria-label={label} title={label} onClick={onPick} style={{ height: h }} className={`relative block w-full touch-manipulation rounded-[5px] transition-shadow ${on ? 'z-10 ring-[3px] ring-brand' : 'hover:ring-2 hover:ring-line'}`}>
      {children}
    </button>
  )
}
/** The corner of an L or U: a press shows the row along the side wall */
function Corner({ Icon, label, onOpen }: { Icon: typeof CornerDownLeft; label: string; onOpen: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onOpen} className="mx-0.5 grid w-11 shrink-0 touch-manipulation place-items-center self-end rounded-[5px] border border-dashed border-ink-3/50 text-ink-3 hover:text-ink" style={{ height: 78 }}>
      <Icon size={18} />
    </button>
  )
}
function Small({ id, label, Icon, disabled, onPress }: { id: string; label: string; Icon: typeof Plus; disabled: boolean; onPress: () => void }) {
  return (
    <button type="button" id={id} aria-label={label} title={label} disabled={disabled} onClick={onPress} className="grid min-h-10 w-11 shrink-0 touch-manipulation place-items-center rounded-xl bg-surface-2 text-ink-2 transition-colors hover:bg-line hover:text-ink disabled:opacity-35 pointer-coarse:min-h-11">
      <Icon size={17} />
    </button>
  )
}

/* ---------- its look ---------- */

const FRONTS: [NonNullable<Kitchen['front']>, string][] = [
  ['flat', t('Flat fronts')],
  ['gloss', t('Glossy fronts')],
  ['handle', t('With handles')],
  ['shaker', t('Framed fronts')],
]
const METALS: [NonNullable<Kitchen['metal']>, string][] = [
  ['black', t('Black')],
  ['steel', t('Steel')],
  ['brass', t('Brass')],
]

/** Fronts, metal and the color of the wall cabinets, and one look for everything in the room that belongs to the kitchen */
export function KitchenLook({ item }: { item: Item }) {
  const level = useLayout((s) => activeLevel(s))
  const { updateItem, checkpoint } = useLayout.getState()
  if (!level || !KITCHEN_LOOK.includes(item.kind) || (item.kind === 'dishwasher' && item.variant !== 'built')) return null
  const k = item.kitchen
  const set = (patch: Partial<Kitchen>) => updateItem(item.id, { kitchen: { ...k, ...patch } })
  const look = lookOfKitchen(item)
  const room = roomAt(level.rooms, item.x, item.z)
  const others = level.items.flatMap((o) => {
    if (o.id === item.id || !room || roomAt(level.rooms, o.x, o.z) !== room) return []
    const patch = inLook(o, look)
    const same = Object.entries(patch).every(([key, v]) => JSON.stringify(o[key as keyof Item] ?? {}) === JSON.stringify(v ?? {}))
    return Object.keys(patch).length ? [{ id: o.id, patch, same }] : []
  })
  const hasWall = item.kind === 'kitchenCounter' && unitsOf(level.items, item).wall.some((w) => w !== 'none')
  return (
    <>
      {hasWall && (
        <div className="grid gap-1.5" id="kitchen-upper">
          <span className="text-[12px] font-semibold text-ink-2">{t('Color of the wall cabinets')}</span>
          <Swatches list={KITCHEN_COLORS} value={look.upper} onPick={(upper) => set({ upper })} />
        </div>
      )}
      <div className="grid gap-1.5" id="kitchen-fronts">
        <span className="text-[12px] font-semibold text-ink-2">{t('Fronts')}</span>
        <div className="grid grid-cols-2 gap-1.5">
          {FRONTS.map(([id, label]) => (
            <button key={id} type="button" data-front={id} aria-pressed={(k?.front ?? 'flat') === id} className={seg((k?.front ?? 'flat') === id)} onClick={() => set({ front: id === 'flat' ? undefined : id })}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-1.5" id="kitchen-metal">
        <span className="text-[12px] font-semibold text-ink-2">{item.kind === 'tallCabinet' || item.kind === 'wallCabinet' ? t('Handles and edges') : t('Handles and tap')}</span>
        <div className="flex gap-1.5">
          {METALS.map(([id, label]) => (
            <button key={id} type="button" data-metal={id} aria-pressed={k?.metal === id} className={`${seg(k?.metal === id)} flex items-center justify-center gap-1.5`} onClick={() => set({ metal: k?.metal === id ? undefined : id })}>
              <span className="size-3 shrink-0 rounded-full ring-1 ring-black/15" style={{ background: METAL[id] }} />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>
      </div>
      {others.length > 0 && (
        <button
          type="button"
          id="kitchen-look-all"
          disabled={others.every((o) => o.same)}
          onClick={() => {
            checkpoint()
            for (const o of others) updateItem(o.id, o.patch, false)
            useHa.setState({ notice: t('The whole kitchen has this look now.') })
          }}
          className={`${seg(false)} flex items-center justify-center gap-2 disabled:opacity-50`}
        >
          <Paintbrush size={16} className="shrink-0" />
          <span className="truncate">{others.every((o) => o.same) ? t('The whole kitchen looks like this') : t('Use this look for the whole kitchen')}</span>
        </button>
      )}
    </>
  )
}

