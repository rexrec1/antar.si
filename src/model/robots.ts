import { isOutdoor, rectsOf } from './geometry'
import { buildPetGrid, findPath, gridRoom, isFree, lineFree, type PetGrid } from './pets'
import type { Level, Room } from './types'

/*
 * Robot vacuum and robot lawn mower at work: where they drive, without drawing (scene/kit/robots.tsx draws them). They go
 * back and forth in lanes across a room (or the lawn), around whatever stands there, then on to the nearest room that is
 * left, and start over when all is done. Sent home, they take the shortest way to their station and dock.
 */

export type RobotKind = 'vacuum' | 'mower'
/** work: drive the lanes; home: go to the station; hold: stay where it is (paused, stuck) */
export type RobotTask = 'work' | 'home' | 'hold'

interface P2 {
  x: number
  z: number
}
/** Next point of the way; back: the robot drives there backwards (into or out of its station) */
interface Way extends P2 {
  back?: boolean
}
interface Lane {
  a: P2
  b: P2
  /** Index of the room in level.rooms */
  room: number
}
/** Station: the item's place and heading (its front is local +z) */
export interface Station extends P2 {
  rot: number
}

export interface Robot extends P2 {
  kind: RobotKind
  yaw: number
  docked: boolean
  /** Speed now (m/s) */
  speed: number
  /** Metres driven, for the wheels and the stripe behind it */
  driven: number
  way: Way[]
  todo: Lane[]
  /** Room it works in */
  room: number
  level: Level | null
  /** Ids of the rooms it was sent to; none: every room */
  only?: string[]
}

interface Spec {
  /** Distance of two lanes; the outer lane's distance to the wall comes from the grid's clearance */
  gap: number
  speed: number
  /** Turning speed (rad/s) */
  turn: number
  /** Where it stands in its station (along the station's front) and which way it looks there, relative to the station */
  dock: number
  look: number
  /** Point in front of the station where it turns */
  out: number
}
const SPEC: Record<RobotKind, Spec> = {
  vacuum: { gap: 0.42, speed: 0.34, turn: 3.4, dock: 0.22, look: 0, out: 0.62 },
  mower: { gap: 0.6, speed: 0.42, turn: 2.2, dock: 0.03, look: Math.PI, out: 0.85 },
}

const front = (s: Station, d: number): P2 => ({ x: s.x + Math.sin(s.rot) * d, z: s.z + Math.cos(s.rot) * d })
const turned = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b))

export function dockedRobot(kind: RobotKind, s: Station): Robot {
  const p = SPEC[kind]
  return { kind, ...front(s, p.dock), yaw: s.rot + p.look, docked: true, speed: 0, driven: 0, way: [], todo: [], room: -1, level: null }
}

const gridOf = (level: Level, kind: RobotKind) => buildPetGrid(level, kind === 'mower' ? 'mower' : 'robot')
/** Rooms it works in: a vacuum every indoor room but the garage, a mower the lawns */
const works = (r: Room, kind: RobotKind) => (kind === 'mower' ? isOutdoor(r) && r.floor === 'grass' : !isOutdoor(r) && r.type !== 'garage')

/** Lanes across a room along its longer side, cut where something stands. only: the rooms it was sent to (when this floor has one) */
function lanesOf(g: PetGrid, level: Level, kind: RobotKind, only?: string[]): Lane[] {
  const out: Lane[] = []
  const gap = SPEC[kind].gap
  const some = only && level.rooms.some((r) => only.includes(r.id) && works(r, kind))
  level.rooms.forEach((r, room) => {
    if (!works(r, kind) || (some && !only.includes(r.id))) return
    const rs = rectsOf(r)
    const x0 = Math.min(...rs.map((q) => q.x))
    const x1 = Math.max(...rs.map((q) => q.x + q.w))
    const z0 = Math.min(...rs.map((q) => q.z))
    const z1 = Math.max(...rs.map((q) => q.z + q.d))
    const alongX = x1 - x0 >= z1 - z0
    const [lo, hi, from, to] = alongX ? [z0, z1, x0, x1] : [x0, x1, z0, z1]
    const n = Math.max(1, Math.round((hi - lo - gap) / gap) + 1)
    for (let i = 0; i < n; i++) {
      const c = n === 1 ? (lo + hi) / 2 : lo + gap / 2 + (i * (hi - lo - gap)) / (n - 1)
      const at = (t: number): P2 => (alongX ? { x: t, z: c } : { x: c, z: t })
      let start: number | null = null
      for (let t = from; ; t += g.cell) {
        const p = at(t)
        const ok = t <= to && gridRoom(g, p.x, p.z) === room && isFree(g, p.x, p.z, kind === 'mower')
        if (ok && start == null) start = t
        if (!ok && start != null) {
          if (t - g.cell - start > 0.3) out.push({ a: at(start), b: at(t - g.cell), room })
          start = null
        }
        if (t > to) break
      }
    }
  })
  return out
}

