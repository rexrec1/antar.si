import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import * as THREE from 'three'
import { deviceClass, domainOf, isActive, num } from '@/ha/derive'
import { WALL_H } from '@/model/geometry'
import { AID, atWork, bodyOf, discG, entitiesOf, planeG, textTexture, tint, torusG, useLine, useMoving, useNow, useRecent, useScreenOf, useTremble } from './common'
import { Glow, MusicNotes, useAmbient, useLitMaterial } from './effects'
import { leafCloud, Leaves } from './foliage'
import { C } from './palette'
import { Ball, Box, Cyl, lathe, mat, ring, Shape, shape, tube } from './primitives'
import type { Visual } from './visual'

/*
 * Sound, games and hobby: receiver, subwoofer, ceiling speaker, arcade machine, headset, pixel clock, guitar, game tables,
 * weight bench; and small helpers of the house: infrared remote hub, indoor garden, stand mixer. Local convention as in
 * kit/smart.tsx: origin at the center of the footprint on the floor (or on the surface it stands on), front at +z.
 */

type P = { v: Visual }

const METAL = mat('#c9ccd0', { metalness: 0.45, roughness: 0.32 })
const playing = (v: Visual) => v.domain === 'media_player' && v.state === 'playing' && !v.attrs.is_volume_muted
const volume = (v: Visual) => num(v.attrs.volume_level) ?? 0.5

/* ---------- sound ---------- */

/** Receiver of a home cinema: the volume on its display, a level meter that dances while something plays. */
export function AvReceiver({ v }: P) {
  const live = playing(v)
  const vol = num(v.attrs.volume_level)
  const text = v.on ? (vol == null ? 'ON' : `VOL ${Math.round(vol * 100)}`) : ''
  const display = useLine(text, v.on ? '#8fd3ff' : null, 320, 56, '#0b0d10')
  const bars = useMoving(128, 16, live, 14, (g, t) => {
    g.fillStyle = '#0b0d10'
    g.fillRect(0, 0, 128, 16)
    if (t < 0) return
    for (let i = 0; i < 16; i++) {
      const h = 2 + 13 * Math.abs(Math.sin(t * (2.1 + (i % 5) * 0.7) + i * 1.9)) * (0.35 + volume(v) * 0.65)
      g.fillStyle = h > 12 ? '#ff7a59' : '#6fe0b0'
      g.fillRect(i * 8 + 1, 16 - h, 6, h)
    }
  })
  const body = bodyOf(v, '#1d1f22')
  const ledRing = useLitMaterial('#3a3e44', v.on, '#8fd3ff', 0.8, 1.6)
  return (
    <group>
      {[-0.17, 0.17].flatMap((x) => [-0.12, 0.12].map((z) => <Cyl key={`${x}${z}`} r={0.022} h={0.018} position={[x, 0.009, z]} color="#111214" segments={18} />))}
      <Box size={[0.435, 0.145, 0.33]} position={[0, 0.09, -0.005]} color={body} radius={0.006} />
      <Box size={[0.435, 0.145, 0.008]} position={[0, 0.09, 0.163]} color={tint(body, 1.25)} radius={0.003} />
      {Array.from({ length: 9 }, (_, i) => (
        <Box key={i} size={[0.34, 0.002, 0.012]} position={[0, 0.1635, -0.13 + i * 0.028]} color="#0c0d0f" shadow={false} />
      ))}
      {[-0.165, 0.165].map((x) => (
        <group key={x} position={[x, 0.09, 0.168]}>
          <Cyl r={0.032} h={0.024} position-z={0.01} rotation-x={Math.PI / 2} material={METAL} segments={36} />
          <mesh geometry={torusG(0.036, 0.0014, 44)} material={ledRing} />
        </group>
      ))}
      <mesh geometry={planeG(0.17, 0.03)} material={display} position={[0, 0.115, 0.1675]} />
      <mesh geometry={planeG(0.17, 0.022)} material={bars} position={[0, 0.084, 0.1675]} />
      <MusicNotes active={live} y={0.24} size={0.06} speed={0.8 + volume(v)} />
    </group>
  )
}

/** Subwoofer: a cube with one large cone that pumps with the volume while something plays. */
export function Subwoofer({ v }: P) {
  const live = playing(v)
  const vol = volume(v)
  const cone = useRef<THREE.Group>(null)
  useAmbient(live)
  useFrame(({ clock }) => {
    const g = cone.current
    if (!g) return
    const beat = Math.max(0, Math.sin(clock.elapsedTime * 11.5))
    g.position.z = live ? 0.004 + 0.02 * (0.3 + vol) * beat * beat : 0
  })
  const led = useLitMaterial('#4b5056', v.on, '#cfe0ff', 0.6, 1.6)
  return (
    <group>
      {[-0.13, 0.13].flatMap((x) => [-0.13, 0.13].map((z) => <Cyl key={`${x}${z}`} r={0.018} h={0.02} position={[x, 0.01, z]} color="#111214" segments={16} />))}
      <Box size={[0.36, 0.36, 0.34]} position={[0, 0.2, -0.01]} color={bodyOf(v, '#232528')} radius={0.02} />
      <Shape g={ring(0.135, 0.008, 48, 10)} position={[0, 0.2, 0.162]} color="#0f1012" shadow={false} />
      <mesh geometry={discG(0.132)} material={mat('#17181b')} position={[0, 0.2, 0.1605]} />
      <group ref={cone}>
        <Shape g={lathe('woofer', [[0, 0.018], [0.03, 0.015], [0.045, 0.004], [0.1, 0.014], [0.118, 0.022], [0.132, 0.004]], 44)} position={[0, 0.2, 0.16]} rotation-x={Math.PI / 2} color="#33363b" />
      </group>
      <Box size={[0.02, 0.004, 0.002]} position={[0.13, 0.355, 0.1612]} material={led} shadow={false} />
    </group>
  )
}

