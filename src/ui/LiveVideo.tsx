import { Loader2, VideoOff } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { cameraDown, cameraModes, isVirtual, mjpegUrl, startHls, startWebRtc, stillUrl, type CameraMode } from '@/ha/camera'
import { friendlyName } from '@/ha/derive'
import { useHa } from '@/ha/store'
import type { HaSource, HassEntity } from '@/ha/types'
import { t } from '@/i18n'
import { addFeed } from '@/scene/cameraFeed'
import { useNight } from '@/scene/useNight'

/*
 * The picture of one camera, wherever it is shown (the large window, the grid, a card). A real camera plays the best live
 * stream it offers (ha/camera.ts) and moves on to the next kind when one fails; a stream that breaks off starts again by
 * itself. While the video starts, the last single picture is shown. The cameras of the demo, of the sample home and those
 * that are not connected yet show the 3D home from where they hang (scene/CameraFeeds.tsx).
 */

export type LiveStatus = 'connecting' | 'live' | 'stills' | 'simulated' | 'down'

interface Props {
  /** The camera entity; undefined for a camera item that has none yet */
  e: HassEntity | undefined
  /** The camera item in the plan, for the view of the 3D home */
  itemId?: string | null
  /** false: single pictures every few seconds instead of video */
  live?: boolean
  muted?: boolean
  fit?: 'cover' | 'contain'
  className?: string
  onStatus?: (status: LiveStatus, mode: CameraMode | null) => void
  /** Gets the element that shows the picture now (for saving it) */
  onMedia?: (el: HTMLElement | null) => void
}

/** Pictures without a stream: how often a new one is asked for (ms) */
const STILL_EVERY = { live: 1000, slow: 5000 }
/** A stream that broke off starts again after this time (ms) */
const RETRY_MS = 3000
const EMPTY = 'data:image/gif;base64,R0lGODlhAQABAAAAACw='

export function LiveVideo(p: Props) {
  const source = useHa((s) => s.source)
  if (isVirtual(p.e, source)) return cameraDown(p.e) && p.e ? <Down {...p} /> : <Simulated key={p.itemId ?? ''} {...p} />
  if (cameraDown(p.e)) return <Down {...p} />
  if (p.live === false) return <Stills {...p} e={p.e!} source={source!} every={STILL_EVERY.slow} />
  return <Stream key={p.e!.entity_id} {...p} e={p.e!} source={source!} />
}

/** Reports the status after the render it belongs to */
function useStatus(onStatus: Props['onStatus'], status: LiveStatus, mode: CameraMode | null = null) {
  const cb = useRef(onStatus)
  useEffect(() => {
    cb.current = onStatus
  })
  useEffect(() => cb.current?.(status, mode), [status, mode])
}

const fitClass = (fit: Props['fit']) => (fit === 'contain' ? 'object-contain' : 'object-cover')

function Down({ e, className = '', onStatus }: Props) {
  useStatus(onStatus, 'down')
  return (
    <div className={`@container grid place-items-center content-center gap-2 bg-[#12151f] text-white/60 ${className}`}>
      <VideoOff size={26} />
      <span className="hidden px-3 text-center text-[12px] @[190px]:block">{e?.state === 'off' ? t('The camera is off') : t('The camera is not available')}</span>
    </div>
  )
}

function Waiting() {
  return (
    <span className="absolute inset-0 grid place-items-center">
      <Loader2 size={30} className="animate-spin text-white/80 drop-shadow" aria-label={t('Connecting to the camera')} />
    </span>
  )
}

/**
 * The latest single picture, loaded in the background and swapped in when it is complete (no flicker). every: a new one
 * after so many ms; 0 only once.
 */
function useStill(source: HaSource, e: HassEntity, every: number, enabled = true) {
  const [src, setSrc] = useState<string | null>(null)
  // The address carries a token that changes every few minutes: always the latest one
  const latest = useRef(e)
  useEffect(() => {
    latest.current = e
  }, [e])
  useEffect(() => {
    if (!enabled) return
    let on = true
    let timer = 0
    const next = () => {
      const url = stillUrl(source, latest.current, Date.now())
      if (!url) return
      if (document.hidden) {
        timer = window.setTimeout(next, 1000)
        return
      }
      const img = new Image()
      img.onload = () => {
        if (!on) return
        setSrc(url)
        if (every) timer = window.setTimeout(next, every)
      }
      img.onerror = () => {
        if (on) timer = window.setTimeout(next, Math.max(3000, every * 2))
      }
      img.src = url
    }
    next()
    return () => {
      on = false
      window.clearTimeout(timer)
    }
  }, [source, every, enabled])
  return src
}

