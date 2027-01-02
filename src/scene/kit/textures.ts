import * as THREE from 'three'
import type { FloorMaterial } from '@/model/types'
import { KEPT } from '../graphicsLoss'

/* All textures are drawn on a 2D canvas at runtime; no files are loaded. */

const cache = new Map<string, THREE.CanvasTexture>()

function canvas(size: number) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  return [c, c.getContext('2d', KEPT)!] as const
}

function base(key: string, draw: (g: CanvasRenderingContext2D, size: number) => void, size = 256) {
  let t = cache.get(key)
  if (!t) {
    const [c, g] = canvas(size)
    draw(g, size)
    t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.anisotropy = 8
    cache.set(key, t)
  }
  return t
}

/** Seeded fine grain (sidewalk, asphalt): n dots of 1-2 px, half dark and half light. */
function speckle(g: CanvasRenderingContext2D, s: number, seed: number, n: number, dark: string, light: string, h = s) {
  let k = seed
  const rnd = () => (k = (k * 9301 + 49297) % 233280) / 233280
  for (let i = 0; i < n; i++) {
    g.fillStyle = rnd() > 0.5 ? dark : light
    g.fillRect(Math.floor(rnd() * s), Math.floor(rnd() * h), 1 + Math.round(rnd()), 1 + Math.round(rnd()))
  }
}

/*
 * Outdoor floors. Road, crosswalk and parking markings follow the area's orientation: a road runs in the direction where
 * it connects to another road piece or a crosswalk (a short piece in between is drawn the right way too), otherwise along
 * its long side; crosswalk stripes run parallel to traffic and line up in the crossing direction. The texture repeats
 * along the flow (one period: dash + gap, crosswalk stripe + asphalt, parking bay) and covers the other side (the road
 * width) once. So the texture is drawn per width (in 25 cm steps); markings keep the same thickness at every width. If the
 * area is turned (depth larger than width) the same drawing is rotated by 90°.
 */

/** Asphalt and road marking colors: dark gray, off-white paint (roads too: roads.ts) */
export const ASPHALT = '#565a62'
export const MARK = '#f2f3f8'
/** Pixels per meter in marked floor textures. */
const MPX = 64

type MarkKind = 'road' | 'crosswalk' | 'parking'
/** Period (m): road 1.5 m dash + 1.5 m gap, crosswalk 50 cm stripe + 50 cm asphalt, parking 2.5 m bay. */
const PERIOD: Record<MarkKind, number> = { road: 3, crosswalk: 1, parking: 2.5 }

/**
 * Draws the markings laid out lengthwise: x along (P px = one period), y across (A px = area width, across m).
 * Edge lines 30 cm inside; a narrow single lane road (2.5-4.5 m) gets only edge lines, two lanes (4.5-9 m) a dashed center
 * line, four lanes (9 m and up) a double solid center line plus dashed lines between lanes. Roads under 2.5 m are plain asphalt.
 */
function drawMarks(kind: MarkKind, g: CanvasRenderingContext2D, P: number, A: number, across: number) {
  g.fillStyle = kind === 'parking' ? '#62666e' : ASPHALT
  g.fillRect(0, 0, P, A)
  speckle(g, P, kind.length * 13, Math.round((P * A) / 70), 'rgba(24, 28, 44, 0.12)', 'rgba(255, 255, 255, 0.08)', A)
  g.fillStyle = MARK
  const m = (x: number) => x * MPX
  if (kind === 'road') {
    const lw = m(0.12)
    if (across >= 2.5)
      for (const y of [m(0.3), A - m(0.3) - lw]) g.fillRect(0, y, P, lw)
    if (across >= 9) {
      g.fillRect(0, A / 2 - lw * 1.3, P, lw)
      g.fillRect(0, A / 2 + lw * 0.3, P, lw)
      for (const y of [A / 4, (3 * A) / 4]) g.fillRect(0, y - lw / 2, P / 2, lw)
    } else if (across >= 4.5) g.fillRect(0, A / 2 - lw / 2, P / 2, lw)
  } else if (kind === 'crosswalk') {
    // Crosswalk: 50 cm stripes across the full width (parallel to traffic), 20 cm asphalt at the ends
    const edge = Math.min(m(0.2), A * 0.1)
    g.fillRect(0, edge, P / 2, A - 2 * edge)
  } else {
    // Parking: a line along the back edge, a 5 m deep bay line every 2.5 m; two rows when wider than 10.5 m
    const lw = m(0.1)
    const two = across >= 10.5
    const depth = two ? 5 : Math.max(1, Math.min(5, across - 0.5))
    g.fillRect(0, m(0.12), P, lw)
    g.fillRect(0, 0, lw / 2, m(0.12 + depth))
    g.fillRect(P - lw / 2, 0, lw / 2, m(0.12 + depth))
    if (two) {
      g.fillRect(0, A - m(0.12) - lw, P, lw)
      g.fillRect(0, A - m(0.12 + depth), lw / 2, m(0.12 + depth))
      g.fillRect(P - lw / 2, A - m(0.12 + depth), lw / 2, m(0.12 + depth))
    }
  }
}

