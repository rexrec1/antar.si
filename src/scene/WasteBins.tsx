import { useCursor } from '@react-three/drei'
import { type ThreeEvent, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { play } from '@/audio/engine'
import { t } from '@/i18n'
import { useShownTime } from '@/ha/shownTime'
import { isApartment } from '@/model/apartment'
import { activeLevel, useLayout } from '@/model/layoutStore'
import { BIN_COLOR, type BinPlan, planBins } from '@/model/wasteSpots'
import { useQuick } from '@/ui/quickState'
import { useTablet } from '@/ui/tablet'
import { openWaste, useWaste } from '@/ui/waste'
import { setBinsLive, useBinsLive } from './binsLive'
import { clickSlop, pointerKind, useView } from './camera'
import { addMarks } from './cameraFeed'
import { floorY } from './floors'
import { lessMotion, markShadows } from './frame'
import { Bin, WasteBags } from './kit/street'
import { nameTagMaterial, placeNameTag } from './nameTag'
import { petKey } from './petLive'

/*
 * The bins of the next waste collection (ui/waste.ts), each in the color of what goes into it. On the evening before they
 * wait by the wall of the house with a tag above them (ui/PinLayer.tsx > BinsTag); "Bins are out" rolls them to the street
 * one after another, tilted on their two wheels, and when the day is over the empty ones roll back. Where they stand is
 * worked out in model/wasteSpots.ts; wheelie bins of the plan in the right color are the bins themselves (binsLive.ts).
 * Frames only while one moves.
 */

/** How far a bin leans back while it rolls (rad), its speed (m/s) and the pause before the next one follows (s) */
const LEAN = 0.44
const SPEED = 1.35
const GAP = 1.1
/** Every so many seconds one of the waiting bins opens its lid for a moment */
const CLAP_EVERY = 9
const CLAP = 0.75

interface Roll {
  /** Way from the house to the street with its corners rounded, and its length */
  pts: { x: number; z: number }[]
  cum: number[]
  s: number
  v: number
  rot: number
  lean: number
  size: number
  /** Seconds until it sets off */
  wait: number
  to: 'home' | 'street'
}

/** Where the tag hangs (m above the ground), and how near to each other bins stand together under one tag */
const TAG_Y = 1.3
const TOGETHER = 2.6

/** For the checks */
export const binsDebug: { bins: { kind: string; item: string | null; x: number; z: number; rot: number; lean: number; size: number; at: 'home' | 'street' | 'way' }[]; moving: boolean; tag: boolean } = { bins: [], moving: false, tag: false }

/** Corners of a way cut off, so a bin does not turn on the spot */
function rounded(way: { x: number; z: number }[]) {
  let pts = way.filter((p, i) => !i || Math.hypot(p.x - way[i - 1].x, p.z - way[i - 1].z) > 0.05)
  for (let k = 0; k < 3; k++)
    pts = pts.flatMap((p, i) => {
      const [a, b] = [pts[i - 1], pts[i + 1]]
      if (!a || !b) return [p]
      const cut = (q: { x: number; z: number }) => {
        const d = Math.hypot(q.x - p.x, q.z - p.z)
        const f = Math.min(0.25, (0.45 / 2 ** k) / d)
        return { x: p.x + (q.x - p.x) * f, z: p.z + (q.z - p.z) * f }
      }
      return [cut(a), cut(b)]
    })
  return pts
}

function newRoll(b: BinPlan, out: boolean, size: number): Roll {
  const pts = rounded([{ x: b.home.x, z: b.home.z }, ...b.way])
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z))
  return { pts, cum, s: out ? cum[cum.length - 1] : 0, v: 0, rot: out ? b.street.rot : b.home.rot, lean: 0, size, wait: 0, to: out ? 'street' : 'home' }
}

/** Place and direction on the way */
function along(r: Roll, s: number) {
  if (r.pts.length < 2) return { ...r.pts[0], dx: 0, dz: 1 }
  let i = 1
  while (i < r.pts.length - 1 && r.cum[i] < s) i++
  const [a, b] = [r.pts[i - 1], r.pts[i]]
  const d = Math.max(1e-6, r.cum[i] - r.cum[i - 1])
  const f = Math.min(1, Math.max(0, (s - r.cum[i - 1]) / d))
  return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, dx: (b.x - a.x) / d, dz: (b.z - a.z) / d }
}

const turnTo = (from: number, to: number, by: number) => {
  const d = Math.atan2(Math.sin(to - from), Math.cos(to - from))
  return Math.abs(d) <= by ? to : from + Math.sign(d) * by
}
const apart = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))

/** The one nearest to where they all go sets off first: nobody has to pass another one */
function whoFirst(plan: BinPlan[], out: boolean) {
  const [from, to] = [plan.map((b) => (out ? b.home : b.street)), plan.map((b) => (out ? b.street : b.home))]
  const mid = (at: { x: number; z: number }[], k: 'x' | 'z') => at.reduce((a, p) => a + p[k], 0) / at.length
  const [dx, dz] = [mid(to, 'x') - mid(from, 'x'), mid(to, 'z') - mid(from, 'z')]
  return plan.map((_, i) => i).sort((i, j) => (from[j].x - from[i].x) * dx + (from[j].z - from[i].z) * dz)
}

