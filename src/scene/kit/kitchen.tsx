import { useFrame } from '@react-three/fiber'
import { Fragment, type ReactNode, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { domainOf, isActive, lightColor, lightLevel } from '@/ha/derive'
import { CATALOG } from '@/model/catalog'
import { interiorOf } from '@/model/containers'
import { SINK_W } from '@/model/counter'
import { WALL_H } from '@/model/geometry'
import { builtIn, cabinetSections, type Run, runsOf, type Section, type Taken, UNIT_D, WALL_UNIT_Y, type WallUnit, wallSections, wallUnitHeight } from '@/model/kitchen'
import { entitiesOfUnit, lampOfKitchen, unitState } from '@/model/kitchenMachines'
import type { Item, ItemKind, Kitchen } from '@/model/types'
import { BLACK, Body, Bottle, BuiltInOven, Carcass, DishRacks, Dishes, Front, FrontDoor, FrontDrawer, frontLook, type FrontLook, GlassDoor, handleless, metalOf, OvenPanel, partOpen, shade, steelBright, steelPanel, T, useLinger } from './cabinet'
import { AID, entitiesOf } from './common'
import { useCooks } from './cooking'
import { Glow, Mist, StripGlow, useAmbient, useEased, useLitMaterial, Wash } from './effects'
import { OnWall } from './OnWall'
import { C } from './palette'
import { Ball, Box, Cyl, mat, shape, Shape } from './primitives'
import { puffTexture } from './textures'
import { contactOpen, DONE_LIGHT, gainOf, type Visual, working } from './visual'

/*
 * Kitchens out of elements (model/kitchen.ts): counter, island, wall cabinets, tall cabinets, hoods, and the cooker, the sink and
 * the fridge that stand by themselves. A row is drawn in its own frame: length along x, fronts towards +z, back at z = -0.3.
 * The worktop's surface is at 0.91 m everywhere, so the pieces stand next to each other without a step.
 */

type P = { v: Visual }

/** Surface of the worktop, its thickness, and the plane of the fronts (m) */
const TOP = 0.91
const THICK = 0.04
const F = UNIT_D / 2 + T / 2 - 0.001
/** Bottom of the base cabinets' fronts; their tops: below the channel one reaches into, or right under the worktop */
const F0 = 0.088
const F1 = (look: FrontLook) => (handleless(look) ? 0.838 : 0.866)
/** Fronts of three drawers, from the bottom */
const drawerRows = (look: FrontLook): [number, number][] =>
  handleless(look)
    ? [[F0, 0.348], [0.348, 0.609], [0.637, F1(look)]]
    : [[F0, 0.374], [0.374, 0.663], [0.663, F1(look)]]

const steelBowl = mat('#c3c8d1', { roughness: 0.42, metalness: 0.15 })

/* ---------- worktop ---------- */

/** Front and back edge of the sink's bowl */
const BOWL = { z0: -0.18, z1: 0.22, deep: 0.19 }

/**
 * Worktop from a to b, as deep as its cabinets and a little more, with a hole for the bowl of every sink (its middle and width);
 * behind: how far it goes on behind them (an island). The pieces lie in one plane without an edge between them; along the free
 * front (nose) runs a rounded one.
 */
function Worktop({ a, b, color, sinks = [], metal, behind = 0, nose = [a, b] }: { a: number; b: number; color: string; sinks?: [number, number][]; metal: THREE.Material; behind?: number; nose?: [number, number] }) {
  const edge = 0.016
  const [back, front] = [-0.31 - behind, 0.31 - edge]
  const y = TOP - THICK / 2
  const plates: [number, number][] = []
  let from = a
  for (const [x, w] of [...sinks].sort((p, q) => p[0] - q[0])) {
    plates.push([from, x - w / 2])
    from = x + w / 2
  }
  plates.push([from, b])
  const plate = (x0: number, x1: number, z0: number, z1: number) =>
    x1 - x0 > 0.002 && <Box key={`${x0},${z0}`} sharp size={[x1 - x0, THICK, z1 - z0]} position={[(x0 + x1) / 2, y, (z0 + z1) / 2]} color={color} />
  return (
    <group>
      {plates.map(([x0, x1]) => plate(x0, x1, back, front))}
      <Box size={[nose[1] - nose[0], THICK, edge]} position={[(nose[0] + nose[1]) / 2, y, 0.31 - edge / 2]} color={color} />
      {sinks.map(([x, w]) => (
        <Fragment key={x}>
          {plate(x - w / 2, x + w / 2, back, BOWL.z0)}
          {plate(x - w / 2, x + w / 2, BOWL.z1, front)}
          <Bowl x={x} w={w} />
          <Tap x={x} metal={metal} />
        </Fragment>
      ))}
    </group>
  )
}

/** A steel bowl let into the worktop: bottom, four sides, drain, a thin rim */
function Bowl({ x, w }: { x: number; w: number }) {
  const { z0, z1, deep } = BOWL
  const d = z1 - z0
  return (
    <group position={[x, TOP, (z0 + z1) / 2]}>
      <Box size={[w - 0.02, 0.01, d - 0.02]} position={[0, -deep, 0]} material={steelBowl} shadow={false} />
      {[-1, 1].map((s) => (
        <Fragment key={s}>
          <Box size={[0.01, deep, d]} position={[s * (w / 2 - 0.005), -deep / 2, 0]} material={steelBowl} shadow={false} />
          <Box size={[w, deep, 0.01]} position={[0, -deep / 2, s * (d / 2 - 0.005)]} material={steelBowl} shadow={false} />
          <Box size={[0.014, 0.005, d + 0.028]} position={[s * (w / 2 + 0.007), 0.0025, 0]} material={steelBright} shadow={false} />
          <Box size={[w + 0.028, 0.005, 0.014]} position={[0, 0.0025, s * (d / 2 + 0.007)]} material={steelBright} shadow={false} />
        </Fragment>
      ))}
      <Cyl r={0.032} h={0.006} position={[0, -deep + 0.008, 0]} color={C.inkSoft} segments={18} shadow={false} />
    </group>
  )
}

/** Gooseneck tap behind the bowl: body, arc, spout pointing down, lever at its side */
function Tap({ x, metal }: { x: number; metal: THREE.Material }) {
  const arc = shape('tap-arc', () => new THREE.TorusGeometry(0.095, 0.013, 10, 24, Math.PI).rotateY(-Math.PI / 2))
  return (
    <group position={[x, TOP, -0.245]}>
      <Cyl r={0.025} h={0.03} position={[0, 0.015, 0]} material={metal} segments={18} />
      <Cyl r={0.013} h={0.27} position={[0, 0.165, 0]} material={metal} segments={14} />
      <Shape g={arc} position={[0, 0.3, 0.095]} material={metal} />
      <Cyl r={0.013} h={0.06} position={[0, 0.27, 0.19]} material={metal} segments={14} />
      <Cyl r={0.016} h={0.012} position={[0, 0.24, 0.19]} color={C.inkSoft} segments={14} shadow={false} />
      <Box size={[0.012, 0.012, 0.09]} position={[0.03, 0.13, 0.02]} rotation={[0.35, 0.5, 0]} material={metal} />
    </group>
  )
}

/* ---------- hob ---------- */

/** A cooking zone: a thin ring in the glass, glowing while the hob is on */
function Zone({ x, y, z, r, on, level = 0.9 }: { x: number; y: number; z: number; r: number; on: boolean; level?: number }) {
  const lit = useLitMaterial('#5d636d', on, '#ff5a2a', level, 2.4)
  const band = on ? 0.05 : 0.006
  const g = shape(`zone-${r},${band}`, () => new THREE.RingGeometry(r - band, r, 40).rotateX(-Math.PI / 2))
  return <Shape g={g} position={[x, y, z]} material={on ? lit : mat('#5d636d')} shadow={false} />
}

/** An induction hob, its glass lying on the surface (y): two zones glow and a pot steams while it is on */
function Hob({ x = 0, y, w, d = 0.5, on }: { x?: number; y: number; w: number; d?: number; on: boolean }) {
  const s = w > 0.7 ? 0.24 : 0.145
  const top = y + 0.0065
  return (
    <group position-x={x}>
      <Box size={[w, 0.006, d]} position={[0, y + 0.003, 0]} material={BLACK} shadow={false} />
      <Zone x={-s} y={top} z={-0.12} r={0.1} on={on} />
      <Zone x={s} y={top} z={0.1} r={0.1} on={on} level={0.6} />
      <Zone x={s} y={top} z={-0.13} r={0.075} on={false} />
      <Zone x={-s} y={top} z={0.12} r={0.075} on={false} />
      {[-0.05, -0.017, 0.017, 0.05].map((k) => (
        <Box key={k} size={[0.014, 0.0015, 0.004]} position={[k, top, d / 2 - 0.025]} color="#7d838c" shadow={false} />
      ))}
      <group position={[-s, y + 0.006, -0.12]}>
        <Cyl r={0.085} h={0.11} position={[0, 0.055, 0]} material={steelBright} segments={28} />
        <Cyl r={0.088} h={0.008} position={[0, 0.114, 0]} material={steelBright} segments={28} shadow={false} />
        <Ball r={0.013} position={[0, 0.127, 0]} color={C.ink} detail={2} shadow={false} />
        <Mist active={on} y={0.13} size={0.55} />
      </group>
    </group>
  )
}

/* ---------- hoods ---------- */

/** Steam drawn up into a hood from the hob below, its opening w wide at the height y: soft puffs, narrower the higher they are */
export function HoodSteam({ runs, y, w = 0.52, z = 0 }: { runs: boolean; y: number; w?: number; z?: number }) {
  const steam = useRef<THREE.Group>(null)
  useAmbient(runs)
  useFrame(({ clock }) => {
    steam.current?.children.forEach((c, i) => {
      const k = (clock.elapsedTime * 0.7 + i / 6) % 1
      const s = 1 - k * 0.75
      c.position.set(Math.sin(i * 2.4) * (w / 2) * s, 1.05 + k * (y - 1.1), z + Math.cos(i * 2.4) * 0.13 * s)
      c.scale.setScalar(0.16 + 0.24 * s)
      ;((c as THREE.Sprite).material as THREE.SpriteMaterial).opacity = Math.sin(k * Math.PI) * 0.2
    })
  })
  if (!runs) return null
  return (
    <group ref={steam}>
      {Array.from({ length: 6 }, (_, i) => (
        <sprite key={i} renderOrder={8} {...AID}>
          <spriteMaterial map={puffTexture()} color="#ffffff" transparent opacity={0} depthWrite={false} />
        </sprite>
      ))}
    </group>
  )
}

interface HoodState {
  runs: boolean
  lit: boolean
  /** Color and strength of its light */
  color: string
  level: number
}
const HOOD_OFF: HoodState = { runs: false, lit: false, color: '#fff1d8', level: 1 }
/** What a hood does, by its entities: the light by itself, the rest drives the fan; with one of them only, that one stands for both */
function hoodState(all: Visual['related'], fallback = false): HoodState {
  const light = all.find((e) => domainOf(e.entity_id) === 'light')
  const fan = all.find((e) => ['fan', 'switch', 'input_boolean'].includes(domainOf(e.entity_id)))
  if (!light && !fan) return { ...HOOD_OFF, runs: fallback, lit: fallback }
  const lit = light ? isActive(light) : isActive(fan)
  return { runs: fan ? isActive(fan) : false, lit, color: light && lit ? lightColor(light) : '#fff1d8', level: light && lit ? Math.max(0.35, lightLevel(light) || 1) : 1 }
}

/** The underside of a hood: filter, two lights, and a small light in its front while the fan runs */
function HoodBelow({ w, d, y, z, state }: { w: number; d: number; y: number; z: number; state: HoodState }) {
  const lamp = useLitMaterial('#d8d4cb', state.lit, state.color, state.level, 1.8)
  const led = useLitMaterial('#565b61', state.runs, C.cool, 1, 2)
  return (
    <group position={[0, y, z]}>
      <Box size={[w * 0.64, 0.006, d * 0.56]} position={[0, -0.002, 0]} color="#9a9ea4" shadow={false} />
      {[-1, 1].map((s) => (
        <Box key={s} size={[0.05, 0.006, d * 0.5]} position={[s * w * 0.4, -0.003, 0]} material={state.lit ? lamp : mat('#d8d4cb')} shadow={false} />
      ))}
      <Box size={[0.07, 0.005, 0.003]} position={[0, 0.02, d / 2 + 0.0015]} material={state.runs ? led : mat('#565b61')} shadow={false} />
    </group>
  )
}

/** A hood on the wall (its back at z): a flat canopy under a chimney, or a slanted glass front under one */
function WallHood({ type, w, z, color, state }: { type: 'chimney' | 'slanted'; w: number; z: number; color: string; state: HoodState }) {
  const body = mat(color)
  const pipe = (y0: number) => <Box size={[0.28, WALL_H - 0.02 - y0, 0.24]} position={[0, (WALL_H - 0.02 + y0) / 2, z + 0.12]} material={body} radius={0.006} />
  if (type === 'slanted') {
    const wedge = shape('hood-wedge', () => {
      const s = new THREE.Shape([new THREE.Vector2(0, 1.56), new THREE.Vector2(-0.36, 1.56), new THREE.Vector2(-0.1, 2.1), new THREE.Vector2(0, 2.1)])
      return new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-0.5, 0, 0)
    })
    return (
      <group>
        <Shape g={wedge} position={[0, 0, z]} scale={[w - 0.03, 1, 1]} material={body} />
        <Box size={[w, 0.62, 0.014]} position={[0, 1.835, z + 0.246]} rotation={[-0.448, 0, 0]} material={BLACK} radius={0.005} />
        {pipe(2.1)}
        <HoodBelow w={w} d={0.3} y={1.558} z={z + 0.17} state={state} />
        <HoodSteam runs={state.runs} y={1.56} w={w * 0.6} z={z + 0.28} />
      </group>
    )
  }
  return (
    <group>
      <Box size={[w, 0.05, 0.46]} position={[0, 1.685, z + 0.23]} material={body} radius={0.01} />
      {pipe(1.71)}
      <HoodBelow w={w} d={0.46} y={1.658} z={z + 0.23} state={state} />
      <HoodSteam runs={state.runs} y={1.66} w={w * 0.6} z={z + 0.28} />
    </group>
  )
}