const WAVES = [0, 1, 2]
/** Speaker built into the ceiling: a round grille with a ring of light; sound travels down in rings while it plays. */
export function CeilingSpeaker({ v }: P) {
  const live = playing(v)
  const led = useLitMaterial('#c4c7cc', v.on, live ? '#8f7cff' : '#cfe0ff', live ? 1 : 0.4, 1.6)
  const waves = useRef<THREE.Group>(null)
  useAmbient(live)
  useFrame(({ clock }) => {
    waves.current?.children.forEach((c, i) => {
      const k = (clock.elapsedTime * 0.45 + i / WAVES.length) % 1
      c.position.y = -0.06 - k * 1.1
      c.scale.setScalar(0.5 + k * 1.9)
      ;((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.sin(k * Math.PI) * 0.4 * (0.5 + volume(v) * 0.5)
    })
  })
  return (
    <group position-y={WALL_H - 0.006}>
      <Cyl r={0.115} h={0.012} color={bodyOf(v, C.white)} segments={48} shadow={false} />
      <mesh geometry={discG(0.094)} material={mat('#d9dbdf')} position-y={-0.0065} rotation-x={Math.PI / 2} />
      {[0.03, 0.06, 0.088].map((r) => (
        <Shape key={r} g={ring(r, 0.0016, 40, 6)} position-y={-0.007} rotation-x={Math.PI / 2} color="#aeb2b8" shadow={false} />
      ))}
      <mesh geometry={torusG(0.104, 0.0022, 48)} material={led} position-y={-0.0068} rotation-x={Math.PI / 2} />
      {live && (
        <group ref={waves}>
          {WAVES.map((i) => (
            <mesh key={i} geometry={torusG(0.2, 0.004, 44)} rotation-x={Math.PI / 2} {...AID}>
              <meshBasicMaterial color="#a99cff" transparent opacity={0} depthWrite={false} toneMapped={false} />
            </mesh>
          ))}
        </group>
      )}
    </group>
  )
}

/* ---------- arcade machine ---------- */

const GAME_W = 56
const GAME_H = 72
const ALIEN = ['0011100', '0111110', '1101011', '1111111', '0100010', '1010101']
/** A little space game, drawn as large pixels: rows of invaders, a ship that shoots, stars */
function playGame(g: CanvasRenderingContext2D, t: number) {
  g.fillStyle = '#05060f'
  g.fillRect(0, 0, GAME_W, GAME_H)
  if (t < 0) return
  for (let i = 0; i < 22; i++) {
    g.fillStyle = i % 3 ? '#39406b' : '#8f9bdc'
    g.fillRect((i * 37) % GAME_W, Math.floor((i * 53 + t * (4 + (i % 3) * 5)) % GAME_H), 1, 1)
  }
  const step = Math.floor(t * 2.4)
  const march = Math.abs((step % 14) - 7)
  const round = Math.floor(t / 14)
  const COLORS = ['#ff5d73', '#ffc14d', '#59e0a4']
  // One invader fewer every second, a fresh wave when the round is over
  const gone = Math.floor((t % 14) * 0.95)
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 5; c++) {
      const n = (r * 5 + c + round * 7) % 15
      if (n < gone) continue
      const x = 2 + c * 9 + march
      const y = 8 + r * 9 + Math.floor((t % 14) / 3)
      g.fillStyle = COLORS[r]
      ALIEN.forEach((row, j) => [...row].forEach((p, i) => p === '1' && g.fillRect(x + i, y + ((step + c) % 2 && j === 5 ? 4 : j), 1, 1)))
    }
  const ship = Math.round(GAME_W / 2 + Math.sin(t * 1.3) * 18)
  g.fillStyle = '#7cc7ff'
  g.fillRect(ship - 3, GAME_H - 7, 7, 2)
  g.fillRect(ship - 1, GAME_H - 9, 3, 2)
  g.fillStyle = '#ffffff'
  for (let k = 0; k < 2; k++) {
    const shot = (t * 38 + k * 30) % 60
    g.fillRect(Math.round(GAME_W / 2 + Math.sin((t - shot / 38) * 1.3) * 18), Math.round(GAME_H - 11 - shot), 1, 3)
  }
  g.fillStyle = '#ffffff'
  for (let i = 0; i < 6; i++) g.fillRect(2 + i * 3, 2, 2, 3)
}

/** Side panel of the arcade cabinet, seen from the side (z, y): built once */
function arcadeSide() {
  return shape('arcade-side', () => {
    const s = new THREE.Shape()
    const P2: [number, number][] = [[-0.36, 0], [0.2, 0], [0.2, 0.78], [0.36, 0.88], [0.34, 0.98], [0.06, 1.02], [-0.06, 1.42], [0.22, 1.5], [0.22, 1.74], [0.12, 1.78], [-0.36, 1.78]]
    P2.forEach(([z, y], i) => (i ? s.lineTo(z, y) : s.moveTo(z, y)))
    s.closePath()
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.024, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2 })
    // The outline is drawn in x: turned so it runs along z
    g.rotateY(-Math.PI / 2)
    return g
  })
}

