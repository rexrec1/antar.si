import { useView } from './camera'
import { isWeak, useAuto } from './quality'

/** Whether this device draws slowly at the quality in use (scene/quality.ts) */
export function useWeak() {
  const quality = useView((s) => s.quality)
  return useAuto((s) => isWeak(quality, s.step))
}
