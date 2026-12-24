import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, ChevronsLeftRight, ChevronsRightLeft, Square, type LucideIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { coverCommand, setCoverPosition, setCoverTilt } from '@/ha/actions'
import { deviceClass, isActive, isUnavailable, num, stateLabel } from '@/ha/derive'
import { needsHold } from '@/ha/guard'
import type { HassEntity } from '@/ha/types'
import { t, tc } from '@/i18n'
import type { Item, ItemKind } from '@/model/types'
import { BigSlider } from './BigSlider'
import { tick } from './haptics'
import { useHold } from './HoldButton'
import { useLive } from './useLive'

/*
 * Cover (blind, shutter, curtain, awning, garage door, gate): a picture of it that is also the control. Drag its edge to
 * where it should stop, or press open, stop, close. Opening a garage door or a gate waits for a held button (ha/guard.ts):
 * while it is closed its picture only shows it.
 */

type Look = 'blind' | 'curtain' | 'awning' | 'garage' | 'gate'
const LOOK: Record<string, Look> = { curtain: 'curtain', awning: 'awning', garage: 'garage', gate: 'gate', door: 'gate' }
/** The look by the item it moves, for a motor that does not say what it is */
const ITEM_LOOK: Partial<Record<ItemKind, Look>> = { garageDoor: 'garage', gate: 'gate', drivewayGate: 'gate', door: 'gate', awning: 'awning' }
/** Cover feature bits of Home Assistant (CoverEntityFeature) */
const F = { POSITION: 4, STOP: 8 }