/** Arcade machine: a cabinet with a lit sign, buttons and a game that plays itself while it is on. */
export function Arcade({ v }: P) {
  const on = v.on
  const body = bodyOf(v, '#27304a')
  const screen = useMoving(GAME_W, GAME_H, on, 15, playGame, true)
  const sign = useLine('ARCADE', on ? '#fff3c4' : null, 320, 84, on ? '#d43c6a' : '#2a2d33')
  const edge = useLitMaterial('#5c6168', on, '#ff4fa0', 1, 1.8)
  return (
    <group>
      {[-0.31, 0.334].map((x) => (
        <Shape key={x} g={arcadeSide()} position-x={x} color={body} />
      ))}
      {/* light along the front edges */}
      {[-0.322, 0.322].map((x) => (
        <Box key={x} size={[0.028, 0.76, 0.004]} position={[x, 0.4, 0.206]} material={edge} shadow={false} />
      ))}
      <Box size={[0.62, 0.78, 0.52]} position={[0, 0.41, -0.08]} color={tint(body, 0.8)} />
      <Box size={[0.62, 1.7, 0.03]} position={[0, 0.88, -0.34]} color={tint(body, 0.7)} />
      <Box size={[0.62, 0.04, 0.33]} position={[0, 0.905, 0.19]} rotation-x={0.16} color="#17191d" radius={0.008} />
      <Box size={[0.62, 0.26, 0.5]} position={[0, 1.63, -0.06]} color={tint(body, 0.8)} />
      <mesh geometry={planeG(0.58, 0.2)} material={sign} position={[0, 1.62, 0.222]} />
      <group position={[0, 1.22, -0.012]} rotation-x={-0.29}>
        <Box size={[0.62, 0.46, 0.03]} position-z={-0.018} color="#0d0e11" />
        <mesh geometry={planeG(0.33, 0.42)} material={screen} />
        {[-0.235, 0.235].map((x) => (
          <Box key={x} size={[0.13, 0.42, 0.004]} position-x={x} color={tint(body, 1.3)} shadow={false} />
        ))}
      </group>
      <group position={[0, 0.927, 0.2]} rotation-x={0.16}>
        <Cyl r={0.008} h={0.07} position={[-0.17, 0.03, 0]} material={METAL} segments={14} />
        <Ball r={0.022} position={[-0.17, 0.075, 0]} color="#e0384a" />
        {['#ffc14d', '#59e0a4', '#4f9dff', '#ff5d73'].map((c, i) => (
          <Cyl key={c} r={0.017} h={0.014} position={[0.04 + (i % 2) * 0.055 + Math.floor(i / 2) * 0.055, 0.007, i % 2 ? -0.025 : 0.025]} color={c} segments={24} />
        ))}
      </group>
      {[-0.1, 0.1].map((x) => (
        <Box key={x} size={[0.05, 0.09, 0.006]} position={[x, 0.5, 0.183]} color="#0d0e11" shadow={false} />
      ))}
      {on && v.night && <Glow position={[0, 1.25, 0.35]} color="#8f7cff" opacity={0.35} size={1.3} />}
    </group>
  )
}

/** VR headset on its stand, both controllers beside it: a light shows that it charges (amber) or is in use (white). */
export function VrHeadset({ v }: P) {
  const live = v.bound && !v.unavailable
  const led = useLitMaterial('#8b8f95', live && v.on, v.domain === 'media_player' ? '#ffffff' : C.warn, 1, 2)
  const body = bodyOf(v, '#f0f0ee')
  return (
    <group>
      <Cyl r={0.075} h={0.012} position-y={0.006} color="#d3d6da" segments={40} />
      <Cyl r={0.009} h={0.2} position={[0, 0.11, -0.03]} material={METAL} segments={16} />
      <group position={[0, 0.2, 0.01]}>
        <Box size={[0.18, 0.095, 0.075]} position-z={0.03} color={body} radius={0.032} />
        <Box size={[0.165, 0.08, 0.02]} position-z={-0.012} color="#2c2f33" radius={0.01} />
        {[-0.045, 0.045].map((x) => (
          <Cyl key={x} r={0.011} h={0.006} position={[x, 0.012, 0.0685]} rotation-x={Math.PI / 2} color="#1a1c20" segments={20} shadow={false} />
        ))}
        <Box size={[0.03, 0.003, 0.002]} position={[0, -0.03, 0.068]} material={led} shadow={false} />
        <Shape g={tube('vr-strap', [[-0.088, 0, 0], [-0.085, 0.01, -0.09], [0, 0.02, -0.135], [0.085, 0.01, -0.09], [0.088, 0, 0]], 0.011, 28, 10)} color="#3a3e44" />
      </group>
      {[-1, 1].map((s) => (
        <group key={s} position={[s * 0.052, 0.03, 0.055]} rotation={[-0.4, s * 0.35, 0]}>
          <Shape g={ring(0.022, 0.004, 28, 8)} position={[0, 0.028, 0]} rotation-x={1.2} color={body} />
          <Cyl r={0.011} rTop={0.013} h={0.06} position={[0, 0, 0.004]} color={body} segments={18} />
        </group>
      ))}
    </group>
  )
}

/* ---------- pixel clock ---------- */

