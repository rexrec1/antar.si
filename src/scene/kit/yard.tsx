import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { deviceClass, domainOf, num } from '@/ha/derive'
import { isWarm } from '@/model/seasons'
import { AID, atWork, bodyOf, entitiesOf, keep, planeG, reading, TAU, tint, useBreath, useEase } from './common'
import { basinPlane, useBasin } from './basin'
import { Mist, Spin, useAmbient, useLitMaterial } from './effects'
import { Fire } from './fire'
import { usePhase } from './garden'
import { DEEPER, deeper } from './layers'
import { C } from './palette'
import { Ball, Box, Cyl, lathe, mat, ring, rng, Shape, shape, tube } from './primitives'
import { pane } from './surface'
import type { Visual } from './visual'

/*
 * Around the house: wind turbine, pizza oven, bee hives, well, flagpole, satellite dish, basketball hoop, snowman, and more
 * vehicles (tractor, motorhome and caravan, electric scooter). Local convention as in kit/outdoor.tsx: origin at the center
 * of the base on the ground, front at +z.
 */

type P = { v: Visual }
type V3 = [number, number, number]

const METAL = mat('#c9ccd0', { metalness: 0.45, roughness: 0.32 })
const TIRE = mat('#1d1f22', { roughness: 0.9 })

/** Extruded outline: points (x, y), depth along z from z0; built once per key */
function slab(key: string, pts: [number, number][], depth: number, z0: number, bevel = 0.02) {
  return shape(key, () => {
    const s = new THREE.Shape()
    pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)))
    s.closePath()
    const g = new THREE.ExtrudeGeometry(s, { depth: depth - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 })
    g.translate(0, 0, z0 + bevel)
    return g
  })
}

/* ---------- power from the wind ---------- */

/** Rotor blade: a slim twisted wing from the hub (y 0) to its tip, built once */
function bladeG() {
  return shape('turbine-blade', () => {
    const g = new THREE.BoxGeometry(0.17, 1.25, 0.03, 1, 10, 1)
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const k = p.getY(i) / 1.25 + 0.5
      const w = k < 0.12 ? 0.4 + k * 5 : 1 - (k - 0.12) * 0.82
      const x = p.getX(i) * w + 0.03
      const z = p.getZ(i) * (1 - k * 0.7)
      const a = 0.42 - k * 0.36
      p.setXYZ(i, x * Math.cos(a) - z * Math.sin(a), k * 1.25, x * Math.sin(a) + z * Math.cos(a))
    }
    g.computeVertexNormals()
    return g
  })
}

/**
 * Small wind turbine (5.2 m): turns into the wind (wind_bearing) and spins with the power it makes, the wind speed, or
 * gently when nothing says how fast. It stands still at zero.
 */
export function WindTurbine({ v }: P) {
  const watts = reading(v, 'power')
  const wind = reading(v, 'wind_speed') ?? num(v.attrs.wind_speed)
  const speed = v.unavailable ? 0 : watts != null ? (watts > 0 ? 2 + Math.min(9, Math.sqrt(watts) / 6) : 0) : wind != null ? Math.min(11, wind * 0.42) : v.bound && !v.on ? 0 : 2.2
  const bearing = num(v.attrs.wind_bearing)
  const head = useRef<THREE.Group>(null)
  useEase(bearing == null ? 0 : -(bearing * Math.PI) / 180 - (v.at?.rot ?? 0), (a) => void (head.current && (head.current.rotation.y = a)), 1.2)
  const body = mat(bodyOf(v, '#f0f1f2'), { roughness: 0.35 })
  return (
    <group>
      <Cyl r={0.3} h={0.06} position-y={0.03} color="#b9bcc1" segments={36} />
      <Cyl r={0.105} rTop={0.055} h={4.9} position-y={2.5} material={body} segments={28} />
      <group ref={head} position-y={5.02}>
        <Shape g={lathe('nacelle', [[0, -0.42], [0.05, -0.4], [0.09, -0.3], [0.13, -0.05], [0.135, 0.12], [0.11, 0.24], [0, 0.26]], 28)} rotation-x={Math.PI / 2} material={body} />
        <Box size={[0.012, 0.3, 0.26]} position={[0, 0.12, -0.5]} material={body} radius={0.005} />
        <group position-z={0.3}>
          <Spin speed={speed}>
            <Shape g={lathe('turbine-hub', [[0, -0.05], [0.085, -0.045], [0.09, 0], [0.07, 0.07], [0.03, 0.12], [0, 0.13]], 28)} rotation-x={Math.PI / 2} material={body} />
            {[0, 1, 2].map((i) => (
              <group key={i} rotation-z={(i * TAU) / 3}>
                <Shape g={bladeG()} position-y={0.05} material={body} />
              </group>
            ))}
          </Spin>
        </group>
      </group>
    </group>
  )
}

/* ---------- oven, hives, well ---------- */

/** Profile of the oven's dome: straight at the foot, then round */
const DOME: [number, number][] = [[0.46, 0], ...Array.from({ length: 15 }, (_, i): [number, number] => [0.46 * Math.cos((i / 14) * (Math.PI / 2)), 0.1 + 0.375 * Math.sin((i / 14) * (Math.PI / 2))])]

