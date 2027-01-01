import * as THREE from 'three'
import { C } from './kit/palette'
import { type SunPos } from './sun'

/*
 * The light of the home by the height of the sun: even daylight while it is high, warm and low with long shadows in the
 * morning and the evening, the sky's own colors after it has set, a blue hour, then the night that the lamps light. Day and
 * night are the looks the home has always had; what lies between them goes from one key to the next. Scene.tsx > Lights
 * shows it, ui/useSunlight.ts says where the sun stands.
 */

/** From this height up (degrees) it is plain day, from that one down plain night */
export const FULL = 14
export const GONE = -9

type Tint = readonly [r: number, g: number, b: number]
const PLAIN: Tint = [1, 1, 1]
interface Key {
  /** Height of the sun (degrees) */
  at: number
  sun: string
  sunI: number
  hemiSky: string
  hemiGround: string
  hemi: number
  /** Background: the sky behind the home and the studio floor farther out; towards the sun and away from it it is multiplied with these */
  bg: string
  glow: Tint
  cool: Tint
  /** What the color of the studio floor is multiplied with: its gray would turn mauve in warm light */
  soil: Tint
  /** Strength of the studio environment (reflections and soft light, environment.ts) and how much of each of its looks: day, low sun, dusk, night */
  env: number
  mix: [day: number, low: number, dusk: number, night: number]
  /** 0 day, 1 night: how much the lamps and lit windows carry the picture */
  dark: number
}

/**
 * At night the lamps of the home carry the picture: moon and sky only keep the outlines readable, in a gray close to neutral,
 * so the light of each lamp keeps its own color.
 */
export const DAY: Key = { at: FULL, sun: '#fff0da', sunI: 2.5, hemiSky: '#ffffff', hemiGround: '#eadfd0', hemi: 0.35, bg: C.sky, glow: PLAIN, cool: PLAIN, soil: PLAIN, env: 0.3, mix: [1, 0, 0, 0], dark: 0 }
export const NIGHT: Key = { at: GONE, sun: '#c4cfe8', sunI: 0.72, hemiSky: '#a9b2c6', hemiGround: '#25272d', hemi: 0.34, bg: C.skyNight, glow: PLAIN, cool: PLAIN, soil: PLAIN, env: 0.66, mix: [0, 0, 0, 1], dark: 1 }
const KEYS: Key[] = [
  NIGHT,
  { at: -6, sun: '#a9b6e0', sunI: 0.42, hemiSky: '#8f9fd2', hemiGround: '#343749', hemi: 0.5, bg: '#2f3855', glow: [1.35, 1.05, 1.08], cool: [0.9, 0.94, 1], soil: [1, 1, 1.04], env: 0.62, mix: [0, 0, 0.6, 0.4], dark: 0.86 },
  { at: -3, sun: '#c99cb0', sunI: 0.3, hemiSky: '#aaa8d4', hemiGround: '#67606f', hemi: 0.62, bg: '#72708f', glow: [1.5, 1.08, 0.96], cool: [0.84, 0.92, 1.1], soil: [1.05, 0.99, 1], env: 0.6, mix: [0, 0.12, 0.88, 0], dark: 0.58 },
  { at: -0.8, sun: '#ff7f58', sunI: 1.85, hemiSky: '#d3b6c8', hemiGround: '#a98f92', hemi: 0.57, bg: '#c0928f', glow: [1.24, 0.98, 0.78], cool: [0.84, 0.94, 1.14], soil: [1.23, 1.09, 1.01], env: 0.42, mix: [0, 0.5, 0.5, 0], dark: 0.28 },
  { at: 1.5, sun: '#ff9c58', sunI: 4.4, hemiSky: '#ecd2cc', hemiGround: '#cba78c', hemi: 0.48, bg: '#e0b391', glow: [1.12, 0.96, 0.76], cool: [0.9, 0.98, 1.14], soil: [1.36, 1.18, 1], env: 0.27, mix: [0, 0.9, 0.1, 0], dark: 0.1 },
  { at: 5, sun: '#ffbe74', sunI: 4.9, hemiSky: '#f5e6d6', hemiGround: '#dcbf9f', hemi: 0.43, bg: '#e6cba9', glow: [1.07, 0.98, 0.82], cool: [0.93, 0.99, 1.1], soil: [1.32, 1.19, 1.02], env: 0.23, mix: [0.15, 0.85, 0, 0], dark: 0.02 },
  { at: 9, sun: '#ffdaa8', sunI: 3.55, hemiSky: '#f9f1e6', hemiGround: '#e6d2ba', hemi: 0.38, bg: '#e7dccb', glow: [1.03, 0.99, 0.92], cool: [0.97, 1, 1.05], soil: [1.16, 1.11, 1.04], env: 0.24, mix: [0.6, 0.4, 0, 0], dark: 0 },
  DAY,
]

/** Direction of the light by day and by night, whatever the clock says: from the front left, where it shows the home best */
const BY_DAY = new THREE.Vector3(-11, 16, 7).normalize()
export const BY_NIGHT = new THREE.Vector3(-11, 18, 8).normalize()
/** A low sun shines at least this steeply (degrees): its shadows are long, not endless */
const STEEP = 11

export class Look {
  sun = new THREE.Color()
  hemiSky = new THREE.Color()
  hemiGround = new THREE.Color()
  bg = new THREE.Color()
  glow = new THREE.Color()
  cool = new THREE.Color()
  soil = new THREE.Color()
  /** Towards the light, length 1 */
  dir = new THREE.Vector3()
  sunI = 0
  hemi = 0
  env = 0
  dark = 0
  mix = new THREE.Vector4()

