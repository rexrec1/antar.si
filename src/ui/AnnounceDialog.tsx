import { Check, LoaderCircle, Megaphone, Mic, Plus, TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { announce } from '@/ha/announce'
import { canListen, listen } from '@/ha/assist'
import { t } from '@/i18n'
import { pickSpeakers, rememberSaid, useAnnounce, useSpeakers } from './announceState'
import { tick } from './haptics'

/*
 * "Announce": a message for everyone at home, spoken by the speakers (ha/announce.ts). What a family says every day is one
 * press away, the last own messages too; the speakers are picked once and remembered on this device.
 */

/** Longer texts belong in a call */
const LONGEST = 240
/** The window goes away by itself after the message was passed on (ms) */
const STAY_MS = 1600

const COMMON = [t('Dinner is ready.'), t('We are leaving soon.'), t('Please come here.'), t('Someone is at the door.'), t('Time for bed.')]

/** The button, only where something can speak: with its name in the card of the home, round on the Dashboard */
export function AnnounceButton({ round }: { round?: boolean }) {
  const { all } = useSpeakers()
  if (!all.length) return null
  const open = () => {
    tick()
    useAnnounce.setState({ open: true })
  }
  if (round)
    return (
      <button type="button" data-announce onClick={open} title={t('Announce')} aria-label={t('Announce')} className="glass grid size-11 touch-manipulation place-items-center rounded-full">
        <Megaphone size={17} style={{ color: 'var(--media)' }} />
      </button>
    )
  return (
    <button type="button" data-announce onClick={open} className="flex h-12 shrink-0 touch-manipulation items-center gap-2 rounded-full bg-surface-2 pl-3.5 pr-4 text-[13.5px] font-semibold text-ink">
      <Megaphone size={16} className="shrink-0" style={{ color: 'var(--media)' }} />
      {t('Announce')}
    </button>
  )
}

/** The window, mounted once (App) */
export default function AnnounceDialog() {
  return useAnnounce((s) => s.open) && createPortal(<Window />, document.body)
}

type Step = 'write' | 'busy' | 'done' | { error: string }

function Window() {
  const { all, on } = useSpeakers()
  const said = useAnnounce((s) => s.said)
  const [text, setText] = useState('')
  const [step, setStep] = useState<Step>('write')
  const [hears, setHears] = useState(false)
  const quiet = useRef<(() => void) | null>(null)
  const close = () => useAnnounce.setState({ open: false })

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return
      ev.stopPropagation()
      useAnnounce.setState({ open: false })
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      quiet.current?.()
    }
  }, [])
  useEffect(() => {
    if (step !== 'done') return
    const timer = setTimeout(close, STAY_MS)
    return () => clearTimeout(timer)
  }, [step])

  const go = async () => {
    const message = text.trim()
    if (!message || !on.length || step === 'busy') return
    tick()
    setStep('busy')
    try {
      await announce(message, on)
      if (!COMMON.includes(message)) rememberSaid(message)
      setStep('done')
    } catch (err) {
      setStep({ error: err instanceof Error ? err.message : typeof (err as { message?: unknown })?.message === 'string' ? (err as { message: string }).message : t('Home Assistant did not answer.') })
    }
  }
  const write = (v: string) => {
    setText(v.slice(0, LONGEST))
    setStep('write')
  }
  const hear = () => {
    if (hears) return quiet.current?.()
    tick()
    setHears(true)
    quiet.current = listen(write, () => {
      setHears(false)
      quiet.current = null
    })
  }
  const toggle = (id: string) => {
    tick()
    pickSpeakers(on.includes(id) ? on.filter((x) => x !== id) : [...on, id])
  }
  const Sign = step === 'busy' ? LoaderCircle : step === 'done' ? Check : Megaphone
  return (
    <div className="fixed inset-0 z-[60] grid place-items-end bg-black/40 sm:place-items-center sm:p-6" onClick={close}>
      <div
        id="announce"
        role="dialog"
        aria-label={t('Announce')}
        data-step={typeof step === 'string' ? step : 'failed'}
        onClick={(ev) => ev.stopPropagation()}
        className="pop-in glass flex max-h-[calc(100dvh-24px)] w-full max-w-[560px] flex-col overflow-hidden rounded-t-[28px] text-ink sm:max-h-[calc(100dvh-48px)] sm:rounded-[28px]"
      >
        <div className="flex items-center gap-3 p-4 pb-3">
          <span className="tinted grid size-12 shrink-0 place-items-center rounded-full" style={{ '--tint': 'var(--media)' } as React.CSSProperties}>
            <Megaphone size={22} strokeWidth={2.1} />
          </span>
          <h2 className="min-w-0 flex-1 truncate text-[20px] font-semibold tracking-[-0.02em]">{t('Announce')}</h2>
          <button type="button" id="announce-close" onClick={close} className="grid size-11 shrink-0 touch-manipulation place-items-center rounded-full bg-surface-2 text-ink-2 hover:text-ink" title={t('Close')} aria-label={t('Close')}>
            <X size={19} />
          </button>
        </div>
        <div className="grid min-h-0 grid-cols-[minmax(0,1fr)] content-start gap-4 overflow-y-auto overscroll-contain px-4 pb-4">
          <div className="flex items-end gap-2 rounded-[20px] bg-surface-2 p-2 pl-4 has-[textarea:focus-visible]:ring-2 has-[textarea:focus-visible]:ring-brand">
            <textarea
              id="announce-text"
              rows={2}
              enterKeyHint="send"
              value={text}
              maxLength={LONGEST}
              onChange={(e) => write(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.shiftKey) return
                e.preventDefault()
                void go()
              }}
              placeholder={t('What should everyone hear?')}
              aria-label={t('What should everyone hear?')}
              className="field-bare min-h-14 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-[18px] font-medium leading-snug text-ink outline-none placeholder:text-ink-3"
            />
            {canListen() && (
              <button
                type="button"
                id="announce-mic"
                aria-pressed={hears}
                aria-label={t('Dictate')}
                title={t('Dictate')}
                onClick={hear}
                className={`grid size-11 shrink-0 touch-manipulation place-items-center rounded-full ${hears ? 'live-dot bg-brand text-on-brand' : 'bg-surface text-ink-2 hover:text-ink'}`}
              >
                <Mic size={19} />
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {[...said, ...COMMON].map((x) => (
              <button
                key={x}
                type="button"
                data-message={x}
                aria-pressed={text === x}
                onClick={() => (tick(), write(x))}
                className={`h-11 max-w-full touch-manipulation truncate rounded-full px-4 text-[13.5px] font-semibold transition-colors ${text === x ? 'bg-ink text-surface' : 'bg-surface-2 text-ink'}`}
              >
                {x}
              </button>
            ))}
          </div>
          <div className="grid gap-1.5">
            <span className="px-1 text-[12.5px] font-semibold text-ink-2">{t('Speakers')}</span>
            <div className="grid grid-cols-1 gap-1.5 min-[420px]:grid-cols-2">
              {all.map(({ id, name }) => {
                const speaks = on.includes(id)
                return (
                  <button
                    key={id}
                    type="button"
                    data-speaker={id}
                    aria-pressed={speaks}
                    onClick={() => toggle(id)}
                    className={`flex h-12 min-w-0 touch-manipulation items-center gap-2.5 rounded-2xl px-3.5 text-[13.5px] font-semibold transition-colors ${speaks ? 'text-on-tint' : 'bg-surface-2 text-ink-2 hover:text-ink'}`}
                    style={speaks ? { background: 'var(--media)' } : undefined}
                  >
                    {speaks ? <Check size={17} className="shrink-0" /> : <Plus size={17} className="shrink-0" />}
                    <span className="min-w-0 truncate">{name}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
        <div className="grid gap-2.5 px-4 pb-[max(16px,env(safe-area-inset-bottom))]">
          {typeof step === 'object' && (
            <p role="alert" className="flex items-start gap-2 rounded-2xl bg-miss-50 px-3.5 py-2.5 text-[13.5px] font-medium leading-snug text-miss">
              <TriangleAlert size={17} className="mt-0.5 shrink-0" />
              <span className="min-w-0 break-words">{step.error}</span>
            </p>
          )}
          <button
            type="button"
            id="announce-go"
            disabled={!text.trim() || !on.length || step === 'busy'}
            onClick={() => (step === 'done' ? close() : void go())}
            className={`flex h-14 touch-manipulation items-center justify-center gap-2.5 rounded-[20px] px-5 text-[16px] font-semibold transition-colors ${step === 'done' ? 'bg-ok text-on-tint' : 'bg-brand text-on-brand hover:bg-brand-600'} ${!text.trim() ? 'disabled:opacity-45' : ''}`}
          >
            <Sign size={20} strokeWidth={2.3} className={step === 'busy' ? 'animate-spin' : ''} />
            {step === 'done' ? t('Announced') : t('Announce now')}
          </button>
        </div>
      </div>
    </div>
  )
}