/** Wood fired pizza oven: a plastered dome on a stone base with logs below; while it is on, fire glows in its mouth and smoke rises from the chimney. */
export function PizzaOven({ v }: P) {
  const on = !v.unavailable && atWork(v)
  const dome = mat(bodyOf(v, '#e6ded0'), { finish: 'wall', roughness: 0.95 })
  const stone = mat('#9a958c', { finish: 'stone', roughness: 0.95 })
  const heat = useLitMaterial('#1a1513', on, '#ff6a2a', 0.7, 1.4)
  return (
    <group>
      {[-0.42, 0.42].map((x) => (
        <Box key={x} size={[0.16, 0.78, 0.9]} position={[x, 0.39, 0]} material={stone} />
      ))}
      <Box size={[0.7, 0.78, 0.08]} position={[0, 0.39, -0.41]} material={stone} />
      <Box size={[1.06, 0.09, 1.0]} position={[0, 0.825, 0]} color="#77736c" radius={0.012} />
      {[0, 1, 2].flatMap((r) => Array.from({ length: 5 - r }, (_, i) => <Cyl key={`${r}${i}`} r={0.055} h={0.6} position={[(i - (4 - r) / 2) * 0.125, 0.06 + r * 0.1, 0.05]} rotation-x={Math.PI / 2} color={(r + i) % 2 ? '#8a6040' : '#9b7350'} segments={12} />))}
      <Shape g={lathe('oven-dome', DOME, 48)} position={[0, 0.87, -0.03]} material={dome} />
      {/* mouth: an arch in front of the dome, dark inside */}
      <Box size={[0.4, 0.25, 0.16]} position={[0, 0.99, 0.4]} material={dome} radius={0.03} />
      <Box size={[0.29, 0.17, 0.02]} position={[0, 0.965, 0.475]} material={heat} radius={0.01} shadow={false} />
      <Box size={[0.44, 0.02, 0.14]} position={[0, 0.878, 0.47]} color="#77736c" radius={0.006} />
      <Cyl r={0.06} h={0.42} position={[0, 1.44, 0.24]} color="#3a3d42" segments={20} />
      <Cyl r={0.09} rTop={0.02} h={0.06} position={[0, 1.69, 0.24]} color="#3a3d42" segments={20} shadow={false} />
      {on && <Fire position={[0, 0.885, 0.488]} w={0.24} h={0.17} night={v.night} />}
      <group position={[0, 1.68, 0.24]}>
        <Mist active={on} y={0.05} color="#d8d5d0" size={0.9} />
      </group>
    </group>
  )
}

const BEES = Array.from({ length: 14 }, (_, i) => {
  const r = rng(70 + i)
  return { a: r() * TAU, r: 0.25 + r() * 0.55, h: 0.35 + r() * 0.9, s: 0.7 + r() * 1.1, p: r() * TAU }
})
/** Bees around the hives by day: they circle, dip to the landing board and rise again */
function Bees({ active }: { active: boolean }) {
  const g = useRef<THREE.Group>(null)
  useAmbient(active)
  useFrame(({ clock }) => {
    if (!active) return
    const t = clock.elapsedTime
    g.current?.children.forEach((c, i) => {
      const b = BEES[i]
      const a = b.a + t * b.s
      c.position.set(Math.cos(a) * b.r + Math.sin(t * 5.3 + b.p) * 0.05, b.h + Math.sin(t * 1.7 * b.s + b.p) * 0.22, 0.42 + Math.sin(a) * b.r * 0.75)
    })
  })
  if (!active) return null
  return (
    <group ref={g}>
      {BEES.map((_, i) => (
        <mesh key={i} geometry={keep('bee', () => new THREE.SphereGeometry(0.011, 8, 6))} scale={[1, 0.85, 1.5]} {...AID}>
          <meshBasicMaterial color={i % 3 ? '#e0a52e' : '#3a2c14'} />
        </mesh>
      ))}
    </group>
  )
}

/** Painted front boards of a Slovenian bee house: warm panels with small scenes in simple shapes */
const PANELS = ['#d9b04a', '#3f6fa8', '#b8503c', '#5c8a4e', '#e6d3a6', '#7a4a7e', '#c98338', '#4a8d8a']
function PaintedPanel({ i, position }: { i: number; position: V3 }) {
  const c = PANELS[i % PANELS.length]
  const d = PANELS[(i * 3 + 4) % PANELS.length]
  return (
    <group position={position}>
      <Box size={[0.27, 0.13, 0.014]} color={c} radius={0.003} shadow={false} />
      <Box size={[0.25, 0.03, 0.002]} position={[0, -0.045, 0.0075]} color={tint(c, 0.7)} shadow={false} />
      {i % 2 ? (
        <>
          <Cyl r={0.022} h={0.002} position={[-0.06, 0.012, 0.0075]} rotation-x={Math.PI / 2} color="#f3e9cf" segments={20} shadow={false} />
          <Box size={[0.05, 0.055, 0.002]} position={[0.05, -0.002, 0.0075]} color={d} shadow={false} />
        </>
      ) : (
        <>
          <Box size={[0.022, 0.06, 0.002]} position={[-0.055, -0.002, 0.0075]} color={d} shadow={false} />
          <Box size={[0.022, 0.05, 0.002]} position={[0.0, -0.006, 0.0075]} color="#f3e9cf" shadow={false} />
          <Cyl r={0.015} h={0.002} position={[0.07, 0.025, 0.0075]} rotation-x={Math.PI / 2} color="#f0c05a" segments={18} shadow={false} />
        </>
      )}
      <Box size={[0.09, 0.012, 0.03]} position={[0, -0.071, 0.012]} color="#6a4a30" shadow={false} />
    </group>
  )
}

