import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { domainOf, friendlyName, isActive } from '@/ha/derive'
import { markShadows } from '../frame'
import { Glow, useAmbient, useLitMaterial } from './effects'
import { C } from './palette'
import { Ball, Box, Cyl, mat, ring, Shape } from './primitives'
import type { Visual } from './visual'

/*
 * Cameras: wall cameras in four housings, the desk camera and the video doorbell. They share a black glass face with the
 * lens in it and a status light: green while the camera watches, red (blinking) while it records or streams, off when it
 * is not reachable. At night a ring of infrared diodes glows around the lens. Where each one looks for its live picture
 * is in scene/CameraFeeds.tsx > LENS.
 */

type P = { v: Visual }
const DIM = '#9aa0b8'

const GLASS = mat('#0b0c10', { roughness: 0.08, metalness: 0.2 })
const LENS = mat('#04060b', { roughness: 0.04, metalness: 0.6 })
const COATING = mat('#2c3f86', { roughness: 0.08, metalness: 0.4 })
const IR = new THREE.MeshBasicMaterial({ color: '#c4303a', toneMapped: false })

/** Whether the camera is reachable and whether it records or streams, from the main entity or a related camera entity */
function cameraState(v: Visual) {
  const extra = v.related.find((e) => domainOf(e.entity_id) === 'camera')
  const state = v.domain === 'camera' ? v.state : (extra?.state ?? '')
  const up = state !== '' && !['unavailable', 'unknown', 'off'].includes(state)
  // Bound to a plug or motion sensor only: the plug decides
  const live = v.bound && !v.unavailable && (state ? up : v.domain === 'switch' ? v.on : true)
  return { state, up, live, recording: live && (state === 'recording' || state === 'streaming') }
}

/** Blinks the light while recording (hides it for a third of each second) */
function useBlink(active: boolean) {
  const ref = useRef<THREE.Group>(null)
  useAmbient(active)
  useFrame(({ clock }) => {
    if (ref.current) ref.current.visible = !active || clock.elapsedTime % 1.4 < 1
  })
  return ref
}

/** Lens in its black glass face, looking along +z: r is the face's radius; the front of the glass is at z 0 */
function Eye({ r, night, status }: { r: number; night: boolean; status: string | null }) {
  const led = useLitMaterial('#2a2c33', Boolean(status), status ?? '#000000', 1, 2.6)
  const blink = useBlink(status === C.alarm)
  return (
    <group>
      <Cyl r={r} h={0.012} position={[0, 0, -0.006]} rotation={[Math.PI / 2, 0, 0]} material={GLASS} segments={40} shadow={false} />
      <Shape g={ring(r * 0.5, r * 0.05, 36, 8)} position={[0, 0, 0.0005]} color="#3b3e46" shadow={false} />
      <Cyl r={r * 0.46} h={0.004} position={[0, 0, 0.001]} rotation={[Math.PI / 2, 0, 0]} material={LENS} segments={32} shadow={false} />
      <Ball r={r * 0.3} position={[0, 0, -r * 0.08]} scale={[1, 1, 0.5]} material={COATING} shadow={false} />
      <Ball r={r * 0.08} position={[-r * 0.14, r * 0.16, r * 0.09]} color="#cfe0ff" shadow={false} />
      <group ref={blink}>
        <Ball r={r * 0.09} position={[r * 0.02, -r * 0.76, 0]} material={led} shadow={false} />
      </group>
      {night &&
        Array.from({ length: 8 }, (_, i) => {
          const a = (i / 8) * Math.PI * 2 + 0.4
          return (
            <mesh key={i} position={[Math.cos(a) * r * 0.74, Math.sin(a) * r * 0.74, 0.0006]} material={IR} userData={{ selectionAid: true }}>
              <circleGeometry args={[r * 0.045, 10]} />
            </mesh>
          )
        })}
    </group>
  )
}

/** Turns the group slowly from side to side while active, back to the middle after */
function usePan(active: boolean, reach: number) {
  const ref = useRef<THREE.Group>(null)
  const invalidate = useThree((s) => s.invalidate)
  useAmbient(active)
  useEffect(() => invalidate(), [active, invalidate])
  useFrame((state, dt) => {
    const g = ref.current
    if (!g) return
    if (active) g.rotation.y = reach * Math.sin(state.clock.elapsedTime * 0.35)
    else if (Math.abs(g.rotation.y) > 0.0005) {
      g.rotation.y -= g.rotation.y * Math.min(1, dt * 4)
      state.invalidate()
    }
  })
  return ref
}

/**
 * Wall camera (on the wall, 2.3 m, looking down along +z). Item.variant: 'bullet' (default) a tube under a sun shield,
 * 'turret' a ball in a round base, 'dome' a dark dome, 'ptz' a dome on an arm that turns while it records. Body color
 * Item.body.
 */
