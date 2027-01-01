import { create } from 'zustand'
import { cameraDown, isVirtual, stillUrl } from '@/ha/camera'
import { hasDemoExtras } from '@/ha/demoSource'
import { deviceClass, domainOf, friendlyName } from '@/ha/derive'
import { keep } from '@/ha/states'
import { sourceOf, useHa } from '@/ha/store'
import { doorsFor } from '@/model/atDoor'
import { bindingsOf } from '@/model/bindings'
import { cameraIdOf } from '@/model/cameras'
import { isFrontDoor } from '@/model/generate'
import type { LogEntry } from '@/model/houseLog'
import { useLayout } from '@/model/layoutStore'
import { callerLeaves, callerThere, useCaller } from '@/scene/callerState'
import { addFeed } from '@/scene/cameraFeed'

/*
 * Who was at the door: when somebody rings (ui/doorbell.ts), a few pictures of the camera there are kept, so that whoever was
 * out sees them later. They stand on the line of the ring in the house log (ui/LogPanel.tsx), wait as an alert until somebody
 * has looked, unless the door was opened or the live picture was touched right away, and open large in ui/VisitorViewer.tsx.
 * They stay on this device (IndexedDB), as long as the house log goes back; Home Assistant is only asked for the picture.
 */

export interface Shot {
  /** By the clock of Home Assistant, like the ring */
  at: number
  blob: Blob
}

export interface Visit {
  id: string
  /** When they rang, by the clock of Home Assistant */
  at: number
  /** What rang, and the camera that looked */
  bell: string
  camera: string
  /** The name of the camera on that day */
  name: string
  /** Small picture for the lists */
  thumb: string
  shots: Shot[]
  /** Somebody went to the door, or has looked at the pictures */
  seen: boolean
  /** Of the demo or the sample home: never stored */
  demo?: boolean
}

interface VisitorState {
  /** Newest first */
  list: Visit[]
  /** The visit that is open, and which of its pictures */
  open: { id: string; shot: number } | null
}
export const useVisitors = create<VisitorState>(() => ({ list: [], open: null }))

const DAY = 24 * 3_600_000
/** As far back as the house log goes, and no more than this many */
const DAYS = 10
const MOST = 80
/** Pictures of one ring (ms after it): at the button, waiting, going. A camera that sleeps needs the later ones. */
const MOMENTS = [0, 3000, 8000]
/** A bell that is pressed again, or heard by two sensors, so soon after is the same visitor (as in model/houseLog.ts) */
const SAME = 20_000
/** Whoever opens the door so soon after the ring has met them */
const ANSWER = 3 * 60_000
/** Longest side of a picture, and of the small one for the lists (px) */
const SIZE = 1280
const SMALL = 320

/** Whether the open home is the demo or the sample home: its visitors are others */
const inDemo = () => hasDemoExtras() || useHa.getState().source?.kind !== 'live'
const ofHome = keep(
  (list: Visit[], demo: boolean) => [list, demo],
  (list, demo) => list.filter((v) => Boolean(v.demo) === demo),
)
/** The visitors of the open home, newest first */
export const visitsHere = () => ofHome(useVisitors.getState().list, inDemo())
export function useVisits(): Visit[] {
  const list = useVisitors((s) => s.list)
  return useHa(() => ofHome(list, inDemo()))
}

/** The visit that belongs to a ring of the house log */
export const visitOf = (x: LogEntry, list: Visit[]) => (x.what === 'rang' ? list.find((v) => Math.abs(v.at - x.at) <= SAME && x.ids.includes(v.bell)) : undefined)

/* ---------- kept on this device ---------- */

const DB = 'homescape-visitors'
const STORE = 'visits'
let database: Promise<IDBDatabase> | null = null
function openDb(): Promise<IDBDatabase> {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' })
    request.onsuccess = () => {
      const db = request.result
      const forget = () => {
        database = null
      }
      db.onversionchange = () => {
        db.close()
        forget()
      }
      db.onclose = forget
      resolve(db)
    }
    request.onerror = () => reject(request.error ?? new Error('storage unavailable'))
    request.onblocked = () => reject(new Error('storage blocked'))
  }).catch((error: unknown) => {
    database = null
    throw error
  })
  return database
}
async function transact<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    const request = work(tx.objectStore(STORE))
    tx.oncomplete = () => resolve(request?.result)
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('storage failed'))
  })
}
/** Without a storage (a private window, a full disk) the visitors stay until the page closes */
const quietly = (work: Promise<unknown>) => void work.catch(() => {})
const store = (v: Visit) => !v.demo && quietly(transact('readwrite', (s) => void s.put(v)))
const drop = (ids: string[]) => ids.length && quietly(transact('readwrite', (s) => ids.forEach((id) => s.delete(id))))