/** Bee hives: Item.variant 'house' (default, a wooden bee house with painted front boards) or 'box' (stacked hive boxes). Bees fly by day in the warm part of the year. */
export function Beehive({ v }: P) {
  const warm = isWarm(usePhase())
  const bees = <Bees active={!v.night && warm} />
  if (v.opts.variant === 'box') {
    const body = bodyOf(v, '#f1e3c2')
    return (
      <group>
        {[-0.36, 0.36].map((x, k) => (
          <group key={x} position-x={x}>
            {[-0.16, 0.16].map((z) => (
              <Box key={z} size={[0.42, 0.18, 0.06]} position={[0, 0.09, z]} color="#7d5a3c" />
            ))}
            <Box size={[0.48, 0.03, 0.56]} position={[0, 0.195, 0.03]} color="#8a6a4a" />
            {[0, 1, 2 - k].slice(0, k ? 2 : 3).map((n) => (
              <group key={n} position-y={0.33 + n * 0.245}>
                <Box size={[0.44, 0.235, 0.48]} color={n % 2 ? tint(body, 0.94) : body} radius={0.004} />
                <Box size={[0.1, 0.018, 0.006]} position={[0, 0.04, 0.241]} color="#6a4a30" shadow={false} />
              </group>
            ))}
            <Box size={[0.5, 0.05, 0.54]} position={[0, k ? 0.72 : 0.965, 0]} material={METAL} radius={0.006} />
            <Box size={[0.24, 0.02, 0.006]} position={[0, 0.225, 0.243]} color="#241a12" shadow={false} />
          </group>
        ))}
        {bees}
      </group>
    )
  }
  const wood = bodyOf(v, '#8a5f3e')
  return (
    <group>
      {[-0.55, 0.55].flatMap((x) => [-0.25, 0.25].map((z) => <Box key={`${x}${z}`} size={[0.1, 0.42, 0.1]} position={[x, 0.21, z]} color={tint(wood, 0.75)} />))}
      <Box size={[1.24, 0.06, 0.66]} position={[0, 0.44, 0]} color={tint(wood, 0.85)} />
      <Box size={[1.2, 0.86, 0.56]} position={[0, 0.9, -0.03]} color={wood} />
      {[0, 1, 2, 3, 4].flatMap((r) => [0, 1, 2, 3].map((c) => <PaintedPanel key={`${r}${c}`} i={r * 4 + c + (r % 2)} position={[-0.435 + c * 0.29, 0.56 + r * 0.165, 0.258]} />))}
      <Shape g={slab('bee-roof', [[-0.78, 1.31], [0, 1.72], [0.78, 1.31], [0.78, 1.37], [0, 1.79], [-0.78, 1.37]], 0.96, -0.48, 0.004)} color="#7d4436" />
      <Shape g={slab('bee-gable', [[-0.6, 1.32], [0, 1.66], [0.6, 1.32]], 0.5, -0.28, 0.002)} color={tint(wood, 1.1)} />
      {bees}
    </group>
  )
}

/** Well: a stone ring under a small roof. The water stands as high as a bound level sensor says (%), the bucket goes down and up while the pump runs. */
export function Well({ v }: P) {
  const on = !v.unavailable && atWork(v)
  const pct = entitiesOf(v).reduce<number | null>((a, e) => a ?? (domainOf(e.entity_id) === 'sensor' && e.attributes.unit_of_measurement === '%' ? num(e.state) : null), null)
  const level = 0.12 + 0.5 * Math.min(1, Math.max(0, (pct ?? 60) / 100))
  const stone = mat(bodyOf(v, '#a39d92'), { finish: 'stone', roughness: 0.95 })
  const water = useRef<THREE.Mesh>(null)
  const deep = useBasin({ half: [0.437, 0], deep: 2.4, wall: '#7d786d', take: [1.1, 0.5, 0.45], body: '#12363c', still: 0.35, moved: 1.1, size: 0.3, falls: 0.1 }, on)
  const bucket = useRef<THREE.Group>(null)
  const rope = useRef<THREE.Group>(null)
  useEase(level, (y) => void (water.current && (water.current.position.y = y)), 1.5)
  useAmbient(on)
  useFrame(({ clock }) => {
    const y = on ? 0.98 - 0.42 * (0.5 - 0.5 * Math.cos(clock.elapsedTime * 0.9)) : 0.98
    if (bucket.current) bucket.current.position.y = y
    if (rope.current) rope.current.scale.y = 1.56 - y - 0.14
  })
  const wood = '#6f4c33'
  return (
    <group>
      <Shape g={lathe('well-ring', [[0.44, 0.02], [0.6, 0], [0.6, 0.66], [0.62, 0.68], [0.62, 0.76], [0.42, 0.76], [0.42, 0.68], [0.44, 0.66], [0.44, 0.02]], 40)} material={stone} />
      {[0.17, 0.34, 0.51].map((y) => (
        <Shape key={y} g={ring(0.6, 0.006, 48, 6)} position-y={y} rotation-x={Math.PI / 2} color="#7c766c" shadow={false} />
      ))}
      <mesh ref={water} geometry={basinPlane([0.437, 0])} material={deep} position-y={level} receiveShadow />
      {[-0.53, 0.53].map((x) => (
        <Box key={x} size={[0.09, 1.2, 0.09]} position={[x, 1.3, 0]} color={wood} />
      ))}
      <Cyl r={0.045} h={1.1} position-y={1.56} rotation-z={Math.PI / 2} color="#8a6244" segments={18} />
      <group position={[0.6, 1.56, 0]}>
        <Spin speed={on ? 2.4 : 0} axis="z">
          <group rotation-y={Math.PI / 2}>
            <Box size={[0.02, 0.2, 0.02]} position={[0, -0.09, 0.02]} color="#33363b" shadow={false} />
            <Cyl r={0.012} h={0.1} position={[0, -0.18, 0.07]} rotation-x={Math.PI / 2} color="#33363b" segments={12} shadow={false} />
          </group>
        </Spin>
      </group>
      <group ref={rope} position-y={1.54}>
        <Cyl r={0.006} h={1} position-y={-0.5} color="#cdb58a" segments={8} shadow={false} />
      </group>
      <group ref={bucket} position-y={0.98}>
        <Shape g={lathe('bucket', [[0, 0], [0.075, 0], [0.1, 0.17], [0.092, 0.17], [0.068, 0.012], [0, 0.012]], 28)} color="#8a6244" />
        <Shape g={ring(0.096, 0.004, 28, 6)} position-y={0.12} rotation-x={Math.PI / 2} color="#33363b" shadow={false} />
      </group>
      {[-1, 1].map((s) => (
        <Box key={s} size={[1.4, 0.035, 0.62]} position={[0, 2.03, s * 0.24]} rotation-x={s * 0.62} color="#7d4436" />
      ))}
    </group>
  )
}

