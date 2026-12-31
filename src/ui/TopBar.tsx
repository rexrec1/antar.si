import { CloudSun, Code, Download, EllipsisVertical, Eye, History, House, LayoutDashboard, Maximize, Minimize, Moon, Pencil, PersonStanding, Search, Settings, Sun, SunMoon, Tag, Thermometer, Users, Wifi } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useHa } from '@/ha/store'
import { useLayout, type Theme } from '@/model/layoutStore'
import { useView } from '@/scene/camera'
import { useSound } from '@/audio/engine'
import { fullscreenButton, isStandalone, useFullscreen } from './fullscreen'
import { FloorSwitcher, HomeSwitcher } from './HomeMenus'
import { SoundButton, SoundIcon } from './SoundMenu'
import { Forecast } from './Forecast'
import { WeatherPicker } from './WeatherTile'
import { skyLabel, useWeather } from '@/ha/weather'
import { t } from '@/i18n'
import { LanguageButton } from './LanguageMenu'
import { toggleLog, useLog } from './logState'
import { REPO_URL, SITE } from '@/site'
import { openSiteIntro } from './siteIntroState'
import { enterEdit } from './editMode'
import { usePeoplePanel } from './peoplePanelState'
import { useSettings } from './settingsState'
import { toggleHeat, useHeatKind } from './useHeat'
import { useFloorPlanActive } from '@/model/floorPlanActive'

const THEMES: { id: Theme; label: string; Icon: typeof Sun }[] = [
  { id: 'auto', label: t('Automatic (follows the sun)'), Icon: SunMoon },
  { id: 'day', label: t('Day'), Icon: Sun },
  { id: 'night', label: t('Night'), Icon: Moon },
]

/** Icon button of the header: no frame of its own, the pill around the group is the frame */
export const ghost = 'reach size-10 shrink-0 touch-manipulation place-items-center rounded-full text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink'

/** State of the Home Assistant connection in a word and a color: the dot on the settings button, the row in the "More" menu */
function useConnection() {
  const status = useHa((s) => s.status)
  const source = useHa((s) => s.source)
  const offline = useHa((s) => Boolean(s.offline))
  const live = source?.kind === 'live'
  if (status === 'connecting') return { live, dot: 'bg-sun animate-pulse', text: t('Connecting') }
  if (offline) return { live, dot: 'bg-miss', text: t('No connection, trying again') }
  if (status === 'error') return { live, dot: 'bg-miss', text: t('Connection error') }
  return live ? { live, dot: 'bg-ok', text: t('Connected · {name}', { name: source?.label ?? '' }) } : { live, dot: null, text: t('Demo mode') }
}

/** Opens the settings of this device (ui/SettingsDialog.tsx); its dot tells how the connection to Home Assistant is */
function SettingsButton() {
  const { dot, text } = useConnection()
  return (
    <button type="button" id="settings-open" onClick={() => useSettings.getState().show()} className={`${ghost} hidden lg:grid`} title={`${t('Settings')} · ${text}`} aria-label={t('Settings')}>
      <Settings size={18} />
      {dot && <span className={`absolute right-1.5 top-1.5 size-2 rounded-full ring-2 ring-surface ${dot}`} />}
    </button>
  )
}

/** While the home shows samples: the way to the user's own Home Assistant */
function ConnectButton({ onOpen }: { onOpen: () => void }) {
  const demo = useHa((s) => s.source?.kind !== 'live' && s.status !== 'connecting')
  if (!demo) return null
  return (
    <button
      type="button"
      id="connect-open"
      onClick={onOpen}
      className="ml-1 hidden h-10 shrink-0 touch-manipulation items-center gap-2 whitespace-nowrap rounded-full bg-brand px-3 text-[13px] font-semibold text-on-brand hover:bg-brand-600 lg:flex 2xl:px-4"
      title={t('These devices are samples. Connect your own Home Assistant.')}
    >
      <Wifi size={17} />
      <span className="hidden 2xl:inline">{t('Connect')}</span>
    </button>
  )
}