const markCache = new Map<string, THREE.CanvasTexture>()
/**
 * Road, crosswalk and parking texture: a centered copy that repeats along the flow (or long side) and covers the width once.
 * flow: traffic direction (from the road pieces it connects to, computed by RoomMesh). Null for the other floors, which are
 * drawn by a shader (kit/surface.ts).
 */
export function markedFloor(kind: FloorMaterial, w: number, d: number, flow: 'x' | 'z' | null) {
  if (kind !== 'road' && kind !== 'crosswalk' && kind !== 'parking') return null
  // Axis the pattern repeats along: traffic direction for a road, crossing direction for a crosswalk (across traffic); long side if unknown
  const alongX = flow && kind !== 'parking' ? (kind === 'road') === (flow === 'x') : w >= d
  const across = Math.max(0.5, Math.round((alongX ? d : w) * 4) / 4)
  const len = alongX ? w : d
  const period = PERIOD[kind]
  const A = Math.min(1024, Math.round(across * MPX))
  const P = Math.round(period * MPX)
  const key = `${kind}-${across}-${alongX ? 'x' : 'z'}`
  let src = markCache.get(key)
  if (!src) {
    const c = document.createElement('canvas')
    c.width = alongX ? P : A
    c.height = alongX ? A : P
    const g = c.getContext('2d', KEPT)!
    // With the long side on z the lengthwise axis is the canvas vertical: the drawing turns 90° (x' -> down, y' -> left)
    if (!alongX) {
      g.translate(A, 0)
      g.rotate(Math.PI / 2)
    }
    drawMarks(kind, g, P, A, across)
    src = new THREE.CanvasTexture(c)
    src.colorSpace = THREE.SRGBColorSpace
    src.wrapS = src.wrapT = THREE.RepeatWrapping
    src.anisotropy = 8
    markCache.set(key, src)
  }
  const t = src.clone()
  t.needsUpdate = true
  // Pattern symmetric about the area center: the middle of a stripe/bay or of a gap sits in the center
  const off = (((kind === 'parking' ? 0.5 : 0.25) - len / (2 * period)) % 1 + 1) % 1
  if (alongX) {
    t.repeat.set(len / period, 1)
    t.offset.set(off, 0)
  } else {
    t.repeat.set(1, len / period)
    t.offset.set(0, off)
  }
  return t
}

/*
 * Light textures (halo, TV backlight, strip band, surface wash) are NOT drawn with canvas gradients: Chrome adds random
 * dithering to gradients against banding, and a magnified texture then shows dotted noise on screen. Instead every pixel
 * is written straight from a smooth function (DataTexture; white, alpha only). u: left to right, v: bottom to top (0-1).
 */
const dataCache = new Map<string, THREE.DataTexture>()
/** Every pixel is written directly from f(u, v) => [r, g, b, a] (0-1); colors in sRGB. */
function dataTexture(key: string, size: number, f: (u: number, v: number) => [number, number, number, number]) {
  let t = dataCache.get(key)
  if (t) return t
  const data = new Uint8Array(size * size * 4)
  const byte = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 255)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = f((x + 0.5) / size, (y + 0.5) / size)
      const i = (y * size + x) * 4
      for (let k = 0; k < 4; k++) data[i + k] = byte(px[k])
    }
  }
  t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  t.colorSpace = THREE.SRGBColorSpace
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  dataCache.set(key, t)
  return t
}
/** White texture with alpha only. */
const alphaTexture = (key: string, size: number, f: (u: number, v: number) => number) => dataTexture(key, size, (u, v) => [1, 1, 1, f(u, v)])

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
/** Soft ends: the left and right 12% fade to transparent (so strip ends do not look cut off). */
const ends = (u: number) => smooth(0, 0.12, u) * smooth(0, 0.12, 1 - u)