/** The nearest end of a lane, in the room it is in first; the next room is the one whose lane starts nearest */
function nextLane(r: Robot): { lane: Lane; from: P2; to: P2 } | null {
  const here = r.todo.filter((l) => l.room === r.room)
  let best: { lane: Lane; from: P2; to: P2 } | null = null
  let bd = Infinity
  for (const lane of here.length ? here : r.todo)
    for (const [from, to] of [[lane.a, lane.b], [lane.b, lane.a]]) {
      const d = Math.hypot(from.x - r.x, from.z - r.z)
      if (d < bd) {
        bd = d
        best = { lane, from, to }
      }
    }
  return best
}

/** Way points to the next lane and along it. false when nothing can be reached. */
function plan(r: Robot, level: Level): boolean {
  const g = gridOf(level, r.kind)
  const outdoor = r.kind === 'mower'
  if (r.level !== level || !r.todo.length) {
    r.level = level
    r.todo = lanesOf(g, level, r.kind, r.only)
  }
  // Rooms that cannot be reached drop out one after the other
  for (let tries = 0; tries < 24 && r.todo.length; tries++) {
    const next = nextLane(r)!
    const way = lineFree(g, r, next.from, outdoor) ? [next.from] : findPath(g, r, next.from, outdoor)
    if (way) {
      r.todo = r.todo.filter((l) => l !== next.lane)
      r.room = next.lane.room
      r.way.push(...way, next.to)
      return true
    }
    const here = next.lane.room === r.room
    r.todo = r.todo.filter((l) => (here ? l !== next.lane : l.room !== next.lane.room))
  }
  return false
}

/** One step along the way: turns on the spot at sharp corners, slows down into them. Returns what is left of the step. */
function follow(r: Robot, dt: number, fast: number) {
  const spec = SPEC[r.kind]
  let left = dt
  while (left > 1e-4 && r.way.length) {
    const p = r.way[0]
    const dx = p.x - r.x
    const dz = p.z - r.z
    const d = Math.hypot(dx, dz)
    if (d < 0.012) {
      r.way.shift()
      continue
    }
    const want = Math.atan2(dx, dz) + (p.back ? Math.PI : 0)
    const off = turned(want, r.yaw)
    const turn = spec.turn * fast * left
    if (Math.abs(off) > 0.5) {
      // A sharp corner: turn first
      r.yaw += Math.sign(off) * Math.min(Math.abs(off), turn)
      r.speed = 0
      return
    }
    r.yaw += Math.sign(off) * Math.min(Math.abs(off), turn)
    const v = spec.speed * fast * (p.back ? 0.55 : 1) * Math.max(0.25, Math.min(1, (d + 0.05) * 5)) * Math.cos(off)
    const step = Math.min(d, v * left)
    r.x += (dx / d) * step
    r.z += (dz / d) * step
    r.driven += step
    r.speed = v
    left -= step / v
  }
  if (!r.way.length) r.speed = 0
}

/**
 * Moves the robot on by dt seconds. fast: how much faster than usual (going home when Home Assistant says it is docked
 * already). only: the rooms it was sent to. Returns whether it is on the move.
 */
export function driveRobot(r: Robot, level: Level, s: Station, task: RobotTask, dt: number, fast = 1, only?: string[]): boolean {
  const spec = SPEC[r.kind]
  if (task === 'hold') {
    r.speed = 0
    return false
  }
  if (task === 'home') {
    if (r.docked) return false
    const dock = front(s, spec.dock)
    const last = r.way.at(-1)
    if (!last || Math.hypot(last.x - dock.x, last.z - dock.z) > 0.001) {
      const g = gridOf(level, r.kind)
      const out = front(s, spec.out)
      r.way = [...(lineFree(g, r, out, r.kind === 'mower') ? [out] : findPath(g, r, out, r.kind === 'mower') ?? []), out, { ...dock, back: r.kind === 'vacuum' }]
      r.todo = []
    }
    follow(r, dt, fast)
    if (!r.way.length) {
      Object.assign(r, { ...dockedRobot(r.kind, s), driven: r.driven })
      return false
    }
    return true
  }
  // At work
  if (r.only !== only) {
    // Sent to other rooms: off to the nearest of them
    r.only = only
    r.todo = []
    r.way = []
  }
  if (r.docked) {
    r.docked = false
    r.way = [{ ...front(s, spec.out), back: r.kind === 'mower' }]
  } else if (r.level && r.level !== level) r.way = []
  if (!r.way.length && !plan(r, level)) return false
  follow(r, dt, fast)
  return true
}
