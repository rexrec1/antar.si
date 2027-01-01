import { AppWindow, Bell, BellRing, CalendarDays, CalendarPlus, Check, ChevronDown, CircleArrowUp, Clock, Code, Download, Eye, History, House, Images, Languages, LayoutDashboard, Lock, LockOpen, MoonStar, Package, Palette, PartyPopper, Radar, RefreshCw, RotateCcw, Ruler, Smartphone, Sparkles, Sun, SunMoon, Tablet, Tag, Timer, Trash2, TreeDeciduous, Users, Vibrate, WashingMachine, Wifi, X, type LucideIcon } from 'lucide-react'
import { createElement, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import { version } from '../../package.json'
import { isNewer } from '@/ha/appUpdate'
import { deviceClass, friendlyName } from '@/ha/derive'
import { servedByHomeAssistant } from '@/ha/embed'
import { countOf, ofDomain } from '@/ha/states'
import { useHa } from '@/ha/store'
import { currentLang, LANGUAGES, type Lang, msg, savedLang, setLang, t, tc, tn } from '@/i18n'
import { levelName, useLayout } from '@/model/layoutStore'
import { BEDTIME } from '@/model/people'
import { useView } from '@/scene/camera'
import type { Quality } from '@/scene/quality'
import { INSTALL_URL, MARKETPLACE_URL, ORIGIN, REPO_URL } from '@/site'
import { useAwake } from './awake'
import { useDoorbellSetting } from './doorbell'
import { tick } from './haptics'
import { hasKiosk } from './kiosk'
import { DaylightControls } from './DaylightControls'
import { FestiveControls, FireworksButton } from './FestiveControls'
import { GardenControls } from './GardenControls'
import { UnitPicker } from './LengthField'
import { PhotoFolder } from './PhotoFolder'
import { PinKeys } from './PinPad'
import { usePin } from './pin'
import { useSaver } from './saverState'
import { Segments } from './Segments'
import { useSettings, type SettingsPage } from './settingsState'
import { SoundPanel } from './SoundMenu'
import { Switch } from './Switch'
import { HOME_MIN, isWall, SAVER_MIN, type SaverLook, useTablet, WALL } from './tablet'
import { clockText } from './useClock'
import { UpdateProgress } from './UpdateNotice'
import { NewsList } from './WhatsNew'
import { updateBlocked, useUpdate } from './updateState'
import { useWheelScrollX } from './useWheelScrollX'
import { forgetVisitors, useVisits } from './visitors'
import { pickWasteCalendar, planWaste, useWaste } from './waste'

/*
 * Settings of this device: what a tablet on the wall does by itself (ui/tablet.ts), its PIN, how the home looks, sounds and
 * messages, the connection. Nothing here belongs to the home: every phone, tablet and computer keeps its own.
 */

const PAGES: [SettingsPage, LucideIcon, string][] = [
  ['tablet', Tablet, t('Wall tablet')],
  ['look', Palette, t('Appearance')],
  ['sound', Bell, t('Sounds and messages')],
  ['home', Wifi, 'Home Assistant'],
]

function Row({ Icon, title, hint, children, wide }: { Icon: LucideIcon; title: string; hint?: string; children?: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`grid gap-x-4 gap-y-2.5 py-3.5 ${wide ? '' : 'grid-cols-[minmax(0,1fr)_auto] items-center'}`}>
      <div className="flex min-w-0 gap-3.5">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-2 text-ink-2">
          <Icon size={18} />
        </span>
        <span className="grid min-w-0 content-center leading-snug">
          <span className="text-[14.5px] font-semibold">{title}</span>
          {hint && <span className="text-[12.5px] text-ink-3">{hint}</span>}
        </span>
      </div>
      {children && <div className={wide ? 'min-w-0 sm:pl-[54px]' : ''}>{children}</div>}
    </div>
  )
}

const list = 'grid grid-cols-[minmax(0,1fr)] divide-y divide-line'

