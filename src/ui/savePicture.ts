import { useHa } from '@/ha/store'
import { t } from '@/i18n'

/* Pictures of a camera as files: the one on the screen right now (ui/CameraViewer.tsx), or one that was kept (ui/visitors.ts) */

const failed = () => useHa.setState({ notice: t('The picture could not be saved.') })

/** at: when it was taken, for its name */
export function saveFile(blob: Blob | null, name: string, at = Date.now()) {
  if (!blob) return failed()
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'camera'}-${new Date(at).toISOString().slice(0, 19).replace(/[T:]/g, '-')}.jpg`
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

/** Saves the picture on the screen as a file */
export function savePicture(el: HTMLElement | null, name: string) {
  const [w, h] =
    el instanceof HTMLVideoElement ? [el.videoWidth, el.videoHeight] : el instanceof HTMLImageElement ? [el.naturalWidth, el.naturalHeight] : el instanceof HTMLCanvasElement ? [el.width, el.height] : [0, 0]
  if (!w || !h) return failed()
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  try {
    c.getContext('2d')?.drawImage(el as CanvasImageSource, 0, 0, w, h)
    c.toBlob((blob) => saveFile(blob, name), 'image/jpeg', 0.92)
  } catch {
    // A picture from another address may be shown but not read
    failed()
  }
}
