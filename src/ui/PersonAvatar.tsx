import { useState } from 'react'

/** Colors of the avatars without a photo, by the person's place in the household (white letters stay readable on all of them) */
const TONES = ['#3d6df2', '#c2487a', '#0f8a6d', '#b0612a', '#7a56d6', '#38728f']

/** Up to two initials: "Ana Novak" gives AN */
const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => [...w][0] ?? '')
    .join('')

/**
 * A person's round picture: their Home Assistant photo, else their initials on a color of their own. A dot on its edge
 * tells whether they are home (green) or away (gray); someone away is dimmed.
 */
export function PersonAvatar({ name, photo, index, away, dot = false, className = 'size-9 text-[12px]' }: { name: string; photo: string | null; index: number; away?: boolean; dot?: boolean; className?: string }) {
  const [broken, setBroken] = useState<string | null>(null)
  return (
    <span className={`relative inline-grid shrink-0 place-items-center rounded-full ${className}`} data-avatar>
      <span
        className={`grid size-full place-items-center overflow-hidden rounded-full font-semibold uppercase text-white transition-[filter,opacity] duration-300 ${away ? 'opacity-60 grayscale' : ''}`}
        style={{ background: TONES[index % TONES.length] }}
      >
        {photo && broken !== photo ? <img src={photo} alt="" className="size-full object-cover" draggable={false} onError={() => setBroken(photo)} /> : initials(name) || '?'}
      </span>
      {dot && <span className={`absolute -bottom-px -right-px size-[30%] rounded-full border-2 border-surface ${away ? 'bg-ink-3' : 'bg-ok'}`} />}
    </span>
  )
}