/** Soft radial texture for light glow: bright center, fading smoothly toward the edge. */
export function glowTexture() {
  return alphaTexture('glow', 128, (u, v) => {
    const r = Math.min(1, Math.hypot(u - 0.5, v - 0.5) * 2)
    return Math.pow(1 - r, 2.2) * (0.55 + 0.45 * Math.exp(-r * r * 18))
  })
}

/** A puff of steam or mist: soft all over, without the bright core of a light (glowTexture) */
export function puffTexture() {
  return alphaTexture('puff', 128, (u, v) => {
    const r = Math.min(1, Math.hypot(u - 0.5, v - 0.5) * 2)
    return (1 - r * r) ** 2
  })
}

/** A wet patch on the ground: even in the middle, with a soft ragged edge */
export function wetTexture() {
  return alphaTexture('wet', 128, (u, v) => {
    const x = (u - 0.5) * 2
    const y = (v - 0.5) * 2
    const a = Math.atan2(y, x)
    const edge = 0.76 + 0.07 * Math.sin(a * 3 + 1) + 0.05 * Math.sin(a * 5 + 2.2) + 0.035 * Math.sin(a * 9 + 0.7)
    return 1 - smooth(edge - 0.26, edge + 0.06, Math.hypot(x, y))
  })
}

/** Soft rectangular halo: solid center (TV panel sized), fading toward the edges. For the TV backlight. */
export function softRectTexture() {
  return alphaTexture('soft-rect', 256, (u, v) => {
    const dx = Math.max(0.21 - u, 0, u - 0.79)
    const dy = Math.max(0.25 - v, 0, v - 0.75)
    const d = Math.hypot(dx, dy)
    return 0.95 * Math.exp(-((d / 0.075) ** 2))
  })
}

/** Strip light band: bright center, bell curve falloff to both sides; soft ends. LED strip glow. */
export function lineGlowTexture() {
  return alphaTexture('line-glow', 128, (u, v) => {
    const d = Math.abs(v - 0.5) * 2
    return Math.exp(-((d * 3) ** 2)) * ends(u)
  })
}

/** Closed ring band (around a cylinder): bright center, fading to the top and bottom edges; no end fade so there is no seam around it. */
export function bandGlowTexture() {
  return alphaTexture('band-glow', 64, (_u, v) => Math.exp(-(((v - 0.5) * 2 * 2.6) ** 2)))
}

/** Light on a surface: bright at the top edge (at the strip), exponential falloff with distance; soft ends. */
export function washTexture() {
  return alphaTexture('wash', 128, (u, v) => {
    const t = 1 - v
    return Math.exp(-4.2 * t) * (1 - t) ** 1.5 * ends(u)
  })
}

/**
 * Colored wave on the HomePod's top touch surface (Siri / while playing music). Three colored lobes in a circle twist
 * with the radius into a spiral and fade softly toward the edge. variant 0: purple, blue, pink; 1: cyan, green, purple
 * (two layers spin in opposite directions, making colors that pass through each other).
 */
