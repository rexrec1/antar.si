import { BatteryCharging, BatteryFull, BatteryLow, BatteryMedium, Crosshair, DoorOpen, Fan, House, Lock, LockOpen, Pause, Play, RotateCcw, RotateCw, Scissors, TriangleAlert, Waves, type LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { lockCommand, mowerCommand, setFanDirection, setFanOscillate, setFanPercentage, setFanPreset, setVacuumSpeed, toggle, vacuumCommand } from '@/ha/actions'
import { robotMap, stillUrl } from '@/ha/camera'
import { isActive, isUnavailable, num, stateLabel } from '@/ha/derive'
import { useHa } from '@/ha/store'
import type { HassEntity } from '@/ha/types'
import { t, tc } from '@/i18n'
import { BigSlider } from './BigSlider'
import { tick } from './haptics'
import { HoldButton } from './HoldButton'
import { tintOf } from './tints'

/* Locks, fans, robot vacuums and lawn mowers: the controls of the cards (ui/Controls.tsx) */

const listOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/** A finger sized button with an icon and a word */
export function Action({ label, Icon, onRun, active, tint, disabled }: { label: string; Icon: LucideIcon; onRun: () => void; active?: boolean; tint?: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={active}
      title={label}
      onClick={() => {
        tick()
        onRun()
      }}
      className={`grid h-16 min-w-0 touch-manipulation place-items-center content-center gap-1 rounded-[18px] px-1 text-[12px] font-semibold transition-colors disabled:opacity-40 ${active ? (tint ? 'text-white' : 'bg-ink text-surface') : 'bg-surface-2 text-ink-2 hover:text-ink'}`}
      style={active && tint ? { background: tint } : undefined}
    >
      <Icon size={20} strokeWidth={2.2} />
      <span className="max-w-full truncate">{label}</span>
    </button>
  )
}

/** Named choices (presets, modes, speeds) */
export function Choices({ items, value, onPick, label, disabled }: { items: [string, string][]; value?: string; onPick: (v: string) => void; label?: string; disabled?: boolean }) {
  if (!items.length) return null
  return (
    <div className="grid gap-1.5">
      {label && <span className="text-[12px] font-semibold text-ink-2">{label}</span>}
      <div className="flex flex-wrap gap-1.5">
        {items.map(([v, word]) => (
          <button
            key={v}
            type="button"
            disabled={disabled}
            aria-pressed={value === v}
            onClick={() => {
              tick()
              onPick(v)
            }}
            className={`h-11 max-w-full touch-manipulation truncate rounded-xl px-3.5 text-[13px] font-semibold transition-colors disabled:opacity-50 ${value === v ? 'bg-ink text-surface' : 'bg-surface-2 text-ink-2 hover:text-ink'}`}
          >
            {word}
          </button>
        ))}
      </div>
    </div>
  )
}

/* ---------- lock ---------- */

export function LockControl({ e }: { e: HassEntity }) {
  const [code, setCode] = useState('')
  const dead = isUnavailable(e)
  const locked = e.state === 'locked'
  const busy = e.state === 'locking' || e.state === 'unlocking'
  const latch = ((num(e.attributes.supported_features) ?? 0) & 1) !== 0
  const needCode = Boolean(e.attributes.code_format)
  const run = (cmd: 'lock' | 'unlock' | 'open') => {
    void lockCommand(e, cmd, needCode ? code : undefined)
    setCode('')
  }
  const tint = tintOf(e)
  return (
    <div className="grid gap-3">
      <div className="tinted flex items-center gap-3 rounded-[20px] px-4 py-3.5" style={{ '--tint': tint } as React.CSSProperties}>
        {e.state === 'jammed' ? <TriangleAlert size={26} /> : locked ? <Lock size={26} /> : <LockOpen size={26} />}
        <span className="min-w-0 flex-1 truncate text-[17px] font-semibold">{stateLabel(e)}</span>
        {typeof e.attributes.changed_by === 'string' && e.attributes.changed_by && <span className="truncate text-[12px] opacity-80">{e.attributes.changed_by}</span>}
      </div>
      {needCode && (
        <input
          type="password"
          inputMode="numeric"
          autoComplete="off"
          value={code}
          onChange={(ev) => setCode(ev.target.value)}
          placeholder={t('Lock code')}
          className="min-h-12 rounded-xl border border-line bg-surface px-3 text-[16px] tracking-widest outline-none focus:border-brand"
        />
      )}
      {locked ? (
        <HoldButton label={t('Hold to unlock')} Icon={LockOpen} tint="var(--miss)" disabled={dead || busy} onHold={() => run('unlock')} />
      ) : (
        <button
          type="button"
          disabled={dead || busy}
          onClick={() => {
            tick()
            run('lock')
          }}
          className="flex h-16 touch-manipulation items-center justify-center gap-2.5 rounded-[20px] text-[15px] font-semibold text-white disabled:opacity-50"
          style={{ background: 'var(--ok)' }}
        >
          <Lock size={20} strokeWidth={2.2} />
          {tc('action', 'Lock')}
        </button>
      )}
      {latch && <HoldButton label={t('Hold to open the door')} Icon={DoorOpen} tint="var(--brand)" disabled={dead || busy} onHold={() => run('open')} />}
    </div>
  )
}

/* ---------- fan ---------- */

/** The power button beside a big slider */
export function PowerTile({ e, tint }: { e: HassEntity; tint: string }) {
  const on = isActive(e)
  const label = on ? t('Turn off') : t('Turn on')
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title={label}
      disabled={isUnavailable(e)}
      onClick={() => {
        tick()
        void toggle(e)
      }}
      className={`grid size-16 shrink-0 touch-manipulation place-items-center rounded-[20px] transition-colors disabled:opacity-50 ${on ? 'text-white' : 'bg-surface-2 text-ink-2 hover:text-ink'}`}
      style={on ? { background: tint } : undefined}
    >
      <Fan size={24} strokeWidth={2.1} className={on ? 'motion-safe:animate-[spin_2.4s_linear_infinite]' : ''} />
    </button>
  )
}

