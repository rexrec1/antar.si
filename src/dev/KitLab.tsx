import { OrbitControls } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { CATALOG, isLightKind, ITEM_PRESETS, OPTIONS, type KindGroup } from '@/model/catalog'
import type { ItemKind } from '@/model/types'
import { BatchLayer } from '@/scene/BatchLayer'
import { makeEnvironment } from '@/scene/environment'
import { KIT } from '@/scene/kit/registry'
import { OFF_VISUAL, type ItemOpts, type Visual } from '@/scene/kit/visual'
import type { Phase } from '@/model/seasons'
import { forceGarden } from '@/scene/useGarden'
import '@/scene/roomLights'
import '@/scene/shadows'
import '@/scene/tone'

/*
 * Model lab (developer tool; #models in the address bar): the 3D models of the items side by side, each scaled to the same
 * size, in the light of the main scene. For checking looks and types and taking screenshots; the rest of the app is not
 * loaded. Query: #models?group=light (one group), ?kinds=camera,tv (these kinds), ?variants (every type of each kind),
 * ?on (switched on), ?state=heating, ?domain=climate, ?attrs={"hvac_action":"cooling"}, ?open (door contacts open), ?night, ?cols=6, ?page=1 (when there are more than fit), ?real (true
 * size instead of the same size), ?turn=180 (degrees, to see the back), ?body=f2f2f2 and ?top=... (colors), ?len=2 (size),
 * ?season=winter|buds|bloom|spring|summer|late|autumn|fall (what grows outside at that time of the year).
 */

const q = new URLSearchParams(location.hash.split('?')[1] ?? '')
const NIGHT = q.has('night')
const COLS = Number(q.get('cols') ?? 7)
const ROWS = Number(q.get('rows') ?? 4)
const PAGE = Number(q.get('page') ?? 0)
const GAP = 1.32
if (q.has('season')) forceGarden({ phase: q.get('season') as Phase })
const GAP_Z = 1.95

interface Cell {
  key: string
  label: string
  kind: ItemKind
  opts: ItemOpts & { fixed?: boolean; double?: boolean; hinge?: string }
}

function cells(): Cell[] {
  const all = Object.keys(CATALOG) as ItemKind[]
  const group = q.get('group') as KindGroup | null
  const named = q.get('kinds')?.split(',')
  const kinds = named ? named.filter((k): k is ItemKind => k in CATALOG) : group ? all.filter((k) => CATALOG[k].group === group) : all
  const out: Cell[] = kinds.flatMap((kind): Cell[] => {
    const variants = q.has('variants') ? OPTIONS[kind]?.variants : undefined
    // A type may come with its own size (OPTIONS.variantLen, variantLen2)
    const { variantLen, variantLen2 } = OPTIONS[kind] ?? {}
    return variants?.length ? variants.map(([x]) => ({ key: `${kind}:${x}`, label: `${kind}: ${x}`, kind, opts: { variant: x, len: variantLen?.[x], len2: variantLen2?.[x] } })) : [{ key: kind, label: kind, kind, opts: {} }]
  })
  if (q.has('presets')) for (const p of ITEM_PRESETS) if (kinds.includes(p.kind)) out.push({ key: `preset:${p.id}`, label: p.id, kind: p.kind, opts: p.extra })
  const own: ItemOpts = {}
  for (const k of ['body', 'top'] as const) if (q.has(k)) own[k] = `#${q.get(k)}`
  if (q.has('len')) own.len = Number(q.get('len'))
  return out.map((c) => ({ ...c, opts: { ...c.opts, ...own } }))
}

function visualOf(c: Cell): Visual {
  const on = q.has('on') || (isLightKind(c.kind) && !q.has('off'))
  const domain = q.get('domain') ?? CATALOG[c.kind].domains[0] ?? ''
  const state = q.get('state') ?? (on ? 'on' : 'off')
  // Attributes of the bound entity as JSON (?attrs={"current_position":40}), read like a real one
  const attrs = JSON.parse(q.get('attrs') ?? '{}') as Record<string, unknown>
  return {
    ...OFF_VISUAL,
    bound: true,
    on,
    level: on ? 0.9 : 0,
    state,
    attrs,
    main: domain ? { entity_id: `${domain}.lab`, state, attributes: attrs } : undefined,
    domain,
    night: NIGHT,
    opts: c.opts,
    fixed: c.opts.fixed,
    double: c.opts.double,
    interior: !q.has('exterior'),
    related: q.has('open') ? [{ entity_id: 'binary_sensor.lab_door', state: 'on', attributes: { device_class: 'door' } }] : [],
    at: { x: 0, z: 0, rot: 0 },
  }
}

const shown = (o: THREE.Object3D) => {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false
  return true
}

