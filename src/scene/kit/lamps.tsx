import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { WALL_H } from '@/model/geometry'
import { Glow, StripGlow, useLitMaterial } from './effects'
import { C } from './palette'
import { Ball, Box, Cyl, lathe, mat, ring, Shape, shape, tube } from './primitives'
import type { Visual } from './visual'

/*
 * Lamps: pendants, floor and desk lamps, wall, mirror and table lamps. Slim bodies (Item.body, catalog.ts > LAMP_COLORS)
 * around an opal part that glows in the light's color; the light they throw on the room is in scene/roomLights.ts > SPEC,
 * at the height these models have.
 */

type P = { v: Visual }
const DIM = '#9aa0b8'
const TOP = WALL_H
const bodyOf = (v: Visual, def = '#26282c') => (v.unavailable ? DIM : (v.opts.body ?? def))

/** Opal glass or plastic: white when off, glowing in the light's color when on */
const useOpal = (v: Visual, strength = 1.5, off: string = C.offWhite) => useLitMaterial(v.unavailable ? DIM : off, v.on, v.color, v.level, strength)

/** Canopy at the ceiling and a cable down to y */
function Cord({ y, x = 0, z = 0, color }: { y: number; x?: number; z?: number; color: string }) {
  return <Cyl r={0.004} h={TOP - 0.03 - y} position={[x, (TOP - 0.03 + y) / 2, z]} color={color} segments={6} shadow={false} />
}

/** Dome of a pendant: the upper part of a sphere (radius .172), up the outside and down the inside */
const DOME: [number, number][] = [
  ...Array.from({ length: 13 }, (_, i): [number, number] => {
    const a = ((64 - (i * 64) / 12) * Math.PI) / 180
    return [Math.sin(a) * 0.172, Math.cos(a) * 0.172]
  }),
  ...Array.from({ length: 8 }, (_, i): [number, number] => {
    const a = ((i * 64) / 7) * (Math.PI / 180)
    return [Math.sin(a) * 0.166, Math.cos(a) * 0.166]
  }),
  [Math.sin((64 * Math.PI) / 180) * 0.172, Math.cos((64 * Math.PI) / 180) * 0.172],
]

/** Woven shade: hoops and ribs of cane */
const rattan = () =>
  shape('rattan', () => {
    const at = (t: number) => 0.27 * Math.sin(0.35 + t * 1.75) ** 0.8
    const parts: THREE.BufferGeometry[] = []
    const H = 0.3
    for (let i = 0; i <= 9; i++) {
      const t = i / 9
      const g = new THREE.TorusGeometry(at(1 - t), i === 0 || i === 9 ? 0.008 : 0.0045, 6, 40)
      g.rotateX(Math.PI / 2)
      g.translate(0, t * H, 0)
      parts.push(g)
    }
    const N = 22
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2
      const pts = Array.from({ length: 6 }, (_, i) => new THREE.Vector3(Math.cos(a) * at(1 - i / 5), (i / 5) * H, Math.sin(a) * at(1 - i / 5)))
      parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 8, 0.0045, 5))
    }
    return mergeGeometries(parts)
  })

/**
 * Pendant lamp (Item.variant): a metal dome over an opal globe, a glass globe, three globes on one canopy, an
 * LED ring, an LED bar or a woven rattan shade. The lamp hangs at 1.75-2.05 m.
 */