export function FanControl({ e }: { e: HassEntity }) {
  const on = isActive(e)
  const dead = isUnavailable(e)
  const pct = num(e.attributes.percentage)
  const step = num(e.attributes.percentage_step) ?? 1
  const speeds = step >= 16 ? Math.round(100 / step) : 0
  const now = pct && speeds ? Math.round(pct / step) : 0
  const presets = listOf(e.attributes.preset_modes)
  const oscillates = typeof e.attributes.oscillating === 'boolean'
  const direction = e.attributes.direction
  return (
    <div className="grid gap-3">
      <div className="flex gap-2">
        <PowerTile e={e} tint="var(--air)" />
        {speeds > 1 ? (
          <div role="group" aria-label={t('Speed')} className="flex min-w-0 flex-1 gap-1.5">
            {Array.from({ length: speeds }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                type="button"
                disabled={dead}
                aria-pressed={on && now === n}
                aria-label={t('Speed {number}', { number: n })}
                onClick={() => {
                  tick()
                  void setFanPercentage(e, Math.min(100, n * step))
                }}
                className={`flex h-16 min-w-0 flex-1 touch-manipulation items-end justify-center gap-[3px] rounded-[18px] pb-5 transition-colors ${on && now >= n ? 'text-white' : 'bg-surface-2 text-ink-3 hover:text-ink'}`}
                style={on && now >= n ? { background: 'var(--air)' } : undefined}
              >
                {Array.from({ length: n }, (_, i) => (
                  <span key={i} className="w-1 rounded-full bg-current" style={{ height: 8 + ((i + 1) * 16) / speeds }} />
                ))}
              </button>
            ))}
          </div>
        ) : pct != null || on ? (
          <BigSlider label={t('Speed')} Icon={Waves} color="var(--air)" ink="#fff" value={on ? (pct ?? 100) : 0} text={on ? undefined : t('Off')} disabled={dead} onSet={(v) => void setFanPercentage(e, v)} />
        ) : (
          <span className="flex flex-1 items-center rounded-[20px] bg-surface-2 px-4 text-[15px] font-semibold text-ink-2">{stateLabel(e)}</span>
        )}
      </div>
      {(oscillates || typeof direction === 'string') && (
        <div className="grid grid-cols-2 gap-2">
          {oscillates && <Action label={t('Oscillation')} Icon={Waves} active={e.attributes.oscillating === true} tint="var(--air)" disabled={dead} onRun={() => void setFanOscillate(e, !e.attributes.oscillating)} />}
          {typeof direction === 'string' && (
            <Action
              label={direction === 'reverse' ? t('Winter (up)') : t('Summer (down)')}
              Icon={direction === 'reverse' ? RotateCcw : RotateCw}
              disabled={dead}
              onRun={() => void setFanDirection(e, direction === 'reverse' ? 'forward' : 'reverse')}
            />
          )}
        </div>
      )}
      <Choices label={t('Preset')} items={presets.map((m) => [m, m])} value={typeof e.attributes.preset_mode === 'string' ? e.attributes.preset_mode : undefined} onPick={(m) => void setFanPreset(e, m)} disabled={dead} />
    </div>
  )
}