/** 3 x 5 pixel letters */
const PX: Record<string, string> = {
  '0': '111101101101111', '1': '010110010010111', '2': '111001111100111', '3': '111001111001111', '4': '101101111001001', '5': '111100111001111',
  '6': '111100111101111', '7': '111001010010010', '8': '111101111101111', '9': '111101111001111', '-': '000000111000000', '°': '110110000000000', ' ': '000000000000000',
}
const PW = 32
const PH = 8
const pixelTexture = (text: string, tone: string, lit: boolean, hour: number) =>
  textTexture(`px-${text}-${tone}-${lit}-${hour}`, PW * 10, PH * 10, (g) => {
    g.fillStyle = '#08090b'
    g.fillRect(0, 0, PW * 10, PH * 10)
    const dot = (x: number, y: number, col: string) => {
      g.fillStyle = col
      g.beginPath()
      g.roundRect(x * 10 + 1.4, y * 10 + 1.4, 7.2, 7.2, 2)
      g.fill()
    }
    for (let i = 0; i < PW * PH; i++) dot(i % PW, Math.floor(i / PW), '#14161a')
    if (!lit) return
    const letters = [...text]
    let x = Math.round((PW - letters.reduce((w, ch) => w + (ch === ':' ? 2 : 4), -1)) / 2)
    for (const ch of letters) {
      if (ch === ':') {
        dot(x, 2, tone)
        dot(x, 4, tone)
        x += 2
        continue
      }
      const p = PX[ch] ?? PX[' ']
      for (let i = 0; i < 15; i++) if (p[i] === '1') dot(x + (i % 3), 1 + Math.floor(i / 3), tone)
      x += 4
    }
    // A line of dots under the time: how much of the day has passed
    if (hour >= 0) for (let i = 0; i < 24; i++) dot(4 + i, 7, i <= hour ? '#ff7a9a' : '#2a2d35')
  })

/** Pixel clock (on a shelf or desk): the time in bright dots, every few seconds the bound temperature or value instead. */
export function PixelClock({ v }: P) {
  const sensor = entitiesOf(v).find((e) => domainOf(e.entity_id) === 'sensor' && num(e.state) != null)
  const now = useNow(sensor ? 6000 : 30_000)
  const lit = (!v.bound || !v.unavailable) && (v.domain !== 'light' && v.domain !== 'switch' ? true : v.on)
  const second = sensor && Math.floor(now.getTime() / 6000) % 2 === 1
  const two = (n: number) => String(n).padStart(2, '0')
  const text = second ? `${Math.round(num(sensor.state) ?? 0)}${deviceClass(sensor) === 'temperature' ? '°' : ''}` : `${two(now.getHours())}:${two(now.getMinutes())}`
  const tone = v.domain === 'light' && v.color ? v.color : second ? '#ffb45c' : '#8fd3ff'
  const face = useScreenOf(pixelTexture(text, tone, lit, second ? -1 : now.getHours()))
  return (
    <group>
      <Box size={[0.21, 0.07, 0.036]} position={[0, 0.037, 0]} color={bodyOf(v, '#1b1d20')} radius={0.008} />
      <mesh geometry={planeG(0.196, 0.049)} material={face} position={[0, 0.038, 0.0186]} />
      {lit && v.night && <Glow position={[0, 0.04, 0.05]} color={tone} opacity={0.3} size={0.32} />}
    </group>
  )
}

/* ---------- guitar ---------- */

/** Outline of a guitar body (acoustic: waisted, electric: two horns), seen from the front, its bottom at y 0 */
function guitarBody(electric: boolean) {
  return shape(`guitar-${electric}`, () => {
    const s = new THREE.Shape()
    if (electric) {
      s.moveTo(0, 0)
      s.bezierCurveTo(0.14, 0, 0.19, 0.07, 0.165, 0.15)
      s.bezierCurveTo(0.145, 0.2, 0.12, 0.22, 0.13, 0.27)
      s.bezierCurveTo(0.14, 0.33, 0.13, 0.38, 0.1, 0.385)
      s.bezierCurveTo(0.075, 0.385, 0.07, 0.33, 0.035, 0.32)
      s.lineTo(-0.035, 0.32)
      s.bezierCurveTo(-0.07, 0.335, -0.08, 0.41, -0.115, 0.425)
      s.bezierCurveTo(-0.15, 0.42, -0.15, 0.33, -0.135, 0.27)
      s.bezierCurveTo(-0.12, 0.22, -0.15, 0.2, -0.17, 0.14)
      s.bezierCurveTo(-0.19, 0.06, -0.13, 0, 0, 0)
    } else {
      s.moveTo(0, 0)
      s.bezierCurveTo(0.15, 0, 0.2, 0.06, 0.2, 0.14)
      s.bezierCurveTo(0.2, 0.21, 0.135, 0.24, 0.13, 0.29)
      s.bezierCurveTo(0.125, 0.33, 0.15, 0.35, 0.145, 0.41)
      s.bezierCurveTo(0.14, 0.47, 0.08, 0.485, 0, 0.485)
      s.bezierCurveTo(-0.08, 0.485, -0.14, 0.47, -0.145, 0.41)
      s.bezierCurveTo(-0.15, 0.35, -0.125, 0.33, -0.13, 0.29)
      s.bezierCurveTo(-0.135, 0.24, -0.2, 0.21, -0.2, 0.14)
      s.bezierCurveTo(-0.2, 0.06, -0.15, 0, 0, 0)
    }
    const d = electric ? 0.034 : 0.085
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 3, curveSegments: 14 })
    g.translate(0, 0, -d / 2)
    return g
  })
}

