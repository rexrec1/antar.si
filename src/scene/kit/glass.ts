import * as THREE from 'three'

/*
 * Clear glass, and water seen through glass: where one looks straight at it there is hardly anything, toward its edge it
 * gets denser, as the way through it is longer there and it mirrors more. Flat on, a pane is as good as gone.
 */

/** face: how much it hides where one looks straight at it (0-1), edge: at its rim; body: water in it, only its outside is drawn */
export function clearGlass(color: string, face: number, edge: number, body = false) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: body ? 0.25 : 0.05, transparent: true, depthWrite: false, side: body ? THREE.FrontSide : THREE.DoubleSide })
  const look = { value: new THREE.Vector2(face, edge) }
  m.onBeforeCompile = (shader, renderer) => {
    THREE.MeshStandardMaterial.prototype.onBeforeCompile.call(m, shader, renderer)
    shader.uniforms.glLook = look
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec2 glLook;').replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
  {
    float f = 1.0 - abs( dot( normal, normalize( vViewPosition ) ) );
    diffuseColor.a = mix( glLook.x, glLook.y, f * f * f );
  }`,
    )
  }
  m.customProgramCacheKey = () => 'glass'
  return m
}