/** Demo site (src/site.ts): instead of the connection, how to install Moj dom 3D and the source on GitHub */
function SiteLinks() {
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        id="site-intro-open"
        onClick={openSiteIntro}
        className="flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-brand px-3 text-[12.5px] font-semibold text-on-brand hover:bg-brand-600"
        title={t('About Moj dom 3D and how to install it')}
      >
        <Download size={15} />
        <span className="hidden xl:inline">{t('Install')}</span>
      </button>
      <a
        id="site-github"
        href={REPO_URL}
        target="_blank"
        rel="noopener"
        className="flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[12.5px] font-semibold text-ink-2 hover:bg-surface-2 hover:text-ink"
        title={t('Source code on GitHub')}
      >
        <Code size={15} />
        <span className="hidden 2xl:inline">GitHub</span>
      </a>
    </div>
  )
}

/** Settings, sound, theme, weather, people and connection on narrow screens */
function MoreMenu({ onConnect }: { onConnect: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const theme = useLayout((s) => s.theme)
  const sound = useSound((s) => s.on)
  const { live, dot, text } = useConnection()
  // Weather picker (on wide screens it is in the "Weather" tile at the top)
  const [sky, setSky] = useState(false)
  const weather = useWeather()
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
        setSky(false)
      }
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [open])
  const next = THEMES[(THEMES.findIndex((th) => th.id === theme) + 1) % THEMES.length]
  const row = 'flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-[13px] text-ink hover:bg-surface-2'
  const fullscreen = useFullscreen()
  const labels = useView((s) => s.labels)
  const heat = useHeatKind()
  const log = useLog((s) => s.open)
  const fps = useView((s) => s.fps)
  const view = useLayout((s) => s.mode === 'view')
  // The People panel and the room names live in the tool column, which narrow screens do not have: here the panel opens as a sheet (ui/MapControls.tsx)
  const floorPlan = useFloorPlanActive((s) => s.workspace !== null)
  return (
    <div ref={ref} className="relative lg:hidden">
      <button
        type="button"
        id="more-menu"
        onClick={() => {
          setOpen((o) => !o)
          setSky(false)
        }}
        aria-expanded={open}
        className={`${ghost} grid`}
        title={t('More')}
      >
        <EllipsisVertical size={18} />
      </button>
      {open && (
        <div className={`pop-in glass absolute right-0 top-[calc(100%+8px)] z-50 grid max-h-[calc(100dvh-90px)] gap-1 overflow-y-auto rounded-2xl p-2 ${sky ? 'w-80' : 'w-60'}`}>
          <button
            type="button"
            id="settings-open-mobile"
            className={row}
            onClick={() => {
              setOpen(false)
              useSettings.getState().show()
            }}
          >
            <Settings size={16} className="text-brand" />
            {t('Settings')}
          </button>
          <button type="button" id="sound-toggle-mobile" className={row} onClick={() => useSound.getState().setOn(!sound)}>
            <span className={sound ? 'text-brand' : 'text-ink-3'}>
              <SoundIcon />
            </span>
            {sound ? t('Sound: on') : t('Sound: off')}
          </button>
          <button type="button" className={row} onClick={() => useLayout.getState().setTheme(next.id)}>
            <SunMoon size={16} className="text-ink-3" />
            {t('Theme: {name}', { name: THEMES.find((th) => th.id === theme)!.label })}
          </button>
          <button type="button" id="weather-menu" className={row} aria-expanded={sky} onClick={() => setSky((v) => !v)}>
            <CloudSun size={16} className={weather.preview ? 'text-brand' : 'text-ink-3'} />
            {weather.preview
              ? t('Weather: {sky} (preview)', { sky: skyLabel(weather.sky) })
              : weather.temperature != null
                ? t('Weather: {sky} · {temperature}', { sky: skyLabel(weather.sky), temperature: `${Math.round(weather.temperature)}${weather.unit}` })
                : t('Weather: {sky}', { sky: skyLabel(weather.sky) })}
          </button>
          {sky && (
            <div className="grid gap-2 px-1 pb-1">
              <Forecast />
              <WeatherPicker />
            </div>
          )}
          {!floorPlan && (
            <button
              type="button"
              id="people-open-mobile"
              className={`${row} wide:hidden`}
              onClick={() => {
                setOpen(false)
                // The sheet belongs to the scene view: leave the Dashboard and the walk first
                const view = useView.getState()
                if (view.dashboard) view.setDashboard(false)
                if (view.fps) view.setFps(false)
                usePeoplePanel.getState().setOpen(true)
              }}
            >
              <Users size={16} className="text-brand" />
              {t('People and pets')}
            </button>
          )}
          {view && (
            <button
              type="button"
              id="heat-toggle-mobile"
              className={`${row} wide:hidden`}
              aria-pressed={heat !== null}
              onClick={() => {
                setOpen(false)
                // The walk has no map: back to the home first
                if (useView.getState().fps) useView.getState().setFps(false)
                toggleHeat()
              }}
            >
              <Thermometer size={16} className={heat ? 'text-brand' : 'text-ink-3'} />
              {heat ? t('Hide the heat map') : t('Heat map')}
            </button>
          )}
          {view && (
            <button
              type="button"
              id="log-toggle-mobile"
              className={`${row} wide:hidden`}
              aria-pressed={log}
              onClick={() => {
                setOpen(false)
                toggleLog()
              }}
            >
              <History size={16} className={log ? 'text-brand' : 'text-ink-3'} />
              {log ? t('Close the house log') : t('House log')}
            </button>
          )}
          <button type="button" id="labels-toggle-mobile" className={`${row} wide:hidden`} aria-pressed={labels} onClick={() => useView.getState().setLabels(!labels)}>
            <Tag size={16} className={labels ? 'text-brand' : 'text-ink-3'} />
            {labels ? t('Hide room names') : t('Show room names')}
          </button>
          <button
            type="button"
            id="fps-toggle-mobile"
            className={`${row} min-[350px]:hidden`}
            aria-pressed={fps}
            onClick={() => {
              setOpen(false)
              if (!fps) {
                useLayout.getState().setMode('view')
                useView.getState().setDashboard(false)
              }
              useView.getState().setFps(!fps)
            }}
          >
            <PersonStanding size={16} className={fps ? 'text-brand' : 'text-ink-3'} />
            {fps ? t('Exit walk') : t('First-person walk')}
          </button>
          {/* On phones the fullscreen button lives here: the top bar has no room for it under 640 px */}
          {!isStandalone() && (
            <button
              type="button"
              id="fullscreen-toggle-mobile"
              className={`${row} sm:hidden`}
              onClick={() => {
                setOpen(false)
                fullscreenButton()
              }}
            >
              {fullscreen ? <Minimize size={16} className="text-ink-3" /> : <Maximize size={16} className="text-ink-3" />}
              {fullscreen ? t('Exit fullscreen') : t('Fullscreen')}
            </button>
          )}
          {SITE ? (
            <>
              <button
                type="button"
                id="site-intro-open-mobile"
                className={row}
                onClick={() => {
                  setOpen(false)
                  openSiteIntro()
                }}
              >
                <Download size={16} className="text-brand" />
                {t('Get Moj dom 3D')}
              </button>
              <a href={REPO_URL} target="_blank" rel="noopener" className={row}>
                <Code size={16} className="text-ink-3" />
                GitHub
              </a>
            </>
          ) : (
            <button
              type="button"
              className={row}
              onClick={() => {
                setOpen(false)
                onConnect()
              }}
            >
              <Wifi size={16} className={live ? 'text-ink-3' : 'text-brand'} />
              <span className="min-w-0 flex-1 truncate">{live ? text : t('Connect Home Assistant')}</span>
              {dot && <span className={`size-2 shrink-0 rounded-full ${dot}`} />}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** Fullscreen (ui/fullscreen.ts); on iPad it opens the "Add to Home Screen" guide */
function FullscreenButton() {
  const on = useFullscreen()
  // Opened from the home screen it is already like fullscreen (no address bar)
  if (isStandalone()) return null
  return (
    <button
      type="button"
      id="fullscreen-toggle"
      onClick={fullscreenButton}
      aria-pressed={on}
      className={`${ghost} hidden sm:grid`}
      title={on ? t('Exit fullscreen') : t('Fullscreen')}
    >
      {on ? <Minimize size={18} /> : <Maximize size={18} />}
    </button>
  )
}

export default function TopBar({ onConnect }: { onConnect: () => void }) {
  const mode = useLayout((s) => s.mode)
  const setMode = useLayout((s) => s.setMode)
  const theme = useLayout((s) => s.theme)
  const setTheme = useLayout((s) => s.setTheme)
  const next = THEMES[(THEMES.findIndex((th) => th.id === theme) + 1) % THEMES.length]
  const current = THEMES.find((th) => th.id === theme)!
  const Current = current.Icon
  const dashboard = useView((s) => s.dashboard)
  const fps = useView((s) => s.fps)
  // Tabs: View, Dashboard (control panel; opens in view mode), Edit
  const tab = mode === 'edit' ? 'edit' : dashboard ? 'dashboard' : 'view'
  const pick = (id: 'view' | 'dashboard' | 'edit') => {
    if (id === 'edit') return enterEdit(() => useView.getState().setDashboard(false))
    useView.getState().setDashboard(id === 'dashboard')
    if (id === 'dashboard' && fps) useView.getState().setFps(false)
    setMode('view')
  }

  // The Dashboard and the floor plan surfaces scroll under the header: they bring their own background (index.css)
  return (
    // Three glass pills float over the home: homes and floors, the tabs, the tools. On phones the logo and the names are hidden
    // so they fit; below 1024 px (portrait tablets too) sound, theme and settings move into the "More" menu, below 350 px
    // (a folded phone, a phone with large text) the walk too, or "More" itself would be cut off
    <header className="pointer-events-none relative z-40 flex h-16 items-center gap-1.5 px-2 sm:gap-2.5 sm:px-4">
      <div className="glass pointer-events-auto flex h-12 items-center gap-0.5 rounded-full pl-1 pr-1">
        <div className="hidden size-10 place-items-center rounded-full bg-ink text-surface sm:grid" title="Moj dom 3D">
          <House size={19} strokeWidth={2.3} />
        </div>
        <HomeSwitcher />
        <FloorSwitcher />
      </div>

      <div className="glass pointer-events-auto mx-auto flex h-12 rounded-full p-1" role="tablist" aria-label={t('Mode')}>
        {(
          [
            ['view', t('View'), Eye],
            ['dashboard', t('Dashboard'), LayoutDashboard],
            ['edit', t('Edit'), Pencil],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-label={label}
            title={label}
            onClick={() => pick(id)}
            className={`reach flex touch-manipulation items-center gap-2 rounded-full px-3 text-[13.5px] font-semibold transition-colors max-[374px]:px-2 sm:px-4 ${tab === id ? 'bg-ink text-surface' : 'text-ink-2 hover:text-ink'}`}
          >
            <Icon size={17} />
            {/* Between phone and laptop widths only the active tab is labelled (longer languages fit the bar) */}
            <span className={tab === id ? 'hidden sm:inline' : 'hidden xl:inline'}>{label}</span>
          </button>
        ))}
      </div>

      <div className="glass pointer-events-auto flex h-12 items-center rounded-full px-1">
        <button type="button" id="search-open" onClick={() => window.dispatchEvent(new Event('homescape:search'))} className={`${ghost} grid`} title={t('Search items and rooms (⌘K or /)')}>
          <Search size={18} />
        </button>
        <FullscreenButton />
        <button
          type="button"
          id="fps-toggle"
          onClick={() => {
            const on = !fps
            if (on) {
              setMode('view')
              useView.getState().setDashboard(false)
            }
            useView.getState().setFps(on)
          }}
          aria-pressed={fps}
          className={`max-[350px]:hidden ${fps ? 'reach flex h-10 shrink-0 touch-manipulation items-center gap-1.5 whitespace-nowrap rounded-full bg-brand px-3 text-[13px] font-semibold text-on-brand' : `${ghost} grid`}`}
          title={fps ? t('Exit first-person walk (Esc)') : t('First-person walk: explore the home through the eyes of a person and control devices')}
        >
          <PersonStanding size={18} />
          {fps && <span className="hidden sm:inline">{t('Exit walk')}</span>}
        </button>
        <SoundButton />
        <button type="button" onClick={() => setTheme(next.id)} className={`${ghost} hidden lg:grid`} title={t('Theme: {name}. Click for: {next}', { name: current.label, next: next.label })}>
          <Current size={18} />
        </button>
        {SITE && <LanguageButton />}
        <SettingsButton />
        {SITE ? (
          <div className="hidden lg:block">
            <SiteLinks />
          </div>
        ) : (
          <ConnectButton onOpen={onConnect} />
        )}
        <MoreMenu onConnect={onConnect} />
      </div>
    </header>
  )
}
