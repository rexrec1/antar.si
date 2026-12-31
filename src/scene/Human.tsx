import { Billboard } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { memo, useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { FRAMES } from './humanFrame'
import { browsFor, tallOf, type HumanRefs } from './humanAnim'
import type { Look } from './humanLook'
import { makeRig, propMaterial, propParts, type PropName } from './humanModel'
import { humanShape } from './humanShape'
import { blanketShape } from './humanBlanket'
import { mat } from './kit/primitives'
import { sendFirst } from './sendFirst'

/*
 * A person: one mesh bent by its bones (humanModel.ts), with a lighter shape while they are small in the picture
 * (humanShape.ts); motion in humanAnim.ts. The root is between the feet, local +z forward, ground at y = 0. People cast
 * shadows (in sunlight and in walk mode); not clickable.
 */

const noRay = () => {}

/** Letter "z" (above the head of a sleeper) */
let zGeo: THREE.ShapeGeometry | null = null
function zShape() {
  if (zGeo) return zGeo
  zGeo = new THREE.ShapeGeometry(
    new THREE.Shape()
      .moveTo(0, 0.3)
      .lineTo(0.3, 0.3)
      .lineTo(0.3, 0.24)
      .lineTo(0.09, 0.06)
      .lineTo(0.3, 0.06)
      .lineTo(0.3, 0)
      .lineTo(0, 0)
      .lineTo(0, 0.06)
      .lineTo(0.21, 0.24)
      .lineTo(0, 0.24)
      .closePath(),
  )
  return zGeo
}
const DISC = new THREE.CircleGeometry(0.3, 28)

/** The full shape above this share of the picture's height, the light one below the second */
const SHARE_NEAR = 0.24
const SHARE_FAR = 0.19
const _at = new THREE.Vector3()

/** A body takes on a shape; until it has one there is nothing to see */
function wear(mesh: THREE.Mesh, shape: THREE.BufferGeometry) {
  if (mesh.geometry === shape) return
  mesh.geometry = shape
  mesh.visible = true
}

export const Human = memo(function Human({ look, register }: { look: Look; register: (r: HumanRefs | null) => void }) {
  const rig = useMemo(() => makeRig(look), [look])
  const props = propParts()
  const invalidate = useThree((s) => s.invalidate)
  const root = useRef<THREE.Group>(null)
  const things = useRef<Partial<Record<PropName, THREE.Mesh>>>({})
  const blanket = useRef<THREE.Mesh>(null)
  const zzz = useRef<THREE.Group>(null)
  const shadow = useRef<THREE.Mesh>(null)
  const blanketMat = useMemo(() => mat(look.blanket, { roughness: 0.92, finish: 'fabric' }), [look.blanket])
  const { scale } = FRAMES[look.kind]

  useEffect(() => {
    if (!root.current || !blanket.current || !zzz.current || !shadow.current) return
    register({
      root: root.current,
      scale,
      tall: tallOf(scale),
      body: rig.body,
      bones: rig.bones,
      props: things.current as Record<PropName, THREE.Object3D>,
      blanket: blanket.current,
      zzz: zzz.current,
      shadow: shadow.current,
      lid: 0,
    })
    return () => register(null)
  }, [register, rig, scale])
  useEffect(() => () => rig.skeleton.dispose(), [rig])
  useEffect(() => sendFirst((gl) => void (root.current?.visible && rig.mesh.visible && rig.skeleton.send(gl))), [rig])

  // The shape: the light one at once, the full one when the person is large enough in the picture
  const near = useRef(false)
  useFrame(({ camera }) => {
    const o = root.current
    if (!o?.visible) return
    const cam = camera as THREE.PerspectiveCamera
    const d = _at.setFromMatrixPosition(o.matrixWorld).distanceTo(cam.position)
    const share = tallOf(scale) / Math.max(0.01, 2 * d * Math.tan(((cam.fov ?? 50) * Math.PI) / 360))
    if (share > SHARE_NEAR) near.current = true
    else if (share < SHARE_FAR) near.current = false
    const shape = (near.current && humanShape(look, false, invalidate)) || humanShape(look, true, invalidate)
    if (shape) wear(rig.mesh, shape)
    browsFor(rig.bones, cam.position)
  })

  return (
    <group ref={root} visible={false}>
      {/* Soft contact shadow under the feet */}
      <mesh ref={shadow} geometry={DISC} rotation-x={-Math.PI / 2} position-y={0.004} scale={scale} raycast={noRay} renderOrder={1}>
        <meshBasicMaterial color="#1b1f33" transparent opacity={0.2} depthWrite={false} />
      </mesh>
      <group scale={scale}>
        <primitive object={rig.body} />
        <primitive object={rig.mesh} />
        {(Object.keys(props) as PropName[]).map((k) => (
          <mesh key={k} ref={(o) => void (things.current[k] = o ?? undefined)} geometry={props[k]} material={propMaterial} scale={1 / scale} visible={false} raycast={noRay} castShadow />
        ))}
      </group>
      {/* Lying down: blanket and "z z" */}
      <mesh ref={blanket} geometry={blanketShape()} material={blanketMat} raycast={noRay} visible={false} castShadow receiveShadow />
      <group ref={zzz} visible={false}>
        <Billboard>
          <mesh geometry={zShape()} scale={0.3} raycast={noRay} renderOrder={12}>
            <meshBasicMaterial color="#8f7cff" toneMapped={false} side={THREE.DoubleSide} />
          </mesh>
          <mesh geometry={zShape()} scale={0.2} position={[0.11, 0.12, 0]} raycast={noRay} renderOrder={12}>
            <meshBasicMaterial color="#8f7cff" toneMapped={false} side={THREE.DoubleSide} />
          </mesh>
        </Billboard>
      </group>
    </group>
  )
})