function Select({ id, label, value, onPick, children }: { id: string; label: string; value: string; onPick: (v: string) => void; children: React.ReactNode }) {
  return (
    <span className="relative block">
      <select id={id} aria-label={label} value={value} onChange={(e) => onPick(e.target.value)} className="h-12 w-full min-w-0 cursor-pointer appearance-none truncate rounded-2xl bg-surface-2 pl-4 pr-11 text-[13.5px] font-semibold text-ink">
        {children}
      </select>
      <ChevronDown size={17} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-ink-3" />
    </span>
  )
}
const minutes = (n: number) => (n ? tn(n, '{count} min', '{count} min') : t('Never'))

/** Choices of minutes: three in a row on a phone */
function Minutes({ values, value, onPick, label }: { values: number[]; value: number; onPick: (n: number) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-3 gap-1.5 sm:flex sm:flex-wrap">
      {values.map((n) => (
        <button
          key={n}
          type="button"
          data-minutes={n}
          aria-pressed={value === n}
          onClick={() => (tick(), onPick(n))}
          className={`h-11 min-w-16 touch-manipulation whitespace-nowrap rounded-xl px-3 text-[13px] font-semibold transition-colors ${value === n ? 'bg-ink text-surface' : 'bg-surface-2 text-ink-2 hover:text-ink'}`}
        >
          {minutes(n)}
        </button>
      ))}
    </div>
  )
}

function Pin() {
  const saved = usePin((s) => s.saved)
  const [step, setStep] = useState<{ first?: string; wrong?: boolean } | null>(null)
  const button = 'h-11 touch-manipulation rounded-xl bg-surface-2 px-4 text-[13px] font-semibold text-ink-2 hover:text-ink'
  return (
    <>
      <Row Icon={Lock} title={t('PIN for changes')} hint={t('Editing the home, its settings and the connection ask for it; lights and devices stay free for everyone. It keeps children and guests out, it is no security for Home Assistant.')}>
        <div className="flex flex-wrap justify-end gap-1.5">
          {saved && (
            <button type="button" id="pin-remove" className={button} onClick={() => (usePin.getState().setPin(null), setStep(null))}>
              {t('Remove')}
            </button>
          )}
          <button type="button" id="pin-set" className={button} aria-expanded={step !== null} onClick={() => setStep(step ? null : {})}>
            {step ? t('Cancel') : saved ? t('Change') : t('Set a PIN')}
          </button>
        </div>
      </Row>
      {step && (
        <div className="grid justify-items-center gap-4 border-t-0! pb-6 pt-1" id="pin-new">
          <p className="text-[14px] font-semibold" role="status">
            {step.wrong ? t('The two PINs were not the same: start again') : step.first ? t('Enter the same PIN once more') : t('Choose four digits')}
          </p>
          <PinKeys
            key={step.first ? 'again' : 'new'}
            digits={4}
            wrong={Boolean(step.wrong)}
            onDone={(pin) => {
              if (!step.first) return setStep({ first: pin })
              if (step.first !== pin) return setStep({ wrong: true })
              usePin.getState().setPin(pin)
              setStep(null)
              useHa.setState({ notice: t('PIN set. It is asked again a few minutes after the last touch.') })
            }}
          />
        </div>
      )}
      {saved && !step && (
        <Row Icon={LockOpen} title={t('PIN for doors and the alarm')} hint={t('Also asked before a lock is opened, the garage or a gate is raised and the alarm is turned off.')}>
          <Switch id="pin-doors" label={t('PIN for doors and the alarm')} on={Boolean(saved.doors)} onChange={() => (tick(), usePin.getState().setDoors(!saved.doors))} />
        </Row>
      )}
    </>
  )
}

