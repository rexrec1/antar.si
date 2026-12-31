import { Sparkles, X } from 'lucide-react'
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { t } from '@/i18n'
import type { News } from '@/model/news'
import { version } from '../../package.json'
import { useUpdate } from './updateState'

/*
 * What is new in the app: in the notice of a newer version (UpdateNotice.tsx), once more in a window the first time that
 * version is open, and in the same window at any time from the settings (ui/updateState.ts, src/news.json).
 */

/** Version by version, with their numbers; label: what stands above instead when there is only one */
export function NewsList({ list, label }: { list: News[]; label?: string | null }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      {list.map(({ version, news }) => (
        <section key={version} data-news={version} className="grid grid-cols-[minmax(0,1fr)] gap-2.5">
          {(list.length > 1 || label !== null) && <h3 className="text-[12.5px] font-semibold text-ink-3">{(list.length === 1 && label) || t('Version {version}', { version })}</h3>}
          {news.map(([title, text]) => (
            <div key={title} className="flex gap-2.5">
              <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-brand" />
              <p className="min-w-0 text-[13px] leading-snug text-ink-2">
                <span className="block text-[13.5px] font-semibold text-ink">{title}</span>
                {text}
              </p>
            </div>
          ))}
        </section>
      ))}
    </div>
  )
}

/** The window, mounted once (App) */
export default function WhatsNew() {
  const news = useUpdate((s) => s.news)
  return news && createPortal(<Window {...news} />, document.body)
}

function Window({ list, after }: { list: News[]; after: boolean }) {
  const close = useUpdate((s) => s.closeNews)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The Escape of a tablet that goes home by itself (ui/idle.ts) does not count: nobody has read it
      if (e.key !== 'Escape' || !e.isTrusted) return
      // The settings below stay open
      e.stopImmediatePropagation()
      close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [close])
  return (
    <div className="fixed inset-0 z-[73] grid place-items-end bg-black/40 sm:place-items-center sm:p-6" onClick={close}>
      <div
        id="whats-new"
        role="dialog"
        aria-modal
        aria-label={t("What's new")}
        onClick={(e) => e.stopPropagation()}
        className="pop-in glass flex max-h-[calc(100dvh-24px)] w-full max-w-[460px] flex-col overflow-hidden rounded-t-[28px] text-ink sm:max-h-[min(640px,calc(100dvh-48px))] sm:rounded-[28px]"
      >
        <div className="flex items-center gap-3.5 p-5 pb-4">
          <span className="icon-tile grid size-11 shrink-0 place-items-center rounded-2xl">
            <Sparkles size={21} className="text-brand" />
          </span>
          <span className="min-w-0 flex-1">
            <h2 className="text-[20px] font-semibold tracking-[-0.02em]">{t("What's new")}</h2>
            <p className="text-[13px] leading-snug text-ink-2">{after ? t('Moj dom 3D was updated to version {version}.', { version }) : 'Moj dom 3D'}</p>
          </span>
          {!after && (
            <button type="button" id="whats-new-close" onClick={close} className="grid size-11 shrink-0 touch-manipulation place-items-center self-start rounded-full bg-surface-2 text-ink-2 hover:text-ink" title={t('Close')} aria-label={t('Close')}>
              <X size={19} />
            </button>
          )}
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-5 pb-5">
          <NewsList list={list} label={after ? null : undefined} />
        </div>
        {after && (
          <div className="px-5 pb-5">
            <button type="button" id="whats-new-close" onClick={close} className="flex h-12 w-full touch-manipulation items-center justify-center rounded-2xl bg-brand px-4 text-[14px] font-semibold text-on-brand hover:bg-brand-600">
              {t('Got it')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
