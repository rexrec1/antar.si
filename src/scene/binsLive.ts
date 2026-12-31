import { create } from 'zustand'

/*
 * What scene/WasteBins.tsx tells the others around a waste collection.
 * keys: wheelie bins of the plan that it draws in their place, by their position (petLive.ts > petKey, the same as Visual.at):
 * the item itself (kit/street.tsx) then draws nothing.
 * tag: the point above the bins that wait to be put out, where ui/PinLayer.tsx hangs their tag; null: there is nothing to do.
 */
interface BinsLive {
  keys: string[]
  tag: { x: number; y: number; z: number } | null
}
export const useBinsLive = create<BinsLive>(() => ({ keys: [], tag: null }))

export function setBinsLive(keys: string[]) {
  const had = useBinsLive.getState().keys
  if (had.length !== keys.length || had.some((k, i) => k !== keys[i])) useBinsLive.setState({ keys })
}
