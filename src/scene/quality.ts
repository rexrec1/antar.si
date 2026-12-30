import { create } from 'zustand'

/*
 * Picture quality. The setting (`useView.quality`) is High (up to 2 device pixels per CSS pixel, fine shadows), Standard (up
 * to 1.5), Lite (no shadows, no ambient animations, 1x) or Auto (default): it starts with what the graphics chip should
 * manage and then watches how long frames take while the camera moves (scene/QualityWatch.tsx). A wall tablet draws the
 * same house as a computer, only with fewer pixels: resolution is what costs a small chip the most, so it gives way first,
 * in small steps; animations and shadows stay. Only when the smallest picture is still too slow does it switch to Lite.
 *
 * The picture stays as sharp while the camera moves as it is at rest wherever the device can do that: one that gets coarser
 * with every touch and sharp again a moment later looks like flickering. Only a device that is too slow for it drops some
 * pixels while something moves, no more than it has to. That is measured with every setting.
 *
 * What it settled on is remembered per device. No three.js here: the interface uses it too.
 */

export type Quality = 'high' | 'standard' | 'lite'

/** Steps of the resolution, from the finest: device pixels per CSS pixel at most, at rest and while the camera moves */
export const STEPS: [number, number][] = [
  [2, 2],
  [2, 1.6],
  [1.5, 1.5],
  [1.5, 1.2],
  [1.25, 1],
  [1, 0.8],
  [1, 0.65],
  [0.85, 0.55],
  [0.7, 0.45],
]
/** From this step on the device counts as weak */
const WEAK = 5
// (homescape-quality-auto, until 0.10.0, was measured while the steps had no effect before the page was loaded again)
const AUTO_KEY = 'homescape-quality-step'
const LITE = STEPS.length

const read = () => {
  try {
    const n = Number(localStorage.getItem(AUTO_KEY) ?? NaN)
    return Number.isInteger(n) && n >= 0 && n <= LITE ? n : null
  } catch {
    return null
  }
}

interface AutoState {
  /** Index into STEPS; STEPS.length: lite; null: not known yet */
  step: number | null
  setStep: (step: number) => void
}
export const useAuto = create<AutoState>()((set) => ({
  step: read(),
  setStep: (step) => {
    try {
      localStorage.setItem(AUTO_KEY, String(step))
    } catch {
      /* storage unavailable: valid for this session only */
    }
    set({ step })
  },
}))

export const isLite = (step: number | null) => step === LITE

/**
 * Whether the device draws slowly at this setting: ambient animations then run at half the frame rate, shadows get a smaller
 * map and lamps no highlights on glossy surfaces.
 */
export const isWeak = (quality: Quality | 'auto', step: number | null) => quality === 'lite' || (quality === 'auto' && (step ?? 0) >= WEAK)

/** Device pixels per CSS pixel at most, at rest and while the camera moves; before the device is known a guess for most of them */
export function resolutionOf(quality: Quality | 'auto', step: number | null): [number, number] {
  if (quality === 'lite' || (quality === 'auto' && isLite(step))) return [1, 0.7]
  const [rest, moving] = step == null ? [1.5, 0.9] : STEPS[Math.min(step, LITE - 1)]
  if (quality === 'auto') return [rest, moving]
  const most = quality === 'high' ? 2 : 1.5
  // (whoever asked for a fine picture keeps at least a quarter of its pixels)
  return [most, step == null ? most * 0.6 : Math.min(most, Math.max(most / 2, moving))]
}
/** What that comes to on this screen: a computer with one device pixel per CSS pixel never draws more than one */
export const pixels = (most: number) => Math.min(Math.max(Math.min(1, most), typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1), most)

/** Where Auto starts on this device, from the name of its graphics chip */
export function firstStep(renderer: string): number {
  const n = renderer.toLowerCase()
  if (/nvidia|geforce|radeon (rx|pro)|apple m\d|adreno \(tm\) (7[3-9]|8)|immortalis|xclipse/.test(n)) return 0
  // Entry level tablets: a full HD screen at 1.5x is too much from the start
  if (/powervr|videocore|mali-(4|t|g3|g5[12])|adreno \(tm\) ([345]|60|61)/.test(n)) return 6
  // The finest one that stays the same while the camera moves
  return 2
}

/** Frames per second below which the picture gets smaller (a fine one has to move smoothly, a small one well enough), and above which it may grow again */
const slow = (step: number) => (step < WEAK ? 36 : 26)
const FAST = 52
/** Frames in one measurement, after some that do not count (shaders compile, the camera starts) */
const COUNT = 40
const SKIP = 12

/** Whether two steps look the same with this setting on this screen */
const same = (quality: Quality | 'auto', a: number, b: number) =>
  Math.max(a, b) < LITE && resolutionOf(quality, a).every((most, i) => pixels(most) === pixels(resolutionOf(quality, b)[i]))

/**
 * Measures frames while the camera moves; push(ms) returns the new step when the picture should change. Steps that would
 * change nothing here are left out: with High or Standard only what is drawn while the camera moves gives way, never Lite.
 */
export function frameWatch() {
  let seen = 0
  let times: number[] = []
  let good = 0
  /** Steps that were too slow in this session are not tried again */
  let worst = -1
  const reset = () => {
    seen = 0
    times = []
  }
  return {
    reset,
    push(ms: number, step: number, quality: Quality | 'auto'): number | null {
      // A pause (the tab was hidden, a home was built) says nothing about drawing
      if (ms > 400) {
        reset()
        return null
      }
      seen += 1
      if (seen <= SKIP) return null
      times.push(ms)
      if (times.length < COUNT) return null
      // The median: a finger that stops for a moment leaves a gap between two frames
      const fps = 1000 / times.sort((a, b) => a - b)[COUNT >> 1]
      reset()
      const last = quality === 'auto' ? LITE : LITE - 1
      if (fps < slow(step) && step < last) {
        good = 0
        worst = Math.max(worst, step)
        // Every step has about two thirds of the pixels of the one before: several at once when it is far too slow
        let next = Math.min(last, step + Math.max(1, Math.round(Math.log(slow(step) / fps) / Math.log(1.5))))
        while (next < last && same(quality, step, next)) next++
        return next
      }
      good = fps > FAST ? good + 1 : 0
      if (good < 3) return null
      let next = step - 1
      while (next > 0 && same(quality, step, next)) next--
      if (next <= worst || next < 0) return null
      good = 0
      return next
    },
  }
}
