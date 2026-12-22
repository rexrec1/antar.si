import { clockParts } from './useClock'

/** A large clock: the time, and a small "AM" or "PM" where the language has them */
export function ClockText({ now }: { now: Date }) {
  const { time, half, first } = clockParts(now)
  const small = half && <span className="text-[0.32em] font-semibold tracking-normal opacity-60">{half}</span>
  return (
    <span className="inline-flex items-baseline gap-[0.12em] whitespace-nowrap">
      {first && small}
      {time}
      {!first && small}
    </span>
  )
}
