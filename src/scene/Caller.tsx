import { useFrame, useThree } from '@react-three/fiber'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { stepAt } from '@/audio/floor'
import { useShownTime } from '@/ha/shownTime'
import { type CallerSpot, callerSpot, WALKS_OFF, wayOff } from '@/model/atDoor'
import { activeLevel, useLayout } from '@/model/layoutStore'
import { useLog } from '@/ui/logState'
import { useView } from './camera'
import { callerDebug, useCaller, WAITS } from './callerState'
import { floorY } from './floors'
import { lessMotion, markShadows } from './frame'
import { Human } from './Human'
import { animateHuman, type HumanRefs } from './humanAnim'
import { PASSERS } from './humanLook'
import { useAmbient } from './kit/effects'

/*
 * Somebody rings at the door: they stand there with a hand at the button, look around while they wait, and walk away again
 * when nobody opens (callerState.ts). While the house log shows a moment of the past, whoever rang then stands there
 * (ui/logState.ts). In view mode, while people are shown.
 */

interface Who {
  /** What rang, and when: another ring is another person */
  key: string
  look: number
  spot: CallerSpot
  /** Of a moment of the past: there or not there, without coming and going */
  still: boolean
}

/** How fast they walk away and turn (m/s, rad/s) */
const SPEED = 1.25
const TURN = 4.5
/** Coming into sight and out of it (s) */
const SHOW = 0.3

/** Grown-ups: a doorbell looks over the heads of the others */
const GUESTS = PASSERS.filter((l) => l.kind === 'woman' || l.kind === 'man')
/** Who of them rang at a time: the same one in the pictures a simulated camera takes and at that moment of the house log (whose time can differ by a few ms) */
const lookOf = (at: number) => [...String(Math.round(at / 10_000))].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7) % GUESTS.length

export function Caller() {
  const layout = useLayout((s) => s.layout)
  const shown = useLayout((s) => s.mode === 'view')
  const people = useView((s) => s.people)
  const ring = useCaller((s) => s.ring)
  const entries = useLog((s) => s.entries)
  const rings = useMemo(() => entries.filter((x) => x.what === 'rang'), [entries])
  const past = useShownTime((s) => s.at !== null)
  const then = useShownTime((s) => (s.at === null ? null : (rings.find((x) => x.at <= s.at! + 1000 && s.at! < x.at + WAITS)?.key ?? null)))

  const now = useMemo((): Who | null => {
    if (!shown || !people) return null
    if (past) {
      const x = rings.find((r) => r.key === then)
      const spot = x && callerSpot(layout, x.ids[0])
      return spot ? { key: x.key, look: lookOf(x.at), spot, still: true } : null
    }
    const spot = ring && callerSpot(layout, ring.bell)
    return spot ? { key: `${ring.bell}|${ring.at}`, look: lookOf(ring.at), spot, still: false } : null
  }, [shown, people, past, then, rings, ring, layout])

  // Whoever is there stays in the scene until they are gone
  const [who, setWho] = useState<Who | null>(null)
  if (now && now !== who) setWho(now)
  else if (!now && who && (who.still || past || !shown || !people)) setWho(null)
  return who ? <Visitor key={who.key} who={who} leaving={!now} onGone={() => setWho((w) => (w === who ? null : w))} /> : null
}

