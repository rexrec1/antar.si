import { Download, KeyRound, LogIn, LogOut, X } from 'lucide-react'
import { useState } from 'react'
import { servedByHomeAssistant } from '@/ha/embed'
import { PROXY_TARGET, useHa } from '@/ha/store'
import { t } from '@/i18n'
import { INSTALL_URL, MARKETPLACE_URL } from '@/site'

/*
 * Connection dialog. The password is never typed into this app:
 * "Sign in with Home Assistant" takes the user to Home Assistant's own login page (OAuth).
 * The token option is for a long-lived token the user created in their HA profile.
 */
/** welcome: opened by itself at the first launch from the home screen (separate storage from the browser, the connection does not carry over) */
export default function ConnectDialog({ onClose, welcome = false }: { onClose: () => void; welcome?: boolean }) {
  const settings = useHa((s) => s.settings)
  const status = useHa((s) => s.status)
  const error = useHa((s) => s.error)
  const source = useHa((s) => s.source)
  const embedded = useHa((s) => s.embedded)
  const { connectLive, connectDemo, disconnect } = useHa.getState()
  const [url, setUrl] = useState(settings.hassUrl || (PROXY_TARGET ? location.origin : ''))
  const [token, setToken] = useState('')
  const [remember, setRemember] = useState(false)
  const [showToken, setShowToken] = useState(false)
  const viaProxy = Boolean(PROXY_TARGET) && url === location.origin

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={onClose}>
      <div className="pop-in glass max-h-full w-full max-w-[480px] overflow-y-auto overscroll-contain rounded-3xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t('Home Assistant connection')}>
        <div className="flex items-center justify-between gap-3 px-5 pb-1 pt-4">
          <div>
            <h2 className="text-[18px] font-semibold tracking-[-0.01em]">{t('Connect to Home Assistant')}</h2>
            <p className="text-[13px] text-ink-2">{t('Connection')}</p>
          </div>
          <button type="button" onClick={onClose} className="grid size-11 shrink-0 touch-manipulation place-items-center rounded-full bg-surface-2 text-ink-2 hover:text-ink" title={t('Close')}>
            <X size={18} />
          </button>
        </div>

        <div className="grid gap-4 px-5 pb-5 pt-3 text-[13px]">
          {welcome && (
            <p id="standalone-welcome" className="rounded-2xl bg-brand-50 px-4 py-3 leading-relaxed text-ink">
              {t(
                'Moj dom 3D on the home screen uses storage separate from the browser (an iPadOS rule), so the connection and sign-in from the browser do not carry over. Sign in with Home Assistant here once; the home plan you saved on the computer then comes from Home Assistant by itself.',
              )}
            </p>
          )}
          <p className="rounded-2xl bg-surface-2 px-4 py-3 text-ink-2">
            {t('Now:')} <b className="text-ink">{source?.kind === 'live' ? t('Live · {name}', { name: source.label }) : t('Demo')}</b>
            {status === 'connecting' && ` · ${t('connecting')}`}
          </p>
          {error && <p className="rounded-2xl bg-miss-50 px-4 py-3 font-medium text-miss">{error}</p>}
          {/* Inside Home Assistant the frontend's own login is used (ha/embed.ts): nothing to set up */}
          {embedded && <p id="embedded-connection" className="leading-relaxed text-ink-2">{t('Moj dom 3D is running inside Home Assistant and uses your Home Assistant login. There is nothing to set up.')}</p>}

          <div className={embedded ? 'hidden' : 'contents'}>
          <label className="grid gap-1.5">
            <span className="font-semibold text-ink-2">{t('Home Assistant address')}</span>
            <input id="hass-url" value={url} onChange={(e) => setUrl(e.target.value.trim())} placeholder="http://homeassistant.local:8123" className="h-12 min-w-0 rounded-2xl border border-line bg-surface px-4 font-mono text-[14px] text-ink outline-none focus:border-brand" />
            <span className="text-[11.5px] leading-relaxed text-ink-3">
              {viaProxy
                ? t('The development server is a proxy to {target}; there is no need to change this address.', { target: PROXY_TARGET })
                : t("If you connect from another address, add this page's address in Home Assistant under Settings > System > Network > HTTP server > CORS allowed origins (older versions: http > cors_allowed_origins in configuration.yaml).")}
            </span>
          </label>

          <button
            type="button"
            disabled={!url || status === 'connecting'}
            onClick={() => connectLive(url)}
            className="flex h-13 touch-manipulation items-center justify-center gap-2.5 rounded-full bg-brand px-4 text-[15px] font-semibold text-on-brand hover:bg-brand-600 disabled:opacity-50"
          >
            <LogIn size={18} />
            {t('Sign in with Home Assistant')}
          </button>
          <p className="-mt-2 text-center text-[11.5px] text-ink-3">{t("Home Assistant's own login page opens; your password never reaches this app.")}</p>

          <div className="rounded-2xl bg-surface-2">
            <button type="button" onClick={() => setShowToken((v) => !v)} aria-expanded={showToken} className="flex min-h-12 w-full touch-manipulation items-center gap-2.5 px-4 text-left font-semibold text-ink-2">
              <KeyRound size={15} />
              {t('Connect with a long-lived token')}
            </button>
            {showToken && (
              <div className="grid gap-2 px-3 pb-3">
                <input id="hass-token" type="password" value={token} onChange={(e) => setToken(e.target.value.trim())} placeholder={t('Token you created in your HA profile')} autoComplete="off" className="h-12 min-w-0 rounded-2xl border border-line bg-surface px-4 font-mono text-[14px] text-ink outline-none focus:border-brand" />
                <label className="flex min-h-11 items-center gap-3 px-1 text-[12.5px] text-ink-2">
                  <input id="hass-remember" type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                  {t('Remember in this browser (check this only on your own device)')}
                </label>
                <button type="button" disabled={!url || !token} onClick={() => connectLive(url, token, remember)} className="h-11 touch-manipulation rounded-full bg-surface px-4 font-semibold text-ink disabled:opacity-50">
                  {t('Connect with token')}
                </button>
              </div>
            )}
          </div>

          <div className="flex gap-2">
            <button type="button" onClick={() => connectDemo()} className="h-11 flex-1 touch-manipulation rounded-full bg-surface-2 px-4 font-semibold text-ink-2 hover:text-ink">
              {t('Switch to demo mode')}
            </button>
            {source?.kind === 'live' && (
              <button type="button" onClick={() => disconnect()} className="flex h-11 flex-1 touch-manipulation items-center justify-center gap-2 rounded-full bg-miss-50 px-4 font-semibold text-miss">
                <LogOut size={15} />
                {t('Sign out')}
              </button>
            )}
          </div>
          {/* A page outside Home Assistant often may not reach it (CORS, http from https); as an app of Home Assistant it always can */}
          {source?.kind !== 'live' && !servedByHomeAssistant() && (
            <div className="grid gap-3 border-t border-line pt-4">
              <p className="leading-relaxed text-ink-2">{t('Easier: install the app in Home Assistant. There it opens from the sidebar and is signed in already.')}</p>
              <a id="connect-install" href={MARKETPLACE_URL} target="_blank" rel="noopener" className="flex h-12 touch-manipulation items-center justify-center gap-2.5 rounded-full bg-surface-2 px-4 text-[14px] font-semibold text-ink">
                <Download size={17} />
                {t('Install in Home Assistant')}
              </a>
              <a id="connect-install-app" href={INSTALL_URL} target="_blank" rel="noopener" className="-mt-1 flex h-11 touch-manipulation items-center justify-center rounded-full px-4 text-[12.5px] font-semibold text-ink-2 hover:text-ink">
                {t('Install as an app (Home Assistant OS)')}
              </a>
            </div>
          )}
          </div>
        </div>
      </div>
    </div>
  )
}
