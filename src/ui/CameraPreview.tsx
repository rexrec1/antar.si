import { Expand } from 'lucide-react'
import type { HassEntity } from '@/ha/types'
import { friendlyName } from '@/ha/derive'
import { t } from '@/i18n'
import { useCameras } from './cameraState'
import { LiveVideo } from './LiveVideo'

/**
 * The picture of a camera in a card, on the Dashboard or in a list; a tap opens it large (ui/CameraViewer.tsx). live: the
 * video itself, otherwise a new single picture every few seconds.
 */
export function CameraPreview({ e, itemId, name, live = false, className = '' }: { e: HassEntity | undefined; itemId?: string | null; name?: string; live?: boolean; className?: string }) {
  const label = name ?? (e ? friendlyName(e) : t('Camera'))
  const key = e?.entity_id ?? itemId
  return (
    <button
      type="button"
      data-camera-preview={key ?? ''}
      onClick={(ev) => key && useCameras.getState().show(key, { x: ev.clientX || window.innerWidth / 2, y: ev.clientY || window.innerHeight / 2 })}
      aria-label={t('Open the live picture: {name}', { name: label })}
      title={label}
      className={`group relative block w-full touch-manipulation overflow-hidden rounded-2xl text-left ring-1 ring-line ${className}`}
    >
      <LiveVideo e={e} itemId={itemId} live={live} className="aspect-video w-full" />
      <span className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-black/70 to-transparent px-2.5 pb-2 pt-7 text-white">
        <span className="min-w-0 truncate text-[12px] font-semibold">{label}</span>
        <Expand size={15} className="mb-0.5 shrink-0 opacity-80 transition-opacity group-hover:opacity-100" />
      </span>
    </button>
  )
}
