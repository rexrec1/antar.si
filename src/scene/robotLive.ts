import type { Robot } from '@/model/robots'

/*
 * Where the robots drive at the moment (kit/robots.tsx writes it): the sound comes from there (audio/SoundScape.tsx) and
 * the tests read it (window.__homescape.robots). Keyed by the station's place, like the live pets (petLive.ts).
 */
const live = new Map<string, Robot>()
const keyOf = (at: { x: number; z: number }) => `${at.x.toFixed(3)},${at.z.toFixed(3)}`

export const setRobot = (at: { x: number; z: number }, r: Robot) => void live.set(keyOf(at), r)
export const dropRobot = (at: { x: number; z: number }) => void live.delete(keyOf(at))
/** The robot of the station at this place, while it is out */
export function robotAt(at: { x: number; z: number }) {
  const r = live.get(keyOf(at))
  return r && !r.docked ? r : undefined
}
export const allRobots = () => [...live.values()].map(({ kind, x, z, yaw, docked, speed, driven, room, level, todo }) => ({ kind, x, z, yaw, docked, speed, driven, room: level?.rooms[room]?.id ?? null, todo: todo.length }))
