import { useEased, Glow, Spin, useLitMaterial } from './effects'
import { OvenPanel, steelPanel } from './furniture'
import { clearGlass } from './glass'
import { C } from './palette'
import { Ball, Box, Cyl, mat, ring, Shape } from './primitives'
import { pane } from './surface'
import { ovalPlane } from './vessel'
import { contactOpen, DONE_LIGHT, working, type Visual } from './visual'
import { filmMaterial } from './water'

/*
 * Major appliances: washer, dryer, dishwasher, oven, water dispenser.
 * All 60 × 60 cm, back against the wall (-z), front at +z. Washer/dryer/dishwasher can be stacked
 * (rules.ts > APPLIANCE_STACK); the upper one is raised in ItemNode. They run while their power sensor or own state says
 * so, else while the bound entity is on (visual.ts > working): the drum turns, the display lights up, the oven glows. A
 * bound door contact opens the door.
 */

type P = { v: Visual }
const W = 0.6
const H = 0.85
const D = 0.58
const FRONT = D / 2

const BLACK = mat('#15171b', { roughness: 0.1, metalness: 0.1 })
const DRUM = mat('#8b8f95', { roughness: 0.4, metalness: 0.5 })
const PORTHOLE = pane('#1d232b', 0.38)
const bodyMat = (v: Visual, def: string) => {
  const c = v.opts.body ?? def
  return c === '#a9adb2' ? steelPanel : mat(c, { roughness: 0.32 })
}

/** Machine with a round front door (shared body of washer and dryer): the laundry turns behind the glass while it runs */
function DrumMachine({ v, dry = false }: P & { dry?: boolean }) {
  const on = working(v)
  const open = contactOpen(v)
  const body = bodyMat(v, C.white)
  const ready = Boolean(v.done) && !on
  const led = useLitMaterial('#30343b', on || ready, ready ? DONE_LIGHT : dry ? '#ffcf8f' : '#9fd6ff', 1, 2)
  const time = useLitMaterial('#3f444c', on || ready, ready ? DONE_LIGHT : '#ffffff', 0.7, 1.2)
  const door = useEased(open ? -1.9 : 0)
  return (
    <group>
      <Box size={[W, H - 0.03, D]} position={[0, (H - 0.03) / 2, 0]} material={body} radius={0.012} />
      <Box size={[W, 0.025, D]} position={[0, H - 0.0125, 0]} material={body} radius={0.008} />
      {/* control strip: the detergent drawer, a dial, a dark glass display with the time left */}
      <Box size={[0.17, 0.082, 0.004]} position={[-0.2, H - 0.085, FRONT]} color="#d5d6d8" radius={0.002} shadow={false} />
      <Box size={[0.164, 0.076, 0.006]} position={[-0.2, H - 0.085, FRONT + 0.001]} material={body} radius={0.002} shadow={false} />
      <Cyl r={0.034} h={0.022} position={[0, H - 0.085, FRONT + 0.011]} rotation={[Math.PI / 2, 0, 0]} color={C.steel} segments={36} shadow={false} />
      <Shape g={ring(0.041, 0.0018, 40, 6)} position={[0, H - 0.085, FRONT + 0.001]} material={led} shadow={false} />
      <Box size={[0.19, 0.07, 0.004]} position={[0.185, H - 0.085, FRONT + 0.001]} material={BLACK} radius={0.002} shadow={false} />
      {[-0.028, -0.01, 0.014, 0.032].map((x) => (
        <Box key={x} size={[0.012, 0.024, 0.002]} position={[0.16 + x, H - 0.085, FRONT + 0.004]} material={time} shadow={false} />
      ))}
      {[0, 1, 2].map((i) => (
        <Ball key={i} r={0.003} position={[0.24 + i * 0.014, H - 0.085, FRONT + 0.003]} material={led} shadow={false} />
      ))}
      {/* drum behind the opening */}
      <group position={[0, 0.4, FRONT]}>
        <Cyl r={0.165} h={0.006} position={[0, 0, 0.001]} rotation={[Math.PI / 2, 0, 0]} material={DRUM} segments={48} shadow={false} />
        <Spin speed={on ? 5 : 0}>
          {[0, 1, 2].map((i) => (
            <group key={i} rotation-z={(i * 2 * Math.PI) / 3}>
              <Box size={[0.02, 0.05, 0.02]} position={[0, 0.135, 0.008]} material={DRUM} shadow={false} />
            </group>
          ))}
          <Ball r={0.062} position={[0.06, -0.045, 0.012]} scale={[1.1, 0.8, 0.45]} color="#5f7f94" shadow={false} />
          <Ball r={0.055} position={[-0.045, -0.07, 0.012]} scale={[1.2, 0.75, 0.45]} color="#e8e4da" shadow={false} />
          <Ball r={0.045} position={[0.0, -0.02, 0.012]} scale={[1.1, 0.8, 0.45]} color="#c9785a" shadow={false} />
        </Spin>
        {/* round door, hinged on the left */}
        <group ref={door} position={[-0.2, 0, 0.008]}>
          <group position={[0.2, 0, 0]}>
            <Shape g={ring(0.178, 0.017, 56, 14)} color={C.ink} />
            <Shape g={ring(0.193, 0.006, 56, 8)} position={[0, 0, 0.004]} color={C.steel} shadow={false} />
            <Ball r={0.165} detail={4} position={[0, 0, 0]} scale={[1, 1, 0.3]} material={PORTHOLE} shadow={false} />
            <Box size={[0.012, 0.07, 0.014]} position={[0.186, 0, 0.018]} color={C.steel} radius={0.004} shadow={false} />
          </group>
        </group>
      </group>
      {/* filter flap */}
      <Box size={[0.12, 0.05, 0.003]} position={[0.2, 0.06, FRONT + 0.0005]} color="#d5d6d8" radius={0.001} shadow={false} />
      {(on || ready) && v.night && <Glow position={[0.185, H - 0.085, FRONT + 0.05]} color={ready ? DONE_LIGHT : '#dfeeff'} opacity={0.25} size={0.25} />}
    </group>
  )
}

