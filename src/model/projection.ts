import { roomAt, WALL_IN, wallRuns } from './geometry'
import type { Room } from './types'

/** The wall a short throw projector shines at, measured from the middle of the item (m); left and right as its front looks */
export interface WallBehind {
  d: number
  left: number
  right: number
  /** Another room lies behind it */
  interior: boolean
}

const REACH = 1.2

/** The wall right behind an item, and how far it goes on to both sides; null when there is none close by */
export function wallBehind(item: { x: number; z: number; rot: number }, rooms: Room[]): WallBehind | null {
  const room = roomAt(rooms, item.x, item.z)
  if (!room) return null
  const runs = wallRuns(room, rooms).filter((r) => !r.half)
  let best: WallBehind | null = null
  for (const run of runs) {
    const along = run.horizontal ? item.x : item.z
    const look = run.horizontal ? -Math.cos(item.rot) : -Math.sin(item.rot)
    if (Math.abs(look) < 0.99 || along <= run.a0 || along >= run.a1) continue
    const d = (run.line - (run.horizontal ? item.z : item.x)) * Math.sign(look) - WALL_IN
    if (d < 0 || d > REACH || (best && d >= best.d)) continue
    // A wall goes on where the neighbor behind it changes
    let [a0, a1] = [run.a0, run.a1]
    for (let more = true; more; ) {
      const next = runs.find((r) => r.horizontal === run.horizontal && Math.abs(r.line - run.line) < 0.01 && (Math.abs(r.a1 - a0) < 0.01 || Math.abs(r.a0 - a1) < 0.01))
      more = Boolean(next)
      if (next) [a0, a1] = [Math.min(a0, next.a0), Math.max(a1, next.a1)]
    }
    const [low, high] = [along - a0 - WALL_IN, a1 - WALL_IN - along]
    const forward = (run.horizontal ? Math.cos(item.rot) : -Math.sin(item.rot)) > 0
    best = { d, left: forward ? low : high, right: forward ? high : low, interior: run.interior }
  }
  return best
}
