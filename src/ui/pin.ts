import { create } from 'zustand'

/*
 * PIN of this device: a tablet on the wall is touched by guests and children. With a PIN, editing the plan, the settings,
 * the connection and the homes ask for it; devices stay usable by everyone. It is a child lock of this browser, not the
 * security of the home: Home Assistant's own users and codes are (the settings say so). Once entered, it is not asked
 * again until the tablet has been left alone for a while (ui/idle.ts > lock).
 */

const KEY = 'homescape-pin'
interface Saved {
  salt: string
  hash: string
  digits: number
}

/** A slow hash without the browser's crypto (missing on plain http): the PIN itself is never stored */
export function hashPin(pin: string, salt: string) {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  const text = `${salt}|${pin}|`
  for (let round = 0; round < 4000; round++) {
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i) + round
      a = Math.imul(a ^ c, 2654435761)
      b = Math.imul(b ^ c, 1597334677)
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  }
  return (b >>> 0).toString(16).padStart(8, '0') + (a >>> 0).toString(16).padStart(8, '0')
}

function read(): Saved | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null
    return v && typeof v.salt === 'string' && typeof v.hash === 'string' && typeof v.digits === 'number' ? (v as Saved) : null
  } catch {
    return null
  }
}

interface PinState {
  saved: Saved | null
  /** Entered since the tablet was last left alone */
  open: boolean
  /** Waiting for the PIN: what runs once it is right */
  ask: { run: () => void } | null
  check: (pin: string) => boolean
  setPin: (pin: string | null) => void
  lock: () => void
}
export const usePin = create<PinState>()((set, get) => ({
  saved: read(),
  open: false,
  ask: null,
  check: (pin) => {
    const { saved } = get()
    const right = !saved || hashPin(pin, saved.salt) === saved.hash
    if (right) set({ open: true })
    return right
  },
  setPin: (pin) => {
    const salt = Array.from({ length: 12 }, () => Math.floor(Math.random() * 36).toString(36)).join('')
    const saved = pin ? { salt, hash: hashPin(pin, salt), digits: pin.length } : null
    try {
      if (saved) localStorage.setItem(KEY, JSON.stringify(saved))
      else localStorage.removeItem(KEY)
    } catch {
      /* storage unavailable: valid for this session only */
    }
    set({ saved, open: true })
  },
  lock: () => set({ open: false, ask: null }),
}))

/** Runs something that changes the plan or the settings: at once, or after the PIN when this device has one */
export function guarded(run: () => void) {
  const { saved, open } = usePin.getState()
  if (saved && !open) usePin.setState({ ask: { run } })
  else run()
}
