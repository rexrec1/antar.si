import { useFrame, useThree } from '@react-three/fiber'
import { createContext, useContext, useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useView } from '../camera'
import { addWhole } from '../cameraFeed'
import { ambientEnter, ambientLeave, markShadows } from '../frame'
import { shadeOf } from './palette'
import { lit } from './surface'
import { glowTexture, lineGlowTexture, washTexture } from './textures'

/* Effects that make state visible: glow, light, mist, airflow, motion ripple. */

/** Surface material that glows when on (bulb, display, LED). One per item; disposed when the component unmounts. */
export function useLitMaterial(base: string, on: boolean, color: string, level = 1, strength = 1.6) {
  const m = useMemo(() => {
    if (!on || level <= 0) return new THREE.MeshStandardMaterial({ color: shadeOf(base), roughness: 0.45 })
    return lit(new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.35 + level * strength, roughness: 0.45 }))
  }, [base, on, color, level, strength])
  useEffect(() => () => m.dispose(), [m])
  return m
}

/**
 * A halo counts as lying up to 8 cm closer than it is: a face that leans away from the camera does not cut it in half along
 * a hard line. Less than the thickness of a wall, so it does not show on the other side of one.
 */
const closer: THREE.Material['onBeforeCompile'] = (s) => {
  s.vertexShader = s.vertexShader.replace(
    'gl_Position = projectionMatrix * mvPosition;',
    `gl_Position = projectionMatrix * mvPosition;
    float bD = length( mvPosition.xyz );
    vec4 bP = projectionMatrix * vec4( mvPosition.xyz * ( 1.0 - min( 0.08, 0.3 * scale.x ) / max( bD, 0.2 ) ), 1.0 );
    gl_Position.z = bP.z / bP.w * gl_Position.w;`,
  )
}

/** On the heat map only the rooms have a color (scene/HeatLayer.tsx): halos, bands and cones of light are left out */
const useDrained = () => useView((s) => s.heat !== null)

/** Soft light halo facing the camera. */
export function Glow({ position, color, opacity, size = 1.4 }: { position: [number, number, number]; color: string; opacity: number; size?: number }) {
  const tex = useMemo(() => glowTexture(), [])
  const drained = useDrained()
  if (drained || opacity <= 0.01) return null
  return (
    <sprite position={position} scale={[size, size, size]} renderOrder={10}>
      <spriteMaterial map={tex} color={color} transparent opacity={opacity} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} onBeforeCompile={closer} />
    </sprite>
  )
}

/** Shared properties of additive light materials. */
const ADDITIVE = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide } as const

/** A cone a meter long and wide, hanging from its tip and open below (uv.y: 1 at the tip) */
const beamGeometry = new THREE.ConeGeometry(1, 1, 32, 1, true).translate(0, -0.5, 0)

/**
 * The cone of light a lamp at `position` throws down (`up`: upward): h long, r wide at its end. As in a little dust it is
 * brightest where one looks through most of it, so it has no edge, and fades on its way; right in front of the camera it
 * is gone. It takes no press: what stands in the light can be reached.
 */
export function LightBeam({ position, r, h, color, strength, up = false }: { position: [number, number, number]; r: number; h: number; color: string; strength: number; up?: boolean }) {
  const m = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { tint: { value: new THREE.Color(color) }, strength: { value: strength } },
        vertexShader: /* glsl */ `
varying vec3 vN;
varying vec3 vP;
varying float vUp;
void main() {
  vUp = uv.y;
  vN = normalMatrix * normal;
  vec4 p = modelViewMatrix * vec4( position, 1.0 );
  vP = p.xyz;
  gl_Position = projectionMatrix * p;
}`,
        fragmentShader: /* glsl */ `
uniform vec3 tint;
uniform float strength;
varying vec3 vN;
varying vec3 vP;
varying float vUp;
void main() {
  float through = abs( dot( normalize( vN ), normalize( vP ) ) );
  gl_FragColor = vec4( tint, strength * through * through * pow( vUp, 1.4 ) * smoothstep( 0.2, 1.6, length( vP ) ) );
  #include <colorspace_fragment>
}`,
        ...ADDITIVE,
      }),
    [color, strength],
  )
  useEffect(() => () => m.dispose(), [m])
  const drained = useDrained()
  if (drained) return null
  return <mesh position={position} rotation-x={up ? Math.PI : 0} scale={[r, h, r]} geometry={beamGeometry} material={m} renderOrder={9} raycast={noHit} userData={{ selectionAid: true }} />
}