/** How the screen is kept on, honestly: some browsers and addresses do not allow it */
function awakeHint(on: boolean, how: string) {
  if (!on) return t('A tablet otherwise turns its screen off after a while.')
  if (how === 'lock') return t('The screen stays on while Moj dom 3D is open.')
  if (how === 'kiosk') return t('Fully Kiosk Browser keeps the screen on; its own settings decide.')
  if (how === 'video') return t('A tiny silent video keeps the screen on, because the address is not https. If the tablet still sleeps, turn its screen timeout off in Android.')
  return t('This browser does not allow it here. Touch the screen once, or turn the screen timeout off in the settings of the tablet.')
}

const MOTION_CLASSES = ['motion', 'occupancy', 'presence']

const LOOK_HINT: Record<SaverLook, string> = {
  clock: msg('The 3D home rests meanwhile, which saves power and keeps the tablet cool.'),
  photos: msg('Your photos in random order, with a small clock and what is worth knowing right now. The 3D home rests meanwhile.'),
  home: msg('The camera walks slowly around the home. This uses more power than the clock.'),
}

const hour = (h: number) => clockText(new Date(2026, 0, 1, h))
const nightHint = (look: SaverLook) =>
  [
    t('From {from} to {to}, and while the alarm is set to night.', { from: hour(BEDTIME.from), to: hour(BEDTIME.to) }),
    look === 'photos' && t('At night the dark clock replaces the photos.'),
    hasKiosk() && t('Fully Kiosk Browser also turns the brightness of the screen down.'),
  ]
    .filter(Boolean)
    .join(' ')

function TabletPage() {
  const s = useTablet()
  const how = useAwake((a) => a.how)
  const levels = useLayout((l) => l.layout?.levels)
  const entities = useHa((h) => h.entities)
  const sensors = Object.values(entities)
    .filter((e) => e.entity_id.startsWith('binary_sensor.') && MOTION_CLASSES.includes(deviceClass(e)))
    .sort((a, b) => friendlyName(a).localeCompare(friendlyName(b), currentLang()))
  const wall = isWall(s)
  return (
    <div className={list}>
      <div className="flex items-center gap-4 rounded-3xl bg-brand-50 p-4 sm:p-5">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand text-on-brand">
          <Tablet size={24} />
        </span>
        <span className="min-w-0 flex-1 leading-snug">
          <span className="block text-[15.5px] font-semibold">{t('This tablet hangs on the wall')}</span>
          <span className="block text-[13px] text-ink-2">{t('The screen stays on, the whole home comes back by itself, and a clock takes over while nobody touches it.')}</span>
        </span>
        <Switch id="wall-tablet" size="lg" on={wall} label={t('This tablet hangs on the wall')} onChange={() => (tick(), s.set(wall ? { awake: false, saver: 0, goHome: 0 } : WALL))} />
      </div>
      <Row Icon={Sun} title={t('Keep the screen on')} hint={awakeHint(s.awake, how)}>
        <Switch id="tablet-awake" on={s.awake} label={t('Keep the screen on')} onChange={() => s.set({ awake: !s.awake })} />
      </Row>
      <Row wide Icon={Clock} title={t('Clock while nobody touches it')} hint={t('Time, weather, the next event and what needs a look. A touch, someone ringing at the door or the alarm brings the home back.')}>
        <Minutes label={t('Clock while nobody touches it')} values={SAVER_MIN} value={s.saver} onPick={(saver) => s.set({ saver })} />
      </Row>
      {s.saver > 0 && (
        <>
          <Row wide Icon={AppWindow} title={t('What it shows')}>
            <div className="grid gap-2">
              <Segments
                label={t('What it shows')}
                value={s.look}
                options={[
                  ['clock', t('Large clock'), Clock],
                  ['photos', t('Photos'), Images],
                  ['home', t('Living home'), House],
                ]}
                onPick={(look) => s.set({ look })}
              />
              <p className="text-[12.5px] text-ink-3">{t(LOOK_HINT[s.look])}</p>
              {s.look === 'photos' && <PhotoFolder />}
              <button type="button" id="saver-preview" onClick={() => (useSettings.getState().close(), useSaver.getState().start())} className="flex h-11 touch-manipulation items-center justify-center gap-2 rounded-xl bg-surface-2 px-4 text-[13px] font-semibold text-ink-2 hover:text-ink sm:justify-self-start">
                <Eye size={17} />
                {t('Show it now')}
              </button>
            </div>
          </Row>
          {s.look !== 'home' && (
            <Row Icon={MoonStar} title={t('Darker at night')} hint={nightHint(s.look)}>
              <Switch id="tablet-dim" on={s.dim} label={t('Darker at night')} onChange={() => s.set({ dim: !s.dim })} />
            </Row>
          )}
          <Row wide Icon={Radar} title={t('Wake it by motion')} hint={t('When this sensor sees someone, the clock gives way to the home.')}>
            <Select id="tablet-wake" label={t('Wake it by motion')} value={s.wakeOn ?? ''} onPick={(v) => s.set({ wakeOn: v || null })}>
              <option value="">{t('Only by a touch')}</option>
              {sensors.map((e) => (
                <option key={e.entity_id} value={e.entity_id}>
                  {friendlyName(e)}
                </option>
              ))}
            </Select>
          </Row>
        </>
      )}
      <Row wide Icon={Timer} title={t('Back to the whole home')} hint={t('Open cards close and the view returns after this long without a touch.')}>
        <Minutes label={t('Back to the whole home')} values={HOME_MIN} value={s.goHome} onPick={(goHome) => s.set({ goHome })} />
      </Row>
      <Row wide Icon={LayoutDashboard} title={t('It opens with')} hint={t('When the app starts and when it returns by itself.')}>
        <div className="grid gap-2">
          <Segments
            label={t('It opens with')}
            value={s.start}
            options={[
              ['home', t('3D home'), House],
              ['dashboard', t('Dashboard'), LayoutDashboard],
            ]}
            onPick={(start) => s.set({ start })}
          />
          {(levels?.length ?? 0) > 1 && (
            <Select id="tablet-level" label={t('Floor')} value={s.level ?? ''} onPick={(v) => s.set({ level: v || null })}>
              <option value="">{t('The floor that is open')}</option>
              {[...levels!]
                .sort((a, b) => (b.elevation ?? 0) - (a.elevation ?? 0))
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {levelName(l)}
                  </option>
                ))}
            </Select>
          )}
        </div>
      </Row>
      <Pin />
    </div>
  )
}

