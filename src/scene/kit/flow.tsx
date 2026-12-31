import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useAmbient } from './effects'
import { FALL } from './jets'
import { SURFACE_GLSL, surfacePixel } from './surface'

/*
 * Water in the air: jets, the curtain over the edge of a bowl, spray. Every stream is a ribbon along the way its water
 * flies, turned to the eye in the vertex shader. What it looks like at a point belongs to the water that left the nozzle at
 * one moment, so its lumps travel with it; towards the end it comes apart into drops. All streams of a thing are one draw
 * call and nothing is sent to the graphics chip while they run. Switched on, the water rises from the nozzle; switched off,
 * the last of it falls down.
 */

const VERT_DECL = /* glsl */ `
attribute vec4 aGo;
attribute vec4 aAt;
attribute vec2 aLoose;
uniform float sfPixel;
uniform float flTime;
uniform float flSpin;
varying vec4 vFlow;
varying vec3 vFlowSide;
varying vec3 vFlowEye;
varying float vFlowShare;`

const VERT = /* glsl */ `
  float fT = aAt.x * aGo.w;
  vec3 transformed = position + aGo.xyz * fT - vec3( 0.0, ${(FALL / 2).toFixed(2)} * fT * fT, 0.0 );
  vec3 fGo = aGo.xyz - vec3( 0.0, ${FALL.toFixed(2)} * fT, 0.0 );
  float fSlow = length( aGo.xyz );
  float fFast = length( fGo );
  if ( flSpin != 0.0 ) {
    // Every drop flies straight on from where the nozzle pointed when it left
    float a = flSpin * ( flTime - fT );
    mat2 m = mat2( cos( a ), - sin( a ), sin( a ), cos( a ) );
    transformed.xz = m * transformed.xz;
    fGo.xz = m * fGo.xz + flSpin * vec2( - transformed.z, transformed.x );
  }`

const PROJECT = /* glsl */ `
  vec4 mvPosition = modelViewMatrix * vec4( transformed, 1.0 );
  gl_Position = projectionMatrix * mvPosition;
  {
    vec3 dir = ( modelViewMatrix * vec4( fGo, 0.0 ) ).xyz;
    vec3 eye = normalize( - mvPosition.xyz );
    vec3 side = cross( dir, eye );
    float l = length( side );
    side = l > 1e-4 ? side / l : vec3( 1.0, 0.0, 0.0 );
    // The faster it gets, the thinner it is; never thinner than a pixel, fainter instead
    float r = aAt.z * sqrt( ( fSlow + 0.4 ) / ( fFast + 0.4 ) ) * length( modelViewMatrix[ 0 ].xyz );
    float least = 1.25 * sfPixel * max( - mvPosition.z, 0.0 ) / projectionMatrix[ 1 ][ 1 ];
    float draw = max( r, least );
    float half_ = 1.5 * draw + least;
    mvPosition.xyz += side * aAt.y * half_;
    gl_Position = projectionMatrix * mvPosition;
    vFlow = vec4( aAt.y * half_ / draw, flTime - fT, mix( aLoose.x, aLoose.y, aAt.x ), aAt.w );
    vFlowSide = side;
    vFlowEye = eye;
    vFlowShare = r / draw;
  }`

const FRAG_DECL = /* glsl */ `
varying vec4 vFlow;
varying vec3 vFlowSide;
varying vec3 vFlowEye;
varying float vFlowShare;
uniform vec2 flSpan;`

/** Before the light: which part of the stream this is, its shape and how much of the pixel it covers */
const FRAG_SHAPE = /* glsl */ `
  float fS = vFlow.y;
  if ( fS < flSpan.x || fS > flSpan.y ) discard;
  float fN = 0.62 * sfNoise( vec2( fS * 8.0, vFlow.w * 61.0 ) ) + 0.38 * sfNoise( vec2( fS * 17.0, vFlow.w * 97.0 + 7.0 ) );
  float fWide = mix( 0.75 + 0.5 * fN, min( ( fN - 0.4 ) * 4.6, 1.35 ), vFlow.z );
  float fEdge = fwidth( vFlow.x );
  float fCover = clamp( ( fWide - abs( vFlow.x ) ) / fEdge + 0.5, 0.0, 1.0 ) * vFlowShare;
  if ( fCover < 0.02 ) discard;
  float fU = clamp( vFlow.x / max( fWide, 0.08 ), - 1.0, 1.0 );
  // Clear in the middle, bright where its side turns away
  diffuseColor.a = fCover * mix( 0.3, 0.88, fU * fU );`
