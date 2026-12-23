import * as THREE from 'three'
import type { Activity } from '@/model/people'
import { ARM, BROW, HIP_Y, LEG, LIDS, SPREAD, TALL, type Bone } from './humanFrame'
import type { PropName } from './humanModel'

/*
 * Character motion, so people move realistically and do things instead of standing still. A pure function: from the
 * person's state (walk blend and step phase, sit and lie blend, activity, time) it computes the pose and applies it to the
 * bones. Components are blended, transitions are smooth:
 * - standing: breathing (chest), weight shift (hips slide sideways, one knee bends slightly), loose arms; whoever stands
 *   idle crosses the arms or puts a hand into the pocket now and then;
 * - walking: thigh, knee (bends in the swing) and ankle (heel strike, toe push off); the hips rise and fall, rotate and
 *   shift sideways, the torso and shoulders counter rotate, the arms swing with the opposite leg (the elbow bends going
 *   forward), the head stays steady;
 * - sitting: the hips go down onto the seat, the soles rest on the floor, the back leans back; lying: on the back, the
 *   blanket rises with the breath;
 * - activities (people.ts > Activity): phone, book, TV, keyboard, eating, chopping, stirring, washing, brushing teeth,
 *   fridge, folding; looking around when idle; blinking.
 * For an activity the hands are given a place (on the keyboard, at the mouth, at the button on the wall), and the arm
 * follows: shoulder and elbow are solved from it (solveArm), so the hand is where the thing is, whoever stands there.
 * Joint directions: +x on the x axis swings a limb back (the knee bends backward, the toes point down) and bends the
 * torso and head forward. Lengths are those of someone of 1.72 m; heights of the world are divided by the size of the person.
 */

export interface HumanRefs {
  /** Placed by whoever moves the person (position, heading, fading in) */
  root: THREE.Group
  /** Size of the person (humanFrame.ts > FRAMES) and how tall they are (m) */
  scale: number
  tall: number
  body: THREE.Group
  bones: Record<Bone, THREE.Bone>
  props: Record<PropName, THREE.Object3D>
  blanket: THREE.Object3D
  zzz: THREE.Object3D
  shadow: THREE.Object3D
  /** How far the eyes are closed now */
  lid: number
}

/** How far the upper lid turns to meet the lower one (radians) */
const SHUT = ((LIDS.up + LIDS.down - 1.5) * Math.PI) / 180
/** How far an activity has to have begun for its thing to be in the hand */
const HAS = 0.78

/** Height of the top of the head of a person of this size */
export const tallOf = (scale: number) => TALL * scale

export interface AnimState {
  /** Seconds (with a per person offset) */
  t: number
  /** Walk blend 0-1 and step phase (radians; one cycle per ~1.3 m) */
  walk: number
  phase: number
  /** Speed factor (0.4-1.2): amplitude of the stride and arm swing */
  pace: number
  /** Sit and lie blend 0-1 */
  sit: number
  lie: number
  /** Height of the seat or the mattress (m) */
  seatY: number
  lean: number
  /** Activity and its blend (1 once settled); time since the activity started (s) */
  activity: Activity
  act: number
  actAge: number
  /** Height the hand reaches to when pressing a device (m) */
  reach: number
  /** Head look offset (left-right, up-down; radians) */
  lookYaw: number
  lookPitch: number
  /** Whether the eyes are blinking */
  blink: boolean
  /** Per person seed (so motions are not in sync) */
  seed: number
}

type Pose = Record<(typeof KEYS)[number], number>
const KEYS = [
  'hipX', 'hipY', 'hipZ', 'hipRX', 'hipRY', 'hipRZ',
  'spX', 'spY', 'spZ', 'chX', 'chY', 'chZ', 'nkX', 'hdX', 'hdY', 'hdZ',
  'thNX', 'thNZ', 'thPX', 'thPZ', 'knN', 'knP', 'ftN', 'ftP',
  'arNX', 'arNY', 'arNZ', 'arPX', 'arPY', 'arPZ', 'elN', 'elP',
  'hnNX', 'hnNY', 'hnNZ', 'hnPX', 'hnPY', 'hnPZ', 'gripN', 'gripP',
  'bdX', 'bdY', 'bdZ', 'tlX', 'tlZ', 'eyX',
] as const

/** Knee to sole: leg angles of the sitting pose */
const SOLE = LEG.shin + LEG.sole
const zero = (): Pose => Object.fromEntries(KEYS.map((k) => [k, 0])) as Pose
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
/** Moves a toward b by t (in place) */
function blend(a: Pose, b: Pose, t: number) {
  if (t <= 0) return a
  for (const k of KEYS) a[k] = lerp(a[k], b[k], Math.min(1, t))
  return a
}
const smooth = (x: number) => x * x * (3 - 2 * x)
const pos = (x: number) => Math.max(0, x)
/** 0 most of the time, 1 around the top of a slow wave: something done now and then */
const now = (wave: number, share: number) => smooth(Math.min(1, pos(wave - share) / (1 - share) / 0.6))

