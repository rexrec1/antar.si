import { create } from 'zustand'
import { hasKiosk } from './kiosk'
import { useTablet } from './tablet'

/*
 * Keeps the screen on while Moj dom 3D is open. Browsers have a call for it (Screen Wake Lock), but only on a secure address
 * (https, or localhost). Home Assistant at home is mostly plain http: there a tiny silent picture stream does it, since a
 * browser does not let the screen sleep while a video plays. Fully Kiosk Browser keeps the screen on by itself.
 */

type How = 'off' | 'lock' | 'video' | 'kiosk' | 'failed'
/** How the screen is kept on right now (the settings show it) */
export const useAwake = create<{ how: How }>(() => ({ how: 'off' }))

let lock: WakeLockSentinel | null = null
let video: { el: HTMLVideoElement; timer: number } | null = null
let wanted = false

function stopVideo() {
  if (!video) return
  window.clearInterval(video.timer)
  video.el.srcObject = null
  video.el.remove()
  video = null
}

async function playVideo() {
  if (video) return true
  const c = document.createElement('canvas')
  c.width = c.height = 2
  const g = c.getContext('2d')
  if (!g || !c.captureStream) return false
  const paint = () => {
    g.fillStyle = Math.floor(Date.now() / 1000) % 2 ? '#000' : '#010101'
    g.fillRect(0, 0, 2, 2)
  }
  paint()
  const el = document.createElement('video')
  el.muted = true
  el.playsInline = true
  el.setAttribute('aria-hidden', 'true')
  el.dataset.awake = '1'
  Object.assign(el.style, { position: 'fixed', left: '0', bottom: '0', width: '2px', height: '2px', opacity: '0.01', pointerEvents: 'none' })
  el.srcObject = c.captureStream(1)
  document.body.append(el)
  video = { el, timer: window.setInterval(paint, 1000) }
  try {
    await el.play()
    return true
  } catch {
    // Not before the first touch: tried again then (hold)
    stopVideo()
    return false
  }
}

async function hold() {
  if (!wanted || document.hidden) return
  if (hasKiosk()) return useAwake.setState({ how: 'kiosk' })
  if ('wakeLock' in navigator) {
    if (lock && !lock.released) return
    try {
      lock = await navigator.wakeLock.request('screen')
      if (!wanted) return void lock.release()
      stopVideo()
      return useAwake.setState({ how: 'lock' })
    } catch {
      // Battery saver, or not allowed here: the video
    }
  }
  const ok = await playVideo()
  if (!wanted) return stopVideo()
  useAwake.setState({ how: ok ? 'video' : 'failed' })
}

function letGo() {
  void lock?.release().catch(() => {})
  lock = null
  stopVideo()
  useAwake.setState({ how: 'off' })
}

/** Follows the setting; returns the function that ends it (App) */
export function startAwake() {
  const sync = () => {
    const on = useTablet.getState().awake
    if (on === wanted) return
    wanted = on
    if (on) void hold()
    else letGo()
  }
  sync()
  const off = useTablet.subscribe(sync)
  // The browser takes the lock away when the page is hidden, and wants a touch before the first video
  const again = () => void hold()
  const touched = () => {
    if (wanted && useAwake.getState().how === 'failed') void hold()
  }
  document.addEventListener('visibilitychange', again)
  window.addEventListener('pointerup', touched)
  return () => {
    off()
    document.removeEventListener('visibilitychange', again)
    window.removeEventListener('pointerup', touched)
    wanted = false
    letGo()
  }
}
