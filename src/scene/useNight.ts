import { useHa } from '@/ha/store'
import { useLayout } from '@/model/layoutStore'
import { useSeason } from './useFestive'

/** Night mode: the user's choice; in "auto" it is night while sun.sun in HA is below the horizon. Fireworks need a dark sky. */
export function useNight() {
  const theme = useLayout((s) => s.theme)
  const sunDown = useHa((s) => s.entities['sun.sun']?.state === 'below_horizon')
  const show = useSeason((s) => s.show !== null)
  return show || theme === 'night' || (theme === 'auto' && sunDown)
}