/* ---------- flag, dish, hoop, snowman ---------- */

const FLAG = { w: 1.15, h: 0.72, nx: 16, ny: 3 }
/** Cloth that waves: its vertices follow a wave that grows toward the free edge */
function Cloth({ bands, live }: { bands: string[]; live: boolean }) {
  const g = useMemo(() => bands.map(() => new THREE.PlaneGeometry(FLAG.w, FLAG.h / bands.length, FLAG.nx, FLAG.ny)), [bands])
  useEffect(() => () => g.forEach((x) => x.dispose()), [g])
  useAmbient(live, true)
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    g.forEach((geo, b) => {
      const p = geo.attributes.position as THREE.BufferAttribute
      for (let i = 0; i < p.count; i++) {
        const k = (i % (FLAG.nx + 1)) / FLAG.nx
        const row = Math.floor(i / (FLAG.nx + 1)) / FLAG.ny
        const y = (0.5 - row) * (FLAG.h / bands.length)
        const high = (bands.length - 1) / 2 - b
        p.setXYZ(i, k * FLAG.w * 0.96, y + high * (FLAG.h / bands.length) - 0.1 * k * k + Math.sin(t * 2.1 - k * 4) * 0.03 * k, Math.sin(t * 3.4 - k * 7 + row) * 0.13 * k)
      }
      p.needsUpdate = true
      geo.computeVertexNormals()
    })
  })
  return (
    <>
      {bands.map((c, i) => (
        <mesh key={i} geometry={g[i]} material={mat(c, { double: true, roughness: 0.85 })} castShadow frustumCulled={false} />
      ))}
    </>
  )
}

/** Flagpole (5 m) with a waving flag: Item.variant 'plain' (default, Item.body) or 'bands' (three bands: white, Item.body, Item.top). */
export function Flagpole({ v }: P) {
  const body = bodyOf(v, '#2f5fb4')
  const top = v.opts.top ?? '#cf3b36'
  const plain = v.opts.variant !== 'bands'
  const bands = useMemo(() => (plain ? [body] : ['#f7f7f5', body, top]), [plain, body, top])
  return (
    <group>
      <Cyl r={0.16} h={0.08} position-y={0.04} color="#b9bcc1" segments={32} />
      <Cyl r={0.045} rTop={0.028} h={5} position-y={2.55} material={mat('#f0f1f2', { roughness: 0.3 })} segments={24} />
      <Ball r={0.055} detail={2} position-y={5.08} material={mat('#d9b04a', { metalness: 0.5, roughness: 0.25 })} />
      <group position={[0.035, 4.6, 0]}>
        <Cloth bands={bands} live={!v.unavailable} />
      </group>
    </group>
  )
}