/** Guitar on its stand: Item.variant 'acoustic' (default) or 'electric'. */
export function Guitar({ v }: P) {
  const electric = v.opts.variant === 'electric'
  const body = bodyOf(v, electric ? '#b3392f' : '#c98f52')
  const front = electric ? 0.024 : 0.049
  const neck0 = electric ? 0.3 : 0.44
  return (
    <group>
      {/* stand: two legs in front, one behind, a cradle */}
      {[-1, 1].map((s) => (
        <Shape key={s} g={tube(`guitar-leg-${s}`, [[0, 0.3, -0.07], [s * 0.1, 0.1, 0.05], [s * 0.15, 0.01, 0.11]], 0.009, 14, 8)} color="#26282c" />
      ))}
      <Shape g={tube('guitar-back', [[0, 0.62, -0.09], [0, 0.3, -0.07], [0, 0.01, -0.13]], 0.009, 16, 8)} color="#26282c" />
      <Box size={[0.2, 0.015, 0.11]} position={[0, 0.13, 0.01]} color="#26282c" radius={0.006} />
      <group position={[0, 0.142, 0.01]} rotation-x={-0.13}>
        <Shape g={guitarBody(electric)} material={mat(body, { roughness: 0.22 })} />
        {electric ? (
          <>
            <Box size={[0.13, 0.14, 0.004]} position={[0.02, 0.17, front]} color={C.white} radius={0.002} shadow={false} />
            {[0.12, 0.17, 0.22].map((y) => (
              <Box key={y} size={[0.07, 0.014, 0.008]} position={[0, y, front + 0.004]} color="#1a1c20" shadow={false} />
            ))}
            {[0, 1].map((i) => (
              <Cyl key={i} r={0.011} h={0.012} position={[0.085, 0.09 + i * 0.035, front + 0.006]} rotation-x={Math.PI / 2} material={METAL} segments={18} shadow={false} />
            ))}
          </>
        ) : (
          <>
            <mesh geometry={discG(0.048)} material={mat('#1c140e')} position={[0, 0.3, front + 0.0005]} />
            <Shape g={ring(0.055, 0.004, 40, 6)} position={[0, 0.3, front]} color="#5d3b22" shadow={false} />
            <Box size={[0.14, 0.02, 0.01]} position={[0, 0.13, front + 0.004]} color="#3a2417" shadow={false} />
          </>
        )}
        <Box size={[0.05, 0.92 - neck0 + 0.06, 0.022]} position={[0, (neck0 + 0.92) / 2, front + 0.004]} color="#4a2f1e" radius={0.006} />
        {Array.from({ length: 9 }, (_, i) => (
          <Box key={i} size={[0.05, 0.002, 0.001]} position={[0, 0.88 - i * 0.045 - i * i * 0.0006, front + 0.0157]} material={METAL} shadow={false} />
        ))}
        <Box size={[0.07, 0.15, 0.016]} position={[0, 0.985, front - 0.004]} rotation-x={-0.12} color={electric ? '#d9b27c' : '#3a2417'} radius={0.006} />
        {[-1, 1].flatMap((s) => [0.95, 0.985, 1.02].map((y) => <Cyl key={`${s}${y}`} r={0.006} h={0.02} position={[s * 0.043, y, front - 0.006]} rotation-z={Math.PI / 2} material={METAL} segments={10} shadow={false} />))}
        {Array.from({ length: 6 }, (_, i) => (
          <Box key={i} size={[0.0012, 0.8, 0.0012]} position={[-0.0175 + i * 0.007, 0.53, front + 0.019]} color="#e6e7ea" shadow={false} />
        ))}
      </group>
    </group>
  )
}

/* ---------- game tables ---------- */

const BALLS = ['#f4d03f', '#2f5fc4', '#d43c36', '#5b3a8c', '#e0772a', '#2f8a4a', '#8a2f3a', '#17181b']
/** Billiard table: green cloth, wooden rim, six pockets, a rack of balls and two cues */
function Billiards({ v }: P) {
  const wood = bodyOf(v, '#6a4229')
  const cloth = v.opts.top ?? '#2f7d57'
  return (
    <group>
      {[-1, 1].flatMap((x) => [-1, 1].map((z) => <Box key={`${x}${z}`} size={[0.14, 0.62, 0.14]} position={[x * 0.98, 0.31, z * 0.48]} color={wood} radius={0.01} />))}
      <Box size={[2.3, 0.16, 1.24]} position={[0, 0.68, 0]} color={tint(wood, 0.85)} />
      <Box size={[2.24, 0.03, 1.12]} position={[0, 0.775, 0]} material={mat(cloth, { roughness: 1, finish: 'fabric' })} />
      {[-1, 1].map((s) => (
        <group key={s}>
          <Box size={[2.5, 0.07, 0.13]} position={[0, 0.8, s * 0.635]} color={wood} radius={0.015} />
          <Box size={[0.13, 0.07, 1.4]} position={[s * 1.185, 0.8, 0]} color={wood} radius={0.015} />
          <Box size={[2.2, 0.035, 0.03]} position={[0, 0.805, s * 0.558]} material={mat(cloth, { roughness: 1, finish: 'fabric' })} />
          <Box size={[0.03, 0.035, 1.09]} position={[s * 1.108, 0.805, 0]} material={mat(cloth, { roughness: 1, finish: 'fabric' })} />
        </group>
      ))}
      {[-1.09, 0, 1.09].flatMap((x) => [-1, 1].map((z) => <Cyl key={`${x}${z}`} r={0.055} h={0.004} position={[x, 0.836, z * (x ? 0.55 : 0.585)]} color="#0f1011" segments={28} shadow={false} />))}
      {[0, 1, 2, 3].flatMap((r) => Array.from({ length: r + 1 }, (_, i) => <Ball key={`${r}${i}`} r={0.0285} detail={2} position={[0.5 + r * 0.05, 0.819, (i - r / 2) * 0.058]} color={BALLS[(r * 3 + i) % BALLS.length]} />))}
      <Ball r={0.0285} detail={2} position={[-0.55, 0.819, 0.04]} color="#fbfaf5" />
      <Cyl r={0.013} rTop={0.006} h={1.4} position={[-0.42, 0.85, 0.36]} rotation={[0, 0.12, -Math.PI / 2 + 0.012]} color="#d9b27c" segments={14} />
      <Cyl r={0.013} rTop={0.006} h={1.4} position={[0.35, 0.85, -0.38]} rotation={[0, -0.09, Math.PI / 2 - 0.012]} color="#d9b27c" segments={14} />
    </group>
  )
}