/** Standing: breathing, weight shift, loose arms */
function stand(s: AnimState): Pose {
  const p = zero()
  const t = s.t
  const shift = Math.sin(t * 0.33 + s.seed)
  p.hipY = HIP_Y - 0.004 - 0.006 * Math.abs(shift)
  p.hipX = 0.02 * shift
  p.hipRZ = 0.04 * shift
  p.spZ = -0.035 * shift
  p.chZ = -0.02 * shift
  // the weight bearing leg is straight, the other knee bends slightly
  p.knN = 0.04 + 0.12 * pos(shift)
  p.knP = 0.04 + 0.12 * pos(-shift)
  p.thNX = -0.02 - 0.06 * pos(shift)
  p.thPX = -0.02 - 0.06 * pos(-shift)
  p.ftN = -(p.thNX + p.knN)
  p.ftP = -(p.thPX + p.knP)
  p.thNZ = -0.035 - 0.022 * shift
  p.thPZ = 0.035 - 0.022 * shift
  // breathing: the chest rises slightly
  p.chX = -0.018 * Math.sin(t * 1.7 + s.seed)
  p.nkX = 0.02
  p.arNZ = -0.1
  p.arPZ = 0.1
  p.arNX = 0.04 + 0.02 * Math.sin(t * 0.9 + s.seed)
  p.arPX = 0.04 - 0.02 * Math.sin(t * 0.9 + s.seed + 1)
  p.elN = -0.24
  p.elP = -0.24
  p.hnNY = 0.4
  p.hnPY = -0.4
  p.hnNZ = 0.06
  p.hnPZ = -0.06
  p.gripN = 0.16
  p.gripP = 0.16
  return p
}

/** Walk cycle */
function walk(s: AnimState): Pose {
  const p = zero()
  const a = s.phase
  const sn = Math.sin(a)
  const cs = Math.cos(a)
  const amp = s.pace
  // thighs: the right leg is in front when sin > 0
  p.thNX = -0.06 - 0.43 * sn * amp
  p.thPX = -0.06 + 0.43 * sn * amp
  p.thNZ = -0.012
  p.thPZ = 0.012
  // knee: bends a lot in the swing (leg moving forward), a little in the stance
  p.knN = 0.1 + 0.98 * amp * pos(Math.cos(a + 0.6)) ** 1.4
  p.knP = 0.1 + 0.98 * amp * pos(Math.cos(a + Math.PI + 0.6)) ** 1.4
  // foot: sole parallel to the ground in the stance, toes up when reaching forward (heel strike), toes down behind (push off)
  const foot = (th: number, kn: number, swing: number) => -(th + kn) * (1 - swing) + swing * 0.22 - 0.12 * pos(-th) * (1 - swing)
  p.ftN = foot(p.thNX, p.knN, smooth(pos(Math.cos(a + 0.4))))
  p.ftP = foot(p.thPX, p.knP, smooth(pos(Math.cos(a + Math.PI + 0.4))))
  // hips: highest when the legs are vertical, rotate toward the forward leg, shift over the stance leg
  p.hipY = HIP_Y - 0.012 - 0.026 * amp + 0.028 * amp * Math.abs(cs)
  p.hipRY = 0.13 * sn * amp
  p.hipX = 0.018 * cs
  p.hipRZ = 0.045 * cs
  // torso and shoulders rotate against the hips and lean slightly forward; the head stays steady
  p.spX = 0.045 * amp
  p.spY = -0.11 * sn * amp
  p.chY = -0.11 * sn * amp
  p.spZ = -0.03 * cs
  p.hdY = 0.08 * sn * amp
  p.hdX = -0.04
  p.nkX = 0.02
  // arms swing with the opposite leg; the elbow of the forward arm bends more
  p.arNX = 0.06 + 0.42 * sn * amp
  p.arPX = 0.06 - 0.42 * sn * amp
  p.arNZ = -0.11
  p.arPZ = 0.11
  p.elN = -0.32 - 0.5 * pos(-sn) * amp
  p.elP = -0.32 - 0.5 * pos(sn) * amp
  p.hnNY = 0.3
  p.hnPY = -0.3
  p.gripN = 0.3
  p.gripP = 0.3
  // the ponytail swings with the steps
  p.tlX = 0.12 * Math.abs(cs) - 0.04
  p.tlZ = 0.16 * sn * amp
  return p
}