/** One model on its square: measured in the first frames, then scaled into the cell and put on the ground */
function Model({ c, at }: { c: Cell; at: [number, number] }) {
  const fit = useRef<THREE.Group>(null)
  const n = useRef(0)
  const v = useMemo(() => visualOf(c), [c])
  const Comp = KIT[c.kind]
  useFrame(() => {
    const g = fit.current
    if (!g || ++n.current !== 3) return
    g.updateWorldMatrix(true, true)
    const box = new THREE.Box3()
    g.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && shown(o) && !o.userData.selectionAid) box.expandByObject(o, true)
    })
    if (box.isEmpty()) return
    const size = box.getSize(new THREE.Vector3())
    const mid = box.getCenter(new THREE.Vector3())
    const base = g.parent!.getWorldPosition(new THREE.Vector3())
    const k = q.has('real') ? 1 : Math.min(1 / Math.max(size.x, size.z, 0.001), 1.15 / Math.max(size.y, 0.001))
    g.scale.setScalar(k)
    g.position.set(-(mid.x - base.x) * k, -box.min.y * k, -(mid.z - base.z) * k)
  })
  return (
    <group position={[at[0], 0, at[1]]} rotation-y={(Number(q.get('turn') ?? 0) * Math.PI) / 180}>
      <group ref={fit}>
        <Comp v={v} />
      </group>
    </group>
  )
}

function Studio() {
  const get = useThree((s) => s.get)
  useEffect(() => {
    const { gl, scene } = get()
    const env = makeEnvironment(gl, NIGHT ? 'night' : 'day')
    scene.environment = env.texture
    scene.environmentIntensity = NIGHT ? 0.6 : 0.3
    return () => {
      scene.environment = null
      env.dispose()
    }
  }, [get])
  return (
    <>
      <color attach="background" args={[NIGHT ? '#10131b' : '#e9e9e7']} />
      <hemisphereLight args={NIGHT ? ['#8a98ee', '#1c1e36', 0.3] : ['#ffffff', '#cfcac2', 0.35]} />
      <directionalLight position={[-11, 16, 9]} color={NIGHT ? '#a9bcff' : '#fff0da'} intensity={NIGHT ? 0.6 : 2.5} castShadow shadow-mapSize={[4096, 4096]} shadow-bias={-0.0004} shadow-normalBias={0.02}>
        <orthographicCamera attach="shadow-camera" args={[-8, 8, 8, -8, 1, 60]} />
      </directionalLight>
    </>
  )
}

/** Names below the models, projected to the screen once the camera stands */
function Names({ list }: { list: { c: Cell; at: [number, number] }[] }) {
  const p = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera, size }) => {
    list.forEach(({ at }, i) => {
      const el = document.getElementById(`kit-${i}`)
      if (!el) return
      p.set(at[0], 0, at[1] + 0.6).project(camera)
      el.style.transform = `translate(-50%, 0) translate(${((p.x + 1) / 2) * size.width}px, ${((1 - p.y) / 2) * size.height}px)`
    })
  })
  return null
}

export default function KitLab() {
  const all = useMemo(() => cells(), [])
  const list = useMemo(() => {
    const part = all.slice(PAGE * COLS * ROWS, (PAGE + 1) * COLS * ROWS)
    const rows = Math.ceil(part.length / COLS)
    return part.map((c, i) => ({ c, at: [((i % COLS) - (Math.min(COLS, part.length) - 1) / 2) * GAP, (Math.floor(i / COLS) - (rows - 1) / 2) * GAP_Z] as [number, number] }))
  }, [all])
  const w = Math.min(COLS, list.length) * GAP
  const d = Math.ceil(list.length / COLS) * GAP_Z
  const far = Math.max(w * 0.9, d * 0.92 + 1.1)
  return (
    <div style={{ position: 'fixed', inset: 0, background: NIGHT ? '#10131b' : '#e9e9e7', color: NIGHT ? '#cfd3df' : '#3b3e46', font: '11px sans-serif' }}>
      <Canvas shadows="percentage" camera={{ position: [0, far * 0.98, far], fov: 30 }} onCreated={({ gl }) => (gl.toneMapping = THREE.NeutralToneMapping)}>
        <Studio />
        <BatchLayer>
          <mesh rotation-x={-Math.PI / 2} receiveShadow>
            <planeGeometry args={[60, 60]} />
            <meshStandardMaterial color={NIGHT ? '#1a1f2b' : '#dfdeda'} roughness={0.95} />
          </mesh>
          {list.map(({ c, at }) => (
            <Model key={c.key} c={c} at={at} />
          ))}
        </BatchLayer>
        <Names list={list} />
        <OrbitControls target={[0, 0.25, d * 0.06]} />
      </Canvas>
      {list.map(({ c }, i) => (
        <div key={c.key} id={`kit-${i}`} style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none', whiteSpace: 'nowrap' }}>
          {c.label}
        </div>
      ))}
      <div style={{ position: 'absolute', right: 12, bottom: 8 }}>
        {PAGE + 1} / {Math.ceil(all.length / (COLS * ROWS))} · {all.length}
      </div>
    </div>
  )
}