  private numbers(): [keyof Look & ('sunI' | 'hemi' | 'env' | 'dark'), number][] {
    return [['sunI', this.sunI], ['hemi', this.hemi], ['env', this.env], ['dark', this.dark]]
  }

  set(k: Key) {
    for (const c of COLORS) this[c].set(k[c])
    for (const c of TINTS) this[c].setRGB(...k[c])
    this.sunI = k.sunI
    this.hemi = k.hemi
    this.env = k.env
    this.dark = k.dark
    this.mix.set(...k.mix)
    return this
  }

  /** The way towards another look: 0 stays, 1 is there */
  lerp(to: Look, t: number) {
    for (const c of ALL) this[c].lerp(to[c], t)
    for (const [k, v] of this.numbers()) this[k] = v + (to[k] - v) * t
    this.mix.lerp(to.mix, t)
    this.dir.lerp(to.dir, t)
    // Two lights from opposite sides: over the top, not through the floor
    if (this.dir.lengthSq() < 0.05) this.dir.set(0, 1, 0)
    this.dir.normalize()
    return this
  }

  copy(from: Look) {
    return this.lerp(from, 1)
  }

  /** How far it is from another one (the largest difference) */
  from(to: Look) {
    let d = this.dir.distanceTo(to.dir)
    for (const c of ALL) d = Math.max(d, Math.abs(this[c].r - to[c].r), Math.abs(this[c].g - to[c].g), Math.abs(this[c].b - to[c].b))
    for (const [k, v] of this.numbers()) d = Math.max(d, Math.abs(v - to[k]))
    return Math.max(d, apart(this.mix, to.mix))
  }
}
const COLORS = ['sun', 'hemiSky', 'hemiGround', 'bg'] as const
const TINTS = ['glow', 'cool', 'soil'] as const
const ALL = [...COLORS, ...TINTS] as const
/** What the home stands in right now (Scene.tsx > Lights moves it towards the look of the sun) */
export const shownLook = new Look()
/** Largest difference of two mixes of the environment (environment.ts) */
export const apart = (a: THREE.Vector4, b: THREE.Vector4) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.z - b.z), Math.abs(a.w - b.w))

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
/** Shortest way from one angle to another (radians) */
const turn = (a: number, b: number, t: number) => a + (((((b - a) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) * t
const angles = (v: THREE.Vector3) => [Math.atan2(v.x, v.z), Math.asin(v.y)] as const
const RAD = Math.PI / 180

const a = new Look()
const b = new Look()
const grey = new Look()
/** Under clouds a low sun colors little: so much of its color is left under a closed sky */
const MUTED = 0.8

/** How dark it is: 0 day, 1 night. The lamps, lit windows and the sky of the walk go by it */
export function darkness(sun: SunPos | null, night: boolean) {
  const [i, t] = between(heightOf(sun, night))
  return KEYS[i - 1].dark + (KEYS[i].dark - KEYS[i - 1].dark) * t
}
const heightOf = (sun: SunPos | null, night: boolean) => (sun ? Math.max(GONE, Math.min(FULL, sun.elevation)) : night ? GONE : FULL)
/** The key above a height and how far it is towards it from the one below */
function between(h: number): [number, number] {
  const i = Math.max(1, KEYS.findIndex((k) => k.at >= h))
  return [i, (h - KEYS[i - 1].at) / (KEYS[i].at - KEYS[i - 1].at)]
}

/**
 * The look of the home for a sun (null: the even light of day, or of night); up: compass direction of the top of the plan;
 * cloud: how much of the sky is covered (0-1). The sun stays in front of the home while it is high, so its shadows always fall
 * to the side; a low one comes from where it really stands.
 */
export function lookFor(out: Look, sun: SunPos | null, night: boolean, up = 0, cloud = 0): Look {
  const h = heightOf(sun, night)
  const [i, t] = between(h)
  a.set(KEYS[i - 1])
  b.set(KEYS[i])
  for (const l of [a, b]) l.dir.copy(BY_DAY)
  out.copy(a.lerp(b, t))
  if (cloud > 0 && sun) {
    // The same brightness without the colors of the low sun, more of it from the whole sky and less from the sun itself
    grey.set(DAY).dir.copy(BY_DAY)
    b.set(NIGHT).dir.copy(BY_DAY)
    grey.lerp(b, out.dark)
    const { sunI, hemi, env, dark } = out
    const even = cloud * smooth(-3, 1.5, h) * (1 - smooth(5, FULL, h))
    out.lerp(grey, MUTED * cloud)
    Object.assign(out, { sunI: sunI * (1 - 0.3 * even), hemi: hemi * (1 + 0.4 * even), env: env * (1 + 0.5 * even), dark })
  }
  if (!sun) out.dir.copy(night ? BY_NIGHT : BY_DAY)
  else {
    const [dayTurn, daySteep] = angles(BY_DAY)
    const [nightTurn, nightSteep] = angles(BY_NIGHT)
    // East is +x and north -z when the plan points north (sun.ts > sunDirection)
    const own = Math.PI - (sun.azimuth - up) * RAD
    const high = smooth(5, FULL, h)
    const gone = smooth(-2, -6, h)
    const at = turn(turn(own, dayTurn, high), nightTurn, gone)
    const steep = THREE.MathUtils.lerp(THREE.MathUtils.lerp(Math.max(STEEP, h) * RAD, daySteep, high), nightSteep, gone)
    out.dir.set(Math.sin(at) * Math.cos(steep), Math.sin(steep), Math.cos(at) * Math.cos(steep))
  }
  return out
}
