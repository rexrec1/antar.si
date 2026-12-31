import { useMemo } from 'react'
import * as THREE from 'three'
import { domainOf, num } from '@/ha/derive'
import { keyName } from '@/ha/words'
import { PetBody } from '../PetBody'
import { restState } from '../petAnim'
import { petKey, usePetLive } from '../petLive'
import { petLook, type Species } from '../petModel'
import { basinPlane, useBasin } from './basin'
import { entitiesOf } from './common'
import { Glow, Spin, useLitMaterial } from './effects'
import { C } from './palette'
import { Ball, Box, Cyl, lathe, mat, Shape, shape, tube } from './primitives'
import type { Visual } from './visual'

/*
 * Pets and their items. The cat and dog items are the animal's home (its favorite spot); in view mode Pets.tsx animates
 * the animal and walks it around, and this component draws nothing. In edit mode, in thumbnails and in the ghost the animal
 * sits in place (dragged like an item). Items: cat bed, dog bed, food and water bowl, litter box, cat tree, dog house,
 * toy. Pastel and simple like toys.
 */

type P = { v: Visual }

const SIT_CAT = restState({ sit: 1, tailUp: 0.3, seed: 1.3, lookYaw: 0.25, lookPitch: 0.1 })
const SIT_DOG = restState({ sit: 1, tailUp: 0.4, seed: 2.1, lookYaw: -0.2, lookPitch: 0.05, tongue: true })

function PetFigure({ species, v }: { species: Species; v: Visual }) {
  const key = v.at ? petKey(v.at) : null
  const live = usePetLive((s) => key != null && s.keys.includes(key))
  const look = petLook(species, v.opts.variant)
  if (live && !v.edit) return null
  // pickable for dragging in edit mode (in view mode the live animal is picked by the hit box in Pets.tsx)
  return <PetBody look={look} pose={species === 'cat' ? SIT_CAT : SIT_DOG} pick />
}

/** Cat: live in view mode (Pets.tsx), sits in place in edit mode. Coat from Item.variant (tabby, black, white, gray). */
export function Cat({ v }: P) {
  return <PetFigure species="cat" v={v} />
}

/** Dog: live in view mode (Pets.tsx), sits in place in edit mode. Breed from Item.variant (golden, labrador, terrier, dalmatian). */
export function Dog({ v }: P) {
  return <PetFigure species="dog" v={v} />
}

const bedColor = (v: Visual, def: string) => v.opts.body ?? def
const soft = (hex: string, k: number) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`
const lighter = (hex: string, t: number) => `#${new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), t).getHexString()}`

/** Upholstery of the pet beds; plush: a lighter, fluffy cushion */
const cover = (c: string) => mat(c, { roughness: 0.96, finish: 'fabric' })
/** A cushion of revolution with a dimple where the pet lies */
const cushion = (r: number) => lathe(`pet-cushion-${r}`, [[0, 0.03], [r * 0.4, 0.034], [r * 0.75, 0.052], [r * 0.93, 0.05], [r, 0.03], [r * 0.97, 0.005], [0, 0]], 36)
/** Puffy rim of a round bed, drawn in by its seams */
const puffy = () =>
  shape('cat-bed-rim', () => {
    const g = new THREE.TorusGeometry(0.205, 0.075, 16, 96)
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const a = Math.atan2(p.getY(i), p.getX(i))
      const k = 1 - 0.13 * Math.exp(-(((((a / Math.PI) * 6 + 12) % 1) - 0.5) ** 2) / 0.006)
      const [cx, cy] = [Math.cos(a) * 0.205, Math.sin(a) * 0.205]
      p.setXYZ(i, cx + (p.getX(i) - cx) * k, cy + (p.getY(i) - cy) * k, p.getZ(i) * k)
    }
    g.computeVertexNormals()
    return g
  })

/** Cat bed (Ø 55 cm): round puffy rim with a soft cushion inside. Color from Item.body. */
export function CatBed({ v }: P) {
  const c = bedColor(v, '#c9c2b7')
  return (
    <group>
      <Cyl r={0.255} h={0.05} position={[0, 0.03, 0]} material={cover(soft(c, 0.86))} segments={36} />
      <Shape g={puffy()} material={cover(c)} position={[0, 0.085, 0]} rotation-x={-Math.PI / 2} />
      <Shape g={cushion(0.19)} material={cover(lighter(c, 0.5))} position={[0, 0.05, 0]} />
    </group>
  )
}

