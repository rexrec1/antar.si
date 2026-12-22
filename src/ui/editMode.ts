import { useLayout } from '@/model/layoutStore'
import { guarded } from './pin'

/** Opens edit mode; a device with a PIN asks for it first (ui/pin.ts) */
export function enterEdit(then?: () => void) {
  guarded(() => {
    useLayout.getState().setMode('edit')
    then?.()
  })
}
