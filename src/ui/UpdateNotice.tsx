import { CircleArrowUp, RotateCw } from 'lucide-react'
import { useHa } from '@/ha/store'
import { formatNumber, t, tc } from '@/i18n'
import { useLayout } from '@/model/layoutStore'
import { useView } from '@/scene/camera'
import { guarded } from './pin'
import { updateBlocked, useUpdate } from './updateState'

/*
 * A newer version of the app is published (ui/updateState.ts): install it, hear about it again tomorrow, or skip it. It stays
 * until somebody decides, but keeps out of the way while the home is edited, during the walk and while the connection is lost.
 */

const button = 'flex min-h-11 flex-1 touch-manipulation items-center justify-center gap-2 rounded-xl px-3 text-[13px] font-semibold'

/** How far the download is */
export function UpdateProgress() {
  const part = useUpdate((s) => s.now?.progress ?? null)
  const latest = useUpdate((s) => s.now?.latest ?? '')
  const percent = Math.round((part ?? 1) * 100)
  return (
    <div id="update-progress" className="mt-3">
      <div className="flex justify-between text-[12.5px] font-medium text-ink-2">
        <span>{t('Downloading version {version}', { version: latest })}</span>
        <span className="tabular-nums">{formatNumber(percent)} %</span>
      </div>
      <div role="progressbar" aria-label={t('Downloading version {version}', { version: latest })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-2">
        <div className="h-full rounded-full bg-brand transition-[width] duration-500" style={{ width: `${percent}%` }} />
      </div>
    </div>
  )
}

export default function UpdateNotice() {
  const { offer, busy, failed, now, install, later, skip } = useUpdate()
  const editing = useLayout((s) => s.mode !== 'view')
  const walking = useView((s) => s.fps)
  const offline = useHa((s) => Boolean(s.offline))
  if (!now || (busy !== 'install' && (!offer || editing || walking || offline))) return null
  const installing = busy === 'install'
  const size = now.size ? formatNumber(now.size / 1e6, 0) : null
  return (
    <div className="pointer-events-none absolute inset-x-0 top-20 z-[48] flex justify-center px-4">
      <div id="update-notice" role="dialog" aria-label={t('Updates')} className="pop-in glass pointer-events-auto w-full max-w-md rounded-2xl p-4 shadow-xl">
        <div className="flex items-start gap-3">
          <span className="icon-tile grid size-10 shrink-0 place-items-center rounded-xl">
            <CircleArrowUp size={20} className="text-brand" />
          </span>
          <div className="min-w-0">
            <p className="text-[12px] font-semibold text-brand">Moj dom 3D</p>
            <h2 className="text-[15px] font-semibold text-ink">{t('Version {version} is available', { version: now.latest ?? '' })}</h2>
            <p className="mt-1 text-[12.5px] leading-relaxed text-ink-2">
              {updateBlocked(now.blocked) ??
                (size
                  ? t('You have version {version}. The download is about {size} MB. Home Assistant keeps running, and your plan and settings stay.', { version: now.version ?? '', size })
                  : t('You have version {version}. Home Assistant keeps running, and your plan and settings stay.', { version: now.version ?? '' }))}
            </p>
            {failed && !installing && (
              <p role="alert" className="mt-1.5 text-[12.5px] font-medium leading-relaxed text-miss">
                {t('The update did not work: {reason}', { reason: failed })}
              </p>
            )}
          </div>
        </div>
        {installing ? (
          <UpdateProgress />
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            {!now.blocked && (
              <button type="button" id="update-install" onClick={() => guarded(() => void install())} className={`${button} basis-full bg-brand text-on-brand hover:bg-brand-600`}>
                {failed ? <RotateCw size={16} /> : <CircleArrowUp size={16} />}
                {failed ? t('Try again') : tc('button', 'Update')}
              </button>
            )}
            <button type="button" id="update-later" onClick={later} className={`${button} border border-line bg-surface text-ink hover:bg-surface-2`}>
              {t('Remind me tomorrow')}
            </button>
            <button type="button" id="update-skip" onClick={() => guarded(skip)} className={`${button} border border-line bg-surface text-ink hover:bg-surface-2`}>
              {t('Skip this version')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
