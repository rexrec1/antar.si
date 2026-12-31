import { Material } from 'three'

/*
 * What can be seen through and from both sides (halos, light on walls, glass, falling water, arcs of doors, roofs) three.js
 * draws twice, the far side first, and works out the program of its material anew each time, in every frame. The order of the
 * two sides shows only in something that hides what is drawn after it and yet is not opaque (a lamp shade, a roof that
 * fades); all the rest is drawn once. Scene.tsx loads this before any material is made.
 */
Object.defineProperty(Material.prototype, 'forceSinglePass', {
  configurable: true,
  get(this: Material) {
    return !this.depthWrite || this.opacity >= 1
  },
  // The constructor of every material writes its default
  set() {},
})
