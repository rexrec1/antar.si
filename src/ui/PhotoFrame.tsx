import { useEffect, useRef, useState } from 'react'
import { findPhotos, MY_MEDIA, resolveMedia } from '@/ha/media'
import { useHa } from '@/ha/store'
import type { HaSource } from '@/ha/types'
import { useTablet } from './tablet'

/*
 * Photo frame: the pictures of a media folder in Home Assistant, one after the other in random order, while nobody touches
 * the wall tablet (ui/Saver.tsx). Every photo is painted on a canvas of the screen's size and forgotten: a tablet need not
 * hold twenty million pixels for each. One that does not fill the screen stands on its own blurred colors.
 */

/** How long a photo stays (ms) */
const STAY = 45_000
/** After so many that cannot be shown in a row the clock takes over */
const GIVE_UP = 8
/** With a photo on the screen there is time: Home Assistant may be starting again. Asked again after LATER, for as long as PATIENCE */
const LATER = 20_000
const PATIENCE = 10 * 60_000
/** A photo is cut to fill the screen when it loses at most this share of itself */
const CUT = 0.3

const shuffled = (ids: string[]) => {
  const out = [...ids]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** Draws the picture over the whole canvas (cover) or into it (contain) */
function lay(g: CanvasRenderingContext2D, img: CanvasImageSource, iw: number, ih: number, w: number, h: number, cover: boolean) {
  const k = (cover ? Math.max : Math.min)(w / iw, h / ih)
  g.drawImage(img, (w - iw * k) / 2, (h - ih * k) / 2, iw * k, ih * k)
}

/** The colors of a picture, soft: made very small and drawn large again, which costs a weak tablet nothing */
function colorsOf(img: HTMLImageElement, w: number, h: number) {
  const small = (size: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) => {
    const c = document.createElement('canvas')
    c.width = size
    c.height = Math.max(4, Math.round((size * h) / w))
    const g = c.getContext('2d')
    if (g) {
      g.imageSmoothingQuality = 'high'
      draw(g, c.width, c.height)
    }
    return c
  }
  const middle = small(64, (g, sw, sh) => lay(g, img, img.naturalWidth, img.naturalHeight, sw, sh, true))
  return small(14, (g, sw, sh) => g.drawImage(middle, 0, 0, sw, sh))
}

function paint(canvas: HTMLCanvasElement, img: HTMLImageElement) {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const w = (canvas.width = Math.round(window.innerWidth * dpr))
  const h = (canvas.height = Math.round(window.innerHeight * dpr))
  const g = canvas.getContext('2d')
  const { naturalWidth: iw, naturalHeight: ih } = img
  if (!g || !iw || !ih) return
  g.imageSmoothingQuality = 'high'
  const kept = Math.min(w / iw, h / ih) / Math.max(w / iw, h / ih)
  const fills = kept >= 1 - CUT
  if (!fills) {
    g.drawImage(colorsOf(img, w, h), 0, 0, w, h)
    g.fillStyle = 'rgb(0 0 0 / 0.42)'
    g.fillRect(0, 0, w, h)
  }
  lay(g, img, iw, ih, w, h, fills)
}

/** Not img.decode(): that unpacks a photo of a phone in full size, drawing it needs only the size of the screen */
async function load(source: HaSource, id: string): Promise<HTMLImageElement> {
  const src = await resolveMedia(source, id)
  const img = new Image()
  await new Promise((done, fail) => {
    img.onload = done
    img.onerror = fail
    img.src = src
  })
  return img
}

/** What the folder holds, and what of it was not shown yet: the frame starts many times a day and need not ask each time */
interface Album {
  source: HaSource
  folder: string
  at: number
  all: string[]
  next: string[]
}
let album: Album | null = null
const KNOWN = 3_600_000

const layer = 'absolute inset-0 size-full transition-opacity duration-[1600ms] ease-in-out'

/** onEmpty: there is nothing to show; later: not now (no connection, no answer), but there may be photos */
export function PhotoFrame({ onEmpty }: { onEmpty: (later: boolean) => void }) {
  const source = useHa((s) => s.source)
  const folder = useTablet((s) => s.photos?.id ?? MY_MEDIA)
  const first = useRef<HTMLCanvasElement>(null)
  const second = useRef<HTMLCanvasElement>(null)
  /** The canvas in front; -1: no photo yet */
  const [front, setFront] = useState(-1)
  const empty = useRef(onEmpty)
  useEffect(() => {
    empty.current = onEmpty
  })
  useEffect(() => {
    if (!source) return empty.current(true)
    const canvases = [first, second]
    const known = album?.source === source && album.folder === folder && Date.now() - album.at < KNOWN ? album : null
    const mine: Album = known ?? { source, folder, at: Date.now(), all: [], next: [] }
    let ended = false
    let timer = 0
    let waiting = true
    let searching = !known
    let shown = -1
    let since = 0
    // Those that could not be opened since the last one that could: once another opens it was their own fault
    let failed: string[] = []
    let last: HTMLImageElement | null = null
    const step = async () => {
      if (!mine.next.length) mine.next = shuffled(mine.all)
      const id = mine.next.shift()
      waiting = !id
      if (!id) return
      const img = await load(source, id).catch(() => null)
      if (ended) return
      if (!img) {
        failed.push(id)
        if (shown < 0) {
          if (failed.length >= GIVE_UP || (failed.length >= mine.all.length && !searching)) return empty.current(true)
          return void step()
        }
        if (failed.length < 3 && !useHa.getState().offline) return void step()
        if (Date.now() - since > PATIENCE) return empty.current(true)
        timer = window.setTimeout(() => void step(), LATER)
        return
      }
      mine.all = mine.all.filter((x) => !failed.includes(x))
      failed = []
      since = Date.now()
      const to = shown === 0 ? 1 : 0
      const canvas = canvases[to].current
      if (canvas) paint(canvas, img)
      last = img
      shown = to
      setFront(to)
      timer = window.setTimeout(() => void step(), STAY)
    }
    if (known) void step()
    else {
      findPhotos(
        source,
        folder,
        (ids) => {
          mine.all = [...mine.all, ...ids]
          mine.next = shuffled([...mine.next, ...ids])
          if (waiting) void step()
        },
        () => ended,
      )
        .then(() => {
          if (ended) return
          searching = false
          if (mine.all.length) album = mine
          else empty.current(false)
        })
        .catch(() => !ended && empty.current(true))
    }
    // The tablet was turned
    const again = () => {
      const canvas = shown < 0 ? null : canvases[shown].current
      if (canvas && last) paint(canvas, last)
    }
    window.addEventListener('resize', again)
    return () => {
      ended = true
      window.clearTimeout(timer)
      window.removeEventListener('resize', again)
    }
  }, [source, folder])
  return (
    <div className="absolute inset-0 bg-black" data-photo-frame={front}>
      <canvas ref={first} aria-hidden="true" className={layer} style={{ opacity: front === 0 ? 1 : 0 }} />
      <canvas ref={second} aria-hidden="true" className={layer} style={{ opacity: front === 1 ? 1 : 0 }} />
    </div>
  )
}