/** Satellite dish on a post, or a flat panel antenna (Item.variant 'flat'): its light shows whether the connection is up. */
export function SatelliteDish({ v }: P) {
  const flat = v.opts.variant === 'flat'
  const conn = entitiesOf(v).find((e) => domainOf(e.entity_id) === 'binary_sensor' && deviceClass(e) === 'connectivity')
  const up = !v.unavailable && (conn ? conn.state === 'on' : !v.bound || v.on)
  const led = useLitMaterial('#8b8f95', v.bound, up ? C.ok : C.alarm, 1, 2)
  const blink = useBreath(v.bound && !up, 2.35, 5)
  const body = mat(bodyOf(v, '#f0f1f2'), { roughness: 0.4 })
  return (
    <group>
      <Cyl r={0.16} h={0.03} position-y={0.015} color="#8b8f95" segments={32} />
      <Cyl r={0.03} h={flat ? 0.5 : 0.78} position-y={flat ? 0.27 : 0.4} material={METAL} segments={20} />
      {flat ? (
        <group position={[0, 0.55, 0]} rotation-x={0.38}>
          <Box size={[0.6, 0.035, 0.38]} material={body} radius={0.012} />
          <Box size={[0.56, 0.002, 0.34]} position-y={0.0185} color="#e2e4e7" shadow={false} />
        </group>
      ) : (
        <group position={[0, 0.85, 0.02]} rotation-x={-0.62}>
          <Shape g={lathe('sat-dish', [[0, 0], [0.12, 0.012], [0.24, 0.05], [0.36, 0.115], [0.37, 0.12], [0.36, 0.105], [0.24, 0.04], [0.12, 0.002], [0, -0.012]], 48)} rotation-x={Math.PI / 2} material={mat(bodyOf(v, '#f0f1f2'), { roughness: 0.4, double: true })} />
          <Shape g={tube('sat-arm', [[0, -0.3, 0.05], [0, -0.26, 0.3], [0, -0.06, 0.46]], 0.012, 18, 8)} material={METAL} />
          <Cyl r={0.026} rTop={0.034} h={0.09} position={[0, -0.02, 0.45]} rotation-x={Math.PI / 2} color="#33363b" segments={20} />
        </group>
      )}
      <mesh ref={blink} geometry={planeG(0.02, 0.02)} material={led} position={[0, 0.3, 0.032]} />
    </group>
  )
}

/** Net of a basketball hoop: threads that cross, narrower at the bottom; built once */
function netG() {
  return keep('hoop-net', () => {
    const pts: THREE.Vector3[] = []
    const at = (a: number, k: number) => new THREE.Vector3(Math.cos(a) * (0.225 - 0.1 * k), -0.42 * k, Math.sin(a) * (0.225 - 0.1 * k))
    for (let i = 0; i < 12; i++)
      for (const dir of [-1, 1])
        for (let k = 0; k < 5; k++) pts.push(at((i / 12) * TAU + (dir * k * TAU) / 24, k / 5), at((i / 12) * TAU + (dir * (k + 1) * TAU) / 24, (k + 1) / 5))
    return new THREE.BufferGeometry().setFromPoints(pts)
  })
}
const netLine = new THREE.LineBasicMaterial({ color: '#f4f4f2' })

/** Basketball hoop (rim at 3.05 m) on a post, a ball at its foot. */
export function BasketballHoop({ v }: P) {
  return (
    <group>
      <Box size={[0.8, 0.14, 0.5]} position={[0, 0.07, -0.3]} color="#33363b" radius={0.04} />
      <Box size={[0.11, 3.0, 0.11]} position={[0, 1.55, -0.34]} color="#3f444a" />
      <Box size={[0.07, 0.07, 0.36]} position={[0, 3.2, -0.17]} color="#3f444a" />
      <Box size={[1.24, 0.8, 0.03]} position={[0, 3.4, 0.02]} material={v.unavailable ? mat('#9aa0b8') : mat('#eef2f5', { roughness: 0.15 })} radius={0.01} />
      {([[0, 3.8, 1.26, 0.03], [0, 3.0, 1.26, 0.03], [0, 3.5, 0.5, 0.02], [0, 3.14, 0.5, 0.02]] as const).map(([x, y, w, h]) => (
        <Box key={y} size={[w, h, 0.034]} position={[x, y, 0.021]} color="#d8512f" shadow={false} />
      ))}
      {([[-0.63, 0.83], [0.63, 0.83]] as const).map(([x, h]) => (
        <Box key={x} size={[0.03, h, 0.034]} position={[x, 3.4, 0.021]} color="#d8512f" shadow={false} />
      ))}
      {[-0.25, 0.25].map((x) => (
        <Box key={x} size={[0.02, 0.38, 0.034]} position={[x, 3.32, 0.021]} color="#d8512f" shadow={false} />
      ))}
      <group position={[0, 3.05, 0.3]}>
        <Shape g={ring(0.228, 0.01, 40, 10)} rotation-x={Math.PI / 2} color="#e0572f" />
        <Box size={[0.12, 0.02, 0.06]} position={[0, 0, -0.25]} color="#e0572f" shadow={false} />
        <lineSegments geometry={netG()} material={netLine} raycast={AID.raycast} userData={AID.userData} />
      </group>
      <Ball r={0.12} detail={3} position={[0.34, 0.12, 0.22]} color="#d9742f" />
    </group>
  )
}