export function Camera({ v }: P) {
  const kind = v.opts.variant ?? 'bullet'
  const body = v.unavailable ? DIM : (v.opts.body ?? '#f4f4f6')
  const { live, recording } = cameraState(v)
  const status = recording ? C.alarm : live ? C.ok : null
  const pan = usePan(recording && kind === 'ptz', 0.7)
  const night = live && v.night
  const halo = recording && v.night ? <Glow position={[0, -0.02, 0.18]} color={C.alarm} opacity={0.35} size={0.35} /> : null
  if (kind === 'turret')
    return (
      <group position={[0, 2.3, 0]}>
        <Cyl r={0.062} h={0.035} position={[0, 0, -0.105]} rotation={[Math.PI / 2, 0, 0]} color={body} segments={40} />
        <group position={[0, -0.01, -0.055]} rotation={[0.45, 0, 0]}>
          <Ball r={0.055} detail={4} color={body} />
          <group position={[0, 0, 0.054]}>
            <Eye r={0.038} night={night} status={status} />
          </group>
        </group>
        {halo}
      </group>
    )
  if (kind === 'dome' || kind === 'ptz') {
    const arm = kind === 'ptz'
    return (
      <group position={[0, 2.3, 0]}>
        {arm && (
          <>
            <Box size={[0.09, 0.12, 0.02]} position={[0, 0.01, -0.113]} color={body} radius={0.008} />
            <Cyl r={0.016} h={0.11} position={[0, 0.045, -0.055]} rotation={[Math.PI / 2, 0, 0]} color={body} segments={18} />
          </>
        )}
        <group ref={pan} position={[0, arm ? 0.02 : 0, arm ? 0.01 : -0.06]}>
          <Cyl r={0.066} rTop={arm ? 0.05 : 0.064} h={0.056} position={[0, 0.012, 0]} color={body} segments={40} />
          {!arm && <Box size={[0.1, 0.05, 0.06]} position={[0, 0.012, -0.035]} color={body} radius={0.008} />}
          <Ball r={0.056} detail={4} position={[0, -0.026, 0]} material={GLASS} shadow={false} />
          <group position={[0, -0.05, 0.043]} rotation={[0.55, 0, 0]}>
            <Eye r={0.026} night={night} status={status} />
          </group>
        </group>
        {halo}
      </group>
    )
  }
  return (
    <group position={[0, 2.3, 0]}>
      <Cyl r={0.038} h={0.018} position={[0, -0.005, -0.115]} rotation={[Math.PI / 2, 0, 0]} color={body} segments={32} shadow={false} />
      <Cyl r={0.013} h={0.07} position={[0, -0.005, -0.075]} rotation={[Math.PI / 2, 0, 0]} color={body} segments={16} shadow={false} />
      <Ball r={0.021} position={[0, -0.005, -0.042]} color={body} shadow={false} />
      <group position={[0, -0.02, 0.035]} rotation={[0.45, 0, 0]}>
        <Cyl r={0.042} h={0.15} rotation={[Math.PI / 2, 0, 0]} color={body} segments={40} />
        {/* sun shield: a thin sheet over the tube, a little longer at the front */}
        <Box size={[0.078, 0.005, 0.18]} position={[0, 0.045, 0.012]} color={body} radius={0.002} />
        {[-1, 1].map((s) => (
          <Box key={s} size={[0.004, 0.022, 0.17]} position={[s * 0.04, 0.035, 0.008]} color={body} shadow={false} />
        ))}
        <group position={[0, 0, 0.0765]}>
          <Eye r={0.037} night={night} status={status} />
        </group>
      </group>
      {halo}
    </group>
  )
}

/** Privacy mode switch of a desk camera (when on, the lens turns down). Matches entity ids and names in several languages. */
const PRIVACY = new RegExp(
  ['privacy', 'privat', 'zasebn', 'gizlilik', 'mahremiyet', 'privacidad', 'confidentialit', 'privé', 'riservatezza', 'prywatno', 'приватн', 'конфиденц', 'プライバシー', '프라이버시', '개인정보', '隐私', '隱私', 'गोपनीयता'].join('|'),
  'i',
)

/**
 * Desk camera (indoor pan/tilt camera like the Tapo C200): base, body, ball head, dark face, lens, status light. Live
 * when the bound camera entity is available or its plug is on: green light; while recording or streaming the light is red
 * and the head pans slowly left and right. With the privacy switch on, the head turns the lens down. At night while live,
 * infrared dots around the lens.
 */
