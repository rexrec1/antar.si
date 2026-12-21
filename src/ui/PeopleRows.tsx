import { currentLang, t } from '@/i18n'
import { PersonAvatar } from './PersonAvatar'
import { useWhereabouts } from './useHousehold'

/** "since 14:20", with the day when it was not today; nothing without a time */
export function sinceText(iso: string | undefined) {
  const at = iso ? new Date(iso) : null
  if (!at || Number.isNaN(at.getTime())) return ''
  const today = at.toDateString() === new Date().toDateString()
  return t('since {time}', { time: at.toLocaleString(currentLang(), today ? { timeStyle: 'short' } : { weekday: 'short', hour: 'numeric', minute: '2-digit' }) })
}

/** Everyone Home Assistant follows: photo, name, where they are and since when (the Dashboard's People card) */
export default function PeopleRows() {
  const people = useWhereabouts(true)
  return people.map((w, i) => (
    <div key={w.person.id} className="flex min-h-12 items-center gap-3 rounded-xl px-1.5 py-1.5" data-who={w.person.entity}>
      <PersonAvatar name={w.person.name} photo={w.photo} index={i} away={w.away} dot className="size-10 text-[13px]" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium text-ink">{w.person.name}</p>
        <p className="truncate text-[11.5px] text-ink-3">{[w.label || t('Not known'), w.label && sinceText(w.entity?.last_changed)].filter(Boolean).join(' · ')}</p>
      </div>
    </div>
  ))
}