/** Hood above the hob, on the wall: a chimney, slanted glass, or hidden in a wall cabinet (Item.variant); its width Item.len */
export function CookerHood({ v }: P) {
  const w = v.opts.len ?? CATALOG.cookerHood.size[0]
  const cooks = useCooks(v)
  const state = hoodState(entitiesOf(v), v.on || cooks)
  const back = -CATALOG.cookerHood.size[1] / 2
  if (v.opts.variant === 'box') {
    const s: Section<WallUnit> = { type: 'hood', x: 0, w }
    return <WallUnitView s={s} unit="w0" odd={false} back={back} h={0.6} color={v.opts.body ?? C.front} look={frontLook(v.opts.kitchen)} open={() => 0} hood={state} />
  }
  return <WallHood type={v.opts.variant === 'slanted' ? 'slanted' : 'chimney'} w={w} z={back} color={v.opts.body ?? '#26282c'} state={state} />
}

/* ---------- base cabinets ---------- */

interface Machines {
  hob: boolean
  oven: { on: boolean; open: boolean }
  dish: { on: boolean; open: boolean; done: boolean }
  wine: { on: boolean }
  night: boolean
}

/** A section below the worktop */
function BaseUnitView({ s, unit, odd, color, look, open, m }: { s: Section; unit: string; odd: boolean; color: string; look: FrontLook; open: (unit: string) => number; m: Machines }) {
  const { w } = s
  const top = F1(look)
  const two = w > 0.62
  const channel = handleless(look)
  const reach = (y: number) => channel && <Box size={[w - 0.002, 0.028, 0.02]} position={[0, y, F - 0.013]} color={C.ink} shadow={false} />
  const doors = (o: number) =>
    (two ? [-w / 4, w / 4] : [0]).map((x, i) => (
      <FrontDoor key={x} w={two ? w / 2 : w} h={top - F0} at={[x, (top + F0) / 2, F]} hinge={two ? (i ? 'r' : 'l') : odd ? 'r' : 'l'} open={o} color={color} look={look} />
    ))
  const body = { w, h: TOP - THICK - 0.08, d: UNIT_D, y: 0.08, color, top: false }
  const box = (o: number, shelves: number[] = []) => <Body {...body} shelves={shelves} open={o > 0} />
  // Open in front: always hollow
  const shelf = (shelves: number[]) => <Carcass flush {...body} shelves={shelves} />
  const rows = drawerRows(look)
  const drawer = (k: number) => (
    <group key={k} userData={{ opens: `${unit}:${k}` }}>
      <FrontDrawer x={0} w={w} y0={rows[k][0]} y1={rows[k][1]} z={F} open={open(`${unit}:${k}`)} color={color} look={look} />
    </group>
  )
  let out: ReactNode
  switch (s.type) {
    case 'gap':
      return null
    case 'drawers':
      out = (
        <>
          {box(Math.max(...[0, 1, 2].map((k) => open(`${unit}:${k}`))))}
          {[0, 1, 2].map((k) => drawer(k))}
          {reach(0.853)}
          {reach(0.623)}
        </>
      )
      break
    case 'hob':
    case 'range':
    case 'oven': {
      const wide = s.type === 'hob' ? Math.min(w - 0.04, w > 0.78 ? 0.76 : 0.58) : 0.58
      out = (
        <>
          {s.type === 'hob' ? (
            <>
              {box(Math.max(open(`${unit}:0`), open(`${unit}:1`)))}
              <group position={[0, (rows[2][0] + top) / 2, F]}>
                <Front w={w} h={top - rows[2][0]} color={color} look={look} />
              </group>
              {[0, 1].map((k) => drawer(k))}
              {reach(0.623)}
            </>
          ) : (
            <>
              {box(0)}
              <BuiltInOven y={0.25} w={Math.min(0.594, w - 0.006)} z={F} on={m.oven.on} open={m.oven.open || open(unit) > 0} night={m.night} metal={look.metal} />
              <group position={[0, (F0 + 0.25) / 2, F]}>
                <Front w={w} h={0.25 - F0} color={color} look={look} />
              </group>
            </>
          )}
          {s.type !== 'oven' && <Hob y={TOP} w={wide} on={m.hob} />}
        </>
      )
      break
    }
    case 'dishwasher':
      out = <DishwasherView w={w} color={color} look={look} state={{ ...m.dish, open: m.dish.open || open(unit) > 0 }} night={m.night} channel={reach(0.853)} />
      break
    case 'wine':
      out = <WineView w={w} look={look} on={m.wine.on} night={m.night} color={color} />
      break
    case 'open':
      out = (
        <>
          {shelf([0.37])}
          <Dishes w={w - 0.06} h={0.3} d={0.5} seed={Math.round(Math.abs(s.x) * 37) + 3} at={[0, 0.099, -0.02]} />
          <Dishes w={w - 0.06} h={0.3} d={0.5} seed={Math.round(Math.abs(s.x) * 53) + 11} at={[0, 0.46, -0.02]} />
        </>
      )
      break
    case 'rack': {
      const cols = Math.max(1, Math.floor((w - 0.04) / 0.088))
      const step = (TOP - THICK - 0.1) / 6
      out = (
        <>
          {shelf([1, 2, 3, 4, 5].map((k) => k * step))}
          {Array.from({ length: 6 }, (_, r) =>
            Array.from({ length: cols }, (_, c) => (r * 5 + c * 3) % 7 !== 6 && <Bottle key={`${r},${c}`} n={r * 2 + c} at={[(c - (cols - 1) / 2) * ((w - 0.04) / cols), 0.1 + r * step + 0.045, 0.13]} />),
          )}
        </>
      )
      break
    }
    case 'bins':
      out = (
        <>
          {box(open(unit))}
          <FrontDrawer x={0} w={w} y0={F0} y1={top} z={F} open={open(unit)} color={color} look={look}>
            {['#4d5158', '#4f7f58'].map((c, i) => (
              <group key={c} position={[0, -0.11, -0.13 - i * 0.24]}>
                <Box size={[w - 0.1, 0.42, 0.21]} color={c} radius={0.02} shadow={false} />
                <Box size={[w - 0.09, 0.02, 0.22]} position={[0, 0.21, 0]} color={C.ink} radius={0.008} shadow={false} />
              </group>
            ))}
          </FrontDrawer>
          {reach(0.853)}
        </>
      )
      break
    default:
      out = (
        <>
          {/* (the bowl of the sink hangs into its cabinet) */}
          {s.type === 'sink' ? shelf([]) : box(open(unit), [0.37])}
          {doors(open(unit))}
          {reach(0.853)}
          {s.type === 'doors' && open(unit) > 0 && <Dishes w={w - 0.08} h={0.3} d={0.46} seed={Math.round(Math.abs(s.x) * 41) + 5} at={[0, 0.46, -0.03]} />}
        </>
      )
  }
  // What a press on it opens or shuts (scene/bins.ts), also where a door or a drawer stands out of the row
  return (
    <group position-x={s.x} userData={{ opens: DOORED.includes(s.type) ? unit : undefined }}>
      {out}
    </group>
  )
}
/** Sections that open as one; those with drawers open one by one */
const DOORED: string[] = ['doors', 'sink', 'range', 'oven', 'dishwasher', 'bins']