export function CoverControl({ e, item }: { e: HassEntity; item?: Item }) {
  const look = LOOK[deviceClass(e)] ?? (item && ITEM_LOOK[item.kind]) ?? 'blind'
  const features = num(e.attributes.supported_features)
  const dead = isUnavailable(e)
  const open = isActive(e)
  const can = (bit: number) => features == null || (features & bit) !== 0
  const position = num(e.attributes.current_position) ?? (open ? 100 : 0)
  const guarded = needsHold(e, item?.kind)
  const drag = !dead && can(F.POSITION) && !guarded
  const { shown, change, cancel } = useLive(position, (v) => void setCoverPosition(e, v), null)
  const box = useRef<HTMLDivElement>(null)
  const down = useRef(false)
  const [dragging, setDragging] = useState(false)
  const sideways = look === 'curtain' || look === 'gate'
  /** Position (100 open) under the finger: a blind's edge is where it ends, a curtain opens from the middle, a gate slides aside */
  const at = (x: number, y: number) => {
    const r = box.current!.getBoundingClientRect()
    const u = Math.min(1, Math.max(0, (x - r.left) / r.width))
    const v = Math.min(1, Math.max(0, (y - r.top) / r.height))
    const p = look === 'curtain' ? Math.abs(u - 0.5) * 2 : look === 'gate' ? 1 - u : look === 'awning' ? v : 1 - v
    return Math.round(p * 20) * 5
  }
  const moving = e.state === 'opening' || e.state === 'closing'
  const gap = 100 - shown
  const slow = dragging ? 'none' : 'all 420ms cubic-bezier(0.2, 0.8, 0.2, 1)'
  return (
    <div className="grid gap-3">
      <div className="flex gap-2">
        <div
          ref={box}
          role="slider"
          tabIndex={drag ? 0 : -1}
          aria-label={t('Position')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(shown)}
          aria-valuetext={t('{percent}%', { percent: Math.round(shown) })}
          aria-disabled={!drag}
          data-cover-picture={look}
          className={`relative h-52 min-w-0 flex-1 select-none overflow-hidden rounded-[20px] ring-1 ring-line ${drag ? `${sideways ? 'touch-pan-y' : 'touch-none'} cursor-pointer` : ''}`}
          style={{ background: 'linear-gradient(180deg, #8fc4f2 0%, #cfe6f6 55%, #b8d39a 56%, #93b878 100%)' }}
          onPointerDown={(ev) => {
            if (!drag || ev.button > 0) return
            down.current = true
            setDragging(true)
            ev.currentTarget.setPointerCapture(ev.pointerId)
            change(at(ev.clientX, ev.clientY), false)
          }}
          onPointerMove={(ev) => down.current && change(at(ev.clientX, ev.clientY), false)}
          onPointerUp={(ev) => {
            if (!down.current) return
            down.current = false
            setDragging(false)
            change(at(ev.clientX, ev.clientY), true)
          }}
          onPointerCancel={() => {
            down.current = false
            setDragging(false)
            cancel()
          }}
          onKeyDown={(ev) => {
            const d = { ArrowUp: 5, ArrowRight: 5, ArrowDown: -5, ArrowLeft: -5 }[ev.key]
            if (!d || !drag) return
            ev.preventDefault()
            ev.stopPropagation() // arrow keys must not move the camera
            change(Math.min(100, Math.max(0, shown + d)), true)
          }}
        >
          {/* The window (or the drive behind a gate and a garage door) */}
          {look !== 'garage' && look !== 'gate' && (
            <>
              <span className="absolute inset-y-0 left-1/2 w-2 -translate-x-1/2 bg-white/90" />
              <span className="absolute inset-0 rounded-[20px] border-8 border-white/90" />
            </>
          )}
          {look === 'curtain' ? (
            [0, 1].map((i) => (
              <span
                key={i}
                className={`absolute inset-y-0 ${i ? 'right-0' : 'left-0'}`}
                style={{
                  width: `${12 + gap * 0.385}%`,
                  transition: slow,
                  background: 'repeating-linear-gradient(90deg, #efe9dd 0 6px, #d8cfbd 10px, #efe9dd 14px)',
                  boxShadow: '0 0 18px rgb(0 0 0 / 0.25)',
                }}
              />
            ))
          ) : look === 'gate' ? (
            <span
              className="absolute inset-y-[14%] left-0 w-full rounded-md"
              style={{ transform: `translateX(${-shown * 0.92}%)`, transition: slow, background: 'repeating-linear-gradient(180deg, #3b4048 0 14px, #23272d 14px 18px)', boxShadow: '0 8px 24px rgb(0 0 0 / 0.35)' }}
            />
          ) : (
            <span
              className="absolute inset-x-0 top-0"
              style={{
                height: `${look === 'awning' ? 8 + shown * 0.6 : 5 + gap * 0.95}%`,
                transition: slow,
                background:
                  look === 'garage'
                    ? 'repeating-linear-gradient(180deg, #f3f4f6 0 40px, #c9ced6 40px 42px)'
                    : look === 'awning'
                      ? 'repeating-linear-gradient(90deg, #f6f1e6 0 22px, #d9694f 22px 44px)'
                      : 'repeating-linear-gradient(180deg, #f4f5f7 0 9px, #cdd2da 9px 12px)',
                boxShadow: '0 10px 24px rgb(0 0 0 / 0.28)',
              }}
            >
              <span className="absolute inset-x-0 bottom-0 h-2 bg-black/20" />
              {drag && <span className="absolute bottom-3 left-1/2 h-1.5 w-12 -translate-x-1/2 rounded-full bg-black/25" />}
            </span>
          )}
          <span className="absolute bottom-3 left-3 rounded-full bg-black/55 px-3 py-1 text-[13px] font-semibold tabular-nums text-white">
            {dead ? stateLabel(e) : moving ? stateLabel(e) : shown >= 100 ? t('Open') : shown <= 0 ? t('Closed') : t('{percent}% open', { percent: Math.round(shown) })}
          </span>
        </div>
        <div className="grid w-20 shrink-0 grid-rows-3 gap-2">
          <CoverButton label={tc('action', 'Open')} Icon={sideways ? ChevronsLeftRight : look === 'awning' ? ArrowDownToLine : ArrowUp} active={e.state === 'opening'} disabled={dead} hold={guarded} onRun={() => void coverCommand(e, 'open_cover')} />
          <CoverButton label={t('Stop')} Icon={Square} disabled={dead || !can(F.STOP)} onRun={() => void coverCommand(e, 'stop_cover')} />
          <CoverButton label={t('Close')} Icon={sideways ? ChevronsRightLeft : look === 'awning' ? ArrowUpToLine : ArrowDown} active={e.state === 'closing'} disabled={dead} onRun={() => void coverCommand(e, 'close_cover')} />
        </div>
      </div>
      {num(e.attributes.current_tilt_position) != null && (
        <BigSlider size="md" label={t('Slat tilt')} color="var(--cover)" ink="var(--on-tint)" live={false} disabled={dead} value={num(e.attributes.current_tilt_position) ?? 0} onSet={(v) => void setCoverTilt(e, v)} />
      )}
    </div>
  )
}

function CoverButton({ label, Icon, onRun, active, disabled, hold }: { label: string; Icon: LucideIcon; onRun: () => void; active?: boolean; disabled?: boolean; hold?: boolean }) {
  const { held, hint, handlers } = useHold(onRun)
  return (
    <button
      type="button"
      disabled={disabled}
      title={label}
      data-hold={hold ? (held ? '1' : '0') : undefined}
      {...(hold ? handlers : { onClick: () => (tick(), onRun()) })}
      className={`relative grid touch-manipulation select-none place-items-center content-center gap-1 overflow-hidden rounded-[18px] text-[11.5px] font-semibold transition-colors disabled:opacity-40 ${active ? 'text-on-tint' : 'bg-surface-2 text-ink-2 hover:text-ink'}`}
      style={active ? { background: 'var(--cover)' } : undefined}
    >
      {hold && <span className="absolute inset-x-0 bottom-0 bg-brand/30" style={{ height: held ? '100%' : 0, transition: held ? 'height 700ms linear' : 'height 180ms' }} />}
      <Icon size={20} strokeWidth={2.3} className="relative" />
      <span className="relative max-w-full truncate px-1">{hint ? t('Hold') : label}</span>
    </button>
  )
}
