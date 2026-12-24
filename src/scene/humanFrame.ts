/*
 * The skeleton of the people: joints and measures in meters for someone of 1.7 m; whoever is taller or smaller is scaled as
 * a whole (FRAMES > scale), so the same movements fit everybody. Plain numbers, no three.js: the body is sculpted in a
 * worker (humanBody.ts), the bones are built in humanModel.ts and moved in humanAnim.ts.
 * Local +z forward, y = 0 the ground; x < 0 is the person's right (N, negative), x > 0 their left (P, positive).
 */

export type Kind = 'woman' | 'man' | 'girl' | 'boy' | 'child'

export interface Frame {
  /** Size of the whole person; 1 is 1.7 m with hair */
  scale: number
  /** From the middle of the body to the joint of the shoulder and of the hip */
  shoulder: number
  hip: number
  /** Size of the head: younger people have a larger one for their height */
  head: number
}

export const FRAMES: Record<Kind, Frame> = {
  woman: { scale: 0.975, shoulder: 0.142, hip: 0.077, head: 1.12 },
  man: { scale: 1.04, shoulder: 0.161, hip: 0.079, head: 1.1 },
  girl: { scale: 0.905, shoulder: 0.132, hip: 0.071, head: 1.2 },
  boy: { scale: 0.935, shoulder: 0.14, hip: 0.072, head: 1.2 },
  child: { scale: 0.62, shoulder: 0.14, hip: 0.077, head: 1.56 },
}
/** Height with hair at scale 1 */
export const TALL = 1.7

/** Leg: hip joint to knee, knee to ankle, ankle to the ground */
export const LEG = { thigh: 0.415, shin: 0.405, sole: 0.08 }
/** Height of the hip joints */
export const HIP_Y = LEG.thigh + LEG.shin + LEG.sole
/** Arm: shoulder to elbow, elbow to wrist */
export const ARM = { upper: 0.262, fore: 0.238 }
/** Joints of the trunk above the hips (each above the one before; z of the neck and the head) */
export const TRUNK = { spine: 0.095, chest: 0.155, shoulder: 0.155, neck: 0.206, neckZ: -0.012, head: 0.058, headZ: 0.01 }
export const SHOULDER_Y = HIP_Y + TRUNK.spine + TRUNK.chest + TRUNK.shoulder
export const NECK_Y = HIP_Y + TRUNK.spine + TRUNK.chest + TRUNK.neck
export const HEAD_Y = NECK_Y + TRUNK.head
export const HEAD_Z = TRUNK.neckZ + TRUNK.headZ

/** The body is sculpted with the arms spread this far from hanging (radians) */
export const SPREAD = 0.42

/** Middle of the eyeballs from the joint of the head (for a head of size 1), and their radius */
export const EYE = { x: 0.0345, y: 0.0985, z: 0.0565, r: 0.0228 }

/** Middle of the brows on the face, the way it faces there, and how a brow runs from the nose to the temple (head of size 1) */
export const BROW = { x: 0.0335, y: 0.1335, z: 0.084, face: [0.41, 0.22, 0.885], out: 0.91, back: 0.41 } as const

/** How far the lids are open: degrees above and below the middle of the eye */
export const LIDS = { up: 33, down: 31 }

/** Where a ponytail is tied, from the joint of the head (for a head of size 1) */
export const TAIL = { y: 0.196, z: -0.106 }

/**
 * Bones in the order of the skin attributes. The ones called half turn half as far as the joint they sit on and round it
 * off (a knee bent by a right angle stays a knee).
 */
export const BONES = [
  'hips', 'spine', 'chest', 'neck', 'head', 'tail',
  'eyeN', 'eyeP', 'lidN', 'lidP', 'browN', 'browP',
  'thighN', 'thighP', 'halfHipN', 'halfHipP',
  'kneeN', 'kneeP', 'halfKneeN', 'halfKneeP',
  'footN', 'footP',
  'armN', 'armP', 'halfArmN', 'halfArmP',
  'elbowN', 'elbowP', 'halfElbowN', 'halfElbowP',
  'handN', 'handP', 'gripN', 'gripP',
] as const
export type Bone = (typeof BONES)[number]
export const BONE = Object.fromEntries(BONES.map((b, i) => [b, i])) as Record<Bone, number>