/** Snowman: three balls, a carrot, a hat and a scarf that flutters. */
export function Snowman({ v }: P) {
  const snow = mat('#f7fafc', { roughness: 0.85 })
  const scarf = bodyOf(v, '#c8323c')
  const end = useRef<THREE.Group>(null)
  useAmbient(!v.unavailable, true)
  useFrame(({ clock }) => {
    if (end.current) end.current.rotation.set(Math.sin(clock.elapsedTime * 2.2) * 0.12, 0, -0.12 + Math.sin(clock.elapsedTime * 1.6) * 0.1)
  })
  const coal = '#1d1f22'
  return (
    <group>
      <Ball r={0.34} detail={4} position-y={0.3} material={snow} />
      <Ball r={0.245} detail={4} position-y={0.78} material={snow} />
      <Ball r={0.175} detail={4} position-y={1.13} material={snow} />
      <Shape g={ring(0.15, 0.035, 36, 12)} position-y={0.985} rotation-x={Math.PI / 2} color={scarf} />
      <group ref={end} position={[0.1, 0.98, 0.14]}>
        <Box size={[0.07, 0.26, 0.022]} position-y={-0.13} color={scarf} radius={0.008} />
      </group>
      <Shape g={shape('carrot', () => new THREE.ConeGeometry(0.024, 0.16, 16).rotateX(Math.PI / 2))} position={[0, 1.13, 0.24]} color="#e58a34" />
      {[-0.06, 0.06].map((x) => (
        <Ball key={x} r={0.018} position={[x, 1.18, 0.158]} color={coal} shadow={false} />
      ))}
      {[-2, -1, 0, 1, 2].map((i) => (
        <Ball key={i} r={0.01} position={[i * 0.028, 1.062 + i * i * 0.004, 0.158 - Math.abs(i) * 0.004]} color={coal} shadow={false} />
      ))}
      {[0.7, 0.8, 0.9].map((y) => (
        <Ball key={y} r={0.019} position={[0, y, 0.245 - Math.abs(y - 0.78) * 0.2]} color={coal} shadow={false} />
      ))}
      {[-1, 1].map((s) => (
        <Shape key={s} g={tube(`twig-${s}`, [[s * 0.2, 0.84, 0], [s * 0.38, 0.96, 0.04], [s * 0.52, 1.1, 0.06]], 0.011, 12, 7)} color="#5d4430" />
      ))}
      <Cyl r={0.2} h={0.018} position-y={1.27} color="#23262b" segments={36} />
      <Cyl r={0.125} rTop={0.13} h={0.2} position-y={1.37} color="#23262b" segments={36} />
      <Cyl r={0.128} h={0.035} position-y={1.3} color={scarf} segments={36} shadow={false} />
    </group>
  )
}

/* ---------- more vehicles ---------- */

/** Away: a tracker or person that is not at home. The vehicle leaves its place, only the marks of its parking spot stay. */
const isOut = (v: Visual) => entitiesOf(v).some((e) => ['device_tracker', 'person'].includes(domainOf(e.entity_id)) && !['home', 'unavailable', 'unknown', ''].includes(e.state))
function Spot({ w, d }: { w: number; d: number }) {
  const m = mat('#e9ecef', { roughness: 0.9 })
  return (
    <group>
      {[-1, 1].flatMap((x) =>
        [-1, 1].flatMap((z) => [
          <Box key={`a${x}${z}`} size={[0.5, 0.006, 0.07]} position={[x * (w / 2 - 0.25), 0.006, z * (d / 2 - 0.035)]} material={m} shadow={false} />,
          <Box key={`b${x}${z}`} size={[0.07, 0.006, 0.5]} position={[x * (w / 2 - 0.035), 0.006, z * (d / 2 - 0.25)]} material={m} shadow={false} />,
        ]),
      )}
    </group>
  )
}

function Wheel({ r, w, position, rim = '#d3d6da' }: { r: number; w: number; position: V3; rim?: string }) {
  return (
    <group position={position} rotation-z={Math.PI / 2}>
      <Cyl r={r} h={w} material={TIRE} segments={36} />
      <Cyl r={r * 0.58} h={w + 0.012} color={rim} segments={28} shadow={false} />
      <Cyl r={r * 0.18} h={w + 0.03} color="#6b7077" segments={16} shadow={false} />
    </group>
  )
}