function LookPage() {
  const { quality, setQuality, labels, setLabels, names, setNames } = useView()
  const saved = savedLang()
  const hint: Record<Quality | 'auto', string> = {
    auto: t('Follows how fast this device draws the home.'),
    high: t('Sharpest picture and frosted glass, for a strong device.'),
    standard: t('Fine shadows at a normal resolution.'),
    lite: t('No shadows and no constant animation: the lightest.'),
  }
  return (
    <div className={list}>
      <Row wide Icon={SunMoon} title={t('Time of day')} hint={t('On Automatic the home stands in the light of the sun outside: golden in the morning and the evening, with long shadows.')}>
        <DaylightControls id="settings-daylight" />
      </Row>
      <Row wide Icon={Sparkles} title={t('Picture quality')} hint={hint[quality]}>
        <Segments<Quality | 'auto'>
          label={t('Picture quality')}
          value={quality}
          options={[
            ['auto', t('Auto')],
            ['high', t('High')],
            ['standard', t('Standard')],
            ['lite', t('Lite')],
          ]}
          onPick={setQuality}
        />
      </Row>
      <Row Icon={Tag} title={t('Room names')}>
        <Switch id="settings-labels" on={labels} label={t('Room names')} onChange={() => setLabels(!labels)} />
      </Row>
      <Row Icon={Users} title={t('Names above people and pets')}>
        <Switch id="settings-names" on={names} label={t('Names above people and pets')} onChange={() => setNames(!names)} />
      </Row>
      <Row wide Icon={TreeDeciduous} title={t('Garden through the year')} hint={t('Trees blossom in spring, turn color in autumn and stand bare in winter. The same on every device.')}>
        <GardenControls id="settings-garden" />
      </Row>
      <Row wide Icon={PartyPopper} title={t('Festive lights')} hint={t('On the roof, the conifers and the front door from December 1 to January 6, with fireworks at midnight on New Year\'s Eve. The same on every device.')}>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
          <FestiveControls id="settings-festive" />
          <FireworksButton id="settings-fireworks" />
        </div>
      </Row>
      <Row wide Icon={Languages} title={t('Language')} hint={saved == null ? t('Automatic: {name}', { name: LANGUAGES.find((l) => l.code === currentLang())?.name ?? '' }) : undefined}>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(128px,1fr))] gap-1.5" data-language-list>
          {[{ code: null, name: t('Automatic') }, ...LANGUAGES].map((l) => (
            <button
              key={l.code ?? 'auto'}
              type="button"
              lang={l.code ?? undefined}
              data-language={l.code ?? 'auto'}
              aria-pressed={saved === l.code}
              onClick={() => l.code !== saved && setLang(l.code as Lang | null)}
              className={`flex h-11 min-w-0 touch-manipulation items-center gap-2 rounded-xl px-3 text-left text-[13px] font-semibold ${saved === l.code ? 'bg-ink text-surface' : 'bg-surface-2 text-ink-2 hover:text-ink'}`}
            >
              <span className="min-w-0 flex-1 truncate">{l.name}</span>
              {saved === l.code && <Check size={15} className="shrink-0" />}
            </button>
          ))}
        </div>
      </Row>
      <Row wide Icon={Ruler} title={t('Units')}>
        <UnitPicker />
      </Row>
    </div>
  )
}