const FRAG_NORMAL = /* glsl */ `
  normal = normalize( normalize( vFlowSide ) * fU + normalize( vFlowEye ) * sqrt( max( 1.0 - fU * fU, 0.0 ) ) );`
/** A glint on clear water is as bright as on anything else */
const FRAG_GLINT = /* glsl */ `
  diffuseColor.a = max( diffuseColor.a, fCover * min( 1.0, 0.6 * max( totalSpecular.r, max( totalSpecular.g, totalSpecular.b ) ) ) );`

/** Seconds until the last water has come down */
const DRAIN = 2

class Stream {
  readonly material: THREE.MeshStandardMaterial
  private readonly time = { value: 20 }
  /** When the water in the air has left the nozzle: from, until */
  private readonly span = { value: new THREE.Vector2(1e6, 1e6) }
  private on: boolean | null = null

  constructor(color: string, spin: number) {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.12, transparent: true, depthWrite: false, side: THREE.DoubleSide })
    m.defines = { ...m.defines, HS_DRY: '' }
    m.onBeforeCompile = (shader, renderer) => {
      THREE.MeshStandardMaterial.prototype.onBeforeCompile.call(m, shader, renderer)
      Object.assign(shader.uniforms, { flTime: this.time, flSpan: this.span, flSpin: { value: spin }, sfPixel: surfacePixel })
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>${VERT_DECL}`).replace('#include <begin_vertex>', VERT).replace('#include <project_vertex>', PROJECT)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>${SURFACE_GLSL}${FRAG_DECL}`)
        .replace('#include <color_fragment>', `#include <color_fragment>${FRAG_SHAPE}`)
        .replace('#include <normal_fragment_maps>', FRAG_NORMAL)
        .replace('#include <opaque_fragment>', `${FRAG_GLINT}\n#include <opaque_fragment>`)
    }
    m.customProgramCacheKey = () => 'flow'
    this.material = m
  }

  turn(on: boolean) {
    const { value: s } = this.span
    // Already running when it is seen for the first time: all of its water is in the air
    if (this.on === null) s.x = on ? -1e6 : 1e6
    else if (on && !this.on) s.set(this.time.value, 1e6)
    else if (!on && this.on) s.y = this.time.value
    this.on = on
  }

  /** Something of it is still in the air */
  get flows() {
    return !!this.on || this.time.value < this.span.value.y + DRAIN
  }

  step(dt: number) {
    if (!this.flows) return
    this.time.value += Math.min(dt, 0.1)
    // The numbers stay small on a tablet that runs for weeks
    if (this.time.value < 3600) return
    this.time.value -= 3580
    this.span.value.x -= 3580
    if (!this.on) this.span.value.y -= 3580
  }
}

/** Streams of water (flowGeometry); spin: turns of the nozzle (rad/s) */
export function Flow({ g, on, spin = 0, color = '#eef6fa' }: { g: THREE.BufferGeometry; on: boolean; spin?: number; color?: string }) {
  const mesh = useRef<THREE.Mesh>(null)
  const stream = useMemo(() => new Stream(color, spin), [color, spin])
  useEffect(() => () => stream.material.dispose(), [stream])
  const invalidate = useThree((s) => s.invalidate)
  useLayoutEffect(() => {
    stream.turn(on)
    if (mesh.current) mesh.current.visible = stream.flows
    invalidate()
  }, [stream, on, invalidate])
  useAmbient(on)
  useFrame((state, dt) => {
    if (!mesh.current?.visible) return
    stream.step(dt)
    if (!stream.flows) mesh.current.visible = false
    else if (!on) state.invalidate()
  })
  return <mesh ref={mesh} geometry={g} material={stream.material} renderOrder={8} raycast={NO_PRESS} userData={{ selectionAid: true }} />
}
const NO_PRESS = () => null