/** Sitting: hips down onto the seat, feet on the floor, back leaning back, hands on the thighs */
function sit(s: AnimState, k: number): Pose {
  const p = zero()
  const seat = s.seatY / k
  const h = seat + 0.092
  p.hipY = h
  p.hipZ = -0.07
  // The thigh slopes down to a knee that lets the sole rest on the floor; on a high seat the legs hang
  const tilt = h > SOLE ? Math.min(0.6, Math.asin(Math.min(1, (h - SOLE) / LEG.thigh))) : 0
  const reach = h < SOLE ? Math.acos(Math.max(0, h / SOLE)) : 0
  const vary = Math.sin(s.seed * 7.3)
  p.thNX = p.thPX = -Math.PI / 2 + tilt
  p.thNZ = -0.05 - 0.03 * pos(vary)
  p.thPZ = 0.05 + 0.03 * pos(-vary)
  p.knN = Math.PI / 2 - tilt - reach + 0.1 * vary
  p.knP = Math.PI / 2 - tilt - reach - 0.08 * vary
  p.ftN = -(p.thNX + p.knN)
  p.ftP = -(p.thPX + p.knP)
  p.spX = -0.02 - s.lean * 0.6
  p.chX = 0.03 - s.lean * 0.4 - 0.015 * Math.sin(s.t * 1.6 + s.seed)
  p.nkX = 0.03
  p.hdX = s.lean * 0.75
  // hands on the thighs
  p.arNX = p.arPX = -0.34 + s.lean
  p.arNZ = -0.1
  p.arPZ = 0.1
  p.elN = p.elP = -0.92
  p.hnNX = p.hnPX = 0.12
  p.hnNY = 1.25
  p.hnPY = -1.25
  p.gripN = p.gripP = 0.1
  return p
}

/** Lying: on the back, head toward local -z (headboard), arms at the sides */
function lie(s: AnimState, k: number): Pose {
  const p = zero()
  p.bdX = -Math.PI / 2
  p.bdY = s.seatY / k + 0.102
  p.bdZ = 0.88
  p.hipY = HIP_Y
  p.arNZ = -0.17
  p.arPZ = 0.17
  p.elN = p.elP = -0.2
  p.hdX = 0.14
  p.nkX = 0.08
  p.ftN = p.ftP = 0.45
  p.chX = -0.03 * Math.sin(s.t * 1.1 + s.seed)
  return p
}

/* ---------- where the hands go ---------- */

type V3 = readonly [number, number, number]
/** A place for a hand: the wrist, and which way the thumb points (that keeps a cup upright) */
interface Grasp {
  at: V3
  thumb: V3
  /** Which way the elbow goes (out, down and back when not given) */
  elbow?: V3
}
/** What the two hands do in an activity: how much of it (0 the arm hangs as before), how closed the hand is */
interface Hands {
  right?: Grasp
  left?: Grasp
  rightOn?: number
  leftOn?: number
  gripN?: number
  gripP?: number
}

/** Palms down (typing), thumbs toward each other */
const DOWN = { right: [1, 0.1, 0.12] as V3, left: [-1, 0.1, 0.12] as V3 }
const mixV = (a: V3, b: V3, k: number): V3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]
const mixG = (a: Grasp, b: Grasp, k: number): Grasp => (k <= 0 ? a : { at: mixV(a.at, b.at, k), thumb: mixV(a.thumb, b.thumb, k), elbow: k > 0.5 ? b.elbow : a.elbow })

const _chest = new THREE.Matrix4()
const _toChest = new THREE.Matrix4()
const _m = new THREE.Matrix4()
const _v = new THREE.Vector3()
const _one = new THREE.Vector3(1, 1, 1)
const _qa = new THREE.Quaternion()
const _qb = new THREE.Quaternion()

/** Prop held for the activity (in the right hand; the book in both) */
export const PROP_OF: Partial<Record<Activity, PropName>> = { phone: 'phone', read: 'book', cook: 'knife', stir: 'spoon', brush: 'brush', tv: 'mug', snack: 'bowl', drink: 'glass' }

/** A place in the room, from the soles of the person (heights in meters), as their chest sees it */
function floor(at: V3, thumb: V3, k: number, elbow?: V3): Grasp {
  _v.set(at[0], at[1] / k, at[2]).applyMatrix4(_toChest)
  const p: V3 = [_v.x, _v.y, _v.z]
  _v.set(...thumb).transformDirection(_toChest)
  return { at: p, thumb: [_v.x, _v.y, _v.z], elbow }
}