export function Washer({ v }: P) {
  return <DrumMachine v={v} />
}

export function Dryer({ v }: P) {
  return <DrumMachine v={v} dry />
}

/** Dishwasher: a flush front under a dark glass strip with its lights, a long handle; while it runs a dot of light on the floor */
export function Dishwasher({ v }: P) {
  const on = working(v)
  const open = contactOpen(v)
  const ready = Boolean(v.done) && !on
  const light = ready ? DONE_LIGHT : '#8fd0ff'
  const led = useLitMaterial('#3f444c', on || ready, light, 1, 2.2)
  const door = useEased(open ? 1.5 : 0, 5, 'x')
  const front = bodyMat(v, '#a9adb2')
  return (
    <group>
      <Box size={[W, H, 0.01]} position={[0, H / 2, -FRONT + 0.005]} material={front} shadow={false} />
      <Box size={[0.015, H, D - 0.02]} position={[-W / 2 + 0.0075, H / 2, -0.005]} material={front} />
      <Box size={[0.015, H, D - 0.02]} position={[W / 2 - 0.0075, H / 2, -0.005]} material={front} />
      <Box size={[W, 0.03, D]} position={[0, H - 0.015, 0]} material={front} radius={0.006} />
      <Box size={[W - 0.02, 0.1, D - 0.06]} position={[0, 0.05, -0.03]} color={C.ink} shadow={false} />
      {/* steel tub with its two racks */}
      <Box size={[W - 0.03, H - 0.13, 0.008]} position={[0, 0.46, -FRONT + 0.014]} color="#aeb2b6" shadow={false} />
      {open &&
        [0.24, 0.52].map((y, r) => (
          <group key={y} position={[0, y, 0.02]}>
            <Box size={[W - 0.06, 0.006, D - 0.1]} color="#8d9197" shadow={false} />
            {Array.from({ length: 7 }, (_, i) => (
              <Cyl key={i} r={r ? 0.035 : 0.1} h={r ? 0.09 : 0.008} position={[-0.21 + i * 0.07, r ? 0.05 : 0.1, 0.04]} rotation={r ? [0, 0, 0] : [0, 0, Math.PI / 2 - 0.15]} color={i % 3 === 1 && r ? '#9fc3d3' : C.white} segments={20} shadow={false} />
            ))}
          </group>
        ))}
      <group ref={door} position={[0, 0.1, FRONT - 0.025]}>
        <Box size={[W - 0.006, H - 0.215, 0.045]} position={[0, (H - 0.215) / 2, 0]} material={front} radius={0.006} />
        <Box size={[W - 0.006, 0.075, 0.045]} position={[0, H - 0.175, 0]} material={BLACK} radius={0.006} />
        <Box size={[0.44, 0.014, 0.014]} position={[0, H - 0.27, 0.05]} color={C.steel} radius={0.005} shadow={false} />
        {[-0.19, 0.19].map((x) => (
          <Box key={x} size={[0.012, 0.012, 0.03]} position={[x, H - 0.27, 0.035]} color={C.steel} shadow={false} />
        ))}
        {[0, 1, 2, 3].map((i) => (
          <Ball key={i} r={0.004} position={[0.12 + i * 0.03, H - 0.175, 0.022]} material={led} shadow={false} />
        ))}
        <Box size={[0.06, 0.016, 0.002]} position={[-0.17, H - 0.175, 0.0235]} material={led} shadow={false} />
      </group>
      {(on || ready) && <Glow position={[0.18, 0.02, FRONT + 0.1]} color={light} opacity={v.night ? 0.6 : 0.35} size={0.16} />}
    </group>
  )
}