const SIRI: [number, number, number][][] = [
  [
    [0.62, 0.3, 1],
    [0.18, 0.45, 1],
    [1, 0.3, 0.75],
  ],
  [
    [0.2, 0.85, 1],
    [0.3, 1, 0.6],
    [0.75, 0.35, 1],
  ],
]
export function siriTexture(variant: 0 | 1) {
  return dataTexture(`siri-${variant}`, 128, (u, v) => {
    const x = u * 2 - 1
    const y = v * 2 - 1
    const r = Math.hypot(x, y)
    if (r >= 1) return [0, 0, 0, 0]
    const ang = Math.atan2(y, x) + r * (variant ? -2.6 : 2.2)
    let cr = 0
    let cg = 0
    let cb = 0
    let w = 0
    SIRI[variant].forEach((c, k) => {
      const d = Math.cos(ang - (k * 2 * Math.PI) / 3)
      const lobe = Math.pow(Math.max(0, d), 2.4)
      cr += c[0] * lobe
      cg += c[1] * lobe
      cb += c[2] * lobe
      w += lobe
    })
    const n = Math.max(w, 1e-3)
    // Light center (near white), colored ring zone, fading edge.
    const core = Math.exp(-((r / 0.35) ** 2)) * 0.55
    const ring = Math.exp(-(((r - 0.55) / 0.3) ** 2))
    const a = Math.min(1, w * 0.9 * ring + core) * smooth(1, 0.82, r)
    return [cr / n + core, cg / n + core, cb / n + core, a]
  })
}

/**
 * Wood grain (diffuser body): wavy warm dark grain on a white ground; multiplied by the material color (light or dark
 * wood). Integer wave count: no seam on the lathed body (u runs around it). Seeded, the same every time.
 */
export function woodGrainTexture() {
  return base(
    'wood-grain',
    (g, s) => {
      g.fillStyle = '#ffffff'
      g.fillRect(0, 0, s, s)
      let seed = 7
      const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280
      for (let i = 0; i < 46; i++) {
        const y0 = rnd() * s
        const amp = 3 + rnd() * 12
        const freq = 1 + Math.floor(rnd() * 3)
        const ph = rnd() * Math.PI * 2
        g.strokeStyle = `rgba(70, 38, 14, ${0.07 + rnd() * 0.2})`
        g.lineWidth = 0.8 + rnd() * 2.4
        g.beginPath()
        for (let x = 0; x <= s; x += 4) {
          const y = y0 + Math.sin((x / s) * Math.PI * 2 * freq + ph) * amp
          if (x === 0) g.moveTo(x, y)
          else g.lineTo(x, y)
        }
        g.stroke()
      }
    },
    512,
  )
}

/** SKÅDIS style pegboard: vertical slots (staggered). White ground, color comes from the material. */
export function pegboardTexture() {
  return base('pegboard', (g, s) => {
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, s, s)
    g.fillStyle = '#c9cde0'
    const cols = 8
    const rows = 6
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const x = ((c + (r % 2 ? 0.5 : 0.25)) / cols) * s
        const y = ((r + 0.5) / rows) * s
        g.beginPath()
        g.roundRect(x - 3, y - 11, 6, 22, 3)
        g.fill()
      }
  })
}

/** Painting: a calm abstract landscape in earth tones (sun, two hills, a dark arch, a thin line). */
export function artTexture() {
  return base('art', (g, s) => {
    const shape = (color: string, draw: () => void) => {
      g.fillStyle = color
      g.beginPath()
      draw()
      g.fill()
    }
    g.fillStyle = '#efe8dc'
    g.fillRect(0, 0, s, s)
    shape('#d9975a', () => g.arc(s * 0.62, s * 0.32, s * 0.15, 0, Math.PI * 2))
    shape('#c9b79c', () => {
      g.moveTo(0, s * 0.62)
      g.bezierCurveTo(s * 0.28, s * 0.36, s * 0.5, s * 0.74, s, s * 0.48)
      g.lineTo(s, s)
      g.lineTo(0, s)
    })
    shape('#8d9b8a', () => {
      g.moveTo(0, s * 0.82)
      g.bezierCurveTo(s * 0.35, s * 0.62, s * 0.62, s * 0.98, s, s * 0.72)
      g.lineTo(s, s)
      g.lineTo(0, s)
    })
    shape('#2f3a3f', () => {
      g.moveTo(s * 0.17, s)
      g.lineTo(s * 0.17, s * 0.52)
      g.arc(s * 0.27, s * 0.52, s * 0.1, Math.PI, 0)
      g.lineTo(s * 0.37, s)
    })
    g.strokeStyle = '#2f3a3f'
    g.lineWidth = 2.5
    g.beginPath()
    g.moveTo(s * 0.46, s * 0.9)
    g.bezierCurveTo(s * 0.6, s * 0.8, s * 0.72, s * 0.96, s * 0.9, s * 0.84)
    g.stroke()
  })
}

