import { useFrame } from '@react-three/fiber'
import { useEffect } from 'react'
import { useLayout } from '@/model/layoutStore'
import { useHeatKind, useHeatRooms } from '@/ui/useHeat'
import { useView } from './camera'
import { addWhole } from './cameraFeed'
import { kick, lessMotion } from './frame'
import { drawHeat } from './heatPicture'
import { hsHeat } from './roomLights'

/** How long the colors take to come and to go (s) */
const IN = 0.5
const OUT = 0.35

/** What the map shows right now (test hook `heat`) */
export const heatDebug: { kind: string | null; rooms: Record<string, { value: number | null; color: string }> } = { kind: null, rooms: {} }

/** Shows the rooms of the open floor in the colors of the heat map (the shader part is in roomLights.ts) */
export function HeatLayer() {
  const kind = useHeatKind()
  const { rooms } = useHeatRooms(kind)
  const edit = useLayout((s) => s.mode === 'edit')
  useEffect(() => {
    if (edit) useView.getState().setHeat(null)
  }, [edit])
  useEffect(() => {
    heatDebug.kind = kind
    heatDebug.rooms = Object.fromEntries(rooms.map((r) => [r.room.id, { value: r.value, color: r.color }]))
    // Switched off, the last colors stay while they fade
    if (kind) drawHeat(rooms)
    kick()
  }, [kind, rooms])
  // A camera sees the home as it is
  useEffect(
    () =>
      addWhole(() => {
        const was = hsHeat.hsHeatOn.value
        hsHeat.hsHeatOn.value = 0
        return () => {
          hsHeat.hsHeatOn.value = was
        }
      }),
    [],
  )
  useEffect(
    () => () => {
      hsHeat.hsHeatOn.value = 0
    },
    [],
  )
  useFrame((state, delta) => {
    const on = hsHeat.hsHeatOn
    const goal = kind ? 1 : 0
    if (on.value === goal) return
    const dt = Math.min(delta, 0.1)
    on.value = lessMotion() ? goal : goal ? Math.min(1, on.value + dt / IN) : Math.max(0, on.value - dt / OUT)
    state.invalidate()
  })
  return null
}
