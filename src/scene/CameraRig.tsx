import { useThree } from '@react-three/fiber'
import type CameraControlsImpl from 'camera-controls'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { activeHomeId, activeLevel, FLOOR_H, useLayout } from '@/model/layoutStore'
import { dropFloors } from '@/model/apartment'
import { isOutdoor } from '@/model/geometry'
import { useLog } from '@/ui/logState'
import { isWide, usePanel } from '@/ui/panelState'
import { cameraApi, homeFlight, registerControls, useView } from './camera'

function apply() {
  const s = useLayout.getState()
  const level = activeLevel(s)
  // During a flight between homes the flight drives the camera (the framing request after the home switch must not break it)
  if (!level || homeFlight.active) return
  const { focus } = useView.getState()
  if (focus.kind === 'room') {
    const room = level.rooms.find((r) => r.id === focus.id)
    // A room on a flat's street is framed down there (model/apartment.ts)
    if (room) return cameraApi.frame([room], 0.6, -dropFloors(s.layout, level, room) * FLOOR_H)
  }
  if (focus.kind === 'house' && focus.sky) return cameraApi.sky(level.rooms)
  // The heat map is about the rooms of the open floor: they alone fill the picture
  const indoor = useView.getState().heat ? level.rooms.filter((r) => !isOutdoor(r)) : []
  cameraApi.frame(indoor.length ? indoor : level.rooms, 0.4, 0, true)
}

/** Applies framing requests (home, room, plan view); fits the home on first load and when the window changes. */
export function CameraRig() {
  const controls = useThree((s) => s.controls) as unknown as CameraControlsImpl | null
  const nonce = useView((s) => s.nonce)
  const plan = useView((s) => s.plan)
  const levelId = useLayout((s) => s.levelId)
  const hasLayout = useLayout((s) => Boolean(s.layout))
  // In edit mode the build bar at the bottom grows, so the framing is recomputed.
  const mode = useLayout((s) => s.mode)
  // The framing is refreshed when the plan becomes empty and when the first room is drawn (empty ground from afar, first room up close).
  const empty = useLayout((s) => (activeLevel(s)?.rooms.length ?? 0) === 0)

  useEffect(() => {
    registerControls(controls)
    return () => registerControls(null)
  }, [controls])

  // Another floor of the same home was opened (the scene moved to put it at height 0): the camera goes along, then flies on
  const homeId = useLayout((s) => activeHomeId(s))
  const elevation = useLayout((s) => activeLevel(s)?.elevation ?? 0)
  const at = useRef({ homeId, elevation })
  useLayoutEffect(() => {
    const was = at.current
    at.current = { homeId, elevation }
    if (was.homeId === homeId) cameraApi.follow((was.elevation - elevation) * FLOOR_H)
  }, [homeId, elevation])

  useEffect(() => {
    if (controls) apply()
  }, [controls, nonce, plan, levelId, hasLayout, mode, empty])

  // The heat map or the house log comes or goes: the whole home is framed anew, a room stays where it is and only makes way for the key of the map
  const heat = useView((s) => s.heat !== null)
  const log = useLog((s) => s.open)
  const above = `${heat} ${log}`
  const wasAbove = useRef(above)
  useEffect(() => {
    if (wasAbove.current === above) return
    wasAbove.current = above
    if (useView.getState().focus.kind === 'house') apply()
    else cameraApi.reoffset()
  }, [above])

  // When the right panel opens, closes or changes width the scene center shifts (the framing stays)
  useEffect(
    () =>
      usePanel.subscribe((p, q) => {
        if (p.open !== q.open || p.width !== q.width || p.sheet !== q.sheet || p.full !== q.full) cameraApi.reoffset()
      }),
    [],
  )

  // On a narrow screen the whole card of what is selected opens over the scene in edit mode: the scene makes room above it
  const card = useLayout((s) => s.mode === 'edit' && s.selection !== null)
  useEffect(() => {
    if (!isWide() && usePanel.getState().full) cameraApi.reoffset()
  }, [card])

  useEffect(() => {
    let t: ReturnType<typeof setTimeout>
    const onResize = () => {
      clearTimeout(t)
      t = setTimeout(apply, 200)
    }
    window.addEventListener('resize', onResize)
    return () => {
      clearTimeout(t)
      window.removeEventListener('resize', onResize)
    }
  }, [])

  return null
}