/** Keyboard keys: top view, light keys on a dark base. */
export function keyboardTexture() {
  return base(
    'keyboard',
    (g, s) => {
      g.fillStyle = '#2a2e40'
      g.fillRect(0, 0, s, s)
      g.fillStyle = '#e9ebf5'
      const rows = 5
      for (let r = 0; r < rows; r++) {
        const n = r === 4 ? 1 : 13
        const y = 6 + r * ((s - 12) / rows)
        const h = (s - 12) / rows - 6
        if (r === 4) {
          g.fillRect(s * 0.28, y, s * 0.44, h)
          continue
        }
        for (let c = 0; c < n; c++) g.fillRect(6 + c * ((s - 12) / n), y, (s - 12) / n - 5, h)
      }
    },
    256,
  )
}

/* ---------- rug ---------- */

const rugCache = new Map<string, THREE.CanvasTexture>()
const rgbOf = (hex: string) => {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const
}
/** Moves a color toward white (to 255) or black (to 0) by k. */
const tone = (hex: string, to: number, k: number, a = 1) => {
  const [r, g, b] = rgbOf(hex)
  return `rgba(${Math.round(r + (to - r) * k)}, ${Math.round(g + (to - g) * k)}, ${Math.round(b + (to - b) * k)}, ${a})`
}
const paleOf = (hex: string) => {
  const [r, g, b] = rgbOf(hex)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6
}

/** Irregular soft-edged spot (cowhide): the corners of a jagged polygon joined by curves. */
function blob(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rnd: () => number) {
  const n = 11
  const pts = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2
    const k = 0.62 + rnd() * 0.6
    return [x + Math.cos(a) * rx * k, y + Math.sin(a) * ry * k] as const
  })
  g.beginPath()
  const mid = (i: number) => [(pts[i % n][0] + pts[(i + 1) % n][0]) / 2, (pts[i % n][1] + pts[(i + 1) % n][1]) / 2] as const
  g.moveTo(...mid(0))
  for (let i = 1; i <= n; i++) g.quadraticCurveTo(pts[i % n][0], pts[i % n][1], ...mid(i))
  g.fill()
}

/**
 * Rug texture (kit/furniture.tsx > Rug). Drawn at the rug's aspect ratio (long side 512 px): border, spots and stripes
 * keep the same thickness in every direction. The pattern is measured in meters (px/m); the color is the ground on a plain
 * rug, the spots on cowhide, the stripes on zebra, the fleece on sheepskin.
 */
