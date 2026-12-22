import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { roomsToClean } from '@/ha/cleaning'
import { useLayout } from '@/model/layoutStore'
import { dockedRobot, driveRobot, type Robot, type RobotKind, type RobotTask } from '@/model/robots'
import { useView } from '../camera'
import { dropRobot, setRobot } from '../robotLive'
import { bodyOf, keep, noHit, tint } from './common'
import { Spin, useAmbient, useLitMaterial } from './effects'
import { C } from './palette'
import { Ball, Box, Cyl, mat } from './primitives'
import { Vessel } from './vessel'
import type { Visual } from './visual'

/*
 * Robot vacuum and robot lawn mower with their stations. At work they drive lanes through the rooms (or over the lawn)
 * around the furniture, leave a stripe behind them and go home when they are sent (model/robots.ts). In edit mode, in
 * thumbnails and in the placing ghost they stand in their station. Local convention as in kit/smart.tsx: origin at the
 * center of the footprint on the floor, front at +z.
 */

type P = { v: Visual }

/* ---------- the stripe ---------- */

/** Pieces of stripe that are kept; each is this long (m) */
const PIECES = 260
const PIECE = 0.12
const quadIndex = () => {
  const a: number[] = []
  for (let i = 0; i < PIECES; i++) a.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3)
  return a
}