/**
 * Oven: "Under counter" (85 cm body, counter on top) or "Tall unit" (210 cm cabinet, oven at eye level): a flush black
 * glass front with a steel handle. The window glows orange while it heats; a bound door contact lowers the door.
 */
export function Oven({ v }: P) {
  const tall = v.opts.variant === 'tall'
  const on = working(v)
  const open = contactOpen(v)
  const glass = useLitMaterial('#22262d', on, '#ff9a4a', 0.9, 1.3)
  const door = useEased(open ? 1.5 : 0, 5, 'x')
  const y0 = tall ? 0.9 : 0.12
  const oven = (
    <group position={[0, y0, 0]}>
      <Box size={[W - 0.03, 0.6, 0.02]} position={[0, 0.3, FRONT - 0.008]} color="#2a2d33" shadow={false} />
      {open && [0.16, 0.3].map((y) => <Box key={y} size={[0.46, 0.006, 0.3]} position={[0, y, FRONT - 0.05]} color="#8d9197" shadow={false} />)}
      <group ref={door} position={[0, 0.012, FRONT + 0.004]}>
        <Box size={[W - 0.02, 0.55, 0.03]} position={[0, 0.275, 0.005]} material={BLACK} radius={0.005} />
        <Box size={[0.42, 0.27, 0.004]} position={[0, 0.235, 0.0205]} material={glass} shadow={false} />
        <Box size={[0.46, 0.014, 0.016]} position={[0, 0.48, 0.05]} color={C.steel} radius={0.005} />
        {[-0.2, 0.2].map((x) => (
          <Box key={x} size={[0.012, 0.012, 0.034]} position={[x, 0.48, 0.032]} color={C.steel} shadow={false} />
        ))}
      </group>
      <Box size={[W - 0.02, 0.1, 0.03]} position={[0, 0.62, FRONT + 0.009]} material={BLACK} radius={0.005} shadow={false} />
      <OvenPanel y={0.62} z={FRONT + 0.0255} on={on || !v.bound} />
      {on && <Glow position={[0, 0.25, FRONT + 0.12]} color="#ff9a4a" opacity={v.night ? 0.55 : 0.22} size={0.8} />}
    </group>
  )
  if (!tall)
    return (
      <group>
        <Box size={[W - 0.02, 0.1, D - 0.06]} position={[0, 0.05, -0.03]} color={C.ink} shadow={false} />
        <Box size={[W, 0.77, D - 0.02]} position={[0, 0.485, -0.01]} material={mat(C.front)} />
        <Box size={[W + 0.02, 0.035, D + 0.03]} position={[0, 0.8925, 0.005]} color={C.worktop} />
        {oven}
      </group>
    )
  return (
    <group>
      <Box size={[W - 0.02, 0.08, D - 0.06]} position={[0, 0.04, -0.03]} color={C.ink} shadow={false} />
      <Box size={[W, 2.02, D - 0.02]} position={[0, 1.09, -0.01]} color={C.front} />
      {/* bottom drawers and top door */}
      {[0.285, 0.685].map((y) => (
        <group key={y}>
          <Box size={[W - 0.006, 0.394, 0.02]} position={[0, y, FRONT - 0.008]} color={C.front} shadow={false} />
          <Box size={[0.16, 0.01, 0.018]} position={[0, y + 0.155, FRONT + 0.01]} color={C.ink} shadow={false} />
        </group>
      ))}
      <Box size={[W - 0.006, 0.515, 0.02]} position={[0, 1.84, FRONT - 0.008]} color={C.front} shadow={false} />
      <Box size={[0.01, 0.16, 0.018]} position={[0.25, 1.7, FRONT + 0.01]} color={C.ink} shadow={false} />
      {oven}
    </group>
  )
}

const BOTTLE = clearGlass('#a5d0ec', 0.14, 0.72)
const WATER = clearGlass('#3a8fcb', 0.32, 0.6, true)
const WATER_TOP = filmMaterial({ tint: '#9fd0ee', size: 0.09, wave: 0.05, net: 0.5, thick: 0.3 })

