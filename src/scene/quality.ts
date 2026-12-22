import { create } from 'zustand'

/*
 * Picture quality. The setting (`useView.quality`) is High (up to 2 device pixels per CSS pixel, fine shadows), Standard (up
 * to 1.5), Lite (no shadows, no ambient animations, 1x) or Auto (default): it starts with what the graphics chip should
 * manage and then watches how long frames take while the camera moves (scene/QualityWatch.tsx). A wall tablet draws the
 * same house as a computer, only with fewer pixels: resolution is what costs a small chip the most, so it gives way first,
 * in small steps; animations and shadows stay. Only when the smallest picture is still too slow does it switch to Lite.
 * What it settled on is remembered per device. No three.js here: the interface uses it too.
 */

export type Quality = 'high' | 'standard' | 'lite'

/** Steps of the automatic resolution: device pixels per CSS pixel at most */
export const STEPS = [2, 1.5, 1.25, 1, 0.85, 0.7]
const AUTO_KEY = 'homescape-quality-auto'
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
export const isWeak = (quality: Quality | 'auto', step: number | null) => quality === 'lite' || (quality === 'auto' && (step ?? 1) >= 3)

/** Where Auto starts on this device, from the name of its graphics chip */
export function firstStep(renderer: string): number {
  const n = renderer.toLowerCase()
  if (/nvidia|geforce|radeon (rx|pro)|apple m\d|adreno \(tm\) (7[3-9]|8)|immortalis|xclipse/.test(n)) return 0
  // Entry level tablets: a full HD screen at 1.5x is too much from the start
  if (/powervr|videocore|mali-(4|t|g3|g5[12])|adreno \(tm\) ([345]|60|61)/.test(n)) return 3
  return 1
}

/** Frames per second below which the picture gets smaller, and above which it may grow again */
const SLOW = 26
const FAST = 52
/** Frames in one measurement, after some that do not count (shaders compile, the camera starts) */
const COUNT = 40
const SKIP = 12

/** Measures frames while the camera moves; push(ms) returns the new step when the picture should change */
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
    push(ms: number, step: number): number | null {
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
      if (fps < SLOW && step < LITE) {
        good = 0
        worst = Math.max(worst, step)
        // Far too slow: two steps at once
        return Math.min(LITE, step + (fps < SLOW / 2 ? 2 : 1))
      }
      good = fps > FAST ? good + 1 : 0
      if (good < 3 || step - 1 <= worst || step <= 0) return null
      good = 0
      return step - 1
    },
  }
}