/* ---------- robots ---------- */

/** Battery with its level: the icon tells it at a glance, red when nearly empty */
export function Battery({ level, charging }: { level: number; charging?: boolean }) {
  const Icon = charging ? BatteryCharging : level > 70 ? BatteryFull : level > 25 ? BatteryMedium : BatteryLow
  return (
    <span className={`flex shrink-0 items-center gap-1 text-[13px] font-semibold tabular-nums ${level <= 15 && !charging ? 'text-miss' : ''}`}>
      <Icon size={18} />
      {t('{percent}%', { percent: Math.round(level) })}
    </span>
  )
}

/** The map the robot draws of the home, refreshed while it drives */
function RobotMap({ e, busy }: { e: HassEntity; busy: boolean }) {
  const source = useHa((s) => s.source)
  const registry = useHa((s) => s.registry)
  const map = useHa((s) => robotMap(registry, s.entities, e.entity_id))
  const [turn, setTurn] = useState(0)
  const [broken, setBroken] = useState(false)
  useEffect(() => {
    if (!busy) return
    const id = window.setInterval(() => setTurn((n) => n + 1), 5000)
    return () => window.clearInterval(id)
  }, [busy])
  const url = map ? stillUrl(source, map, `${map.state}-${turn}`) : null
  if (!url || broken) return null
  return <img src={url} alt={t('Map')} data-robot-map className="max-h-[300px] w-full rounded-[20px] bg-surface-2 object-contain" draggable={false} onError={() => setBroken(true)} />
}

export function RobotControl({ e }: { e: HassEntity }) {
  const mower = e.entity_id.startsWith('lawn_mower.')
  const dead = isUnavailable(e)
  const busy = e.state === (mower ? 'mowing' : 'cleaning')
  const battery = num(e.attributes.battery_level)
  const speeds = listOf(e.attributes.fan_speed_list)
  const tint = mower ? 'var(--ok)' : 'var(--air)'
  const status = typeof e.attributes.status === 'string' && e.attributes.status ? e.attributes.status : null
  return (
    <div className="grid gap-3">
      <div className="tinted flex items-center gap-3 rounded-[20px] px-4 py-3.5" style={{ '--tint': e.state === 'error' ? 'var(--miss)' : tint } as React.CSSProperties}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[17px] font-semibold">{stateLabel(e)}</span>
          {status && <span className="block truncate text-[12px] opacity-80">{status}</span>}
        </span>
        {battery != null && <Battery level={battery} charging={e.state === 'docked' && battery < 100} />}
      </div>
      {!mower && <RobotMap e={e} busy={busy} />}
      <div className={`grid gap-2 ${mower ? 'grid-cols-3' : 'grid-cols-4'}`}>
        <Action
          label={mower ? t('Mow') : e.state === 'paused' ? t('Resume') : t('Start')}
          Icon={mower ? Scissors : Play}
          active={busy}
          tint={tint}
          disabled={dead}
          onRun={() => void (mower ? mowerCommand(e, 'start_mowing') : vacuumCommand(e, 'start'))}
        />
        <Action label={t('Pause')} Icon={Pause} active={e.state === 'paused'} disabled={dead} onRun={() => void (mower ? mowerCommand(e, 'pause') : vacuumCommand(e, 'pause'))} />
        <Action label={t('Dock')} Icon={House} active={e.state === 'docked' || e.state === 'returning'} disabled={dead} onRun={() => void (mower ? mowerCommand(e, 'dock') : vacuumCommand(e, 'return_to_base'))} />
        {!mower && <Action label={t('Locate')} Icon={Crosshair} disabled={dead} onRun={() => void vacuumCommand(e, 'locate')} />}
      </div>
      <Choices label={t('Suction power')} items={speeds.map((s) => [s, s])} value={typeof e.attributes.fan_speed === 'string' ? e.attributes.fan_speed : undefined} onPick={(s) => void setVacuumSpeed(e, s)} disabled={dead} />
    </div>
  )
}
