import { FlipHorizontal2, Move, MoveHorizontal, MoveVertical, RotateCcw, RotateCw } from 'lucide-react'
import { createElement } from 'react'
import { take, type Carried } from '@/scene/carry'
import { t } from '@/i18n'
import { tick } from './haptics'

/*
 * Touch screens: next to what is selected in edit mode. The round button is what a finger moves it by: everywhere else a finger
 * moves the camera (scene/carry.ts). Beside it what one does next most often: turning it, turning the way a door opens, or the
 * height on the wall. A room has a smaller one at each of its sides. All of them follow what they move, so they stay under the finger.
 */

const side = 'pointer-events-auto grid size-11 shrink-0 touch-manipulation place-items-center rounded-full text-ink-2 active:bg-surface-2 active:text-ink'

const grab = (what: Carried) => ({
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    take(what, e.nativeEvent)
  },
  onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
})

export function GripBar({ what, onTurn, onFlip, height }: { what: Carried; onTurn?: (dir: 1 | -1) => void; onFlip?: () => void; /** It hangs on a wall: up and down too */ height?: boolean }) {
  const button = (Icon: typeof Move, title: string, run: () => void) => (
    <button type="button" className={side} title={title} aria-label={title} onClick={() => (tick(), run())}>
      {createElement(Icon, { size: 19 })}
    </button>
  )
  return (
    <div data-grip-bar className="glass hidden items-center gap-0.5 rounded-full p-1 shadow-lg pointer-coarse:flex">
      {onTurn && button(RotateCcw, t('Rotate left'), () => onTurn(-1))}
      <button
        type="button"
        data-grip={what.type}
        title={t('Drag here to move it')}
        aria-label={t('Drag here to move it')}
        className="pointer-events-auto grid size-14 shrink-0 touch-none select-none place-items-center rounded-full bg-brand text-on-brand shadow-md transition-transform active:scale-110"
        {...grab(what)}
      >
        <Move size={24} strokeWidth={2.2} />
      </button>
      {height && (
        <button
          type="button"
          data-grip="height"
          title={t('Drag up or down to change its height on the wall')}
          aria-label={t('Drag up or down to change its height on the wall')}
          className="pointer-events-auto grid size-12 shrink-0 touch-none select-none place-items-center rounded-full text-brand active:bg-surface-2"
          {...grab({ type: 'height', id: what.id })}
        >
          <MoveVertical size={22} strokeWidth={2.2} />
        </button>
      )}
      {onTurn && button(RotateCw, t('Rotate right'), () => onTurn(1))}
      {onFlip && button(FlipHorizontal2, t('Flip the opening direction'), onFlip)}
    </div>
  )
}

/** One side of the selected room: drags its wall. scene/LabelProjector.tsx puts it beside the room and turns its arrow */
export function EdgeGrip({ what }: { what: Extract<Carried, { type: 'edge' }> }) {
  return (
    <button
      type="button"
      data-edge-grip={`${what.part}-${what.edge}`}
      title={t('Drag to move this wall')}
      aria-label={t('Drag to move this wall')}
      className="pointer-events-auto hidden size-11 touch-none select-none place-items-center rounded-full border-2 border-brand bg-[var(--surface)] text-brand shadow-lg transition-transform active:scale-110 pointer-coarse:grid"
      {...grab(what)}
    >
      <MoveHorizontal size={20} strokeWidth={2.4} style={{ rotate: 'var(--turn, 0deg)' }} />
    </button>
  )
}