/** The evening before a waste collection (ui/waste.ts), its days, and the calendar they are read from when the app did not find it */
function WasteRow() {
  const s = useTablet()
  const found = useWaste((w) => w.days.length > 0)
  const entered = useLayout((l) => Boolean(l.layout?.waste?.length))
  const picked = useWaste((w) => w.calendar)
  const calendars = useHa(useShallow((h) => ofDomain(h.entities, 'calendar').filter((e) => !h.registry?.skip.includes(e.entity_id))))
  return (
    <>
      <Row
        Icon={Trash2}
        title={t('Remind me to put the bins out')}
        hint={t('The evening before the waste collection, until you say that the bins are out.')}
      >
        <Switch id="settings-waste" on={s.waste} label={t('Remind me to put the bins out')} onChange={() => s.set({ waste: !s.waste })} />
      </Row>
      {s.waste && (
        <Row Icon={CalendarPlus} title={t('Days of the waste collection')} hint={found ? t('Which bins are emptied on which day.') : t('No days are known yet. Enter them here, or use a calendar or a sensor of Home Assistant.')}>
          <button type="button" id="settings-waste-days" onClick={() => (tick(), planWaste())} className="h-11 touch-manipulation whitespace-nowrap rounded-xl bg-surface-2 px-4 text-[13px] font-semibold text-ink-2 hover:text-ink">
            {entered || found ? t('Change') : t('Enter the days')}
          </button>
        </Row>
      )}
      {s.waste && calendars.length > 0 && (
        <Row wide Icon={CalendarDays} title={t('Calendar of the waste collection')} hint={t('Pick it if the app does not find it by itself: everything in it counts as a collection.')}>
          <Select id="settings-waste-calendar" label={t('Calendar of the waste collection')} value={calendars.some((e) => e.entity_id === picked) ? picked! : ''} onPick={(v) => pickWasteCalendar(v || null)}>
            <option value="">{t('Automatic')}</option>
            {calendars.map((e) => (
              <option key={e.entity_id} value={e.entity_id}>
                {friendlyName(e)}
              </option>
            ))}
          </Select>
        </Row>
      )}
    </>
  )
}