/** Light on water: a halo that lies flat (width, depth), so the surface does not cut it. */
export function Shine({ position, color, opacity, size }: { position: [number, number, number]; color: string; opacity: number; size: [number, number] }) {
  const tex = useMemo(() => glowTexture(), [])
  const drained = useDrained()
  if (drained || opacity <= 0.01) return null
  return (
    <mesh position={position} rotation-x={-Math.PI / 2} scale={[size[0], size[1], 1]} renderOrder={10} raycast={noHit} userData={{ selectionAid: true }}>
      <planeGeometry />
      <meshBasicMaterial map={tex} color={color} opacity={opacity} {...ADDITIVE} />
    </mesh>
  )
}

type GroupProps = { position?: [number, number, number]; rotation?: [number, number, number] }

/**
 * Glow of an LED strip itself: a continuous band of light `length` long along local x (not a row of dotted halos).
 * Two planes, one vertical and one horizontal: it reads as a band from every angle.
 */
export function StripGlow({ length, width = 0.1, color, opacity, ...g }: GroupProps & { length: number; width?: number; color: string; opacity: number }) {
  const tex = useMemo(() => lineGlowTexture(), [])
  const drained = useDrained()
  if (drained || opacity <= 0.01) return null
  return (
    <group {...g}>
      <mesh renderOrder={10}>
        <planeGeometry args={[length + width, width * 2]} />
        <meshBasicMaterial map={tex} color={color} opacity={opacity} {...ADDITIVE} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} renderOrder={10}>
        <planeGeometry args={[length + width, width * 2]} />
        <meshBasicMaterial map={tex} color={color} opacity={opacity} {...ADDITIVE} />
      </mesh>
    </group>
  )
}

/**
 * Light on the surface a strip shines on: `length` × `depth` in the local XY plane, bright at the top edge (y = +depth/2),
 * fading downward. Rotate the group to lay it on a wall (down/up), a counter or the floor; place it 3-5 mm off the surface.
 */
export function Wash({ length, depth, color, opacity, ...g }: GroupProps & { length: number; depth: number; color: string; opacity: number }) {
  const tex = useMemo(() => washTexture(), [])
  const drained = useDrained()
  if (drained || opacity <= 0.01) return null
  return (
    <group {...g}>
      <mesh renderOrder={9}>
        <planeGeometry args={[length, depth]} />
        <meshBasicMaterial map={tex} color={color} opacity={opacity} {...ADDITIVE} />
      </mesh>
    </group>
  )
}


/*
 * How the floor something stands on is drawn (Scene.tsx > Storey). Two contexts, so that lifting the lid wakes only what
 * moves and not every wall.
 */
/** It is in the picture: the floors above the open one wait hidden while the house is open */
export const ShownCtx = createContext(true)
/** Its walls are never cut: it only shows as part of the closed house */
export const WholeCtx = createContext(false)

/**
 * Requests frames at a low rate while an ambient animation (steam, airflow, ripple, fan blades, vacuum) is active.
 * Not in lite mode: there the animation only advances while the camera moves.
 */
export function useAmbient(active: boolean, slow = false) {
  const lite = useView((s) => s.lite)
  const shown = useContext(ShownCtx)
  useEffect(() => {
    if (!active || lite || !shown) return
    ambientEnter(slow)
    return () => ambientLeave(slow)
  }, [active, lite, slow, shown])
}

