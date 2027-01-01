import { Moon, Sun, SunMoon, Sunrise, Sunset, type LucideIcon } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
import { msg, t } from '@/i18n'
import { tick } from './haptics'
import { Popover } from './Popover'
import { chooseDay, type Daypart, type DayChoice, useDayChoice, useSunlight } from './useSunlight'

const PARTS: [Daypart, string, LucideIcon][] = [
  ['morning', msg('Morning'), Sunrise],
  ['day', msg('Day'), Sun],
  ['evening', msg('Evening'), Sunset],
  ['night', msg('Night'), Moon],
]
const nameOf = (part: Daypart) => t(PARTS.find(([p]) => p === part)![1])

/** The chosen time of day in words ("Automatic: Evening") and its icon: the button in the top bar, the row in the "More" menu */
export function useDaylight(): { name: string; Icon: LucideIcon } {
  const choice = useDayChoice()
  const part = useSunlight((s) => s.part)
  if (choice === 'auto') return { name: t('Automatic: {name}', { name: nameOf(part) }), Icon: SunMoon }
  return { name: nameOf(choice), Icon: PARTS.find(([p]) => p === choice)![2] }
}

/**
 * Which light the home stands in (ui/useSunlight.ts): the one of the sun outside, or always the same. In the settings, under
 * the button of the top bar and in the "More" menu (narrow: two in a row). The interface is dark when it is night there.
 */
export function DaylightControls({ id, narrow = false }: { id: string; narrow?: boolean }) {
  const choice = useDayChoice()
  const part = useSunlight((s) => s.part)
  const pick = (to: DayChoice) => {
    tick()
    chooseDay(to)
  }
  const look = (on: boolean) => (on ? 'bg-ink text-surface' : 'bg-surface-2 text-ink-2 hover:text-ink')
  return (
    <div id={id} role="group" aria-label={t('Time of day')} className={`grid gap-1.5 ${narrow ? 'grid-cols-2' : 'grid-cols-4'}`}>
      <button
        type="button"
        data-daypart="auto"
        aria-pressed={choice === 'auto'}
        onClick={() => pick('auto')}
        className={`col-span-full flex h-11 min-w-0 touch-manipulation items-center justify-center gap-2 rounded-2xl px-3 text-[13px] font-semibold transition-colors ${look(choice === 'auto')}`}
      >
        <SunMoon size={16} className="shrink-0" />
        <span className="truncate">{choice === 'auto' ? t('Automatic: {name}', { name: nameOf(part) }) : t('Automatic')}</span>
      </button>
      {PARTS.map(([p, name, Icon]) => (
        <button
          key={p}
          type="button"
          data-daypart={p}
          aria-pressed={choice === p}
          onClick={() => pick(p)}
          className={`flex min-w-0 touch-manipulation items-center justify-center rounded-2xl text-[12.5px] font-semibold transition-colors ${narrow ? 'h-11 gap-1.5 px-2' : 'h-14 flex-col gap-1 px-1'} ${look(choice === p)}`}
        >
          <Icon size={17} className="shrink-0" />
          <span className="max-w-full truncate">{t(name)}</span>
        </button>
      ))}
    </div>
  )
}

/** The button in the top bar; its card opens below it */
export function DaylightButton({ className }: { className: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => setOpen(false), [])
  const { name, Icon } = useDaylight()
  const title = t('Time of day: {name}', { name })
  return (
    <>
      <button ref={ref} type="button" id="daylight-open" aria-haspopup="dialog" aria-expanded={open} aria-label={title} title={title} onClick={() => setOpen((v) => !v)} className={className}>
        <Icon size={18} />
      </button>
      {open && (
        <Popover anchor={ref} onClose={close} label={t('Time of day')} id="daylight-card" width={320}>
          <DaylightControls id="daylight-parts" />
        </Popover>
      )}
    </>
  )
}