export function Pendant({ v }: P) {
  const kind = v.opts.variant ?? 'dome'
  const body = bodyOf(v)
  const opal = useOpal(v, kind === 'ring' || kind === 'bar' ? 2.2 : 1.5)
  const canopy = <Cyl r={0.06} h={0.03} position={[0, TOP - 0.015, 0]} color={body} segments={32} shadow={false} />
  if (kind === 'globe')
    return (
      <group>
        {canopy}
        <Cord y={2.09} color={body} />
        <Cyl r={0.045} rTop={0.03} h={0.05} position={[0, 2.065, 0]} color={body} segments={24} shadow={false} />
        <Ball r={0.17} detail={4} position={[0, 1.89, 0]} material={opal} />
      </group>
    )
  if (kind === 'cluster')
    return (
      <group>
        <Cyl r={0.17} h={0.025} position={[0, TOP - 0.013, 0]} color={body} segments={40} shadow={false} />
        {[
          [-0.14, 0.05, 1.98],
          [0.13, 0.1, 1.8],
          [0.03, -0.15, 1.64],
        ].map(([x, z, y]) => (
          <group key={x} position={[x, 0, z]}>
            <Cord y={y + 0.11} color={body} />
            <Cyl r={0.026} rTop={0.02} h={0.04} position={[0, y + 0.1, 0]} color={body} segments={20} shadow={false} />
            <Ball r={0.095} detail={3} position={[0, y, 0]} material={opal} />
          </group>
        ))}
      </group>
    )
  if (kind === 'ring')
    return (
      <group>
        {canopy}
        {[0, 1, 2].map((i) => {
          const a = (i / 3) * Math.PI * 2 + 0.4
          return <Shape key={i} g={tube(`ring-wire${i}`, [[0, TOP - 0.03, 0], [Math.cos(a) * 0.31, 1.93, Math.sin(a) * 0.31]], 0.002, 1, 5)} color={body} shadow={false} />
        })}
        <Shape g={ring(0.31, 0.02, 64)} position={[0, 1.925, 0]} rotation={[Math.PI / 2, 0, 0]} color={body} />
        <Shape g={ring(0.31, 0.016, 64)} position={[0, 1.913, 0]} rotation={[Math.PI / 2, 0, 0]} material={opal} shadow={false} />
        <Shape g={ring(0.292, 0.009, 64)} position={[0, 1.926, 0]} rotation={[Math.PI / 2, 0, 0]} material={opal} shadow={false} />
      </group>
    )
  if (kind === 'bar')
    return (
      <group>
        <Box size={[0.3, 0.025, 0.05]} position={[0, TOP - 0.013, 0]} color={body} shadow={false} />
        {[-0.34, 0.34].map((x) => (
          <Shape key={x} g={tube(`bar-wire${x}`, [[Math.sign(x) * 0.12, TOP - 0.025, 0], [x, 1.9, 0]], 0.002, 1, 5)} color={body} shadow={false} />
        ))}
        <Box size={[0.92, 0.032, 0.036]} position={[0, 1.885, 0]} color={body} radius={0.006} />
        <Box size={[0.9, 0.016, 0.026]} position={[0, 1.866, 0]} material={opal} radius={0.004} shadow={false} />
      </group>
    )
  if (kind === 'rattan')
    return (
      <group>
        {canopy}
        <Cord y={2.12} color={body} />
        <Shape g={rattan()} position={[0, 1.8, 0]} color={C.kraft} />
        <Ball r={0.085} detail={3} position={[0, 1.93, 0]} material={opal} shadow={false} />
      </group>
    )
  return (
    <group>
      {canopy}
      <Cord y={2.06} color={body} />
      <Cyl r={0.022} rTop={0.012} h={0.05} position={[0, 2.065, 0]} color={body} segments={20} shadow={false} />
      <Shape g={lathe('dome', DOME, 48)} position={[0, 1.88, 0]} color={body} />
      <Ball r={0.162} detail={4} position={[0, 1.88, 0]} material={opal} shadow={false} />
    </group>
  )
}

/** Drum shade: glowing fabric between two thin rims */
function Drum({ r, h, y, material, rim }: { r: number; h: number; y: number; material: THREE.Material; rim: string }) {
  return (
    <group position={[0, y, 0]}>
      <Cyl r={r} rTop={r * 0.88} h={h} material={material} segments={40} />
      <Shape g={ring(r, 0.004, 48, 6)} position={[0, -h / 2, 0]} rotation={[Math.PI / 2, 0, 0]} color={rim} shadow={false} />
      <Shape g={ring(r * 0.88, 0.004, 48, 6)} position={[0, h / 2, 0]} rotation={[Math.PI / 2, 0, 0]} color={rim} shadow={false} />
    </group>
  )
}

/**
 * Floor lamp (Item.variant): a fabric drum on a slim pole, the same on three wooden legs, an LED column that glows along
 * its height, or an uplighter throwing its light at the ceiling.
 */