/** All pictures of who rang at once, with a second press */
function ForgetVisitors({ ids, count }: { ids: string[]; count: number }) {
  const [asked, setAsked] = useState(false)
  return (
    <div className="flex justify-end pb-3">
      <button type="button" id="settings-visitors-delete" onClick={() => (tick(), asked ? forgetVisitors(ids) : setAsked(true))} className={`flex h-11 touch-manipulation items-center gap-2 rounded-xl bg-surface-2 px-4 text-[13px] font-semibold ${asked ? 'text-miss' : 'text-ink-2 hover:text-ink'}`}>
        <Trash2 size={16} />
        {asked ? t('Delete?') : t('Delete all pictures ({count})', { count })}
      </button>
    </div>
  )
}

function SoundPage() {
  const ring = useDoorbellSetting()
  const visits = useVisits()
  const s = useTablet()
  return (
    <div className={list}>
      <Row Icon={BellRing} title={t('Show who is at the door')} hint={t('When someone rings, the live picture of the doorbell opens by itself.')}>
        <Switch id="settings-doorbell" on={ring.on} label={t('Show who is at the door')} onChange={() => ring.set('on', !ring.on)} />
      </Row>
      <Row
        Icon={History}
        title={t('Keep pictures of who rings')}
        hint={t('While the app is open, it takes a few pictures with the camera at the door. They stay on this device for ten days, in the house log.')}
      >
        <Switch id="settings-visitors" on={ring.keep} label={t('Keep pictures of who rings')} onChange={() => ring.set('keep', !ring.keep)} />
      </Row>
      {visits.length > 0 && <ForgetVisitors ids={visits.map((v) => v.id)} count={visits.reduce((n, v) => n + v.shots.length, 0)} />}
      <Row Icon={Bell} title={t('Messages of Home Assistant')} hint={t('New messages appear at the top of the screen and stay in the list until you dismiss them.')}>
        <Switch id="settings-notices" on={s.notices} label={t('Messages of Home Assistant')} onChange={() => s.set({ notices: !s.notices })} />
      </Row>
      <Row Icon={WashingMachine} title={t('Say when a machine has finished')} hint={t('Washing machine, dryer, dishwasher and 3D printer: by their state, or by a power sensor of their plug.')}>
        <Switch id="settings-machines" on={s.machines} label={t('Say when a machine has finished')} onChange={() => s.set({ machines: !s.machines })} />
      </Row>
      <WasteRow />
      <Row Icon={Vibrate} title={t('Short buzz under the finger')} hint={t('On phones and tablets that can vibrate.')}>
        <Switch id="settings-haptics" on={s.haptics} label={t('Short buzz under the finger')} onChange={() => s.set({ haptics: !s.haptics })} />
      </Row>
      <div className="py-4">
        <SoundPanel />
      </div>
    </div>
  )
}