export function DeskCamera({ v }: P) {
  const color = v.opts.body ?? '#f4f4f6'
  // The main entity may be the camera (on when available), a plug (when on) or the privacy switch; related entities count too.
  const mainPrivacy = v.domain === 'switch' && PRIVACY.test(String(v.attrs.friendly_name ?? ''))
  const priv = v.related.find((e) => domainOf(e.entity_id) === 'switch' && PRIVACY.test(`${e.entity_id} ${friendlyName(e)}`))
  const privacy = priv ? isActive(priv) : mainPrivacy && v.on
  const cam = cameraState(v)
  const power = v.domain === 'camera' ? cam.up : v.domain === 'switch' && !mainPrivacy ? v.on : cam.up
  const live = v.bound && power && !privacy
  const recording = live && (cam.state === 'recording' || cam.state === 'streaming')
  const tiltTarget = privacy ? 1.4 : 0.12
  const [tilt0] = useState(tiltTarget)
  const pan = useRef<THREE.Group>(null)
  const head = useRef<THREE.Group>(null)
  const invalidate = useThree((s) => s.invalidate)
  useAmbient(recording)
  useEffect(() => invalidate(), [tiltTarget, recording, invalidate])
  useFrame((state, dt) => {
    const p = pan.current
    const h = head.current
    if (!p || !h) return
    let moving = false
    if (recording) {
      p.rotation.y = 0.75 * Math.sin(state.clock.elapsedTime * 0.4)
      moving = true
    } else if (Math.abs(p.rotation.y) > 0.0005) {
      p.rotation.y -= p.rotation.y * Math.min(1, dt * 4)
      moving = true
    }
    const d = tiltTarget - h.rotation.x
    if (Math.abs(d) > 0.0005) {
      h.rotation.x += d * Math.min(1, dt * 5)
      moving = true
    }
    if (moving) {
      markShadows(1)
      if (!recording) state.invalidate()
    }
  })
  return (
    <group>
      <Cyl r={0.043} rTop={0.041} h={0.014} position={[0, 0.007, 0]} color={color} segments={36} />
      <group ref={pan} position={[0, 0.014, 0]}>
        <Cyl r={0.036} rTop={0.033} h={0.05} position={[0, 0.025, 0]} color={color} segments={36} />
        <group ref={head} position={[0, 0.078, 0]} rotation-x={tilt0}>
          <Ball r={0.043} detail={4} color={color} />
          <group position={[0, 0, 0.041]}>
            <Eye r={0.028} night={live && v.night} status={recording ? C.alarm : live ? C.ok : null} />
          </group>
        </group>
      </group>
    </group>
  )
}

const RING_BLUE = '#3d8bff'

/**
 * Video doorbell (on the wall; 1.30-1.45 m): slim dark body, camera glass and lens on top, round button with a light ring
 * below. While bound the ring is faint white; while ringing (on) it glows blue and pulses with a blue halo in front. Body
 * color Item.body.
 */
export function Doorbell({ v }: P) {
  const body = v.unavailable ? DIM : (v.opts.body ?? '#2a2c33')
  const live = v.bound && !v.unavailable
  const ringing = v.on && v.domain !== 'camera'
  const recording = cameraState(v).recording
  const light = useLitMaterial('#8d93ae', live || ringing, ringing ? RING_BLUE : '#cfe0ff', ringing ? 1 : 0.25, 2.4)
  const pulse = useRef<THREE.Mesh>(null)
  const halo = useRef<THREE.Group>(null)
  useAmbient(ringing)
  useFrame(({ clock }) => {
    if (!ringing) return
    const k = 0.5 + 0.5 * Math.sin(clock.elapsedTime * 6)
    if (pulse.current) (pulse.current.material as THREE.MeshStandardMaterial).emissiveIntensity = 2.75 * (0.15 + 0.85 * k)
    if (halo.current) halo.current.scale.setScalar(0.75 + 0.4 * k)
  })
  const Y = 1.375
  return (
    <group>
      <Box size={[0.05, 0.15, 0.026]} position={[0, Y, -0.007]} color={body} radius={0.012} />
      <Box size={[0.042, 0.142, 0.002]} position={[0, Y, 0.0065]} material={GLASS} radius={0.001} shadow={false} />
      <group position={[0, Y + 0.042, 0.0085]}>
        <Eye r={0.016} night={live && v.night} status={recording ? C.alarm : null} />
      </group>
      <Cyl r={0.013} h={0.004} position={[0, Y - 0.04, 0.008]} rotation={[Math.PI / 2, 0, 0]} color="#d9dce3" segments={28} shadow={false} />
      <mesh ref={pulse} position={[0, Y - 0.04, 0.009]} geometry={ring(0.0155, 0.0022, 40)} material={light} />
      {ringing && (
        <group ref={halo} position={[0, Y - 0.04, 0.03]}>
          <Glow position={[0, 0, 0]} color={RING_BLUE} opacity={v.night ? 0.9 : 0.55} size={0.36} />
        </group>
      )}
    </group>
  )
}
