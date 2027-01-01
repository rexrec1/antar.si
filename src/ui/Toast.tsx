import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useHa } from '@/ha/store'

export default function Toast() {
  const notice = useHa((s) => s.notice)
  const clear = useHa((s) => s.clearNotice)
  useEffect(() => {
    if (!notice) return
    // A longer text needs longer to be read
    const t = setTimeout(clear, Math.max(4500, notice.length * 65))
    return () => clearTimeout(t)
  }, [notice, clear])
  if (!notice) return null
  // Above every window (the live camera, dialogs)
  return createPortal(
    <div className="toast-host pointer-events-none fixed inset-x-0 z-[90] flex justify-center px-4">
      <p data-toast className="glass pointer-events-auto rounded-xl px-4 py-2.5 text-[13px] font-medium" role="status">
        {notice}
      </p>
    </div>,
    document.body,
  )
}