export function FloorLamp({ v }: P) {
  const kind = v.opts.variant ?? 'shade'
  const body = bodyOf(v)
  const fabric = useOpal(v, kind === 'column' ? 2.4 : 0.95, kind === 'column' ? '#e9e7e2' : '#f1e8d8')
  if (kind === 'column')
    return (
      <group>
        <Cyl r={0.13} h={0.018} position={[0, 0.009, 0]} color={body} segments={40} />
        <Box size={[0.034, 1.5, 0.026]} position={[0, 0.76, -0.012]} color={body} radius={0.008} />
        <Box size={[0.022, 1.46, 0.02]} position={[0, 0.76, 0.006]} material={fabric} radius={0.008} shadow={false} />
        {v.on && <StripGlow length={1.46} width={0.07} position={[0, 0.76, 0.012]} rotation={[0, 0, Math.PI / 2]} color={v.color} opacity={v.level * (v.night ? 0.8 : 0.35)} />}
      </group>
    )
  if (kind === 'uplight')
    return (
      <group>
        <Cyl r={0.14} h={0.02} position={[0, 0.01, 0]} color={body} segments={40} />
        <Cyl r={0.011} h={1.66} position={[0, 0.85, 0]} color={body} segments={14} />
        <Cyl r={0.05} rTop={0.17} h={0.1} position={[0, 1.72, 0]} color={body} segments={44} />
        <Cyl r={0.158} h={0.008} position={[0, 1.768, 0]} material={fabric} segments={44} shadow={false} />
        <Glow position={[0, 1.86, 0]} color={v.color} opacity={v.on ? v.level * (v.night ? 0.45 : 0.18) : 0} size={0.7} />
      </group>
    )
  if (kind === 'tripod')
    return (
      <group>
        {[0, 1, 2].map((i) => (
          <group key={i} rotation-y={(i / 3) * Math.PI * 2}>
            <Cyl r={0.013} rTop={0.017} h={1.36} position={[0.13, 0.67, 0]} rotation={[0, 0, 0.17]} color={v.unavailable ? DIM : C.oak} segments={14} />
          </group>
        ))}
        <Cyl r={0.045} h={0.05} position={[0, 1.32, 0]} color={body} segments={24} />
        <Drum r={0.25} h={0.28} y={1.52} material={fabric} rim={body} />
      </group>
    )
  return (
    <group>
      <Cyl r={0.15} h={0.018} position={[0, 0.009, 0]} color={body} segments={40} />
      <Cyl r={0.01} h={1.5} position={[0, 0.76, 0]} color={body} segments={14} />
      <Drum r={0.225} h={0.27} y={1.51} material={fabric} rim={body} />
      <Ball r={0.013} position={[0, 1.665, 0]} color={body} shadow={false} />
    </group>
  )
}

/** Desk lamp (Item.variant): a slim LED arm, or the classic one with a jointed arm and a round head */
export function DeskLamp({ v }: P) {
  const body = bodyOf(v)
  const led = useOpal(v, 2.2, '#dcdad4')
  if (v.opts.variant === 'classic')
    return (
      <group>
        <Cyl r={0.075} h={0.02} position={[0, 0.01, -0.03]} color={body} segments={32} />
        <Cyl r={0.007} h={0.2} position={[0, 0.115, -0.055]} rotation={[-0.25, 0, 0]} color={body} segments={10} shadow={false} />
        <Ball r={0.012} position={[0, 0.215, -0.08]} color={body} shadow={false} />
        <Cyl r={0.007} h={0.17} position={[0, 0.268, -0.018]} rotation={[0.86, 0, 0]} color={body} segments={10} shadow={false} />
        <group position={[0, 0.315, 0.055]} rotation={[0.5, 0, 0]}>
          <Cyl r={0.062} rTop={0.03} h={0.075} color={body} segments={32} />
          <Cyl r={0.056} h={0.01} position={[0, -0.036, 0]} material={led} segments={32} shadow={false} />
        </group>
      </group>
    )
  return (
    <group>
      <Cyl r={0.07} h={0.012} position={[0, 0.006, -0.06]} color={body} segments={36} />
      <Box size={[0.018, 0.36, 0.01]} position={[0, 0.19, -0.075]} color={body} radius={0.004} />
      <Cyl r={0.012} h={0.026} position={[0, 0.368, -0.075]} rotation={[0, 0, Math.PI / 2]} color={body} segments={16} shadow={false} />
      <Box size={[0.032, 0.01, 0.25]} position={[0, 0.372, 0.045]} color={body} radius={0.004} />
      <Box size={[0.024, 0.006, 0.2]} position={[0, 0.364, 0.06]} material={led} shadow={false} />
      {/* touch dot on the base */}
      <Cyl r={0.006} h={0.002} position={[0, 0.013, -0.02]} material={led} segments={12} shadow={false} />
    </group>
  )
}