/** Trunk and head of an activity; what the hands do depends on where the trunk ends up (hands) */
function posture(p: Pose, s: AnimState, k: number) {
  const t = s.t
  const w = s.act
  const set = (key: keyof Pose, v: number, on = w) => (p[key] = lerp(p[key], v, on))
  const add = (key: keyof Pose, v: number) => (p[key] += v * w)
  switch (s.activity) {
    case 'phone':
      set('hdX', 0.4)
      set('nkX', 0.16)
      set('eyX', 0.22)
      add('spX', s.sit > 0.5 ? 0.02 : 0.03)
      add('hdY', 0.05 * Math.sin(t * 0.4 + s.seed))
      break
    case 'read':
      set('hdX', 0.38)
      set('nkX', 0.12)
      set('eyX', 0.2 + 0.05 * Math.sin(t * 1.3))
      add('hdY', 0.06 * Math.sin(t * 0.5 + s.seed))
      break
    case 'tv':
      add('spX', -0.03)
      set('hdX', s.lean * 0.7 - 0.16 * now(Math.sin(t * 0.32 + s.seed), 0.75))
      break
    case 'snack':
      set('hdX', s.lean * 0.7 + 0.08 * now(Math.sin(t * 1.1 + s.seed), 0.45))
      break
    case 'drink':
      set('hdX', 0.04 - 0.22 * now(Math.sin(t * 0.55 + s.seed), 0.55))
      break
    case 'type':
      set('spX', s.sit > 0.5 ? 0.05 : 0.14)
      set('hdX', 0.06)
      set('eyX', 0.1)
      add('hdY', 0.05 * Math.sin(t * 0.6 + s.seed))
      break
    case 'eat': {
      const bite = now(Math.sin(t * 1.3 + s.seed), 0.55)
      set('spX', 0.09 + 0.04 * bite)
      set('hdX', 0.22 - 0.12 * bite)
      break
    }
    case 'cook':
    case 'stir':
      set('spX', 0.1)
      set('chX', 0.06)
      set('hdX', 0.34)
      set('nkX', 0.1)
      set('eyX', 0.18)
      break
    case 'wash':
      set('spX', 0.13)
      set('chX', 0.08)
      set('hdX', 0.34)
      set('nkX', 0.1)
      set('eyX', 0.18)
      break
    case 'brush':
      set('spX', 0.06)
      set('hdX', 0.06)
      break
    case 'fridge':
      set('spX', 0.12)
      set('hdX', 0.2)
      set('hdY', -0.12)
      break
    case 'press': {
      // bends down to a low button, crouches to one near the floor; afterwards looks at the device
      const on = w * pressing(s)
      const y = s.reach / k
      set('spX', 0.02 + 0.42 * pos((1.0 - y) / 0.55), on)
      set('hdX', y < 1.1 ? 0.2 : -0.05)
      const crouch = Math.min(1, pos(0.72 - y) / 0.2)
      if (crouch > 0) {
        set('hipY', p.hipY - 0.2 * crouch, on)
        set('thNX', -0.95 * crouch, on)
        set('thPX', -0.75 * crouch, on)
        set('knN', 1.5 * crouch, on)
        set('knP', 1.45 * crouch, on)
        set('ftN', -0.55 * crouch, on)
        set('ftP', -0.7 * crouch, on)
      }
      break
    }
    case 'browse':
      set('hdY', 0.35 * Math.sin(t * 0.3 + s.seed))
      set('hdX', -0.02 + 0.15 * Math.sin(t * 0.21 + s.seed))
      break
    case 'gaze':
      set('hdY', 0.15 * Math.sin(t * 0.25 + s.seed))
      set('hdX', 0.04)
      break
    case 'fold':
      set('spX', 0.1)
      set('hdX', 0.36)
      set('eyX', 0.15)
      break
    default:
      break
  }
}

/** Pressing: the hand is at the device for the first seconds, then goes down */
const pressing = (s: AnimState) => (s.actAge < 3.2 ? 1 : Math.max(0, 1 - (s.actAge - 3.2) / 0.6))

/**
 * Where the hands are in an activity. In the space of the chest: its joint is the origin, the shoulders are 0.165 above it,
 * the mouth is at [0, 0.31, 0.1] (the fingers end about 0.12 beyond the wrist, which is what is placed here), the lap of someone seated around y -0.2.
 */