function Stills({ e, source, every, fit, className = '', onStatus, onMedia }: Props & { e: HassEntity; source: HaSource; every: number }) {
  const src = useStill(source, e, every)
  useStatus(onStatus, src ? 'stills' : 'connecting', 'still')
  return (
    <div className={`relative overflow-hidden bg-[#0b0d14] ${className}`}>
      {src ? <img ref={onMedia} src={src} alt={friendlyName(e)} className={`size-full ${fitClass(fit)}`} /> : <Waiting />}
    </div>
  )
}

function Stream({ e, source, muted = true, fit, className = '', onStatus, onMedia }: Props & { e: HassEntity; source: HaSource }) {
  const id = e.entity_id
  const video = useRef<HTMLVideoElement>(null)
  const picture = useRef<HTMLImageElement>(null)
  const still = useRef<HTMLImageElement>(null)
  const latest = useRef(e)
  useEffect(() => {
    latest.current = e
  }, [e])
  const [modes, setModes] = useState<CameraMode[] | null>(null)
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  /** Raised to start over from the best kind after a stream that was playing broke off */
  const [round, setRound] = useState(0)

  useEffect(() => {
    let on = true
    void cameraModes(source, latest.current).then((list) => {
      if (on) setModes(list)
    })
    return () => {
      on = false
    }
  }, [source, id, round])

  // Home Assistant was away for a while: the picture stood still meanwhile or fell back to a simpler kind, so it starts over
  const offline = useHa((s) => s.offline !== null)
  const away = useRef(offline)
  useEffect(() => {
    if (away.current && !offline) {
      setIndex(0)
      setRound((r) => r + 1)
    }
    away.current = offline
  }, [offline])

  const mode = modes ? (modes[index] ?? null) : null
  const isVideo = mode === 'webrtc' || mode === 'hls'
  useEffect(() => {
    const el = video.current
    if (!el || (mode !== 'webrtc' && mode !== 'hls')) return
    let played = false
    let retry = 0
    const stop = (mode === 'webrtc' ? startWebRtc : startHls)(source, id, el, {
      onPlaying: () => {
        played = true
        setPlaying(true)
      },
      onFail: () => {
        setPlaying(false)
        if (!played) return setIndex((i) => i + 1)
        retry = window.setTimeout(() => {
          setIndex(0)
          setRound((r) => r + 1)
        }, RETRY_MS)
      },
    })
    return () => {
      window.clearTimeout(retry)
      stop()
      setPlaying(false)
    }
  }, [source, id, mode, round])

  // Picture stream: the browser does not tell reliably when the first picture arrives, so its size is watched. The
  // connection stays open after the element is gone unless its address is cleared.
  useEffect(() => {
    const el = picture.current
    if (mode !== 'mjpeg' || !el) return
    const url = mjpegUrl(source, latest.current)
    if (!url) return setIndex((i) => i + 1)
    el.src = url
    const started = Date.now()
    const watch = window.setInterval(() => {
      if (el.naturalWidth > 1) setPlaying(true)
      else if (Date.now() - started > 12_000) setIndex((i) => i + 1)
    }, 250)
    const failed = () => setIndex((i) => i + 1)
    el.addEventListener('error', failed)
    return () => {
      window.clearInterval(watch)
      el.removeEventListener('error', failed)
      el.src = EMPTY
      setPlaying(false)
    }
  }, [source, mode, round])

  useEffect(() => {
    if (video.current) video.current.muted = muted
  }, [muted, mode])
  useEffect(() => {
    // Without a stream the single picture is what is on the screen
    onMedia?.(playing ? (isVideo ? video.current : picture.current) : still.current)
  }, [onMedia, isVideo, playing, mode])

  const poster = useStill(source, e, mode === 'still' ? STILL_EVERY.live : 0, mode === 'still' || !playing)
  const none = modes !== null && !mode
  useStatus(onStatus, none ? 'down' : mode === 'still' ? (poster ? 'stills' : 'connecting') : playing ? 'live' : 'connecting', mode)

  if (none && !poster) return <Down e={e} className={className} />
  const box = `absolute inset-0 size-full ${fitClass(fit)}`
  return (
    <div className={`relative overflow-hidden bg-[#0b0d14] ${className}`}>
      {poster && <img ref={still} src={poster} alt={friendlyName(e)} className={`${box} transition-opacity duration-300 ${mode === 'still' || !playing ? '' : 'opacity-0'}`} />}
      {isVideo && <video ref={video} playsInline autoPlay muted={muted} aria-label={friendlyName(e)} data-live-video={mode ?? undefined} className={`${box} transition-opacity duration-300 ${playing ? '' : 'opacity-0'}`} />}
      {mode === 'mjpeg' && <img ref={picture} alt={friendlyName(e)} data-live-video="mjpeg" className={`${box} transition-opacity duration-300 ${playing ? '' : 'opacity-0'}`} />}
      {!playing && mode !== 'still' && !none && <Waiting />}
    </div>
  )
}