/** Tractor: hood, cab with glass, large rear wheels with lugs. */
export function Tractor({ v }: P) {
  const paint = mat(bodyOf(v, '#3f7d3a'), { roughness: 0.32 })
  const lamps = useLitMaterial('#e9ecef', v.on && v.domain !== 'device_tracker' && v.domain !== 'person', '#fff1d0', 1, 1.6)
  if (isOut(v)) return <Spot w={1.8} d={3.4} />
  const glass = pane('#a9c3cc', 0.32)
  const rim = '#e0b93c'
  return (
    <group>
      {[-1, 1].map((s) => (
        <group key={s}>
          <Wheel r={0.78} w={0.42} position={[s * 0.68, 0.78, -0.85]} rim={rim} />
          {Array.from({ length: 18 }, (_, i) => (
            <Box key={i} size={[0.44, 0.05, 0.09]} position={[s * 0.68, 0.78 + Math.cos((i / 18) * TAU) * 0.785, -0.85 + Math.sin((i / 18) * TAU) * 0.785]} rotation-x={(i / 18) * TAU} material={TIRE} shadow={false} />
          ))}
          <Wheel r={0.46} w={0.28} position={[s * 0.62, 0.46, 1.1]} rim={rim} />
          {/* rear fender */}
          <Shape g={slab('tractor-fender', [[-0.86, 1.02], [-0.6, 1.48], [-0.1, 1.68], [0.42, 1.55], [0.42, 1.48], [-0.08, 1.61], [-0.55, 1.42], [-0.8, 1.0]], 0.44, -0.22, 0.01)} position={[s * 0.68, 0, -0.75]} rotation-y={Math.PI / 2} material={paint} />
          <Cyl r={0.05} h={0.02} position={[s * 0.2, 1.14, 1.5]} rotation-x={Math.PI / 2} material={lamps} segments={22} shadow={false} />
        </group>
      ))}
      <Box size={[0.5, 0.3, 2.3]} position={[0, 0.72, 0.2]} color="#2c2f33" />
      <Shape g={slab('tractor-hood', [[-0.25, 0.8], [1.4, 0.8], [1.5, 0.95], [1.44, 1.27], [0.9, 1.4], [-0.25, 1.46]], 0.58, -0.29, 0.03)} rotation-y={-Math.PI / 2} material={paint} />
      {[0, 1, 2, 3, 4].map((i) => (
        <Box key={i} size={[0.4, 0.018, 0.012]} position={[0, 0.88 + i * 0.045, 1.52]} color="#1d1f22" shadow={false} />
      ))}
      <Cyl r={0.035} h={0.72} position={[0.33, 1.62, 0.55]} color="#4b5056" segments={18} />
      {/* cab */}
      <Box size={[1.04, 0.5, 1.12]} position={[0, 1.12, -0.72]} color="#2c2f33" radius={0.03} />
      <Box size={[1.0, 0.92, 1.08]} position={[0, 1.82, -0.72]} material={glass} shadow={false} />
      {[-0.5, 0.5].flatMap((x) => [-1.26, -0.18].map((z) => <Box key={`${x}${z}`} size={[0.055, 0.96, 0.055]} position={[x, 1.82, z]} color="#23262a" />))}
      <Box size={[1.16, 0.09, 1.3]} position={[0, 2.33, -0.72]} material={paint} radius={0.04} />
      <Box size={[0.42, 0.1, 0.42]} position={[0, 1.42, -0.9]} color="#1d1f22" radius={0.03} />
      <Box size={[0.42, 0.5, 0.1]} position={[0, 1.66, -1.1]} color="#1d1f22" radius={0.03} />
      <Shape g={ring(0.16, 0.014, 32, 8)} position={[0, 1.6, -0.38]} rotation-x={-1.0} color="#1d1f22" />
      <Cyl r={0.045} h={0.07} position={[-0.42, 2.41, -0.4]} color="#e8932f" segments={20} shadow={false} />
    </group>
  )
}

const WINDSHIELD = deeper(new THREE.MeshStandardMaterial({ color: '#26333a', roughness: 0.55 }), DEEPER.picture)

/** Motorhome (Item.variant 'camper', default) or caravan (a trailer): lit windows while something on board is on; away with its tracker. */
export function Caravan({ v }: P) {
  const trailer = v.opts.variant === 'trailer'
  const body = bodyOf(v, '#f4f3ef')
  const accent = v.opts.top ?? '#7f9aa3'
  const on = v.on && v.domain !== 'device_tracker' && v.domain !== 'person'
  const win = useLitMaterial('#33424a', on, '#ffd9a0', v.night ? 0.9 : 0.45, 1.3)
  if (isOut(v)) return <Spot w={2.3} d={trailer ? 5.2 : 6.2} />
  const side = (x: number, z: number, w: number, h: number, y: number) => (
    <group key={`${x}${z}`} position={[x, y, z]}>
      <Box size={[0.02, h + 0.06, w + 0.06]} color="#26282c" radius={0.008} shadow={false} />
      <Box size={[0.026, h, w]} material={win} radius={0.006} shadow={false} />
    </group>
  )
  if (trailer)
    return (
      <group>
        <Shape g={slab('trailer', [[-2.3, 0.52], [2.05, 0.52], [2.3, 1.05], [2.18, 2.2], [1.8, 2.5], [-1.95, 2.5], [-2.28, 2.25], [-2.36, 1.2]], 2.16, -1.08, 0.05)} rotation-y={-Math.PI / 2} color={body} />
        {[-1.085, 1.085].map((x) => (
          <Box key={x} size={[0.012, 0.14, 4.3]} position={[x, 0.95, 0]} color={accent} shadow={false} />
        ))}
        {side(1.082, 1.1, 1.0, 0.6, 1.62)}
        {side(1.082, -1.3, 0.8, 0.6, 1.62)}
        {side(-1.082, 1.0, 1.1, 0.6, 1.62)}
        {side(-1.082, -1.1, 1.1, 0.6, 1.62)}
        <Box size={[0.02, 1.75, 0.62]} position={[1.082, 1.42, -0.15]} color={tint(body, 0.94)} radius={0.01} shadow={false} />
        <Box size={[0.03, 0.03, 0.12]} position={[1.096, 1.4, 0.08]} color="#33363b" shadow={false} />
        {[-1, 1].map((s) => (
          <Wheel key={s} r={0.33} w={0.2} position={[s * 0.98, 0.33, -0.15]} />
        ))}
        <Box size={[0.08, 0.07, 1.1]} position={[0, 0.5, 2.6]} color="#4b5056" />
        <Cyl r={0.03} h={0.46} position={[0.14, 0.25, 2.85]} color="#4b5056" segments={14} />
        <Cyl r={0.08} h={0.05} position={[0.14, 0.08, 2.85]} rotation-z={Math.PI / 2} material={TIRE} segments={20} />
        <Box size={[0.7, 0.08, 0.6]} position={[0, 2.59, -0.4]} color="#d9dcdf" radius={0.02} />
      </group>
    )
  return (
    <group>
      <Shape g={slab('camper', [[-3.0, 0.42], [2.96, 0.42], [3.05, 0.72], [2.98, 1.0], [2.42, 1.16], [1.98, 1.72], [2.62, 1.95], [2.56, 2.55], [2.3, 2.78], [-2.8, 2.78], [-3.02, 2.6]], 2.16, -1.08, 0.05)} rotation-y={-Math.PI / 2} color={body} />
      {[-1.085, 1.085].map((x) => (
        <group key={x}>
          <Box size={[0.012, 0.12, 4.9]} position={[x, 1.02, -0.45]} color={accent} shadow={false} />
          <Box size={[0.012, 0.04, 4.9]} position={[x, 0.9, -0.45]} color={tint(accent, 0.7)} shadow={false} />
        </group>
      ))}
      {/* windshield and side windows of the cab */}
      <Box size={[1.9, 0.78, 0.02]} position={[0, 1.46, 2.245]} rotation-x={-0.67} material={WINDSHIELD} radius={0.02} shadow={false} />
      {side(1.082, 1.72, 0.55, 0.42, 1.38)}
      {side(-1.082, 1.72, 0.55, 0.42, 1.38)}
      {side(1.082, 0.35, 0.9, 0.52, 1.78)}
      {side(1.082, -2.1, 0.9, 0.52, 1.78)}
      {side(-1.082, 0.2, 1.0, 0.52, 1.78)}
      {side(-1.082, -1.7, 1.0, 0.52, 1.78)}
      <Box size={[0.02, 1.85, 0.64]} position={[1.082, 1.47, -0.95]} color={tint(body, 0.94)} radius={0.01} shadow={false} />
      <Box size={[0.03, 0.03, 0.12]} position={[1.096, 1.4, -0.72]} color="#33363b" shadow={false} />
      {/* rolled up awning over the door */}
      <Box size={[0.13, 0.13, 3.2]} position={[1.13, 2.58, -0.9]} color="#d9dcdf" radius={0.05} />
      {[-1, 1].flatMap((s) => [1.95, -1.55].map((z) => <Wheel key={`${s}${z}`} r={0.36} w={0.24} position={[s * 0.96, 0.36, z]} />))}
      {[-0.78, 0.78].map((x) => (
        <Box key={x} size={[0.3, 0.14, 0.03]} position={[x, 0.82, 3.03]} material={mat('#e9f1f5', { roughness: 0.1 })} radius={0.02} shadow={false} />
      ))}
      <Box size={[0.9, 0.1, 0.02]} position={[0, 0.78, 3.045]} color="#26282c" radius={0.01} shadow={false} />
      {/* roof window and solar panel (the roof is at 2.83) */}
      <Box size={[0.75, 0.08, 0.7]} position={[0, 2.87, -0.2]} color="#d9dcdf" radius={0.02} />
      <Box size={[1.4, 0.03, 1.0]} position={[0, 2.89, -1.8]} material={mat('#1b2747', { roughness: 0.16, metalness: 0.35 })} />
    </group>
  )
}