/** Dog bed (95 × 70 cm): low base, puffy rim on three sides, low front, cushion inside. Color from Item.body. */
export function DogBed({ v }: P) {
  const c = bedColor(v, '#93a195')
  const rim = cover(c)
  return (
    <group>
      <Box size={[0.95, 0.07, 0.7]} position={[0, 0.035, 0]} material={cover(soft(c, 0.82))} radius={0.03} />
      <Box size={[0.95, 0.2, 0.15]} position={[0, 0.12, -0.27]} material={rim} radius={0.07} />
      <Box size={[0.14, 0.17, 0.62]} position={[-0.405, 0.105, 0.02]} material={rim} radius={0.065} />
      <Box size={[0.14, 0.17, 0.62]} position={[0.405, 0.105, 0.02]} material={rim} radius={0.065} />
      <Box size={[0.68, 0.09, 0.12]} position={[0, 0.075, 0.285]} material={rim} radius={0.04} />
      <Box size={[0.68, 0.06, 0.46]} position={[0, 0.08, 0.0]} material={cover(lighter(c, 0.55))} radius={0.028} />
      {/* bone-shaped pillow at the back */}
      <group position={[0, 0.15, -0.14]} rotation-x={-0.5}>
        <Box size={[0.2, 0.06, 0.075]} material={cover('#ece5d8')} radius={0.028} />
        {[-1, 1].flatMap((x) => [-1, 1].map((y) => <Ball key={`${x}${y}`} r={0.04} position={[x * 0.105, 0, y * 0.028]} scale={[1, 0.75, 1]} material={cover('#ece5d8')} shadow={false} />))}
      </group>
    </group>
  )
}

const steel = () => mat('#cdd1da', { metalness: 0.55, roughness: 0.3 })

/** Profile of a bowl: up its outside, over the rim, down to its floor */
const BOWL: [number, number][] = [[0.062, 0.006], [0.0705, 0.03], [0.0785, 0.053], [0.08, 0.0555], [0.0785, 0.0572], [0.0755, 0.0555], [0.072, 0.045], [0.066, 0.024], [0.06, 0.019], [0, 0.018]]

/** The water in a bowl */
function BowlWater() {
  const m = useBasin({ half: [0.0735, 0], deep: 0.03, wall: '#c4cad2', take: [17, 4, 2.6], body: '#8fbcc8', still: 0.45, moved: 0.45, size: 0.07 }, false)
  return <mesh position={[0, 0.0495, 0]} geometry={basinPlane([0.0735, 0])} material={m} receiveShadow />
}

/** Single bowl: stainless steel with a colored base ring; food or water inside. */
function Bowl({ x, kind, ring, s = 1 }: { x: number; kind: 'food' | 'water'; ring: string; s?: number }) {
  return (
    <group position={[x, 0, 0]} scale={s}>
      <Cyl r={0.075} rTop={0.085} h={0.012} position={[0, 0.006, 0]} color={ring} segments={28} />
      <Shape g={lathe('pet-bowl', BOWL, 36)} material={steel()} />
      {kind === 'food' ? (
        <>
          <Ball r={0.062} position={[0, 0.048, 0]} scale={[1, 0.22, 1]} color="#b98048" detail={2} shadow={false} />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Ball key={i} r={0.008} position={[Math.cos(i * 1.7) * 0.03, 0.06, Math.sin(i * 1.7) * 0.03]} color={i % 2 ? '#a36d3a' : '#c98d55'} detail={0} shadow={false} />
          ))}
        </>
      ) : (
        <BowlWater />
      )}
    </group>
  )
}

/** Food and water bowl: double (food and water on a tray), food only or water only (Item.variant). Base color from Item.body. */
export function PetBowl({ v }: P) {
  const ring = bedColor(v, '#3b4148')
  const kind = v.opts.variant ?? 'double'
  if (kind === 'double')
    return (
      <group>
        <Box size={[0.42, 0.02, 0.22]} position={[0, 0.01, 0]} color={ring} radius={0.01} />
        <group position={[0, 0.02, 0]}>
          <Bowl x={-0.1} kind="food" ring={soft(ring, 0.9)} />
          <Bowl x={0.1} kind="water" ring={soft(ring, 0.9)} />
        </group>
      </group>
    )
  return <Bowl x={0} kind={kind === 'water' ? 'water' : 'food'} ring={ring} s={1.15} />
}

