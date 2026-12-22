import { Delete, Lock, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { t } from '@/i18n'
import { thud, tick } from './haptics'
import { usePin } from './pin'

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'back']

/** Large keys and dots; tells when the digits are complete. digits: the length that is awaited */
export function PinKeys({ digits, wrong, onDone }: { digits: number; wrong: boolean; onDone: (pin: string) => void }) {
  const [pin, setPin] = useState('')
  const done = useRef(onDone)
  useEffect(() => {
    done.current = onDone
  }, [onDone])
  const press = (k: string) => {
    tick()
    const next = k === 'back' ? pin.slice(0, -1) : (pin + k).slice(0, digits)
    if (next.length === digits && k !== 'back') {
      setPin('')
      done.current(next)
    } else setPin(next)
  }
  // A keyboard works too
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key)
      else if (e.key === 'Backspace') press('back')
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
  return (
    <div className="grid justify-items-center gap-6">
      <div className={`flex h-4 gap-3.5 ${wrong && !pin ? 'pin-wrong' : ''}`} aria-hidden>
        {Array.from({ length: digits }, (_, i) => (
          <span key={i} className={`size-3.5 rounded-full transition-colors ${i < pin.length ? 'bg-ink' : wrong && !pin ? 'bg-miss' : 'bg-line'}`} />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-3" data-pin-keys>
        {KEYS.map((k) =>
          k ? (
            <button
              key={k}
              type="button"
              aria-label={k === 'back' ? t('Delete the last digit') : k}
              onClick={() => press(k)}
              className="grid size-[74px] touch-manipulation place-items-center rounded-full bg-surface-2 text-[26px] font-semibold tabular-nums transition-colors active:bg-line"
            >
              {k === 'back' ? <Delete size={24} className="text-ink-2" /> : k}
            </button>
          ) : (
            <span key="gap" />
          ),
        )}
      </div>
    </div>
  )
}

/** Asks for the PIN before something protected (ui/pin.ts > guarded) */
export default function PinPad() {
  const ask = usePin((s) => s.ask)
  const digits = usePin((s) => s.saved?.digits ?? 4)
  const [wrong, setWrong] = useState(0)
  const close = () => {
    setWrong(0)
    usePin.setState({ ask: null })
  }
  useEffect(() => {
    if (!ask) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setWrong(0)
      usePin.setState({ ask: null })
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [ask])
  if (!ask) return null
  return createPortal(
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/45 p-4" onClick={close}>
      <div id="pin-pad" role="dialog" aria-label={t('Enter the PIN')} onClick={(e) => e.stopPropagation()} className="pop-in glass relative grid justify-items-center gap-5 rounded-3xl px-8 pb-8 pt-7">
        <button type="button" onClick={close} className="absolute right-3 top-3 grid size-11 touch-manipulation place-items-center rounded-full text-ink-3 hover:text-ink" title={t('Close')} aria-label={t('Close')}>
          <X size={19} />
        </button>
        <span className="grid size-12 place-items-center rounded-full bg-surface-2 text-ink-2">
          <Lock size={21} />
        </span>
        <p className="-mt-1 text-[16px] font-semibold" role="status">
          {wrong ? t('Wrong PIN, try again') : t('Enter the PIN')}
        </p>
        <PinKeys
          digits={digits}
          wrong={wrong > 0}
          onDone={(pin) => {
            if (!usePin.getState().check(pin)) {
              thud()
              return setWrong(wrong + 1)
            }
            close()
            ask.run()
          }}
        />
      </div>
    </div>,
    document.body,
  )
}
