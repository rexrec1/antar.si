import { create } from 'zustand'
import { useShownTime } from '@/ha/shownTime'
import { callerSpot } from '@/model/atDoor'
import { useLayout } from '@/model/layoutStore'
import { useView } from './camera'

/*
 * Somebody rings: somebody stands at the door of the 3D home too (scene/Caller.tsx), in front of the bell or the front door.
 * No three.js here: the interface says when it rings (ui/doorbell.ts), and the picture of a simulated camera waits until
 * they are there (ui/visitors.ts).
 */

/** Whoever rings waits about so long (ms) */
export const WAITS = 40_000
/** Until the shape of their body is there, a slow tablet needs a while (ms); without them the picture shows nobody */
const DRESSED = 20_000

interface CallerState {
  /** When somebody rang (by the clock of Home Assistant), and what */
  ring: { at: number; bell: string } | null
  /** Somebody opened the door for them: they do not walk away again */
  met: boolean
}
export const useCaller = create<CallerState>(() => ({ ring: null, met: false }))

let timer = 0
/** Somebody rings at this bell, just now */
export function callAtDoor(bell: string, at: number) {
  useCaller.setState({ ring: { at, bell }, met: false })
  window.clearTimeout(timer)
  timer = window.setTimeout(() => callerLeaves(false), WAITS)
}
export function callerLeaves(met: boolean) {
  window.clearTimeout(timer)
  if (useCaller.getState().ring) useCaller.setState({ ring: null, met })
}

/** For the checks, and for whoever waits for them: where somebody stands now */
export const callerDebug: { there: boolean; x: number; z: number; rot: number; look: number; leaving: boolean } = { there: false, x: 0, z: 0, rot: 0, look: 0, leaving: false }

/** Somebody is expected at the door and can be seen there: resolves when they stand there (or cannot be had in time) */
export async function callerThere() {
  const until = Date.now() + DRESSED
  for (;;) {
    const { ring } = useCaller.getState()
    const { layout, mode } = useLayout.getState()
    const shown = ring && mode === 'view' && useView.getState().people && useShownTime.getState().at === null
    if (!shown || callerDebug.there || Date.now() > until || !callerSpot(layout, ring.bell)) return
    await new Promise((go) => window.setTimeout(go, 100))
  }
}