const isVisit = (v: unknown): v is Visit => {
  const x = v as Partial<Visit> | null
  return Boolean(x && typeof x.id === 'string' && typeof x.at === 'number' && typeof x.bell === 'string' && typeof x.camera === 'string' && typeof x.thumb === 'string' && x.shots?.length && x.shots.every((s) => s?.blob instanceof Blob))
}

/** Puts them in order; the oldest make room */
function setList(all: Visit[]) {
  const sorted = [...all].sort((a, b) => b.at - a.at)
  const list = sorted.filter((v, i) => i < MOST && Date.now() - v.at < DAYS * DAY)
  drop(sorted.filter((v) => !list.includes(v) && !v.demo).map((v) => v.id))
  useVisitors.setState((s) => ({ list, open: s.open && list.some((v) => v.id === s.open!.id) ? s.open : null }))
}
const change = (id: string, part: Partial<Visit>) => {
  const was = useVisitors.getState().list.find((v) => v.id === id)
  if (!was) return
  const now = { ...was, ...part }
  useVisitors.setState((s) => ({ list: s.list.map((v) => (v.id === id ? now : v)) }))
  store(now)
}

/* ---------- a picture ---------- */

function decoded(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob)
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('no picture'))
    img.src = url
  }).finally(() => URL.revokeObjectURL(url))
}
function smaller(from: HTMLImageElement | HTMLCanvasElement, size: number): HTMLCanvasElement {
  const [w, h] = from instanceof HTMLCanvasElement ? [from.width, from.height] : [from.naturalWidth, from.naturalHeight]
  const k = Math.min(1, size / Math.max(w, h, 1))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * k))
  c.height = Math.max(1, Math.round(h * k))
  const ctx = c.getContext('2d')
  if (ctx) ctx.imageSmoothingQuality = 'high'
  ctx?.drawImage(from, 0, 0, c.width, c.height)
  return c
}

/** So long may a slow device need until it has drawn the picture (ms) */
const DRAWN = 20_000
/** What a simulated camera sees in the 3D home (scene/CameraFeeds.tsx); null: it hangs on a floor that is not drawn */
function seenIn3d(itemId: string): Promise<HTMLCanvasElement | null> {
  return new Promise((resolve) => {
    const canvas = document.createElement('canvas')
    canvas.width = SIZE
    canvas.height = (SIZE * 9) / 16
    const end = (c: HTMLCanvasElement | null) => {
      window.clearTimeout(timer)
      off()
      resolve(c)
    }
    const timer = window.setTimeout(() => end(null), DRAWN)
    const off = addFeed({ itemId, canvas, onFrame: (ok) => end(ok ? canvas : null) })
  })
}

/** Home Assistant waits ten seconds for a camera; so long and a little */
const PATIENCE = 12_000
async function look(camera: string): Promise<HTMLImageElement | HTMLCanvasElement | null> {
  const e = useHa.getState().live[camera]
  const source = sourceOf(camera)
  if (isVirtual(e, source)) {
    const item = useLayout.getState().layout?.levels.flatMap((l) => l.items).find((i) => cameraIdOf(i) === camera)
    await callerThere()
    return item ? seenIn3d(item.id) : null
  }
  const url = e && !cameraDown(e) ? stillUrl(source, e, Date.now()) : null
  if (!url) return null
  const stop = new AbortController()
  const timer = window.setTimeout(() => stop.abort(), PATIENCE)
  try {
    const answer = await fetch(url, { signal: stop.signal, cache: 'no-store' })
    return answer.ok ? await decoded(await answer.blob()) : null
  } finally {
    window.clearTimeout(timer)
  }
}

/* ---------- somebody rings ---------- */

/** Rings of the last minutes, and when they were heard here */
const waiting = new Map<string, { at: number; bell: string; camera: string; heard: number }>()
/** Somebody has met these visitors; these were deleted */
const met = new Set<string>()
const gone = new Set<string>()
const isFresh = ({ heard }: { heard: number }) => Date.now() - heard < ANSWER