function hands(s: AnimState, k: number, wide: number): Hands {
  const t = s.t
  const seated = s.sit > 0.5
  const wave = (speed: number, o = 0) => Math.sin(t * speed + s.seed + o)
  switch (s.activity) {
    case 'phone': {
      // the right hand holds the phone in front of the chest, the left supports it and taps with the thumb
      const y = seated ? -0.05 : 0.02
      return { right: { at: [-0.07, y, 0.225], thumb: [-0.8, 0.38, 0.3] }, left: { at: [0.082, y - 0.022 + 0.004 * pos(wave(9)), 0.215], thumb: [0.8, 0.38, 0.3] }, gripN: 0.4, gripP: 0.5 }
    }
    case 'read': {
      // the book in both hands; now and then the right hand turns a page
      const turn = now(wave(0.7), 0.92)
      const y = seated ? -0.07 : 0
      return {
        right: mixG({ at: [-0.115, y, 0.235], thumb: [-0.8, 0.45, 0.2] }, { at: [-0.02, y + 0.05, 0.27], thumb: [-0.2, 0.9, 0.1] }, turn),
        left: { at: [0.115, y, 0.235], thumb: [0.8, 0.45, 0.2] }, gripN: 0.35, gripP: 0.35,
      }
    }
    case 'tv':
    case 'drink': {
      // a cup in the right hand, a sip now and then
      const sip = s.activity === 'tv' ? now(wave(0.32), 0.75) : now(wave(0.55), 0.55)
      const rest: Grasp = seated ? { at: [-0.13, -0.135, 0.235], thumb: [0.05, 1, 0.08] } : { at: [-0.13, -0.03, 0.25], thumb: [0.05, 1, 0.05] }
      return {
        right: mixG(rest, { at: [-0.066, 0.236, 0.165], thumb: [0, 0.9, -0.42 * sip], elbow: [-1, -0.6, 0] }, sip),
        left: { at: [wide + 0.0, -0.225, 0.2], thumb: [-1, 0.25, 0.1] }, leftOn: seated ? 1 : 0, gripN: 0.85, gripP: 0.1,
      }
    }
    case 'snack': {
      // the bowl rests in the lap on the right hand; the left goes from it to the mouth
      const bite = now(wave(1.1), 0.45)
      const y = seated ? -0.17 : -0.04
      return {
        right: { at: [-0.095, y, 0.2], thumb: [-0.9, 0.1, 0.35] },
        left: mixG({ at: [0.1, y + 0.13, 0.225], thumb: [-0.6, 0.7, 0.2] }, { at: [0.088, 0.232, 0.168], thumb: [-0.4, 0.75, -0.4], elbow: [0.8, -1, 0.1] }, bite), gripN: 0.15, gripP: 0.7,
      }
    }
    case 'type': {
      // on the keyboard, the fingers press in turn; now and then the right hand goes to the mouse
      const mouse = now(wave(0.25), 0.6)
      const y = 0.795
      return {
        right: mixG(floor([-0.095, y + 0.006 * pos(wave(13)), 0.37], DOWN.right, k), floor([-0.25, y - 0.005, 0.39], DOWN.right, k), mouse),
        left: floor([0.095, y + 0.006 * pos(wave(13, 2.1)), 0.37], DOWN.left, k), gripN: 0.22 + 0.12 * wave(13) * (1 - mouse), gripP: 0.22 + 0.12 * wave(11, 2.1),
      }
    }
    case 'eat': {
      // hands on the table; now and then the right one brings a bite to the mouth
      const bite = now(wave(1.3), 0.55)
      return {
        right: mixG(floor([-0.17, 0.815, 0.32], [0.75, 0.6, 0.1], k), { at: [-0.09, 0.23, 0.18], thumb: [0.45, 0.75, -0.35], elbow: [-0.8, -1, 0.1] }, bite),
        left: floor([0.18, 0.81, 0.3], [-0.85, 0.45, 0.1], k), gripN: 0.75, gripP: 0.35,
      }
    }
    case 'cook': {
      // chops: the knife goes up and down, the left hand holds
      const chop = Math.abs(wave(5))
      return { right: floor([-0.125, 0.985 + 0.045 * chop, 0.435], [0.35, 0.85, 0.3 - 0.35 * chop], k), left: floor([0.105, 0.975, 0.455 + 0.012 * wave(0.8)], [-0.95, 0.3, -0.1], k), gripN: 0.95, gripP: 0.55 }
    }
    case 'stir': {
      // the right hand moves the spoon around in the pot, the left holds the handle
      return { right: floor([-0.07 + 0.045 * wave(3), 1.14, 0.44 + 0.035 * Math.cos(t * 3 + s.seed)], [0.15, 1, 0.1], k), left: floor([0.19, 1.0, 0.4], [-0.5, 0.85, 0.1], k), gripN: 0.95, gripP: 0.8 }
    }
    case 'wash': {
      // both hands in the basin, rubbing
      const rub = 0.022 * wave(5)
      return { right: floor([-0.055 + rub * 0.4, 0.96, 0.44 + rub], [0.6, 0.75, 0], k), left: floor([0.055 + rub * 0.4, 0.955, 0.44 - rub], [-0.6, 0.75, 0], k), gripN: 0.45, gripP: 0.45 }
    }
    case 'brush': {
      const rub = 0.011 * wave(9)
      return { right: { at: [-0.1 + rub, 0.232, 0.212], thumb: [0.1, 0.1, -1], elbow: [-1, -0.6, 0] }, left: floor([0.17, 0.92, 0.3], [-0.95, 0.2, 0.2], k), gripN: 0.95, gripP: 0.2 }
    }
    case 'fridge': {
      // the right hand holds the door, the left reaches in and back
      const reach = 0.5 + 0.5 * wave(0.8)
      return { right: floor([-0.42, 1.08, 0.24], [0.1, 1, 0], k), left: floor([0.1, 1.12, 0.3 + 0.22 * reach], [-0.4, 0.9, 0], k), gripN: 0.9, gripP: 0.45 }
    }
    case 'press': {
      const tap = s.actAge < 3.2 ? pos(Math.sin(s.actAge * 6)) : 0
      return { right: floor([-0.05, s.reach - 0.02, 0.36 + 0.03 * tap], [0.9, 0.3, 0.1], k), rightOn: pressing(s), gripN: 0.35 }
    }
    case 'browse': {
      // now and then reaches for a book; the other hand on the hip
      const take = now(wave(0.45), 0.7)
      return { right: floor([-0.1, 1.42, 0.38], [0.1, 1, 0], k), rightOn: take, left: { at: [wide + 0.055, -0.19, 0.045], thumb: [-0.25, 0.5, -0.85], elbow: [1, -0.1, -0.35] }, gripN: 0.6, gripP: 0.35 }
    }
    case 'gaze':
      // hands folded behind the back
      return { right: { at: [-0.035, -0.235, -0.165], thumb: [0.5, 0.8, 0.2], elbow: [-1, -0.2, -0.3] }, left: { at: [0.045, -0.215, -0.185], thumb: [-0.5, 0.8, 0.2], elbow: [1, -0.2, -0.3] }, gripN: 0.7, gripP: 0.5 }
    case 'fold': {
      const f = wave(2.2)
      return { right: floor([-0.15 - 0.03 * f, 1.0 + 0.055 * f, 0.36], [0.55, 0.85, 0], k), left: floor([0.15 + 0.03 * f, 1.0 + 0.055 * f, 0.36], [-0.55, 0.85, 0], k), gripN: 0.6, gripP: 0.6 }
    }
    case 'idle': {
      if (seated) return {}
      // Now and then the arms are crossed or a hand goes into the pocket
      const what = now(wave(0.21), 0.25)
      const kind = Math.floor(Math.abs(Math.sin(s.seed * 3.7)) * 3)
      if (kind === 0) return { right: { at: [0.055, -0.035, 0.175], thumb: [0.2, 0.95, 0.2], elbow: [-1, -0.55, 0.15] }, left: { at: [-0.05, 0.0, 0.2], thumb: [-0.2, 0.95, 0.2], elbow: [1, -0.55, 0.15] }, rightOn: what, leftOn: what, gripN: 0.4, gripP: 0.4 }
      if (kind === 1) return { right: { at: [-wide - 0.018, -0.265, 0.045], thumb: [0.35, 0.1, 0.95], elbow: [-1, -0.3, -0.7] }, rightOn: what, gripN: 0.3 }
      return { left: { at: [wide + 0.055, -0.19, 0.045], thumb: [-0.25, 0.5, -0.85], elbow: [1, -0.1, -0.35] }, leftOn: what, gripP: 0.35 }
    }
    default:
      return {}
  }
}

