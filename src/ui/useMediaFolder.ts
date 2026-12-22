import { useEffect, useState } from 'react'
import type { MediaFolder } from '@/ha/media'

/** One step into a library: where, and what the step is called */
export interface Place {
  id: string
  type: string
  title: string
}

/**
 * Walks through the folders of a library (ui/PhotoFolder.tsx, ui/MediaBrowser.tsx): the way from the first page to the open
 * folder, and what is in it. read: asks Home Assistant for a folder (no place: the first page); a stable function.
 */
export function useMediaFolder(read: (at?: Place) => Promise<MediaFolder>, start: Place[] = []) {
  const [way, setWay] = useState<Place[]>(start)
  const [asked, setAsked] = useState(0)
  const [got, setGot] = useState<{ key: unknown; folder: MediaFolder | null } | null>(null)
  const at = way.at(-1)
  useEffect(() => {
    let ended = false
    read(at).then(
      (folder) => !ended && setGot({ key: at, folder }),
      () => !ended && setGot({ key: at, folder: null }),
    )
    return () => {
      ended = true
    }
  }, [read, at, asked])
  const loading = !got || got.key !== at
  return {
    way,
    /** undefined: still loading; null: Home Assistant did not answer */
    folder: loading ? undefined : got.folder,
    enter: (to: Place) => setWay((w) => [...w, to]),
    back: () => setWay((w) => w.slice(0, -1)),
    again: () => {
      setGot(null)
      setAsked((n) => n + 1)
    },
  }
}
