/** vite.config.ts > define: target of the development proxy (HA_URL). Empty: no proxy. */
declare const __HA_PROXY_TARGET__: string

interface Window {
  /** Test and screenshot hook (tools/shot.mjs). Not used by the UI code. */
  __homescape?: {
    select: (sel: { type: 'room' | 'item'; id: string } | { type: 'wall'; id: string; wall: string } | null) => void
    setMode: (mode: 'view' | 'edit') => void
    setTheme: (theme: 'auto' | 'day' | 'night') => void
    focusRoom: (roomId: string) => void
    planView: (on: boolean) => void
    getState: () => unknown
    camera: () => { target: number[]; at: number[]; azimuth: number; polar: number; distance: number } | null
    floorPlan: () => unknown
    project: (x: number, y: number, z: number) => { x: number; y: number } | null
    /** Pans the camera (x right, z forward; on the ground plane) */
    cameraPan: (x: number, z: number) => void
    /** Usual framing of rooms: target, camera position (before the focal shift), focal shift */
    framePose: (rooms: import('@/model/types').Room[], pad?: number, y?: number, home?: boolean) => { target: [number, number, number]; position: [number, number, number]; focal: [number, number, number] }
    placement: () => unknown
    perf: () => Promise<Record<string, number>>
    samples: (agent?: string, touch?: number) => Promise<{ own: boolean; width: number; height: number; samples: number; depth: number; made: number; off: number }>
    setEntity: (e: { entity_id: string; state: string; attributes: Record<string, unknown>; last_changed?: string }) => boolean
    /** The room's walls (model/walls.ts): key (neighbor room id or side), length, state, whether its run is drawn half, and the items that go when it is left out */
    walls: (roomId: string) => Promise<{ key: string; neighbor: string | null; side: string; length: number; state: 'wall' | 'half' | 'open'; open: boolean; half: boolean; items: string[]; at: { x: number; z: number } | null }[]>
    localDevices: () => Record<string, true>
    roomLights: () => Promise<{ pos: number[]; range: number; type: number; color: string; rects: { x: number; z: number; w: number; d: number }[] }[]>
    /** Sun and ambient light (scene/Scene.tsx > Lights): direction to the sun, colors, intensities, how dark it is, walk and indoor mix */
    lighting: () => Promise<typeof import('@/scene/sun').lightDebug>
    /** The light that follows the sun (ui/useSunlight.ts); on: as everybody sees it, false: plain day and night, what automated browsers see */
    sunlight: (on?: boolean) => Promise<{ pos: { azimuth: number; elevation: number } | null; part: string }>
    /** Plan of the people at home (mode, count, rooms with motion, spots) and their current positions (scene/People.tsx) */
    people: () => Promise<unknown>
    /** The name tags on the screen (x, y in the middle of the lower edge, in shares of the screen's height) */
    nameTags: () => Promise<{ x: number; y: number; w: number; h: number }[]>
    /** Street life (scene/streetPlan.ts > streetDebug): cars, walkers, dog, kids; force('car' | 'walker' | 'dog' | 'kids' | 'leave') */
    street: () => Promise<unknown>
    /** Roof state (scene/roof.ts > roofView): whether the active floor's roof is down, roof visibility per floor */
    roof: () => Promise<{ covered: boolean; lid: number; alpha: Record<string, number> }>
    /** Windows and glass doors with the light behind them (scene/LitWindows.tsx): item id, floor id, 0 dark to 1 */
    windows: () => Promise<{ id: string; level: string; light: number }[]>
    /** Weather in the scene (scene/weatherState.ts): sky, preview or not, visible precipitation, wind, lightning count; values applied to the light */
    weather: () => Promise<{ sky: string; preview: boolean; rain: number; snow: number; hail: number; wind: number; windVec: [number, number]; flashes: number; drawn: boolean; light: { cloud: number; fog: number; flash: number; snow: number; wet: number } }>
    /** Weather preview (ha/weather.ts): 'rain', 'snow', 'storm'... or null (from Home Assistant) */
    /** settled: as if it had been like that for a while (snow cover, puddles) */
    weatherPreview: (sky: string | null, settled?: boolean) => Promise<void>
    /** Doors opened by walkers (scene/doorTraffic.ts): door position keys "x,z" */
    doorTraffic: () => Promise<string[]>
    /** Test: turns the festive season on or off (scene/useFestive.ts); look: changes to Layout.look */
    /** The heat map: what it shows, each room's value and color, how far it has come on (0-1); kind: switches to it first, null: off */
    heat: (kind?: 'temperature' | 'humidity' | 'co2' | null) => Promise<{ kind: string | null; on: number; rooms: Record<string, { value: number | null; color: string }> }>
    /** The next waste collection and its bins; at: as if it were this moment (ms), null: the real time again */
    waste: (at?: number | null) => Promise<Record<string, unknown>>
    festive: (season?: boolean, look?: Record<string, unknown>) => Promise<{ season: boolean; show: object | null; strings: number; bulbs: number }>
    /** Test: fireworks for so many seconds (0 stops them); clock: seconds per frame and when their clock stops; returns what has been launched (scene/Fireworks.tsx) */
    fireworks: (seconds?: number | null, clock?: { step?: number | null; until?: number }) => Promise<{ on: boolean; t: number; bursts: number; year: string; brightest: number; up: { x: number; y: number }[] }>
    /** Test: as if midnight of New Year's Eve were so many seconds away (ui/yearEnd.ts) */
    midnightIn: (seconds: number) => void
    /** Test: the garden through the year (scene/useGarden.ts): a look (null: none, what automated browsers see), a date (ms) and a latitude to go by, {} as everybody sees it */
    garden: (to?: {
      phase?: import('@/model/seasons').Phase | null
      now?: number
      latitude?: number
    }) => Promise<{ phase: import('@/model/seasons').Phase | null; trees: number; litter: boolean; air: number }>
    /** Test: the house log (ui/logState.ts): opens, closes or plays it, or goes to a moment (hours of the day that is shown); returns the day, the moment, how many devices are known and what happened (newest first) */
    houseLog: (what?: 'open' | 'close' | 'play' | 'pause' | 'now' | number) => {
      open: boolean
      day: number
      at: number | null
      status: string
      filter: string
      playing: boolean
      speed: number
      devices: number
      entries: { key: string; at: number; until: number | null; kind: string; what: string; ids: string[]; state?: string; minor?: boolean; item?: string; level?: string; room?: string }[]
    }
    /** Source that imitates a live Home Assistant connection (dev/fakeLive.ts); received service calls in fakeLiveCalls(); demo() goes back */
    fakeLive: (areas?: { area_id: string; name: string; floor_id?: string }[]) => Promise<boolean>
    /** Home plan sync (ha/planSync.ts): status, this device's record, last seen Home Assistant version */
    sync: () => Promise<{ status: string; at: string | null; conflict: unknown; meta: { device: string; base: string | null; sig: string | null; editedAt: string | null }; remote: { updatedAt: string; device: string; homes: number } | null }>
    /** The plan in the fake live source's Home Assistant storage (a given value is stored as if another device wrote it) */
    fakeRemote: (value?: unknown, key?: string) => Promise<unknown>
    /** Settings of the fake live source: failing (reads and writes fail), user (Home Assistant user) */
    fakeUser: (patch: { failing?: boolean; user?: string }) => Promise<void>
    /** Plan backups in the fake live source */
    fakeBackups: () => Promise<unknown>
    fakeLiveCalls: () => Promise<{ domain: string; service: string; data: Record<string, unknown> }[]>
    /** Settings of the fake live source (dev/fakeLive.ts > fakeHome): entities, devices, areas, floors, camera streams, answers to commands. Returns the commands received */
    fakeHome: (patch?: Record<string, unknown>) => Promise<{ type: string; [key: string]: unknown }[]>
    /** A state change in the fake live home */
    fakeEntity: (e: { entity_id: string; state: string; attributes: Record<string, unknown>; last_changed?: string }) => Promise<void>
    /** An event for the app's subscriptions of that kind in the fake live home (a new message, a new forecast) */
    fakeEvent: (type: string, ev: unknown) => Promise<void>
    /** The connection of the fake live home drops or is back */
    fakeStatus: (status: 'lost' | 'ready' | 'denied') => Promise<void>
    updates: (way?: 'integration' | 'other' | null) => Promise<void> | void
    demo: () => Promise<void>
    /** As if nobody had touched the screen for so many minutes (ui/idle.ts) */
    idle: (minutes: number) => void
    /** The runs of the washing machine, dryer, dishwasher... by item id, as if this many more minutes had passed (ui/machines.ts) */
    machines: (minutes?: number) => Record<string, import('@/model/machines').Cycle>
    /** Who rang (ui/visitors.ts): what is kept of each, and which is open; older: as if all of them had come so much earlier (ms) */
    /** Who stands at the door after a ring (scene/Caller.tsx); leaves: nobody opened, they walk off */
    caller: (leaves?: boolean) => typeof import('@/scene/callerState').callerDebug
    visitors: (older?: number) => {
      open: { id: string; shot: number } | null
      list: (Omit<import('@/ui/visitors').Visit, 'thumb' | 'shots'> & { thumb: number; shots: { at: number; size: number; type: string }[] })[]
    }
    /** Ray in the scene: height, distance and item of the first visible hit (dev/sceneProbe.ts) */
    pick: (x: number, y: number, z: number, dx: number, dy: number, dz: number) => Promise<{ y: number; distance: number; itemId: string | null; color: string | null } | null>
    /** The renderer, camera and controls of the 3D scene (dev/sceneProbe.ts); only for looking at them */
    three: () => Promise<import('@react-three/fiber').RootState | null>
    /** How high the items of the open floor are drawn, and how high they may be (model/catalog.ts > reachOf) */
    reach: () => Promise<{ id: string; kind: string; height: number | null; reach: number }[]>
    /** The item's group in the scene: its id (changes when rebuilt), world height, visible or not, size and named parts */
    itemObject: (id: string) => Promise<{
      uuid: string
      y: number
      visible: boolean
      size: [number, number, number]
      /** Named parts (clock hands, voice assistant ring, phone body): rotation, visibility, opacity, model state */
      parts: Record<string, { rot: [number, number, number]; visible: boolean; opacity?: number; state?: string }>
    } | null>
    /** Open state of cabinets (scene/bins.ts): cabinet id -> open */
    bins: () => Promise<Record<string, boolean>>
    /** Flight between homes (scene/HomeFlight.tsx): stage, number of finished flights, measurements of the last one */
    homeFlight: () => Promise<{
      stage: 'idle' | 'out' | 'cruise' | 'in'
      runs: number
      last: null | { homeBefore: string; homeAfter: string; startD: number; peakD: number; endD: number; oldInView: boolean; newInView: boolean; switchMs: number; totalMs: number; dir: number }
    }>
    /** Pets and outdoor visitors (scene/petsDebug.ts): positions, tasks; test commands (forceVisitor, command, poke, setHour) */
    pets: () => Promise<unknown>
    robots: () => Promise<unknown>
    /** Sound (audio/engine.ts): state, playing loops, recent short sounds, output level; unlock; measure a sound offline; play a short sound */
    sound: () => Promise<unknown>
    soundUnlock: () => Promise<void>
    soundMeasure: (kind: 'voice' | 'shot', name: string, opt?: { p?: number; v?: string; seconds?: number }) => Promise<{ rms: number; peak: number; nan: boolean; dur: number }>
    /** Plays the night sounds (owl, distant dog) right away */
    soundNight: () => Promise<void>
    soundPlay: (name: string, at?: { x: number; y?: number; z: number } | null, opt?: { v?: string; gain?: number }) => Promise<boolean>
    /** State of an entity (demo or live) as the picture shows it; now: as it is, also while the house log looks back */
    entity: (id: string, now?: boolean) => unknown
    entityIds: () => string[]
    /** First-person walk: position, foot height and view (scene/FpsControls.tsx); teleport to move (tests) */
    fps: () => Promise<{ x: number; z: number; h: number; yaw: number; pitch: number }>
    fpsTeleport: (x: number, z: number, yaw?: number, pitch?: number) => Promise<void>
    /** Opens the sample home (src/demo/demoHomes.ts): sets it up as a new home if missing, otherwise switches to it; reset sets the plan up again. Returns the home's id. */
    loadDemo: (name: 'american', reset?: boolean) => string
    /** Test: Home Assistant service call on the demo source (applied locally); on a live connection it does not call and returns false */
    call: (domain: string, service: string, data: Record<string, unknown>) => Promise<boolean>
  }
}

/** The build without subtitles, DRM and alternate audio (ha/camera.ts loads it only when a camera needs it); the package has no types for it */
declare module 'hls.js/light' {
  export * from 'hls.js'
  export { default } from 'hls.js'
}