/** Indoor wall lamp: an opal cylinder in front of a slim plate, held by two metal caps */
export function Sconce({ v }: P) {
  const body = bodyOf(v)
  const opal = useOpal(v, 1.6)
  return (
    <group position={[0, 1.98, 0]}>
      <Box size={[0.07, 0.2, 0.016]} position={[0, 0, -0.112]} color={body} radius={0.006} shadow={false} />
      <Box size={[0.02, 0.02, 0.07]} position={[0, 0, -0.07]} color={body} shadow={false} />
      <Cyl r={0.045} h={0.2} position={[0, 0, 0]} material={opal} segments={32} />
      {[-1, 1].map((s) => (
        <Cyl key={s} r={0.047} h={0.012} position={[0, s * 0.104, 0]} color={body} segments={32} shadow={false} />
      ))}
    </group>
  )
}

const looking = mat('#dfe6ea', { roughness: 0.06, metalness: 0.75 })

/** Mirror with a light bar on top */
export function MirrorLight({ v }: P) {
  const body = bodyOf(v)
  const bar = useOpal(v, 2)
  return (
    <group>
      <Box size={[0.64, 0.84, 0.018]} position={[0, 1.45, -0.088]} color={body} radius={0.02} shadow={false} />
      <Box size={[0.622, 0.822, 0.006]} position={[0, 1.45, -0.077]} material={looking} radius={0.003} shadow={false} />
      <Box size={[0.05, 0.03, 0.05]} position={[0, 1.9, -0.07]} color={body} shadow={false} />
      <Box size={[0.52, 0.026, 0.03]} position={[0, 1.905, -0.035]} color={body} radius={0.006} />
      <Box size={[0.5, 0.014, 0.024]} position={[0, 1.888, -0.031]} material={bar} radius={0.004} shadow={false} />
    </group>
  )
}

/**
 * Flush ceiling light: thin rim and opal diffuser. Item.variant 'round' (default) a round drum with a flat dome, 'square' a
 * square panel. When on the diffuser glows in the light's color and intensity.
 */
export function CeilingLight({ v }: P) {
  const rim = bodyOf(v, C.white)
  const opal = useOpal(v, 1.4)
  if (v.opts.variant === 'square')
    return (
      <group>
        <Box size={[0.43, 0.03, 0.43]} position={[0, TOP - 0.015, 0]} color={rim} radius={0.01} shadow={false} />
        <Box size={[0.4, 0.04, 0.4]} position={[0, TOP - 0.045, 0]} material={opal} radius={0.016} shadow={false} />
      </group>
    )
  return (
    <group>
      <Cyl r={0.215} h={0.035} position={[0, TOP - 0.0175, 0]} color={rim} segments={56} shadow={false} />
      <Ball r={0.2} detail={4} position={[0, TOP - 0.033, 0]} scale={[1, 0.2, 1]} material={opal} shadow={false} />
    </group>
  )
}

const noHit = () => null
const beamCone = () => shape('lamp-beam', () => new THREE.ConeGeometry(0.28, 1.2, 24, 1, true))

/**
 * Track light: a rail just below the ceiling (length Item.len, default 1.2 m; along x) with evenly spaced spot heads (one
 * every 40 cm, at least two). The heads tilt down and forward (+z); when on the lenses glow and each casts a thin light
 * cone. Rail and head color Item.body (default black).
 */
