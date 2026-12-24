import type { LucideIcon } from 'lucide-react'
import { tick } from './haptics'

/** Two to four choices side by side; the picked one is a raised pill */
export function Segments<T extends string>({ value, options, onPick, label, size = 'md' }: { value: T | undefined; options: [T, string, LucideIcon?][]; onPick: (v: T) => void; label: string; size?: 'md' | 'sm' }) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 rounded-[16px] bg-surface-2 p-1">
      {options.map(([v, text, Icon]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          data-segment={v}
          onClick={() => {
            tick()
            onPick(v)
          }}
          className={`reach flex min-w-0 flex-1 touch-manipulation items-center justify-center gap-1.5 rounded-[12px] px-2 text-[13px] font-semibold transition-colors ${size === 'sm' ? 'h-9' : 'h-10'} ${value === v ? 'bg-surface text-ink shadow-[0_1px_4px_rgb(0_0_0/0.12)]' : 'text-ink-2 hover:text-ink'}`}
        >
          {Icon && <Icon size={16} className="shrink-0" />}
          <span className="truncate">{text}</span>
        </button>
      ))}
    </div>
  )
}