/** A dishwasher behind a front like its neighbors: a light on the floor while it runs, green once it has finished; its door goes down with its contact */
function DishwasherView({ w, color, look, state, night, channel }: { w: number; color: string; look: FrontLook; state: Machines['dish']; night: boolean; channel: ReactNode }) {
  const ready = state.done && !state.on
  const light = ready ? DONE_LIGHT : '#8fd0ff'
  const lit = state.on || ready
  const led = useLitMaterial('#6d7480', lit, light, 1, 2.2)
  const door = useEased(state.open ? 1.5 : 0, 5, 'x')
  const h = F1(look) - F0
  return (
    <>
      <Body w={w} h={TOP - THICK - 0.08} d={UNIT_D} y={0.08} color={color} top={false} open={state.open} />
      {state.open && (
        <>
          <Box size={[w - 2 * T - 0.004, 0.72, 0.01]} position={[0, 0.47, -0.27]} material={steelPanel} shadow={false} />
          {[-1, 1].map((s) => (
            <Box key={s} size={[0.008, 0.72, UNIT_D - 0.06]} position={[s * (w / 2 - T - 0.006), 0.47, 0]} material={steelPanel} shadow={false} />
          ))}
          <Box size={[w - 2 * T - 0.004, 0.008, UNIT_D - 0.06]} position={[0, 0.108, 0]} material={steelPanel} shadow={false} />
          <DishRacks w={w - 0.06} />
        </>
      )}
      <group ref={door} position={[0, F0, F]}>
        <group position-y={h / 2}>
          <Front w={w} h={h} color={color} look={look} grip="top" />
          <Box size={[0.07, 0.005, 0.003]} position={[w / 2 - 0.08, h / 2 - 0.012, T / 2 + 0.001]} material={lit ? led : mat('#6d7480')} shadow={false} />
        </group>
      </group>
      {!state.open && channel}
      {lit && <Glow position={[0.1, 0.03, F + 0.1]} color={light} opacity={night ? 0.6 : 0.35} size={0.2} />}
    </>
  )
}

