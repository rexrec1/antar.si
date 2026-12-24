import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { WALL_H } from '@/model/geometry'
import { textTexture } from './common'
import { tvScreenOf } from './devices'
import { Glow, useAmbient, useLitMaterial } from './effects'
import { useFilm } from './film'
import { C } from './palette'
import { Ball, Box, Cyl, mat } from './primitives'
import type { Visual } from './visual'
import { useWallHeight } from './wallHeight'

/*
 * Ultra short throw laser projector, drawn after the Hisense PX3-PRO: 55 x 35 x 15 cm, it stands right in front of the wall
 * (on a TV unit or on the floor) and shines the picture up on it. Front +z, the lens looks out of a well in the top.
 * Switched on: its three lasers light up one after the other, the red, green and blue picture come together while it opens
 * upwards, then a film plays (kit/film.ts; it freezes on pause) and dust drifts through the shimmering light. Switched off
 * the picture folds back into the lens. The picture lies on the wall behind (model/projection.ts) and gets smaller where
 * that wall or the ceiling ends.
 */

const D = 0.35
const TOP = 0.155
/** Where the light comes out, and the gap between the housing and the picture (m) */
const LENS: [number, number, number] = [0, 0.15, -0.045]
const GAP = 0.27
const INCH = 0.0254
/** Width and height of 16:9 per diagonal */
const [KW, KH] = [16 / Math.hypot(16, 9), 9 / Math.hypot(16, 9)]
const LASERS = ['#ff2b3a', '#25e05a', '#3a63ff']
const DUST = 26

const noHit = () => null
const glowing = (color: string) =>
  new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false })

