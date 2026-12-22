import * as THREE from 'three'

/*
 * Tone mapping: Khronos neutral, which keeps the colors of the models, with a softer toe. The original takes almost all of
 * a dark color's weakest channel away (x - 6.25 x²), so a dark gray turns into black and a dark bluish gray into navy: at
 * night everything the lamps do not reach drowned in it. Here dark colors keep half their value. Patches the shader text,
 * so import it before the first canvas is made.
 */
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace('x < 0.08 ? x - 6.25 * x * x : 0.04', 'min( 0.5 * x, 0.04 )')