/** Mist, steam and smoke: soft puffs that rise, spread and fade. */
export function Mist({ active, y = 0.3, color = '#ffffff', size = 1 }: { active: boolean; y?: number; color?: string; size?: number }) {
  const group = useRef<THREE.Group>(null)
  const tex = useMemo(() => glowTexture(), [])
  const seeds = useMemo(() => Array.from({ length: 9 }, (_, i) => ({ phase: (i * 0.618) % 1, dx: Math.sin(i * 2.1) * 0.05, dz: Math.cos(i * 1.7) * 0.05 })), [])
  useAmbient(active)
  useFrame(({ clock }) => {
    const g = group.current
    if (!g) return
    g.visible = active
    if (!active) return
    g.children.forEach((child, i) => {
      const s = seeds[i]
      const t = (clock.elapsedTime * 0.3 + s.phase) % 1
      child.position.set(s.dx * size * (1 + t * 3.4), y + t * 0.75 * Math.sqrt(size), s.dz * size * (1 + t * 3.4))
      child.scale.setScalar((0.16 + t * 0.44) * size)
      ;((child as THREE.Sprite).material as THREE.SpriteMaterial).opacity = (1 - t) ** 1.4 * Math.min(1, t * 6) * 0.5
    })
  })
  return (
    <group ref={group} visible={false}>
      {seeds.map((_, i) => (
        <sprite key={i} raycast={noHit} renderOrder={8}>
          <spriteMaterial map={tex} color={color} transparent opacity={0} depthWrite={false} />
        </sprite>
      ))}
    </group>
  )
}
const noHit = () => null

/**
 * Music note shapes (♪ single, ♫ beamed pair): flat shape geometry, centered, about 1 unit tall. Built once.
 * No font is loaded (instead of drei Text); sized by scale.
 */
let noteGeos: THREE.ShapeGeometry[] | null = null
function noteGeometries() {
  if (noteGeos) return noteGeos
  const head = (x: number, y: number) => new THREE.Shape().absellipse(x, y, 0.5, 0.36, 0, Math.PI * 2, false, 0.35)
  const rect = (x0: number, y0: number, x1: number, y1: number) => new THREE.Shape().moveTo(x0, y0).lineTo(x1, y0).lineTo(x1, y1).lineTo(x0, y1).closePath()
  const flag = new THREE.Shape().moveTo(0.5, 2).bezierCurveTo(0.8, 1.72, 1.2, 1.5, 0.98, 0.92).bezierCurveTo(1.02, 1.36, 0.82, 1.5, 0.5, 1.6).closePath()
  const beam = new THREE.Shape().moveTo(0.38, 1.62).lineTo(1.9, 1.87).lineTo(1.9, 2.17).lineTo(0.38, 1.92).closePath()
  const single = new THREE.ShapeGeometry([head(0, 0), rect(0.38, 0.05, 0.5, 2), flag], 8)
  const double = new THREE.ShapeGeometry([head(0, 0), head(1.4, 0.25), rect(0.38, 0.05, 0.5, 1.9), rect(1.78, 0.3, 1.9, 2.15), beam], 8)
  noteGeos = [single, double].map((g) => {
    g.center()
    g.computeBoundingBox()
    const h = g.boundingBox!.max.y - g.boundingBox!.min.y
    return g.scale(1 / h, 1 / h, 1) as THREE.ShapeGeometry
  })
  return noteGeos
}

const NOTE_COLORS = ['#8f7cff', '#ff6fae', '#4fc3ff', '#b58cff', '#ff8fc4']
const _q = new THREE.Quaternion()
const _qz = new THREE.Quaternion()
const _z = new THREE.Vector3(0, 0, 1)

/**
 * Music notes rising from a playing speaker: five notes face the camera, sway upward, fade in and out. size: note
 * height (m), y: start height. Requests frames only while active (useAmbient); excluded from the selection box and
 * outline (selectionAid).
 */