/** Somebody rang (`at` by the clock of Home Assistant): keeps what the camera at the door sees */
export async function keepVisitor(bell: string, at: number, camera: string) {
  for (const [id, w] of waiting) {
    if (w.camera === camera && Math.abs(at - w.at) <= SAME) return
    if (!isFresh(w)) waiting.delete(id)
  }
  const id = `${camera}|${at}`
  const heard = Date.now()
  waiting.set(id, { at, bell, camera, heard })
  const name = friendlyName(useHa.getState().live[camera])
  const demo = inDemo()
  let last = ''
  for (const wait of MOMENTS) {
    await new Promise((go) => window.setTimeout(go, Math.max(0, heard + wait - Date.now())))
    const when = at + Date.now() - heard
    const seen = await look(camera).catch(() => null)
    const thumb = seen && smaller(seen, SMALL).toDataURL('image/jpeg', 0.72)
    // A camera that sleeps hands out its old picture once more
    if (!seen || !thumb || thumb === last) continue
    const blob = await new Promise<Blob | null>((done) => smaller(seen, SIZE).toBlob(done, 'image/jpeg', 0.82))
    if (gone.has(id)) return
    if (!blob) continue
    last = thumb
    const shot = { at: when, blob }
    const was = useVisitors.getState().list.find((v) => v.id === id)
    if (was) change(id, { shots: [...was.shots, shot] })
    else {
      const v: Visit = { id, at, bell, camera, name, thumb, shots: [shot], seen: met.has(id), ...(demo ? { demo } : {}) }
      setList([v, ...useVisitors.getState().list])
      store(v)
    }
  }
}

/** Somebody went to the door (`opened`: of this bell), or touched the live picture that had opened: whoever rang just now was met */
export function metVisitor(opened: (bell: string) => boolean = () => true) {
  for (const [id, w] of waiting) {
    if (!isFresh(w) || !opened(w.bell)) continue
    met.add(id)
    if (useVisitors.getState().list.some((v) => v.id === id && !v.seen)) change(id, { seen: true })
  }
}

const OPEN = ['on', 'open', 'opening', 'unlocked', 'unlocking']
/** What tells that somebody opened for whoever rang at this bell: contacts, locks and drives of the doors there, of whatever is called the front door, and of the gates */
function waysIn(bell: string): string[] {
  const { live } = useHa.getState()
  const { layout } = useLayout.getState()
  const called = (layout?.levels ?? []).flatMap((l) => l.items.filter((i) => i.kind === 'door' && [i.name, ...bindingsOf(i).map((id) => friendlyName(live[id]))].some((n) => n && isFrontDoor(n))))
  return [...new Set([...doorsFor(layout, bell), ...called])]
    .flatMap(bindingsOf)
    .filter((id) => ['lock', 'cover'].includes(domainOf(id)) || (domainOf(id) === 'binary_sensor' && ['door', 'opening', 'garage_door'].includes(deviceClass(live[id]) ?? '')))
}

/* ---------- looking at them ---------- */

/** Nobody was there for these visitors (now: ms): they wait to be looked at, for a day */
export const missedOf = (list: Visit[], now: number) => list.filter((v) => !v.seen && now - v.at > ANSWER && now - v.at < DAY)

/** Opens the pictures of a visitor */
export function openVisitor(id: string) {
  useVisitors.setState({ open: { id, shot: 0 } })
  if (useVisitors.getState().list.some((v) => v.id === id && !v.seen)) change(id, { seen: true })
}
export const closeVisitor = () => useVisitors.setState({ open: null })

/** "Seen": nothing waits any more */
export function seenVisitors() {
  for (const v of useVisitors.getState().list) if (!v.seen) change(v.id, { seen: true })
}

/** Deletes their pictures */
export function forgetVisitors(ids: string[]) {
  for (const id of ids) gone.add(id)
  drop(ids)
  useVisitors.setState((s) => ({ list: s.list.filter((v) => !ids.includes(v.id)), open: s.open && ids.includes(s.open.id) ? null : s.open }))
}

/** Reads the visitors of the last days and watches whether somebody opens the door; returns the function that ends it (App) */
export function startVisitors() {
  quietly(
    transact<unknown[]>('readonly', (s) => s.getAll()).then((stored) => {
      const here = useVisitors.getState().list
      setList([...here, ...(stored ?? []).filter(isVisit).filter((v) => !here.some((x) => x.id === v.id))])
    }),
  )
  return useHa.subscribe((s, p) => {
    const { ring } = useCaller.getState()
    if (s.live === p.live || s.source !== p.source || !(ring || [...waiting.values()].some(isFresh))) return
    const opened = (bell: string) => waysIn(bell).some((id) => s.live[id] !== p.live[id] && OPEN.includes(s.live[id]?.state ?? '') && p.live[id] && !OPEN.includes(p.live[id].state))
    metVisitor(opened)
    if (ring && opened(ring.bell)) callerLeaves(true)
  })
}

/** Test hook: every visitor came so much earlier (ms) */
export function ageVisitors(by: number) {
  for (const w of waiting.values()) {
    w.at -= by
    w.heard -= by
  }
  const older = useVisitors.getState().list.map((v) => ({ ...v, at: v.at - by, shots: v.shots.map((x) => ({ ...x, at: x.at - by })) }))
  older.forEach(store)
  setList(older)
}