/** The light between the lens and the picture: four faces, bright at the lens and gone at the wall */
function fan(w: number, bottom: number, top: number, z: number) {
  const [x, y, d] = LENS
  const near = [[x - 0.05, y, d], [x + 0.05, y, d]]
  const far = [[-w / 2, bottom, z], [w / 2, bottom, z], [w / 2, top, z], [-w / 2, top, z]]
  const g = new THREE.BufferGeometry()
  const faces = [[near[0], near[1], far[1]], [near[0], far[1], far[0]], [near[0], near[1], far[2]], [near[0], far[2], far[3]], [near[0], far[0], far[3]], [near[1], far[1], far[2]]]
  g.setAttribute('position', new THREE.Float32BufferAttribute(faces.flat(2), 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(faces.flatMap((f) => f.flatMap((p) => (near.includes(p) ? [1, 1, 1] : [0.05, 0.05, 0.05]))), 3))
  return g
}

function lights() {
  return {
    beam: Object.assign(glowing('#dbe6ff'), { vertexColors: true }),
    rgb: LASERS.map(glowing),
    dots: LASERS.map(glowing),
    dust: new THREE.PointsMaterial({ color: '#e8efff', size: 0.012, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
  }
}

/** Brightness of everything that shines; q: how far it is switched on. The lasers one after the other, then the picture whose colors meet */
function shine(l: ReturnType<typeof lights>, q: number, rise: number, t: number, night: boolean) {
  l.dots.forEach((m, i) => (m.opacity = THREE.MathUtils.smoothstep(q, i * 0.1, i * 0.1 + 0.08)))
  l.beam.opacity = rise * (0.88 + 0.07 * Math.sin(t * 7.3) + 0.05 * Math.sin(t * 17.1 + 1)) * (night ? 0.14 : 0.1)
  l.rgb.forEach((m) => (m.opacity = 0.62 * Math.sin(Math.PI * THREE.MathUtils.clamp((q - 0.25) / 0.6, 0, 1))))
  l.dust.opacity = rise * (night ? 0.75 : 0.4)
}

export function LaserProjector({ v }: { v: Visual }) {
  const tv = tvScreenOf(v)
  const on = tv.on && !v.unavailable
  const body = v.unavailable ? '#b9bcc7' : (v.opts.body ?? '#2f3138')
  // Where the picture goes. Without a room around it (cards of the build bar) a small one, so the device itself stays large
  const wall = v.wall
  const z = -(wall?.d ?? D / 2 + 0.01) + 0.012
  const bottom = TOP + GAP
  const inch = wall ? Number(v.opts.variant ?? 100) : 34
  const fit = wall ? Math.max(0.2, Math.min(1, (2 * Math.min(wall.left, wall.right) - 0.08) / (inch * INCH * KW), (WALL_H - 0.08 - (v.at?.y ?? 0) - bottom) / (inch * INCH * KH))) : 1
  const [W, H] = [inch * INCH * KW * fit, inch * INCH * KH * fit]

  const film = useFilm(tv.on, tv.paused, mat('#0b0c10'), Math.abs((v.at?.x ?? 0) * 2.3 + (v.at?.z ?? 0) * 1.3))
  const beam = useMemo(() => fan(W, bottom, bottom + H, z), [W, H, bottom, z])
  const light = useMemo(() => lights(), [])
  const dust = useMemo(() => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(DUST * 3), 3)), [])
  useEffect(() => () => beam.dispose(), [beam])
  useEffect(() => () => [light.beam, light.dust, ...light.rgb, ...light.dots, dust].forEach((x) => x.dispose()), [light, dust])

  const group = useRef<THREE.Group>(null)
  const picture = useRef<THREE.Group>(null)
  const screen = useRef<THREE.Group>(null)
  const colors = useRef<THREE.Group>(null)
  const open = useRef(on ? 1 : 0)
  const cut = useRef(false)
  useAmbient(on)
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [on, W, H, invalidate])
  // Cut away with its wall, like a picture that hangs there
  useWallHeight(group, wall?.interior ?? false, WALL_H, (h) => {
    cut.current = h < 1.6
    if (picture.current) picture.current.visible = !cut.current && open.current > 0.3
  })
  useFrame((state, dt) => {
    const goal = on ? 1 : 0
    const p = open.current
    if (p !== goal) {
      open.current = goal > p ? Math.min(1, p + Math.min(dt, 0.1) / 2.4) : Math.max(0, p - Math.min(dt, 0.1) / 0.7)
      state.invalidate()
    }
    const q = open.current
    const t = state.clock.elapsedTime
    // 0-0.35: the lasers one after the other; 0.25-0.75: the picture opens while its colors meet; from 0.7 on: the film
    const rise = THREE.MathUtils.smootherstep(q, 0.25, 0.75)
    shine(light, q, rise, t, v.night)
    if (picture.current) picture.current.visible = !cut.current && rise > 0.002
    if (screen.current) screen.current.scale.y = Math.max(0.001, rise)
    if (colors.current) {
      colors.current.scale.y = Math.max(0.001, rise)
      colors.current.children.forEach((c, i) => (c.position.x = (i - 1) * 0.2 * (1 - THREE.MathUtils.smootherstep(q, 0.3, 0.85))))
    }
    if (q > 0.25) {
      const at = dust.getAttribute('position') as THREE.BufferAttribute
      for (let i = 0; i < DUST; i++) {
        // Each speck wanders up its own ray from the lens to the picture
        const f = (i * 0.618 + t * (0.02 + (i % 5) * 0.006)) % 1
        const [a, b] = [((i * 0.377) % 1) - 0.5, (i * 0.733) % 1]
        at.setXYZ(i, LENS[0] + (a * W - LENS[0]) * f + Math.sin(t * 0.7 + i) * 0.012, LENS[1] + (bottom + b * H - LENS[1]) * f, LENS[2] + (z + 0.01 - LENS[2]) * f)
      }
      at.needsUpdate = true
      dust.computeBoundingSphere()
    }
  })

  const status = useLitMaterial('#5a2024', true, on ? '#f4f7ff' : '#ff3b30', 1, on ? 2.4 : 1.3)
  const glass = mat('#0d0e12', { roughness: 0.12, metalness: 0.2 })
  const mesh = mat('#43464f', { roughness: 0.95, finish: 'fabric' })
  const logo = textTexture('hisense', 256, 64, (g) => {
    g.fillStyle = '#e9ecf2'
    g.font = '600 46px "Plus Jakarta Sans Variable", sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('Hisense', 128, 34)
  })
  const mark = useMemo(() => new THREE.MeshBasicMaterial({ map: logo, transparent: true, toneMapped: false }), [logo])
  useEffect(() => () => mark.dispose(), [mark])
  return (
    <group ref={group}>
      {/* feet, base, housing, a bronze line around the front, the speaker cloth and the name */}
      {[-1, 1].flatMap((x) => [-1, 1].map((s) => <Cyl key={`${x}${s}`} r={0.016} h={0.014} position={[x * 0.22, 0.007, s * 0.12]} color={C.ink} segments={16} shadow={false} />))}
      <Box size={[0.535, 0.016, 0.33]} position={[0, 0.021, 0]} color={C.ink} radius={0.007} shadow={false} />
      <Box size={[0.55, 0.12, D]} position={[0, 0.086, 0]} color={body} radius={0.03} />
      <Box size={[0.5, 0.084, 0.012]} position={[0, 0.08, D / 2 - 0.003]} material={mesh} radius={0.005} shadow={false} />
      <Box size={[0.504, 0.004, 0.014]} position={[0, 0.125, D / 2 - 0.003]} color="#b98d5c" shadow={false} />
      <mesh position={[0, 0.045, D / 2 + 0.0038]} material={mark} raycast={noHit}>
        <planeGeometry args={[0.088, 0.022]} />
      </mesh>
      <Ball r={0.0035} position={[0.232, 0.045, D / 2 + 0.003]} material={status} shadow={false} />
      {/* warm air leaves through the slots on both sides */}
      {[-1, 1].flatMap((s) => [-3, -2, -1, 0, 1, 2, 3].map((i) => <Box key={`${s}${i}`} size={[0.004, 0.066, 0.012]} position={[s * 0.275, 0.082, i * 0.03 - 0.02]} color="#15161a" shadow={false} />))}
      {/* a glass top with the well of the lens */}
      <Box size={[0.53, 0.008, 0.31]} position={[0, 0.148, -0.006]} material={glass} radius={0.004} shadow={false} />
      <Box size={[0.24, 0.006, 0.13]} position={[0, 0.151, -0.055]} color="#24262d" radius={0.003} shadow={false} />
      <Box size={[0.2, 0.004, 0.09]} position={[0, 0.1535, -0.055]} color="#050608" shadow={false} />
      <group position={[0, 0.152, -0.045]} rotation-x={-0.5}>
        <Cyl r={0.032} h={0.02} color="#1a1d26" segments={28} shadow={false} />
        <Cyl r={0.026} h={0.003} position={[0, 0.011, 0]} material={mat('#26324f', { roughness: 0.05, metalness: 0.4 })} segments={28} shadow={false} />
        {light.dots.map((m, i) => (
          <mesh key={i} position={[(i - 1) * 0.014, 0.014, 0]} rotation-x={-Math.PI / 2} material={m} raycast={noHit}>
            <circleGeometry args={[0.0062, 16]} />
          </mesh>
        ))}
      </group>
      {on && <Glow position={[0, 0.175, -0.05]} color="#dfe8ff" opacity={v.night ? 0.7 : 0.4} size={0.22} />}
      {/* the picture on the wall */}
      <group ref={picture} visible={false} userData={{ selectionAid: true }}>
        <group ref={screen} position={[0, bottom, z]}>
          <Box size={[W, H, 0.004]} position={[0, H / 2, 0]} material={film} shadow={false} />
        </group>
        <group ref={colors} position={[0, bottom, z + 0.006]}>
          {light.rgb.map((m, i) => (
            <mesh key={i} position={[0, H / 2, i * 0.001]} material={m} raycast={noHit} renderOrder={8}>
              <planeGeometry args={[W, H]} />
            </mesh>
          ))}
        </group>
        <mesh geometry={beam} material={light.beam} raycast={noHit} renderOrder={9} />
        <points geometry={dust} material={light.dust} raycast={noHit} renderOrder={10} />
      </group>
    </group>
  )
}
