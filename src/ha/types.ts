export interface HassEntity {
  entity_id: string
  state: string
  attributes: Record<string, unknown>
  last_changed?: string
  /** Also moves when only an attribute changed */
  last_updated?: string
  /** What brought it into its state; user_id: the person who did it, null for an automation or the device itself */
  context?: { user_id?: string | null }
}

export type Entities = Record<string, HassEntity>

export interface HaArea {
  area_id: string
  name: string
  icon?: string | null
  floor_id?: string | null
}

/** A floor of the house in Home Assistant (Settings > Areas); level 0 is the ground floor, many people leave it empty */
export interface HaFloor {
  floor_id: string
  name: string
  level?: number | null
}

export interface HaRegistry {
  areas: HaArea[]
  floors?: HaFloor[]
  /** Area of the entity: the entity's own area first, else its device's (a part of a device lies where the device is) */
  entityArea: Record<string, string | null>
  /** Hidden, disabled, or config/diagnostic category entities: not added to the plan automatically */
  skip: string[]
  /** Manufacturer and model of the entity's device ("Apple HomePod Mini"): tells the device type when the name does not */
  entityModel?: Record<string, string>
  /** Device of the entity, the whole of it: entities of one device belong together (a camera with its siren, light and pan buttons) */
  entityDevice?: Record<string, string>
  /** The part of its device an entity sits on, if it has any: a channel of a relay, a lens of a camera (ha/registry.ts) */
  entityPart?: Record<string, string>
  /** What stands in place of the start of an entity's name: "Output 0" says nothing without the name of its device (ha/names.ts) */
  entityNames?: Record<string, [from: string, to: string]>
  /** So many characters of an entity's id are only the name of its area (ha/names.ts) */
  idAreas?: Record<string, number>
  /** Where Home Assistant keeps the texts of an entity's states: "integration.translation_key" (ha/words.ts) */
  entityWords?: Record<string, string>
  /** The integration of a media player: only players of the same one can play together (ui/MediaControl.tsx) */
  playerPlatform?: Record<string, string>
  /** Areas a robot vacuum can clean on their own: matched with the rooms of its map in Home Assistant (ha/cleaning.ts) */
  cleanAreas?: Record<string, string[]>
  /** Entities of an integration that knows when waste is collected and nothing else (model/waste.ts) */
  waste?: string[]
}

/** A Home Assistant WebSocket command */
export type HaMessage = { type: string; [key: string]: unknown }

/** Home Assistant snapshot for the demo source and tests. Same shape as the live source provides. */
export interface HaSnapshot {
  capturedAt?: string
  areas: HaArea[]
  entities: (HassEntity & { area_id: string | null; device_model?: string })[]
}

/** Connection layer. Demo, live (WebSocket) implement the same interface. */
export interface HaSource {
  kind: 'demo' | 'live'
  /** Name shown in the UI, e.g. "Demo" or "homeassistant.local" */
  label: string
  subscribe(cb: (entities: Entities) => void): () => void
  callService(domain: string, service: string, data: Record<string, unknown>): Promise<void>
  registry(): Promise<HaRegistry>
  /** Live only: Home Assistant's length unit setting ("km" or "mi"); read-only */
  lengthUnit?(): Promise<string | null>
  /** Live only: full address of a Home Assistant path ("/api/..."), for pictures and video (ha/camera.ts) */
  url?(path: string): string
  /** Sends one WebSocket command and returns its answer (camera streams, history, lists); the demo source makes answers up (ha/demoAnswers.ts) */
  message?<T>(msg: HaMessage): Promise<T>
  /** A WebSocket subscription (forecast, messages); the returned function ends it. once: not repeated after a reconnect */
  listen?<T>(msg: HaMessage, cb: (event: T) => void, once?: boolean): Promise<() => void>
  /**
   * Live only: tells when the open connection drops (the states on the screen are old from then on), when it is back, and
   * when it cannot come back because the sign-in is no longer valid
   */
  onStatus?(cb: (status: 'lost' | 'ready' | 'denied') => void): () => void
  close(): void
  /** Demo only: adds or updates an entity in the local state (tests; never touches a real home) */
  inject?(e: HassEntity): void
  /**
   * Live only: Home Assistant's per-user storage (frontend user data, where Home Assistant's own frontend keeps its
   * settings). The home plan is synced between devices here (ha/planSync.ts). subscribe reports writes from other devices;
   * it returns null when the Home Assistant version does not support it (sync then polls).
   */
  userData?: {
    get(key: string): Promise<unknown>
    set(key: string, value: unknown): Promise<void>
    subscribe(key: string, cb: (value: unknown) => void): Promise<(() => void) | null>
    /** Id of the Home Assistant user of this connection: a plan belongs to one account */
    owner?(): Promise<string | null>
  }
}
