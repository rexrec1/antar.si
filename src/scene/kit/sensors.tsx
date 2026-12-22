import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { deviceClass, domainOf, num } from '@/ha/derive'
import { formatNumber } from '@/i18n'
import { bodyOf, entitiesOf, keep, MONO, noHit, planeG, TAU, textTexture, tint, torusG, useEase, useRecent, useScreenOf } from './common'
import { Glow, Ripple, useAmbient, useLitMaterial } from './effects'
import { C } from './palette'
import { Ball, Box, Cyl } from './primitives'
import type { Visual } from './visual'

/*
 * Small sensors and switches: motion and presence sensor, temperature sensor with its reading, smart buttons (button,
 * rotary dial, remote, cube). Local convention as in kit/smart.tsx: origin at the center of the footprint on the floor (or
 * on the surface), front at +z; wall items have their back at -z.
 */

type P = { v: Visual }

/* ---------- motion and presence ---------- */

/** What a radar presence sensor sees: a half circle on the floor in front of it with a beam going to and fro */
const radarClock = { value: 0 }
const radarMaterial = () =>
  new THREE.ShaderMaterial({
    uniforms: { uTime: radarClock, uColor: { value: new THREE.Color(C.cool) } },
    vertexShader: /* glsl */ `
      varying vec2 vP;
      void main() {
        vP = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vP;
      void main() {
        float r = length(vP);
        float a = atan(vP.x, vP.y);
        float edge = smoothstep(1.0, 0.82, r) * smoothstep(1.35, 1.1, abs(a));
        float beam = sin(uTime * 1.4) * 1.05;
        float sweep = exp(-pow((a - beam) / 0.16, 2.0));
        float rings = smoothstep(0.03, 0.0, abs(fract(r * 3.0 - uTime * 0.35) - 0.5) * 0.34);
        gl_FragColor = vec4(uColor, edge * (0.1 + 0.34 * sweep + 0.22 * rings * (1.0 - r)));
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  })

const advance = (dt: number) => {
  radarClock.value += Math.min(dt, 0.1)
}

function Radar({ on, y }: { on: boolean; y: number }) {
  const m = useMemo(() => radarMaterial(), [])
  useEffect(() => () => m.dispose(), [m])
  useAmbient(on)
  useFrame((_, dt) => {
    if (on) advance(dt)
  })
  if (!on) return null
  // The floor in front of the wall it hangs on
  return <mesh geometry={keep('radar', () => new THREE.CircleGeometry(1, 40, -0.2, Math.PI + 0.4))} material={m} position={[0, y, 0.05]} rotation={[-Math.PI / 2, 0, Math.PI]} scale={2.6} renderOrder={6} raycast={noHit} userData={{ selectionAid: true }} />
}

/**
 * Motion sensor high on the wall (2.25 m): ripples spread over the floor while it sees someone. 'mmwave' is a radar
 * presence sensor (it also notices people who sit still): a flat square whose beam sweeps over the floor.
 */
export function MotionSensor({ v }: P) {
  const radar = v.opts.variant === 'mmwave'
  const lens = useLitMaterial('#e4e6ea', v.on, C.cool, 0.7, 1.6)
  const dark = useLitMaterial('#26292e', v.on, C.cool, 0.6, 1.2)
  const floor = 0.03 - (v.at?.y ?? 0)
  if (radar)
    return (
      <group>
        <group position={[0, 2.25, -0.066]} rotation-x={0.18}>
          <Box size={[0.076, 0.076, 0.028]} color={C.white} radius={0.012} />
          <Cyl r={0.021} h={0.004} position={[0, 0, 0.0145]} rotation={[Math.PI / 2, 0, 0]} material={dark} segments={32} shadow={false} />
        </group>
        <Radar on={v.on} y={floor} />
      </group>
    )
  return (
    <group>
      <Box size={[0.062, 0.09, 0.035]} position={[0, 2.25, -0.065]} color={C.white} radius={0.014} />
      <Ball r={0.024} detail={3} position={[0, 2.238, -0.05]} scale={[1, 1.15, 0.8]} material={lens} shadow={false} />
      <Ripple active={v.on} color={C.cool} at={[0, floor, 1.1]} />
    </group>
  )
}

/* ---------- temperature ---------- */

/** Ring color of a room temperature in °C: cold blue, comfortable green, warm orange */
const comfort = (c: number) => (c < 17 ? C.cool : c < 25.5 ? C.ok : C.heat)

const thermoTexture = (temp: string, unit: string, humidity: string) =>
  textTexture(`thermo-${temp}-${unit}-${humidity}`, 192, 192, (g) => {
    g.fillStyle = '#eef0ec'
    g.fillRect(0, 0, 192, 192)
    g.fillStyle = '#1c2126'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    if (!temp) {
      g.fillRect(78, 93, 36, 6)
      return
    }
    g.font = `600 ${temp.length > 4 ? 54 : temp.length > 2 ? 64 : 82}px ${MONO}`
    g.fillText(temp, 96, humidity ? 80 : 92)
    g.font = `500 24px ${MONO}`
    g.fillText(unit, 96, humidity ? 36 : 146)
    if (humidity) {
      g.fillStyle = '#5b646c'
      g.font = `500 34px ${MONO}`
      g.fillText(humidity, 96, 138)
    }
  })

/** Round sensor on the wall (1.4 m) with a paper-like display: the bound temperature, below it the humidity; a thin ring tells cold, comfortable or warm */
export function TempSensor({ v }: P) {
  const all = entitiesOf(v)
  const live = v.bound && !v.unavailable
  const sensor = (dc: string) => all.find((e) => domainOf(e.entity_id) === 'sensor' && deviceClass(e) === dc)
  const main = sensor('temperature')
  const climate = all.find((e) => domainOf(e.entity_id) === 'climate')
  const hum = sensor('humidity')
  const temp = main ? num(main.state) : climate ? num(climate.attributes.current_temperature) : null
  const other = temp == null ? all.find((e) => domainOf(e.entity_id) === 'sensor' && num(e.state) != null) : undefined
  const unit = String((main ?? other)?.attributes.unit_of_measurement ?? (temp != null ? '°C' : ''))
  const value = temp ?? (other ? num(other.state) : null)
  const humidity = temp != null && hum ? num(hum.state) : null
  const face = useScreenOf(thermoTexture(live && value != null ? formatNumber(value, 1) : '', unit, live && humidity != null ? `${formatNumber(Math.round(humidity))}%` : ''))
  const celsius = temp == null ? null : unit.includes('F') ? ((temp - 32) * 5) / 9 : temp
  const ring = useLitMaterial('#d9dcd8', live && celsius != null, comfort(celsius ?? 20), 0.6, 1.4)
  return (
    <group position={[0, 1.4, 0]}>
      <Cyl r={0.045} h={0.014} position={[0, 0, -0.068]} rotation={[Math.PI / 2, 0, 0]} color={C.white} segments={40} />
      <mesh geometry={torusG(0.039, 0.0018, 40)} position={[0, 0, -0.0606]} material={ring} />
      <mesh geometry={keep('thermo-face', () => new THREE.CircleGeometry(0.036, 40))} position={[0, 0, -0.06]} material={face} />
    </group>
  )
}

/* ---------- buttons ---------- */

/** Counts how often a button was used while on screen (its event's time stamp changes): each use turns the dial or the cube on */
function useUses(v: Visual) {
  const event = entitiesOf(v).find((e) => domainOf(e.entity_id) === 'event' || domainOf(e.entity_id) === 'button')
  const stamp = event?.state ?? v.main?.last_changed ?? ''
  const [s, set] = useState({ stamp, n: 0 })
  if (s.stamp !== stamp) set({ stamp, n: s.n + 1 })
  const fresh = useRecent(stamp, 5000)
  return { uses: s.n, lit: v.on || fresh }
}

/**
 * Smart button on a table or shelf. 'button': round base, push cap, a soft light ring between them; 'dial': a rotary dial
 * with four keys; 'remote': a slim remote; 'cube': a cube that is turned over. Lit for a moment after it was used.
 */
export function SmartButton({ v }: P) {
  const { uses, lit } = useUses(v)
  const body = bodyOf(v, C.white)
  const led = useLitMaterial('#c9cdda', lit, '#cfe6ff', 1, 1.8)
  const turn = useRef<THREE.Group>(null)
  const type = v.opts.variant ?? 'button'
  useEase(uses, (k) => turn.current?.rotation.set(type === 'cube' ? k * (Math.PI / 2) : 0, type === 'dial' ? -k * 1.1 : 0, 0), 5)
  const glow = lit && v.night && <Glow position={[0, 0.03, 0]} color="#cfe6ff" opacity={0.35} size={0.11} />
  if (type === 'dial')
    return (
      <group>
        <Cyl r={0.04} rTop={0.039} h={0.012} position={[0, 0.006, 0]} color={body} segments={40} />
        <group ref={turn}>
          <Cyl r={0.0405} rTop={0.0385} h={0.009} position={[0, 0.0165, 0]} color={tint(body, 0.9)} segments={40} shadow={false} />
          <Box size={[0.003, 0.002, 0.008]} position={[0, 0.0215, -0.0345]} material={led} shadow={false} />
        </group>
        {[0, 1, 2, 3].map((i) => (
          <Cyl key={i} r={0.0075} h={0.003} position={[Math.cos(TAU * (i / 4 + 0.125)) * 0.015, 0.0222, Math.sin(TAU * (i / 4 + 0.125)) * 0.015]} color={C.offWhite} segments={16} shadow={false} />
        ))}
        <mesh position={[0, 0.013, 0]} rotation-x={Math.PI / 2} geometry={torusG(0.0398, 0.0014, 40)} material={led} />
        {glow}
      </group>
    )
  if (type === 'remote')
    return (
      <group>
        <Box size={[0.046, 0.013, 0.13]} position={[0, 0.0065, 0]} color={body} radius={0.006} />
        {[-0.042, -0.014, 0.014, 0.042].map((z, i) => (
          <Box key={z} size={[0.034, 0.003, 0.021]} position={[0, 0.0138, z]} color={i ? C.offWhite : tint(body, 0.92)} radius={0.0012} shadow={false} />
        ))}
        <mesh rotation-x={-Math.PI / 2} geometry={planeG(0.004, 0.004)} position={[0, 0.0157, -0.042]} material={led} />
        {glow}
      </group>
    )
  if (type === 'cube')
    return (
      <group position-y={0.0245}>
        <group ref={turn}>
          <Box size={[0.049, 0.049, 0.049]} color={body} radius={0.007} />
          {[0, 1, 2, 3].map((i) => (
            <mesh key={i} rotation-x={(i * Math.PI) / 2} geometry={keep('cube-face', () => new THREE.RingGeometry(0.0085, 0.0105, 28).translate(0, 0, 0.0249))} material={led} />
          ))}
        </group>
        {glow}
      </group>
    )
  return (
    <group>
      <Cyl r={0.028} rTop={0.026} h={0.013} position={[0, 0.0065, 0]} color={body} segments={32} />
      <Cyl r={0.021} rTop={0.02} h={0.006} position={[0, 0.016, 0]} color={C.offWhite} segments={32} shadow={false} />
      <mesh position={[0, 0.0132, 0]} rotation-x={Math.PI / 2} geometry={torusG(0.0235, 0.0016, 36)} material={led} />
      {glow}
    </group>
  )
}
