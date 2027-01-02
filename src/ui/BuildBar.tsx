import { Bath, Car, ChevronDown, ChevronUp, CookingPot, DoorOpen, Keyboard, Lightbulb, PawPrint, Plug, Radar, Search, ShieldCheck, Sofa, SquareDashed, SquarePlus, Thermometer, Trees, Tv, WashingMachine, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CATALOG, GROUP_LABEL, ITEM_PRESETS, KINDS_BY_GROUP, OPTIONS, PLACED_AS, type KindGroup } from '@/model/catalog'
import { activeLevel, useLayout } from '@/model/layoutStore'
import { rectBounds } from '@/model/geometry'
import { presetRects, ROOM_PRESETS, roomPicture, usePlacement } from '@/model/placement'
import { DESK_ONLY, STACKABLE, WALL_MOUNTED } from '@/model/rules'
import type { ItemKind } from '@/model/types'
import { english, t } from '@/i18n'
import { formatCardSize, useUnits, type Units } from '@/model/units'
import { fold } from './fold'
import { KIND_ICON } from './kindIcons'
import { useThumbs } from './thumbStore'
import { covered } from './panelState'
import { beginCardDrag, holdRow } from './usePlacementInput'
import { useShort, useWide } from './useWide'
import { kick } from '@/scene/frame'
import { useWheelScrollX } from './useWheelScrollX'

const ThumbnailFactory = lazy(() => import('@/scene/Thumbs'))

type Tab = 'room' | KindGroup

const GROUP_ICON: Record<KindGroup, typeof Sofa> = {
  furniture: Sofa,
  light: Lightbulb,
  climate: Thermometer,
  media: Tv,
  security: ShieldCheck,
  sensor: Radar,
  device: Plug,
  kitchen: CookingPot,
  appliance: WashingMachine,
  bath: Bath,
  decor: Keyboard,
  pet: PawPrint,
  outdoor: Trees,
  garage: Car,
  structure: DoorOpen,
}
const ORDER: KindGroup[] = ['furniture', 'light', 'climate', 'media', 'security', 'sensor', 'device', 'kitchen', 'appliance', 'bath', 'decor', 'pet', 'outdoor', 'garage', 'structure']
const TABS: { id: Tab; label: string; Icon: typeof Sofa }[] = [{ id: 'room', label: t('Rooms'), Icon: SquarePlus }, ...ORDER.map((g) => ({ id: g, label: GROUP_LABEL[g], Icon: GROUP_ICON[g] }))]

const DOMAIN_LABEL: Record<string, string> = {
  light: t('light'),
  switch: t('plug'),
  media_player: t('media'),
  climate: t('climate'),
  humidifier: t('humidity'),
  fan: t('fan'),
  camera: t('camera'),
  vacuum: t('vacuum'),
  alarm_control_panel: t('alarm'),
  binary_sensor: t('sensor'),
  sensor: t('sensor'),
  cover: t('curtain'),
  lock: t('lock'),
  remote: t('remote'),
  lawn_mower: t('lawn mower'),
  valve: t('valve'),
  water_heater: t('water heater'),
  siren: t('siren'),
  device_tracker: t('location'),
  assist_satellite: t('voice'),
  update: t('update'),
  todo: t('to-do list'),
  calendar: t('calendar'),
  image: t('image'),
  event: t('event'),
  button: t('button'),
  weather: t('weather'),
}

/** Texts to search in: each in the current language and in English (a German user typing "sofa" still finds it) */
const searchText = (texts: string[]) => texts.flatMap((s) => [s, english(s)]).join(' ')

/** Everything a kind can be found by: name, group, bindable device types and its type or style options */
const kindText = (kind: ItemKind) => {
  const m = CATALOG[kind]
  const o = OPTIONS[kind]
  return searchText([m.label, GROUP_LABEL[m.group], ...m.domains.map((d) => DOMAIN_LABEL[d] ?? d), ...(o?.variants ?? []).map(([, label]) => label)])
}