export function MusicNotes({ active, y, size = 0.07, speed = 1 }: { active: boolean; y: number; size?: number; speed?: number }) {
  const group = useRef<THREE.Group>(null)
  const geos = useMemo(() => noteGeometries(), [])
  const seeds = useMemo(() => Array.from({ length: 5 }, (_, i) => ({ phase: i / 5, sway: 1.7 * i, side: i % 2 ? 1 : -1, geo: i % 3 === 1 ? 1 : 0, color: NOTE_COLORS[i] })), [])
  useAmbient(active)
  useFrame(({ clock, camera }) => {
    const g = group.current
    if (!g) return
    g.visible = active
    if (!active) return
    // Face the camera: undo the group's world rotation, apply the camera's
    g.getWorldQuaternion(_q).invert().multiply(camera.quaternion)
    const t = clock.elapsedTime * 0.3 * speed
    g.children.forEach((child, i) => {
      const s = seeds[i]
      const ph = (t + s.phase) % 1
      child.position.set(s.side * 0.05 + Math.sin(ph * 5 + s.sway) * 0.07, y + ph * 0.7, Math.cos(s.sway) * 0.04)
      child.quaternion.copy(_q).multiply(_qz.setFromAxisAngle(_z, Math.sin(clock.elapsedTime * 2.2 + s.sway) * 0.3))
      child.scale.setScalar(size * (0.75 + 0.35 * Math.sin(ph * Math.PI)))
      ;((child as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.min(1, ph / 0.15) * Math.pow(1 - ph, 0.7) * 0.95
    })
  })
  return (
    <group ref={group} visible={false}>
      {seeds.map((s, i) => (
        <mesh key={i} geometry={geos[s.geo]} renderOrder={12} userData={{ selectionAid: true }}>
          <meshBasicMaterial color={s.color} transparent opacity={0} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  )
}

const noRay = () => null

/** Air sheet out of an outlet: leaves it forward, bends down and widens; u across, v along the flow */
const airSheet = (() => {
  let g: THREE.BufferGeometry | null = null
  return () => {
    if (g) return g
    g = new THREE.PlaneGeometry(1, 1, 8, 18)
    const pos = g.getAttribute('position')
    const uv = g.getAttribute('uv')
    for (let i = 0; i < pos.count; i++) {
      const u = uv.getX(i) - 0.5
      const v = 1 - uv.getY(i)
      uv.setXY(i, u + 0.5, v)
      pos.setXYZ(i, u * (0.72 + 0.45 * v), -1.05 * v ** 1.6, 0.1 + 1.15 * v ** 0.8)
    }
    g.computeVertexNormals()
    return g
  }
})()
const airTime = { value: 0 }
const airMats = new Map<string, THREE.ShaderMaterial>()
function airMat(color: string) {
  let m = airMats.get(color)
  if (!m) {
    m = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uTime: airTime },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uTime;
        varying vec2 vUv;
        float h( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
        float n( vec2 p ) {
          vec2 i = floor( p );
          vec2 f = fract( p );
          f = f * f * ( 3.0 - 2.0 * f );
          return mix( mix( h( i ), h( i + vec2( 1.0, 0.0 ) ), f.x ), mix( h( i + vec2( 0.0, 1.0 ) ), h( i + 1.0 ), f.x ), f.y );
        }
        void main() {
          // Fine streaks in wider gusts, both carried along by the flow
          float a = n( vec2( vUv.x * 17.0, vUv.y * 2.2 - uTime * 1.5 ) );
          float b = n( vec2( vUv.x * 4.0 + 7.0, vUv.y * 1.6 - uTime * 1.1 ) );
          float k = smoothstep( 0.3, 0.95, a * 0.65 + b * 0.5 );
          k *= smoothstep( 0.0, 0.2, vUv.x ) * smoothstep( 1.0, 0.8, vUv.x ) * smoothstep( 0.0, 0.08, vUv.y ) * pow( 1.0 - vUv.y, 1.3 );
          gl_FragColor = vec4( uColor, k * 0.75 );
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    })
    airMats.set(color, m)
  }
  return m
}

/** Air coming out of an AC: soft streaks that bend down into the room, in the color of its mode. */
export function Airflow({ active, color, y = 2 }: { active: boolean; color: string; y?: number }) {
  useAmbient(active)
  useFrame(({ clock }) => {
    if (active) airTime.value = clock.elapsedTime
  })
  if (!active) return null
  return <mesh geometry={airSheet()} material={airMat(color)} position-y={y} renderOrder={5} raycast={noRay} userData={{ selectionAid: true }} />
}

/** Rings spreading on the floor: when motion / presence is detected. */
export function Ripple({ active, color, at = [0, 0.03, 1] }: { active: boolean; color: string; at?: [number, number, number] }) {
  const group = useRef<THREE.Group>(null)
  useAmbient(active)
  useFrame(({ clock }) => {
    const g = group.current
    if (!g) return
    g.visible = active
    if (!active) return
    g.children.forEach((child, i) => {
      const t = (clock.elapsedTime * 0.6 + i / 3) % 1
      child.scale.setScalar(0.3 + t * 1.6)
      ;((child as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.5
    })
  })
  return (
    <group ref={group} position={at} rotation-x={-Math.PI / 2} visible={false}>
      {[0, 1, 2].map((i) => (
        <mesh key={i} renderOrder={6}>
          <ringGeometry args={[0.92, 1, 48]} />
          <meshBasicMaterial color={color} transparent opacity={0} depthWrite={false} toneMapped={false} />
        </mesh>
      ))}
    </group>
  )
}

/** Seconds a fan needs to reach its speed; it runs down three times as long */
const SPIN_UP = 0.6
/**
 * Spins its children around the given axis (like fan blades): speeds up when switched on and runs down when switched off
 * instead of stopping dead. name: for the test hook (dev/sceneProbe.ts)
 */
export function Spin({ speed, axis = 'z', name, children }: { speed: number; axis?: 'y' | 'z'; name?: string; children: React.ReactNode }) {
  const g = useRef<THREE.Group>(null)
  // What is on when it is first drawn already turns
  const now = useRef(speed)
  const top = useRef(Math.abs(speed))
  useAmbient(Boolean(speed))
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [speed, invalidate])
  useFrame((state, delta) => {
    // No big jumps at a low frame rate.
    const dt = Math.min(delta, 0.1)
    if (now.current !== speed) {
      top.current = Math.max(top.current, Math.abs(speed))
      const step = (top.current * dt) / (Math.abs(speed) > Math.abs(now.current) ? SPIN_UP : SPIN_UP * 3)
      const d = speed - now.current
      now.current = Math.abs(d) <= step ? speed : now.current + Math.sign(d) * step
      if (now.current === speed) top.current = Math.abs(speed)
      state.invalidate()
    }
    if (g.current && now.current) g.current.rotation[axis] += dt * now.current
  })
  return (
    <group ref={g} name={name}>
      {children}
    </group>
  )
}

const stepClock = (time: { value: number }, dt: number) => {
  time.value += Math.min(dt, 0.1)
}
/** Clock of the water in a basin (kit/surface.ts > waterMaterial): runs while its pump or jets do */
export function useWaterClock(on: boolean) {
  const time = useMemo(() => ({ value: 3 }), [])
  useAmbient(on, true)
  useFrame((_, dt) => {
    if (on) stepClock(time, dt)
  })
  return time
}

/** Rotation about one axis that eases toward a value (like a door opening). Requests frames and shadows until done. */
export function useEased(target: number, speed = 6, axis: 'x' | 'y' | 'z' = 'y') {
  const ref = useRef<THREE.Group>(null)
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [target, invalidate])
  useFrame((state, dt) => {
    const g = ref.current
    if (!g) return
    const d = target - g.rotation[axis]
    if (Math.abs(d) < 0.0005) return
    g.rotation[axis] += d * Math.min(1, dt * speed)
    markShadows(1)
    state.invalidate()
  })
  return ref
}

/** A door, window or garage door that is cut with its wall: a camera in the home sees it whole (scene/CameraFeeds.tsx) */
export function useWhole(h: React.RefObject<number>, full: number, apply: (h: number) => void) {
  const last = useRef(apply)
  useEffect(() => {
    last.current = apply
  })
  useEffect(() => {
    const back = () => last.current(h.current)
    return addWhole(() => {
      if (h.current === full) return () => {}
      last.current(full)
      return back
    })
  }, [h, full])
}
