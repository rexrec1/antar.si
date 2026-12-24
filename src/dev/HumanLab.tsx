import { OrbitControls } from '@react-three/drei'
import { Canvas, useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { Activity } from '@/model/people'
import { Human } from '@/scene/Human'
import { animateHuman, type AnimState, type HumanRefs } from '@/scene/humanAnim'
import { FRAMES } from '@/scene/humanFrame'
import { ALL_LOOKS, type Look } from '@/scene/humanLook'
import { shapesPending } from '@/scene/humanShape'
import '@/scene/tone'

/*
 * Character lab (developer tool; #characters in the address bar): a woman, a man, a teenage girl and a teenage boy on a
 * bright, plain floor, each with a different motion. For inspecting looks and motion and taking screenshots; the rest of the
 * app is not loaded. Query: #characters?is=cook (same activity for all), ?walk (all walk), ?stand (all stand),
 * ?looks=woman (the six looks of one kind; man, girl, boy, all), ?close=2 (close-up of the 2nd person's face), ?body=2 (one
 * person as a whole), ?side, ?back, ?turn=45 (seen from there), ?above or ?above=40 (from above, as in the app), ?t=3 (time
 * stands still there), ?lie (in bed), ?blink (eyes shut), ?act=0.8 (how far they have come with what they begin to do).
 */

interface Slot {
  activity: Activity
  sit: number
  walk: boolean
  seatY: number
  lean: number
}

const SLOTS: Slot[] = [
  { activity: 'phone', sit: 0, walk: false, seatY: 0, lean: 0 },
  { activity: 'idle', sit: 0, walk: true, seatY: 0, lean: 0 },
  { activity: 'read', sit: 1, walk: false, seatY: 0.48, lean: 0.12 },
  { activity: 'cook', sit: 0, walk: false, seatY: 0, lean: 0 },
]
const SEATED: Activity[] = ['tv', 'snack', 'type', 'eat', 'drink', 'phone', 'read']
const GAP = 0.95

const query = () => new URLSearchParams(location.hash.split('?')[1] ?? '')

type PersonProps = { x: number; z: number; i: number; slot: Slot; look: Look; still: number | null; lie: boolean; blink: boolean; act: number }
function Person({ x, z, i, slot, look, still, lie, blink, act }: PersonProps) {
  const refs = useRef<HumanRefs | null>(null)
  const register = useMemo(() => (r: HumanRefs | null) => void (refs.current = r), [])
  useFrame(({ clock }) => {
    const r = refs.current
    if (!r) return
    r.root.visible = true
    r.root.position.set(x, 0, z)
    const t = still ?? clock.elapsedTime
    const s: AnimState = {
      t: t + i * 3,
      walk: slot.walk && !lie ? 1 : 0,
      phase: t * 6 + i,
      pace: 1,
      sit: slot.sit,
      lie: lie ? 1 : 0,
      seatY: lie ? 0.56 : slot.seatY,
      lean: slot.lean,
      activity: lie ? 'sleep' : slot.activity,
      act: slot.walk && !lie ? 0 : act,
      actAge: t % 6,
      reach: 0.5 + ((i * 0.33) % 1.05),
      lookYaw: still == null ? 0.2 * Math.sin(t * 0.5 + i) : 0,
      lookPitch: 0,
      blink: blink || (still == null && t % 4 < 0.13),
      seed: i * 1.7,
    }
    animateHuman(r, s)
  })
  return (
    <>
      <Human look={look} register={register} />
      {slot.sit > 0 && !lie && (
        <mesh position={[x, slot.seatY / 2, z - 0.12]} castShadow receiveShadow>
          <boxGeometry args={[0.55, slot.seatY, 0.5]} />
          <meshStandardMaterial color="#c9cde0" />
        </mesh>
      )}
      {lie && (
        <mesh position={[x, 0.28, z]} castShadow receiveShadow>
          <boxGeometry args={[0.9, 0.56, 2]} />
          <meshStandardMaterial color="#f2f1ee" />
        </mesh>
      )}
    </>
  )
}

/** The clock of the lab runs on, so everything that is drawn on demand is drawn; says when every shape is there */
function Awake() {
  const calm = useRef(0)
  useFrame(({ invalidate }) => {
    calm.current = shapesPending() ? 0 : calm.current + 1
    if (calm.current > 8) document.body.dataset.ready = '1'
    invalidate()
  })
  return null
}

export default function HumanLab() {
  const q = query()
  const all = q.get('is') as Activity | null
  const looks = q.get('looks') as keyof typeof ALL_LOOKS | 'all' | null
  const rows: Look[][] = looks === 'all' ? Object.values(ALL_LOOKS) : looks ? [ALL_LOOKS[looks]] : [Object.values(ALL_LOOKS).map((l) => l[Number(q.get('n') ?? 0) % l.length])]
  const n = rows[0].length
  const gap = q.has('lie') ? 1.2 : looks ? 0.8 : GAP
  const at = (i: number) => (i - (n - 1) / 2) * gap
  const slotOf = (i: number): Slot => {
    const s = SLOTS[i % SLOTS.length]
    if (q.has('walk')) return { ...s, walk: true, sit: 0 }
    if (q.has('stand') || looks) return { activity: 'idle', sit: 0, walk: false, seatY: 0, lean: 0, ...(all ? { activity: all } : {}) }
    if (!all) return s
    const sit = q.has('sit') || (SEATED.includes(all) && !q.has('up')) ? 1 : 0
    return { activity: all, walk: false, sit, seatY: 0.48, lean: all === 'type' || all === 'eat' ? 0 : 0.12 }
  }
  const one = q.get('close') ?? q.get('body')
  const close = q.has('close')
  const i = one == null ? 0 : Number(one)
  const cx = one == null ? 0 : at(i)
  const size = one == null ? 1 : FRAMES[rows[0][i].kind].scale
  const turn = (q.has('side') ? 90 : q.has('back') ? 180 : Number(q.get('turn') ?? 0)) * (Math.PI / 180)
  const far = close ? 0.85 : one != null ? 2.7 : 1.1 + n * gap * 0.92 + rows.length * 0.5
  const eye = close ? 1.56 * size : one != null ? 1.1 : 1.35 + (rows.length - 1) * 0.9
  const look: [number, number, number] = close ? [cx, 1.5 * size, 0] : [cx, one != null ? 0.86 : 0.88, 0]
  const above = q.has('above') ? Number(q.get('above') || 40) * (Math.PI / 180) : null
  const flat = above == null ? far : far * Math.cos(above)
  const cam: [number, number, number] = [look[0] + Math.sin(turn) * flat, above == null ? eye : look[1] + far * Math.sin(above), look[2] + Math.cos(turn) * flat]
  const still = q.has('t') ? Number(q.get('t')) : null
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#e9ebf3' }}>
      <Canvas shadows camera={{ position: cam, fov: 40, near: 0.05 }} onCreated={({ gl }) => (gl.toneMapping = THREE.NeutralToneMapping)}>
        <color attach="background" args={['#e9ebf3']} />
        <hemisphereLight args={['#ffffff', '#c9c4bd', 1.15]} />
        <directionalLight position={[2.4, 5, 4]} intensity={2.3} castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.012} />
        <mesh rotation-x={-Math.PI / 2} receiveShadow>
          <planeGeometry args={[30, 30]} />
          <meshStandardMaterial color="#dde1ee" />
        </mesh>
        {rows.map((row, j) =>
          row.map((l, k) => (one != null && k !== i ? null : <Person key={`${j} ${k}`} x={at(k)} z={-j * 1.3} i={k + j * 6} slot={slotOf(k)} look={l} still={still} lie={q.has('lie')} blink={q.has('blink')} act={Number(q.get('act') ?? 1)} />)),
        )}
        <Awake />
        <OrbitControls target={look} />
      </Canvas>
    </div>
  )
}
