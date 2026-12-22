import type { HaSource, HassEntity } from './types'

/*
 * What Home Assistant has to play and to show: the library of a player (media_player/browse_media) and its own media
 * folders with the photos in them (media_source/browse_media). Everything here only reads; playing goes through
 * ha/actions.ts > playMedia. It imports nothing: the demo source builds on it, and the store on that one.
 */

/** Home Assistant gives paths ("/api/..."); the app may be opened from another origin */
export const fullAddress = (source: HaSource | null, path: string) => (/^(https?:|data:|blob:)/.test(path) ? path : (source?.url?.(path) ?? path))

export interface MediaEntry {
  /** Home Assistant's name of it (media_content_id) and its type: both go back when it is opened or played */
  id: string
  type: string
  title: string
  /** album, playlist, directory, image... (media_class) */
  kind: string
  /** Has more inside */
  folder: boolean
  playable: boolean
  picture: string | null
}
export interface MediaFolder extends MediaEntry {
  entries: MediaEntry[]
}

type Raw = {
  title?: string
  media_class?: string
  media_content_type?: string | null
  media_content_id?: string | null
  can_play?: boolean
  can_expand?: boolean
  thumbnail?: string | null
  children?: Raw[]
}

const entryOf = (source: HaSource, r: Raw): MediaEntry => ({
  id: r.media_content_id ?? '',
  type: r.media_content_type ?? '',
  title: r.title?.trim() || '-',
  kind: r.media_class ?? '',
  folder: Boolean(r.can_expand),
  playable: Boolean(r.can_play),
  picture: r.thumbnail ? fullAddress(source, r.thumbnail) : null,
})
/** Spoken text needs a form of its own in Home Assistant: nothing to choose from a list */
const speech = (r: Raw) => /^media-source:\/\/tts\b/.test(r.media_content_id ?? '')
const folderOf = (source: HaSource, r: Raw): MediaFolder => ({ ...entryOf(source, r), entries: (r.children ?? []).filter((c) => !speech(c)).map((c) => entryOf(source, c)) })

const ask = async (source: HaSource, msg: { type: string; [key: string]: unknown }) => {
  if (!source.message) throw new Error('No connection')
  return folderOf(source, await source.message<Raw>(msg))
}

/** Home Assistant's own media; without an id everything it has */
export const browseSource = (source: HaSource, id = '') => ask(source, { type: 'media_source/browse_media', media_content_id: id })

/** What a player can play; without a place the first page of its library */
export const browsePlayer = (source: HaSource, e: HassEntity, at?: { id: string; type: string }) =>
  ask(source, { type: 'media_player/browse_media', entity_id: e.entity_id, ...(at ? { media_content_id: at.id, media_content_type: at.type } : {}) })

/** The address of a photo or a sound, valid for a day */
export async function resolveMedia(source: HaSource, id: string): Promise<string> {
  const answer = await source.message!<{ url: string }>({ type: 'media_source/resolve_media', media_content_id: id })
  return fullAddress(source, answer.url)
}

/** The folder Home Assistant keeps its own files in, by the name it has there in every language */
export const MY_MEDIA = 'media-source://media_source'
export const MY_MEDIA_NAME = 'My media'
/** Photos the browsers of tablets can show; a HEIC from a phone is not among them */
export const isPhoto = (e: Pick<MediaEntry, 'kind' | 'type' | 'playable'>) => e.playable && (e.kind === 'image' || e.type.startsWith('image/')) && !/hei[cf]|tiff|raw/i.test(e.type)

/** A photo library can hold thousands of folders: this much is plenty for a frame on the wall */
const MOST_FOLDERS = 60
const MOST_PHOTOS = 3000

/**
 * The photos of a folder and of the folders in it, level by level. found: called after every folder with new ones, so the
 * first photo shows long before a large library is read; stop: true ends the search.
 */
export async function findPhotos(source: HaSource, folder: string, found: (ids: string[]) => void, stop: () => boolean) {
  const queue = [folder]
  let count = 0
  for (let read = 0; queue.length && read < MOST_FOLDERS && count < MOST_PHOTOS && !stop(); read++) {
    const at = queue.shift()!
    // One folder that cannot be read does not end it, unless it is the chosen one
    const got = await browseSource(source, at).catch((err: unknown) => {
      if (read === 0) throw err
      return null
    })
    if (!got || stop()) continue
    const photos = got.entries.filter(isPhoto).map((e) => e.id)
    queue.push(...got.entries.filter((e) => e.folder).map((e) => e.id))
    count += photos.length
    if (photos.length) found(photos)
  }
  return count
}