/** Wine on wire shelves behind smoked glass; lit while on. y0 to y1: what the glass covers */
function WineView({ w, look, on, night, color, y0 = F0, y1, d = 0.56 }: { w: number; look: FrontLook; on: boolean; night: boolean; color: string; y0?: number; y1?: number; d?: number }) {
  const top = y1 ?? F1(look)
  const back = useLitMaterial('#23262b', on, '#ffd9a0', 1, 0.9)
  const rows = Math.max(3, Math.round((top - y0) / 0.15))
  const step = (top - y0 - 0.06) / rows
  const cols = Math.max(2, Math.floor((w - 0.08) / 0.088))
  return (
    <>
      <Carcass flush w={w} h={top - y0 + 0.01} d={d} y={y0 - 0.005} z={-0.01} color={y1 == null ? color : '#1d1f24'} />
      <Box size={[w - 0.05, top - y0 - 0.04, 0.01]} position={[0, (top + y0) / 2, -0.06]} material={on ? back : mat('#23262b')} shadow={false} />
      {Array.from({ length: rows }, (_, r) => (
        <group key={r} position={[0, y0 + 0.03 + r * step, 0.1]}>
          <Box size={[w - 0.05, 0.006, 0.28]} color={C.steel} shadow={false} />
          {Array.from({ length: cols }, (_, c) => (r * 3 + c) % 8 !== 7 && <Bottle key={c} n={r + c} at={[(c - (cols - 1) / 2) * ((w - 0.06) / cols), 0.042, 0.03]} />)}
        </group>
      ))}
      <GlassDoor w={w} h={top - y0} at={[0, (top + y0) / 2, F]} hinge="l" open={0} look={{ ...look, metal: BLACK }} smoked />
      {on && <Glow position={[0, (top + y0) / 2, F + 0.05]} color="#ffd9a0" opacity={night ? 0.4 : 0.16} size={0.7} />}
    </>
  )
}

/* ---------- wall cabinets ---------- */

/** A section above the worktop, or of a wall cabinet by itself; back: the plane of the wall, h: how high it is */
function WallUnitView({ s, unit, odd, back, h, color, look, open, hood, inside }: { s: Section<WallUnit>; unit: string; odd: boolean; back: number; h: number; color: string; look: FrontLook; open: (unit: string) => number; hood: HoodState; inside?: THREE.Material }) {
  const { w } = s
  const d = 0.34
  const zc = back + d / 2
  const face = back + d + T / 2 - 0.001
  const shelves = h > 0.8 ? [0.3, 0.6] : [0.3]
  const two = w > 0.62
  const seed = Math.round(Math.abs(s.x) * 61) + 2
  if (s.type === 'none') return null
  if (s.type === 'chimney')
    return (
      <group position-x={s.x}>
        <WallHood type="chimney" w={w - 0.01} z={back} color={C.ink} state={hood} />
      </group>
    )
  if (s.type === 'shelf') {
    const wood = color === '#ffffff' || color === C.front ? C.oak : color
    return (
      <group position-x={s.x}>
        {(h > 0.8 ? [0.03, 0.34, 0.65] : [0.03, 0.34]).map((y, i) => (
          <group key={y} position={[0, WALL_UNIT_Y + y, 0]}>
            <Box size={[w, 0.03, 0.27]} position={[0, -0.015, back + 0.135]} color={wood} />
            <Dishes w={w - 0.04} h={0.26} d={0.26} seed={seed + i * 5} at={[0, 0.001, back + 0.135]} />
          </group>
        ))}
      </group>
    )
  }
  const y0 = WALL_UNIT_Y + (s.type === 'hood' ? 0.055 : 0)
  const hh = WALL_UNIT_Y + h - y0
  const o = open(unit)
  return (
    <group position-x={s.x} userData={{ opens: s.type === 'hood' ? undefined : unit }}>
      <Body w={w} h={hh} d={d} y={y0} z={zc} color={color} shelves={s.type === 'hood' ? [] : shelves} open={s.type === 'glass' || o > 0} />
      {s.type === 'glass' && inside && <Box size={[w - 2 * T - 0.004, hh - 2 * T - 0.004, 0.006]} position={[0, y0 + hh / 2, back + 0.017]} material={inside} shadow={false} />}
      {(s.type === 'glass' || (s.type === 'door' && o > 0)) && [T, ...shelves.map((k) => k + T / 2)].map((y, i) => <Dishes key={y} w={w - 0.06} h={0.24} d={0.28} seed={seed + i * 3} at={[0, y0 + y + 0.001, zc - 0.01]} />)}
      {(two ? [-w / 4, w / 4] : [0]).map((x, i) => {
        const p = { w: two ? w / 2 : w, h: hh, at: [x, y0 + hh / 2, face] as [number, number, number], hinge: (two ? (i ? 'r' : 'l') : odd ? 'r' : 'l') as 'l' | 'r', open: o, look, low: true }
        return s.type === 'glass' ? <GlassDoor key={x} {...p} /> : <FrontDoor key={x} {...p} color={color} />
      })}
      {s.type === 'hood' && (
        <>
          <Box size={[w - 0.01, 0.045, d + 0.03]} position={[0, WALL_UNIT_Y + 0.0295, zc + 0.015]} color={C.ink} radius={0.006} />
          <HoodBelow w={w} d={d + 0.03} y={WALL_UNIT_Y + 0.005} z={zc + 0.015} state={hood} />
          <HoodSteam runs={hood.runs} y={WALL_UNIT_Y} w={w * 0.6} z={zc + 0.06} />
        </>
      )}
    </group>
  )
}

/** Neighbors in a row that share something (a splashback, an LED strip): from where to where */
function ranges<S extends { x: number; w: number }>(all: S[], has: (s: S) => boolean): [number, number][] {
  const out: [number, number][] = []
  for (const s of all) {
    if (!has(s)) continue
    const last = out.at(-1)
    if (last && s.x - s.w / 2 - last[1] < 0.01) last[1] = s.x + s.w / 2
    else out.push([s.x - s.w / 2, s.x + s.w / 2])
  }
  return out
}