function Visitor({ who, leaving, onGone }: { who: Who; leaving: boolean; onGone: () => void }) {
  const { spot, still } = who
  const refs = useRef<HumanRefs | null>(null)
  const register = useCallback((r: HumanRefs | null) => void (refs.current = r), [])
  const level = useLayout((s) => s.layout?.levels.find((l) => l.id === spot.levelId))
  const open = useLayout((s) => activeLevel(s))
  const invalidate = useThree((s) => s.invalidate)
  const me = useRef({ age: 0, show: still ? 1 : 0, x: spot.x, z: spot.z, rot: spot.rot, walk: 0, stride: 0, gone: 0, foot: 0, over: false, path: null as { x: number; z: number }[] | null })
  useAmbient(!leaving)
  useEffect(() => {
    invalidate()
    return () => {
      callerDebug.there = false
      markShadows(2)
      invalidate()
    }
  }, [invalidate, leaving])

  useFrame((state, delta) => {
    const r = refs.current
    if (!r || !level || !open || me.current.over) return
    const m = me.current
    const dt = Math.min(delta, 0.1)
    // The shape of the body comes from a worker: they come into sight with it
    const ready = r.root.visible && r.root.children.some((c) => c.children.some((x) => x.type === 'SkinnedMesh' && x.visible))
    r.root.visible = true
    const calm = lessMotion()
    let moving = !ready
    if (ready) m.age += dt
    const met = leaving && useCaller.getState().met
    if (leaving && !still) {
      // Somebody opened: they go in, out of sight. Nobody did: they turn around and walk off.
      const path = (m.path ??= met || calm ? [] : wayOff(level, spot))
      const next = path[0]
      const left = next ? Math.hypot(next.x - m.x, next.z - m.z) : 0
      if (next && left > 0.02) {
        const heading = Math.atan2(next.x - m.x, next.z - m.z)
        const d = Math.atan2(Math.sin(heading - m.rot), Math.cos(heading - m.rot))
        m.rot += Math.sign(d) * Math.min(Math.abs(d), TURN * dt)
        const go = Math.abs(d) < 0.9
        m.walk += ((go ? 1 : 0.45) - m.walk) * Math.min(1, dt * 8)
        const way = go ? Math.min(left, SPEED * m.walk * dt) : 0
        m.x += ((next.x - m.x) / left) * way
        m.z += ((next.z - m.z) / left) * way
        m.gone += way
        m.stride += (go ? way : TURN * 0.25 * dt) * ((Math.PI * 2) / 1.3)
      } else path.shift()
      if (!path.length || m.gone > WALKS_OFF) m.show -= dt / SHOW
      moving = true
    } else if (m.show < 1 && ready) {
      m.show = Math.min(1, m.show + dt / SHOW)
      moving = true
    }
    if (m.show <= 0 && leaving) {
      m.over = true
      r.root.visible = false
      onGone()
      return
    }
    const foot = Math.floor(m.stride / Math.PI)
    if (foot !== m.foot) {
      m.foot = foot
      if (m.walk > 0.3 && level === open) stepAt(level, m.x, m.z, { gain: 0.35 })
    }
    const t = state.clock.elapsedTime
    // The hand at the button, then looking around
    const pressing = m.age < 2.6 && !leaving
    const wait = Math.min(1, Math.max(0, (m.age - 3) / 1.5))
    r.root.position.set(m.x, floorY(level, open), m.z)
    r.root.rotation.y = m.rot
    r.root.scale.setScalar(Math.max(0.001, m.show))
    animateHuman(r, {
      t: t + who.look,
      walk: m.walk,
      phase: m.stride,
      pace: 0.95,
      sit: 0,
      lie: 0,
      seatY: 0,
      lean: 0,
      activity: pressing || m.age < 3.4 ? 'press' : 'idle',
      act: 1 - m.walk,
      actAge: pressing ? m.age : 2.6 + m.age,
      reach: spot.reach,
      lookYaw: wait * 0.42 * Math.sin(t * 0.5 + who.look),
      lookPitch: wait * 0.08 * Math.sin(t * 0.31),
      blink: (t + who.look) % 3.7 < 0.13,
      seed: who.look * 1.7,
    })
    Object.assign(callerDebug, { there: ready && m.show >= 1 && !leaving, x: m.x, z: m.z, rot: m.rot, look: who.look, leaving })
    if (moving) {
      markShadows(1)
      state.invalidate()
    }
  })
  return <Human look={GUESTS[who.look]} register={register} />
}