/** Stripe a robot leaves behind: a ring of short pieces that fade with age. light: mown lawn is lighter one way and darker the other. */
function makeStripe(width: number, kind: RobotKind) {
  const geo = new THREE.BufferGeometry()
  const pos = new THREE.BufferAttribute(new Float32Array(PIECES * 12), 3)
  // Moment it was made, place across the stripe (-1..1), tone (1 light, -1 dark)
  const info = new THREE.BufferAttribute(new Float32Array(PIECES * 12).fill(-1e4), 3)
  geo.setAttribute('position', pos)
  geo.setAttribute('info', info)
  geo.setIndex(quadIndex())
  const material = new THREE.ShaderMaterial({
    uniforms: { uNow: { value: 0 }, uFade: { value: kind === 'mower' ? 90 : 42 }, uAlpha: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec3 info;
      varying vec3 vInfo;
      void main() {
        vInfo = info;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uNow;
      uniform float uFade;
      uniform float uAlpha;
      varying vec3 vInfo;
      void main() {
        float age = clamp((uNow - vInfo.x) / uFade, 0.0, 1.0);
        float edge = smoothstep(1.0, 0.72, abs(vInfo.y));
        gl_FragColor = vec4(vInfo.z > 0.0 ? vec3(0.96, 1.0, 0.98) : vec3(0.02, 0.07, 0.03), uAlpha * edge * (1.0 - age * age));
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  })
  let head = 0
  let from = { x: 0, z: 0, at: -1 }
  return {
    geo,
    material,
    /** The robot is here now (local coordinates), after this many metres */
    lay(x: number, z: number, driven: number, now: number, alpha: number) {
      material.uniforms.uNow.value = now
      material.uniforms.uAlpha.value = alpha
      if (from.at < 0 || driven < from.at) {
        from = { x, z, at: driven }
        return
      }
      if (driven - from.at < PIECE) return
      const dx = x - from.x
      const dz = z - from.z
      const d = Math.hypot(dx, dz)
      if (d > PIECE * 0.6 && d < PIECE * 8) {
        const [nx, nz] = [(dz / d) * (width / 2), (-dx / d) * (width / 2)]
        const tone = kind === 'mower' && dx + dz * 0.3 < 0 ? -1 : 1
        const o = head * 4
        pos.setXYZ(o, from.x + nx, 0, from.z + nz)
        pos.setXYZ(o + 1, from.x - nx, 0, from.z - nz)
        pos.setXYZ(o + 2, x + nx, 0, z + nz)
        pos.setXYZ(o + 3, x - nx, 0, z - nz)
        for (let i = 0; i < 4; i++) info.setXYZ(o + i, now, i % 2 ? -1 : 1, tone)
        for (const a of [pos, info]) {
          a.addUpdateRange(o * 3, 12)
          a.needsUpdate = true
        }
        head = (head + 1) % PIECES
      }
      from = { x, z, at: driven }
    },
    clear() {
      info.array.fill(-1e4)
      info.needsUpdate = true
      from = { x: 0, z: 0, at: -1 }
    },
    dispose() {
      geo.dispose()
      material.dispose()
    },
  }
}

/* ---------- driving ---------- */

/** Its soft shadow on the ground: a moving robot stays out of the shadow map (that is drawn again only when something changes) */
const shade = new THREE.MeshBasicMaterial({ color: '#12161c', transparent: true, opacity: 0.26, depthWrite: false })
const Shade = ({ r }: { r: number }) => <mesh geometry={keep('robot-shade', () => new THREE.CircleGeometry(1, 40))} material={shade} rotation-x={-Math.PI / 2} position-y={0.004} scale={r} raycast={noHit} renderOrder={1} />

interface Drive {
  robot: Robot | null
  now: number
  stripe: ReturnType<typeof makeStripe>
}

/** Moves the body: places the group in the item's own space. Returns whether another frame is needed. */
function step(d: Drive, g: THREE.Group, v: Visual, kind: RobotKind, task: RobotTask | 'station', hurry: boolean, lite: boolean, delta: number) {
  const at = v.at
  const s = useLayout.getState()
  const level = at && s.layout?.levels.find((l) => l.id === at.level)
  if (!at || !level) return false
  if (task === 'station' || !d.robot) {
    if (!d.robot || !d.robot.docked) d.stripe.clear()
    d.robot = dockedRobot(kind, at)
    setRobot(at, d.robot)
    if (task === 'station') {
      place(g, d.robot, at)
      return false
    }
  }
  const r = d.robot
  if (r.docked && task !== 'work') return false
  const dt = Math.min(delta, 0.1)
  let moving = false
  // In lite mode nothing asks for frames, so it is simply back
  if (lite && task === 'home') Object.assign(r, dockedRobot(kind, at))
  else moving = driveRobot(r, level, at, task, dt, hurry ? 2.6 : 1, roomsToClean(v.main?.entity_id))
  d.now += dt
  const p = place(g, r, at)
  d.stripe.lay(p.x, p.z, r.driven, d.now, (kind === 'mower' ? 0.13 : 0.2) * (v.night ? 0.3 : 1))
  return moving
}

function place(g: THREE.Group, r: Robot, at: { x: number; z: number; rot: number }) {
  const dx = r.x - at.x
  const dz = r.z - at.z
  const c = Math.cos(at.rot)
  const s = Math.sin(at.rot)
  g.position.set(dx * c - dz * s, 0, dx * s + dz * c)
  g.rotation.y = r.yaw - at.rot
  return g.position
}

/** What the robot of this station does now: its stripe (drawn beside it) and the ref of its body */
function useRobot(kind: RobotKind, v: Visual, task: RobotTask, hurry: boolean, width: number) {
  const body = useRef<THREE.Group>(null)
  const editing = useLayout((s) => s.mode === 'edit')
  const lite = useView((s) => s.lite)
  const invalidate = useThree((s) => s.invalidate)
  const drive = useMemo<Drive>(() => ({ robot: null, now: 0, stripe: makeStripe(width, kind) }), [width, kind])
  const { x = 0, z = 0 } = v.at ?? {}
  const live = Boolean(v.at) && !editing
  useEffect(() => () => drive.stripe.dispose(), [drive])
  useEffect(() => {
    if (live) return () => dropRobot({ x, z })
  }, [live, x, z])
  useAmbient(live && task === 'work')
  useEffect(() => invalidate(), [task, live, invalidate])
  useFrame((state, delta) => {
    if (!body.current || !v.at) return
    if (step(drive, body.current, v, kind, live ? task : 'station', hurry, lite, delta) && task === 'home') state.invalidate()
  })
  const trail = live && <mesh geometry={drive.stripe.geo} material={drive.stripe.material} position-y={kind === 'mower' ? 0.012 : 0.0065} renderOrder={2} frustumCulled={false} raycast={noHit} userData={{ selectionAid: true }} />
  return { body, trail }
}

/* ---------- robot vacuum ---------- */

/** Robot vacuum (Item.body its color): round body with laser turret, bumper, side brush and a light, and a station that empties it. */
export function RobotVacuum({ v }: P) {
  const at = v.state
  const working = v.on && at !== 'returning'
  const task: RobotTask = working ? 'work' : ['paused', 'idle', 'error'].includes(at ?? '') ? 'hold' : 'home'
  const { body, trail } = useRobot('vacuum', v, task, at !== 'returning', 0.3)
  const color = bodyOf(v, '#f4f4f2')
  const dark = mat('#1d2024', { roughness: 0.42 })
  const shell = mat(color, { roughness: 0.28 })
  const live = v.bound && !v.unavailable
  const led = useLitMaterial('#c9cacc', live, at === 'error' ? C.alarm : v.on ? C.ok : '#cfe0ff', v.on || at === 'error' ? 1 : 0.35, 2.2)
  const base = useLitMaterial('#8b8f95', live, at === 'error' ? C.alarm : '#dfeaff', 0.5, 1.4)
  return (
    <group>
      {/* station: ramp, body with the dust bag, two water tanks under a lid */}
      <Box size={[0.34, 0.01, 0.34]} position={[0, 0.005, 0.03]} color="#1d2024" radius={0.004} shadow={false} />
      <Box size={[0.34, 0.3, 0.17]} position={[0, 0.27, -0.105]} material={shell} radius={0.03} />
      {[-1, 1].map((x) => (
        <Box key={x} size={[0.03, 0.16, 0.17]} position={[x * 0.155, 0.08, -0.105]} material={shell} radius={0.012} />
      ))}
      <Box size={[0.3, 0.16, 0.02]} position={[0, 0.08, -0.17]} material={dark} shadow={false} />
      <Box size={[0.332, 0.014, 0.162]} position={[0, 0.425, -0.105]} material={dark} radius={0.006} />
      <Box size={[0.05, 0.004, 0.003]} position={[0, 0.385, -0.0188]} material={base} shadow={false} />
      {trail}
      <group ref={body} position={[0, 0, 0.22]}>
        <Shade r={0.21} />
        <Cyl r={0.174} h={0.05} position={[0, 0.042, 0]} material={dark} segments={56} shadow={false} />
        <Vessel w={0.344} d={0.344} rings={[[0.004, 0.064], [0, 0.068], [0.001, 0.08], [0.006, 0.0855], [0.02, 0.088], [0.12, 0.0888]]} material={shell} shadow={false} />
        {/* bumper seam at the front */}
        <Box size={[0.012, 0.022, 0.004]} position={[0, 0.045, 0.1735]} material={led} radius={0.001} shadow={false} />
        <group position={[0, 0.0885, -0.045]}>
          <Cyl r={0.05} rTop={0.047} h={0.022} position={[0, 0.011, 0]} material={dark} segments={40} shadow={false} />
          <Spin speed={v.on ? 14 : 0} axis="y">
            <Box size={[0.02, 0.01, 0.003]} position={[0, 0.011, 0.0485]} color="#6b1f24" shadow={false} />
          </Spin>
          <Cyl r={0.049} rTop={0.047} h={0.006} position={[0, 0.025, 0]} material={shell} segments={40} shadow={false} />
        </group>
        <Box size={[0.062, 0.003, 0.014]} position={[0, 0.0895, 0.085]} material={led} radius={0.0014} shadow={false} />
        <group position={[0.118, 0.012, 0.105]}>
          <Spin speed={v.on ? 11 : 0} axis="y">
            {[0, 1, 2].map((i) => (
              <group key={i} rotation-y={(i * 2 * Math.PI) / 3}>
                <Box size={[0.078, 0.003, 0.006]} position={[0.039, 0, 0]} color="#8f9299" shadow={false} />
              </group>
            ))}
          </Spin>
        </group>
      </group>
    </group>
  )
}

/* ---------- robot lawn mower ---------- */

/** Robot lawn mower (Item.body its color): a low shell with a light bar, large wheels and a spinning blade disc, and its charging station. */
export function LawnMower({ v }: P) {
  const mowing = v.state === 'mowing' || (v.on && v.state !== 'returning')
  const task: RobotTask = mowing ? 'work' : v.state === 'paused' || v.state === 'error' ? 'hold' : 'home'
  const { body, trail } = useRobot('mower', v, task, v.state !== 'returning', 0.34)
  const live = v.bound && !v.unavailable
  const docked = task === 'home' && v.state !== 'returning'
  const dockLed = useLitMaterial('#5a5f70', live && docked, C.ok, 1, 2.4)
  const bar = useLitMaterial('#5a5f70', live && (mowing || v.state === 'returning' || v.state === 'error'), v.state === 'error' ? C.alarm : '#e9f3ff', 1, 2)
  const color = bodyOf(v, '#e9eaec')
  const shell = mat(color, { roughness: 0.34 })
  const dark = mat('#24282e', { roughness: 0.55 })
  return (
    <group>
      {/* station: plate with guides, post with its light */}
      <Box size={[0.54, 0.012, 0.5]} position={[0, 0.006, 0]} color="#2a2e34" radius={0.005} shadow={false} />
      <Box size={[0.2, 0.26, 0.06]} position={[0, 0.14, -0.215]} color="#2a2e34" radius={0.024} />
      <Box size={[0.19, 0.03, 0.12]} position={[0, 0.27, -0.18]} color={tint(color, 0.96)} radius={0.012} />
      <Box size={[0.07, 0.01, 0.008]} position={[0, 0.235, -0.182]} material={dockLed} shadow={false} />
      {trail}
      {/* body (local +z is the driving direction) */}
      <group ref={body} position={[0, 0, 0.03]} rotation-y={Math.PI}>
        <Shade r={0.3} />
        <Vessel w={0.4} d={0.56} n={3.2} rings={[[0.05, 0.045], [0.012, 0.06], [0, 0.085], [0.006, 0.12], [0.02, 0.135]]} material={dark} shadow={false} />
        <Vessel w={0.385} d={0.545} n={3.2} rings={[[0.012, 0.118], [0, 0.13], [0.004, 0.17], [0.022, 0.205], [0.055, 0.225], [0.1, 0.232], [0.17, 0.234]]} material={shell} shadow={false} />
        <Vessel w={0.2} d={0.26} n={3.2} rings={[[0.002, 0.226], [0, 0.232], [0.006, 0.241], [0.03, 0.2435]]} position={[0, 0, -0.05]} material={dark} shadow={false} />
        <Cyl r={0.026} h={0.014} position={[0, 0.248, -0.09]} color={C.alarm} segments={24} shadow={false} />
        <Box size={[0.2, 0.012, 0.01]} position={[0, 0.17, 0.268]} material={bar} radius={0.004} shadow={false} />
        {[-1, 1].map((x) => (
          <Cyl key={x} r={0.1} h={0.05} position={[x * 0.2, 0.1, -0.13]} rotation-z={Math.PI / 2} material={dark} segments={32} shadow={false} />
        ))}
        {[-1, 1].map((x) => (
          <Cyl key={x} r={0.052} h={0.054} position={[x * 0.2, 0.1, -0.13]} rotation-z={Math.PI / 2} material={shell} segments={24} shadow={false} />
        ))}
        {[-1, 1].map((x) => (
          <Ball key={x} r={0.04} position={[x * 0.12, 0.04, 0.2]} material={dark} detail={2} shadow={false} />
        ))}
        <group position={[0, 0.034, 0.02]}>
          <Spin speed={mowing ? 16 : 0} axis="y">
            <Cyl r={0.12} h={0.006} color={C.steel} segments={24} shadow={false} />
            {[0, 1, 2].map((i) => (
              <group key={i} rotation-y={(i * 2 * Math.PI) / 3}>
                <Box size={[0.045, 0.003, 0.014]} position={[0.125, -0.004, 0]} color={C.white} shadow={false} />
              </group>
            ))}
          </Spin>
        </group>
      </group>
    </group>
  )
}