interface Strip {
  lit: THREE.Material
  on: boolean
  color: string
  level: number
  night: boolean
}
/** LED strip under the wall cabinets, shining on the worktop (counter true) and down the wall; z: the strip, back: the wall */
function UnderLight({ a, b, z, back, s, counter }: { a: number; b: number; z: number; back: number; s: Strip; counter: boolean }) {
  const len = b - a
  return (
    <group position-x={(a + b) / 2}>
      <Box size={[len - 0.04, 0.012, 0.02]} position={[0, WALL_UNIT_Y - 0.007, z]} material={s.lit} shadow={false} />
      {s.on && (
        <>
          <StripGlow length={len - 0.04} width={0.05} position={[0, WALL_UNIT_Y - 0.014, z]} color={s.color} opacity={s.level * (s.night ? 1 : 0.6)} />
          {/* the worktop: bright at the back (by the wall), fading towards the front */}
          {counter && <Wash length={len} depth={0.6} position={[0, TOP + 0.003, back + 0.3]} rotation={[-Math.PI / 2, 0, 0]} color={s.color} opacity={s.level * (s.night ? 0.8 : 0.4)} />}
          <Wash length={len} depth={0.72} position={[0, WALL_UNIT_Y - 0.367, back - 0.004]} color={s.color} opacity={s.level * (s.night ? 0.72 : 0.34)} />
        </>
      )}
    </group>
  )
}

/** LED strip in the plinth, shining on the floor */
function PlinthLight({ a, b, s }: { a: number; b: number; s: Strip }) {
  const len = b - a
  return (
    <group position-x={(a + b) / 2}>
      <Box size={[len - 0.04, 0.012, 0.012]} position={[0, 0.03, 0.27]} material={s.lit} shadow={false} />
      {s.on && (
        <>
          <StripGlow length={len - 0.04} width={0.04} position={[0, 0.03, 0.28]} color={s.color} opacity={s.level * (s.night ? 1 : 0.55)} />
          <Wash length={len} depth={0.5} position={[0, 0.004, 0.52]} rotation={[-Math.PI / 2, 0, 0]} color={s.color} opacity={s.level * (s.night ? 0.8 : 0.4)} />
        </>
      )}
    </group>
  )
}

/* ---------- rows ---------- */

interface RowLook {
  top: string
  body: string
  look: FrontLook
  tap: THREE.Material
  m: Machines
  open: (unit: string) => number
}

/** Width of a sink's bowl in a section */
const bowlOf = (s: Section): [number, number] => [s.x, Math.max(0.34, Math.min(SINK_W, s.w - 0.06))]

/** A row of base cabinets with its worktop (model/kitchen.ts > Run), in its own frame. over: how far the worktop sticks out at its free ends, behind: and at its back */
function BaseRow({ run, k, plinth, over = 0, behind = 0, worktop = true }: { run: Run; k: RowLook; plinth?: Strip; over?: number; behind?: number; worktop?: boolean }) {
  const [a, b] = [-run.len / 2, run.len / 2]
  const key = run.id[0]
  // The arm of an L ends at the main row's front edge
  const joint = run.id === 'right' ? -1 : run.id === 'left' ? 1 : 0
  const [x0, x1] = [joint < 0 ? a + 0.01 : a - over, joint > 0 ? b - 0.01 : b + over]
  const blind = [...(run.corner.left ? [a] : []), ...(run.corner.right ? [b - UNIT_D] : [])]
  const closed = [...blind.map((x) => ({ x: x + UNIT_D / 2, w: UNIT_D, type: 'doors' })), ...run.sections].sort((p, q) => p.x - q.x)
  const stands = ranges(closed, (s) => s.type !== 'gap')
  const first = run.sections[0]
  const last = run.sections.at(-1)
  // A free end without a cabinet stands on a panel
  const panels = [...(first?.type === 'gap' && !run.corner.left && joint >= 0 ? [a + 0.0125] : []), ...(last?.type === 'gap' && !run.corner.right && joint <= 0 ? [b - 0.0125] : [])]
  return (
    <group>
      {stands.map(([p, q]) => (
        <Box key={p} size={[q - p, 0.08, 0.52]} position={[(p + q) / 2, 0.04, -0.04]} color={C.ink} />
      ))}
      {blind.map((x) => (
        <Box sharp key={x} size={[UNIT_D, TOP - THICK - 0.08, UNIT_D]} position={[x + UNIT_D / 2, (TOP - THICK + 0.08) / 2, 0]} color={k.body} />
      ))}
      {run.sections.map((s, i) => (
        <BaseUnitView key={i} s={s} unit={`${key}${i}`} odd={i % 2 === 1} color={k.body} look={k.look} open={k.open} m={k.m} />
      ))}
      {panels.map((x) => (
        <Box key={x} size={[0.025, TOP - THICK, UNIT_D - 0.01]} position={[x, (TOP - THICK) / 2, 0]} color={k.body} />
      ))}
      {worktop && (
        <Worktop
          a={x0}
          b={x1}
          behind={behind}
          color={k.top}
          metal={k.tap}
          sinks={run.sections.filter((s) => s.type === 'sink').map(bowlOf)}
          nose={[run.corner.left ? a + UNIT_D - 0.01 : x0, run.corner.right ? b - UNIT_D + 0.01 : x1]}
        />
      )}
      {plinth && stands.map(([p, q]) => <PlinthLight key={p} a={p} b={q} s={plinth} />)}
    </group>
  )
}

/** State of the LED entity picked on the card, or of the one that lights the strip otherwise */
function stripOf(v: Visual, present: ItemKind[]): { on: boolean; color: string; level: number; id?: string } {
  const e = lampOfKitchen(present, entitiesOf(v), v.opts.ledEntity)
  if (!e) return { on: false, color: v.color, level: 1 }
  const light = domainOf(e.entity_id) === 'light'
  return { on: isActive(e), color: lightColor(e), level: (light ? Math.max(0.35, lightLevel(e) || 1) : 1) * gainOf(v), id: e.entity_id }
}

/** What the machines built into a kitchen item do, by the names of its entities (model/kitchenMachines.ts) */
function machinesOf(v: Visual, present: ItemKind[], lamp?: string): { m: Machines; hood: HoodState } {
  const all = entitiesOf(v)
  const of = (...want: ItemKind[]) => entitiesOfUnit(want, present, all, lamp)
  const [hob, oven, dish, wine] = [of('stove'), of('oven'), of('dishwasher'), of('wineFridge')].map(unitState)
  // One plug for the whole cooker: hob and oven follow it both
  const cooker = present.includes('stove') && present.includes('oven')
  const only = (kind: ItemKind) => cooker && !of(kind).length
  return {
    m: { hob: only('stove') ? oven.on : hob.on, oven: only('oven') ? { on: hob.on, open: false } : oven, dish: { ...dish, done: Boolean(v.done) }, wine, night: v.night },
    hood: hoodState(of('cookerHood')),
  }
}

/** Whether a section is open (Visual.open): all of them, or those that hold something */
function opener(v: Visual, piece: Partial<Item> & Pick<Item, 'kind'>) {
  const comps = interiorOf(piece) ?? []
  const filled = (v.openParts ?? []).map((i) => comps[i]?.unit ?? '')
  return (unit: string) => {
    if (!v.open) return 0
    const holds = filled.some((u) => u === unit || u === unit[0])
    if (v.openUnits) return (v.edit && holds) || v.openUnits.includes(unit) ? v.open : 0
    return !filled.length || holds ? v.open : 0
  }
}

const pieceOf = (kind: ItemKind, v: Visual) => ({ kind, len: v.opts.len, len2: v.opts.len2, variant: v.opts.variant, kitchen: v.opts.kitchen, sink: v.opts.sink, dishwasher: v.opts.dishwasher })

/**
 * Kitchen counter: a row of sections under one worktop (Item.kitchen), L and U shapes with a row along the side walls, wall cabinets
 * above the main one where nothing else hangs and no window is. The machines built in follow the bound entities, the LED its light.
 */