/**
 * Water dispenser: 34 × 36 cm body, tap nook at the front (red hot tap, blue cold tap, drip tray).
 * "Top": upside down 19 L bottle (translucent blue, with water). "Bottom": bottle inside the cabinet, flat top.
 * While the bound plug is on, the heating and cooling LEDs light up; at night the tap nook glows softly.
 */
export function WaterDispenser({ v }: P) {
  const bottom = v.opts.variant === 'bottom'
  const SW = 0.32
  const SD = 0.34
  const SF = SD / 2
  const H2 = bottom ? 1.02 : 0.92
  const hot = useLitMaterial('#6d7178', v.on, '#ff6a5c', 1, 2)
  const cold = useLitMaterial('#6d7178', v.on, '#5fb0ff', 1, 2)
  const power = useLitMaterial('#6d7178', v.on, C.ok, 1, 2)
  const nook = H2 - 0.36
  return (
    <group>
      <Box size={[SW, H2, SD]} position={[0, H2 / 2, 0]} color={C.white} radius={0.02} />
      {/* dark glass front with the tap nook, drip tray and taps */}
      <Box size={[0.27, 0.44, 0.006]} position={[0, nook + 0.05, SF + 0.001]} material={BLACK} radius={0.003} shadow={false} />
      <Box size={[0.2, 0.012, 0.07]} position={[0, nook - 0.115, SF + 0.03]} color={C.steel} />
      {[-0.055, 0.055].map((x, i) => (
        <group key={x} position={[x, nook + 0.07, SF]}>
          <Cyl r={0.013} h={0.045} position={[0, -0.012, 0.03]} color={C.steel} segments={20} />
          <Box size={[0.022, 0.012, 0.035]} position={[0, 0.014, 0.018]} color={C.steel} shadow={false} />
          <Box size={[0.026, 0.026, 0.006]} position={[0, 0.045, 0.006]} material={i ? cold : hot} radius={0.003} shadow={false} />
        </group>
      ))}
      <Box size={[0.05, 0.004, 0.003]} position={[0, nook + 0.18, SF + 0.005]} material={power} shadow={false} />
      {/* lower part: vents or the bottle cabinet door */}
      {bottom ? (
        <>
          <Box size={[SW - 0.03, 0.42, 0.006]} position={[0, 0.25, SF + 0.002]} color={C.offWhite} shadow={false} />
          <Box size={[0.01, 0.12, 0.018]} position={[0.12, 0.34, SF + 0.012]} color={C.ink} shadow={false} />
        </>
      ) : (
        [0.14, 0.17, 0.2, 0.23].map((y) => <Box key={y} size={[0.2, 0.005, 0.003]} position={[0, y, SF + 0.001]} color="#9da1a7" shadow={false} />)
      )}
      {/* cup holder on the side */}
      <Cyl r={0.035} h={0.2} position={[SW / 2 + 0.036, nook - 0.02, 0.06]} color="#d9dbde" segments={24} />
      <Cyl r={0.038} h={0.012} position={[SW / 2 + 0.036, nook + 0.085, 0.06]} color={C.white} segments={24} shadow={false} />
      {!bottom && (
        <group position={[0, H2, 0]}>
          <Cyl r={0.06} h={0.03} position={[0, 0.015, 0]} color={C.steel} segments={28} />
          <Cyl r={0.03} h={0.05} position={[0, 0.045, 0]} material={BOTTLE} segments={20} shadow={false} />
          <Cyl r={0.135} rTop={0.135} h={0.36} position={[0, 0.27, 0]} material={BOTTLE} segments={36} shadow={false} />
          <Cyl r={0.04} rTop={0.135} h={0.06} position={[0, 0.06, 0]} material={BOTTLE} segments={36} shadow={false} />
          <Cyl r={0.124} h={0.25} position={[0, 0.215, 0]} material={WATER} segments={36} shadow={false} />
          <mesh position-y={0.342} geometry={ovalPlane(0.248, 0.248)} material={WATER_TOP} renderOrder={3} />
          {[0.18, 0.34].map((y) => (
            <Cyl key={y} r={0.138} h={0.012} position={[0, y, 0]} material={BOTTLE} segments={36} shadow={false} />
          ))}
        </group>
      )}
      {v.on && v.night && <Glow position={[0, nook, SF + 0.12]} color="#dfeeff" opacity={0.3} size={0.45} />}
    </group>
  )
}