/** Whether there is a newer version of the app, and the way to it (ui/updateState.ts) */
function UpdateRow() {
  const { way, now, choice, busy, failed, brings, check, install, ask } = useUpdate()
  const waits = Boolean(now?.latest && isNewer(now.latest, now.version))
  useEffect(() => {
    if (waits) void ask()
  }, [waits, now?.latest, ask])
  if (!way) return null
  const when = now?.checked ? new Date(now.checked).toLocaleString(currentLang(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : null
  const hint = failed
    ? waits && !now?.error
      ? t('The update did not work: {reason}', { reason: failed })
      : t('The newest version could not be looked up: {reason}', { reason: failed })
    : waits
      ? [now?.latest === choice.skip && t('You skipped this version.'), updateBlocked(now?.blocked) ?? t('You have version {version}. Home Assistant keeps running, and your plan and settings stay.', { version: now?.version ?? '' })].filter(Boolean).join(' ')
      : now?.latest && when
        ? way === 'integration'
          ? t('You have the newest version. Checked {time}, by itself a few times a day.', { time: when })
          : t('You have the newest version. Checked {time}.', { time: when })
        : t('Asks the page of the project on GitHub for the newest version.')
  const button = 'flex h-11 touch-manipulation items-center justify-center gap-2 rounded-xl px-4 text-[13px] font-semibold disabled:opacity-60'
  return (
    <Row Icon={CircleArrowUp} title={waits ? t('Version {version} is available', { version: now?.latest ?? '' }) : t('Updates')} hint={hint} wide>
      {waits && brings && brings.length > 0 && (
        <div id="settings-update-news" className="mb-3.5">
          <NewsList list={brings} label={t("What's new")} />
        </div>
      )}
      {busy === 'install' ? (
        <UpdateProgress />
      ) : (
        <div id="settings-update" className="flex flex-wrap gap-2">
          {waits && !now?.blocked && (
            <button type="button" id="settings-update-install" onClick={() => void install()} className={`${button} bg-brand text-on-brand hover:bg-brand-600`}>
              {tc('button', 'Update')}
            </button>
          )}
          <button type="button" id="settings-update-check" disabled={busy !== null} onClick={() => void check()} className={`${button} bg-surface-2 text-ink-2 hover:text-ink`}>
            <RefreshCw size={15} className={busy === 'check' ? 'animate-spin motion-reduce:animate-none' : ''} />
            {t('Check for updates')}
          </button>
        </div>
      )}
    </Row>
  )
}

function HomePage({ onConnect }: { onConnect: () => void }) {
  const status = useHa((s) => s.status)
  const source = useHa((s) => s.source)
  const offline = useHa((s) => s.offline)
  const live = source?.kind === 'live'
  const inside = useHa((s) => s.embedded) || servedByHomeAssistant()
  const count = useHa((s) => countOf(s.entities))
  const button = 'flex h-11 touch-manipulation items-center justify-center gap-2 rounded-xl px-4 text-[13px] font-semibold'
  return (
    <div className={list}>
      <Row
        Icon={Wifi}
        title={status === 'connecting' ? t('Connecting') : status === 'error' ? t('Connection error') : offline ? t('No connection, trying again') : live ? t('Connected · {name}', { name: source?.label ?? '' }) : t('Demo mode')}
        hint={live ? tn(count, '{count} entity', '{count} entities') : t('The devices you see are samples. Connect your Home Assistant and the home follows it.')}
      >
        <button type="button" id="connection-open" onClick={onConnect} className={`${button} ${live ? 'bg-surface-2 text-ink-2 hover:text-ink' : 'bg-brand text-on-brand hover:bg-brand-600'}`}>
          {live ? t('Connection') : t('Connect')}
        </button>
      </Row>
      {!live && !inside && (
        <>
          <Row Icon={Download} title={t('Install in Home Assistant')} hint={t('Opens your own Home Assistant, right at the install button. Works on every installation.')}>
            <a id="settings-install" href={MARKETPLACE_URL} target="_blank" rel="noopener" className={`${button} bg-surface-2 text-ink-2 hover:text-ink`}>
              {t('Install')}
            </a>
          </Row>
          <Row Icon={Package} title={t('Install as an app (Home Assistant OS)')} hint={t('Another way, only for Home Assistant OS.')}>
            <a id="settings-install-app" href={INSTALL_URL} target="_blank" rel="noopener" className={`${button} bg-surface-2 text-ink-2 hover:text-ink`}>
              {t('Install')}
            </a>
          </Row>
        </>
      )}
      <UpdateRow />
      <Row Icon={RotateCcw} title={t('Load the app again')} hint={t('After an update of Moj dom 3D, or when something looks wrong. The plan stays.')}>
        <button type="button" onClick={() => location.reload()} className={`${button} bg-surface-2 text-ink-2 hover:text-ink`}>
          {t('Reload')}
        </button>
      </Row>
      <Row Icon={Smartphone} title={t('Version {version}', { version })} hint={t('These settings belong to this device only; the plan of the home is shared through Home Assistant.')}>
        <button type="button" id="settings-news" onClick={() => useUpdate.getState().showNews()} className={`${button} bg-surface-2 text-ink-2 hover:text-ink`}>
          {t("What's new")}
        </button>
      </Row>
      <Row Icon={Code} title={t('Source code on GitHub')} hint={t('Free software under the GPL-3.0 license, based on {name} by {author}.', { name: ORIGIN.name, author: ORIGIN.author })}>
        <a id="settings-source" href={REPO_URL} target="_blank" rel="noopener" className={`${button} bg-surface-2 text-ink-2 hover:text-ink`}>
          GitHub
        </a>
      </Row>
    </div>
  )
}

export default function SettingsDialog({ onConnect }: { onConnect: () => void }) {
  const page = useSettings((s) => s.page)
  const { show, close } = useSettings.getState()
  const tabs = useWheelScrollX<HTMLDivElement>()
  useEffect(() => {
    if (!page) return
    const onKey = (e: KeyboardEvent) => {
      // The window with the collection days and the one with the news lie over this one
      if (e.key !== 'Escape' || useWaste.getState().plan || useUpdate.getState().news) return
      e.stopPropagation()
      useSettings.getState().close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [page])
  if (!page) return null
  const connect = () => {
    close()
    onConnect()
  }
  return createPortal(
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/40 sm:p-6" onClick={close}>
      <div
        id="settings"
        role="dialog"
        aria-label={t('Settings')}
        onClick={(e) => e.stopPropagation()}
        className="pop-in glass flex h-dvh w-full max-w-[920px] flex-col overflow-hidden rounded-none sm:h-[min(720px,calc(100dvh-48px))] sm:rounded-3xl md:flex-row"
      >
        <nav className="flex shrink-0 flex-col gap-3 p-4 pb-0 md:w-60 md:border-r md:border-line md:pb-4" aria-label={t('Settings')}>
          <div className="flex items-center justify-between pl-2">
            <h2 className="text-[20px] font-semibold tracking-[-0.02em]">{t('Settings')}</h2>
            <button type="button" onClick={close} className="grid size-11 touch-manipulation place-items-center rounded-full bg-surface-2 text-ink-2 hover:text-ink md:hidden" title={t('Close')} aria-label={t('Close')}>
              <X size={19} />
            </button>
          </div>
          <div ref={tabs} data-wheel-row="settings" role="tablist" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-3 [scrollbar-width:none] md:mx-0 md:grid md:grid-cols-[minmax(0,1fr)] md:overflow-visible md:px-0 md:pb-0">
            {PAGES.map(([id, Icon, name]) => (
              <button
                key={id}
                type="button"
                role="tab"
                data-settings-page={id}
                aria-selected={page === id}
                onClick={() => (tick(), show(id))}
                className={`flex h-12 shrink-0 touch-manipulation items-center gap-3 whitespace-nowrap rounded-2xl px-3.5 text-left text-[14px] font-semibold transition-colors ${page === id ? 'bg-ink text-surface' : 'bg-surface-2 text-ink-2 hover:text-ink md:bg-transparent md:hover:bg-surface-2'}`}
              >
                <Icon size={19} className="shrink-0" />
                <span className="truncate">{name}</span>
              </button>
            ))}
          </div>
        </nav>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="hidden items-center justify-between px-7 pb-1 pt-5 md:flex">
            <h3 className="text-[17px] font-semibold">{PAGES.find(([id]) => id === page)?.[2]}</h3>
            <button type="button" id="settings-close" onClick={close} className="grid size-11 touch-manipulation place-items-center rounded-full bg-surface-2 text-ink-2 hover:text-ink" title={t('Close')} aria-label={t('Close')}>
              <X size={19} />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6 pt-1 sm:px-7" data-settings-body={page}>
            {createElement({ tablet: TabletPage, look: LookPage, sound: SoundPage, home: HomePage }[page], { onConnect: connect })}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
