import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { deviceClass, domainOf, isActive, isRunning, num } from '@/ha/derive'
import type { HassEntity } from '@/ha/types'
import { formatNumber } from '@/i18n'
import { WALL_H } from '@/model/geometry'
import { AID, atWork, bodyOf, cools, discG, entitiesOf, measured, planeG, reading, TAU, tint, torusG, useBreath, useEase, useLine, useRecent, useTremble } from './common'
import { Airflow, Glow, Spin, useAmbient, useEased, useLitMaterial } from './effects'
import { C } from './palette'
import { Box, Cyl, lathe, mat, ring, Shape, tube } from './primitives'
import { pane } from './surface'
import { softRectTexture } from './textures'
import { contactOpen, type Visual } from './visual'

/*
 * The technical side of a house: heat pump, ventilation, heat storage, infrared panel, heating manifold, water and gas
 * meters, water treatment, pump, fuse box, irrigation. Local convention as in kit/smart.tsx: origin at the center of the
 * footprint on the floor, front at +z; wall items have their back at local z = -depth/2, ceiling items hang from WALL_H.
 */

type P = { v: Visual }

const DARK = '#23262a'
const METAL = mat('#c9ccd0', { metalness: 0.45, roughness: 0.32 })
const COPPER = mat('#c8875a', { metalness: 0.5, roughness: 0.35 })
const BRASS = mat('#c9a44c', { metalness: 0.5, roughness: 0.3 })

/** Fan of a unit: a dark bowl, wide curved blades, a hub (around z) */
export function UnitFan({ r, speed, blades = 5, z = 0 }: { r: number; speed: number; blades?: number; z?: number }) {
  return (
    <group position-z={z}>
      <Cyl r={r} h={0.012} rotation-x={Math.PI / 2} color="#17191c" segments={48} shadow={false} />
      <group position-z={0.03}>
        <Spin speed={speed}>
          {Array.from({ length: blades }, (_, i) => (
            <group key={i} rotation-z={(i * TAU) / blades}>
              <Box size={[r * 0.42, r * 0.78, 0.005]} position={[r * 0.08, r * 0.5, 0]} rotation={[0, 0.5, 0.16]} color="#767d86" radius={0.002} shadow={false} />
            </group>
          ))}
          <Cyl r={r * 0.2} rTop={r * 0.16} h={0.05} position-z={0.01} rotation-x={Math.PI / 2} color="#33373c" segments={24} shadow={false} />
        </Spin>
      </group>
    </group>
  )
}

/**
 * Air to water heat pump on the ground in front of the house: a dark box on rubber feet, its fan behind slim slats, a
 * line of light in the color of what it does (warm while it heats, blue while it cools). Item.variant 'single' or 'double'
 * (two fans). At work (power sensor, hvac_action or on) the fans turn, the unit hums and air streams out of the front.
 */
export function HeatPump({ v }: P) {
  const two = v.opts.variant === 'double'
  const H = two ? 1.36 : 0.86
  const body = bodyOf(v, '#3b4148')
  const on = atWork(v)
  const color = cools(v) ? C.cool : C.heat
  const led = useLitMaterial('#565b61', on, color, 1, 2)
  const shake = useTremble(on, 0.0008)
  const slat = mat(tint(body, 1.22), { roughness: 0.42, metalness: 0.15 })
  const n = Math.floor((H - 0.1) / 0.056)
  const fans = two ? [0.1 + H * 0.27, 0.1 + H * 0.73] : [0.1 + H / 2]
  return (
    <group>
      {[-0.4, 0.4].map((x) => (
        <Box key={x} size={[0.1, 0.1, 0.4]} position={[x, 0.05, 0]} color="#1c1e21" radius={0.02} />
      ))}
      <group ref={shake}>
        {/* shell around an open front, so the fan shows between the slats */}
        <Box size={[1.08, H, 0.2]} position={[0, 0.1 + H / 2, -0.09]} color={body} radius={0.02} />
        <Box size={[1.08, 0.035, 0.36]} position={[0, 0.1 + H - 0.0175, 0]} color={body} radius={0.012} />
        <Box size={[1.08, 0.035, 0.36]} position={[0, 0.1175, 0]} color={body} radius={0.012} />
        {[-1, 1].map((s) => (
          <Box key={s} size={[0.035, H - 0.03, 0.36]} position={[s * 0.5225, 0.1 + H / 2, 0]} color={body} radius={0.012} />
        ))}
        <Box size={[1.01, H - 0.07, 0.004]} position={[0, 0.1 + H / 2, 0.013]} color="#14161a" shadow={false} />
        {fans.map((y) => (
          <group key={y} position={[-0.17, y, 0.02]}>
            <Shape g={ring(0.325, 0.012, 56, 10)} position-z={0.03} color="#5b6168" shadow={false} />
            <UnitFan r={0.31} speed={on ? 11 : 0} />
          </group>
        ))}
        {Array.from({ length: n }, (_, i) => (
          <Box key={i} size={[1.01, 0.009, 0.018]} position={[0, 0.1 + 0.06 + i * ((H - 0.12) / Math.max(1, n - 1)), 0.162]} rotation-x={0.25} material={slat} shadow={false} />
        ))}
        <Box size={[0.012, H * 0.42, 0.006]} position={[0.42, 0.1 + H / 2, 0.178]} material={led} shadow={false} />
        {/* pipes into the house */}
        {[0.05, 0.16].map((y, i) => (
          <Cyl key={y} r={0.022} h={0.07} position={[0.4, 0.2 + y, -0.2]} rotation-x={Math.PI / 2} material={i ? COPPER : mat('#2c2f33')} segments={14} shadow={false} />
        ))}
      </group>
      {on && (
        <group position={[-0.17, 0, 0.12]} scale={[0.9, 0.55, 1]}>
          <Airflow active color={cools(v) ? '#ffd9b8' : '#cfe8ff'} y={(H * 0.55 + 0.35) / 0.55} />
        </group>
      )}
      {on && v.night && <Glow position={[0.42, 0.1 + H / 2, 0.24]} color={color} opacity={0.35} size={0.5} />}
    </group>
  )
}

