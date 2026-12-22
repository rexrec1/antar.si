import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import * as THREE from 'three'
import { domainOf, isActive, num } from '@/ha/derive'
import { currentLang } from '@/i18n'
import { bodyOf, entitiesOf, keep, MONO, openness, planeG, textTexture, tint, useBreath, useEase, useMotor, useNow, useRecent, useScreenOf } from './common'
import { Glow, useAmbient, useLitMaterial } from './effects'
import { C } from './palette'
import { Box, Cyl, mat } from './primitives'
import { pane, surfaceTime } from './surface'
import type { Visual } from './visual'

/*
 * The way in: keypad, video intercom, parcel box, motorized driveway gate, barrier, carport. Local convention as in
 * kit/smart.tsx: origin at the center of the footprint on the floor, front at +z.
 */

type P = { v: Visual }

const IRON = '#2f3236'

/* ---------- keypad ---------- */

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#']
/** Digits of the keypad, lit in the color of its state */
const keysTexture = (color: string, bright: boolean) =>
  textTexture(`keys-${color}-${bright}`, 192, 256, (g) => {
    g.fillStyle = '#101214'
    g.fillRect(0, 0, 192, 256)
    g.fillStyle = color
    g.globalAlpha = bright ? 1 : 0.62
    g.font = `500 40px ${MONO}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    KEYS.forEach((k, i) => g.fillText(k, 36 + (i % 3) * 60, 34 + Math.floor(i / 3) * 63))
  })

/**
 * Code keypad beside a door (1.27-1.43 m): glass with lit digits. Green while the lock is open or the alarm is off, white
 * while locked, red while armed, amber while it arms; brighter for a moment after it was used.
 */
export function Keypad({ v }: P) {
  const all = entitiesOf(v)
  const lock = all.find((e) => domainOf(e.entity_id) === 'lock')
  const alarm = all.find((e) => domainOf(e.entity_id) === 'alarm_control_panel')
  const live = !v.bound || !v.unavailable
  const st = lock?.state ?? alarm?.state ?? ''
  const alert = st === 'jammed' || st === 'triggered'
  const color = alert || st.startsWith('armed') ? C.alarm : st === 'arming' || st === 'pending' ? C.warn : st === 'unlocked' || st === 'open' || st === 'disarmed' ? C.ok : '#dfe6ee'
  const used = useRecent(v.main?.last_changed, 6000)
  const face = useScreenOf(keysTexture(live ? color : '#5c6168', used))
  const led = useLitMaterial('#33373c', live, color, 1, 2)
  const ref = useBreath(alert || st === 'arming' || st === 'pending', 2.35, 7)
  return (
    <group position={[0, 1.35, 0]}>
      <Box size={[0.076, 0.16, 0.018]} position-z={-0.011} color={bodyOf(v, '#1b1d20')} radius={0.014} />
      <mesh geometry={planeG(0.062, 0.083)} material={face} position={[0, -0.018, -0.0016]} />
      <mesh ref={ref} geometry={planeG(0.03, 0.004)} position={[0, 0.058, -0.0012]} material={led} />
      {live && v.night && <Glow position={[0, -0.01, 0.04]} color={color} opacity={0.32} size={0.24} />}
    </group>
  )
}

/* ---------- video intercom ---------- */

/** Picture of the intercom: a visitor at the door while it rings, else the time */
const intercomTexture = (mode: 'ring' | 'idle' | 'off', time: string) =>
  textTexture(`intercom-${mode}-${time}`, 320, 192, (g) => {
    g.fillStyle = '#0f1114'
    g.fillRect(0, 0, 320, 192)
    if (mode === 'off') return
    if (mode === 'idle') {
      const bg = g.createLinearGradient(0, 0, 320, 192)
      bg.addColorStop(0, '#24303a')
      bg.addColorStop(1, '#3c5a5e')
      g.fillStyle = bg
      g.fillRect(0, 0, 320, 192)
      g.fillStyle = '#ffffff'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.font = `600 64px ${MONO}`
      g.fillText(time, 160, 98)
      return
    }
    // The doorstep: evening sky, a hedge, the path, and whoever rings
    const sky = g.createLinearGradient(0, 0, 0, 130)
    sky.addColorStop(0, '#8fb3d0')
    sky.addColorStop(1, '#dfe7e6')
    g.fillStyle = sky
    g.fillRect(0, 0, 320, 192)
    g.fillStyle = '#5f7f5a'
    g.fillRect(0, 84, 320, 34)
    g.fillStyle = '#b9b4aa'
    g.fillRect(0, 118, 320, 74)
    g.fillStyle = '#33506b'
    g.beginPath()
    g.roundRect(104, 112, 112, 110, 40)
    g.fill()
    g.fillStyle = '#e2b595'
    g.beginPath()
    g.arc(160, 78, 34, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#4b3526'
    g.beginPath()
    g.arc(160, 68, 36, Math.PI, 0)
    g.fill()
  })

/** Video intercom indoors (1.35-1.55 m): the time while nothing happens, the visitor and a pulsing call light while it rings, green while the door is unlocked. */
export function Intercom({ v }: P) {
  const all = entitiesOf(v)
  const live = !v.bound || !v.unavailable
  const event = all.find((e) => domainOf(e.entity_id) === 'event')
  const rang = useRecent(event?.state, 25_000)
  const ringing = live && (rang || all.some((e) => domainOf(e.entity_id) === 'binary_sensor' && isActive(e)))
  const open = all.some((e) => domainOf(e.entity_id) === 'lock' && (e.state === 'unlocked' || e.state === 'open'))
  const time = new Intl.DateTimeFormat(currentLang(), { hour: '2-digit', minute: '2-digit' }).format(useNow())
  const screen = useScreenOf(intercomTexture(live ? (ringing ? 'ring' : 'idle') : 'off', ringing || !live ? '' : time))
  const call = useLitMaterial('#8b8f95', live && (ringing || open), ringing ? '#4f9dff' : C.ok, 1, 2.2)
  const ref = useBreath(ringing, 2.55, 7)
  return (
    <group position={[0, 1.45, 0]}>
      <Box size={[0.2, 0.15, 0.022]} position-z={-0.009} color={bodyOf(v, C.white)} radius={0.014} />
      <mesh geometry={planeG(0.142, 0.085)} material={screen} position={[-0.018, 0.018, 0.0024]} />
      <mesh ref={ref} geometry={planeG(0.012, 0.085)} material={call} position={[0.076, 0.018, 0.0024]} />
      {[-0.06, -0.02, 0.02].map((x) => (
        <Cyl key={x} r={0.008} h={0.003} position={[x, -0.05, 0.002]} rotation-x={Math.PI / 2} color="#d3d6da" segments={18} shadow={false} />
      ))}
      {ringing && <Glow position={[0, 0.01, 0.06]} color="#4f9dff" opacity={v.night ? 0.6 : 0.35} size={0.5} />}
    </group>
  )
}

/* ---------- parcel box ---------- */

const PARCEL = /package|parcel|occupancy|paket|post|mail/
/** Whether something says that a parcel is inside: a presence sensor or a counter above zero */
const hasParcel = (v: Visual) =>
  entitiesOf(v).some((e) => {
    const d = domainOf(e.entity_id)
    if (d === 'sensor') return PARCEL.test(e.entity_id) && (num(e.state) ?? 0) > 0
    return d === 'binary_sensor' && ['occupancy', 'motion', 'presence'].includes(String(e.attributes.device_class ?? '')) && isActive(e)
  })

/** Parcel box at the front door: its door opens with the lock or contact, a parcel lies inside while a sensor says so, a light shows free (green) or full (amber). */
export function ParcelBox({ v }: P) {
  const body = bodyOf(v, '#34383d')
  const full = hasParcel(v)
  const live = v.bound && !v.unavailable
  const led = useLitMaterial('#565b61', live, full ? C.warn : C.ok, 1, 2)
  const door = useRef<THREE.Group>(null)
  useEase(openness(v).f * 1.75, (a) => void (door.current && (door.current.rotation.y = a)), 4)
  const side = mat(body, { roughness: 0.4, metalness: 0.15 })
  return (
    <group>
      <Box size={[0.5, 0.03, 0.4]} position={[0, 0.045, 0]} material={side} />
      <Box size={[0.54, 0.025, 0.46]} position={[0, 1.06, 0.01]} rotation-x={0.06} material={side} radius={0.008} />
      <Box size={[0.5, 1.0, 0.02]} position={[0, 0.55, -0.19]} material={side} />
      {[-1, 1].map((s) => (
        <Box key={s} size={[0.02, 1.0, 0.4]} position={[s * 0.24, 0.55, 0]} material={side} />
      ))}
      <Box size={[0.46, 0.015, 0.36]} position={[0, 0.72, 0]} color="#8b8f95" shadow={false} />
      {full && (
        <group position={[0.02, 0.06, 0.02]} rotation-y={0.14}>
          <Box size={[0.32, 0.24, 0.24]} position-y={0.12} color="#c79a66" radius={0.004} />
          <Box size={[0.05, 0.002, 0.242]} position-y={0.241} color="#e7d3b1" shadow={false} />
          <Box size={[0.22, 0.13, 0.18]} position={[0.03, 0.306, 0]} rotation-y={0.3} color="#b98a55" radius={0.004} />
        </group>
      )}
      {/* flap for letters above, the big door below */}
      <Box size={[0.45, 0.28, 0.018]} position={[0, 0.88, 0.19]} color={tint(body, 1.12)} radius={0.004} />
      <Box size={[0.3, 0.02, 0.01]} position={[0, 0.93, 0.2]} color="#16181b" shadow={false} />
      <group ref={door} position={[-0.225, 0.39, 0.19]}>
        <Box size={[0.45, 0.62, 0.018]} position-x={0.225} color={tint(body, 1.12)} radius={0.004} />
        <Box size={[0.014, 0.12, 0.018]} position={[0.41, 0.02, 0.016]} material={mat(C.steel, { metalness: 0.5, roughness: 0.3 })} shadow={false} />
      </group>
      <Box size={[0.05, 0.012, 0.004]} position={[0.17, 0.79, 0.2]} material={led} shadow={false} />
    </group>
  )
}

/* ---------- driveway gate ---------- */

/** Boards of a gate leaf, W wide, its left edge at x 0 */
function Leaf({ W, h, wood, z = 0 }: { W: number; h: number; wood: boolean; z?: number }) {
  const n = 8
  const pitch = (h - 0.16) / n
  const bars = Math.max(2, Math.round(W / 0.12))
  return (
    <group position-z={z}>
      {[0.09, h - 0.02].map((y) => (
        <Box key={y} size={[W, 0.05, 0.05]} position={[W / 2, y, 0]} color={IRON} />
      ))}
      {[0.025, W - 0.025].map((x) => (
        <Box key={x} size={[0.05, h - 0.06, 0.05]} position={[x, h / 2 + 0.03, 0]} color={IRON} />
      ))}
      {wood
        ? Array.from({ length: n }, (_, i) => <Box key={i} size={[W - 0.1, pitch - 0.022, 0.022]} position={[W / 2, 0.13 + pitch * (i + 0.5), 0]} color={i % 3 === 1 ? '#8a6244' : C.walnut} radius={0.003} />)
        : Array.from({ length: bars - 1 }, (_, i) => <Box key={i} size={[0.018, h - 0.15, 0.018]} position={[((i + 1) * W) / bars, h / 2 + 0.03, 0]} color={IRON} />)}
    </group>
  )
}

/**
 * Motorized driveway gate, Item.len wide: Item.variant 'sliding' (one leaf that slides behind the fence), 'double' (two
 * leaves swinging in), each also '-metal' with bars instead of boards. It follows the cover's position at the pace of a real
 * motor, its lamp flashing amber while it moves.
 */
export function DrivewayGate({ v }: P) {
  const L = v.opts.len ?? 4
  const kind = v.opts.variant ?? 'sliding'
  const double = kind.startsWith('double')
  const wood = !kind.endsWith('metal')
  const H = 1.25
  const W = L - 0.34
  const { f, moving } = openness(v)
  const a = useRef<THREE.Group>(null)
  const b = useRef<THREE.Group>(null)
  const lamp = useRef<THREE.Mesh>(null)
  const halo = useRef<THREE.Group>(null)
  useMotor(
    f,
    6,
    (k, moves, t) => {
      if (double) {
        if (a.current) a.current.rotation.y = 1.5 * k
        if (b.current) b.current.rotation.y = Math.PI - 1.5 * k
      } else if (a.current) a.current.position.x = -L / 2 + 0.17 - k * (W - 0.12)
      const lit = moves && Math.sin(t * 9) > 0
      if (lamp.current) (lamp.current.material as THREE.MeshStandardMaterial).emissiveIntensity = lit ? 2.6 : 0
      if (halo.current) halo.current.visible = lit
    },
    moving,
  )
  const amber = useLitMaterial('#d58a2e', true, '#ff9a2e', 0, 1)
  const post = mat(bodyOf(v, '#d9d6cf'), { roughness: 0.75, finish: 'stone' })
  return (
    <group>
      {[-1, 1].map((s) => (
        <group key={s} position-x={s * (L / 2 - 0.085)}>
          <Box size={[0.17, 1.42, 0.16]} position-y={0.71} material={post} />
          <Box size={[0.2, 0.04, 0.19]} position-y={1.44} color={IRON} radius={0.006} />
        </group>
      ))}
      {!double && <Box size={[L * 1.0, 0.012, 0.05]} position={[0, 0.006, -0.12]} color="#8b8f95" shadow={false} />}
      {double ? (
        <>
          <group ref={a} position={[-L / 2 + 0.175, 0, 0]}>
            <Leaf W={W / 2 - 0.01} h={H} wood={wood} />
          </group>
          <group ref={b} position={[L / 2 - 0.175, 0, 0]} rotation-y={Math.PI}>
            <Leaf W={W / 2 - 0.01} h={H} wood={wood} />
          </group>
        </>
      ) : (
        <group ref={a} position={[-L / 2 + 0.17, 0, -0.12]}>
          <Leaf W={W} h={H} wood={wood} />
        </group>
      )}
      <Box size={[0.2, 0.3, 0.26]} position={[-L / 2 - 0.02, 0.15, -0.28]} color="#e6e7e9" radius={0.03} />
      <mesh ref={lamp} geometry={keep('beacon', () => new THREE.CylinderGeometry(0.04, 0.045, 0.075, 28))} position={[L / 2 - 0.085, 1.4975, 0]} material={amber} />
      <group ref={halo} visible={false}>
        <Glow position={[L / 2 - 0.085, 1.5, 0.06]} color="#ffa63d" opacity={0.8} size={0.9} />
      </group>
    </group>
  )
}

/* ---------- barrier ---------- */

/** Barrier at a driveway: a cabinet and a red and white boom, lights along it red while it is down, green while it is up. */
export function Barrier({ v }: P) {
  const L = v.opts.len ?? 3.2
  const arm = L - 0.45
  const { f, moving } = openness(v)
  const boom = useRef<THREE.Group>(null)
  useMotor(f, 2.4, (k) => void (boom.current && (boom.current.rotation.z = k * 1.48)), moving)
  const up = f > 0.9 && !moving
  const led = useLitMaterial('#7f848b', true, up ? C.ok : C.alarm, 1, 1.9)
  const n = Math.max(3, Math.round(arm / 0.42))
  const x0 = -L / 2 + 0.16
  return (
    <group>
      <Box size={[0.3, 1.02, 0.3]} position={[x0, 0.51, 0]} color={bodyOf(v, '#e0572f')} radius={0.02} />
      <Box size={[0.32, 0.04, 0.32]} position={[x0, 1.03, 0]} color={IRON} radius={0.01} />
      <Box size={[0.3, 0.05, 0.004]} position={[x0, 0.82, 0.152]} color={C.white} shadow={false} />
      <group ref={boom} position={[x0, 0.93, 0.19]}>
        <Box size={[0.24, 0.1, 0.05]} position-x={-0.06} color={IRON} radius={0.01} />
        {Array.from({ length: n }, (_, i) => (
          <Box key={i} size={[arm / n, 0.075, 0.035]} position-x={0.08 + (arm / n) * (i + 0.5)} color={i % 2 ? '#d43c36' : C.white} />
        ))}
        <Box size={[arm - 0.04, 0.01, 0.004]} position={[0.08 + arm / 2, 0.012, 0.0195]} material={led} shadow={false} />
      </group>
      <Box size={[0.08, 0.86, 0.08]} position={[L / 2 - 0.06, 0.43, 0.19]} color={IRON} />
      {v.night && <Glow position={[0, 0.93, 0.3]} color={up ? C.ok : C.alarm} opacity={0.18} size={1.6} />}
    </group>
  )
}

/* ---------- carport ---------- */

/**
 * Carport for one car (3.2 x 5.6 m, 2.4 m high): slim posts, a flat roof of milky glass, or solar panels (Item.variant
 * 'solar') that shimmer while they produce. A bound light shines from the two strips under the roof (roomLights.ts).
 */
export function Carport({ v }: P) {
  const solar = v.opts.variant === 'solar'
  const all = entitiesOf(v)
  const light = all.find((e) => domainOf(e.entity_id) === 'light') ?? all.find((e) => domainOf(e.entity_id) === 'switch')
  const lit = !!light && isActive(light)
  const lamp = useLitMaterial('#dfe3e6', lit, '#fff0d6', 1, 1.7)
  const producing = all.some((e) => domainOf(e.entity_id) === 'sensor' && ['W', 'kW'].includes(String(e.attributes.unit_of_measurement)) && (num(e.state) ?? 0) > 0)
  const frame = mat(bodyOf(v, IRON), { roughness: 0.4, metalness: 0.2 })
  useAmbient(solar && producing, true)
  useFrame(({ clock }) => {
    if (solar && producing) surfaceTime.value = clock.elapsedTime
  })
  const cell = mat('#1b2747', { roughness: 0.16, metalness: 0.35, emissive: producing ? '#3f6bd8' : '#000000', emissiveIntensity: producing ? 0.25 : 0 })
  return (
    <group>
      {[-1.5, 1.5].flatMap((x) => [-2.45, 0, 2.45].map((z) => <Box key={`${x},${z}`} size={[0.09, 2.3, 0.09]} position={[x, 1.15, z]} material={frame} />))}
      {[-1.56, 1.56].map((x) => (
        <Box key={x} size={[0.08, 0.2, 5.6]} position={[x, 2.36, 0]} material={frame} />
      ))}
      {[-2.76, 2.76].map((z) => (
        <Box key={z} size={[3.2, 0.2, 0.08]} position={[0, 2.36, z]} material={frame} />
      ))}
      {[-1.4, 0, 1.4].map((z) => (
        <Box key={z} size={[3.05, 0.07, 0.05]} position={[0, 2.34, z]} material={frame} />
      ))}
      {solar ? (
        [-0.77, 0.77].flatMap((x) =>
          [-1.83, 0, 1.83].map((z) => (
            <group key={`${x},${z}`} position={[x, 2.43, z]}>
              <Box size={[1.48, 0.03, 1.76]} material={mat('#c9ccd0', { metalness: 0.4, roughness: 0.35 })} />
              <Box size={[1.44, 0.004, 1.72]} position-y={0.0165} material={cell} shadow={false} />
              {[-0.5, -0.25, 0, 0.25, 0.5].map((k) => (
                <Box key={k} size={[1.44, 0.002, 0.008]} position={[0, 0.0195, k * 1.15]} color="#9fb0c8" shadow={false} />
              ))}
              {[-0.36, 0, 0.36].map((k) => (
                <Box key={k} size={[0.008, 0.002, 1.72]} position={[k, 0.0195, 0]} color="#9fb0c8" shadow={false} />
              ))}
            </group>
          )),
        )
      ) : (
        <Box size={[3.06, 0.02, 5.46]} position={[0, 2.41, 0]} material={pane('#dcecf2', 0.42, 0.2)} shadow={false} />
      )}
      {[-0.9, 0.9].map((x) => (
        <Box key={x} size={[0.035, 0.012, 4.6]} position={[x, 2.295, 0]} material={lamp} shadow={false} />
      ))}
    </group>
  )
}