/** Table tennis table: blue board with white lines, net, two bats; the ball bounces over the net while it is on */
function TableTennis({ v }: P) {
  const top = v.opts.top ?? '#2c5f94'
  const ball = useRef<THREE.Group>(null)
  useAmbient(v.on)
  useFrame(({ clock }) => {
    const b = ball.current
    if (!b || !v.on) return
    // Each stroke: up over the net, one bounce on the far side, on to the other bat
    const t = clock.elapsedTime / 0.75
    const side = Math.floor(t) % 2 ? -1 : 1
    const k = t % 1
    const x = side * (-1.35 + 2.7 * k)
    const h = k < 0.74 ? 0.36 * Math.sin((k / 0.74) * Math.PI) + 0.02 : 0.2 * Math.sin(((k - 0.74) / 0.26) * Math.PI * 0.6)
    b.position.set(x, 0.785 + Math.max(0.02, h), Math.sin(Math.floor(t) * 2.1) * 0.4 * (k - 0.5))
  })
  return (
    <group>
      {[-1, 1].map((s) => (
        <group key={s} position-x={s * 0.69}>
          <Box size={[1.36, 0.025, 1.525]} position-y={0.7475} material={mat(top, { roughness: 0.45 })} />
          {[-0.7525, 0, 0.7525].map((z) => (
            <Box key={z} size={[1.36, 0.001, z ? 0.02 : 0.005]} position={[0, 0.7606, z]} color={C.white} shadow={false} />
          ))}
          <Box size={[0.02, 0.001, 1.525]} position={[s * 0.67, 0.7606, 0]} color={C.white} shadow={false} />
          {[-0.55, 0.55].map((z) => (
            <Box key={z} size={[0.05, 0.735, 0.05]} position={[s * 0.25, 0.3675, z]} color="#3a3f45" />
          ))}
          <Box size={[0.05, 0.05, 1.15]} position={[s * 0.25, 0.1, 0]} color="#3a3f45" />
        </group>
      ))}
      <Box size={[0.006, 0.13, 1.7]} position={[0, 0.83, 0]} material={mat('#e9ecef', { opacity: 0.45 })} shadow={false} />
      <Box size={[0.01, 0.014, 1.7]} position={[0, 0.9, 0]} color={C.white} shadow={false} />
      {([[-1.05, 0.35, '#c8323c', 0.6], [1.0, -0.3, '#26282c', 2.4]] as const).map(([x, z, c, r]) => (
        <group key={x} position={[x, 0.768, z]} rotation-y={r}>
          <Cyl r={0.078} h={0.012} color={c} segments={32} />
          <Box size={[0.03, 0.014, 0.1]} position={[0, 0, 0.115]} color="#d9b27c" radius={0.006} />
        </group>
      ))}
      <group ref={ball} position={[0.3, 0.78, 0.2]}>
        <Ball r={0.02} detail={2} color="#ffffff" />
      </group>
    </group>
  )
}

