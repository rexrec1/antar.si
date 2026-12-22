import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

/*
 * A small card that opens under its button. It is drawn on top of everything (a portal), so a scrolling row or a clipped
 * panel around the button cannot cut it. A press outside or Esc closes it. On a phone it takes the width of the screen.
 */

const EDGE = 10

export function Popover({ anchor, onClose, label, width = 340, id, children }: { anchor: React.RefObject<HTMLElement | null>; onClose: () => void; label: string; width?: number; id?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ left: number; top: number; width: number; max: number } | null>(null)
  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.current?.getBoundingClientRect()
      if (!r) return
      const w = Math.min(width, window.innerWidth - 2 * EDGE)
      const top = r.bottom + 8
      setAt({ left: Math.max(EDGE, Math.min(r.left, window.innerWidth - w - EDGE)), top, width: w, max: window.innerHeight - top - EDGE })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [anchor, width])
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const to = e.target as Node
      if (!ref.current?.contains(to) && !anchor.current?.contains(to)) onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [anchor, onClose])
  return createPortal(
    <div
      ref={ref}
      id={id}
      role="dialog"
      aria-label={label}
      className="pop-in glass fixed z-50 overflow-y-auto overscroll-contain rounded-2xl p-3 text-ink"
      style={at ? { left: at.left, top: at.top, width: at.width, maxHeight: at.max } : { visibility: 'hidden' }}
    >
      {children}
    </div>,
    document.body,
  )
}
