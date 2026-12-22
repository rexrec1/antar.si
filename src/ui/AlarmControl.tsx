import { Delete, House, Luggage, Moon, Shield, ShieldOff, Siren, SlidersHorizontal, X, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { alarmAction, type AlarmService } from '@/ha/actions'
import { isUnavailable, num, stateLabel } from '@/ha/derive'
import type { HassEntity } from '@/ha/types'
import { t, tc } from '@/i18n'
import { tick } from './haptics'
import { HOLD_MS, useHold } from './HoldButton'

/*
 * Security system (alarm_control_panel): every mode the panel has can be set. The modes come from the entity's
 * supported_features bits, so a mode Home Assistant would not accept is not shown (e.g. a manual alarm whose arming_states
 * are only away and night). Without that info (old integrations): home, away, night. A panel that asks for a code
 * (code_format) gets a code field with a keypad; the code is sent when arming too if that needs it (code_arm_required).
 * Without a code disarming needs a held button. Trigger (TRIGGER bit): when triggered the home shows a visual alarm
 * (scene/AlarmFlash.tsx, ui/AlarmBanner).
 */

/** Whether it supports triggering (AlarmControlPanelEntityFeature.TRIGGER) */
export const canTrigger = (e: HassEntity) => ((num(e.attributes.supported_features) ?? 0) & 8) !== 0

export interface AlarmMode {
  feature: number
  state: string
  service: AlarmService
  label: string
  Icon: LucideIcon
}
const MODES: AlarmMode[] = [
  { feature: 1, state: 'armed_home', service: 'alarm_arm_home', label: t('Home'), Icon: House },
  { feature: 2, state: 'armed_away', service: 'alarm_arm_away', label: t('Away'), Icon: Shield },
  { feature: 4, state: 'armed_night', service: 'alarm_arm_night', label: t('Night'), Icon: Moon },
  { feature: 32, state: 'armed_vacation', service: 'alarm_arm_vacation', label: t('Vacation'), Icon: Luggage },
  { feature: 16, state: 'armed_custom_bypass', service: 'alarm_arm_custom_bypass', label: t('Custom'), Icon: SlidersHorizontal },
]

/** Arming modes the entity supports (HA AlarmControlPanelEntityFeature) */
export function alarmModes(e: HassEntity): AlarmMode[] {
  const f = num(e.attributes.supported_features)
  return MODES.filter((m) => (f == null ? m.feature <= 4 : (f & m.feature) !== 0))
}

/** Color of the state: triggered red, arming / pending orange, armed brand color, disarmed gray */
export function alarmTone(state: string) {
  if (state === 'triggered') return 'bg-miss text-on-tint'
  if (state === 'arming' || state === 'pending') return 'bg-warn-50 text-warn'
  if (state.startsWith('armed')) return 'bg-brand-50 text-brand'
  return 'bg-surface-2 text-ink-2'
}

export function AlarmControl({ e }: { e: HassEntity }) {
  const [code, setCode] = useState('')
  const dead = isUnavailable(e)
  const needCode = Boolean(e.attributes.code_format)
  const armCode = needCode && e.attributes.code_arm_required !== false
  const modes = alarmModes(e)
  const run = (service: AlarmService) => {
    const withCode = service === 'alarm_disarm' ? needCode : armCode
    void alarmAction(e, service, withCode ? code : undefined)
    setCode('')
  }
  const btn = (key: string, label: string, Icon: LucideIcon, active: boolean, onClick: () => void) => (
    <button
      key={key}
      type="button"
      disabled={dead}
      data-alarm={key}
      onClick={() => {
        tick()
        onClick()
      }}
      className={`flex min-h-16 min-w-0 touch-manipulation items-center gap-2.5 rounded-[20px] px-2.5 text-left text-[13.5px] font-semibold transition-colors disabled:opacity-50 text-ink ${active ? 'bg-(--tint)/14 ring-2 ring-inset ring-(--tint)' : 'bg-surface-2'}`}
      style={{ '--tint': key === 'disarmed' ? 'var(--ink-2)' : 'var(--ok)' } as React.CSSProperties}
    >
      <span className={`grid size-10 shrink-0 place-items-center rounded-full ${active ? 'bg-(--tint) text-surface' : 'bg-surface text-ink-2'}`}>
        <Icon size={19} />
      </span>
      <span className="min-w-0 truncate">{label}</span>
    </button>
  )
  // The mode's own button shows the state already; the line is for what has no button (arming, triggered) and who changed it
  const who = typeof e.attributes.changed_by === 'string' ? e.attributes.changed_by : ''
  const shown = e.state === 'disarmed' || modes.some((m) => m.state === e.state)
  return (
    <div className="grid gap-3">
      {(!shown || who) && (
        <p className={`flex items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-[14px] font-semibold ${alarmTone(e.state)}`}>
          <span>{stateLabel(e)}</span>
          {who && <span className="truncate text-[12.5px] font-medium opacity-80">{who}</span>}
        </p>
      )}
      {needCode && <CodeField digits={e.attributes.code_format === 'number'} value={code} onChange={setCode} placeholder={armCode ? t('Alarm code (to arm and disarm)') : t('Alarm code (to disarm)')} />}
      <div className="grid grid-cols-2 gap-2">
        {e.state === 'disarmed' || needCode ? (
          btn('disarmed', t('Disarmed'), ShieldOff, e.state === 'disarmed', () => run('alarm_disarm'))
        ) : (
          <HeldMode id="disarmed" label={t('Disarmed')} title={t('Hold to disarm')} Icon={ShieldOff} tint="var(--ink-2)" disabled={dead} onHold={() => run('alarm_disarm')} />
        )}
        {modes.map((m) => btn(m.state, m.label, m.Icon, e.state === m.state, () => run(m.service)))}
        {canTrigger(e) && <HeldMode id="triggered" label={t('Trigger')} title={t('Hold to sound the alarm')} Icon={Siren} tint="var(--miss)" filled={e.state === 'triggered'} disabled={dead} onHold={() => run('alarm_trigger')} />}
      </div>
    </div>
  )
}

/** A mode a stray touch must not choose, so it is held (ui/HoldButton.tsx): sounding the siren, and disarming on a panel without a code */
function HeldMode({ id, label, title, Icon, tint, filled, disabled, onHold }: { id: string; label: string; title: string; Icon: LucideIcon; tint: string; filled?: boolean; disabled: boolean; onHold: () => void }) {
  const { held, hint, handlers } = useHold(onHold)
  return (
    <button
      type="button"
      disabled={disabled}
      data-alarm={id}
      data-hold={held ? '1' : '0'}
      {...handlers}
      title={title}
      className="relative flex min-h-16 min-w-0 touch-manipulation select-none items-center gap-2.5 overflow-hidden rounded-[20px] px-2.5 text-left text-[13.5px] font-semibold disabled:opacity-50"
      style={filled ? { background: tint, color: 'var(--on-tint)' } : id === 'disarmed' ? { background: 'var(--surface-2)' } : { background: `color-mix(in srgb, ${tint} 12%, transparent)`, color: tint }}
    >
      <span className="absolute inset-0 origin-left" style={{ background: `color-mix(in srgb, ${tint} 35%, transparent)`, transform: held ? 'scaleX(1)' : 'scaleX(0)', transition: held ? `transform ${HOLD_MS}ms linear` : 'transform 180ms ease-out' }} />
      <span className={`relative grid size-10 shrink-0 place-items-center rounded-full ${filled ? 'bg-white/25' : id === 'disarmed' ? 'bg-surface text-ink-2' : 'bg-surface'}`}>
        <Icon size={19} />
      </span>
      <span className="relative min-w-0 truncate">{hint ? t('Hold the button') : label}</span>
    </button>
  )
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back']

/** The code of the alarm: a field, and for a code of digits big keys below it (the tablet's own keyboard stays closed) */
export function CodeField({ digits, value, onChange, placeholder }: { digits: boolean; value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="grid gap-2">
      <input
        type="password"
        inputMode={digits ? 'none' : 'text'}
        autoComplete="off"
        value={value}
        onChange={(ev) => onChange(ev.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-12 w-full rounded-2xl bg-surface-2 px-4 text-center text-[20px] tracking-[0.3em] text-ink outline-none placeholder:text-[13px] placeholder:tracking-normal placeholder:text-ink-3"
      />
      {digits && (
        <div className="grid grid-cols-3 gap-2" data-keypad>
          {KEYS.map((k) => (
            <button
              key={k}
              type="button"
              aria-label={k === 'clear' ? tc('action', 'Clear') : k === 'back' ? t('Delete the last digit') : k}
              onClick={() => {
                tick()
                onChange(k === 'clear' ? '' : k === 'back' ? value.slice(0, -1) : value + k)
              }}
              className="grid h-13 touch-manipulation place-items-center rounded-[18px] bg-surface-2 text-[21px] font-semibold tabular-nums transition-colors active:bg-line"
            >
              {k === 'clear' ? <X size={20} className="text-ink-2" /> : k === 'back' ? <Delete size={20} className="text-ink-2" /> : k}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
