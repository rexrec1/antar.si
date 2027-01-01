/**
 * DOM labels anchored to 3D positions. drei Html is not used because it opens a separate React root per label
 * (problematic in React 19); labels are drawn in a single DOM layer (ui/PinLayer) and LabelProjector writes their
 * positions every frame.
 */
import { kick } from './frame'

const elements = new Map<string, HTMLElement>()
/** Size of each label on screen (px), measured when it changes: reading it every frame would make the browser lay out the page */
const sizes = new WeakMap<Element, { w: number; h: number }>()
const measure = new ResizeObserver((entries) => {
  for (const e of entries) sizes.set(e.target, { w: e.borderBoxSize[0].inlineSize, h: e.borderBoxSize[0].blockSize })
  kick()
})

export function registerLabel(id: string, el: HTMLElement | null) {
  const old = elements.get(id)
  if (old && old !== el) measure.unobserve(old)
  if (el) {
    elements.set(id, el)
    measure.observe(el)
    kick() // with on-demand rendering a new label requests a frame too, so it gets positioned
  } else elements.delete(id)
}

export function labelEntries() {
  return elements
}

/** The arrows on the card that move what is selected (ui/NudgePad.tsx): they turn with the camera */
export let pad: HTMLElement | null = null
export const registerPad = (el: HTMLElement | null) => {
  pad = el
  if (el) kick()
}

export const labelSize = (el: HTMLElement) => sizes.get(el) ?? { w: 0, h: 0 }