function caption(kind: ItemKind, units: Units) {
  const m = CATALOG[kind]
  if (DESK_ONLY.includes(kind)) return t('goes on a desk')
  if (STACKABLE.includes(kind)) return t('also fits on a desk')
  if (m.wall && (WALL_MOUNTED.includes(kind) || !['furniture', 'kitchen', 'appliance', 'bath', 'garage'].includes(m.group))) return t('on the wall')
  if (m.domains.length) return [...new Set(m.domains.slice(0, 2).map((d) => DOMAIN_LABEL[d] ?? d))].join(' · ')
  return formatCardSize(m.size[0], m.size[1], units)
}

function Card({ active, img, Icon, label, sub, onPointerDown, onClick }: {
  active: boolean
  img?: string
  Icon: typeof Sofa
  label: string
  sub: string
  onPointerDown?: (e: React.PointerEvent) => void
  onClick?: () => void
}) {
  return (
    <button
      type="button"
      onPointerDown={onPointerDown}
      onClick={onClick}
      // Sideways a finger scrolls the row, upwards it takes the card (usePlacementInput)
      style={{ touchAction: 'pan-x' }}
      className={`group flex w-[104px] shrink-0 cursor-grab [@media(max-height:820px)]:w-[92px] select-none flex-col items-center gap-0.5 rounded-xl border px-1.5 pb-2 pt-1 transition-transform active:cursor-grabbing ${
        active ? 'border-brand bg-brand-50' : 'border-line bg-surface hover:-translate-y-0.5 hover:border-brand'
      }`}
    >
      <span className="grid h-[66px] w-full place-items-center [@media(max-height:820px)]:h-[46px]">
        {img ? <img src={img} alt="" draggable={false} className="h-[66px] w-[66px] object-contain drop-shadow-sm [@media(max-height:820px)]:h-[46px] [@media(max-height:820px)]:w-[46px] transition-transform group-hover:scale-105" /> : <Icon size={26} className="text-brand" />}
      </span>
      <span className="text-center text-[12px] font-semibold leading-tight text-ink">{label}</span>
      <span className="text-[10.5px] leading-tight tabular-nums text-ink-3">{sub}</span>
    </button>
  )
}