export function KitchenCounter({ v }: P) {
  const o = v.opts
  const { piece, runs, wall, present, steps } = useMemo(() => {
    const piece = pieceOf('kitchenCounter', v)
    const runs = runsOf(piece, o.kitchen?.base?.length ? null : (o.sinkAt ?? null))
    // Away from a wall (an island, Visual.free) there is nothing to hang wall cabinets on
    const wall = v.free ? [] : wallSections(piece, runs[0], o.taken)
    // Below a window the wall stays as it is, elsewhere the worktop's stone goes up a little
    const window = (s: { x: number; w: number }) => Boolean(o.taken?.some((t) => t.window && t.a < s.x + s.w / 2 && t.b > s.x - s.w / 2))
    const steps = v.free ? [] : ranges(wall.filter((s) => s.type === 'none' && !window(s)), () => true)
    return { piece, runs, wall, present: builtIn(piece), steps }
  }, [v, o])
  const body = o.body ?? C.sage
  const upper = o.kitchen?.upper ?? o.body ?? C.front
  const top = o.top ?? C.worktop
  const look = frontLook(o.kitchen)
  const led = o.led ?? 'none'
  const src = stripOf(v, present)
  const lit = useLitMaterial(C.offWhite, src.on, src.color, src.level, 2)
  const glow = useLitMaterial(shade(upper, 0.9), src.on && led === 'under', src.color, src.level * 0.5, 0.5)
  const strip: Strip = { lit, on: src.on, color: src.color, level: src.level, night: v.night }
  const { m, hood } = machinesOf(v, present, led === 'none' ? undefined : src.id)
  const open = opener(v, piece)
  const k: RowLook = { top, body, look, tap: metalOf(o.kitchen, 'steel'), m, open }
  const back = -UNIT_D / 2
  return (
    <group>
      {runs.map((r) => (
        <group key={r.id} position={[r.x, 0, r.z]} rotation-y={r.turn}>
          <BaseRow run={r} k={k} plinth={led === 'plinth' ? strip : undefined} />
        </group>
      ))}
      {/* What hangs on the wall goes with it when it is cut away; while the counter is being changed it is always there */}
      <OnWall interior={v.interior} middle={1.6} always={Boolean(v.edit && v.openUnits)}>
        {wall.map((s, i) => (
          <WallUnitView key={i} s={s} unit={`w${i}`} odd={i % 2 === 1} back={back} h={0.6} color={upper} look={look} open={open} hood={hood} inside={led === 'under' ? glow : undefined} />
        ))}
        {/* splashback: the worktop's stone up to the wall cabinets */}
        {ranges(wall, (s) => s.type !== 'none').map(([a, b]) => (
          <Box key={a} sharp size={[b - a, 0.74, 0.01]} position={[(a + b) / 2, 1.28, -0.312]} color={top} shadow={false} />
        ))}
        {led === 'under' && ranges(wall, (s) => s.type === 'door' || s.type === 'glass' || s.type === 'shelf').map(([a, b]) => <UnderLight key={a} a={a} b={b} z={0} back={back} s={strip} counter />)}
      </OnWall>
      {steps.map(([a, b]) => (
        <Box key={a} size={[b - a, 0.05, 0.014]} position={[(a + b) / 2, TOP + 0.025, -0.303]} color={top} shadow={false} />
      ))}
    </group>
  )
}

/** Wall cabinets by themselves: doors, glass, open shelves, a hood; the usual height or up to the ceiling (Item.variant), an LED strip below (Item.led) */
export function WallCabinet({ v }: P) {
  const o = v.opts
  const piece = pieceOf('wallCabinet', v)
  const sections = cabinetSections(piece)
  const present = builtIn(piece)
  const color = o.body ?? C.front
  const led = o.led === 'under'
  const src = stripOf(v, present)
  const lit = useLitMaterial(C.offWhite, src.on, src.color, src.level, 2)
  const glow = useLitMaterial(shade(color, 0.9), src.on && led, src.color, src.level * 0.5, 0.5)
  const { hood } = machinesOf(v, present, led ? src.id : undefined)
  const back = -CATALOG.wallCabinet.size[1] / 2 + 0.005
  const open = opener(v, piece)
  return (
    <group>
      {sections.map((s, i) => (
        <WallUnitView key={i} s={s} unit={`w${i}`} odd={i % 2 === 1} back={back} h={wallUnitHeight(o.variant)} color={color} look={frontLook(o.kitchen)} open={open} hood={hood} inside={led ? glow : undefined} />
      ))}
      {led &&
        ranges(sections, (s) => s.type === 'door' || s.type === 'glass' || s.type === 'shelf').map(([a, b]) => <UnderLight key={a} a={a} b={b} z={back + 0.3} back={back} s={{ lit, on: src.on, color: src.color, level: src.level, night: v.night }} counter={false} />)}
    </group>
  )
}

/**
 * Kitchen island: a row of sections along the front (+z, 0.6 m deep), worktop over the whole depth (Item.len2) so the part behind the
 * cabinets is an overhang for bar stools, a closed back and end panels in the worktop's color.
 */
export function KitchenIsland({ v }: P) {
  const o = v.opts
  const piece = pieceOf('kitchenIsland', v)
  const run = runsOf(piece)[0]
  const L = o.len ?? CATALOG.kitchenIsland.size[0]
  const D = Math.max(UNIT_D, o.len2 ?? CATALOG.kitchenIsland.size[1])
  const top = o.top ?? C.worktop
  const body = o.body ?? C.sage
  const look = frontLook(o.kitchen)
  const { m } = machinesOf(v, builtIn(piece))
  const over = D - UNIT_D
  const k: RowLook = { top, body, look, tap: metalOf(o.kitchen, 'steel'), m, open: opener(v, piece) }
  const back = ranges(run.sections, (s) => s.type !== 'gap')
  return (
    <group>
      <group position={[0, 0, run.z]}>
        <BaseRow run={run} k={k} over={0.03} behind={Math.max(0, over - 0.01)} />
      </group>
      {back.map(([a, b]) => (
        <Box key={a} size={[b - a - 0.02, TOP - THICK - 0.06, 0.02]} position={[(a + b) / 2, (TOP - THICK + 0.06) / 2, run.z - UNIT_D / 2 - 0.01]} color={body} />
      ))}
      {[-1, 1].map((sx) => (
        <Box key={sx} size={[0.03, TOP - THICK, D]} position={[sx * (L / 2 + 0.015), (TOP - THICK) / 2, 0]} color={top} />
      ))}
    </group>
  )
}

/** One base cabinet with its worktop, standing by itself: a sink, a built-in dishwasher */
function Single({ v, type, w, m }: P & { type: 'sink' | 'dishwasher'; w: number; m?: Partial<Machines> }) {
  const o = v.opts
  const run: Run = { id: 'base', x: 0, z: 0, turn: 0, len: w, corner: { left: false, right: false }, sections: [{ type, x: 0, w }] }
  const none = { on: false, open: false }
  const k: RowLook = { top: o.top ?? C.worktop, body: o.body ?? C.sage, look: frontLook(o.kitchen), tap: metalOf(o.kitchen, 'steel'), open: () => 0, m: { hob: false, oven: none, dish: { ...none, done: false }, wine: none, night: v.night, ...m } }
  return <BaseRow run={run} k={k} />
}
export const Sink = ({ v }: P) => <Single v={v} type="sink" w={v.opts.len ?? CATALOG.sink.size[0]} />
export const BuiltInDishwasher = ({ v }: P) => <Single v={v} type="dishwasher" w={CATALOG.dishwasher.size[0]} m={{ dish: { on: working(v), open: contactOpen(v), done: Boolean(v.done) } }} />

/* ---------- tall cabinet ---------- */

