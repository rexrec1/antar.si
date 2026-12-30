import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { useHa } from '@/ha/store'
import { t } from '@/i18n'
import { useView } from './camera'
import { firstStep, frameWatch, isLite, useAuto } from './quality'

/** Automated browsers draw in software: they keep the picture for a device nobody knows, whatever their speed */
const TEST = typeof navigator !== 'undefined' && navigator.webdriver

/** Picks the first step from the graphics chip and follows the frame rate while the camera moves (scene/quality.ts) */
export function QualityWatch() {
  const quality = useView((s) => s.quality)
  const gl = useThree((s) => s.gl)
  useEffect(() => {
    if (TEST || useAuto.getState().step != null) return
    const ctx = gl.getContext()
    const info = ctx.getExtension('WEBGL_debug_renderer_info')
    useAuto.getState().setStep(firstStep(String(ctx.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : ctx.RENDERER))))
  }, [gl])
  const watch = useMemo(() => frameWatch(), [])
  const last = useRef({ at: 0, x: 0, z: 0 })
  useFrame(({ camera }) => {
    if (quality === 'lite' || TEST) return
    const now = performance.now()
    const l = last.current
    const moved = Math.abs(camera.position.x - l.x) + Math.abs(camera.position.z - l.z) > 1e-3
    const ms = now - l.at
    last.current = { at: now, x: camera.position.x, z: camera.position.z }
    if (!moved) return
    const step = useAuto.getState().step ?? 0
    const next = watch.push(ms, step, quality)
    if (next == null) return
    useAuto.getState().setStep(next)
    if (isLite(next)) useHa.setState({ notice: t('The picture was simplified because this device draws it slowly. You can change this in the settings.') })
  })
  return null
}
