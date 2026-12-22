import { Expand } from 'lucide-react'
import { canToggle, toggle } from '@/ha/actions'
import { domainOf, isActive, isUnavailable, num, supportsBrightness } from '@/ha/derive'
import { needsHold } from '@/ha/guard'
import type { Entities } from '@/ha/types'
import { t } from '@/i18n'
import { bindingsOf } from '@/model/bindings'
import { cameraIdOf, opensCamera } from '@/model/cameras'
import type { Item, Room } from '@/model/types'
import { itemName } from './Bindings'
import { useCameras } from './cameraState'
import { tick } from './haptics'
import { KIND_ICON } from './kindIcons'
import { nameIn } from './shortName'
import { tileState } from './tileState'
import { onTint, tintIn } from './tints'

/*
 * A device as a tile: the round icon turns it on and off (a camera opens its live picture), the rest of the tile opens its
 * card. A lit tile carries the color of what the device does; a lamp's tile is filled as far as it is bright. Devices a
 * stray touch must not switch (ha/guard.ts) open their card from the icon too.
 */

export function DeviceTile({ item, room, entities, onOpen }: { item: Item; room: Room; entities: Entities; onOpen: () => void }) {
  const all = bindingsOf(item).flatMap((id) => entities[id] ?? [])
  const main = all[0]
  if (!main) return null
  // What the icon switches: the main device, else the first extra that can be switched (a plug on a fridge)
  const target = canToggle(main) ? main : (all.find((e) => canToggle(e)) ?? null)
  const lead = target ?? main
  const live = opensCamera(item)
  const on = !live && isActive(lead) && !isUnavailable(lead)
  const Icon = KIND_ICON[item.kind]
  const name = nameIn(itemName(item, item.entityId ? entities[item.entityId] : undefined), room)
  const fill = on && domainOf(lead.entity_id) === 'light' && supportsBrightness(lead) ? (num(lead.attributes.brightness) ?? 255) / 2.55 : 100
  const press = () => {
    tick()
    if (live) return useCameras.getState().show(cameraIdOf(item) ?? item.id)
    if (!target || needsHold(target, item.kind)) return onOpen()
    void toggle(target)
  }
  const tint = live ? 'var(--brand)' : tintIn(item, lead)
  return (
    <div
      data-device-tile={item.id}
      data-on={on || undefined}
      className="relative isolate flex min-h-[68px] min-w-0 items-center gap-2.5 overflow-hidden rounded-[20px] bg-surface-2 p-2"
      style={{ '--tint': tint } as React.CSSProperties}
    >
      {on && <span className="absolute inset-y-0 left-0 -z-10 bg-(--tint)/18 transition-[width] duration-300" style={{ width: `${fill}%` }} />}
      <button
        type="button"
        onClick={press}
        aria-pressed={target && !live ? on : undefined}
        aria-label={live ? t('Live picture') : target ? t('Turn on or off') : t('Details')}
        title={live ? t('Live picture') : target ? t('Turn on or off') : t('Details')}
        className={`grid size-11 shrink-0 touch-manipulation place-items-center rounded-full transition-[background-color,color,scale] active:scale-90 ${on || live ? 'bg-(--tint) text-(--tint-ink)' : 'bg-surface text-ink-2 hover:text-ink'}`}
        style={{ '--tint-ink': onTint(tint) } as React.CSSProperties}
      >
        {live ? <Expand size={19} /> : <Icon size={20} strokeWidth={2.1} />}
      </button>
      <button type="button" onClick={live ? press : onOpen} className="grid min-w-0 flex-1 touch-manipulation gap-px self-stretch content-center text-left leading-tight">
        <span className="line-clamp-2 text-[13px] font-semibold">{name}</span>
        <span className={`truncate text-[12px] ${isUnavailable(main) ? 'text-miss' : 'text-ink-2'}`}>{live ? t('Live') : tileState(item, lead === main || !isActive(lead) ? main : lead)}</span>
      </button>
    </div>
  )
}