/* ---------- applying the pose ---------- */

const UPPER = ARM.upper
const FORE = ARM.fore
const _d = new THREE.Vector3()
const _pole = new THREE.Vector3()
const _up = new THREE.Vector3()
const _fo = new THREE.Vector3()
const _x = new THREE.Vector3()
const _y = new THREE.Vector3()
const _z = new THREE.Vector3()
const _q1 = new THREE.Quaternion()
const _q2 = new THREE.Quaternion()
const _q3 = new THREE.Quaternion()
const X = new THREE.Vector3(1, 0, 0)
const Y = new THREE.Vector3(0, 1, 0)
const Z = new THREE.Vector3(0, 0, 1)
const REST = { N: new THREE.Quaternion().setFromAxisAngle(Z, SPREAD), P: new THREE.Quaternion().setFromAxisAngle(Z, -SPREAD) }

/**
 * The arm that brings the wrist to its place (in the space of the chest): how the shoulder, the elbow and the hand turn.
 * The elbow goes out, down and back unless told otherwise; half of the turn of the hand happens in the forearm.
 */
function solveArm(arm: THREE.Bone, elbow: THREE.Bone, hand: THREE.Bone, g: Grasp, side: 1 | -1, on: number) {
  _d.set(...g.at).sub(arm.position)
  const reach = Math.max(0.1, Math.min(UPPER + FORE - 0.004, _d.length()))
  _d.normalize()
  if (g.elbow) _pole.set(...g.elbow)
  else _pole.set(side * 0.5, -1, -0.35)
  const cos = Math.max(-1, Math.min(1, (UPPER * UPPER + reach * reach - FORE * FORE) / (2 * UPPER * reach)))
  _pole.addScaledVector(_d, -_pole.dot(_d)).normalize()
  // Along the upper arm, and along the forearm
  _up.copy(_d).multiplyScalar(cos).addScaledVector(_pole, Math.sqrt(1 - cos * cos))
  _fo.copy(_d).multiplyScalar(reach).addScaledVector(_up, -UPPER).normalize()
  // The hinge of the elbow lets the forearm come forward (local +z)
  _y.copy(_up).negate()
  _z.copy(_pole).addScaledVector(_up, -_pole.dot(_up)).negate().normalize()
  _x.crossVectors(_y, _z)
  _q1.setFromRotationMatrix(_m.makeBasis(_x, _y, _z))
  const bend = -Math.acos(Math.max(-1, Math.min(1, _up.dot(_fo))))
  _q2.setFromAxisAngle(X, bend)
  // The hand: its fingers go on from the forearm, its thumb points where it should
  _y.copy(_fo).negate()
  _z.set(...g.thumb).normalize()
  _z.addScaledVector(_y, -_z.dot(_y))
  if (_z.lengthSq() < 0.05) _z.crossVectors(_x, _y)
  _z.normalize()
  _x.crossVectors(_y, _z)
  _q3.setFromRotationMatrix(_m.makeBasis(_x, _y, _z))
  // How far that is turned around the forearm, seen from the elbow
  _qa.copy(_q1).multiply(_q2).invert().multiply(_q3)
  const twist = 2 * Math.atan2(_qa.y, _qa.w)
  const half = (twist > Math.PI ? twist - 2 * Math.PI : twist < -Math.PI ? twist + 2 * Math.PI : twist) / 2
  _qb.setFromAxisAngle(Y, half)
  _q2.multiply(_qb)
  arm.quaternion.slerp(_q1, on)
  elbow.quaternion.slerp(_q2, on)
  hand.quaternion.slerp(_qb, on)
}

