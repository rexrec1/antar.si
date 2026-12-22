import { X } from 'lucide-react'
import { t } from '@/i18n'

/** Head of a card in the right panel: icon (in the color of what the device does while it is on), title, a line below it */
export function CardHeader({ eyebrow, title, Icon, onClose, extra, tint }: { eyebrow: React.ReactNode; title: string; Icon?: React.ComponentType<{ size?: number; strokeWidth?: number }>; onClose?: () => void; extra?: React.ReactNode; tint?: string | null }) {
  return (
    <div className="flex items-center gap-3 px-4 pb-3 pt-4">
      {Icon && (
        <div className={`grid size-12 shrink-0 place-items-center rounded-full ${tint ? 'tinted' : 'bg-surface-2 text-ink-2'}`} style={tint ? ({ '--tint': tint } as React.CSSProperties) : undefined}>
          <Icon size={22} strokeWidth={2.1} />
        </div>
      )}
      <div className="min-w-0 flex-1 leading-snug">
        <h2 className="line-clamp-2 text-balance text-[18px] font-semibold leading-tight tracking-[-0.01em]">{title}</h2>
        <p className="truncate text-[13px] text-ink-2">{eyebrow}</p>
      </div>
      {extra}
      {onClose && (
        <button type="button" onClick={onClose} className="grid size-11 shrink-0 touch-manipulation place-items-center rounded-full bg-surface-2 text-ink-2 hover:text-ink" title={t('Close')}>
          <X size={18} />
        </button>
      )}
    </div>
  )
}
