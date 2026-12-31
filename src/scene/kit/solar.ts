import * as THREE from 'three'
import { DEEPER, deeper } from './layers'
import { surfaceTime } from './surface'
import { pixelTexture, rgb01 } from './textures'

/*
 * Solar panels: one look for the roof (scene/roofSolar.ts), the garden and the carport. Black glass with half cells, thin
 * silver lines and a black frame; while they produce, the cells shine a little.
 */

/** Panel as sold today: width and length (m) */
export const PANEL_W = 1.06
export const PANEL_L = 1.72
const THICK = 0.035

/** 6 columns of 2 x 10 half cells between the frame; the gap in the middle is wider */
function cellTexture() {
  const frame = rgb01('#1b1d21')
  const back = rgb01('#454c59')
  const wire = rgb01('#262f42')
  const dark = rgb01('#0b0f18')
  const blue = rgb01('#141d30')
  return pixelTexture('solar', 256, 512, (u, v) => {
    const mu = 0.022
    const mv = 0.014
    if (u < mu || u > 1 - mu || v < mv || v > 1 - mv) return [...frame, 1]
    const x = ((u - mu) / (1 - 2 * mu)) * 6
    const y = ((v - mv) / (1 - 2 * mv)) * 20
    const cx = x % 1
    const cy = y % 1
    const middle = Math.abs(y - 10) < 0.14
    if (cx < 0.022 || cx > 0.978 || cy < 0.04 || cy > 0.96 || middle) return [...back, 1]
    // Fine wires across the cell
    if (Math.abs(((cx * 5) % 1) - 0.5) < 0.05) return [...wire, 1]
    const t = 0.5 + 0.5 * Math.sin(Math.floor(x) * 2.1 + Math.floor(y) * 1.3)
    return [dark[0] + (blue[0] - dark[0]) * t, dark[1] + (blue[1] - dark[1]) * t, dark[2] + (blue[2] - dark[2]) * t, 1]
  })
}

const geos = new Map<string, THREE.BufferGeometry>()
/** A panel lying flat (length along z, top at y = its thickness / 2); the sides take the color of the frame */
export function panelGeometry(w = PANEL_W, l = PANEL_L) {
  const key = `${w},${l}`
  let g = geos.get(key)
  if (!g) {
    g = new THREE.BoxGeometry(w, THICK, l)
    const uv = g.attributes.uv as THREE.BufferAttribute
    const n = g.attributes.normal
    for (let i = 0; i < uv.count; i++) if (n.getY(i) < 0.5) uv.setXY(i, 0.004, 0.004)
    geos.set(key, g)
  }
  return g
}

/**
 * While producing the cells shine, and a soft band of light runs over the panels (kit/surface.ts > surfaceTime). The glass
 * mirrors the sun: on a roof that happens to face the camera it would turn all panels white, so a soft sheen is all that is
 * left of it (at night of the moon, much less).
 */
export function newSolarMaterial(producing: boolean) {
  const map = cellTexture()
  const m = deeper(new THREE.MeshStandardMaterial({ map, roughness: 0.3, metalness: 0.15, envMapIntensity: 0.8 }), DEEPER.picture)
  m.defines = { ...m.defines, HS_BLANKET: '' }
  if (producing) {
    m.emissive.set('#5b8cff')
    m.emissiveMap = map
    m.emissiveIntensity = 0.8
  }
  m.onBeforeCompile = (shader, renderer) => {
    THREE.MeshStandardMaterial.prototype.onBeforeCompile.call(m, shader, renderer)
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  #if NUM_DIR_LIGHTS > 0\n  reflectedLight.directSpecular = min( reflectedLight.directSpecular, directionalLights[ 0 ].color * 0.026 );\n  #endif')
    if (!producing) return
    shader.uniforms.sfTime = surfaceTime
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float sfTime;').replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
  float sweep = fract( ( vHsWorld.x + vHsWorld.z * 0.5 ) * 0.07 - sfTime * 0.09 );
  totalEmissiveRadiance = ( totalEmissiveRadiance + diffuseColor.rgb * vec3( 0.3, 0.5, 0.9 ) ) * ( 0.25 + 1.6 * smoothstep( 0.62, 0.9, sweep ) * ( 1.0 - smoothstep( 0.9, 1.0, sweep ) ) );`,
    )
  }
  m.customProgramCacheKey = () => (producing ? 'solar' : 'solar-rest')
  return m
}
const shared = new Map<boolean, THREE.MeshStandardMaterial>()
/** Shared material of the panels in the garden and on the carport */
export function solarMaterial(producing: boolean) {
  let m = shared.get(producing)
  if (!m) shared.set(producing, (m = newSolarMaterial(producing)))
  return m
}