const FLOW = Array.from({ length: 3 }, (_, i) => i / 3)
/** Bands of air running along a duct from y0 to y1 */
function DuctFlow({ x, z, y0, y1, color, speed }: { x: number; z: number; y0: number; y1: number; color: string; speed: number }) {
  const g = useRef<THREE.Group>(null)
  useAmbient(speed > 0)
  useFrame(({ clock }) => {
    g.current?.children.forEach((c, i) => {
      const k = (clock.elapsedTime * speed + FLOW[i]) % 1
      c.position.y = y0 + (y1 - y0) * k
      ;((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.sin(k * Math.PI) * 0.85
    })
  })
  return (
    <group ref={g} position={[x, 0, z]}>
      {FLOW.map((k) => (
        <mesh key={k} geometry={torusG(0.066, 0.006, 32)} rotation-x={Math.PI / 2} position-y={y0} {...AID}>
          <meshBasicMaterial color={color} transparent opacity={0} depthWrite={false} toneMapped={false} />
        </mesh>
      ))}
    </group>
  )
}

/**
 * Ventilation unit with heat recovery: a white box on the wall (1.0-1.72 m), four ducts up to the ceiling. While it runs,
 * bands of air travel in the ducts: fresh air blue in and warm out, used air warm in and blue out, faster with the fan's
 * percentage. Filter and front follow Item.body.
 */
export function Ventilation({ v }: P) {
  const body = bodyOf(v, '#f4f4f2')
  const on = atWork(v)
  const pct = num(entitiesOf(v).find((e) => domainOf(e.entity_id) === 'fan')?.attributes.percentage) ?? 50
  const speed = on ? 0.35 + pct / 110 : 0
  const led = useLitMaterial('#c4c7cc', on, C.ok, 1, 2)
  const y0 = 1.72
  const y1 = WALL_H - (v.at?.y ?? 0)
  const L = Math.max(0.02, y1 - y0)
  const ducts: [number, number, string, boolean][] = [
    [-0.2, -0.08, C.cool, false],
    [-0.07, 0.08, C.heat, true],
    [0.07, -0.08, C.heat, false],
    [0.2, 0.08, C.cool, true],
  ]
  return (
    <group>
      <Box size={[0.6, 0.72, 0.38]} position={[0, 1.36, -0.03]} color={body} radius={0.025} />
      <Box size={[0.56, 0.5, 0.012]} position={[0, 1.3, 0.164]} color={tint(body, 0.97)} radius={0.01} shadow={false} />
      <Box size={[0.17, 0.05, 0.006]} position={[-0.15, 1.63, 0.163]} color={C.screenOff} radius={0.006} shadow={false} />
      <Box size={[0.05, 0.008, 0.004]} position={[0.2, 1.63, 0.163]} material={led} shadow={false} />
      {ducts.map(([x, z, color, up]) => (
        <group key={x}>
          <Cyl r={0.062} h={L} position={[x, y0 + L / 2, z - 0.03]} material={METAL} segments={28} />
          <Cyl r={0.07} h={0.03} position={[x, y0 + 0.015, z - 0.03]} color="#2c2f33" segments={28} shadow={false} />
          {L > 0.2 && <DuctFlow x={x} z={z - 0.03} y0={up ? y0 + 0.05 : y1 - 0.03} y1={up ? y1 - 0.03 : y0 + 0.05} color={color} speed={speed} />}
        </group>
      ))}
    </group>
  )
}

/** Water temperature as a color: cold blue, warm amber, hot red */
const TEMPS: [number, THREE.Color][] = [
  [15, new THREE.Color('#2f7fe0')],
  [35, new THREE.Color('#7ec8d8')],
  [48, new THREE.Color('#f2b84b')],
  [65, new THREE.Color('#e2492f')],
]
export function heatColor(c: number, out: THREE.Color) {
  for (let i = 1; i < TEMPS.length; i++)
    if (c <= TEMPS[i][0]) return out.copy(TEMPS[i - 1][1]).lerp(TEMPS[i][1], Math.max(0, (c - TEMPS[i - 1][0]) / (TEMPS[i][0] - TEMPS[i - 1][0])))
  return out.copy(TEMPS[TEMPS.length - 1][1])
}

/**
 * Heat storage tank (hot water or heating buffer): an insulated cylinder with a window that shows its layers from cold
 * (blue) at the bottom to hot (red) on top, from the bound temperature sensors or the water heater's own temperature; the
 * top temperature on its display. While it is heated the coil light breathes.
 */
export function BufferTank({ v }: P) {
  const body = bodyOf(v, '#e6e7e9')
  const temps = entitiesOf(v)
    .map((e) => (domainOf(e.entity_id) === 'sensor' ? (deviceClass(e) === 'temperature' ? num(e.state) : null) : num(e.attributes.current_temperature)))
    .filter((x): x is number => x != null)
    .sort((a, b) => a - b)
  const top = temps.at(-1) ?? null
  const low = temps.length > 1 ? temps[0] : top == null ? null : top - 18
  const heating = !v.unavailable && atWork(v)
  const led = useLitMaterial('#8b8f95', heating, C.heat, 1, 2)
  const coil = useBreath(heating, 2.35, 3, 0.35)
  const display = useLine(top == null ? '' : `${formatNumber(top, 0)}°`, top == null ? null : '#e9eef2', 192, 96)
  const layers = useMemo(() => {
    const g = new THREE.PlaneGeometry(0.07, 1.1, 1, 16)
    const pos = g.getAttribute('position')
    const col = new Float32Array(pos.count * 3)
    const c = new THREE.Color()
    for (let i = 0; i < pos.count; i++) {
      // Warm water floats on cold water: the step between them is sharper than a straight blend
      const k = THREE.MathUtils.smoothstep(pos.getY(i) / 1.1 + 0.5, 0.1, 0.9)
      if (top == null || low == null) c.set('#5c6168')
      else heatColor(low + (top - low) * k, c)
      col.set([c.r, c.g, c.b], i * 3)
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    return g
  }, [top, low])
  useEffect(() => () => layers.dispose(), [layers])
  return (
    <group>
      {[0, 1, 2].map((i) => (
        <Cyl key={i} r={0.022} h={0.07} position={[Math.sin((i * TAU) / 3) * 0.22, 0.035, Math.cos((i * TAU) / 3) * 0.22]} color="#2c2f33" segments={14} />
      ))}
      <Shape g={lathe('buffer', [[0, 0.06], [0.26, 0.06], [0.3, 0.075], [0.312, 0.11], [0.312, 1.6], [0.3, 1.66], [0.24, 1.715], [0.12, 1.74], [0, 1.745]], 48)} color={body} />
      {[0.11, 1.6].map((y) => (
        <Shape key={y} g={ring(0.312, 0.006, 48, 8)} position-y={y} rotation-x={Math.PI / 2} color="#7f848b" shadow={false} />
      ))}
      <Box size={[0.1, 1.16, 0.02]} position={[-0.09, 0.86, 0.298]} rotation-y={-0.29} color="#2c2f33" radius={0.01} shadow={false} />
      <mesh geometry={layers} position={[-0.0935, 0.86, 0.3095]} rotation-y={-0.29}>
        <meshBasicMaterial vertexColors toneMapped={false} />
      </mesh>
      <Box size={[0.15, 0.09, 0.03]} position={[0.1, 1.28, 0.295]} rotation-y={0.32} color="#2c2f33" radius={0.01} shadow={false} />
      <mesh geometry={planeG(0.12, 0.06)} material={display} position={[0.105, 1.28, 0.3105]} rotation-y={0.32} />
      <mesh ref={coil} geometry={discG(0.012, 20)} material={led} position={[0.105, 1.18, 0.299]} rotation-y={0.32} />
      {/* connections: cold in at the bottom, hot out at the top, back into the wall */}
      {([[0.3, '#2f7fe0'], [1.45, '#e2492f']] as const).map(([y, c]) => (
        <group key={y}>
          <Cyl r={0.019} h={0.14} position={[0.2, y, -0.29]} rotation-x={Math.PI / 2} material={COPPER} segments={14} />
          <Cyl r={0.024} h={0.02} position={[0.2, y, -0.32]} rotation-x={Math.PI / 2} color={c} segments={14} shadow={false} />
        </group>
      ))}
      {top != null && v.night && <Glow position={[-0.1, 0.95, 0.36]} color={top > 45 ? C.heat : C.cool} opacity={0.22} size={0.8} />}
    </group>
  )
}

/**
 * Infrared heating panel on the wall (1.0-1.6 m; width Item.len): a slim glass sheet. While it heats a warm glow swells
 * across it.
 */
export function InfraredPanel({ v }: P) {
  const L = v.opts.len ?? 1.2
  const on = atWork(v)
  const body = bodyOf(v, '#f4f4f2')
  const glow = useRef<THREE.MeshBasicMaterial>(null)
  useAmbient(on, true)
  useFrame(({ clock }) => {
    if (glow.current) glow.current.opacity = (v.night ? 0.62 : 0.5) + 0.14 * Math.sin(clock.elapsedTime * 1.1)
  })
  return (
    <group position={[0, 1.3, 0]}>
      <Box size={[L - 0.12, 0.44, 0.014]} position-z={-0.012} color="#8b8f95" shadow={false} />
      <Box size={[L, 0.6, 0.014]} position-z={0.008} material={mat(body, { roughness: 0.1 })} radius={0.005} />
      {on && (
        <mesh position-z={0.0165} scale={[L * 1.12, 0.7, 1]} geometry={planeG(1, 1)} renderOrder={9} {...AID}>
          <meshBasicMaterial ref={glow} map={softRectTexture()} color="#ff7a33" transparent opacity={0.5} depthWrite={false} toneMapped={false} />
        </mesh>
      )}
      {on && v.night && <Glow position={[0, 0, 0.12]} color="#ff8a4a" opacity={0.4} size={1.6} />}
    </group>
  )
}

const LOOPS = 6
/** What a zone valve, thermostat or pump of a heating circuit says: open, heating, on */
const zoneOpen = (e: HassEntity) => (typeof e.attributes.hvac_action === 'string' ? e.attributes.hvac_action === 'heating' : isRunning(e))

/**
 * Heating manifold in its wall box (0.3-0.9 m): red supply and blue return bar, a pipe per room, a small actuator on each.
 * Every bound entity (thermostat, valve, switch) is one circuit in binding order; its actuator light and its pipe glow
 * while it heats. The pump turns while any circuit is open.
 */
export function Manifold({ v }: P) {
  const zones = entitiesOf(v).filter((e) => ['climate', 'switch', 'valve', 'binary_sensor', 'input_boolean'].includes(domainOf(e.entity_id)))
  const open = Array.from({ length: LOOPS }, (_, i) => (zones[i] ? zoneOpen(zones[i]) : false))
  const any = open.some(Boolean)
  const lit = useLitMaterial('#8b8f95', any, C.heat, 1, 2)
  const pump = useLitMaterial('#8b8f95', any, C.ok, 1, 2)
  const hot = mat('#d8583f', { emissive: '#ff6a3a', emissiveIntensity: 0.55 })
  const cold = mat('#e9ebee')
  return (
    <group position={[0, 0.6, 0]}>
      <Box size={[0.7, 0.6, 0.02]} position-z={-0.05} color="#dfe1e4" shadow={false} />
      {([[0, 0.29, 0.7, 0.02], [0, -0.29, 0.7, 0.02], [-0.34, 0, 0.02, 0.6], [0.34, 0, 0.02, 0.6]] as const).map(([x, y, w, h]) => (
        <Box key={`${x},${y}`} size={[w, h, 0.12]} position={[x, y, 0]} color={C.white} />
      ))}
      {([[0.14, '#c94f3f'], [-0.02, '#4a7fc0']] as const).map(([y, c]) => (
        <group key={y}>
          <Cyl r={0.017} h={0.56} position={[0.02, y, 0]} rotation-z={Math.PI / 2} material={BRASS} segments={18} />
          <Cyl r={0.021} h={0.03} position={[0.29, y, 0]} rotation-z={Math.PI / 2} color={c} segments={18} shadow={false} />
        </group>
      ))}
      <Cyl r={0.045} h={0.06} position={[-0.27, 0.06, 0.015]} rotation-x={Math.PI / 2} color="#2f6b4a" segments={24} />
      <mesh geometry={discG(0.01, 16)} material={pump} position={[-0.27, 0.06, 0.0465]} />
      {open.map((on, i) => {
        const x = -0.17 + i * 0.082
        return (
          <group key={i} position-x={x}>
            <Cyl r={0.013} h={0.05} position={[0, 0.045, 0]} color={C.white} segments={16} shadow={false} />
            <Cyl r={0.015} h={0.012} position={[0, 0.075, 0]} material={on ? lit : mat('#b9bcc1')} segments={16} shadow={false} />
            <Cyl r={0.007} h={0.42} position={[0.012, -0.07, 0.022]} material={on ? hot : cold} segments={10} shadow={false} />
            <Cyl r={0.007} h={0.26} position={[-0.012, -0.15, 0.01]} material={cold} segments={10} shadow={false} />
          </group>
        )
      })}
      <Box size={[0.66, 0.56, 0.004]} position-z={0.056} material={pane('#dfe8ee', 0.1)} shadow={false} />
    </group>
  )
}

/**
 * Water or gas meter (Item.variant 'water', 'gas', 'heat') in its pipe on the wall, 0.45-0.75 m: the bound reading on its
 * counter, a little wheel that turns while something flows (a flow or power sensor above zero, or a reading that has just
 * changed).
 */
export function FlowMeter({ v }: P) {
  const kind = v.opts.variant === 'gas' || v.opts.variant === 'heat' ? v.opts.variant : 'water'
  const flow = reading(v, 'volume_flow_rate', 'power')
  const total = measured(v, 'm³') ?? measured(v, 'L') ?? measured(v, 'kWh') ?? (v.domain === 'sensor' ? num(v.state) : null)
  const fresh = useRecent(v.main?.last_changed, 20_000)
  const flowing = v.bound && !v.unavailable && (flow != null ? flow > 0 : v.domain === 'binary_sensor' ? v.on : fresh)
  const digits = useLine(total == null ? '' : formatNumber(total, total < 1000 ? 2 : 0), total == null ? null : '#f2f4f5', 256, 72, '#17191c')
  const accent = kind === 'gas' ? '#d9a93a' : kind === 'heat' ? '#d4604a' : '#3b82c4'
  const body = bodyOf(v, kind === 'gas' ? '#c9ccd0' : '#e9ebee')
  const y = 0.6
  return (
    <group>
      <Cyl r={0.014} h={0.3} position={[0, y, -0.03]} rotation-z={Math.PI / 2} material={kind === 'gas' ? mat('#d9b83f', { roughness: 0.45 }) : COPPER} segments={16} />
      {[-0.1, 0.1].map((x) => (
        <Cyl key={x} r={0.021} h={0.028} position={[x, y, -0.03]} rotation-z={Math.PI / 2} material={BRASS} segments={6} shadow={false} />
      ))}
      {kind === 'gas' ? (
        <Box size={[0.17, 0.22, 0.13]} position={[0, y + 0.01, 0.005]} color={body} radius={0.02} />
      ) : (
        <>
          <Cyl r={0.055} rTop={0.052} h={0.07} position={[0, y, 0.015]} rotation-x={Math.PI / 2} material={BRASS} segments={36} />
          <Cyl r={0.054} h={0.014} position={[0, y, 0.055]} rotation-x={Math.PI / 2} color={accent} segments={36} shadow={false} />
          <Cyl r={0.047} h={0.004} position={[0, y, 0.0625]} rotation-x={Math.PI / 2} color={body} segments={36} shadow={false} />
        </>
      )}
      <mesh geometry={planeG(0.074, 0.021)} material={digits} position={[0, y + 0.018, kind === 'gas' ? 0.0712 : 0.0652]} />
      <group position={[0, y - 0.018, kind === 'gas' ? 0.0715 : 0.0655]}>
        <Spin speed={flowing ? -4.5 : 0}>
          {[0, 1, 2].map((i) => (
            <Box key={i} size={[0.022, 0.0035, 0.0015]} rotation-z={(i * Math.PI) / 3} color="#c8323c" shadow={false} />
          ))}
        </Spin>
      </group>
      {kind === 'gas' && <Box size={[0.17, 0.012, 0.002]} position={[0, y - 0.06, 0.0712]} color={accent} shadow={false} />}
    </group>
  )
}

/** Water softener: a slim cabinet, its salt level as a bar of light (a bound sensor in %), low salt amber; water runs in a line of light while it regenerates. */
export function WaterSoftener({ v }: P) {
  const body = bodyOf(v, '#f4f4f2')
  const salt = measured(v, '%')
  const live = v.bound && !v.unavailable
  const level = Math.min(1, Math.max(0.04, (salt ?? 100) / 100))
  const low = salt != null && salt < 20
  const bar = useLitMaterial('#c4c7cc', live, low ? C.warn : C.cool, 1, 1.4)
  const running = live && atWork(v)
  const ref = useBreath(running, 1.75, 3, 0.3)
  return (
    <group>
      <Box size={[0.3, 1.06, 0.48]} position={[0, 0.53, 0]} color={body} radius={0.035} />
      <Box size={[0.302, 0.05, 0.482]} position={[0, 0.86, 0]} color={DARK} shadow={false} />
      <Box size={[0.16, 0.055, 0.006]} position={[0, 0.96, 0.2415]} color={C.screenOff} radius={0.006} shadow={false} />
      <Box size={[0.018, 0.5, 0.004]} position={[0, 0.46, 0.2405]} color="#d3d6da" shadow={false} />
      <mesh ref={ref} geometry={planeG(0.014, 1)} material={bar} position={[0, 0.21 + level * 0.25, 0.2435]} scale={[1, 0.5 * level, 1]} />
      {live && v.night && <Glow position={[0, 0.3 + level * 0.2, 0.28]} color={low ? C.warn : C.cool} opacity={0.25} size={0.5} />}
    </group>
  )
}

/** Needle of a round gauge: k 0..1 over three quarters of a turn */
function Gauge({ position, r, k }: { position: [number, number, number]; r: number; k: number }) {
  const needle = useRef<THREE.Group>(null)
  useEase(-Math.PI * 1.5 * (Math.min(1, Math.max(0, k)) - 0.5), (a) => void (needle.current && (needle.current.rotation.z = a)), 3)
  return (
    <group position={position}>
      <Cyl r={r} h={0.018} rotation-x={Math.PI / 2} material={METAL} segments={32} shadow={false} />
      <mesh geometry={discG(r * 0.86)} material={mat(C.white)} position-z={0.0095} />
      <group ref={needle} position-z={0.0105}>
        <Box size={[r * 0.1, r * 0.72, 0.001]} position-y={r * 0.26} color="#c8323c" shadow={false} />
      </group>
    </group>
  )
}

/**
 * Water pump with its pressure tank (well, rain water, booster): the motor's fan turns and the unit trembles while it runs,
 * the gauge shows the bound pressure (up to 6 bar).
 */
export function WaterPump({ v }: P) {
  const on = !v.unavailable && atWork(v)
  const bar = reading(v, 'pressure')
  const body = bodyOf(v, '#2f5f94')
  const shake = useTremble(on, 0.0012)
  const led = useLitMaterial('#8b8f95', v.bound && !v.unavailable, on ? C.ok : '#cfe0ff', on ? 1 : 0.3, 2)
  return (
    <group ref={shake}>
      {[-0.15, 0.15].map((x) => (
        <Box key={x} size={[0.04, 0.12, 0.26]} position={[x, 0.06, 0]} color="#2c2f33" />
      ))}
      <Shape g={lathe('pressure-tank', [[0, -0.27], [0.08, -0.262], [0.14, -0.235], [0.165, -0.19], [0.17, -0.15], [0.17, 0.15], [0.165, 0.19], [0.14, 0.235], [0.08, 0.262], [0, 0.27]], 40)} position={[0, 0.28, 0]} rotation-z={Math.PI / 2} color={body} />
      <Box size={[0.34, 0.02, 0.14]} position={[0, 0.455, 0]} color="#2c2f33" />
      <Cyl r={0.075} h={0.2} position={[0.08, 0.545, 0]} rotation-z={Math.PI / 2} color="#3c4046" segments={28} />
      {Array.from({ length: 7 }, (_, i) => (
        <Cyl key={i} r={0.083} h={0.006} position={[0.005 + i * 0.024, 0.545, 0]} rotation-z={Math.PI / 2} color="#4b5056" segments={28} shadow={false} />
      ))}
      <group position={[0.186, 0.545, 0]} rotation-y={Math.PI / 2}>
        <UnitFan r={0.066} speed={on ? 16 : 0} blades={6} />
      </group>
      <Shape g={lathe('pump-head', [[0, -0.05], [0.07, -0.05], [0.088, -0.03], [0.09, 0.02], [0.07, 0.05], [0, 0.055]], 32)} position={[-0.07, 0.545, 0]} rotation-z={Math.PI / 2} material={METAL} />
      <Cyl r={0.02} h={0.12} position={[-0.075, 0.68, 0]} material={BRASS} segments={16} />
      <Gauge position={[-0.075, 0.64, 0.05]} r={0.034} k={bar == null ? (on ? 0.5 : 0.2) : bar / 6} />
      <Box size={[0.03, 0.006, 0.003]} position={[0.08, 0.628, 0.02]} rotation-x={-0.25} material={led} shadow={false} />
    </group>
  )
}

const ROWS = 3
const PER_ROW = 10
/**
 * Fuse box on the wall (1.15-1.85 m): three rows of breakers behind a smoked glass door. Every bound switch is a breaker in
 * binding order (up and lit while on, down when off); the bar on top shows the bound power (full at 10 kW). A door contact
 * opens the door.
 */
export function FuseBox({ v }: P) {
  const body = bodyOf(v, '#f4f4f2')
  const switches = entitiesOf(v).filter((e) => ['switch', 'input_boolean', 'light'].includes(domainOf(e.entity_id)))
  const power = reading(v, 'power')
  const watts = power == null ? null : power * (entitiesOf(v).some((e) => deviceClass(e) === 'power' && e.attributes.unit_of_measurement === 'kW') ? 1000 : 1)
  const door = useEased(contactOpen(v) ? -1.95 : 0, 4)
  const on = useLitMaterial('#8b8f95', true, C.ok, 0.8, 1.6)
  const off = useLitMaterial('#8b8f95', true, C.alarm, 0.8, 1.4)
  const load = Math.min(1, Math.max(0, (watts ?? 0) / 10_000))
  const bar = useLitMaterial('#3a3e44', watts != null, load > 0.75 ? C.alarm : load > 0.45 ? C.warn : C.ok, 0.9, 1.5)
  return (
    <group position={[0, 1.5, 0]}>
      <Box size={[0.5, 0.7, 0.09]} position-z={-0.01} color={body} radius={0.012} />
      <Box size={[0.44, 0.62, 0.004]} position-z={0.035} color="#e3e5e8" shadow={false} />
      <Box size={[0.4, 0.014, 0.003]} position={[0, 0.275, 0.038]} color="#2c2f33" shadow={false} />
      {watts != null && load > 0.005 && <Box size={[0.4 * load, 0.01, 0.003]} position={[-0.2 + 0.2 * load, 0.275, 0.04]} material={bar} shadow={false} />}
      {Array.from({ length: ROWS }, (_, r) => (
        <group key={r} position-y={0.17 - r * 0.18}>
          <Box size={[0.42, 0.1, 0.006]} position-z={0.038} color={C.white} shadow={false} />
          {Array.from({ length: PER_ROW }, (_, i) => {
            const e = switches[r * PER_ROW + i]
            const up = !e || isActive(e)
            const x = -0.18 + i * 0.04
            return (
              <group key={i} position-x={x}>
                <Box size={[0.0025, 0.1, 0.002]} position={[0.02, 0, 0.0415]} color="#cfd2d6" shadow={false} />
                <Box size={[0.016, 0.022, 0.014]} position={[0, up ? 0.011 : -0.011, 0.046]} color={e ? DARK : '#7f848b'} shadow={false} />
                {e && <Box size={[0.012, 0.006, 0.002]} position={[0, -0.036, 0.042]} material={up ? on : off} shadow={false} />}
              </group>
            )
          })}
        </group>
      ))}
      <group ref={door} position={[-0.235, 0, 0.055]}>
        <Box size={[0.47, 0.67, 0.006]} position-x={0.235} material={pane('#4a5058', 0.34)} shadow={false} />
        <Box size={[0.012, 0.08, 0.012]} position={[0.45, 0, 0.006]} color={DARK} shadow={false} />
      </group>
    </group>
  )
}

/**
 * Air conditioner in the ceiling (cassette, 0.86 m): four flaps open while it runs and air streams out on every side in the
 * color of its mode.
 */
export function CeilingAc({ v }: P) {
  const on = atWork(v)
  const color = cools(v) ? C.cool : v.state === 'heat' || v.attrs.hvac_action === 'heating' ? C.heat : '#d7e6ee'
  const body = bodyOf(v, C.white)
  const led = useLitMaterial('#c4c7cc', on, color, 1, 2.2)
  const flaps = useRef<THREE.Group>(null)
  useEase(on ? 0.75 : 0, (a) => flaps.current?.children.forEach((c) => (c.children[0].rotation.x = a)), 3)
  const y = WALL_H - 0.02
  return (
    <group position-y={y}>
      <Box size={[0.86, 0.03, 0.86]} color={body} radius={0.012} />
      <Box size={[0.46, 0.006, 0.46]} position-y={-0.017} color={tint(body, 0.93)} shadow={false} />
      {Array.from({ length: 11 }, (_, i) => (
        <Box key={i} size={[0.44, 0.003, 0.008]} position={[0, -0.0205, -0.2 + i * 0.04]} color="#b9bcc1" shadow={false} />
      ))}
      <group ref={flaps}>
        {[0, 1, 2, 3].map((i) => (
          <group key={i} rotation-y={(i * Math.PI) / 2}>
            <group position={[0, -0.016, 0.36]}>
              <Box size={[0.52, 0.005, 0.075]} position-z={-0.0375} color={tint(body, 0.97)} shadow={false} />
            </group>
          </group>
        ))}
      </group>
      <Box size={[0.05, 0.003, 0.006]} position={[0.36, -0.017, 0.4]} material={led} shadow={false} />
      {on &&
        [0, 1, 2, 3].map((i) => (
          <group key={i} rotation-y={(i * Math.PI) / 2} position-y={-0.02}>
            <group position-z={0.22} scale={[0.72, 0.8, 0.8]}>
              <Airflow active color={color} y={0} />
            </group>
          </group>
        ))}
    </group>
  )
}

/** Wi-Fi access point on the ceiling: a flat disc with a ring of light, blue while it is online, breathing while devices connect. */
export function AccessPoint({ v }: P) {
  const live = !v.bound || (!v.unavailable && v.state !== 'not_home' && v.state !== 'off')
  const led = useLitMaterial('#c4c7cc', live, v.domain === 'update' && v.on ? C.warn : '#4f9dff', 1, 1.8)
  const ref = useBreath(live && v.bound, 2.15, 1.4, 0.55)
  return (
    <group position-y={WALL_H - 0.018}>
      <Shape g={lathe('access-point', [[0, -0.016], [0.07, -0.0155], [0.092, -0.008], [0.1, 0.004], [0.098, 0.016], [0, 0.017]], 48)} color={bodyOf(v, C.white)} />
      <mesh ref={ref} geometry={torusG(0.047, 0.0022, 48)} material={led} position-y={-0.016} rotation-x={Math.PI / 2} />
      {live && v.night && <Glow position={[0, -0.05, 0]} color="#4f9dff" opacity={0.3} size={0.3} />}
    </group>
  )
}

/**
 * Irrigation controller on the wall (1.15-1.45 m): every bound valve or switch is a zone in binding order with its own
 * light; a drop falls on the display while any of them waters.
 */
export function IrrigationController({ v }: P) {
  const zones = entitiesOf(v).filter((e) => ['valve', 'switch', 'input_boolean', 'binary_sensor'].includes(domainOf(e.entity_id)))
  const watering = zones.findIndex((e) => isActive(e))
  const led = useLitMaterial('#8b8f95', true, C.cool, 1, 2)
  const display = useLine(!v.bound ? '' : watering >= 0 ? `Z${watering + 1}` : 'OK', !v.bound || v.unavailable ? null : watering >= 0 ? '#7cc7ff' : '#9fe0b4', 160, 80)
  const drop = useRef<THREE.Mesh>(null)
  useAmbient(watering >= 0)
  useFrame(({ clock }) => {
    if (drop.current) drop.current.position.y = 0.02 - 0.05 * ((clock.elapsedTime * 1.3) % 1)
  })
  return (
    <group position={[0, 1.3, 0]}>
      <Box size={[0.22, 0.28, 0.075]} position-z={-0.01} color={bodyOf(v, '#f4f4f2')} radius={0.02} />
      <Box size={[0.18, 0.11, 0.006]} position={[0, 0.05, 0.029]} color={DARK} radius={0.008} shadow={false} />
      <mesh geometry={planeG(0.1, 0.05)} material={display} position={[-0.025, 0.05, 0.0325]} />
      {watering >= 0 && (
        <mesh ref={drop} geometry={discG(0.006, 14)} position={[0.055, 0.02, 0.0325]} scale={[0.8, 1.2, 1]}>
          <meshBasicMaterial color={C.cool} toneMapped={false} />
        </mesh>
      )}
      {Array.from({ length: 6 }, (_, i) => (
        <Cyl key={i} r={0.007} h={0.004} position={[-0.065 + i * 0.026, -0.05, 0.029]} rotation-x={Math.PI / 2} material={zones[i] && isActive(zones[i]) ? led : mat('#b9bcc1')} segments={16} shadow={false} />
      ))}
      {[-0.05, 0, 0.05].map((x) => (
        <Shape key={x} g={tube('irrigation-cable', [[0, 0, 0], [0, -0.05, 0.004], [0, -0.1, -0.002]], 0.005, 10, 8)} position={[x, -0.135, -0.012]} color="#2c2f33" shadow={false} />
      ))}
    </group>
  )
}

/** Hood over a cooking island, hanging from the ceiling: its light shines on the hob (roomLights.ts), while the fan runs steam is drawn up into it. */
export function RangeHood({ v }: P) {
  const all = entitiesOf(v)
  const light = all.find((e) => domainOf(e.entity_id) === 'light')
  const fan = all.find((e) => ['fan', 'switch'].includes(domainOf(e.entity_id)))
  const lit = light ? isActive(light) : v.on
  const runs = fan ? isActive(fan) : v.on
  const body = bodyOf(v, '#26282c')
  const lamp = useLitMaterial('#d8d4cb', lit, '#fff1d8', 1, 1.8)
  const led = useLitMaterial('#565b61', runs, C.cool, 1, 2)
  const steam = useRef<THREE.Group>(null)
  useAmbient(runs)
  useFrame(({ clock }) => {
    steam.current?.children.forEach((c, i) => {
      const k = (clock.elapsedTime * 0.7 + i / 6) % 1
      const w = 1 - k * 0.75
      c.position.set(Math.sin(i * 2.4) * 0.26 * w, 1.05 + k * 0.62, Math.cos(i * 2.4) * 0.13 * w)
      c.scale.setScalar(0.12 + 0.16 * w)
      ;((c as THREE.Sprite).material as THREE.SpriteMaterial).opacity = Math.sin(k * Math.PI) * 0.3
    })
  })
  const y = 1.72
  return (
    <group>
      <Box size={[0.9, 0.055, 0.5]} position={[0, y, 0]} color={body} radius={0.014} />
      <Box size={[0.26, WALL_H - y - 0.027, 0.26]} position={[0, (WALL_H + y + 0.027) / 2, 0]} color={body} radius={0.008} />
      <Box size={[0.6, 0.006, 0.26]} position={[0, y - 0.029, 0]} color="#9a9ea4" shadow={false} />
      {[-0.36, 0.36].map((x) => (
        <Box key={x} size={[0.05, 0.006, 0.3]} position={[x, y - 0.03, 0]} material={lamp} shadow={false} />
      ))}
      <Box size={[0.08, 0.005, 0.003]} position={[0, y, 0.2515]} material={led} shadow={false} />
      {runs && (
        <group ref={steam}>
          {Array.from({ length: 6 }, (_, i) => (
            <sprite key={i} renderOrder={8} {...AID}>
              <spriteMaterial map={softRectTexture()} color="#ffffff" transparent opacity={0} depthWrite={false} />
            </sprite>
          ))}
        </group>
      )}
    </group>
  )
}