const HALVES: [half: Bone, full: Bone][] = [['halfHipN', 'thighN'], ['halfHipP', 'thighP'], ['halfKneeN', 'kneeN'], ['halfKneeP', 'kneeP'], ['halfElbowN', 'elbowN'], ['halfElbowP', 'elbowP']]
const _id = new THREE.Quaternion()

/** Applies the pose to the bones; the hands go to their places on top of it. */
function apply(r: HumanRefs, p: Pose, s: AnimState) {
  const b = r.bones
  r.body.rotation.set(p.bdX, 0, 0)
  r.body.position.set(0, p.bdY, p.bdZ)
  b.hips.position.set(p.hipX, p.hipY, p.hipZ)
  b.hips.rotation.set(p.hipRX, p.hipRY, p.hipRZ)
  b.spine.rotation.set(p.spX, p.spY, p.spZ)
  b.chest.rotation.set(p.chX, p.chY, p.chZ)
  b.neck.rotation.set(p.nkX, 0, 0)
  b.head.rotation.set(p.hdX, p.hdY, p.hdZ, 'YXZ')
  b.tail.rotation.set(p.tlX, 0, p.tlZ)
  b.thighN.rotation.set(p.thNX, 0, p.thNZ)
  b.thighP.rotation.set(p.thPX, 0, p.thPZ)
  b.kneeN.rotation.set(p.knN, 0, 0)
  b.kneeP.rotation.set(p.knP, 0, 0)
  b.footN.rotation.set(p.ftN, 0, -p.thNZ)
  b.footP.rotation.set(p.ftP, 0, -p.thPZ)
  b.armN.rotation.set(p.arNX, p.arNY, p.arNZ)
  b.armP.rotation.set(p.arPX, p.arPY, p.arPZ)
  b.elbowN.rotation.set(p.elN, 0, 0)
  b.elbowP.rotation.set(p.elP, 0, 0)
  b.handN.rotation.set(p.hnNX, p.hnNY, p.hnNZ)
  b.handP.rotation.set(p.hnPX, p.hnPY, p.hnPZ)
  let [gN, gP] = [p.gripN, p.gripP]
  if (s.act > 0 && s.walk < 0.5 && s.lie < 0.5) {
    // Where the chest is, seen from the soles
    _chest.compose(r.body.position, r.body.quaternion, _one)
    for (const o of [b.hips, b.spine, b.chest]) _chest.multiply(_m.compose(o.position, o.quaternion, _one))
    _toChest.copy(_chest).invert()
    const h = hands(s, r.scale, Math.abs(b.armP.position.x))
    const on = smooth(Math.min(1, s.act)) * (1 - s.walk)
    if (h.right) solveArm(b.armN, b.elbowN, b.handN, h.right, -1, on * (h.rightOn ?? 1))
    if (h.left) solveArm(b.armP, b.elbowP, b.handP, h.left, 1, on * (h.leftOn ?? 1))
    gN = lerp(gN, h.gripN ?? gN, on * (h.rightOn ?? 1))
    gP = lerp(gP, h.gripP ?? gP, on * (h.leftOn ?? 1))
  }
  b.gripN.rotation.set(0, 0, gN * 1.25)
  b.gripP.rotation.set(0, 0, -gP * 1.25)
  for (const [half, full] of HALVES) b[half].quaternion.copy(_id).slerp(b[full].quaternion, 0.5)
  b.halfArmN.quaternion.copy(_id).slerp(_qa.copy(b.armN.quaternion).multiply(REST.N), 0.5)
  b.halfArmP.quaternion.copy(_id).slerp(_qa.copy(b.armP.quaternion).multiply(REST.P), 0.5)
}

/** Held in the fist, from the wrist: where, and turned how */
const IN_HAND: Partial<Record<PropName, { p: V3; r: V3 }>> = {
  mug: { p: [0.052, -0.066, 0.004], r: [Math.PI / 2, 0, 0] },
  glass: { p: [0.045, -0.068, 0.006], r: [Math.PI / 2, 0, 0] },
  bowl: { p: [0.048, -0.075, 0], r: [0, 0, -Math.PI / 2] },
  knife: { p: [0.021, -0.066, 0.012], r: [-1.62, 0, -0.1] },
  spoon: { p: [0.021, -0.066, -0.05], r: [-Math.PI / 2, 0, 0] },
  brush: { p: [0.021, -0.066, 0.05], r: [Math.PI / 2, 0, 0] },
}
const _hand = new THREE.Matrix4()
const _head = new THREE.Vector3()
const _e = new THREE.Euler()

