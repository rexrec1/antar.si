import { ChevronUp, Copy, Trash2, X } from 'lucide-react'
import { createElement, useEffect, useState } from 'react'
import { useHa } from '@/ha/store'
import { t, tn } from '@/i18n'
import { roomArea, roomOf } from '@/model/geometry'
import { activeLevel, useLayout } from '@/model/layoutStore'
import type { Item, Room } from '@/model/types'
import { CATALOG } from '@/model/catalog'
import { formatArea, formatSize, useUnits } from '@/model/units'
import { itemName } from './Bindings'
import { panel } from './cardStyles'
import { KIND_ICON } from './kindIcons'
import { NudgePad } from './NudgePad'
import { usePanel } from './panelState'
import { removeRoom, roomContentsCount } from './removal'

/*
 * What is selected in edit mode on a phone or an upright tablet: a low card with what one does most, so that the home stays in
 * sight (the whole card took most of the picture). "More" opens that one (ui/Inspector.tsx), its chevron comes back here.
 */

const action = 'grid size-11 shrink-0 touch-manipulation place-items-center rounded-xl bg-surface-2 text-ink-2 active:bg-line active:text-ink'

function Peek({ title, line, Icon, children }: { title: string; line: string; Icon?: React.ComponentType<{ size?: number; strokeWidth?: number }>; children: React.ReactNode }) {
  return (
    <div data-edit-peek className={`${panel} gap-2 p-2.5`}>
      <div className="flex items-center gap-2.5">
        {Icon && <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-2 text-ink-2">{createElement(Icon, { size: 19, strokeWidth: 2.1 })}</span>}
        <div className="min-w-0 flex-1 pl-0.5 leading-snug">
          <h2 className="truncate text-[15.5px] font-semibold tracking-[-0.01em]">{title}</h2>
          <p className="truncate text-[12px] text-ink-2">{line}</p>
        </div>
        <button
          type="button"
          id="edit-more"
          onClick={() => usePanel.getState().setFull(true)}
          className="flex h-11 shrink-0 touch-manipulation items-center gap-1.5 rounded-full bg-surface-2 pl-3.5 pr-3 text-[13px] font-semibold text-ink-2 active:bg-line active:text-ink"
        >
          {t('More')}
          <ChevronUp size={16} />
        </button>
        <button type="button" id="edit-done" onClick={() => useLayout.getState().select(null)} className={`${action} !rounded-full`} title={t('Close')} aria-label={t('Close')}>
          <X size={18} />
        </button>
      </div>
      <div className="flex gap-2">{children}</div>
    </div>
  )
}

export function ItemPeek({ item }: { item: Item }) {
  const entity = useHa((s) => (item.entityId ? s.entities[item.entityId] : undefined))
  const room = useLayout((s) => roomOf(activeLevel(s)?.rooms ?? [], item)?.name)
  const { duplicateItem, deleteItem } = useLayout.getState()
  const name = itemName(item, entity)
  const kind = CATALOG[item.kind].label
  return (
    <Peek title={name} line={[name === kind ? null : kind, room].filter(Boolean).join(' · ') || t('Edit')} Icon={KIND_ICON[item.kind]}>
      <NudgePad />
      <button type="button" data-peek="duplicate" className={action} title={t('Duplicate')} aria-label={t('Duplicate')} onClick={() => duplicateItem(item.id)}>
        <Copy size={18} />
      </button>
      <button type="button" data-peek="delete" className={`${action} !text-miss`} title={t('Delete')} aria-label={t('Delete')} onClick={() => deleteItem(item.id)}>
        <Trash2 size={18} />
      </button>
    </Peek>
  )
}

/** A room goes with everything in it: the first press says so, the second one within 4 s deletes it */
export function RoomPeek({ room }: { room: Room }) {
  const units = useUnits()
  const [armed, setArmed] = useState(false)
  const n = useLayout((s) => (s.layout ? roomContentsCount(room.id) : 0))
  useEffect(() => {
    if (!armed) return
    const timer = setTimeout(() => setArmed(false), 4000)
    return () => clearTimeout(timer)
  }, [armed])
  return (
    <Peek title={room.name} line={room.parts?.length ? formatArea(roomArea(room), units, 1) : formatSize(room.w, room.d, units, 2, 2)}>
      {!armed && <NudgePad />}
      <button
        type="button"
        data-peek="delete"
        title={t('Delete the room with everything in it')}
        aria-label={t('Delete the room with everything in it')}
        className={armed ? 'flex h-11 min-w-0 flex-1 touch-manipulation items-center justify-center gap-2 rounded-xl bg-miss px-3 text-[13px] font-semibold text-on-tint' : `${action} !text-miss`}
        onClick={() => (armed ? removeRoom(room.id) : setArmed(true))}
      >
        <Trash2 size={18} className="shrink-0" />
        {armed && <span className="truncate">{n ? tn(n, 'Delete it with {count} item?', 'Delete it with {count} items?') : t('Delete it?')}</span>}
      </button>
    </Peek>
  )
}