/** Electric scooter on its stand: deck, stem, handlebar; its light and battery glow green while it charges. */
export function EScooter({ v }: P) {
  const charging = !v.unavailable && v.bound && entitiesOf(v).some((e) => ['switch', 'binary_sensor'].includes(domainOf(e.entity_id)) && e.state === 'on')
  const led = useLitMaterial('#5c6168', v.bound && !v.unavailable, charging ? C.ok : '#cfe0ff', charging ? 1 : 0.3, 2)
  const pulse = useBreath(charging, 2.35, 3.5)
  const body = bodyOf(v, '#2c2f33')
  if (isOut(v)) return <Spot w={0.6} d={1.3} />
  return (
    <group rotation-z={0.07}>
      <Box size={[0.17, 0.06, 0.62]} position={[0, 0.15, -0.03]} color={body} radius={0.02} />
      <Box size={[0.15, 0.004, 0.52]} position={[0, 0.182, -0.03]} color="#17181b" shadow={false} />
      {[0.46, -0.42].map((z) => (
        <Wheel key={z} r={0.115} w={0.05} position={[0, 0.115, z]} rim="#6b7077" />
      ))}
      <Box size={[0.07, 0.03, 0.2]} position={[0, 0.24, -0.4]} rotation-x={0.2} color={body} radius={0.01} />
      <Shape g={tube('scooter-stem', [[0, 0.17, 0.26], [0, 0.22, 0.38], [0, 0.55, 0.36], [0, 1.08, 0.27]], 0.024, 30, 14)} color={body} />
      <Cyl r={0.013} h={0.42} position={[0, 1.09, 0.265]} rotation-z={Math.PI / 2} color="#17181b" segments={16} />
      {[-0.17, 0.17].map((x) => (
        <Cyl key={x} r={0.018} h={0.11} position={[x, 1.09, 0.265]} rotation-z={Math.PI / 2} color="#101113" segments={16} />
      ))}
      <Cyl r={0.022} h={0.03} position={[0, 1.02, 0.31]} rotation-x={Math.PI / 2} color="#e9f1f5" segments={20} shadow={false} />
      <mesh ref={pulse} geometry={planeG(0.03, 0.012)} material={led} position={[0, 1.115, 0.28]} rotation-x={-0.9} />
      <Shape g={tube('scooter-stand', [[0.05, 0.14, 0.02], [0.14, 0.01, 0.06]], 0.008, 6, 8)} color="#6b7077" />
    </group>
  )
}