export function TrackLight({ v }: P) {
  const len = v.opts.len ?? 1.2
  const n = Math.max(2, Math.round(len / 0.4))
  const body = bodyOf(v)
  const lens = useLitMaterial('#5a5d64', v.on, v.color, v.level, 2.2)
  const beam = useMemo(
    () => new THREE.MeshBasicMaterial({ color: v.color, transparent: true, opacity: 0.06 * v.level * (v.night ? 1.6 : 1), depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }),
    [v.color, v.level, v.night],
  )
  useEffect(() => () => beam.dispose(), [beam])
  const Z = -0.02
  return (
    <group>
      <Box size={[len, 0.026, 0.034]} position={[0, TOP - 0.013, Z]} color={body} radius={0.004} shadow={false} />
      {Array.from({ length: n }, (_, i) => (
        <group key={i} position={[-len / 2 + ((i + 0.5) * len) / n, TOP - 0.026, Z]}>
          <Cyl r={0.007} h={0.05} position={[0, -0.025, 0]} color={body} segments={10} shadow={false} />
          <group position={[0, -0.055, 0]} rotation-x={-0.45}>
            <Cyl r={0.034} h={0.11} position={[0, -0.05, 0]} color={body} segments={28} shadow={false} />
            <Cyl r={0.028} h={0.004} position={[0, -0.105, 0]} material={lens} segments={28} shadow={false} />
            {v.on && (
              <>
                <mesh position={[0, -0.7, 0]} geometry={beamCone()} material={beam} renderOrder={9} userData={{ selectionAid: true }} raycast={noHit} />
                <Glow position={[0, -0.12, 0]} color={v.color} opacity={v.level * (v.night ? 0.8 : 0.4)} size={0.22} />
              </>
            )}
          </group>
        </group>
      ))}
    </group>
  )
}

const JAR: [number, number][] = [
  [0, 0],
  [0.062, 0],
  [0.066, 0.006],
  [0.092, 0.05],
  [0.1, 0.1],
  [0.084, 0.155],
  [0.045, 0.195],
  [0.024, 0.212],
  [0.02, 0.225],
  [0, 0.226],
]
const CAP: [number, number][] = [
  [0.02, 0.006],
  [0.12, 0],
  [0.15, 0.004],
  [0.152, 0.014],
  [0.142, 0.048],
  [0.112, 0.085],
  [0.06, 0.11],
  [0, 0.117],
]
const STEM: [number, number][] = [
  [0, 0],
  [0.075, 0],
  [0.078, 0.008],
  [0.062, 0.016],
  [0.04, 0.05],
  [0.031, 0.12],
  [0.032, 0.2],
  [0.045, 0.25],
  [0, 0.252],
]

/**
 * Table lamp (on a desk or nightstand, 32-50 cm). Item.variant 'classic' (default): ceramic body and a fabric drum shade;
 * 'globe': opal glass globe on a small base; 'mushroom': a glowing cap on a stem of the same kind. Body color Item.body,
 * shade / globe color Item.top.
 */
export function TableLamp({ v }: P) {
  const kind = v.opts.variant ?? 'classic'
  const globe = kind === 'globe'
  const body = bodyOf(v, kind === 'classic' ? '#ddd3c2' : kind === 'globe' ? '#b59a56' : '#f1f1ed')
  const shade = useLitMaterial(v.opts.top ?? (kind === 'classic' ? '#f3ead8' : '#f6f4ef'), v.on, v.color, v.level, kind === 'classic' ? 0.9 : 1.4)
  if (globe)
    return (
      <group>
        <Cyl r={0.065} rTop={0.055} h={0.045} position={[0, 0.0225, 0]} color={body} segments={32} />
        <Ball r={0.13} detail={4} position={[0, 0.165, 0]} material={shade} shadow={false} />
      </group>
    )
  if (kind === 'mushroom')
    return (
      <group>
        <Shape g={lathe('lamp-stem', STEM, 36)} color={body} />
        <Shape g={lathe('lamp-cap', CAP, 48)} position={[0, 0.235, 0]} material={shade} />
      </group>
    )
  return (
    <group>
      <Shape g={lathe('lamp-jar', JAR, 40)} material={mat(body, { roughness: 0.35 })} />
      <Cyl r={0.006} h={0.09} position={[0, 0.26, 0]} color="#b59a56" segments={10} shadow={false} />
      <Drum r={0.155} h={0.19} y={0.39} material={shade} rim="#b59a56" />
    </group>
  )
}
