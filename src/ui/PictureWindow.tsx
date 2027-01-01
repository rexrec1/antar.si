import type { LucideIcon } from 'lucide-react'
import { type ReactNode, useEffect, useRef } from 'react'
import { overPicture } from './cardStyles'

/* What the windows with a large picture share (ui/CameraViewer.tsx, ui/VisitorViewer.tsx): a round button over it, and zooming into it */

export function IconButton({ Icon, label, onClick, id, on }: { Icon: LucideIcon; label: string; onClick: () => void; id?: string; on?: boolean }) {
  return (
    <button type="button" id={id} onClick={onClick} aria-label={label} title={label} aria-pressed={on} className={`${overPicture} ${on ? 'bg-white text-[#12151f] hover:bg-white/90' : ''}`}>
      <Icon size={19} />
    </button>
  )
}

/**
 * Zoom and pan of the picture: pinch, wheel or double tap; drag while zoomed in. Without zoom a sideways swipe goes to the
 * next or previous camera. off: the whole picture, no gestures (the small window).
 */
export function ZoomPane({ children, onSwipe, off = false }: { children: ReactNode; onSwipe?: (dir: 1 | -1) => void; off?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const z = useRef({ k: 1, x: 0, y: 0 })
  const fingers = useRef(new Map<number, { x: number; y: number }>())
  const start = useRef<{ x: number; y: number; at: number } | null>(null)
  const pinch = useRef(0)
  const tap = useRef({ at: 0, x: 0, y: 0 })

  const apply = (k: number, x: number, y: number, smooth = false) => {
    const r = box.current?.getBoundingClientRect()
    if (!r || !pane.current) return
    const kk = Math.min(6, Math.max(1, k))
    // The picture never leaves the window
    const mx = ((kk - 1) * r.width) / 2
    const my = ((kk - 1) * r.height) / 2
    z.current = { k: kk, x: Math.min(mx, Math.max(-mx, x)), y: Math.min(my, Math.max(-my, y)) }
    pane.current.style.transition = smooth ? 'transform 220ms ease-out' : 'none'
    pane.current.style.transform = `translate(${z.current.x}px, ${z.current.y}px) scale(${kk})`
  }
  /** Zooms to k while the point under the pointer stays where it is */
  const zoomAt = (k: number, cx: number, cy: number, smooth = false) => {
    const r = box.current?.getBoundingClientRect()
    if (!r) return
    const px = cx - r.left - r.width / 2
    const py = cy - r.top - r.height / 2
    const c = z.current
    const kk = Math.min(6, Math.max(1, k))
    apply(kk, px - ((px - c.x) * kk) / c.k, py - ((py - c.y) * kk) / c.k, smooth)
  }

  useEffect(() => {
    if (off) apply(1, 0, 0)
  }, [off])
  useEffect(() => {
    const el = box.current
    if (!el || off) return
    // Not passive: the page must not scroll or zoom
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      zoomAt(z.current.k * Math.exp(-e.deltaY * 0.0022), e.clientX, e.clientY)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  })

  return (
    <div
      ref={box}
      data-camera-stage
      className="absolute inset-0 touch-none select-none overflow-hidden"
      onPointerDown={(e) => {
        if (off || (e.target as Element).closest('button')) return
        e.currentTarget.setPointerCapture(e.pointerId)
        fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
        start.current = fingers.current.size === 1 ? { x: e.clientX, y: e.clientY, at: Date.now() } : null
        pinch.current = 0
      }}
      onPointerMove={(e) => {
        const f = fingers.current
        const was = f.get(e.pointerId)
        if (!was) return
        const now = { x: e.clientX, y: e.clientY }
        f.set(e.pointerId, now)
        if (f.size === 2) {
          const [a, b] = [...f.values()]
          const d = Math.hypot(a.x - b.x, a.y - b.y)
          if (pinch.current) zoomAt((z.current.k * d) / pinch.current, (a.x + b.x) / 2, (a.y + b.y) / 2)
          pinch.current = d
        } else if (z.current.k > 1.01) apply(z.current.k, z.current.x + now.x - was.x, z.current.y + now.y - was.y)
      }}
      onPointerUp={(e) => {
        fingers.current.delete(e.pointerId)
        const s = start.current
        start.current = null
        if (!s) return
        const dx = e.clientX - s.x
        const dy = e.clientY - s.y
        if (Math.hypot(dx, dy) < 12) {
          const last = tap.current
          if (Date.now() - last.at < 350 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 40) {
            zoomAt(z.current.k > 1.01 ? 1 : 2.5, e.clientX, e.clientY, true)
            tap.current = { at: 0, x: 0, y: 0 }
          } else tap.current = { at: Date.now(), x: e.clientX, y: e.clientY }
        } else if (onSwipe && z.current.k <= 1.01 && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.8 && Date.now() - s.at < 700) onSwipe(dx < 0 ? 1 : -1)
      }}
      onPointerCancel={(e) => {
        fingers.current.delete(e.pointerId)
        start.current = null
      }}
    >
      <div ref={pane} className="absolute inset-0 origin-center will-change-transform">
        {children}
      </div>
    </div>
  )
}
