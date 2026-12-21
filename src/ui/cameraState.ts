import { create } from 'zustand'

/*
 * Which camera is open (ui/CameraViewer.tsx): one large picture, a small floating one while the home is being used, or all
 * cameras side by side. No three import (this file is in the main bundle and scene/ItemNode.tsx opens cameras through it).
 */

export type CameraView = 'single' | 'grid' | 'mini'

interface CameraState {
  /** The open camera: an entity id, else the id of a camera item that has no entity yet; null in the grid */
  key: string | null
  view: CameraView | null
  /** Screen point the window opens from (the camera in the 3D home) */
  from: { x: number; y: number } | null
  /** Someone rang the doorbell and the window opened by itself: when, and whose doorbell */
  ring: { at: number; name: string; entityId: string } | null
  show: (key: string, from?: { x: number; y: number } | null) => void
  showAll: () => void
  setView: (view: CameraView) => void
  close: () => void
}

export const useCameras = create<CameraState>((set, get) => ({
  key: null,
  view: null,
  from: null,
  ring: null,
  show: (key, from = null) => set({ key, view: 'single', from, ring: null }),
  showAll: () => set({ view: 'grid', from: null, ring: null }),
  // The small window needs one camera
  setView: (view) => set(view === 'grid' || get().key ? { view } : {}),
  close: () => set({ key: null, view: null, from: null, ring: null }),
}))