/** Litter box: open (rimmed tray, litter, scoop) or covered (domed, flap at the front). Color from Item.body. */
export function LitterBox({ v }: P) {
  const c = bedColor(v, '#c9c5bc')
  if (v.opts.variant === 'robot') return <LitterRobot v={v} />
  if (v.opts.variant === 'covered')
    return (
      <group>
        <Box size={[0.5, 0.14, 0.4]} position={[0, 0.07, 0]} color={c} radius={0.03} />
        <Box size={[0.48, 0.24, 0.38]} position={[0, 0.25, 0]} color={lighter(c, 0.35)} radius={0.1} />
        <Box size={[0.2, 0.18, 0.012]} position={[0, 0.2, 0.19]} color={soft(c, 0.8)} radius={0.05} />
        <Box size={[0.08, 0.02, 0.02]} position={[0, 0.35, 0.19]} color={soft(c, 0.7)} radius={0.008} />
      </group>
    )
  return (
    <group>
      <Box size={[0.5, 0.12, 0.4]} position={[0, 0.06, 0]} color={c} radius={0.03} />
      <Box size={[0.44, 0.02, 0.34]} position={[0, 0.105, 0]} color="#ecdfc2" radius={0.01} shadow={false} />
      <Box size={[0.54, 0.035, 0.44]} position={[0, 0.13, 0]} color={soft(c, 0.88)} radius={0.017} />
      <Box size={[0.07, 0.008, 0.1]} position={[0.31, 0.004, 0.08]} color={soft(c, 0.75)} radius={0.003} />
    </group>
  )
}

/** A globe with a round opening towards +z and four ribs, so its turning can be seen */
const DRUM_R = 0.245
const drum = () => {
  const open = 0.62
  const at = (a: number, r = DRUM_R): [number, number] => [Math.sin(a) * r, Math.cos(a) * r]
  const out = Array.from({ length: 19 }, (_, i) => at(open + ((Math.PI - open) * i) / 18))
  return lathe('litter-drum', [...out, ...[...out].reverse().map(([r, y]): [number, number] => [r * 0.93, y * 0.93])], 40)
}
const CLEANING = /^(cleaning|ccp|emptying|in[ _]progress|on)$/i
const NEEDS_YOU = /^(error|problem|paused|dfs|df[12]|.*full.*|.*jam.*)$/i

/**
 * Self-cleaning litter box (56 x 48 cm, 72 cm tall): a globe on a base with the waste drawer. While it cleans, the globe
 * turns and the light in front is amber; blue when it is ready, red when it waits for someone (drawer full, stuck).
 */
function LitterRobot({ v }: P) {
  const c = bedColor(v, '#c9c5bc')
  const all = entitiesOf(v)
  const cleaning = v.bound ? all.some((e) => CLEANING.test(e.state) && domainOf(e.entity_id) !== 'switch') : v.on
  const full = all.some((e) => NEEDS_YOU.test(e.state) || (domainOf(e.entity_id) === 'sensor' && /waste|drawer|odpad|predal|abfall|schublade|residuo|atik|dechet|rifiuti/.test(`${keyName(e.entity_id)} ${e.entity_id}`) && (num(e.state) ?? 0) >= 90))
  const led = useLitMaterial('#9aa0ab', v.bound && !v.unavailable, cleaning ? C.sun : full ? C.alarm : C.cool, 1, 2)
  const shell = lighter(c, 0.45)
  return (
    <group>
      <Box size={[0.52, 0.2, 0.44]} position={[0, 0.1, 0]} color={c} radius={0.05} />
      <Box size={[0.36, 0.11, 0.012]} position={[0, 0.095, 0.219]} color={soft(c, 0.9)} radius={0.01} shadow={false} />
      <Box size={[0.1, 0.012, 0.012]} position={[0, 0.13, 0.228]} color={soft(c, 0.7)} radius={0.005} shadow={false} />
      <Box size={[0.14, 0.008, 0.004]} position={[0, 0.176, 0.221]} material={led} shadow={false} />
      <group position={[0, 0.45, 0]} scale={[1, 1, 0.9]}>
        <Spin speed={cleaning ? 0.9 : 0}>
          <Shape g={drum()} rotation-x={Math.PI / 2} color={shell} />
          {[0, 1, 2, 3].map((i) => (
            <group key={i} rotation-z={(i * Math.PI) / 2}>
              <Box size={[0.035, 0.012, 0.26]} position={[0, DRUM_R - 0.004, -0.02]} color={soft(shell, 0.86)} radius={0.005} shadow={false} />
            </group>
          ))}
          <mesh position={[0, 0, Math.cos(0.62) * DRUM_R]} geometry={shape('litter-rim', () => new THREE.TorusGeometry(Math.sin(0.62) * DRUM_R, 0.011, 10, 48))} material={mat(soft(c, 0.62))} />
        </Spin>
        <Cyl r={0.19} rTop={0.205} h={0.07} position={[0, -0.12, 0]} color="#e2d3b2" segments={32} shadow={false} />
      </group>
      <Box size={[0.3, 0.05, 0.05]} position={[0, 0.215, 0.2]} color={soft(c, 0.82)} radius={0.02} shadow={false} />
      {v.bound && !v.unavailable && v.night && <Glow position={[0, 0.176, 0.25]} color={cleaning ? C.sun : full ? C.alarm : C.cool} opacity={0.35} size={0.2} />}
    </group>
  )
}

