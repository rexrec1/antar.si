/* Shared looks of the cards in the right panel (ui/Inspector.tsx, ui/ViewCards.tsx) */

export const panel = 'glass pointer-events-auto flex max-h-full flex-col overflow-hidden rounded-3xl'
/** Card body: a single column that never scrolls sideways (index.css > .panel-body). */
export const body = 'panel-body grid overflow-y-auto overscroll-contain px-4 pb-4 pt-1'

/** Segmented choice button (Yes / No, On the wall / On a table...): easy to hit, text that does not fit is truncated. */
export const seg = (on: boolean) =>
  `min-h-10 pointer-coarse:min-h-11 min-w-0 flex-1 truncate rounded-xl px-2 text-[12.5px] font-semibold transition-colors ${on ? 'bg-brand text-on-brand' : 'bg-surface-2 text-ink-2 hover:bg-line hover:text-ink'}`

/** Wide secondary button at the end of a card */
export const wideButton = 'flex min-h-12 touch-manipulation items-center justify-center gap-2 rounded-2xl bg-surface-2 px-4 text-[13.5px] font-semibold text-ink-2 transition-colors hover:text-ink'
/** Wide main button */
export const mainButton = 'flex min-h-12 touch-manipulation items-center justify-center gap-2 rounded-2xl bg-brand px-4 text-[13.5px] font-semibold text-on-brand transition-colors hover:bg-brand-600'

/** A round button over the picture of a camera */
export const overPicture =
  'grid size-11 shrink-0 touch-manipulation place-items-center rounded-full bg-[#171b28]/55 text-white ring-1 ring-white/20 backdrop-blur-md transition-colors hover:bg-[#171b28]/80 active:bg-white/30'
