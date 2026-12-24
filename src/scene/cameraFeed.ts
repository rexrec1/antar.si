import { kick } from './frame'

/*
 * Pictures of the 3D home as a camera inside it sees them: the live picture of cameras that have no real one (the demo, the
 * sample home, a camera placed in the plan but not connected yet). The UI hands over a canvas (ui/LiveVideo.tsx);
 * scene/CameraFeeds.tsx draws into it. No three import here: this file is in the main bundle.
 */

export interface CameraFeed {
  /** The camera item whose view is drawn; null: the whole home from above, like a drone */
  itemId: string | null
  canvas: HTMLCanvasElement
  /** Called after each picture; drawn is false when the item is on a floor that is not shown now */
  onFrame?: (drawn: boolean) => void
}

const feeds: CameraFeed[] = []
const watchers = new Set<() => void>()
let turn = 0

export function addFeed(feed: CameraFeed) {
  feeds.push(feed)
  watchers.forEach((fn) => fn())
  kick()
  return () => {
    const i = feeds.indexOf(feed)
    if (i >= 0) feeds.splice(i, 1)
    watchers.forEach((fn) => fn())
  }
}

export const feedCount = () => feeds.length
/** The feed to draw next: one per picture, each in turn */
export const nextFeed = () => (feeds.length ? feeds[turn++ % feeds.length] : null)
/** Called when a feed starts or ends */
export function onFeeds(fn: () => void) {
  watchers.add(fn)
  return () => {
    watchers.delete(fn)
  }
}

/**
 * Parts that are cut for the bird's eye camera (walls, doors and windows, garage doors): before a feed is drawn each one
 * makes itself whole, and the returned function puts it back.
 */
const wholeParts = new Set<() => () => void>()
export function addWhole(part: () => () => void) {
  wholeParts.add(part)
  return () => {
    wholeParts.delete(part)
  }
}
export function makeWhole() {
  const undo = [...wholeParts].map((part) => part())
  return () => undo.forEach((fn) => fn())
}

/** Marks for whoever looks at the home from outside it (names, speech bubbles, how a door swings): a camera in the home does not see them */
export function addMarks(marks: () => Iterable<{ visible: boolean } | null | undefined>) {
  return addWhole(() => {
    const shown = [...marks()].filter((m) => m?.visible)
    for (const m of shown) m!.visible = false
    return () => {
      for (const m of shown) m!.visible = true
    }
  })
}
