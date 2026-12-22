import { currentLang, t } from '@/i18n'
import { homeSource } from './store'

/*
 * Assist: a question or a command in plain words, answered by Home Assistant's own assistant (Settings > Voice assistants
 * there says which devices it may switch). It runs only when the user sends something.
 */

interface Answer {
  response?: { response_type?: string; speech?: { plain?: { speech?: string } } }
}

/** The answer in words; an action without words says that it is done */
export async function askAssist(text: string): Promise<{ text: string; failed: boolean }> {
  try {
    const answer = await homeSource()?.message?.<Answer>({ type: 'conversation/process', text, language: currentLang() })
    if (!answer) return { text: t('Home Assistant did not answer.'), failed: true }
    const said = answer.response?.speech?.plain?.speech?.trim()
    return { text: said || t('Done'), failed: answer.response?.response_type === 'error' }
  } catch {
    return { text: t('Home Assistant did not answer.'), failed: true }
  }
}

/* ---------- speaking to it ---------- */

interface Recognition {
  lang: string
  interimResults: boolean
  onresult: ((e: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null
  onend: (() => void) | null
  onerror: ((e: { error: string }) => void) | null
  start(): void
  abort(): void
}
type Maker = new () => Recognition

/** Speech to text of the browser: Chrome has it, only on https or localhost; the app's own web views do not */
const maker = (): Maker | undefined => {
  if (typeof window === 'undefined' || !window.isSecureContext) return undefined
  const w = window as unknown as { SpeechRecognition?: Maker; webkitSpeechRecognition?: Maker }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}
export const canListen = () => Boolean(maker())

/** Listens once: `heard` gets the words while they come and at the end; returns a function that stops */
export function listen(heard: (text: string, done: boolean) => void, ended: () => void): () => void {
  const Make = maker()
  if (!Make) {
    ended()
    return () => {}
  }
  const r = new Make()
  r.lang = currentLang()
  r.interimResults = true
  r.onresult = (e) => {
    const all = Array.from(e.results)
    heard(
      all
        .map((x) => x[0].transcript)
        .join(' ')
        .trim(),
      all.every((x) => x.isFinal),
    )
  }
  r.onend = ended
  r.onerror = ended
  r.start()
  return () => r.abort()
}

/** Reads an answer aloud, for a question that was spoken */
export function say(text: string) {
  if (typeof speechSynthesis === 'undefined') return
  const u = new SpeechSynthesisUtterance(text)
  u.lang = currentLang()
  speechSynthesis.cancel()
  speechSynthesis.speak(u)
}