/** How bright a picture is (0-1), measured on a tiny copy of it */
let probe: CanvasRenderingContext2D | null | undefined
function brightness(of: HTMLCanvasElement) {
  if (probe === undefined) {
    const el = document.createElement('canvas')
    el.width = 16
    el.height = 9
    probe = el.getContext('2d', { willReadFrequently: true })
  }
  if (!probe) return 0
  probe.drawImage(of, 0, 0, 16, 9)
  const { data } = probe.getImageData(0, 0, 16, 9)
  let sum = 0
  for (let i = 0; i < data.length; i += 4) sum += 0.21 * data[i] + 0.72 * data[i + 1] + 0.07 * data[i + 2]
  return sum / (255 * 16 * 9)
}
/** In the dark a camera switches to infrared below the first value, back to colors above the second */
const DARK = [0.2, 0.28]
/** How bright an infrared picture should be on average */
const INFRARED = 0.4

/**
 * The 3D home as this camera sees it. At night like a real one: in colors where a lamp is on, gray and brighter (infrared)
 * where it is dark.
 */
function Simulated({ e, itemId = null, live = true, fit, className = '', onStatus, onMedia }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [drawn, setDrawn] = useState<boolean | null>(null)
  const night = useNight()
  // How much an infrared picture is brightened; 0: a picture in colors
  const [infrared, setInfrared] = useState(0)
  useEffect(() => {
    const el = canvas.current
    if (!el) return
    let gain = 0
    let measured = 0
    const sense = () => {
      const now = performance.now()
      if (now - measured < 1200) return
      measured = now
      const light = night ? brightness(el) : 1
      const next = light > DARK[gain ? 1 : 0] ? 0 : Math.min(3, Math.max(1.2, INFRARED / Math.max(light, 0.02)))
      // Small changes of the light do not make the picture pump
      if ((next === 0) === (gain === 0) && Math.abs(next - gain) < 0.3) return
      gain = next
      setInfrared(next)
    }
    // The resolution follows the size on screen (the layout size: while the window opens it is still scaled down)
    const size = () => {
      const k = Math.min(1.5, window.devicePixelRatio || 1)
      const w = Math.round(Math.min(1280, Math.max(320, el.clientWidth * k)) / 16) * 16
      if (el.width === w) return
      el.width = w
      el.height = (w * 9) / 16
    }
    size()
    const watch = new ResizeObserver(size)
    watch.observe(el)
    onMedia?.(el)
    let last: boolean | null = null
    let off: (() => void) | null = null
    let timer = 0
    const start = () => {
      off = addFeed({
        itemId,
        canvas: el,
        onFrame: (ok) => {
          if (ok !== last) setDrawn(ok)
          last = ok
          if (ok) sense()
          // A preview: one picture now and then
          if (!live) {
            off?.()
            off = null
            timer = window.setTimeout(start, STILL_EVERY.slow)
          }
        },
      })
    }
    start()
    return () => {
      off?.()
      window.clearTimeout(timer)
      watch.disconnect()
      onMedia?.(null)
    }
  }, [itemId, live, onMedia, night])
  useStatus(onStatus, drawn === false ? 'down' : drawn ? 'simulated' : 'connecting')
  return (
    <div className={`@container relative overflow-hidden bg-[#0b0d14] ${className}`}>
      <canvas
        ref={canvas}
        data-live-video="simulated"
        data-infrared={infrared ? '' : undefined}
        aria-label={e ? friendlyName(e) : t('Camera')}
        className={`size-full ${fitClass(fit)}`}
        style={infrared ? { filter: `grayscale(1) brightness(${infrared.toFixed(2)}) contrast(1.1)` } : undefined}
      />
      {drawn === null && <Waiting />}
      {drawn === false && (
        <span className="absolute inset-0 grid place-items-center content-center gap-2 px-4 text-center text-[12px] text-white/60">
          <VideoOff size={24} />
          <span className="hidden @[190px]:block">{t('This camera is on another floor.')}</span>
        </span>
      )}
    </div>
  )
}