/** Cat tree (1.25 m): carpeted base, sisal posts, a platform and a little house in the middle, a rimmed bed on top, a dangling ball. */
export function CatTree({ v }: P) {
  const c = bedColor(v, '#efe4cf')
  const sisal = mat('#d8bb88', { roughness: 0.95 })
  return (
    <group>
      <Box size={[0.55, 0.05, 0.55]} position={[0, 0.025, 0]} color={c} radius={0.02} />
      <Cyl r={0.05} h={0.68} position={[0.12, 0.39, -0.1]} material={sisal} segments={16} />
      <Box size={[0.32, 0.26, 0.3]} position={[-0.1, 0.18, 0.08]} color={soft(c, 0.94)} radius={0.04} />
      <Cyl r={0.07} h={0.012} position={[-0.1, 0.18, 0.231]} rotation-x={Math.PI / 2} color="#2b2926" segments={20} shadow={false} />
      <Cyl r={0.2} h={0.04} position={[0.04, 0.72, 0.06]} color={c} segments={28} />
      <Cyl r={0.045} h={0.48} position={[0, 0.97, -0.02]} material={sisal} segments={16} />
      <Cyl r={0.24} h={0.05} position={[0, 1.215, 0]} color={c} segments={28} />
      <mesh position={[0, 1.255, 0]} rotation-x={-Math.PI / 2} material={mat(soft(c, 0.95))} castShadow>
        <torusGeometry args={[0.2, 0.04, 8, 28]} />
      </mesh>
      <Cyl r={0.003} h={0.18} position={[0.2, 0.61, 0.16]} color="#8d93ae" segments={4} shadow={false} />
      <Ball r={0.03} position={[0.2, 0.5, 0.16]} color={C.terracotta} detail={2} />
    </group>
  )
}