export function rugTexture(shape: string, color: string, w: number, d: number) {
  const long = 512
  const short = Math.max(64, Math.round((long * Math.min(w, d)) / Math.max(w, d) / 32) * 32)
  const W = w >= d ? long : short
  const H = w >= d ? short : long
  const key = `${shape}-${color}-${W}x${H}`
  let t = rugCache.get(key)
  if (t) return t
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d', KEPT)!
  const m = W / Math.max(0.1, w)
  let seed = 11
  const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280
  const pale = paleOf(color)
  if (shape === 'rect' || shape === 'round') {
    // Ground, weave rows, border and inner line (narrower on a small rug)
    const k = Math.min(1, Math.min(w, d) / 1.4)
    g.fillStyle = color
    g.fillRect(0, 0, W, H)
    for (let y = 0; y < H; y += 3) {
      g.fillStyle = pale ? `rgba(0, 0, 0, ${y % 6 ? 0.02 : 0.045})` : `rgba(255, 255, 255, ${y % 6 ? 0.02 : 0.04})`
      g.fillRect(0, y, W, 1.5)
    }
    const band = tone(color, pale ? 0 : 255, pale ? 0.2 : 0.28)
    const line = tone(color, pale ? 0 : 255, pale ? 0.13 : 0.2)
    const ring = (inset: number, lw: number, style: string) => {
      g.lineWidth = lw * m
      g.strokeStyle = style
      const i = (inset + lw / 2) * m
      if (shape === 'rect') g.strokeRect(i, i, W - 2 * i, H - 2 * i)
      else {
        g.beginPath()
        g.ellipse(W / 2, H / 2, Math.max(1, W / 2 - i), Math.max(1, H / 2 - i), 0, 0, Math.PI * 2)
        g.stroke()
      }
    }
    ring(0.07 * k, 0.08 * k, band)
    ring(0.24 * k, 0.015 * k, line)
    if (shape === 'round') {
      g.fillStyle = tone(color, pale ? 0 : 255, pale ? 0.1 : 0.15)
      g.beginPath()
      g.ellipse(W / 2, H / 2, W * 0.14, H * 0.14, 0, 0, Math.PI * 2)
      g.fill()
    }
  } else if (shape === 'cowhide') {
    // Cream hide, fine hair marks, large irregular spots
    g.fillStyle = '#f1e9db'
    g.fillRect(0, 0, W, H)
    g.fillStyle = 'rgba(120, 90, 60, 0.06)'
    for (let i = 0; i < 900; i++) g.fillRect(rnd() * W, rnd() * H, 1, 3 + rnd() * 4)
    g.fillStyle = color
    for (let i = 0; i < 10; i++) {
      const r = (0.08 + rnd() * 0.18) * m
      blob(g, rnd() * W, rnd() * H, r * (0.8 + rnd() * 0.6), r, rnd)
    }
  } else if (shape === 'zebra') {
    // Cream ground; wavy stripes running down both sides from the spine, a spine line in the middle
    g.fillStyle = '#f3efe6'
    g.fillRect(0, 0, W, H)
    g.fillStyle = color
    const gap = 0.12 * m
    for (let y0 = gap * 0.3; y0 < H + gap; y0 += gap) {
      const th = gap * (0.38 + rnd() * 0.18)
      const ph = rnd() * Math.PI * 2
      const at = (x: number) => y0 + Math.sin((x / W) * Math.PI * 3 + ph) * gap * 0.25 + ((x / W - 0.5) ** 2) * gap * 2.2
      g.beginPath()
      for (let x = 0; x <= W; x += 6) g.lineTo(x, at(x) - th / 2)
      for (let x = W; x >= 0; x -= 6) g.lineTo(x, at(x) + th / 2 * (0.6 + 0.4 * Math.abs(Math.sin(x / 40 + ph))))
      g.closePath()
      g.fill()
    }
    g.fillRect(W / 2 - 0.018 * m, 0, 0.036 * m, H)
  } else {
    // Sheepskin: fleece color, slight darkening toward the edge, curly fleece rings
    g.fillStyle = color
    g.fillRect(0, 0, W, H)
    const grad = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.2, W / 2, H / 2, Math.max(W, H) * 0.55)
    grad.addColorStop(0, 'rgba(0, 0, 0, 0)')
    grad.addColorStop(1, 'rgba(60, 45, 30, 0.22)')
    g.fillStyle = grad
    g.fillRect(0, 0, W, H)
    g.lineWidth = 1.4
    for (let i = 0; i < 1600; i++) {
      g.strokeStyle = rnd() > 0.5 ? tone(color, 255, 0.45, 0.4) : tone(color, 0, 0.18, 0.35)
      const r = 2 + rnd() * 4
      const a = rnd() * Math.PI * 2
      g.beginPath()
      g.arc(rnd() * W, rnd() * H, r, a, a + Math.PI * (1 + rnd()))
      g.stroke()
    }
  }
  t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  rugCache.set(key, t)
  return t
}

/* ---------- pixel textures ---------- */

/** sRGB components of a color (0-1). */
export function rgb01(hex: string): [number, number, number] {
  const n = parseInt(new THREE.Color(hex).getHexString(), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

/**
 * Repeating texture with every pixel written directly by f(u, v) => [r, g, b, a] (0-1, sRGB). No canvas gradients (see the
 * flicker note in textures.ts). Built once per key.
 */
const texCache = new Map<string, THREE.DataTexture>()
export function pixelTexture(key: string, w: number, h: number, f: (u: number, v: number) => [number, number, number, number]) {
  let t = texCache.get(key)
  if (t) return t
  const data = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const px = f((x + 0.5) / w, (y + 0.5) / h)
      const i = (y * w + x) * 4
      for (let k = 0; k < 4; k++) data[i + k] = Math.round(Math.min(1, Math.max(0, px[k])) * 255)
    }
  t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 4
  t.needsUpdate = true
  texCache.set(key, t)
  return t
}