/** Tall cabinet: plinth height; 2.2 m high */
const TC_P = 0.1

/**
 * Tall kitchen cabinet, a column next to the counters (0.6 m deep, 2.2 m high, as wide as Item.len). Item.variant: a pantry, an oven
 * column with a microwave, a built-in fridge over a freezer, a coffee machine over an oven, a wine fridge, or shelves behind glass
 * or open. The doors open like the counter's (compartments in model/containers.ts > interiorOf); the machine follows the bound entity.
 */
export function TallCabinet({ v }: P) {
  const W = v.opts.len ?? CATALOG.tallCabinet.size[0]
  const color = v.opts.body ?? C.front
  const look = frontLook(v.opts.kitchen)
  const type = v.opts.variant ?? 'pantry'
  const on = v.on
  const open = (...parts: number[]) => Math.max(...parts.map((i) => partOpen(v, i)))
  const fridgeOpen = type === 'fridge' ? open(1, 2, 3) : 0
  const liner = useLitMaterial('#e9eef5', fridgeOpen > 0.05, '#f4f9ff', 1, 0.9)
  const glow = useLitMaterial(shade(color, 0.9), type === 'glass' && on, v.color, v.level * 0.6, 0.6)
  const plinth = <Box size={[W, TC_P, 0.52]} position={[0, TC_P / 2, -0.04]} color={C.ink} />
  const two = W > 0.62
  /** Doors over the whole width from y0 to y1 */
  const doors = (y0: number, y1: number, o: number, glass = false, low = false) =>
    (two ? [-W / 4, W / 4] : [0]).map((x, i) => {
      const p = { w: two ? W / 2 : W, h: y1 - y0, at: [x, (y0 + y1) / 2, F] as [number, number, number], hinge: (two && !i ? 'l' : 'r') as 'l' | 'r', open: o, look, low }
      return glass ? <GlassDoor key={`${y0}${x}`} {...p} /> : <FrontDoor key={`${y0}${x}`} {...p} color={color} />
    })
  // While everything is shut the column is one block, else its parts one above the other
  const shut = !useLinger(Boolean(v.open))
  const whole = <Box sharp size={[W, 2.2 - TC_P, UNIT_D - 0.002]} position={[0, (2.2 + TC_P) / 2, -0.001]} color={color} />
  // Cabinet on top of the machines (1.82 to 2.2 m), compartment i
  const topCabinet = (i: number) => (
    <>
      {!shut && <Carcass flush w={W} h={0.38} d={UNIT_D} y={1.82} color={color} />}
      {doors(1.82, 2.2, partOpen(v, i), false, true)}
    </>
  )
  // The closed part around a machine 0.6 m wide
  const around = (y0: number, y1: number) => !shut && <Box sharp size={[W, y1 - y0, UNIT_D - 0.006]} position={[0, (y0 + y1) / 2, -0.003]} color={color} />
  if (type === 'oven')
    return (
      <group>
        {plinth}
        {shut ? whole : <Carcass flush w={W} h={0.68} d={UNIT_D} y={TC_P} color={color} />}
        {doors(TC_P, 0.78, partOpen(v, 0))}
        {around(0.78, 1.82)}
        <BuiltInOven y={0.79} w={Math.min(0.594, W - 0.006)} z={F} on={on} open={contactOpen(v)} night={v.night} metal={look.metal} />
        <Microwave y={1.4} h={0.41} w={Math.min(0.594, W - 0.006)} metal={look.metal} />
        {topCabinet(1)}
      </group>
    )
  if (type === 'coffee')
    return (
      <group>
        {plinth}
        {shut ? whole : <Carcass flush w={W} h={0.53} d={UNIT_D} y={TC_P} color={color} />}
        {doors(TC_P, 0.63, partOpen(v, 0))}
        {around(0.63, 1.82)}
        <BuiltInOven y={0.64} w={Math.min(0.594, W - 0.006)} z={F} on={false} open={false} night={v.night} metal={look.metal} />
        <CoffeeMachineView y={1.25} h={0.56} w={Math.min(0.594, W - 0.006)} on={on} metal={look.metal} />
        {topCabinet(1)}
      </group>
    )
  if (type === 'wine')
    return (
      <group>
        {plinth}
        {W > 0.62 && around(TC_P, 1.82)}
        <WineView w={Math.min(W, 0.6)} look={look} on={on} night={v.night} color={color} y0={TC_P + 0.005} y1={1.81} />
        {topCabinet(0)}
      </group>
    )
  if (type === 'fridge')
    return (
      <group>
        {plinth}
        {/* freezer (0.1 to 0.82 m) and fridge (0.83 to 1.81 m), each behind its own door, with a light inner lining */}
        {shut ? (
          whole
        ) : (
          <>
            <Carcass flush w={W} h={0.72} d={UNIT_D} y={TC_P} color={color} />
            <Box size={[W - 0.05, 0.68, 0.01]} position={[0, TC_P + 0.36, -0.28]} color="#e9eef5" shadow={false} />
            <Carcass flush w={W} h={0.98} d={UNIT_D} y={0.83} color={color} shelves={[0.33, 0.66]} />
            <Box size={[W - 0.05, 0.94, 0.01]} position={[0, 1.32, -0.28]} material={liner} shadow={false} />
          </>
        )}
        {doors(TC_P, 0.826, partOpen(v, 0))}
        {doors(0.828, 1.816, fridgeOpen, false, true)}
        {fridgeOpen > 0.05 && <Glow position={[0, 1.45, 0.15]} color="#eef6ff" opacity={v.night ? 0.6 : 0.3} size={0.7} />}
        {topCabinet(4)}
      </group>
    )
  const shelves = [0.42, 0.82, 1.24, 1.64]
  const shown = type === 'glass' || type === 'shelf'
  return (
    <group>
      {plinth}
      {shut && !shown ? whole : <Carcass flush w={W} h={2.1} d={UNIT_D} y={TC_P} color={color} shelves={shelves} />}
      {type === 'glass' && <Box size={[W - 2 * T - 0.004, 2.06, 0.006]} position={[0, 1.15, -0.283]} material={on ? glow : mat(shade(color, 0.9))} shadow={false} />}
      {shown && [T, ...shelves.map((y) => y + T / 2)].map((y, i) => <Dishes key={y} w={W - 0.07} h={0.34} d={0.5} seed={i * 7 + 4} at={[0, TC_P + y + 0.001, -0.02]} />)}
      {type !== 'shelf' && doors(TC_P, 1.342, open(0, 1, 2), type === 'glass')}
      {type !== 'shelf' && doors(1.344, 2.2, open(3, 4), type === 'glass', true)}
    </group>
  )
}

/** A built-in microwave: its door with a dark window, a display and keys beside it */
function Microwave({ y, h, w, metal }: { y: number; h: number; w: number; metal: THREE.Material }) {
  return (
    <group position={[0, y, F]}>
      <Box size={[w, h, 0.022]} position={[0, h / 2, 0.002]} material={BLACK} radius={0.004} shadow={false} />
      <Box size={[w * 0.6, h * 0.62, 0.004]} position={[-w * 0.13, h / 2, 0.0145]} color="#262c36" shadow={false} />
      <Box size={[0.014, h * 0.62, 0.016]} position={[w * 0.235, h / 2, 0.036]} material={metal} radius={0.005} shadow={false} />
      <Box size={[0.09, 0.03, 0.003]} position={[w * 0.37, h * 0.76, 0.0145]} color="#46607c" shadow={false} />
      {[0.52, 0.4, 0.28].map((k) => (
        <Box key={k} size={[0.07, 0.012, 0.003]} position={[w * 0.37, h * k, 0.0145]} color="#7d838c" shadow={false} />
      ))}
    </group>
  )
}