/** The middle of the bins that stand together. Those of the plan may stand anywhere: between two on either side of the house a tag would hang above nothing */
function middle(plan: BinPlan[]) {
  const groups = plan.map((b) => plan.filter((q) => Math.hypot(q.home.x - b.home.x, q.home.z - b.home.z) < TOGETHER))
  const most = groups.reduce((a, g) => (g.length > a.length ? g : a))
  const mean = (k: 'x' | 'z') => most.reduce((a, b) => a + b.home[k], 0) / most.length
  return { x: mean('x'), z: mean('z') }
}

/** One step of a bin; false: it stands where it belongs */
function step(r: Roll, b: BinPlan, dt: number) {
  const end = r.to === 'street' ? r.cum[r.cum.length - 1] : 0
  const left = Math.abs(end - r.s)
  const rest = (r.to === 'street' ? b.street : b.home).rot
  if (left < 0.01) {
    r.s = end
    r.v = 0
    r.rot = turnTo(r.rot, rest, dt * 4)
    if (apart(r.rot, rest) < 0.5) r.lean = Math.max(0, r.lean - dt * 5)
    return r.lean > 0 || apart(r.rot, rest) > 0.001
  }
  r.wait -= dt
  if (r.wait > 0) return true
  const way = Math.sign(end - r.s)
  // The handle goes first: the bin is pulled
  const at = along(r, r.s + way * Math.min(0.25, left))
  const heading = Math.atan2(-at.dx * way, -at.dz * way)
  r.lean = Math.min(1, r.lean + dt * 3.4)
  r.rot = turnTo(r.rot, heading, dt * 4.2)
  const off = apart(r.rot, heading)
  if (r.lean < 0.6 || (r.v < 0.1 && off > 0.7)) return true
  const top = Math.min(SPEED, Math.sqrt(2 * 1.5 * left) + 0.05) * (off > 0.7 ? 0.45 : 1)
  r.v += Math.max(-dt * 4, Math.min(dt * 2, top - r.v))
  r.s += way * Math.min(left, r.v * dt)
  return true
}

export function WasteBins() {
  const next = useWaste((s) => s.next)
  const due = useWaste((s) => s.due)
  const isOut = useWaste((s) => s.isOut)
  const wanted = useTablet((s) => s.waste)
  const view = useLayout((s) => s.mode === 'view' && !isApartment(s.layout))
  const active = useLayout((s) => activeLevel(s))
  const ground = useLayout((s) => s.layout?.levels.find((l) => (l.elevation ?? 0) === 0) ?? null)
  const drawn = useView((s) => s.lowerFloors || s.fps)
  // The ground around the house: nothing of it shows from the basement
  const here = view && ground && active && (ground.id === active.id || ((active.elevation ?? 0) > 0 && drawn)) ? ground : null
  const now = here && wanted && due ? next : null
  // What stood outside is brought back before it goes
  const [day, setDay] = useState(now)
  if (now && now !== day) setDay(now)
  const plan = useMemo(() => (here && day ? planBins(here, day.bins) : []), [here, day])
  const past = useShownTime((s) => s.at !== null)
  if (!here || !day || !active || !plan.length || past) return null
  return <Bins key={`${here.id} ${day.key}`} plan={plan} y={floorY(here, active)} stay={now != null} out={isOut && now?.key === day.key} gone={() => setDay(null)} />
}

