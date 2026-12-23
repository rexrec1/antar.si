import { ArrowLeft, ChevronRight, Folder, Images } from 'lucide-react'
import { useCallback, useState } from 'react'
import { browseSource, isPhoto, MY_MEDIA, MY_MEDIA_NAME } from '@/ha/media'
import { useHa } from '@/ha/store'
import { t, tn } from '@/i18n'
import { mainButton } from './cardStyles'
import { tick } from './haptics'
import { useTablet } from './tablet'
import { type Place, useMediaFolder } from './useMediaFolder'

/** The folder the photo frame takes its pictures from (settings of the wall tablet) */
export function PhotoFolder() {
  const photos = useTablet((s) => s.photos)
  const [open, setOpen] = useState(false)
  return (
    <div className="grid gap-2" data-photo-folder={photos?.id ?? ''}>
      <div className="flex h-12 min-w-0 items-center gap-3 rounded-2xl bg-surface-2 pl-4 pr-1.5">
        <Images size={18} className="shrink-0 text-ink-2" />
        <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{photos?.name ?? t('All photos of Home Assistant')}</span>
        <button type="button" id="photos-change" aria-expanded={open} onClick={() => (tick(), setOpen(!open))} className="reach h-10 shrink-0 touch-manipulation rounded-xl bg-surface px-3.5 text-[13px] font-semibold text-ink-2 hover:text-ink">
          {open ? t('Cancel') : t('Change')}
        </button>
      </div>
      {open && (
        <Chooser
          onPick={(p) => {
            useTablet.getState().set({ photos: p })
            setOpen(false)
          }}
        />
      )}
      <p className="text-[12.5px] text-ink-3">{t('Home Assistant keeps them: open Media in its sidebar, then My media, and add your photos there. Albums of connected photo services show up here too.')}</p>
    </div>
  )
}

function Chooser({ onPick }: { onPick: (photos: { id: string; name: string } | null) => void }) {
  const source = useHa((s) => s.source)
  const read = useCallback((at?: Place) => (source ? browseSource(source, at?.id) : Promise.reject(new Error('No connection'))), [source])
  const { way, folder, enter, back, again } = useMediaFolder(read, [{ id: MY_MEDIA, type: '', title: MY_MEDIA_NAME }])
  const row = 'flex h-12 w-full min-w-0 touch-manipulation items-center gap-3 rounded-xl px-3 text-left text-[13.5px] font-semibold hover:bg-surface'
  const count = folder?.entries.filter(isPhoto).length ?? 0
  const at = way.at(-1)
  return (
    <div className="grid gap-2 rounded-2xl bg-surface-2 p-2" id="photos-chooser">
      <div className="flex min-w-0 items-center gap-1">
        {way.length > 0 && (
          <button type="button" id="photos-back" onClick={() => (tick(), back())} className="grid size-11 shrink-0 touch-manipulation place-items-center rounded-full text-ink-2 hover:bg-surface hover:text-ink" title={t('Back')} aria-label={t('Back')}>
            <ArrowLeft size={19} />
          </button>
        )}
        <span className="min-w-0 truncate pl-2 text-[14px] font-semibold">{at?.title ?? 'Home Assistant'}</span>
        {count > 0 && <span className="shrink-0 text-[12.5px] text-ink-3">{tn(count, '{count} photo', '{count} photos')}</span>}
      </div>
      {folder === undefined && <p className="px-3 pb-3 text-[13px] text-ink-3">{t('Loading')}</p>}
      {folder === null && (
        <p className="flex items-center gap-3 px-3 pb-2 text-[13px] text-ink-3">
          {t('Home Assistant did not answer.')}
          <button type="button" onClick={again} className="h-11 rounded-xl bg-surface px-4 font-semibold text-ink-2">
            {t('Try again')}
          </button>
        </p>
      )}
      {folder && (
        <>
          <div className="grid max-h-64 overflow-y-auto overscroll-contain">
            {folder.entries
              .filter((e) => e.folder)
              .map((e) => (
                <button key={e.id} type="button" data-photo-place={e.id} onClick={() => (tick(), enter({ id: e.id, type: e.type, title: e.title }))} className={row}>
                  <Folder size={18} className="shrink-0 text-ink-3" />
                  <span className="min-w-0 flex-1 truncate">{e.title}</span>
                  <ChevronRight size={17} className="shrink-0 text-ink-3" />
                </button>
              ))}
            {!folder.entries.some((e) => e.folder || isPhoto(e)) && <p className="px-3 pb-2 text-[13px] text-ink-3">{t('Nothing in here.')}</p>}
          </div>
          {at && (
            <button type="button" id="photos-use" onClick={() => (tick(), onPick(at.id === MY_MEDIA ? null : { id: at.id, name: at.title }))} className={mainButton}>
              {t('Show the photos in this folder')}
            </button>
          )}
        </>
      )}
    </div>
  )
}