/** A built-in coffee machine: display, spout, a cup in its niche; lit and steaming while on */
function CoffeeMachineView({ y, h, w, on, metal }: { y: number; h: number; w: number; on: boolean; metal: THREE.Material }) {
  const lit = useLitMaterial('#56606c', on, '#bfe0ff', 1, 1.5)
  return (
    <group position={[0, y, F]}>
      {/* the front around the niche */}
      <Box size={[w, h * 0.42, 0.024]} position={[0, h * 0.79, 0.003]} material={BLACK} radius={0.004} shadow={false} />
      <Box size={[w, h * 0.12, 0.024]} position={[0, h * 0.06, 0.003]} material={BLACK} radius={0.004} shadow={false} />
      {[-1, 1].map((s) => (
        <Box key={s} size={[w * 0.28, h * 0.46, 0.024]} position={[s * w * 0.36, h * 0.35, 0.003]} material={BLACK} shadow={false} />
      ))}
      <Box size={[w * 0.44, h * 0.46, 0.004]} position={[0, h * 0.35, -0.006]} color="#2c3037" shadow={false} />
      <Box size={[0.13, 0.045, 0.004]} position={[0, h * 0.84, 0.0165]} material={on ? lit : mat('#56606c')} shadow={false} />
      <Box size={[0.05, 0.07, 0.045]} position={[0, h * 0.53, 0.016]} material={metal} radius={0.006} shadow={false} />
      <Box size={[w * 0.4, 0.008, 0.05]} position={[0, h * 0.125, 0.02]} material={steelPanel} shadow={false} />
      <Cyl r={0.024} rTop={0.032} h={0.055} position={[0, h * 0.125 + 0.032, 0.022]} color={C.white} segments={20} shadow={false} />
      <Mist active={on} y={h * 0.3} size={0.25} />
    </group>
  )
}

/* ---------- by themselves ---------- */

/**
 * Fridge freezer: brushed steel, a pair of doors over two freezer drawers, a display in the left door. A bound door sensor
 * swings the doors open and lights the inside up; a bound plug or sensor that is on lights the display.
 */
export function Fridge({ v }: P) {
  const open = contactOpen(v)
  const display = useLitMaterial('#1c2026', v.on || !v.bound, '#bfe3ff', 0.7, 1.1)
  const liner = useLitMaterial('#eef1f4', open, '#f4f9ff', 1, 0.9)
  const left = useEased(open ? -1.75 : 0)
  const right = useEased(open ? 1.75 : 0)
  const Z = 0.345
  return (
    <group>
      <Box size={[0.74, 0.04, 0.6]} position={[0, 0.02, -0.02]} color={C.ink} shadow={false} />
      {/* body: hollow behind the doors, the drawers' part below */}
      <Box size={[0.74, 0.74, 0.65]} position={[0, 0.41, -0.015]} material={steelPanel} />
      <group position={[0, 0.78, 0]}>
        <Box size={[0.02, 1.12, 0.65]} position={[-0.36, 0.56, -0.015]} material={steelPanel} />
        <Box size={[0.02, 1.12, 0.65]} position={[0.36, 0.56, -0.015]} material={steelPanel} />
        <Box size={[0.74, 0.02, 0.65]} position={[0, 1.11, -0.015]} material={steelPanel} />
        <Box size={[0.7, 1.1, 0.02]} position={[0, 0.55, -0.33]} material={liner} shadow={false} />
        {open &&
          [0.02, 0.34, 0.68].map((y) => (
            <group key={y}>
              <Box size={[0.69, 0.012, 0.5]} position={[0, y, -0.05]} color="#e6eaee" shadow={false} />
              {[-0.24, -0.08, 0.1, 0.25].map((x, i) => (
                <Box key={x} size={[0.09, 0.12 + 0.03 * ((i * 7 + Math.round(y * 10)) % 4), 0.09]} position={[x, y + 0.075 + 0.015 * ((i * 7 + Math.round(y * 10)) % 4), -0.08]} color={['#d9774f', '#7fa46a', '#e8d9a8', '#8fb3c9'][(i + Math.round(y * 5)) % 4]} radius={0.02} shadow={false} />
              ))}
            </group>
          ))}
      </group>
      {/* doors and drawer fronts, dark gaps between them */}
      <group ref={left} position={[-0.37, 0, Z - 0.03]}>
        <Box size={[0.365, 1.115, 0.045]} position={[0.1825, 1.338, 0.012]} material={steelPanel} radius={0.01} />
        <Box size={[0.13, 0.22, 0.006]} position={[0.2, 1.46, 0.036]} material={display} shadow={false} />
        <Box size={[0.012, 0.6, 0.03]} position={[0.335, 1.2, 0.05]} color={C.ink} shadow={false} />
      </group>
      <group ref={right} position={[0.37, 0, Z - 0.03]}>
        <Box size={[0.365, 1.115, 0.045]} position={[-0.1825, 1.338, 0.012]} material={steelPanel} radius={0.01} />
        <Box size={[0.012, 0.6, 0.03]} position={[-0.335, 1.2, 0.05]} color={C.ink} shadow={false} />
      </group>
      {[0.215, 0.575].map((y) => (
        <group key={y}>
          <Box size={[0.736, 0.35, 0.045]} position={[0, y, Z - 0.018]} material={steelPanel} radius={0.01} />
          <Box size={[0.5, 0.012, 0.03]} position={[0, y + 0.13, Z + 0.018]} color={C.ink} shadow={false} />
        </group>
      ))}
      {open && <Glow position={[0, 1.35, 0.1]} color="#eef6ff" opacity={v.night ? 0.6 : 0.3} size={0.9} />}
    </group>
  )
}

/**
 * Cooker: an induction hob over an oven. While the bound plug, power or operation sensor is on, two zones and the oven glow and
 * steam rises from the pot. Its hood is an item of its own (CookerHood).
 */
export function Stove({ v }: P) {
  const glass = useLitMaterial('#15181d', v.on, '#ff9a4a', 0.9, 1.5)
  return (
    <group>
      <Box size={[0.74, 0.08, 0.52]} position={[0, 0.04, -0.03]} color={C.ink} shadow={false} />
      <Box size={[0.74, 0.8, 0.59]} position={[0, 0.48, -0.005]} material={steelPanel} />
      <Box size={[0.76, 0.02, 0.62]} position={[0, 0.889, 0]} color={C.screenOff} radius={0.006} />
      <Hob y={0.8985} w={0.72} d={0.56} on={v.on} />
      {/* oven: control strip, door with its window and handle */}
      <Box size={[0.7, 0.08, 0.014]} position={[0, 0.81, 0.296]} color={C.screenOff} shadow={false} />
      <OvenPanel y={0.81} z={0.305} on={v.on} />
      <Box size={[0.7, 0.54, 0.02]} position={[0, 0.48, 0.297]} color={C.screenOff} shadow={false} />
      <Box size={[0.52, 0.3, 0.006]} position={[0, 0.45, 0.309]} material={glass} shadow={false} />
      <Box size={[0.56, 0.014, 0.014]} position={[0, 0.7, 0.335]} material={steelBright} shadow={false} />
      <Box size={[0.7, 0.09, 0.014]} position={[0, 0.15, 0.296]} material={steelPanel} shadow={false} />
      {v.on && <Glow position={[0, 0.45, 0.45]} color="#ff9a4a" opacity={v.night ? 0.5 : 0.22} size={0.8} />}
    </group>
  )
}

export type { Kitchen, Taken }
