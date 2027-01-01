import { Box, Check, DoorOpen, Download, Ellipsis, Eraser, Map as MapIcon, MousePointer2, Redo2, SquareDashed, SquareDashedMousePointer, Undo2, Upload, WandSparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useHa } from '@/ha/store'
import { connectRooms } from '@/model/doors'
import { importPlanFile, PlanFileError } from '@/ha/planSync'
import { activeLevel, exportLayout, useLayout } from '@/model/layoutStore'
import { useView } from '@/scene/camera'
import { kick } from '@/scene/frame'
import { t, tn } from '@/i18n'
import { regenerateFromHa } from './regenerate'
import { covered } from './panelState'
import ResetDialog from './ResetDialog'
import { useWide } from './useWide'

interface Tool {
  key: string
  Icon: typeof Box
  /** In the list of a narrow screen */
  label: string
  title: string
  run: () => void
  on?: boolean
  off?: boolean
  look?: string
  /** The list stays open after it */
  stay?: boolean
}

export default function EditToolbar() {
  const tool = useLayout((s) => s.tool)
  const setTool = useLayout((s) => s.setTool)
  const canUndo = useLayout((s) => s.past.length > 0)
  const canRedo = useLayout((s) => s.future.length > 0)
  const undo = useLayout((s) => s.undo)
  const redo = useLayout((s) => s.redo)
  const [armed, setArmed] = useState(false)
  const [reset, setReset] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const notice = (text: string) => useHa.setState({ notice: text })

  useEffect(() => {
    if (!armed) return
    const timer = setTimeout(() => setArmed(false), 3500)
    return () => clearTimeout(timer)
  }, [armed])

  const wide = useWide()
  const plan = useView((s) => s.plan)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  // What of the scene it covers (ui/panelState.ts > covered)
  const pill = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = pill.current
    if (!el) return
    const watch = new ResizeObserver(() => {
      const r = el.getBoundingClientRect()
      covered.tools = { right: r.right, bottom: r.bottom }
      kick()
    })
    watch.observe(el)
    return () => {
      watch.disconnect()
      covered.tools = { right: 0, bottom: 0 }
    }
  }, [wide])
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    window.addEventListener('pointerdown', away, true)
    return () => window.removeEventListener('pointerdown', away, true)
  }, [open])

  const completeDoors = () => {
    const level = activeLevel(useLayout.getState())
    const doors = level ? connectRooms(level) : []
    if (!doors.length) return notice(t('Every room can already be reached through a door.'))
    useLayout.getState().addItems(doors)
    notice(tn(doors.length, '{count} inner door added. ⌘Z undoes it.', '{count} inner doors added. ⌘Z undoes it.'))
  }
  const rebuild = () => {
    if (!armed) return setArmed(true)
    setArmed(false)
    setOpen(false)
    regenerateFromHa()
    notice(t('Plan rebuilt from the Home Assistant areas. ⌘Z undoes it.'))
  }
  const draw: Tool[] = [
    { key: 'select', Icon: MousePointer2, label: t('Select and move'), title: t('Select and move (drag)'), on: tool === 'select', run: () => setTool('select') },
    { key: 'room', Icon: SquareDashed, label: t('Draw a free room'), title: t('Draw a free room: drag on the ground'), on: tool === 'room', run: () => setTool(tool === 'room' ? 'select' : 'room') },
    { key: 'area', Icon: SquareDashedMousePointer, label: t('Select an area'), title: t('Select an area: frame it on the ground, delete everything inside at once'), on: tool === 'area', run: () => setTool(tool === 'area' ? 'select' : 'area') },
    { key: 'doors', Icon: DoorOpen, label: t('Complete the inner doors'), title: t('Complete the inner doors: every room becomes reachable through a door'), run: completeDoors },
  ]
  const steps: Tool[] = [
    { key: 'undo', Icon: Undo2, label: t('Undo'), title: t('Undo (⌘Z)'), off: !canUndo, run: undo },
    { key: 'redo', Icon: Redo2, label: t('Redo'), title: t('Redo (⇧⌘Z)'), off: !canRedo, run: redo },
  ]
  const whole: Tool[] = [
    { key: 'rebuild', Icon: WandSparkles, label: armed ? t('Are you sure? Click again') : t('Rebuild from Home Assistant'), title: armed ? t('Are you sure? Click again') : t('Rebuild from Home Assistant'), look: armed ? 'bg-warn-50 text-warn' : '', run: rebuild, stay: true },
    { key: 'reset', Icon: Eraser, label: t('Start from scratch'), title: t('Start from scratch: clear the plan, draw the home again'), look: 'hover:!text-miss', run: () => setReset(true) },
    { key: 'export', Icon: Download, label: t('Export the plan'), title: t('Export the plan (JSON)'), run: exportLayout },
    { key: 'import', Icon: Upload, label: t('Import a plan'), title: t('Import a plan (JSON)'), run: () => file.current?.click() },
  ]
  const button = (x: Tool, size = 'size-10 rounded-xl') => (
    <button
      key={x.key}
      type="button"
      data-edit-tool={x.key}
      className={`grid ${size} touch-manipulation place-items-center transition-colors disabled:opacity-35 ${x.on ? 'bg-brand text-on-brand' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'} ${x.look ?? ''}`}
      onClick={x.run}
      disabled={x.off}
      title={x.title}
      aria-label={x.title}
      aria-pressed={x.on}
    >
      <x.Icon size={18} />
    </button>
  )
  const row = (x: Tool) => (
    <button
      key={x.key}
      type="button"
      data-edit-tool={x.key}
      aria-pressed={x.on}
      className={`flex min-h-11 w-full touch-manipulation items-center gap-3 rounded-xl px-2.5 text-left text-[13.5px] font-medium text-ink active:bg-surface-2 ${x.look ?? ''}`}
      onClick={() => {
        x.run()
        if (!x.stay) setOpen(false)
      }}
    >
      <x.Icon size={18} className={x.on ? 'text-brand' : 'text-ink-2'} />
      <span className="flex-1">{x.label}</span>
      {x.on && <Check size={17} className="text-brand" />}
    </button>
  )
  // What to do with the tool that is on
  const hint = {
    select: '',
    room: t('Drag on the ground to draw a room; the edges snap to neighboring rooms'),
    part: t('Start at an edge of the selected room and drag on the ground: a part is added to the room (L, T, U)'),
    area: t('Drag on the ground to frame an area: the rooms and items inside are selected'),
  }[tool]
  const Active = tool === 'select' ? Ellipsis : tool === 'area' ? SquareDashedMousePointer : SquareDashed

  return (
    <div ref={box} className="makes-way pointer-events-auto absolute left-3 top-3 z-30 wide:left-4 wide:top-4">
      {wide ? (
        // Two columns on short screens (laptops, 600-800 px high) so it does not end up behind the build bar at the bottom
        <div ref={pill} className="glass flex flex-col gap-1 rounded-2xl p-1.5 [@media(max-height:820px)]:grid [@media(max-height:820px)]:grid-cols-2">
          {draw.map((x) => button(x))}
          <div className="mx-2 my-0.5 h-px bg-line [@media(max-height:820px)]:hidden" />
          {steps.map((x) => button(x))}
          <div className="mx-2 my-0.5 h-px bg-line [@media(max-height:820px)]:hidden" />
          {whole.map((x) => button(x))}
        </div>
      ) : (
        // A narrow screen keeps what is needed all the time; the rest is a list with names, since a finger sees no tooltips
        <div className="flex items-start gap-2">
          <div ref={pill} className="glass flex flex-col gap-0.5 rounded-full p-1 flat:flex-row">
            {steps.map((x) => button(x, 'size-11 rounded-full'))}
            {button({ key: 'plan', Icon: plan ? Box : MapIcon, label: '', title: plan ? t('3D view') : t("Plan view (bird's-eye)"), on: plan, run: () => useView.getState().setPlan(!plan) }, 'size-11 rounded-full')}
            {button({ key: 'tools', Icon: Active, label: '', title: t('Tools'), on: tool !== 'select' || open, run: () => (tool === 'select' ? setOpen(!open) : setTool('select')) }, 'size-11 rounded-full')}
          </div>
          {open && (
            <div data-edit-tools className="pop-in glass grid max-h-[calc(100dvh-9rem)] w-64 overflow-y-auto overscroll-contain rounded-3xl p-2">
              {draw.map(row)}
              <div className="mx-2 my-1 h-px bg-line" />
              {whole.map(row)}
            </div>
          )}
          {hint && (
            <p data-tool-hint className="pop-in glass max-w-[min(340px,calc(100vw-90px))] rounded-2xl px-3.5 py-2.5 text-[12.5px] font-medium text-ink-2">
              {hint}
            </p>
          )}
        </div>
      )}
      <input
        ref={file}
        id="layout-import"
        type="file"
        accept="application/json"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          try {
            await importPlanFile(f)
            useView.getState().request({ kind: 'house' })
            notice(t('Plan imported.'))
          } catch (err) {
            // Only our own messages reach the user; anything else is a bug, logged for the console
            if (!(err instanceof PlanFileError)) console.error('Plan import failed', err)
            notice(err instanceof PlanFileError ? err.message : t('Could not read the file.'))
          }
        }}
      />
      {reset && <ResetDialog onClose={() => setReset(false)} />}
      {wide && hint && (
        <div className="pop-in glass absolute left-[60px] top-0 whitespace-nowrap rounded-xl px-3 py-2 text-[12px] font-medium text-ink-2 [@media(max-height:820px)]:left-[108px]">
          {hint}
          <span className="ml-2 text-ink-3">{t('Esc: cancel')}</span>
        </div>
      )}
    </div>
  )
}
