/** Round color buttons */
export function Swatches({ list, value, onPick }: { list: [string, string][]; value?: string; onPick: (hex: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {list.map(([name, hex]) => (
        <button
          key={hex}
          type="button"
          title={name}
          aria-label={name}
          onClick={() => onPick(hex)}
          className={`relative size-9 touch-manipulation rounded-full before:absolute before:-inset-1 before:rounded-full ring-offset-2 ring-offset-[var(--surface-solid)] transition-shadow ${value === hex ? 'ring-2 ring-brand' : 'ring-1 ring-line hover:ring-ink-3'}`}
          style={{ background: hex }}
        />
      ))}
    </div>
  )
}
