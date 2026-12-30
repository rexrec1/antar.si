import { create } from 'zustand'

/*
 * Wheelie bins of the plan that scene/WasteBins.tsx draws in their place around a waste collection, by their position
 * (petLive.ts > petKey, the same as Visual.at): the item itself (kit/street.tsx) then draws nothing.
 */
export const useBinsLive = create<{ keys: string[] }>(() => ({ keys: [] }))

export function setBinsLive(keys: string[]) {
  const had = useBinsLive.getState().keys
  if (had.length !== keys.length || had.some((k, i) => k !== keys[i])) useBinsLive.setState({ keys })
}