const RODS = [
  { x: -0.525, n: 1, home: true }, { x: -0.375, n: 2, home: true }, { x: -0.225, n: 3, home: false }, { x: -0.075, n: 5, home: true },
  { x: 0.075, n: 5, home: false }, { x: 0.225, n: 3, home: true }, { x: 0.375, n: 2, home: false }, { x: 0.525, n: 1, home: false },
]
/** Table football: pitch, eight rods with red and blue players that swing back and forth while it is on */
function TableFootball({ v }: P) {
  const wood = bodyOf(v, '#26282c')
  const rods = useRef<THREE.Group>(null)
  const ball = useRef<THREE.Group>(null)
  useAmbient(v.on)
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    rods.current?.children.forEach((c, i) => {
      c.rotation.z = v.on ? Math.sin(t * (3 + (i % 3)) + i * 1.7) * 0.7 : 0
      c.position.z = v.on ? Math.sin(t * 1.3 + i * 2.2) * 0.05 : 0
    })
    if (ball.current && v.on) ball.current.position.set(Math.sin(t * 1.9) * 0.5, 0.79, Math.sin(t * 2.7 + 1) * 0.24)
  })
  return (
    <group>
      {[-1, 1].flatMap((x) => [-1, 1].map((z) => <Box key={`${x}${z}`} size={[0.09, 0.72, 0.09]} position={[x * 0.58, 0.36, z * 0.29]} color={wood} />))}
      <Box size={[1.22, 0.06, 0.66]} position={[0, 0.745, 0]} material={mat(v.opts.top ?? '#4a9a5c')} />
      <Box size={[0.006, 0.001, 0.64]} position={[0, 0.7756, 0]} color={C.white} shadow={false} />
      <Shape g={ring(0.1, 0.003, 40, 6)} position={[0, 0.7755, 0]} rotation-x={Math.PI / 2} color={C.white} shadow={false} />
      {[-1, 1].map((s) => (
        <group key={s}>
          <Box size={[1.36, 0.22, 0.035]} position={[0, 0.8, s * 0.35]} color={wood} radius={0.006} />
          <Box size={[0.035, 0.22, 0.7]} position={[s * 0.66, 0.8, 0]} color={wood} radius={0.006} />
          <Box size={[0.004, 0.07, 0.2]} position={[s * 0.641, 0.81, 0]} color="#0d0e10" shadow={false} />
        </group>
      ))}
      <group ref={rods}>
        {RODS.map(({ x, n, home }) => (
          <group key={x} position={[x, 0.87, 0]}>
            <Cyl r={0.007} h={1.04} rotation-x={Math.PI / 2} material={METAL} segments={12} />
            <Cyl r={0.016} h={0.11} position-z={(home ? 1 : -1) * 0.56} rotation-x={Math.PI / 2} color="#17181b" segments={16} />
            {Array.from({ length: n }, (_, i) => (
              <group key={i} position-z={(i - (n - 1) / 2) * (n === 1 ? 0 : 0.6 / n)}>
                <Box size={[0.022, 0.085, 0.034]} position-y={-0.032} color={home ? '#c8323c' : '#2f5fc4'} radius={0.008} />
                <Ball r={0.015} detail={1} position-y={0.02} color="#e2b595" />
              </group>
            ))}
          </group>
        ))}
      </group>
      <group ref={ball} position={[0.12, 0.79, 0.08]}>
        <Ball r={0.016} detail={2} color="#ffffff" />
      </group>
    </group>
  )
}

/** Game table: Item.variant 'billiards' (default), 'tennis' (table tennis), 'football' (table football). */
export const GameTable = ({ v }: P) => (v.opts.variant === 'tennis' ? <TableTennis v={v} /> : v.opts.variant === 'football' ? <TableFootball v={v} /> : <Billiards v={v} />)

/** Weight bench with a barbell on its rack */
export function WeightBench({ v }: P) {
  const pad = mat(bodyOf(v, '#26282c'), { finish: 'fabric', roughness: 0.8 })
  const plates: [number, number, string][] = [[0.6, 0.2, '#c8323c'], [0.645, 0.17, '#2f5fc4'], [0.685, 0.12, '#33363b']]
  return (
    <group>
      <Box size={[0.3, 0.07, 1.1]} position={[0, 0.44, 0.1]} material={pad} radius={0.03} />
      <Box size={[0.07, 0.06, 1.2]} position={[0, 0.37, 0.08]} color="#4b5056" />
      {[0.6, -0.42].map((z) => (
        <group key={z}>
          <Box size={[0.07, 0.36, 0.06]} position={[0, 0.2, z]} color="#4b5056" />
          <Box size={[0.5, 0.05, 0.07]} position={[0, 0.025, z]} color="#33363b" radius={0.01} />
        </group>
      ))}
      {[-0.42, 0.42].map((x) => (
        <group key={x}>
          <Box size={[0.06, 1.0, 0.06]} position={[x, 0.5, -0.5]} color="#4b5056" />
          <Box size={[0.07, 0.05, 0.4]} position={[x, 0.025, -0.45]} color="#33363b" />
          <Box size={[0.07, 0.03, 0.08]} position={[x, 0.96, -0.45]} color="#33363b" shadow={false} />
        </group>
      ))}
      <Box size={[0.84, 0.05, 0.05]} position={[0, 0.3, -0.5]} color="#4b5056" />
      <group position={[0, 1.0, -0.45]}>
        <Cyl r={0.014} h={1.6} rotation-z={Math.PI / 2} material={METAL} segments={16} />
        {[-1, 1].flatMap((s) => plates.map(([x, r, c]) => <Cyl key={`${s}${x}`} r={r} h={0.034} position-x={s * x} rotation-z={Math.PI / 2} color={c} segments={40} />))}
      </group>
    </group>
  )
}

/* ---------- small helpers of the house ---------- */