/** Dog house (90 × 100 cm): boarded wooden body on a dark base, low pitched dark roof, a round-topped door, a bone plaque beside it. */
export function DogHouse({ v }: P) {
  const wood = bedColor(v, '#dcb98c')
  const body = mat(wood, { roughness: 0.62, finish: 'wood' })
  const dark = '#33373b'
  const cream = '#ece5d8'
  return (
    <group>
      <Box size={[0.84, 0.06, 0.92]} position={[0, 0.03, 0]} color={dark} radius={0.01} />
      {/* walls of boards */}
      {[0, 1, 2, 3, 4].map((i) => (
        <group key={i} position={[0, 0.115 + i * 0.112, 0]}>
          {[-1, 1].map((x) => (
            <Box key={x} size={[0.03, 0.104, 0.84]} position={[x * 0.385, 0, 0]} material={body} radius={0.004} />
          ))}
          <Box size={[0.76, 0.104, 0.03]} position={[0, 0, -0.405]} material={body} radius={0.004} />
          <Box size={[0.76, 0.104, 0.03]} position={[0, 0, 0.405]} material={body} radius={0.004} />
        </group>
      ))}
      <Box size={[0.3, 0.32, 0.02]} position={[-0.1, 0.22, 0.416]} color="#171513" shadow={false} />
      <Cyl r={0.15} h={0.02} position={[-0.1, 0.38, 0.416]} rotation-x={Math.PI / 2} color="#171513" segments={36} shadow={false} />
      <Box size={[0.34, 0.03, 0.05]} position={[-0.1, 0.075, 0.43]} color={dark} shadow={false} />
      {/* shed roof: high at the front */}
      <Box size={[0.76, 0.12, 0.02]} position={[0, 0.7, 0.405]} material={body} shadow={false} />
      {[-1, 1].map((x) => (
        <Shape key={x} g={shedSide()} position={[x * 0.385, 0.62, 0]} material={body} />
      ))}
      <Box size={[0.94, 0.045, 1.06]} position={[0, 0.735, 0.01]} rotation-x={-0.17} color={dark} radius={0.01} />
      <group position={[0.23, 0.42, 0.428]}>
        <Box size={[0.11, 0.024, 0.012]} color={cream} radius={0.006} shadow={false} />
        {[-1, 1].flatMap((x) => [-1, 1].map((y) => <Ball key={`${x}${y}`} r={0.016} position={[x * 0.056, y * 0.011, 0]} scale={[1, 1, 0.5]} color={cream} detail={2} shadow={false} />))}
      </group>
    </group>
  )
}
/** Wedge under the dog house's sloped roof */
const shedSide = () =>
  shape('doghouse-side', () => {
    const s = new THREE.Shape([new THREE.Vector2(-0.42, 0), new THREE.Vector2(0.42, 0), new THREE.Vector2(0.42, 0.145), new THREE.Vector2(-0.42, 0)])
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: false })
    g.translate(0, 0, -0.015)
    g.rotateY(-Math.PI / 2)
    return g
  })

/** Toy: tennis ball, bone or plush mouse (Item.variant). */
export function PetToy({ v }: P) {
  const kind = v.opts.variant ?? 'ball'
  const toy = useMemo(() => mat(kind === 'ball' ? '#b9cf5a' : kind === 'bone' ? '#efe4cf' : '#a5a39e', { roughness: 0.95, finish: kind === 'bone' ? 'plain' : 'fabric' }), [kind])
  if (kind === 'bone')
    return (
      <group position={[0, 0.025, 0]} rotation-y={0.4}>
        <Cyl r={0.018} h={0.12} rotation-z={Math.PI / 2} material={toy} segments={12} />
        {[-0.065, 0.065].map((x) => [-0.016, 0.016].map((z) => <Ball key={`${x}${z}`} r={0.022} position={[x, 0, z]} material={toy} detail={1} />))}
      </group>
    )
  if (kind === 'mouse')
    return (
      <group position={[0, 0.03, 0]}>
        <Ball r={0.035} scale={[0.8, 0.75, 1.3]} material={toy} detail={2} />
        <Ball r={0.014} position={[-0.016, 0.024, 0.025]} color="#f2b8c6" detail={1} shadow={false} />
        <Ball r={0.014} position={[0.016, 0.024, 0.025]} color="#f2b8c6" detail={1} shadow={false} />
        <Ball r={0.006} position={[0, 0.002, 0.046]} color="#e58f8f" detail={0} shadow={false} />
        <Cyl r={0.003} h={0.09} position={[0, -0.015, -0.08]} rotation-x={Math.PI / 2 - 0.2} color="#e58f8f" segments={4} shadow={false} />
      </group>
    )
  return (
    <group position={[0, 0.045, 0]}>
      <Ball r={0.045} material={toy} detail={3} />
      {/* the seam of a tennis ball */}
      <Shape
        g={tube(
          'tennis-seam',
          Array.from({ length: 33 }, (_, i) => {
            const a = (i / 32) * Math.PI * 2
            const y = 0.62 * Math.sin(2 * a)
            const r = Math.sqrt(1 - y * y)
            return [0.0445 * r * Math.cos(a), 0.0445 * y, 0.0445 * r * Math.sin(a)] as [number, number, number]
          }),
          0.0022,
          96,
          5,
        )}
        color="#f1efe6"
        shadow={false}
      />
    </group>
  )
}