/** Puts the thing into the hand; a phone and a book turn their face to the eyes. */
function hold(r: HumanRefs, name: PropName, o: THREE.Object3D) {
  const b = r.bones
  const chain = (list: THREE.Bone[], m: THREE.Matrix4) => {
    m.copy(_chest)
    for (const j of list) m.multiply(_m.compose(j.position, j.quaternion, _one))
    return m
  }
  chain([b.armN, b.elbowN, b.handN], _hand)
  const fixed = IN_HAND[name]
  if (fixed) {
    _qa.setFromRotationMatrix(_hand)
    o.position.set(...fixed.p).applyMatrix4(_hand)
    o.quaternion.copy(_qa).multiply(_qb.setFromEuler(_e.set(...fixed.r)))
    return
  }
  if (name === 'phone') o.position.set(0.026, -0.082, 0.004).applyMatrix4(_hand)
  else {
    // Between the hands
    o.position.set(0.03, -0.075, 0.0).applyMatrix4(_hand)
    chain([b.armP, b.elbowP, b.handP], _hand)
    o.position.lerp(_v.set(-0.03, -0.075, 0.0).applyMatrix4(_hand), 0.5)
  }
  chain([b.neck, b.head], _hand)
  _head.set(0, 0.095, 0.09).applyMatrix4(_hand)
  _z.copy(_head).sub(o.position).normalize()
  _x.crossVectors(Y, _z).normalize()
  _y.crossVectors(_z, _x)
  o.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _y, _z))
}

/** The person's pose for this frame: blends the components, adds the activity and the gaze, applies it to the bones. */
export function animateHuman(r: HumanRefs, s: AnimState) {
  const k = r.scale
  // Base: standing; shifts toward sitting and lying; walking goes on top of standing
  const p = stand(s)
  if (s.sit > 0) blend(p, sit(s, k), smooth(s.sit))
  if (s.lie > 0) blend(p, lie(s, k), smooth(s.lie))
  if (s.walk > 0) blend(p, walk(s), smooth(s.walk))
  const acting = s.act > 0 && s.walk < 0.5
  if (acting) posture(p, s, k)
  // gaze: the head's own offset (small during activities, large when idle); the eyes go ahead of it
  p.hdY += s.lookYaw * (1 - s.walk) * 0.8
  p.hdX += s.lookPitch * (1 - s.walk) * 0.8
  apply(r, p, s)
  const b = r.bones
  const asleep = s.lie > 0.5 && s.activity === 'sleep'
  const down = p.eyX + s.lookPitch * 0.4
  const side = s.lookYaw * 0.35 * (1 - s.walk)
  b.eyeN.rotation.set(down, side, 0)
  b.eyeP.rotation.set(down, side, 0)
  r.lid += ((s.blink || asleep ? 1 : 0) - r.lid) * 0.7
  const lid = Math.max(-0.08, down * 0.7) * (1 - r.lid) + SHUT * r.lid
  b.lidN.rotation.x = lid
  b.lidP.rotation.x = lid
  // held prop: it grows into the hand once the arm is nearly where it belongs (a bowl on its side would lose its popcorn)
  const taken = s.walk < 0.2 ? smooth(THREE.MathUtils.clamp((s.act - HAS) / (1 - HAS), 0, 1)) : 0
  const prop = taken > 0 ? PROP_OF[s.activity] : undefined
  for (const [name, o] of Object.entries(r.props) as [PropName, THREE.Object3D][]) {
    o.visible = name === prop
    if (!o.visible) continue
    hold(r, name, o)
    o.scale.setScalar(taken / r.scale)
  }
  // blanket and "z z" while sleeping; no shadow while lying
  r.blanket.visible = s.lie > 0.6
  r.zzz.visible = s.lie > 0.9 && s.activity === 'sleep'
  r.shadow.visible = s.lie < 0.5
  if (r.blanket.visible) {
    r.blanket.position.set(0, s.seatY, 0)
    r.blanket.scale.y = 1 + 0.035 * Math.sin(s.t * 1.1 + s.seed)
  }
  if (r.zzz.visible) r.zzz.position.set(0.1, s.seatY + 0.45 + 0.03 * Math.sin(s.t * 1.5), -0.82)
}

const _eye = new THREE.Vector3()
const _toHead = new THREE.Matrix4()
const [nx, ny, nz] = BROW.face
const BROW_FACE = { N: new THREE.Vector3(-nx, ny, nz).normalize(), P: new THREE.Vector3(nx, ny, nz).normalize() }

/**
 * From above, the way the home is mostly seen, the brows of a round face rise toward the temples and everybody would look
 * angry. So their outer ends come down as the viewer climbs, and a face keeps the look it has from the front.
 */
export function browsFor(b: Record<Bone, THREE.Bone>, viewer: THREE.Vector3) {
  const { x, y, z } = _eye.copy(viewer).applyMatrix4(_toHead.copy(b.head.matrixWorld).invert())
  const steep = y / Math.max(1e-6, x * x + z * z)
  const turn = (side: 1 | -1) => THREE.MathUtils.clamp((BROW.back * z - BROW.out * side * x) * steep, -0.1, 0.42)
  b.browN.quaternion.setFromAxisAngle(BROW_FACE.N, turn(-1))
  b.browP.quaternion.setFromAxisAngle(BROW_FACE.P, -turn(1))
}
