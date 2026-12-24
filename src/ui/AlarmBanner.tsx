import { Siren } from 'lucide-react'
import { useState } from 'react'
import { alarmAction } from '@/ha/actions'
import { friendlyName } from '@/ha/derive'
import { ofDomain } from '@/ha/states'
import { useHa } from '@/ha/store'
import { t } from '@/i18n'
import { guardedHold } from './pin'

/**
 * Alarm triggered: a red pulse on the screen edges and an "Alarm is sounding" strip at the top; "Disarm alarm" disarms it
 * (with a code field on a panel that asks for a code, after the PIN when the user wants it for doors and the alarm). It lies
 * over every open card, list and camera. In the scene every room flashes red (scene/AlarmFlash.tsx).
 */
export function AlarmBanner() {
  const alarm = useHa((s) => ofDomain(s.entities, 'alarm_control_panel').find((e) => e.state === 'triggered'))
  const [code, setCode] = useState('')
  if (!alarm) return null
  const needCode = Boolean(alarm.attributes.code_format)
  return (
    <>
      <div className="alarm-vignette pointer-events-none absolute inset-0 z-[74]" aria-hidden />
      <div className="pointer-events-none absolute inset-x-0 top-[132px] z-[75] flex justify-center px-4 wide:pr-(--panel)">
        <div role="alert" className="pointer-events-auto flex items-center gap-3 rounded-full bg-miss py-2 pl-5 pr-2 text-on-tint shadow-lg">
          <Siren size={20} className="animate-pulse" />
          <span className="text-[15px] font-semibold">{t('Alarm is sounding')}</span>
          <span className="hidden text-[13px] opacity-85 sm:inline">{friendlyName(alarm)}</span>
          {needCode && (
            <input
              type="password"
              autoComplete="off"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={t('Code')}
              inputMode={alarm.attributes.code_format === 'number' ? 'numeric' : 'text'}
              className="h-11 w-28 rounded-full bg-on-tint/15 px-4 text-[15px] text-on-tint placeholder:text-on-tint/70 outline-none"
            />
          )}
          <button
            type="button"
            onClick={() => {
              const disarm = () => void alarmAction(alarm, 'alarm_disarm', needCode ? code : undefined)
              if (needCode) disarm()
              else guardedHold(disarm)
              setCode('')
            }}
            className="h-11 touch-manipulation rounded-full bg-on-tint px-5 text-[14px] font-semibold text-miss hover:bg-on-tint/90"
          >
            {t('Disarm alarm')}
          </button>
        </div>
      </div>
    </>
  )
}
