import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

/*
 * A small card that opens under its button, or above it near the bottom of the screen. It is drawn on top of everything (a
 * portal), so a scrolling row or a clipped panel around the button cannot cut it. A press outside or Esc closes it. On a
 * phone it takes the width of the screen.
 */

const EDGE = 10
/** Less room than this below the button: the card opens above it, if there is more there */
const LOW = 260

export function Popover({ anchor, onClose, label, width = 340, id, children }: { anchor: React.RefObject<HTMLElement | null>; onClose: () => void; label: string; width?: number; id?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ left: number; top?: number; bottom?: number; width: number; maxHeight: number } | null>(null)
  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.current?.getBoundingClientRect()
      if (!r) return
      const w = Math.min(width, window.innerWidth - 2 * EDGE)
      const left = Math.max(EDGE, Math.min(r.left, window.innerWidth - w - EDGE))
      const below = window.innerHeight - r.bottom - 8 - EDGE
      const above = r.top - 8 - EDGE
      if (below < LOW && above > below) setAt({ left, bottom: window.innerHeight - r.top + 8, width: w, maxHeight: above })
      else setAt({ left, top: r.bottom + 8, width: w, maxHeight: below })
    }
    place()
    window.addEventListener('resize', place)
    // The list around the button may scroll under it
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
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
      style={at ?? { visibility: 'hidden' }}
    >
      {children}
    </div>,
    document.body,
  )
}
