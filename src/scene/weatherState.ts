/*
 * Current weather values in the scene (scene/Weather.tsx writes them smoothly every frame, so a change in Home Assistant
 * blends in over 2-3 s). Readers: Scene > Lights (clouds dim the sun, the sky turns grey, lightning flashes), Scene >
 * FogRange (fog closes in), EditLayer > Ground (wet ground darkens, snow whitens it), Roofs (snow whitens the roofs),
 * outside.ts (snow and rain on everything under the open sky).
 * No three.js here.
 */
export const weatherLight = {
  /** Clouds (0-1): the sun dims, the sky turns grey */
  cloud: 0,
  /** Fog (0-1): the fog closes in */
  fog: 0,
  /** Lightning flash (0-1, short) */
  flash: 0,
  /** Light of a firework over the home (red, green, blue; scene/Fireworks.tsx): it shines on roofs and ground for a moment */
  flare: [0, 0, 0] as [number, number, number],
  /** Rain that is falling (0-1): rings on open water */
  rain: 0,
  /** Snow cover outdoors (0-1; builds up while it snows, melts when it stops) */
  snow: 0,
  /** Wetness (0-1; the ground darkens in the rain and dries when it stops) */
  wet: 0,
}

/** Test hook (window.__homescape.weather): weather, preview, drawn drops, wind, lightning count */
export const weatherDebug = {
  sky: 'clear',
  preview: false,
  rain: 0,
  snow: 0,
  hail: 0,
  wind: 0,
  /** Wind drift of the precipitation (m/s; x, z) */
  windVec: [0, 0] as [number, number],
  flashes: 0,
  /** The brightest moment of the last lightning (0-1): it lasts half a second, too short to be caught from outside where frames are slow */
  brightest: 0,
  /** Precipitation is being drawn (not in lite mode) */
  drawn: false,
}
