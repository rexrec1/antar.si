import * as THREE from 'three'

/*
 * How thin a part of a model is, for the snow on it (roomLights.ts > FRAG_WEATHER, HS_THIN): from afar a narrow top keeps the
 * color of its sides, and the thin side of a flat part turns white with its top. Boxes and cylinders of the batch know their
 * size (kit/batch.ts); merged parts and shapes of their own carry it with every point (aSize, along the axes of the mesh, in
 * steps of 4 mm: a byte each, up to 1 m).
 */

const STEP = 0.004

const _size = new THREE.Vector3()
const _axis = new THREE.Vector3()

/** Remembers the size of a part; m: how it gets into its place (call it before that). A part merged earlier keeps what it has */
export function markSize(g: THREE.BufferGeometry, m?: THREE.Matrix4) {
  if (g.attributes.aSize) return g
  g.computeBoundingBox()
  g.boundingBox!.getSize(_size)
  // A part that leans keeps its own sizes, the most upright one as its height
  const sides = [0, 1, 2]
    .map((i) => {
      const long = m ? _axis.setFromMatrixColumn(m, i).length() || 1 : 1
      return { size: _size.getComponent(i) * long, up: m ? Math.abs(_axis.y) / long : i === 1 ? 1 : 0 }
    })
    .sort((a, b) => b.up - a.up)
  const n = g.attributes.position.count
  const at = new Uint8Array(n * 4)
  const bytes = [sides[1], sides[0], sides[2]].map(({ size }) => (size > 1e-5 ? Math.min(255, Math.max(1, Math.round(size / STEP))) : 0))
  for (let i = 0; i < n; i++) at.set(bytes, i * 4)
  g.setAttribute('aSize', new THREE.BufferAttribute(at, 4))
  return g
}

/** The same for a shape of its own; one that is thick on every side, and leaves (the snow follows their crown), can do without */
export function markShape(g: THREE.BufferGeometry) {
  g.computeBoundingBox()
  const { x, y, z } = g.boundingBox!.getSize(_size)
  if (!g.attributes.aUp && Math.min(x, y, z) < 0.3) markSize(g)
}

export const THIN_GLSL = /* glsl */ `
attribute vec4 aSize;
#define PART_SIZE ( aSize.xyz * ${STEP} )
flat varying float vThin;
// How wide the top of a part is (m), or, less than 0, how high a flat one is, one that is wider than high. m: how its mesh stands
float thinOf( vec3 size, mat3 m ) {
  vec3 l = vec3( length( m[ 0 ] ), length( m[ 1 ] ), length( m[ 2 ] ) );
  vec3 s = size * l;
  vec3 up = abs( vec3( m[ 0 ].y, m[ 1 ].y, m[ 2 ].y ) ) / max( l, vec3( 1e-5 ) );
  vec2 t = up.y >= max( up.x, up.z ) ? vec2( s.y, min( s.x, s.z ) ) : up.x > up.z ? vec2( s.x, min( s.y, s.z ) ) : vec2( s.z, min( s.x, s.y ) );
  return t.x < t.y ? - t.x : t.y;
}`