function Bins({ plan, y, stay, out, gone }: { plan: BinPlan[]; y: number; stay: boolean; out: boolean; gone: () => void }) {
  const invalidate = useThree((s) => s.invalidate)
  const outer = useRef<(THREE.Group | null)[]>([])
  const pivots = useRef<(THREE.Group | null)[]>([])
  const lids = useRef<(THREE.Group | null)[]>([])
  // In the walk there is no layer of labels over the picture: there the tag is one of the scene, like the names of the people
  const fps = useView((s) => s.fps)
  const tag = useRef<THREE.Sprite>(null)
  const [tagMat] = useState(nameTagMaterial)
  useEffect(() => () => tagMat.dispose(), [tagMat])
  useEffect(() => addMarks(() => [tag.current]), [])
  const rolls = useRef<{ of: BinPlan[] | null; list: Roll[] }>({ of: null, list: [] })
  const clap = useRef({ i: 0, t: 1 })
  const [hover, setHover] = useState(false)
  useCursor(hover)
  const waiting = stay && !out
  const hangs = useMemo(() => ({ ...middle(plan), y: y + TAG_Y }), [plan, y])

  useEffect(() => {
    if (!waiting) return
    useBinsLive.setState({ tag: hangs })
    return () => useBinsLive.setState({ tag: null })
  }, [waiting, hangs])

  useEffect(() => {
    setBinsLive(plan.flatMap((b) => (b.item ? [petKey(b.home)] : [])))
    return () => setBinsLive([])
  }, [plan])

  useLayoutEffect(() => {
    // Those of the plan stand there already, the others grow out of the ground; after an edit they are where they belong now
    const was = rolls.current.of
    if (was !== plan) rolls.current = { of: plan, list: plan.map((b) => newRoll(b, out, was || b.item || out ? 1 : 0)) }
    const { list } = rolls.current
    const to = out ? 'street' : 'home'
    const jump = lessMotion()
    const order = whoFirst(plan, out)
    let n = 0
    for (const i of order) {
      const r = list[i]
      if (r.to === to) continue
      r.to = to
      if (jump) Object.assign(r, newRoll(plan[i], out, r.size))
      else r.wait = n++ * GAP
    }
    if (n) play('binRoll', { x: plan[0].home.x, y: 0.2, z: plan[0].home.z })
    invalidate()
    markShadows()
  }, [plan, out, invalidate])

  // A lid that claps now and then while they wait; nothing is drawn in between
  useEffect(() => {
    if (!waiting) return
    const id = setInterval(() => {
      if (document.hidden || useView.getState().lite || lessMotion()) return
      clap.current = { i: (clap.current.i + 1) % plan.length, t: 0 }
      invalidate()
    }, CLAP_EVERY * 1000)
    return () => clearInterval(id)
  }, [waiting, plan, invalidate])

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1)
    let moving = false
    let shadows = false
    let left = 0
    rolls.current.list.forEach((r, i) => {
      const b = plan[i]
      const o = outer.current[i]
      const p = pivots.current[i]
      if (!b || !o || !p) return
      const rolling = step(r, b, dt)
      // Those that were added come and go; the others are handed back to the plan
      const size = stay || rolling || b.item ? 1 : 0
      if (r.size !== size) {
        r.size = r.size < size ? Math.min(size, r.size + dt * 3.2) : Math.max(size, r.size - dt * 3.2)
        shadows = true
      }
      if (rolling || r.size !== size) moving = true
      if (rolling || (!b.item && r.size > 0)) left += 1
      if (rolling) shadows = true
      const at = along(r, r.s)
      o.position.set(at.x, y, at.z)
      o.rotation.y = r.rot
      // Grows a little beyond its size and settles
      const k = r.size >= 1 ? 1 : r.size * (1 + 0.5 * (1 - r.size))
      o.scale.setScalar(Math.max(0.001, k))
      o.visible = r.size > 0
      const lean = r.lean * r.lean * (3 - 2 * r.lean)
      // Wheels drum over the joints of the pavement
      p.rotation.x = -LEAN * lean + (r.v > 0.2 ? Math.sin(r.s * 21 + i) * 0.006 : 0)
      binsDebug.bins[i] = { kind: b.kind, item: b.item, x: at.x, z: at.z, rot: r.rot, lean, size: r.size, at: r.s <= 0 ? 'home' : r.s >= r.cum[r.cum.length - 1] ? 'street' : 'way' }
    })
    const c = clap.current
    if (c.t < 1) {
      c.t = Math.min(1, c.t + dt / CLAP)
      moving = true
    }
    lids.current.forEach((lid, i) => {
      if (lid) lid.rotation.x = c.i === i && c.t < 1 ? -0.62 * Math.abs(Math.sin(c.t * Math.PI * 2)) * (1 - c.t * 0.5) : 0
    })
    binsDebug.bins.length = plan.length
    binsDebug.moving = moving
    binsDebug.tag = waiting
    if (tag.current) placeNameTag(tag.current, tagMat, waiting ? t('Put the bins out') : '', hangs.x, hangs.y + 0.25, hangs.z, state.camera, state.size)
    if (shadows) markShadows()
    if (moving) invalidate()
    else if (!stay && !left) gone()
  })
  useEffect(
    () => () => {
      binsDebug.bins = []
      binsDebug.moving = false
      binsDebug.tag = false
      markShadows()
    },
    [],
  )

  /** A press opens the list of the chip */
  const press = {
    onClick: (e: ThreeEvent<MouseEvent>) => {
      if (document.pointerLockElement) return
      e.stopPropagation()
      if (e.delta > clickSlop(pointerKind.last)) return
      openWaste()
    },
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation()
      if (document.pointerLockElement) return
      setHover(true)
      useQuick.getState().dismiss()
    },
    onPointerOut: () => setHover(false),
  }

  return (
    <group name="waste-bins">
      {plan.map((b, i) => (
        <group key={`${b.kind}${b.label}${i}`} ref={(o) => void (outer.current[i] = o)} {...press}>
          {/* It leans back on its wheels */}
          <group ref={(o) => void (pivots.current[i] = o)} position={[0, 0.1, -0.27]}>
            <group position={[0, -0.1, 0.27]}>{b.kind === 'other' ? <WasteBags /> : <Bin color={BIN_COLOR[b.kind]} lid={(o) => void (lids.current[i] = o)} />}</group>
          </group>
        </group>
      ))}
      {fps && <sprite ref={tag} material={tagMat} renderOrder={40} raycast={() => null} />}
    </group>
  )
}
