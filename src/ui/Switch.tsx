/** On / off switch (settings and device rows). The touch area reaches over the drawn switch; `tint` is the color of On. */
export function Switch({ on, onChange, label, id, disabled, tint, size = 'md' }: { on: boolean; onChange: () => void; label: string; id?: string; disabled?: boolean; tint?: string; size?: 'md' | 'lg' }) {
  const lg = size === 'lg'
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={on}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onChange}
      className={`relative shrink-0 touch-manipulation rounded-full transition-colors duration-200 before:absolute before:-inset-2 disabled:opacity-50 ${lg ? 'h-9 w-15' : 'h-7 w-12'} ${on ? (tint ? '' : 'bg-brand') : 'bg-line'}`}
      style={on && tint ? { background: tint } : undefined}
    >
      <span className={`absolute rounded-full bg-white shadow-[0_1px_4px_rgb(0_0_0/0.3)] transition-[left] duration-200 ${lg ? 'top-1 size-7' : 'top-1 size-5'} ${on ? (lg ? 'left-[28px]' : 'left-[24px]') : 'left-1'}`} />
    </button>
  )
}