/** Build bar at the bottom in edit mode: drag a card into the scene and drop it. */
export default function BuildBar() {
  const units = useUnits()
  const empty = useLayout((s) => (activeLevel(s)?.rooms.length ?? 0) === 0)
  // An empty plan starts with rooms: open on the Rooms tab and return to it when the plan becomes empty
  const [tab, setTab] = useState<Tab>(() => (empty ? 'room' : 'furniture'))
  const [wasEmpty, setWasEmpty] = useState(empty)
  if (empty !== wasEmpty) {
    setWasEmpty(empty)
    if (empty) setTab('room')
  }
  const urls = useThumbs((s) => s.urls)
  // Both rows are horizontal lists: a plain mouse wheel scrolls them sideways (ui/useWheelScrollX.ts)
  const tabsRow = useWheelScrollX<HTMLDivElement>()
  const cardsRow = useWheelScrollX<HTMLDivElement>()
  useEffect(() => {
    const el = cardsRow.current
    el?.addEventListener('touchmove', holdRow, { passive: false })
    return () => el?.removeEventListener('touchmove', holdRow)
  }, [cardsRow])
  const target = usePlacement((s) => s.target)
  const setTool = useLayout((s) => s.setTool)
  const tool = useLayout((s) => s.tool)
  // Item search across all tabs: by name, group, a device type that can be bound, a type or style option ("ottoman" finds
  // the pouf) and the preset cards, in the current language and in English (searchText)
  const [query, setQuery] = useState('')
  /** On a phone the search is a button until it is needed, then it takes the whole row: the tabs need the width */
  const [seeking, setSeeking] = useState(false)
  const wideSearch = seeking || query !== ''
  const q = fold(query.trim())
  const hits = (text: string) => fold(text).includes(q)
  const found = q
    ? {
        rooms: ROOM_PRESETS.filter((p) => hits(searchText([p.label]))),
        kinds: (Object.keys(CATALOG) as ItemKind[]).filter((k) => hits(kindText(k))),
        presets: ITEM_PRESETS.filter((pr) => hits(searchText([pr.label, pr.sub, CATALOG[pr.kind].label]))),
      }
    : null

  // The pictures of the cards on the screen are made first
  const cards = (
    found
      ? [...found.rooms.map(roomPicture), ...found.kinds, ...found.presets.map((pr) => `preset:${pr.id}`)]
      : tab === 'room'
        ? ROOM_PRESETS.map(roomPicture)
        : [...KINDS_BY_GROUP[tab], ...ITEM_PRESETS.filter((pr) => CATALOG[pr.kind].group === tab).map((pr) => `preset:${pr.id}`)]
  ).join(' ')
  useEffect(() => useThumbs.getState().show(cards.split(' ')), [cards])

  // On a phone it leaves while something is selected: the card of that stands in its place (ui/EditPeek.tsx), the home needs the rest
  const narrow = !useWide()
  const short = useShort('edit')
  const selected = useLayout((s) => s.selection !== null)
  const away = narrow && short && selected
  /** Only its tabs show, the home has the rest */
  const [folded, setFolded] = useState(false)

  // What stands above the bar (the card, the selection bar) follows its height: --build (px)
  const bar = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const el = bar.current
    if (!el) return
    const measure = () => {
      document.body.style.setProperty('--build', `${away ? -8 : Math.round(el.offsetHeight)}px`)
      covered.build = away ? 0 : el.offsetHeight + 12
      kick()
    }
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => {
      watch.disconnect()
      document.body.style.removeProperty('--build')
      covered.build = 0
    }
  }, [away])

  return (
    <nav
      ref={bar}
      data-folded={folded || undefined}
      aria-hidden={away || undefined}
      className={`glass makes-way pointer-events-auto absolute inset-x-3 bottom-3 z-30 rounded-2xl transition-[right,translate,opacity,visibility] duration-200 ease-out wide:inset-x-4 wide:bottom-4 wide:low:right-(--panel) ${away ? 'invisible translate-y-[calc(100%+24px)] opacity-0' : ''}`}
      aria-label={t('Build bar')}
    >
      <Suspense fallback={null}>
        <ThumbnailFactory />
      </Suspense>
      <div className={`flex items-center gap-1 px-2.5 pt-2 ${folded ? '' : 'border-b border-line'}`}>
        <label
          className={`mb-1.5 mr-1 flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg border border-line bg-surface px-2 focus-within:border-brand sm:w-52 sm:flex-none ${wideSearch ? 'min-w-0 flex-1' : 'w-11 shrink-0 max-sm:justify-center'}`}
        >
          <Search size={14} className={`shrink-0 text-ink-3 ${wideSearch ? '' : 'max-sm:size-[17px]'}`} />
          <input
            id="build-search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setFolded(false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setQuery('')
            }}
            onFocus={() => setSeeking(true)}
            onBlur={() => setSeeking(false)}
            aria-label={t('Search items')}
            placeholder={t('Search items')}
            className={`field-bare min-w-0 bg-transparent text-[12.5px] outline-none ${wideSearch ? 'flex-1' : 'sm:flex-1 max-sm:w-px max-sm:placeholder:text-transparent'}`}
          />
          {query && (
            <button type="button" aria-label={t('Clear search')} onClick={() => setQuery('')} className="text-ink-3 hover:text-ink">
              <X size={13} />
            </button>
          )}
        </label>
        <div ref={tabsRow} data-wheel-row="tabs" className={`${wideSearch ? 'hidden sm:flex' : 'flex'} min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]`}>
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              data-build-tab={id}
              onClick={() => {
                setTab(id)
                setQuery('')
                setFolded(false)
              }}
              className={`flex shrink-0 items-center gap-1.5 rounded-t-lg border-b-2 px-3 pb-2 pt-1 pointer-coarse:min-h-11 text-[12.5px] font-semibold ${
                tab === id && !q ? 'border-brand text-brand' : 'border-transparent text-ink-2 hover:text-ink'
              }`}
            >
              <Icon size={15} />
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          id="build-fold"
          onClick={() => setFolded(!folded)}
          aria-expanded={!folded}
          title={folded ? t('Show the cards') : t('Hide the cards')}
          aria-label={folded ? t('Show the cards') : t('Hide the cards')}
          className="mb-1.5 grid size-8 shrink-0 touch-manipulation place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink pointer-coarse:size-11"
        >
          {folded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>
      </div>
      <div ref={cardsRow} data-wheel-row="cards" className={`${folded ? 'hidden' : 'flex'} gap-2 overflow-x-auto px-2.5 py-2.5 [scrollbar-width:thin]`}>
        {found ? (
          <>
            {found.rooms.length + found.kinds.length + found.presets.length === 0 && <p className="px-2 py-6 text-[13px] text-ink-3">{t('No items found for "{query}".', { query })}</p>}
            {found.rooms.map((p) => {
              const b = rectBounds(presetRects(p, 0))
              return (
                <Card
                  key={p.label}
                  active={target?.type === 'room' && target.preset.label === p.label}
                  img={urls[roomPicture(p)]}
                  Icon={SquarePlus}
                  label={p.label}
                  sub={formatCardSize(b.maxX, b.maxZ, units)}
                  onPointerDown={(e) => beginCardDrag({ type: 'room', preset: p }, e)}
                />
              )
            })}
            {found.kinds.map((k) => (
              <Card
                key={k}
                active={target?.type === 'item' && target.kind === k && !target.preset}
                img={urls[k]}
                Icon={KIND_ICON[k]}
                label={CATALOG[k].label}
                sub={caption(k, units)}
                onPointerDown={(e) => beginCardDrag({ type: 'item', kind: k, extra: PLACED_AS[k] }, e)}
              />
            ))}
            {found.presets.map((pr) => (
              <Card
                key={pr.id}
                active={target?.type === 'item' && target.preset === pr.id}
                img={urls[`preset:${pr.id}`]}
                Icon={KIND_ICON[pr.kind]}
                label={pr.label}
                sub={pr.sub}
                onPointerDown={(e) => beginCardDrag({ type: 'item', kind: pr.kind, preset: pr.id, extra: pr.extra }, e)}
              />
            ))}
          </>
        ) : tab === 'room' ? (
          <>
            <Card
              active={tool === 'room'}
              Icon={SquareDashed}
              label={t('Draw freely')}
              sub={t('drag on the floor')}
              onClick={() => setTool(tool === 'room' ? 'select' : 'room')}
            />
            {ROOM_PRESETS.map((p) => {
              const b = rectBounds(presetRects(p, 0))
              return (
                <Card
                  key={p.label}
                  active={target?.type === 'room' && target.preset.label === p.label}
                  img={urls[roomPicture(p)]}
                  Icon={SquarePlus}
                  label={p.label}
                  sub={`${formatCardSize(b.maxX, b.maxZ, units)}${p.parts || p.turn ? ` · ${t('R rotates')}` : ''}`}
                  onPointerDown={(e) => beginCardDrag({ type: 'room', preset: p }, e)}
                />
              )
            })}
          </>
        ) : (
          <>
            {KINDS_BY_GROUP[tab].map((k) => (
              <Card
                key={k}
                active={target?.type === 'item' && target.kind === k && !target.preset}
                img={urls[k]}
                Icon={KIND_ICON[k]}
                label={CATALOG[k].label}
                sub={caption(k, units)}
                onPointerDown={(e) => beginCardDrag({ type: 'item', kind: k, extra: PLACED_AS[k] }, e)}
              />
            ))}
            {/* Preset cards of the same kind (full-height window) */}
            {ITEM_PRESETS.filter((pr) => CATALOG[pr.kind].group === tab).map((pr) => (
              <Card
                key={pr.id}
                active={target?.type === 'item' && target.preset === pr.id}
                img={urls[`preset:${pr.id}`]}
                Icon={KIND_ICON[pr.kind]}
                label={pr.label}
                sub={pr.sub}
                onPointerDown={(e) => beginCardDrag({ type: 'item', kind: pr.kind, preset: pr.id, extra: pr.extra }, e)}
              />
            ))}
          </>
        )}
      </div>
    </nav>
  )
}
