import * as THREE from 'three'

/*
 * Soft sun shadows. three's percentage closer filter takes 5 samples in a disk; spread over a soft edge of several
 * centimeters they show as grain. The same filter with more samples here (the number is part of the shader text, so it is
 * set before the canvas is made: Scene.tsx mounts a new one when the quality changes). The width of the soft edge is a
 * length in the scene, not a number of texels: a small flat and a large lot get the same shadows (softnessFor).
 */

const original = THREE.ShaderChunk.shadowmap_pars_fragment
const FILTER = /shadow = \(\s*(?:texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( \d, 5, phi \) \* radius, shadowCoord\.z \) \)\s*\+?\s*)+\) \* 0\.2;/

/** Number of samples of the shadow filter for the shaders compiled from now on */
export function setShadowTaps(n: number) {
  // Another three version may word the filter differently: then its own one stays
  THREE.ShaderChunk.shadowmap_pars_fragment = original.replace(
    FILTER,
    `shadow = 0.0;
				for ( int k = 0; k < ${n}; k ++ ) shadow += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( k, ${n}, phi ) * radius, shadowCoord.z ) );
				shadow /= ${n.toFixed(1)};`,
  )
}

/** Width of the soft edge in meters */
const SOFT = 0.055
/** three's shadow.radius (texels) for a shadow camera covering `span` meters */
export const softnessFor = (span: number, mapSize: number) => Math.min(9, Math.max(1, SOFT / (span / mapSize)))