/** Infrared remote hub (on a shelf): a glossy puck; when it sends a command, rings of light run out of it. */
export function IrBlaster({ v }: P) {
  const live = !v.bound || !v.unavailable
  const sent = useRecent(v.main?.last_changed, 3500) && v.bound
  const led = useLitMaterial('#4b5056', live, sent ? '#ff5d73' : '#cfe0ff', sent ? 1 : 0.4, 2)
  const waves = useRef<THREE.Group>(null)
  useAmbient(sent)
  useFrame(({ clock }) => {
    waves.current?.children.forEach((c, i) => {
      const k = (clock.elapsedTime * 0.9 + i / 3) % 1
      c.scale.setScalar(0.6 + k * 5)
      ;((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.5
    })
  })
  return (
    <group>
      <Shape g={lathe('ir-puck', [[0, 0], [0.036, 0], [0.042, 0.006], [0.043, 0.02], [0.036, 0.034], [0.02, 0.04], [0, 0.041]], 40)} material={mat(bodyOf(v, '#141518'), { roughness: 0.12 })} />
      <mesh geometry={torusG(0.0425, 0.0012, 44)} material={led} position-y={0.012} rotation-x={Math.PI / 2} />
      {sent && (
        <group ref={waves} position-y={0.03}>
          {WAVES.map((i) => (
            <mesh key={i} geometry={torusG(0.06, 0.0016, 40)} rotation-x={Math.PI / 2} {...AID}>
              <meshBasicMaterial color="#ff5d73" transparent opacity={0} depthWrite={false} toneMapped={false} />
            </mesh>
          ))}
        </group>
      )}
    </group>
  )
}

/** Indoor garden: herbs in a tray of water under a grow light on a stand (its light: roomLights.ts). */
export function SmartGarden({ v }: P) {
  const lights = entitiesOf(v).find((e) => domainOf(e.entity_id) === 'light')
  const lit = lights ? isActive(lights) : v.on
  const lamp = useLitMaterial('#e2e4e7', lit, '#ffe3f4', 1, 1.9)
  const body = bodyOf(v, C.white)
  const herbs = leafCloud('smart-garden', [[-0.14, 0.17, 0, 0.055], [-0.045, 0.19, 0.01, 0.062], [0.05, 0.165, -0.005, 0.052], [0.14, 0.185, 0.005, 0.06]], { n: 210, size: 0.042, colors: ['#5f9a4a', '#7db45a', '#3f7d42', '#8cbf62'], seed: 12 })
  return (
    <group>
      <Box size={[0.42, 0.095, 0.16]} position={[0, 0.0475, 0]} color={body} radius={0.02} />
      <Box size={[0.38, 0.006, 0.12]} position={[0, 0.096, 0]} color="#3a3f45" shadow={false} />
      {[-0.14, -0.045, 0.05, 0.14].map((x) => (
        <Cyl key={x} r={0.026} h={0.012} position={[x, 0.101, 0]} color="#4a3a2c" segments={24} shadow={false} />
      ))}
      <Leaves g={herbs} />
      {[-0.195, 0.195].map((x) => (
        <Cyl key={x} r={0.007} h={0.31} position={[x, 0.24, 0]} material={METAL} segments={14} />
      ))}
      <Box size={[0.42, 0.022, 0.11]} position={[0, 0.4, 0]} color={body} radius={0.01} />
      <Box size={[0.38, 0.003, 0.08]} position={[0, 0.3885, 0]} material={lamp} shadow={false} />
    </group>
  )
}

/** Stand mixer: the hook circles in the steel bowl while it runs. */
export function StandMixer({ v }: P) {
  const on = !v.unavailable && atWork(v)
  const body = mat(bodyOf(v, '#b8423c'), { roughness: 0.18 })
  const hook = useRef<THREE.Group>(null)
  const shake = useTremble(on, 0.0008)
  useAmbient(on)
  useFrame(({ clock }) => {
    const g = hook.current
    if (!g || !on) return
    const a = clock.elapsedTime * 5
    g.position.set(Math.cos(a) * 0.022, 0, Math.sin(a) * 0.022)
    g.rotation.y = -a * 2.4
  })
  return (
    <group ref={shake}>
      <Box size={[0.2, 0.03, 0.33]} position={[0, 0.02, 0]} material={body} radius={0.014} />
      <Box size={[0.1, 0.2, 0.09]} position={[0, 0.13, -0.11]} material={body} radius={0.03} />
      <Shape g={lathe('mixer-head', [[0, -0.17], [0.035, -0.165], [0.055, -0.14], [0.06, -0.08], [0.062, 0.06], [0.055, 0.12], [0.04, 0.155], [0, 0.165]], 36)} position={[0, 0.275, 0.01]} rotation-x={Math.PI / 2} material={body} />
      <Cyl r={0.03} h={0.03} position={[0, 0.272, 0.178]} rotation-x={Math.PI / 2} material={METAL} segments={28} />
      <Shape g={lathe('mixer-bowl', [[0, 0], [0.05, 0], [0.055, 0.012], [0.075, 0.03], [0.095, 0.075], [0.1, 0.13], [0.104, 0.135], [0.099, 0.137], [0.092, 0.08], [0.07, 0.03], [0, 0.014]], 40)} position={[0, 0.035, 0.07]} material={mat('#d3d6da', { metalness: 0.5, roughness: 0.22 })} />
      <Cyl r={0.078} h={0.004} position={[0, 0.085, 0.07]} color="#f1e6d0" segments={32} shadow={false} />
      <group position={[0, 0, 0.07]}>
        <group ref={hook}>
          <Shape g={tube('mixer-hook', [[0, 0.22, 0], [0, 0.16, 0], [0.026, 0.12, 0], [0.012, 0.085, 0.02], [-0.022, 0.075, 0]], 0.006, 24, 8)} material={METAL} />
        </group>
      </group>
      <Cyl r={0.012} h={0.012} position={[0.064, 0.262, -0.05]} rotation-z={Math.PI / 2} color="#1a1c20" segments={20} shadow={false} />
    </group>
  )
}
