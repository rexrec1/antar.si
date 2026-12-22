import { Billboard } from '@react-three/drei'
import { useMemo, type ComponentType } from 'react'
import * as THREE from 'three'
import { thirstOf } from '@/model/plants'
import { entitiesOf, keep, useEase } from './common'
import { DryCtx, type Dryness } from './foliage'
import type { Visual } from './visual'

/*
 * Plants that know how they are (model/plants.ts): while the soil is dry the leaves hang and turn yellow, and a drop of
 * water stands above the pot; once watered they slowly rise again. The leaves read the dryness from DryCtx (foliage.tsx),
 * so every plant model works as it is.
 */

type P = { v: Visual }

const drop = () =>
  keep('thirst-drop', () => {
    const s = new THREE.Shape()
    s.moveTo(0, 0.62)
    s.bezierCurveTo(0.1, 0.36, 0.38, 0.1, 0.38, -0.18)
    s.absarc(0, -0.18, 0.38, 0, Math.PI, true)
    s.bezierCurveTo(-0.38, 0.1, -0.1, 0.36, 0, 0.62)
    return new THREE.ShapeGeometry(s, 20)
  })
const shine = () =>
  keep('thirst-shine', () => {
    const s = new THREE.Shape()
    s.absarc(0, -0.18, 0.26, Math.PI * 1.05, Math.PI * 1.45, false)
    s.absarc(0, -0.18, 0.19, Math.PI * 1.45, Math.PI * 1.05, true)
    return new THREE.ShapeGeometry(s, 12)
  })

/** The drop above a thirsty plant: faces the camera, no part of the item's size */
function Drop({ y, size }: { y: number; size: number }) {
  const aid = { selectionAid: true }
  return (
    <Billboard position={[0, y, 0]}>
      <group scale={size}>
        <mesh geometry={drop()} scale={1.22} position={[0, -0.03, 0]} renderOrder={12} userData={aid} raycast={() => null}>
          <meshBasicMaterial color="#ffffff" toneMapped={false} />
        </mesh>
        <mesh geometry={drop()} position-z={0.002} renderOrder={13} userData={aid} raycast={() => null}>
          <meshBasicMaterial color="#2d8fe0" toneMapped={false} />
        </mesh>
        <mesh geometry={shine()} position-z={0.004} renderOrder={14} userData={aid} raycast={() => null}>
          <meshBasicMaterial color="#d6ecff" toneMapped={false} />
        </mesh>
      </group>
    </Billboard>
  )
}

function Potted({ v, Plant, thirsty, y, size, soil }: P & { Plant: ComponentType<P>; thirsty: boolean; y: number; size: number; soil?: number }) {
  const dry = useMemo<Dryness>(() => ({ value: 0, soil }), [soil])
  useEase(thirsty ? 1 : 0, (k) => setDry(dry, k), 1.2)
  return (
    <DryCtx value={dry}>
      <Plant v={v} />
      {thirsty && <Drop y={y} size={size} />}
    </DryCtx>
  )
}
const setDry = (dry: Dryness, k: number) => {
  dry.value = k
}

/**
 * The model of a plant that shows its thirst once a soil sensor or plant entity is bound; y, size: of the drop above it;
 * soil: height of the soil in a bed of small plants
 */
export function thirsty(Plant: ComponentType<P>, y: number, size = 0.13, soil?: number): ComponentType<P> {
  return function ThirstyPlant({ v }: P) {
    const state = thirstOf(entitiesOf(v))
    return state ? <Potted v={v} Plant={Plant} thirsty={state.thirsty} y={y} size={size} soil={soil} /> : <Plant v={v} />
  }
}
