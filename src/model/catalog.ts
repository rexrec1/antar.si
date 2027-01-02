import { currentUnits, formatCardSize, formatLength } from './units'
import { t, tc, tn } from '@/i18n'
import type { Item, ItemKind } from './types'

/**
 * Item groups (the tabs of the build bar). Smart home devices by function: light, climate, media, security, sensor, other
 * smart devices; household items by room: kitchen and laundry, bath, furniture, desk and decor; outdoor and garage on
 * their own; structure (door, window, stairs).
 */
export type KindGroup = 'light' | 'climate' | 'media' | 'security' | 'sensor' | 'device' | 'kitchen' | 'appliance' | 'bath' | 'furniture' | 'decor' | 'pet' | 'outdoor' | 'garage' | 'structure'

export interface KindMeta {
  label: string
  group: KindGroup
  /** HA domains that can be bound; the first is the suggested one */
  domains: string[]
  /** Footprint [width, depth] (m): for the selection ring and placement */
  size: [number, number]
  /** Height of the DOM label */
  labelY: number
  /** Sticks to walls (snaps to the nearest wall while dragged) */
  wall?: boolean
}

export const GROUP_LABEL: Record<KindGroup, string> = {
  light: t('Lights'),
  climate: t('Climate'),
  media: t('Media'),
  security: t('Security'),
  sensor: t('Sensors'),
  device: t('Smart devices'),
  kitchen: t('Kitchen'),
  appliance: t('Appliances'),
  bath: t('Bathroom'),
  furniture: t('Furniture'),
  decor: t('Desk and decor'),
  pet: t('Pets'),
  outdoor: t('Garden and balcony'),
  garage: t('Garage and vehicles'),
  structure: t('Doors and windows'),
}

const LIGHTISH = ['light', 'switch']

export const CATALOG: Record<ItemKind, KindMeta> = {
  pendant: { label: t('Pendant light'), group: 'light', domains: LIGHTISH, size: [0.7, 0.7], labelY: 2.9 },
  floorLamp: { label: t('Floor lamp'), group: 'light', domains: LIGHTISH, size: [0.5, 0.5], labelY: 2 },
  deskLamp: { label: t('Desk lamp'), group: 'light', domains: LIGHTISH, size: [0.3, 0.3], labelY: 0.7 },
  wallLight: { label: t('Wall light'), group: 'light', domains: LIGHTISH, size: [0.4, 0.25], labelY: 2.3, wall: true },
  ledStrip: { label: t('LED strip'), group: 'light', domains: LIGHTISH, size: [2, 0.2], labelY: 2.6, wall: true },
  mirrorLight: { label: t('Mirror light'), group: 'light', domains: LIGHTISH, size: [0.8, 0.2], labelY: 2.3, wall: true },
  downlight: { label: t('Downlight'), group: 'light', domains: LIGHTISH, size: [0.15, 0.15], labelY: 2.75 },
  ceilingStrip: { label: t('Ceiling LED strip'), group: 'light', domains: LIGHTISH, size: [3, 3], labelY: 2.75 },
  utilityLight: { label: t('Utility light'), group: 'light', domains: LIGHTISH, size: [1.2, 0.34], labelY: 2.75 },

  // TV and TV unit are separate items: the TV goes on a unit/table or hangs on the wall.
  tv: { label: t('TV'), group: 'media', domains: ['media_player', 'switch', 'remote'], size: [1.3, 0.2], labelY: 1.75, wall: true },
  // Model and pose in Item.variant (ps5-v, ps5-h, xbox-v, xbox-h); the length (Item.len) follows it, CONSOLE_LEN
  console: { label: t('Game console'), group: 'media', domains: ['media_player', 'switch'], size: [0.13, 0.3], labelY: 0.6 },
  monitor: { label: t('Monitor'), group: 'media', domains: ['switch'], size: [0.7, 0.25], labelY: 0.6 },
  acUnit: { label: t('Air conditioner'), group: 'climate', domains: ['climate', 'switch'], size: [1, 0.3], labelY: 2.6, wall: true },
  radiator: { label: t('Radiator'), group: 'climate', domains: ['climate', 'switch'], size: [1, 0.15], labelY: 1, wall: true },
  // Wall-hung boiler (kit/smart.tsx > Boiler): grouped with radiators (model/groups.ts)
  boiler: { label: t('Boiler'), group: 'climate', domains: ['climate', 'water_heater', 'switch'], size: [0.44, 0.34], labelY: 2.1, wall: true },
  diffuser: { label: t('Diffuser'), group: 'climate', domains: ['humidifier', 'switch', 'light'], size: [0.2, 0.2], labelY: 0.42 },
  fan: { label: t('Fan'), group: 'climate', domains: ['fan', 'switch'], size: [0.5, 0.5], labelY: 1.5 },
  // Ceiling fan: on the ceiling; blade span Item.len (square footprint), blade count Item.variant, light kit Item.led
  // 'under' (automatic once a light is bound)
  ceilingFan: { label: t('Ceiling fan'), group: 'climate', domains: ['fan', 'switch', 'light'], size: [1.3, 1.3], labelY: 2.75 },
  plug: { label: t('Smart plug'), group: 'device', domains: ['switch'], size: [0.2, 0.12], labelY: 0.7, wall: true },
  powerStrip: { label: t('Power strip'), group: 'device', domains: ['switch'], size: [0.43, 0.08], labelY: 0.3 },
  wallSwitch: { label: t('Wall switch'), group: 'device', domains: ['switch', 'light', 'event'], size: [0.2, 0.08], labelY: 1.5, wall: true },
  camera: { label: t('Camera'), group: 'security', domains: ['camera', 'switch'], size: [0.25, 0.25], labelY: 2.45, wall: true },
  robotVacuum: { label: t('Robot vacuum'), group: 'device', domains: ['vacuum'], size: [0.4, 0.4], labelY: 0.5 },
  // Stick (cordless) vacuum on its dock, against the wall
  stickVacuum: { label: t('Stick vacuum'), group: 'device', domains: ['switch', 'vacuum', 'sensor'], size: [0.3, 0.28], labelY: 1.35, wall: true },
  alarmPanel: { label: t('Alarm panel'), group: 'security', domains: ['alarm_control_panel'], size: [0.3, 0.08], labelY: 1.75, wall: true },

  motionSensor: { label: t('Motion / presence'), group: 'sensor', domains: ['binary_sensor'], size: [0.2, 0.1], labelY: 2.45, wall: true },
  tempSensor: { label: t('Temperature sensor'), group: 'sensor', domains: ['sensor', 'climate'], size: [0.2, 0.1], labelY: 1.7, wall: true },
  vibrationSensor: { label: t('Vibration sensor'), group: 'sensor', domains: ['binary_sensor'], size: [0.15, 0.15], labelY: 0.6 },

  door: { label: t('Door'), group: 'structure', domains: ['binary_sensor', 'lock', 'cover'], size: [1, 0.2], labelY: 2.4, wall: true },
  window: { label: t('Window'), group: 'structure', domains: ['binary_sensor', 'cover'], size: [1.2, 0.2], labelY: 2.4, wall: true },

  sofa: { label: t('Sofa'), group: 'furniture', domains: [], size: [2.2, 0.9], labelY: 1.1 },
  armchair: { label: t('Armchair'), group: 'furniture', domains: [], size: [0.9, 0.85], labelY: 1.1 },
  coffeeTable: { label: t('Coffee table'), group: 'furniture', domains: [], size: [1.1, 0.6], labelY: 0.7 },
  roundTable: { label: t('Round side table'), group: 'furniture', domains: [], size: [0.6, 0.6], labelY: 0.7 },
  rug: { label: t('Rug'), group: 'furniture', domains: [], size: [2.6, 1.8], labelY: 0.3 },
  // Doormat with adjustable size; walked on like a rug
  doormat: { label: t('Doormat'), group: 'furniture', domains: [], size: [0.75, 0.45], labelY: 0.15 },
  bed: { label: t('Bed'), group: 'furniture', domains: [], size: [1.7, 2.1], labelY: 1.2 },
  nightstand: { label: t('Nightstand'), group: 'furniture', domains: [], size: [0.45, 0.4], labelY: 0.8 },
  wardrobe: { label: t('Wardrobe'), group: 'furniture', domains: [], size: [1.4, 0.6], labelY: 2.3, wall: true },
  desk: { label: t('Desk'), group: 'furniture', domains: [], size: [1.4, 0.7], labelY: 1 },
  chair: { label: t('Chair'), group: 'furniture', domains: [], size: [0.5, 0.5], labelY: 1.1 },
  gamingChair: { label: t('Gaming chair'), group: 'furniture', domains: [], size: [0.68, 0.68], labelY: 1.55 },
  diningTable: { label: t('Dining table'), group: 'furniture', domains: [], size: [1.4, 0.85], labelY: 1 },
  tvUnit: { label: t('TV unit'), group: 'furniture', domains: [], size: [1.8, 0.42], labelY: 0.8, wall: true },
  // Kitchens out of elements (model/kitchen.ts): a row of sections (Item.kitchen), straight, L or U
  kitchenCounter: { label: t('Kitchen counter'), group: 'kitchen', domains: ['light', 'switch'], size: [2, 0.62], labelY: 1.2, wall: true },
  // Freestanding island: base cabinets on the front (+z) side, a worktop overhang for bar stools at the back. Length Item.len,
  // depth Item.len2; its sections are those of a counter. A bound plug or sensor drives the machine built into it.
  kitchenIsland: { label: t('Kitchen island'), group: 'kitchen', domains: ['switch', 'sensor', 'binary_sensor'], size: [1.8, 0.95], labelY: 1.2 },
  // Wall cabinets by themselves: doors, glass, open shelves; the usual height or up to the ceiling
  wallCabinet: { label: t('Wall cabinet'), group: 'kitchen', domains: ['light', 'switch'], size: [1.2, 0.36], labelY: 2.5, wall: true },
  // Tall kitchen cabinet, a column: a pantry, a built-in oven and microwave, a built-in fridge...
  tallCabinet: { label: t('Tall kitchen cabinet'), group: 'kitchen', domains: ['switch', 'sensor', 'climate'], size: [0.6, 0.6], labelY: 2.35, wall: true },
  // On the wall over the hob; the other one hangs from the ceiling over a cooking island
  cookerHood: { label: t('Cooker hood'), group: 'kitchen', domains: ['fan', 'switch', 'light'], size: [0.6, 0.5], labelY: 2.5, wall: true },
  rangeHood: { label: t('Island hood'), group: 'kitchen', domains: ['fan', 'switch', 'light'], size: [0.9, 0.5], labelY: 2.7 },
  stove: { label: t('Stove'), group: 'kitchen', domains: ['switch', 'sensor', 'climate'], size: [0.75, 0.62], labelY: 1.2, wall: true },
  oven: { label: t('Oven'), group: 'kitchen', domains: ['switch', 'sensor', 'climate'], size: [0.6, 0.6], labelY: 1.15, wall: true },
  sink: { label: t('Sink'), group: 'kitchen', domains: [], size: [1, 0.62], labelY: 1.2, wall: true },
  dishwasher: { label: t('Dishwasher'), group: 'kitchen', domains: ['switch', 'sensor', 'binary_sensor'], size: [0.6, 0.6], labelY: 1.1, wall: true },
  fridge: { label: t('Fridge'), group: 'kitchen', domains: ['binary_sensor', 'sensor', 'climate'], size: [0.75, 0.7], labelY: 2.1, wall: true },
  // Wine fridge by a wall; the bottles light up while on
  wineFridge: { label: t('Wine fridge'), group: 'kitchen', domains: ['switch', 'light', 'sensor'], size: [0.5, 0.57], labelY: 1.1, wall: true },
  // Chest freezer: the lid opens with a bound lid sensor, a temperature on its display
  freezer: { label: t('Chest freezer'), group: 'kitchen', domains: ['sensor', 'binary_sensor', 'switch'], size: [1.0, 0.65], labelY: 1.1 },
  waterDispenser: { label: t('Water dispenser'), group: 'kitchen', domains: ['switch', 'sensor'], size: [0.34, 0.36], labelY: 1.6, wall: true },
  bathtub: { label: t('Bathtub'), group: 'bath', domains: [], size: [1.6, 0.75], labelY: 0.9, wall: true },
  toilet: { label: t('Toilet'), group: 'bath', domains: [], size: [0.4, 0.65], labelY: 0.9, wall: true },
  washbasin: { label: t('Washbasin'), group: 'bath', domains: [], size: [0.6, 0.45], labelY: 1.1, wall: true },
  shoeCabinet: { label: t('Shoe cabinet'), group: 'furniture', domains: [], size: [1, 0.35], labelY: 1.2, wall: true },
  bookshelf: { label: t('Bookshelf'), group: 'furniture', domains: [], size: [1.2, 0.35], labelY: 2.1, wall: true },
  plant: { label: t('Potted plant'), group: 'furniture', domains: ['plant', 'sensor'], size: [0.45, 0.45], labelY: 1.5 },
  drawerUnit: { label: t('Drawer unit'), group: 'furniture', domains: [], size: [0.42, 0.5], labelY: 0.95 },
  wardrobeSingle: { label: t('Single wardrobe'), group: 'furniture', domains: [], size: [0.6, 0.6], labelY: 2.3, wall: true },
  dresser: { label: t('Dresser with mirror'), group: 'furniture', domains: ['light', 'switch'], size: [1, 0.45], labelY: 1.85, wall: true },
  mirrorCabinet: { label: t('Mirror cabinet'), group: 'bath', domains: ['light', 'switch'], size: [0.6, 0.16], labelY: 2.05, wall: true },
  laundryBasket: { label: t('Laundry basket'), group: 'appliance', domains: [], size: [0.45, 0.35], labelY: 0.8 },
  trashBin: { label: t('Trash bin'), group: 'furniture', domains: [], size: [0.3, 0.3], labelY: 0.65 },

  washer: { label: t('Washing machine'), group: 'appliance', domains: ['switch', 'sensor', 'binary_sensor'], size: [0.6, 0.6], labelY: 1.1, wall: true },
  dryer: { label: t('Dryer'), group: 'appliance', domains: ['switch', 'sensor', 'binary_sensor'], size: [0.6, 0.6], labelY: 1.1, wall: true },

  wallFan: { label: t('Wall fan'), group: 'climate', domains: ['fan', 'switch'], size: [0.42, 0.3], labelY: 2.4, wall: true },
  deskFan: { label: t('Desk fan'), group: 'climate', domains: ['fan', 'switch'], size: [0.26, 0.2], labelY: 0.5 },
  homepod: { label: 'HomePod', group: 'media', domains: ['media_player'], size: [0.15, 0.15], labelY: 0.3 },
  deskCamera: { label: t('Desk camera'), group: 'security', domains: ['camera', 'switch'], size: [0.1, 0.1], labelY: 0.3 },
  shower: { label: t('Shower cabin'), group: 'bath', domains: [], size: [0.9, 0.9], labelY: 2.15, wall: true },

  keyboard: { label: t('Keyboard'), group: 'decor', domains: [], size: [0.44, 0.15], labelY: 0.15 },
  mouse: { label: t('Mouse'), group: 'decor', domains: [], size: [0.07, 0.11], labelY: 0.12 },
  mousePad: { label: t('Mouse pad'), group: 'decor', domains: [], size: [0.36, 0.28], labelY: 0.1 },
  monitorV: { label: t('Vertical monitor'), group: 'decor', domains: ['switch'], size: [0.4, 0.22], labelY: 0.85 },
  deskPlant: { label: t('Desk plant'), group: 'decor', domains: ['plant', 'sensor'], size: [0.14, 0.14], labelY: 0.32 },
  deskPalm: { label: t('Mini palm'), group: 'decor', domains: ['plant', 'sensor'], size: [0.2, 0.2], labelY: 0.5 },
  pegboard: { label: t('Pegboard'), group: 'decor', domains: [], size: [0.76, 0.08], labelY: 1.85, wall: true },
  painting: { label: t('Painting'), group: 'decor', domains: [], size: [0.8, 0.05], labelY: 2.05, wall: true },
  aquarium: { label: t('Aquarium'), group: 'decor', domains: ['light', 'switch', 'sensor', 'button'], size: [1, 0.42], labelY: 1.45 },
  fishbowl: { label: t('Fishbowl'), group: 'decor', domains: ['light', 'switch', 'button'], size: [0.28, 0.28], labelY: 0.38 },
  mirror: { label: t('Mirror'), group: 'decor', domains: [], size: [0.56, 0.05], labelY: 2.05, wall: true },
  soapDispenser: { label: t('Soap dispenser'), group: 'bath', domains: [], size: [0.08, 0.08], labelY: 0.25 },
  // Smart home devices (everything a smart home may have, with its controls); models in kit/smart.tsx
  ceilingLight: { label: t('Ceiling light'), group: 'light', domains: LIGHTISH, size: [0.45, 0.45], labelY: 2.75 },
  trackLight: { label: t('Track light'), group: 'light', domains: LIGHTISH, size: [1.2, 0.1], labelY: 2.75 },
  tableLamp: { label: t('Table lamp'), group: 'light', domains: LIGHTISH, size: [0.3, 0.3], labelY: 0.65 },
  thermostat: { label: t('Thermostat'), group: 'climate', domains: ['climate', 'sensor', 'switch', 'valve'], size: [0.12, 0.03], labelY: 1.7, wall: true },
  airPurifier: { label: t('Air purifier'), group: 'climate', domains: ['fan', 'switch', 'sensor'], size: [0.3, 0.3], labelY: 0.85 },
  humidifier: { label: t('Humidifier'), group: 'climate', domains: ['humidifier', 'switch'], size: [0.22, 0.22], labelY: 0.45 },
  dehumidifier: { label: t('Dehumidifier'), group: 'climate', domains: ['humidifier', 'switch'], size: [0.35, 0.25], labelY: 0.8 },
  heater: { label: t('Heater'), group: 'climate', domains: ['climate', 'switch'], size: [0.6, 0.25], labelY: 0.85 },
  waterHeater: { label: t('Water heater'), group: 'climate', domains: ['water_heater', 'switch', 'climate'], size: [0.45, 0.45], labelY: 2.3, wall: true },
  fireplace: { label: t('Electric fireplace'), group: 'climate', domains: ['switch', 'climate', 'light'], size: [1.2, 0.3], labelY: 1.0, wall: true },
  acOutdoor: { label: t('AC outdoor unit'), group: 'climate', domains: ['climate', 'switch'], size: [0.8, 0.3], labelY: 0.8, wall: true },
  towelWarmer: { label: t('Towel warmer'), group: 'bath', domains: ['switch', 'climate'], size: [0.5, 0.08], labelY: 1.6, wall: true },
  speaker: { label: t('Smart speaker'), group: 'media', domains: ['media_player'], size: [0.15, 0.15], labelY: 0.35 },
  soundbar: { label: t('Soundbar'), group: 'media', domains: ['media_player', 'switch'], size: [0.9, 0.1], labelY: 0.3 },
  projector: { label: t('Projector'), group: 'media', domains: ['media_player', 'switch'], size: [0.35, 0.3], labelY: 2.75 },
  projectorScreen: { label: t('Projector screen'), group: 'media', domains: ['cover', 'switch'], size: [2, 0.1], labelY: 2.65, wall: true },
  laserProjector: { label: t('Hisense PX3-PRO projector'), group: 'media', domains: ['media_player', 'switch', 'remote'], size: [0.55, 0.35], labelY: 0.45, wall: true },
  computer: { label: t('Computer'), group: 'media', domains: ['binary_sensor', 'switch'], size: [0.25, 0.45], labelY: 0.7 },
  doorbell: { label: t('Video doorbell'), group: 'security', domains: ['camera', 'binary_sensor', 'event'], size: [0.06, 0.04], labelY: 1.65, wall: true },
  smokeDetector: { label: t('Smoke / gas detector'), group: 'security', domains: ['binary_sensor', 'sensor'], size: [0.13, 0.13], labelY: 2.75 },
  siren: { label: t('Siren'), group: 'security', domains: ['siren', 'switch'], size: [0.18, 0.1], labelY: 2.55, wall: true },
  leakSensor: { label: t('Leak sensor'), group: 'sensor', domains: ['binary_sensor'], size: [0.07, 0.07], labelY: 0.2 },
  airQuality: { label: t('Air quality sensor'), group: 'sensor', domains: ['sensor'], size: [0.1, 0.1], labelY: 0.3 },
  smartButton: { label: t('Smart button'), group: 'sensor', domains: ['event', 'sensor', 'button', 'binary_sensor'], size: [0.06, 0.06], labelY: 0.2 },
  wallPanel: { label: t('Wall tablet'), group: 'device', domains: ['sensor', 'switch'], size: [0.3, 0.03], labelY: 1.75, wall: true },
  router: { label: t('Modem / router'), group: 'device', domains: ['switch', 'device_tracker', 'sensor'], size: [0.25, 0.15], labelY: 0.4 },
  nas: { label: 'NAS', group: 'device', domains: ['switch', 'sensor'], size: [0.2, 0.25], labelY: 0.42 },
  printer: { label: t('Printer'), group: 'device', domains: ['sensor', 'switch'], size: [0.45, 0.35], labelY: 0.5 },
  // The smart pet feeder is in the Pets tab; when it feeds, the pets run to it (model/pets.ts > feedingNow)
  petFeeder: { label: t('Smart pet feeder'), group: 'pet', domains: ['switch', 'button', 'sensor'], size: [0.25, 0.3], labelY: 0.55 },
  powerMeter: { label: t('Energy meter'), group: 'device', domains: ['sensor'], size: [0.3, 0.1], labelY: 2.1, wall: true },
  coffeeMachine: { label: t('Coffee machine'), group: 'appliance', domains: ['switch'], size: [0.25, 0.35], labelY: 0.55 },
  kettle: { label: t('Kettle'), group: 'appliance', domains: ['switch'], size: [0.2, 0.18], labelY: 0.45 },
  microwave: { label: t('Microwave'), group: 'appliance', domains: ['switch', 'sensor'], size: [0.5, 0.38], labelY: 0.5 },
  airFryer: { label: t('Air fryer'), group: 'appliance', domains: ['switch'], size: [0.3, 0.32], labelY: 0.5 },
  waterValve: { label: t('Main water valve'), group: 'device', domains: ['valve', 'switch'], size: [0.25, 0.12], labelY: 0.8, wall: true },
  homeBattery: { label: t('Home battery'), group: 'device', domains: ['sensor', 'switch', 'binary_sensor'], size: [0.75, 0.15], labelY: 1.35, wall: true },
  // Garden, balcony, garage and structure; models in kit/outdoor.tsx
  tree: { label: t('Tree'), group: 'outdoor', domains: [], size: [1.6, 1.6], labelY: 3.2 },
  bush: { label: t('Bush / hedge'), group: 'outdoor', domains: [], size: [1, 0.7], labelY: 1.3 },
  flowerBed: { label: t('Flower bed'), group: 'outdoor', domains: ['valve', 'switch', 'sensor'], size: [1.5, 0.6], labelY: 0.6 },
  gardenLight: { label: t('Garden light'), group: 'outdoor', domains: LIGHTISH, size: [0.3, 0.3], labelY: 1.25 },
  stringLights: { label: t('String lights'), group: 'outdoor', domains: LIGHTISH, size: [3, 0.1], labelY: 2.5 },
  sprinkler: { label: t('Sprinkler'), group: 'outdoor', domains: ['valve', 'switch'], size: [0.2, 0.2], labelY: 0.45 },
  lawnMower: { label: t('Robot lawn mower'), group: 'outdoor', domains: ['lawn_mower', 'switch', 'sensor'], size: [0.6, 0.45], labelY: 0.5 },
  grill: { label: t('Grill / barbecue'), group: 'outdoor', domains: ['switch', 'sensor', 'climate'], size: [0.9, 0.55], labelY: 1.25 },
  parasol: { label: t('Parasol'), group: 'outdoor', domains: [], size: [0.5, 0.5], labelY: 2.5 },
  lounger: { label: t('Sun lounger'), group: 'outdoor', domains: [], size: [0.7, 1.9], labelY: 0.8 },
  outdoorTable: { label: t('Garden table'), group: 'outdoor', domains: [], size: [1.6, 1.6], labelY: 1.05 },
  pool: { label: t('Pool'), group: 'outdoor', domains: ['switch', 'light', 'climate', 'water_heater', 'sensor'], size: [4, 2.5], labelY: 0.6 },
  hotTub: { label: t('Hot tub'), group: 'outdoor', domains: ['switch', 'climate', 'light', 'water_heater'], size: [2, 2], labelY: 1.2 },
  gate: { label: t('Garden gate'), group: 'outdoor', domains: ['cover', 'lock', 'binary_sensor'], size: [1.2, 0.1], labelY: 1.6 },
  fence: { label: t('Fence'), group: 'outdoor', domains: [], size: [2, 0.08], labelY: 1.2 },
  mailbox: { label: t('Mailbox'), group: 'outdoor', domains: ['binary_sensor', 'sensor'], size: [0.3, 0.25], labelY: 1.35 },
  solarPanel: { label: t('Solar panel'), group: 'outdoor', domains: ['sensor'], size: [1.7, 1.1], labelY: 1.4 },
  weatherStation: { label: t('Weather station'), group: 'outdoor', domains: ['sensor', 'weather'], size: [0.3, 0.3], labelY: 1.85 },
  swing: { label: t('Garden swing'), group: 'outdoor', domains: [], size: [2, 1.2], labelY: 2.2 },
  clothesRack: { label: t('Clothes drying rack'), group: 'outdoor', domains: [], size: [1.4, 0.6], labelY: 1.2 },
  awning: { label: t('Awning'), group: 'outdoor', domains: ['cover', 'switch'], size: [3, 1.5], labelY: 2.7, wall: true },
  car: { label: t('Car'), group: 'garage', domains: ['device_tracker', 'lock', 'sensor', 'binary_sensor', 'climate', 'switch'], size: [1.9, 4.6], labelY: 1.8 },
  evCharger: { label: t('EV charger'), group: 'garage', domains: ['switch', 'sensor', 'binary_sensor'], size: [0.3, 0.15], labelY: 1.75, wall: true },
  bicycle: { label: t('Bicycle'), group: 'garage', domains: ['sensor', 'device_tracker'], size: [0.6, 1.75], labelY: 1.25 },
  motorcycle: { label: t('Motorcycle / scooter'), group: 'garage', domains: ['device_tracker', 'sensor', 'lock'], size: [0.8, 2.1], labelY: 1.45 },
  workbench: { label: t('Workbench'), group: 'garage', domains: [], size: [1.6, 0.65], labelY: 1.2, wall: true },
  toolWall: { label: t('Tool wall'), group: 'garage', domains: [], size: [1.2, 0.06], labelY: 2.1, wall: true },
  storageRack: { label: t('Metal shelf'), group: 'garage', domains: [], size: [1.2, 0.45], labelY: 2.1, wall: true },
  stairs: { label: t('Stairs'), group: 'structure', domains: ['light', 'switch'], size: [1, 3.2], labelY: 3 },
  garageDoor: { label: t('Garage door'), group: 'structure', domains: ['cover', 'binary_sensor', 'switch'], size: [2.6, 0.2], labelY: 2.6, wall: true },
  // Front of the house and street; models in kit/street.tsx. Floors like road and sidewalk are drawn as rooms
  // (placement.ts > ROOM_PRESETS).
  streetLamp: { label: t('Street lamp'), group: 'outdoor', domains: LIGHTISH, size: [0.4, 0.4], labelY: 4.35 },
  bench: { label: t('Park bench'), group: 'outdoor', domains: [], size: [1.6, 0.6], labelY: 1.05 },
  streetBin: { label: t('Street bin'), group: 'outdoor', domains: [], size: [0.45, 0.45], labelY: 1.25 },
  wheelieBin: { label: t('Wheelie bin'), group: 'outdoor', domains: [], size: [0.62, 0.8], labelY: 1.25 },
  recycleBins: { label: t('Recycling bins'), group: 'outdoor', domains: [], size: [1.5, 0.55], labelY: 1.2 },
  hydrant: { label: t('Fire hydrant'), group: 'outdoor', domains: [], size: [0.4, 0.4], labelY: 0.95 },
  trafficSign: { label: t('Traffic sign'), group: 'outdoor', domains: [], size: [0.6, 0.2], labelY: 2.75 },
  bollard: { label: t('Bollard'), group: 'outdoor', domains: [], size: [0.25, 0.25], labelY: 1.1 },
  bikeRack: { label: t('Bike rack'), group: 'outdoor', domains: [], size: [1.5, 0.65], labelY: 1.0 },
  busStop: { label: t('Bus stop'), group: 'outdoor', domains: [], size: [3.3, 1.5], labelY: 3.0 },
  steppingStones: { label: t('Stepping stones'), group: 'outdoor', domains: [], size: [2.4, 0.5], labelY: 0.3 },
  rock: { label: t('Rock / stone cluster'), group: 'outdoor', domains: [], size: [1.0, 0.8], labelY: 0.8 },
  planter: { label: t('Large planter'), group: 'outdoor', domains: ['plant', 'sensor'], size: [1.2, 0.5], labelY: 1.0 },
  pergola: { label: t('Pergola / gazebo'), group: 'outdoor', domains: [], size: [3, 3], labelY: 3.0 },
  fountain: { label: t('Fountain / ornamental pond'), group: 'outdoor', domains: ['switch', 'valve'], size: [1.85, 1.85], labelY: 1.55 },
  birdBath: { label: t('Bird bath'), group: 'outdoor', domains: [], size: [0.5, 0.5], labelY: 1.0 },
  slide: { label: t('Slide'), group: 'outdoor', domains: [], size: [0.8, 2.8], labelY: 2.4 },
  trampoline: { label: t('Trampoline'), group: 'outdoor', domains: [], size: [2.6, 2.6], labelY: 2.6 },
  sandbox: { label: t('Sandbox'), group: 'outdoor', domains: [], size: [1.6, 1.6], labelY: 0.6 },
  streetTree: { label: t('Street tree'), group: 'outdoor', domains: [], size: [1.2, 1.2], labelY: 4.1 },
  utilityPole: { label: t('Utility pole'), group: 'outdoor', domains: [], size: [0.4, 0.4], labelY: 5.6 },
  outdoorShower: { label: t('Outdoor shower'), group: 'outdoor', domains: ['valve', 'switch'], size: [0.8, 0.8], labelY: 2.5 },
  manhole: { label: t('Manhole cover'), group: 'outdoor', domains: [], size: [0.66, 0.66], labelY: 0.25 },
  speedBump: { label: t('Speed bump'), group: 'outdoor', domains: [], size: [3, 0.45], labelY: 0.35 },
  trafficCone: { label: t('Traffic cone'), group: 'outdoor', domains: [], size: [0.34, 0.34], labelY: 0.85 },
  gardenShed: { label: t('Garden shed'), group: 'outdoor', domains: ['binary_sensor', 'lock'], size: [2.2, 1.8], labelY: 2.6 },
  picnicTable: { label: t('Picnic table'), group: 'outdoor', domains: [], size: [1.8, 1.6], labelY: 1.0 },
  // Pets (cats and dogs that move around on their own): the item's spot is the pet's home; in view mode scene/Pets.tsx
  // animates them. Models in kit/pets.tsx.
  cat: { label: t('Cat'), group: 'pet', domains: [], size: [0.3, 0.42], labelY: 0.55 },
  dog: { label: t('Dog'), group: 'pet', domains: [], size: [0.4, 0.75], labelY: 0.85 },
  catBed: { label: t('Cat bed'), group: 'pet', domains: [], size: [0.55, 0.55], labelY: 0.35 },
  dogBed: { label: t('Dog bed'), group: 'pet', domains: [], size: [0.95, 0.7], labelY: 0.4 },
  petBowl: { label: t('Food and water bowl'), group: 'pet', domains: [], size: [0.42, 0.22], labelY: 0.25 },
  litterBox: { label: t('Litter box'), group: 'pet', domains: ['vacuum', 'sensor', 'binary_sensor', 'switch', 'button'], size: [0.54, 0.44], labelY: 0.45 },
  catTree: { label: t('Cat tree'), group: 'pet', domains: [], size: [0.55, 0.55], labelY: 1.45 },
  dogHouse: { label: t('Dog house'), group: 'pet', domains: [], size: [0.9, 1.0], labelY: 1.15 },
  petToy: { label: t('Toy'), group: 'pet', domains: [], size: [0.12, 0.12], labelY: 0.2 },
  // household items (kit/household.tsx)
  // Plug-in night light at outlet height; brighter while a bound motion sensor sees someone
  nightLight: { label: t('Night light'), group: 'light', domains: ['light', 'switch', 'binary_sensor'], size: [0.08, 0.05], labelY: 0.6, wall: true },
  // Twin floodlight outdoors on the house wall; a camera bound as an extra sits between the heads
  floodlight: { label: t('Floodlight'), group: 'light', domains: ['light', 'switch', 'binary_sensor', 'camera'], size: [0.32, 0.2], labelY: 2.75, wall: true },
  // Hexagonal light panels on the wall, in the light color
  lightPanels: { label: t('Light panels'), group: 'light', domains: ['light'], size: [0.9, 0.04], labelY: 2.1, wall: true },
  // Neon tube shape on an acrylic board (Item.variant), in Item.body or the bound light color
  neonSign: { label: t('Neon sign'), group: 'light', domains: ['light', 'switch'], size: [0.6, 0.04], labelY: 2.1, wall: true },
  // Portable AC on casters by a wall, its hose into the wall
  portableAc: { label: t('Portable air conditioner'), group: 'climate', domains: ['climate', 'switch', 'fan'], size: [0.42, 0.38], labelY: 1.0, wall: true },
  // Wood or pellet stove with a flue to the ceiling; flames behind the glass while it heats
  woodStove: { label: t('Wood stove'), group: 'climate', domains: ['climate', 'switch', 'sensor'], size: [0.6, 0.55], labelY: 1.1, wall: true },
  // Extractor fan high on the wall; the blades spin while on
  exhaustFan: { label: t('Extractor fan'), group: 'climate', domains: ['fan', 'switch'], size: [0.3, 0.06], labelY: 2.55, wall: true },
  // Turntable: the record spins and the arm swings in while the bound player plays
  turntable: { label: t('Turntable'), group: 'media', domains: ['media_player', 'switch'], size: [0.44, 0.34], labelY: 0.4 },
  // Floor-standing speaker; woofers pulse while playing
  floorSpeaker: { label: t('Floor-standing speaker'), group: 'media', domains: ['media_player'], size: [0.26, 0.3], labelY: 1.3 },
  // Streaming box with a status light
  streamingBox: { label: t('Streaming box'), group: 'media', domains: ['media_player', 'remote'], size: [0.1, 0.1], labelY: 0.25 },
  // Smart display: the time while idle, a tint while it plays
  smartDisplay: { label: t('Smart display'), group: 'media', domains: ['media_player', 'camera'], size: [0.2, 0.12], labelY: 0.35 },
  // Voice assistant puck; its LED ring follows the assist_satellite state
  voiceAssistant: { label: t('Voice assistant'), group: 'media', domains: ['assist_satellite', 'media_player'], size: [0.09, 0.09], labelY: 0.25 },
  // Safe: the door light shows the bound lock, the door opens with a bound door sensor
  safe: { label: t('Safe'), group: 'security', domains: ['lock', 'binary_sensor'], size: [0.44, 0.42], labelY: 0.75 },
  // Fire extinguisher on a wall bracket
  fireExtinguisher: { label: t('Fire extinguisher'), group: 'security', domains: [], size: [0.18, 0.16], labelY: 1.0, wall: true },
  // Doorbell chime; its ring flashes after a bound doorbell event or while a siren or switch is on
  chime: { label: t('Doorbell chime'), group: 'security', domains: ['event', 'siren', 'switch'], size: [0.14, 0.04], labelY: 2.1, wall: true },
  // Garage parking sensor: green, amber and red lights from the distance to the car
  parkingSensor: { label: t('Parking sensor'), group: 'sensor', domains: ['sensor', 'binary_sensor'], size: [0.14, 0.05], labelY: 1.3, wall: true },
  // Smart home hub: green while connected, amber with an update available
  smartHub: { label: t('Smart home hub'), group: 'device', domains: ['binary_sensor', 'update', 'sensor'], size: [0.12, 0.12], labelY: 0.25 },
  // Server or network rack; its lights blink while on
  serverRack: { label: t('Server rack'), group: 'device', domains: ['switch', 'sensor', 'binary_sensor'], size: [0.6, 0.6], labelY: 1.45, wall: true },
  // Solar inverter: the display shows the bound power sensor
  solarInverter: { label: t('Solar inverter'), group: 'device', domains: ['sensor'], size: [0.42, 0.18], labelY: 2.0, wall: true },
  // Phone on a wireless charger: see-through while away, the battery level on its screen
  phone: { label: t('Phone on a charger'), group: 'device', domains: ['device_tracker', 'sensor', 'binary_sensor'], size: [0.1, 0.16], labelY: 0.25 },
  // UPS: green on mains power, blinking amber on battery
  ups: { label: t('UPS'), group: 'device', domains: ['sensor', 'binary_sensor'], size: [0.15, 0.36], labelY: 0.5 },
  // Toaster: the slots glow while on, the toast pops up when it turns off
  toaster: { label: t('Toaster'), group: 'appliance', domains: ['switch'], size: [0.28, 0.17], labelY: 0.35 },
  // Multicooker or rice cooker: steam and a lit display while on
  multicooker: { label: t('Multicooker'), group: 'appliance', domains: ['switch', 'sensor'], size: [0.3, 0.3], labelY: 0.4 },
  // Blender on a counter: the jar's contents spin while its plug (or fan entity) is on
  blender: { label: t('Blender'), group: 'appliance', domains: ['switch', 'fan'], size: [0.18, 0.18], labelY: 0.5 },
  // Ironing board with an iron; with a plug bound, the iron glows and steams while on
  ironingBoard: { label: t('Ironing board'), group: 'appliance', domains: ['switch', 'sensor'], size: [1.3, 0.4], labelY: 1.05 },
  // Bathroom scale: the display shows the bound weight
  bathScale: { label: t('Bathroom scale'), group: 'bath', domains: ['sensor'], size: [0.3, 0.3], labelY: 0.3 },
  // Electric toothbrush on its base: the ring glows while it runs
  toothbrush: { label: t('Electric toothbrush'), group: 'bath', domains: ['sensor', 'binary_sensor'], size: [0.06, 0.06], labelY: 0.4 },
  // Free-standing sauna cabin, indoors or in the garden; the stones glow while it heats
  sauna: { label: t('Sauna'), group: 'bath', domains: ['climate', 'switch', 'sensor', 'light'], size: [1.8, 1.8], labelY: 2.3 },
  // Bar stool; tucks under a counter or a table
  barStool: { label: t('Bar stool'), group: 'furniture', domains: [], size: [0.4, 0.4], labelY: 0.95 },
  // Baby crib; the mobile turns while a bound switch or player is on
  crib: { label: t('Crib'), group: 'furniture', domains: ['switch', 'media_player'], size: [0.72, 1.32], labelY: 1.6 },
  // Pouf, bean bag or ottoman (Item.variant)
  pouf: { label: t('Pouf'), group: 'furniture', domains: [], size: [0.5, 0.5], labelY: 0.6 },
  // Coat rack with coats and a hat
  coatRack: { label: t('Coat rack'), group: 'furniture', domains: [], size: [0.45, 0.45], labelY: 2.1 },
  // Treadmill: the belt runs and the console glows while on
  treadmill: { label: t('Treadmill'), group: 'furniture', domains: ['switch', 'sensor'], size: [0.8, 1.8], labelY: 1.6 },
  // Exercise bike: the flywheel spins while on
  exerciseBike: { label: t('Exercise bike'), group: 'furniture', domains: ['switch', 'sensor'], size: [0.55, 1.1], labelY: 1.4 },
  // Rowing Machine: the flywheel spins while on
  rowingMachine: { label: t('Rowing machine'), group: 'furniture', domains: ['switch', 'sensor'], size: [0.65, 2.2], labelY: 1.15, },
  // Yoga mat, walked on like a rug; rolled out or rolled up
  yogaMat: { label: t('Yoga mat'), group: 'furniture', domains: [], size: [0.61, 1.83], labelY: 0.2 },
  // Upright or digital piano against a wall
  piano: { label: t('Piano'), group: 'furniture', domains: ['media_player'], size: [1.5, 0.6], labelY: 1.5, wall: true },
  // Office chair on casters; tucks under a desk
  officeChair: { label: t('Office chair'), group: 'furniture', domains: [], size: [0.62, 0.62], labelY: 1.25 },
  // Wall clock; the hands show the local time
  wallClock: { label: t('Wall clock'), group: 'decor', domains: [], size: [0.34, 0.05], labelY: 2.15, wall: true },
  // Alarm clock or wake-up light; the dome glows with a bound light
  alarmClock: { label: t('Alarm clock'), group: 'decor', domains: ['light', 'sensor'], size: [0.15, 0.09], labelY: 0.3 },
  // Vase with tulips, branches or dried flowers
  vase: { label: t('Vase with flowers'), group: 'decor', domains: [], size: [0.16, 0.16], labelY: 0.5 },
  // Standing photo frame, printed or digital
  photoFrame: { label: t('Photo frame'), group: 'decor', domains: ['image'], size: [0.2, 0.08], labelY: 0.3 },
  // Three pillar candles; with LED candles bound the flames flicker while on
  candles: { label: t('Candles'), group: 'decor', domains: ['light', 'switch'], size: [0.22, 0.16], labelY: 0.35 },
  // Christmas tree; the lights twinkle while on. Its height is Item.len (catalog TREE); the footprint and label scale with it
  christmasTree: { label: t('Christmas tree'), group: 'decor', domains: ['switch', 'light'], size: [1.0, 1.0], labelY: 2.2 },
  // Floating wall shelf; small items stand on it
  wallShelf: { label: t('Wall shelf'), group: 'decor', domains: [], size: [0.8, 0.22], labelY: 1.8, wall: true },
  // Plant in a macrame hanger from the ceiling
  hangingPlant: { label: t('Hanging plant'), group: 'decor', domains: ['plant', 'sensor'], size: [0.36, 0.36], labelY: 2.4 },
  // Standing (cheval) mirror that tilts between two posts
  chevalMirror: { label: t('Standing mirror'), group: 'decor', domains: [], size: [0.65, 0.5], labelY: 1.85 },
  // Whiteboard: a line per open to-do item, a red pin while a calendar event is on
  whiteboard: { label: t('Memo board'), group: 'decor', domains: ['todo', 'calendar'], size: [0.9, 0.04], labelY: 1.9, wall: true },
  // Pet water fountain; the water ripples while the pump is on
  petFountain: { label: t('Pet water fountain'), group: 'pet', domains: ['switch', 'sensor'], size: [0.25, 0.25], labelY: 0.3 },
  // Pet door low in a wall; the flap swings while a pet passes
  petDoor: { label: t('Pet door'), group: 'pet', domains: ['lock', 'binary_sensor'], size: [0.3, 0.04], labelY: 0.7, wall: true },
  // Bird cage, small animal cage or terrarium
  petCage: { label: t('Pet cage'), group: 'pet', domains: ['light', 'switch', 'sensor'], size: [0.6, 0.4], labelY: 0.8 },
  // Chicken coop; the door slides up with a bound cover
  chickenCoop: { label: t('Chicken coop'), group: 'pet', domains: ['cover', 'binary_sensor', 'switch'], size: [1.3, 1.0], labelY: 1.4 },
  // Hose reel and tap on the outside house wall; drips while the valve is open
  hoseReel: { label: t('Hose reel'), group: 'outdoor', domains: ['valve', 'switch'], size: [0.45, 0.25], labelY: 0.9, wall: true },
  // Rain barrel; the gauge follows a bound level sensor
  rainBarrel: { label: t('Rain barrel'), group: 'outdoor', domains: ['sensor'], size: [0.6, 0.6], labelY: 1.1 },
  // Greenhouse; the roof vent opens with a bound cover, a grow light with a switch
  greenhouse: { label: t('Greenhouse'), group: 'outdoor', domains: ['sensor', 'cover', 'switch'], size: [2.5, 2.0], labelY: 2.5 },
  // Hammock on a wooden stand
  hammock: { label: t('Hammock'), group: 'outdoor', domains: [], size: [3.0, 1.0], labelY: 1.3 },
  // Patio heater; the head glows while on
  patioHeater: { label: t('Patio heater'), group: 'outdoor', domains: ['switch', 'climate'], size: [0.6, 0.6], labelY: 2.5 },
  // Fire pit; flames and warm light while on
  firePit: { label: t('Fire pit'), group: 'outdoor', domains: ['switch', 'light'], size: [1.0, 1.0], labelY: 0.6 },
  // Bird feeder on a post; birds peck while a bound sensor sees a visit
  birdFeeder: { label: t('Bird feeder'), group: 'outdoor', domains: ['binary_sensor', 'camera'], size: [0.4, 0.36], labelY: 1.9 },
  // Portable generator; it shakes and puffs exhaust while running
  generator: { label: t('Generator'), group: 'garage', domains: ['switch', 'sensor', 'binary_sensor'], size: [0.7, 0.5], labelY: 0.9 },
  // Ladder leaning against a wall, or a step ladder
  ladder: { label: t('Ladder'), group: 'garage', domains: [], size: [0.5, 0.3], labelY: 2.4, wall: true },
  // Skylight in the ceiling; it tilts open with a bound cover
  skylight: { label: t('Skylight'), group: 'structure', domains: ['cover', 'binary_sensor'], size: [0.8, 1.2], labelY: 2.75 },
  // Column from the floor to the ceiling, round or square
  column: { label: t('Column'), group: 'structure', domains: [], size: [0.35, 0.35], labelY: 2.75 },

  // Technical side of the house (kit/utility.tsx). The heat pump stands in front of a wall or freely
  heatPump: { label: t('Heat pump'), group: 'climate', domains: ['climate', 'water_heater', 'switch', 'sensor', 'binary_sensor'], size: [1.1, 0.42], labelY: 1.3, wall: true },
  ventilation: { label: t('Ventilation unit'), group: 'climate', domains: ['fan', 'climate', 'switch', 'sensor'], size: [0.6, 0.44], labelY: 2.1, wall: true },
  bufferTank: { label: t('Heat storage tank'), group: 'climate', domains: ['water_heater', 'sensor', 'climate', 'switch'], size: [0.7, 0.7], labelY: 2 },
  infraredPanel: { label: t('Infrared heating panel'), group: 'climate', domains: ['climate', 'switch'], size: [1.2, 0.04], labelY: 1.85, wall: true },
  manifold: { label: t('Heating manifold'), group: 'climate', domains: ['climate', 'valve', 'switch', 'binary_sensor'], size: [0.7, 0.12], labelY: 1.1, wall: true },
  ceilingAc: { label: t('Ceiling air conditioner'), group: 'climate', domains: ['climate', 'switch'], size: [0.86, 0.86], labelY: 2.75 },
  flowMeter: { label: t('Water / gas meter'), group: 'device', domains: ['sensor', 'binary_sensor'], size: [0.3, 0.16], labelY: 0.95, wall: true },
  waterSoftener: { label: t('Water softener'), group: 'device', domains: ['sensor', 'switch', 'binary_sensor'], size: [0.3, 0.48], labelY: 1.25 },
  waterPump: { label: t('Water pump'), group: 'device', domains: ['switch', 'sensor', 'binary_sensor'], size: [0.56, 0.36], labelY: 0.9 },
  fuseBox: { label: t('Fuse box'), group: 'device', domains: ['switch', 'sensor', 'binary_sensor'], size: [0.5, 0.12], labelY: 2.05, wall: true },
  accessPoint: { label: t('Wi-Fi access point'), group: 'device', domains: ['device_tracker', 'binary_sensor', 'switch', 'sensor', 'update'], size: [0.2, 0.2], labelY: 2.7 },
  irrigation: { label: t('Irrigation controller'), group: 'device', domains: ['valve', 'switch', 'sensor', 'binary_sensor'], size: [0.22, 0.1], labelY: 1.65, wall: true },

  // The way in (kit/entrance.tsx)
  keypad: { label: t('Keypad'), group: 'security', domains: ['lock', 'alarm_control_panel', 'event', 'sensor', 'binary_sensor'], size: [0.08, 0.04], labelY: 1.6, wall: true },
  intercom: { label: t('Video intercom'), group: 'security', domains: ['event', 'binary_sensor', 'lock', 'camera', 'button', 'switch'], size: [0.2, 0.04], labelY: 1.75, wall: true },
  parcelBox: { label: t('Parcel box'), group: 'outdoor', domains: ['lock', 'binary_sensor', 'sensor'], size: [0.54, 0.46], labelY: 1.35 },
  drivewayGate: { label: t('Driveway gate'), group: 'outdoor', domains: ['cover', 'binary_sensor', 'lock', 'switch'], size: [4, 0.2], labelY: 1.8 },
  barrier: { label: t('Barrier'), group: 'garage', domains: ['cover', 'switch', 'binary_sensor'], size: [3.2, 0.5], labelY: 1.35 },
  // Overhead like the pergola: a car fits under it
  carport: { label: t('Carport'), group: 'garage', domains: ['light', 'switch', 'sensor'], size: [3.2, 5.6], labelY: 2.75 },

  // Sound and games, small helpers (kit/leisure.tsx)
  avReceiver: { label: t('AV receiver'), group: 'media', domains: ['media_player', 'switch'], size: [0.44, 0.35], labelY: 0.4 },
  subwoofer: { label: t('Subwoofer'), group: 'media', domains: ['media_player', 'switch'], size: [0.36, 0.36], labelY: 0.6 },
  ceilingSpeaker: { label: t('Ceiling speaker'), group: 'media', domains: ['media_player', 'switch'], size: [0.23, 0.23], labelY: 2.7 },
  arcade: { label: t('Arcade machine'), group: 'media', domains: ['switch', 'binary_sensor'], size: [0.7, 0.76], labelY: 2 },
  vrHeadset: { label: t('VR headset'), group: 'media', domains: ['binary_sensor', 'switch', 'media_player'], size: [0.2, 0.22], labelY: 0.45 },
  pixelClock: { label: t('Pixel clock'), group: 'decor', domains: ['light', 'sensor', 'switch'], size: [0.21, 0.04], labelY: 0.25 },
  guitar: { label: t('Guitar'), group: 'furniture', domains: [], size: [0.42, 0.32], labelY: 1.4 },
  gameTable: { label: t('Game table'), group: 'furniture', domains: ['switch', 'binary_sensor'], size: [2.5, 1.4], labelY: 1.1 },
  weightBench: { label: t('Weight bench'), group: 'furniture', domains: [], size: [1.6, 1.5], labelY: 1.3 },
  irBlaster: { label: t('Infrared remote hub'), group: 'device', domains: ['remote', 'button', 'switch'], size: [0.09, 0.09], labelY: 0.25 },
  smartGarden: { label: t('Indoor garden'), group: 'device', domains: ['light', 'switch', 'sensor'], size: [0.42, 0.16], labelY: 0.6 },
  standMixer: { label: t('Stand mixer'), group: 'appliance', domains: ['switch', 'sensor'], size: [0.2, 0.36], labelY: 0.5 },

  // Around the house (kit/yard.tsx)
  windTurbine: { label: t('Wind turbine'), group: 'outdoor', domains: ['sensor', 'switch', 'binary_sensor'], size: [0.6, 0.6], labelY: 5.6 },
  pizzaOven: { label: t('Pizza oven'), group: 'outdoor', domains: ['switch', 'climate', 'sensor'], size: [1.06, 1.1], labelY: 1.95 },
  beehive: { label: t('Beehive'), group: 'outdoor', domains: ['sensor', 'binary_sensor'], size: [1.3, 0.75], labelY: 2 },
  well: { label: t('Well'), group: 'outdoor', domains: ['switch', 'sensor'], size: [1.24, 1.24], labelY: 2.35 },
  flagpole: { label: t('Flagpole'), group: 'outdoor', domains: [], size: [0.32, 0.32], labelY: 5.3 },
  satelliteDish: { label: t('Satellite dish'), group: 'outdoor', domains: ['binary_sensor', 'device_tracker', 'sensor'], size: [0.76, 0.6], labelY: 1.45 },
  basketballHoop: { label: t('Basketball hoop'), group: 'outdoor', domains: ['binary_sensor'], size: [1.26, 1.14], labelY: 4 },
  snowman: { label: t('Snowman'), group: 'outdoor', domains: [], size: [0.72, 0.72], labelY: 1.7 },
  tractor: { label: t('Tractor'), group: 'garage', domains: ['device_tracker', 'binary_sensor', 'switch'], size: [1.8, 3.4], labelY: 2.7 },
  caravan: { label: t('Motorhome / caravan'), group: 'garage', domains: ['device_tracker', 'switch', 'sensor', 'binary_sensor'], size: [2.3, 6.2], labelY: 3.1 },
  eScooter: { label: t('Electric scooter'), group: 'garage', domains: ['device_tracker', 'switch', 'binary_sensor', 'sensor'], size: [0.46, 1.16], labelY: 1.4 },
}

/** Power strip: outlets 7 cm apart; a 2 cm cap on the left, a 6 cm main switch on the right. */
export const STRIP_PITCH = 0.07
export const stripWidth = (n: number) => Math.round((0.08 + n * STRIP_PITCH) * 100) / 100
/** Power strip sizes (number of outlets) */
export const STRIP_SIZES = [2, 3, 4, 5, 6, 8]
/** Height of the center of a wall-mounted power strip above the floor (with Item.y offset 0; same as rules.ts > WALL_SPAN). */
export const STRIP_WALL_Y = 0.3

/** Desk / cabinet top colors (name, hex). Match the 3D palette; kept here because the UI uses them too. */
export const TOP_COLORS: [string, string][] = [
  [t('White'), '#ffffff'],
  [t('Light oak'), '#dcb98c'],
  [t('Walnut'), '#8a5a3b'],
  [t('Birch'), '#ecdcc4'],
  [t('Anthracite'), '#3a3f5c'],
  [t('Black'), '#1f2440'],
]
/** Body colors: drawers, legs, cabinet, panel, frame. */
export const BODY_COLORS: [string, string][] = [
  [t('White'), '#ffffff'],
  [t('Cashmere'), '#e2dcd2'],
  [t('Gray'), '#c3c8dc'],
  [t('Sage'), '#93a195'],
  [t('Anthracite'), '#3b4148'],
  [t('Black'), '#1f2440'],
  [t('Light oak'), '#dcb98c'],
  [t('Walnut'), '#8a5a3b'],
  [t('Blue'), '#3f56e0'],
  [t('Mint'), '#8fd8bd'],
]

/** Worktops of a kitchen: the colors of tables, and stone, marble, concrete and steel (scene/kit/palette.ts > LOOK_OF) */
export const WORKTOP_COLORS: [string, string][] = [
  [t('Light stone'), '#efece7'],
  [t('Marble'), '#f1f0ed'],
  [t('Gray stone'), '#a5a49f'],
  [t('Black stone'), '#2a2c30'],
  [t('Concrete'), '#b6b2ab'],
  [t('Steel'), '#b9bdc2'],
  ...TOP_COLORS,
]
/** Fronts of a kitchen */
export const KITCHEN_COLORS: [string, string][] = [
  [t('White'), '#ffffff'],
  [t('Cream'), '#efe7d9'],
  [t('Cashmere'), '#e2dcd2'],
  [t('Gray'), '#c3c8dc'],
  [t('Taupe'), '#a2968a'],
  [t('Sage'), '#93a195'],
  [t('Forest green'), '#3f5747'],
  [t('Navy'), '#30405a'],
  [t('Anthracite'), '#3b4148'],
  [t('Black'), '#1f2440'],
  [t('Light oak'), '#dcb98c'],
  [t('Walnut'), '#8a5a3b'],
]

/** Upholstery and bedding: fabrics and two leathers (scene/kit/palette.ts > LOOK_OF knows which is which) */
export const FABRIC_COLORS: [string, string][] = [
  [t('Slate'), '#636c78'],
  [t('Linen'), '#e3dccf'],
  [t('Cream'), '#ece5d8'],
  [t('Sage'), '#9aa695'],
  [t('Terracotta'), '#b8654a'],
  [t('Mustard'), '#c9993f'],
  [t('Navy'), '#2f3f5c'],
  [t('Charcoal'), '#3a3d43'],
  [t('Caramel leather'), '#a9693f'],
  [t('Black leather'), '#2f3136'],
]
const BEDDING_COLORS: [string, string][] = [[t('Dusty blue'), '#93a3ae'], ...FABRIC_COLORS.filter(([, hex]) => hex !== '#a9693f' && hex !== '#2f3136')]

/** Door leaves; without a choice interior doors are oak, the front door anthracite */
export const DOOR_COLORS: [string, string][] = [
  [t('Light oak'), '#dcb98c'],
  [t('Walnut'), '#8a5a3b'],
  [t('White'), '#ffffff'],
  [t('Cashmere'), '#e2dcd2'],
  [t('Sage'), '#93a195'],
  [t('Anthracite'), '#3b4148'],
  [t('Black'), '#1f2440'],
  [t('Red'), '#9b3b34'],
]
/** Window frames */
/** White goods: washer, dryer, dishwasher */
export const APPLIANCE_COLORS: [string, string][] = [
  [t('White'), '#f7f5f1'],
  [t('Steel'), '#a9adb2'],
  [t('Anthracite'), '#3b4148'],
  [t('Black'), '#26282c'],
]
export const FRAME_COLORS: [string, string][] = [
  [t('White'), '#ffffff'],
  [t('Anthracite'), '#3b4148'],
  [t('Black'), '#1f2440'],
  [t('Light oak'), '#dcb98c'],
  [t('Walnut'), '#8a5a3b'],
]
/** Shading on the outside of a window (Item.variant of a window, kit/shutters.tsx) and its color when none is chosen */
export const OUTER_SHADES = ['shutter', 'louver', 'hinged'] as const
export const isOuterShade = (variant?: string) => (OUTER_SHADES as readonly string[]).includes(variant ?? '')
export const OUTER_SHADE_COLOR = { shutter: '#5a6068', louver: '#a7abae', hinged: '#5b6f5a' }
const SHUTTER_COLORS: [string, string][] = [
  [t('White'), '#ffffff'],
  [t('Silver'), '#a7abae'],
  [t('Gray'), '#5a6068'],
  [t('Anthracite'), '#3b4148'],
  [t('Green'), '#5b6f5a'],
  [t('Blue'), '#4f6f8c'],
  [t('Walnut'), '#8a5a3b'],
]
/** Lamp bodies */
export const LAMP_COLORS: [string, string][] = [
  [t('Black'), '#26282c'],
  [t('White'), '#f1f1ed'],
  [t('Brass'), '#b59a56'],
  [t('Copper'), '#b87333'],
  [t('Nickel'), '#b8bcc8'],
  [t('Sage'), '#93a195'],
  [t('Terracotta'), '#c4704f'],
]

/** Bright accent colors (like the stripes of the gaming chair). */
export const ACCENT_COLORS: [string, string][] = [
  [t('Anthracite'), '#3b4148'],
  [t('White'), '#ffffff'],
  [t('Sage'), '#93a195'],
  [t('Navy'), '#2f4566'],
  [t('Terracotta'), '#c4704f'],
  [t('Red'), '#e2564b'],
  [t('Orange'), '#f0a63a'],
  [t('Green'), '#2fbf71'],
  [t('Blue'), '#3f56e0'],
  [t('Purple'), '#8f6cf0'],
]

/** HomePod colors: the HomePod in white and midnight; the mini also in blue, yellow, orange. */
export const HOMEPOD_COLORS: [string, string][] = [
  [t('White'), '#efeeea'],
  [t('Midnight'), '#2c2f37'],
  [t('Blue'), '#5d7fa8'],
  [t('Yellow'), '#ecd27f'],
  [t('Orange'), '#e2895a'],
]

/**
 * Rug: shape Item.variant, width Item.len, length Item.len2 (a round rug is a circle when they are equal, an oval
 * otherwise; on a hide, the outline of the skin).
 */
export const RUG_SHAPES: [string, string][] = [
  ['rect', t('Rectangle')],
  ['round', t('Round')],
  ['cowhide', t('Cowhide')],
  ['zebra', t('Zebra hide')],
  ['sheep', t('Sheepskin')],
]
/** Doormat types (Item.variant) and colors (Item.body) */
export const DOORMAT_KINDS: [string, string][] = [
  ['coir', t('Coir')],
  ['rubber', t('Rubber')],
  ['welcome', t('Welcome')],
  ['striped', t('Striped')],
]
export const DOORMAT_COLORS: [string, string][] = [
  ['#b08452', t('Natural')],
  ['#4a4f5c', t('Anthracite')],
  ['#2f3f73', t('Navy')],
  ['#7a2f3a', t('Burgundy')],
  ['#3f6a4f', t('Green')],
]

/** Rug colors: the ground of plain and round rugs, the spots of a cowhide, the stripes of a zebra hide, the wool of a sheepskin. */
export const RUG_COLORS: [string, string][] = [
  [t('Linen'), '#ddd6ca'],
  [t('Cream'), '#eee3cc'],
  [t('Gray'), '#bfc3cf'],
  [t('Anthracite'), '#3b3f4b'],
  [t('Brown'), '#6e4b33'],
  [t('Terracotta'), '#c4714d'],
  [t('Sage'), '#a6bc9d'],
  [t('Navy'), '#34416c'],
  [t('Lilac'), '#dfe4ff'],
]
/** Without a chosen color: plain rugs linen, hides in their natural color. */
export const RUG_DEFAULT: Record<string, string> = { rect: '#ddd6ca', round: '#ddd6ca', cowhide: '#2b2421', zebra: '#22201d', sheep: '#f2ede2' }

/** Blade and body colors of the ceiling fan. */
export const FAN_BLADE_COLORS: [string, string][] = [
  [t('Light wood'), '#c9a27a'],
  [t('Walnut'), '#7a5236'],
  [t('White'), '#f4f4f6'],
  [t('Black'), '#2a2c33'],
]
export const FAN_BODY_COLORS: [string, string][] = [
  [t('White'), '#f4f4f6'],
  [t('Black'), '#2a2c33'],
  [t('Nickel'), '#b8bcc8'],
  [t('Bronze'), '#8a6a4a'],
]

/** Pastel colors of pet items (bed, bowl base, litter box, cat tree; kit/pets.tsx). */
export const PET_COLORS: [string, string][] = [
  [t('Sand'), '#c9c2b7'],
  [t('Sage'), '#93a195'],
  [t('Anthracite'), '#3b4148'],
  [t('Stone'), '#c9c5bc'],
  [t('Lilac'), '#c9c2ee'],
  [t('Blue'), '#9fb0e8'],
  [t('Coral'), '#ff8a7a'],
  [t('Mint'), '#bfe3d4'],
  [t('Cream'), '#efe4cf'],
  [t('Gray'), '#c3c8dc'],
  [t('Pink'), '#f2b8c6'],
]

/** Kinds with color and option settings: which settings are shown. */
export const OPTIONS: Partial<
  Record<
    ItemKind,
    {
      top?: string
      body?: string
      /** Another list for the top colors (default TOP_COLORS) and the colors in effect when none is chosen */
      topList?: [string, string][]
      topDef?: string
      /** The variant that has a second color at all (default: every one) */
      topFor?: string
      bodyDef?: string
      /** Another list for the body colors (default BODY_COLORS) */
      bodyList?: [string, string][]
      /** Variants with a body color row of their own: label, colors, the one in effect when none is chosen */
      bodyBy?: Record<string, { label: string; list: [string, string][]; def: string }>
      drawers?: boolean
      shape?: boolean
      corner?: boolean
      variants?: [string, string][]
      variantLabel?: string
      /** Variant in effect when none is chosen (else the first) */
      variantDef?: string
      /** Length per variant (Item.len): a power strip's length changes with its outlet count, and so does its footprint */
      variantLen?: Record<string, number>
      /** Second size per variant (Item.len2): the stairs' length changes with their shape */
      variantLen2?: Record<string, number>
      /** Short note below the settings section of the card */
      note?: string
      /** LED options (Item.led value, label); the first is "none" */
      led?: [NonNullable<Item['led']>, string][]
      ledLabel?: string
      ledHint?: string
      /** Label of the picker for the entity driving the LED (bound separately on the card) */
      ledEntityLabel?: string
    }
  >
> = {
  kitchenCounter: {
    variantLabel: t('Shape'),
    variants: [
      ['straight', t('Straight')],
      ['lLeft', t('L (left corner)')],
      ['lRight', t('L (right corner)')],
      ['u', t('U (both corners)')],
    ],
    led: [
      ['none', t('None')],
      ['under', t('Under wall cabinets')],
      ['plinth', t('Plinth')],
    ],
    ledHint: t('Pick the light or plug that drives the LED below: the LED lights up with it and takes its color.'),
    ledEntityLabel: t('Entity driving the LED'),
    top: t('Counter color'),
    topList: WORKTOP_COLORS,
    topDef: '#efece7',
    body: t('Cabinet color'),
    bodyList: KITCHEN_COLORS,
    bodyDef: '#93a195',
    note: t('Bind an oven, a hob or a dishwasher to it and the one built in shows when it runs; with several of them their names tell which is which.'),
  },
  kitchenIsland: {
    top: t('Counter color'),
    topList: WORKTOP_COLORS,
    topDef: '#efece7',
    body: t('Cabinet color'),
    bodyList: KITCHEN_COLORS,
    bodyDef: '#93a195',
    note: t('The cabinets face the front; the worktop overhangs at the back so bar stools fit under it. Bind the dishwasher plug or sensor to show when it runs.'),
  },
  wallCabinet: {
    variantLabel: t('Height'),
    variants: [
      ['normal', t('Standard')],
      ['high', t('Up to the ceiling')],
    ],
    variantDef: 'normal',
    led: [
      ['none', t('None')],
      ['under', t('Below it')],
    ],
    ledHint: t('Pick the light or plug that drives the LED below: the LED lights up with it and takes its color.'),
    ledEntityLabel: t('Entity driving the LED'),
    body: t('Cabinet color'),
    bodyList: KITCHEN_COLORS,
    bodyDef: '#e2dcd2',
  },
  cookerHood: {
    variantLabel: t('Type'),
    variants: [
      ['chimney', t('Chimney')],
      ['slanted', t('Slanted glass')],
      ['box', t('In a cabinet')],
    ],
    variantDef: 'chimney',
    body: t('Color'),
    bodyList: APPLIANCE_COLORS,
    bodyDef: '#26282c',
    note: t('Bind the fan and the light of the hood: steam rises into it while the fan runs, and its light shines on the hob.'),
  },
  sink: { top: t('Counter color'), topList: WORKTOP_COLORS, topDef: '#efece7', body: t('Cabinet color'), bodyList: KITCHEN_COLORS, bodyDef: '#93a195' },
  tv: {
    variantLabel: t('Placement'),
    variants: [
      ['stand', t('On a unit / table')],
      ['wall', t('On the wall')],
    ],
    variantDef: 'stand',
    ledLabel: t('TV backlight'),
    ledEntityLabel: t('Backlight entity'),
    led: [
      ['none', t('None')],
      ['back', t('Yes')],
    ],
    ledHint: t('The TV follows its own entity (the bindings above), the backlight follows the light chosen here. Without one it glows like Ambilight while the TV is on.'),
  },
  // The leaf of a hinged door; without a choice an interior door is oak and the front door anthracite
  door: { body: t('Door color'), bodyList: DOOR_COLORS },
  window: {
    variantLabel: t('Curtain or shutter'),
    variants: [
      ['curtain', t('Drapes')],
      ['roller', t('Roller blind')],
      ['zebra', t('Zebra blind')],
      ['blinds', t('Venetian blind')],
      ['shutter', t('Roller shutter (outside)')],
      ['louver', t('Venetian blind (outside)')],
      ['hinged', t('Hinged shutters (outside)')],
      ['none', t('None')],
    ],
    variantDef: 'curtain',
    top: t('Frame color'),
    topList: FRAME_COLORS,
    topDef: '#3b4148',
    bodyBy: {
      shutter: { label: t('Shutter color'), list: SHUTTER_COLORS, def: OUTER_SHADE_COLOR.shutter },
      louver: { label: t('Blind color'), list: SHUTTER_COLORS, def: OUTER_SHADE_COLOR.louver },
      hinged: { label: t('Shutter color'), list: SHUTTER_COLORS, def: OUTER_SHADE_COLOR.hinged },
    },
    body: t('Curtain color'),
    bodyList: FABRIC_COLORS.filter(([, hex]) => hex !== '#a9693f' && hex !== '#2f3136').concat([[t('White'), '#ffffff'], [t('Lilac'), '#dfe4ff']]),
    bodyDef: '#e3dccf',
    note: t('Bind the curtain motor (Home Assistant cover) to this window: its open percentage (current_position) opens and closes the curtain; the slat angle of a venetian blind and the stripe alignment of a zebra blind follow current_tilt_position. With a window sensor bound, the sash opens.'),
  },
  // Three seats, a two-seat loveseat or an L-shaped sectional (corner left or right, model/sofa.ts): the width (Item.len)
  // changes with it; people.ts and pets.ts take the seats from model/sofa.ts > sofaSeats
  sofa: {
    variantLabel: t('Seats'),
    variants: [
      ['3', t('3 seats')],
      ['2', t('2 seats')],
      ['lLeft', t('L (left corner)')],
      ['lRight', t('L (right corner)')],
    ],
    variantDef: '3',
    variantLen: { 3: 2.2, 2: 1.6, lLeft: 2.6, lRight: 2.6 },
    body: t('Upholstery'),
    bodyList: FABRIC_COLORS,
    bodyDef: '#636c78',
  },
  armchair: { body: t('Upholstery'), bodyList: FABRIC_COLORS, bodyDef: '#a9693f' },
  chair: { body: t('Upholstery'), bodyList: FABRIC_COLORS, bodyDef: '#e3dccf' },
  coffeeTable: { top: t('Top color'), topDef: '#8a5a3b' },
  roundTable: { top: t('Top color'), topDef: '#dcb98c' },
  diningTable: { top: t('Top color'), topDef: '#dcb98c' },
  nightstand: { top: t('Body color'), topDef: '#dcb98c', body: t('Drawer color'), bodyDef: '#e2dcd2' },
  bookshelf: { body: t('Frame color'), bodyDef: '#dcb98c', top: t('Back color'), topList: BODY_COLORS, topDef: '#e2dcd2' },
  shoeCabinet: { top: t('Top color'), topDef: '#dcb98c', body: t('Front color'), bodyDef: '#e2dcd2' },
  washbasin: { body: t('Cabinet color'), bodyDef: '#dcb98c' },
  bed: {
    // Single, double or king size: the width (Item.len); from 1.3 m two people sleep in it (people.ts)
    variantLabel: t('Size'),
    variants: [
      ['single', t('Single bed')],
      ['double', t('Double bed')],
      ['king', t('King-size bed')],
    ],
    variantDef: 'double',
    variantLen: { single: 1, double: 1.7, king: 2 },
    top: t('Frame color'),
    topDef: '#dcb98c',
    body: t('Bedding color'),
    bodyList: BEDDING_COLORS,
    bodyDef: '#93a3ae',
    ledLabel: t('Headboard light'),
    ledEntityLabel: t('Headboard light entity'),
    led: [
      ['none', t('None')],
      ['strip', t('Strip')],
      ['back', t('From behind')],
    ],
    ledHint: t("Pick the light or plug that drives the headboard light below: it lights up with it and takes the light's color. Strip is a horizontal LED on the front of the headboard; from behind is a hidden light washing the wall."),
  },
  diffuser: {
    body: t('Body'),
    bodyList: [
      [t('Light wood'), '#d9a066'],
      [t('Dark wood'), '#8a5634'],
      [t('White'), '#f4f2ee'],
    ],
    bodyDef: '#d9a066',
    ledLabel: t('Light'),
    ledEntityLabel: t('Light entity'),
    led: [
      ['none', t('None')],
      ['strip', t('Ring strip')],
    ],
    ledHint: t("Pick the diffuser's light (like \"Diffuser Light\") separately: the ring strip around the body lights up with it and takes its color, and so does the mist. Without one, the first light bound to the diffuser."),
  },
  utilityLight: {
    variantLabel: t('Fixture style'),
    variants: [
      ['fluorescent1', t('Fluorescent · 1 tube')],
      ['fluorescent2', t('Fluorescent · 2 tubes')],
      ['fluorescent4', t('Fluorescent · 4 tubes')],
      ['ledBatten', t('LED batten')],
      ['ledShop2', t('LED shop · 2 tubes')],
      ['ledShop4', t('LED shop · 4 tubes')],
    ],
    variantDef: 'fluorescent2',
  },
  downlight: {
    variantLabel: t('Light spread'),
    variants: [
      ['spot', t('Spot')],
      ['omni', t('All directions')],
    ],
    variantDef: 'spot',
    note: t('Spot casts a cone of light downward (set its angle below); all directions lights the whole room like a pendant light.'),
  },
  console: { note: t("Bind the console's media player or plug: while it is on, the PlayStation's blue light strip or the Xbox logo lights up.") },
  robotVacuum: { body: t('Color'), bodyList: [[t('White'), '#f4f4f2'], [t('Black'), '#2a2c33']], bodyDef: '#f4f4f2' },
  lawnMower: {
    body: t('Color'),
    bodyList: [
      [t('White'), '#e9eaec'],
      [t('Gray'), '#8f949b'],
      [t('Orange'), '#e0702e'],
      [t('Green'), '#3f7f45'],
    ],
    bodyDef: '#e9eaec',
  },
  stickVacuum: {
    body: t('Body color'),
    bodyList: [
      [t('Red'), '#c8323c'],
      [t('Purple'), '#7a4fc4'],
      [t('Yellow'), '#e6b52e'],
      [t('Blue'), '#3d6fd6'],
      [t('Nickel'), '#b8bcc8'],
    ],
    bodyDef: '#c8323c',
    note: t("Bind the dock's plug or the vacuum's own entity: the dock's light glows blue while charging. While the vacuum entity is cleaning, the vacuum is not shown on the dock."),
  },
  deskCamera: {
    body: t('Color'),
    bodyList: [
      [t('White'), '#f4f4f6'],
      [t('Black'), '#26282f'],
    ],
    bodyDef: '#f4f4f6',
    note: t('Bind the camera or its plug: when on, its light glows green (red while recording or streaming live) and the head slowly pans left and right. With the privacy mode switch bound too, the lens turns down while it is on.'),
  },
  waterDispenser: { variantLabel: t('Water bottle'), variants: [['top', t('On top')], ['bottom', t('At the bottom (in the cabinet)')]] },
  powerStrip: {
    variantLabel: t('Outlets'),
    variants: [
      ['2', tn(2, '{count} outlet', '{count} outlets')],
      ['3', tn(3, '{count} outlet', '{count} outlets')],
      ['4', tn(4, '{count} outlet', '{count} outlets')],
      ['5', tn(5, '{count} outlet', '{count} outlets')],
      ['6', tn(6, '{count} outlet', '{count} outlets')],
      ['8', tn(8, '{count} outlet', '{count} outlets')],
    ],
    variantDef: '5',
    variantLen: Object.fromEntries(STRIP_SIZES.map((n) => [n, stripWidth(n)])),
    note: t('Bind the switch of each outlet of the smart power strip: they go to outlets 1, 2, 3 in binding order, and the light of an outlet that is on glows. With a single switch bound, all of them light up together.'),
  },
  mirror: { variantLabel: t('Type'), variants: [['tall', t('Full-length mirror')], ['small', t('Small round')]], body: t('Frame color') },
  rug: {
    variantLabel: t('Shape'),
    variants: RUG_SHAPES,
    variantDef: 'rect',
    body: t('Color'),
    bodyList: RUG_COLORS,
    note: t('A round rug is a circle when width and length are equal, an oval otherwise. On hides the color is that of the spots (cow), the stripes (zebra) or the wool (sheep).'),
  },
  doormat: { variantLabel: t('Type'), variants: DOORMAT_KINDS, variantDef: 'coir', body: t('Color'), bodyList: DOORMAT_COLORS, note: t('Set its width and length with the sliders; it can be walked on and placed in front of a door.') },
  ceilingFan: {
    variantLabel: t('Blades'),
    variants: [
      ['3', tn(3, '{count} blade', '{count} blades')],
      ['4', tn(4, '{count} blade', '{count} blades')],
      ['5', tn(5, '{count} blade', '{count} blades')],
    ],
    variantDef: '3',
    top: t('Blade color'),
    topList: FAN_BLADE_COLORS,
    topDef: '#c9a27a',
    body: t('Body color'),
    bodyList: FAN_BODY_COLORS,
    bodyDef: '#f4f4f6',
    ledLabel: t('Light'),
    ledEntityLabel: t('Light entity'),
    led: [
      ['none', t('None')],
      ['under', t('Yes')],
    ],
    ledHint: t("Pick the fan's light separately: the bowl under the blades lights up with it and lights the room like a pendant light. Without one, the first light bound to the fan."),
    note: t("Bind the fan's own entity (fan) or its plug: while it is on the blades spin, faster at a higher percentage."),
  },
  washer: { body: t('Color'), bodyList: APPLIANCE_COLORS, bodyDef: '#f7f5f1' },
  dryer: { body: t('Color'), bodyList: APPLIANCE_COLORS, bodyDef: '#f7f5f1' },
  dishwasher: {
    variantLabel: t('Type'),
    variants: [
      ['free', t('Freestanding')],
      ['built', t('Built-in')],
    ],
    variantDef: 'free',
    body: t('Color'),
    bodyList: APPLIANCE_COLORS,
    bodyDef: '#a9adb2',
    bodyBy: { built: { label: t('Cabinet color'), list: KITCHEN_COLORS, def: '#93a195' } },
    top: t('Counter color'),
    topList: WORKTOP_COLORS,
    topDef: '#efece7',
    topFor: 'built',
  },
  oven: {
    variantLabel: t('Placement'),
    variants: [['under', t('Under the counter')], ['tall', t('Tall unit (eye level)')]],
    body: t('Cabinet color'),
    bodyList: KITCHEN_COLORS,
    bodyDef: '#e2dcd2',
    top: t('Counter color'),
    topList: WORKTOP_COLORS,
    topDef: '#efece7',
    topFor: 'under',
  },
  tallCabinet: {
    variantLabel: t('Type'),
    variants: [
      ['pantry', t('Pantry')],
      ['oven', t('Oven and microwave')],
      ['fridge', t('Fridge')],
      ['coffee', t('Coffee machine')],
      ['wine', t('Wine fridge')],
      ['glass', t('Glass door')],
      ['shelf', t('Open shelves')],
    ],
    variantDef: 'pantry',
    body: t('Cabinet color'),
    bodyList: KITCHEN_COLORS,
    bodyDef: '#e2dcd2',
    note: t('Its doors open like the kitchen cabinets and things can go on its shelves. Bind the oven to see the oven column glow while it is on.'),
  },
  desk: { top: t('Top color'), topDef: '#dcb98c', body: t('Leg and drawer color'), drawers: true },
  gamingChair: { body: t('Seat color'), bodyDef: '#1f2440', top: t('Stripe color'), topList: ACCENT_COLORS, topDef: '#e2564b' },
  // The diagonal of the picture on the wall in inches (kit/laser.tsx)
  laserProjector: { variantLabel: t('Picture size'), variants: [['80', '80"'], ['100', '100"'], ['120', '120"']], variantDef: '100', body: t('Color'), bodyDef: '#2f3138' },
  tvUnit: { top: t('Door color'), topList: BODY_COLORS, topDef: '#e2dcd2', body: t('Body color'), bodyDef: '#8a5a3b' },
  drawerUnit: { top: t('Top color'), body: t('Body color') },
  wardrobe: { top: t('Door color'), topList: BODY_COLORS, topDef: '#e2dcd2', body: t('Body color') },
  wardrobeSingle: { top: t('Door color'), topList: BODY_COLORS, topDef: '#e2dcd2', body: t('Body color') },
  dresser: { top: t('Top color'), topDef: '#dcb98c', body: t('Body color') },
  shower: { shape: true, corner: true },
  fishbowl: {},
  homepod: {
    variantLabel: t('Model'),
    variants: [
      ['mini', 'HomePod mini'],
      ['full', 'HomePod'],
    ],
    variantDef: 'mini',
    body: t('Color'),
    bodyList: HOMEPOD_COLORS,
    bodyDef: '#efeeea',
    note: t('Bind the HomePod media player in Home Assistant (Apple TV integration): while playing, music notes rise from it and a colored wave spins on the touch surface, stronger as the volume goes up; it fades when paused.'),
  },
  // Lamps: the model and the color of its body (kit/lamps.tsx)
  pendant: {
    variantLabel: t('Model'),
    variants: [
      ['dome', t('Dome')],
      ['globe', t('Globe')],
      ['cluster', t('Three globes')],
      ['ring', t('LED ring')],
      ['bar', t('LED bar')],
      ['rattan', t('Rattan')],
    ],
    variantDef: 'dome',
    body: t('Fixture color'),
    bodyList: LAMP_COLORS,
    bodyDef: '#26282c',
  },
  floorLamp: {
    variantLabel: t('Model'),
    variants: [
      ['shade', t('Fabric shade')],
      ['tripod', t('Tripod')],
      ['column', t('LED column')],
      ['uplight', t('Uplighter')],
    ],
    variantDef: 'shade',
    body: t('Fixture color'),
    bodyList: LAMP_COLORS,
    bodyDef: '#26282c',
  },
  deskLamp: {
    variantLabel: t('Model'),
    variants: [
      ['led', t('LED arm')],
      ['classic', t('Classic')],
    ],
    variantDef: 'led',
    body: t('Fixture color'),
    bodyList: LAMP_COLORS,
    bodyDef: '#26282c',
  },
  trackLight: { body: t('Fixture color'), bodyList: LAMP_COLORS, bodyDef: '#26282c' },
  mirrorLight: { body: t('Frame color'), bodyList: LAMP_COLORS, bodyDef: '#26282c' },
  // A camera's housing; all of them look the way the item faces
  camera: {
    variantLabel: t('Model'),
    variants: [
      ['bullet', t('Bullet')],
      ['turret', t('Turret')],
      ['dome', t('Dome')],
      ['ptz', t('Pan and tilt')],
    ],
    variantDef: 'bullet',
    body: t('Color'),
    bodyList: [
      [t('White'), '#f4f4f6'],
      [t('Black'), '#26282f'],
    ],
    bodyDef: '#f4f4f6',
    note: t('Bind the camera: a click on it shows its live picture. Its light glows green while it watches and red while it records or streams.'),
  },
  wallLight: {
    variantLabel: t('Type'),
    variants: [
      ['indoor', t('Indoor wall light')],
      ['traditional', t('Traditional lantern')],
      ['modern', t('Modern lantern')],
      ['farmhouse', t('Farmhouse lantern')],
      ['gooseneck', t('Gooseneck')],
      ['upDown', t('Up/down sconce')],
      ['bulkhead', t('Bulkhead')],
    ],
    variantDef: 'indoor',
    body: t('Fixture color'),
    bodyDef: '#26282c',
    bodyList: [
      [t('Black'), '#26282c'],
      [t('Dark bronze'), '#594237'],
      [t('White'), '#f1f1ed'],
      [t('Silver'), '#a6a9ad'],
      [t('Brass'), '#b59a56'],
      [t('Copper'), '#b87333'],
    ],
  },
  ceilingLight: { variantLabel: t('Shape'), variants: [['round', t('Round')], ['square', t('Square')]], variantDef: 'round' },
  tableLamp: {
    variantLabel: t('Model'),
    variants: [
      ['classic', t('Classic')],
      ['globe', t('Globe')],
      ['mushroom', t('Mushroom')],
    ],
    variantDef: 'classic',
    top: t('Shade color'),
    topList: [
      [t('Cream'), '#f3e7cf'],
      [t('White'), '#ffffff'],
      [t('Gray'), '#c3c8dc'],
      [t('Mustard'), '#e2b450'],
      [t('Sage'), '#a6bc9d'],
    ],
    topDef: '#f3e7cf',
    body: t('Stand color'),
    bodyList: LAMP_COLORS,
  },
  speaker: {
    variantLabel: t('Model'),
    variants: [
      ['echo', t('Cylinder (Echo)')],
      ['nest', t('Dome (Nest)')],
      ['sonos', t('Column (Sonos)')],
    ],
    variantDef: 'echo',
    body: t('Color'),
    bodyList: [
      [t('Charcoal'), '#3a3f4b'],
      [t('White'), '#f2f2ee'],
      [t('Blue gray'), '#7d8aa3'],
    ],
    note: t("Bind the speaker's media player: while playing, its light glows and music notes rise."),
  },
  computer: {
    variantLabel: t('Model'),
    variants: [
      ['tower', t('Tower')],
      ['mini', 'Mac mini'],
      ['laptop', t('Laptop')],
      ['imac', 'iMac'],
    ],
    variantDef: 'tower',
    variantLen: { tower: 0.25, mini: 0.2, laptop: 0.34, imac: 0.56 },
    note: t("Bind the computer's Ping sensor (Home Assistant > Ping, e.g. \"Mac\") or its plug: while the computer is on the network, its screen and lights are on. Bind the same sensor as an extra to the monitor on the desk and the monitor turns on with the computer."),
  },
  smokeDetector: {
    variantLabel: t('Type'),
    variants: [
      ['smoke', t('Smoke')],
      ['co', t('Carbon monoxide')],
      ['gas', t('Gas')],
    ],
    variantDef: 'smoke',
    note: t("Bind the detector's binary sensor (smoke, gas, carbon_monoxide): it flashes red when it detects something."),
  },
  printer: {
    variantLabel: t('Type'),
    variants: [
      ['paper', t('Paper printer')],
      ['3d', t('3D printer')],
    ],
    variantDef: 'paper',
    top: t('Filament color'),
    topList: ACCENT_COLORS,
  },
  fireplace: { top: t('Frame color'), topDef: '#dcb98c', note: t("Bind the fireplace's plug, climate or light entity: the flames burn while it is on.") },
  tree: {
    variantLabel: t('Type'),
    variants: [
      ['oak', t('Deciduous')],
      ['birch', t('Birch')],
      ['maple', t('Maple')],
      ['blossom', t('Cherry blossom')],
      ['fruit', t('Apple tree')],
      ['olive', t('Olive')],
      ['palm', t('Palm')],
      ['pine', t('Pine')],
      ['cypress', t('Cypress')],
    ],
    variantDef: 'oak',
  },
  bush: { variantLabel: t('Form'), variants: [['round', t('Round bush')], ['hedge', t('Hedge')]], variantDef: 'round' },
  flowerBed: { variantLabel: t('Edging'), variants: [['wood', tc('material', 'Wood')], ['stone', t('Stone')]], variantDef: 'wood' },
  lounger: {
    body: t('Cushion color'),
    bodyList: [
      [t('Linen'), '#ddd6ca'],
      [t('Cream'), '#eee3cc'],
      [t('Navy'), '#34416c'],
      [t('Terracotta'), '#c4714d'],
      [t('Sage'), '#a6bc9d'],
      [t('Lilac'), '#dfe4ff'],
    ],
    bodyDef: '#ddd6ca',
  },
  mailbox: { variantLabel: t('Type'), variants: [['modern', t('Modern')], ['classic', t('Classic')]], variantDef: 'modern', body: t('Color'), bodyList: ACCENT_COLORS, bodyDef: '#3b4148' },
  toolWall: { body: t('Board color'), bodyDef: '#e2c08f' },
  gardenLight: {
    variantLabel: t('Model'),
    variants: [
      ['post', t('Traditional lantern')],
      ['bollard', t('Modern bollard')],
      ['mushroom', t('Mushroom light')],
      ['contemporary', t('Contemporary LED')],
      ['tiered', t('Tiered pagoda')],
      ['pagoda', t('Garden pagoda lantern')],
      ['spike', t('Ground spot')],
    ],
    variantDef: 'post',
    body: t('Fixture color'),
    bodyDef: '#2c3140',
    bodyList: [
      [t('Black'), '#26282c'],
      [t('Dark bronze'), '#594237'],
      [t('White'), '#f1f1ed'],
      [t('Silver'), '#a6a9ad'],
      [t('Brass'), '#b59a56'],
      [t('Copper'), '#b87333'],
    ],
  },
  grill: { variantLabel: t('Model'), variants: [['kettle', t('Kettle grill')], ['gas', t('Gas grill')]], variantDef: 'kettle' },
  parasol: {
    body: t('Fabric color'),
    bodyList: [
      [t('Cream'), '#f4efe6'],
      [t('Navy'), '#34416c'],
      [t('Terracotta'), '#c4714d'],
      [t('Sage'), '#a6bc9d'],
      [t('White'), '#ffffff'],
    ],
    bodyDef: '#f4efe6',
  },
  gate: { variantLabel: t('Material'), variants: [['slats', t('Horizontal boards')], ['wood', tc('material', 'Wood')], ['metal', t('Metal')]], variantDef: 'slats', note: t("Bind the gate's motor (cover), lock or door sensor: the gate swings open while it is open.") },
  fence: {
    variantLabel: t('Type'),
    variants: [
      ['slats', t('Horizontal boards')],
      ['wood', tc('material', 'Wood')],
      ['metal', t('Metal')],
      ['glass', t('Glass railing')],
      ['hedge', t('Hedge')],
    ],
    variantDef: 'slats',
  },
  awning: {
    body: t('Stripe color'),
    bodyList: [
      [t('Anthracite'), '#3b4148'],
      [t('Terracotta'), '#c4714d'],
      [t('Sage'), '#93a195'],
      [t('Gray'), '#8d93ae'],
      [t('Blue'), '#3f56e0'],
      [t('Green'), '#2fbf71'],
    ],
    bodyDef: '#3b4148',
    note: t("Bind the awning's motor (cover): it extends as far as it is open."),
  },
  pool: { note: t("Bind the pool pump's plug, the pool light, heater or water temperature sensor: the water ripples while the pump runs, and the light lights the water in its own color.") },
  car: {
    variantLabel: t('Body style'),
    variants: [
      ['sedan', t('Sedan')],
      ['wagon', t('Estate car')],
      ['suv', 'SUV'],
      ['hatch', t('Hatchback')],
      ['sport', t('Sports car')],
      ['van', t('Van')],
      ['pickup', t('Pickup')],
    ],
    variantDef: 'sedan',
    body: t('Color'),
    bodyList: [
      [t('Red'), '#c8323c'],
      [t('White'), '#f2f2f2'],
      [t('Black'), '#23252b'],
      [t('Silver'), '#b8bcc8'],
      [t('Graphite'), '#4b5058'],
      [t('Blue'), '#2f5bd6'],
      [t('Navy'), '#1f2a4d'],
      [t('Green'), '#3f5a4c'],
    ],
    bodyDef: '#c8323c',
    note: t("Bind the car's location (device_tracker), lock, battery or charging sensor: it looks see-through while away, the charging port glows green while charging, and the indicators glow yellow while unlocked."),
  },
  bicycle: { variantLabel: t('Type'), variants: [['bike', t('Bicycle')], ['ebike', t('E-bike')]], variantDef: 'bike', body: t('Bike frame color'), bodyList: ACCENT_COLORS, bodyDef: '#2f4566' },
  motorcycle: { variantLabel: t('Type'), variants: [['motorbike', t('Motorcycle')], ['scooter', t('Scooter')]], variantDef: 'motorbike', body: t('Color'), bodyList: ACCENT_COLORS },
  // Straight (1 x 3.2 m) or U-shaped with a half landing (2.1 x 2.6 m; model/stairs.ts), turning left or right on the landing
  stairs: {
    variantLabel: t('Shape'),
    variants: [
      ['straight', t('Straight')],
      ['uLeft', t('U, turns left')],
      ['uRight', t('U, turns right')],
    ],
    variantDef: 'straight',
    variantLen: { straight: 1, uLeft: 2.1, uRight: 2.1 },
    variantLen2: { straight: 3.2, uLeft: 2.6, uRight: 2.6 },
    note: t('Put the stairs on the lower level: in first-person walk mode you climb them to the level above. The room with the stairs is drawn without a ceiling.'),
  },
  garageDoor: { body: t('Door color'), bodyList: DOOR_COLORS, bodyDef: '#3b4148', note: t("Bind the garage door's motor (cover) or door sensor: the panels slide up as far as it is open.") },
  heatPump: { variantLabel: t('Model'), variants: [['single', t('One fan')], ['double', t('Two fans')]], variantDef: 'single', body: t('Color'), bodyList: APPLIANCE_COLORS, bodyDef: '#3b4148', note: t("Bind the heat pump's climate entity or power sensor: its fan turns while it works, the light is warm while it heats and blue while it cools.") },
  ventilation: { body: t('Color'), bodyList: APPLIANCE_COLORS, bodyDef: '#f4f4f2', note: t('Bind the ventilation fan: the air moves in the ducts, faster at a higher speed.') },
  bufferTank: { body: t('Color'), bodyList: APPLIANCE_COLORS, bodyDef: '#e6e7e9', note: t('Bind its temperature sensors (top and bottom): the window shows how much hot water is left.') },
  infraredPanel: { body: t('Color'), bodyDef: '#f4f4f2' },
  manifold: { note: t('Bind the thermostats or valves of the heating circuits one by one: the pipe of each circuit glows while it heats.') },
  ceilingAc: { body: t('Color'), bodyDef: '#ffffff' },
  flowMeter: {
    variantLabel: t('Type'),
    variants: [
      ['water', t('Water')],
      ['gas', t('Gas')],
      ['heat', t('Heat')],
    ],
    variantDef: 'water',
    note: t('Bind the meter reading, and the flow if you have it: the counter shows the value and the wheel turns while something flows.'),
  },
  waterSoftener: { body: t('Color'), bodyList: APPLIANCE_COLORS, bodyDef: '#f7f5f1', note: t('Bind the salt level (%): the bar shows how much is left.') },
  waterPump: { body: t('Color'), bodyList: ACCENT_COLORS, bodyDef: '#2f5f94' },
  fuseBox: { note: t('Bind the circuits (switches) one by one, each becomes a breaker; a power sensor shows the total load.') },
  accessPoint: { body: t('Color'), bodyDef: '#ffffff' },
  irrigation: { note: t('Bind the garden valves or switches one by one, each becomes a zone.') },
  rangeHood: { body: t('Color'), bodyList: APPLIANCE_COLORS, bodyDef: '#26282c', note: t('Bind the fan and the light of the hood: steam rises into it while the fan runs, and its light shines on the hob.') },
  keypad: { body: t('Color'), bodyDef: '#1b1d20' },
  intercom: { body: t('Color'), bodyDef: '#ffffff', note: t('Bind the ring button (event), the camera and the door lock: while someone rings, the visitor shows on its screen.') },
  parcelBox: { body: t('Color'), bodyDef: '#34383d', note: t('Bind its lock and a sensor that sees a parcel: the door opens and the parcel lies inside.') },
  drivewayGate: {
    variantLabel: t('Type'),
    variants: [
      ['sliding', t('Sliding, wood')],
      ['sliding-metal', t('Sliding, metal')],
      ['double', t('Double leaf, wood')],
      ['double-metal', t('Double leaf, metal')],
    ],
    variantDef: 'sliding',
    body: t('Post color'),
    bodyDef: '#d9d6cf',
    note: t("Bind the gate's motor (cover): it moves as far as it is open and its lamp flashes."),
  },
  barrier: { body: t('Color'), bodyList: ACCENT_COLORS, bodyDef: '#e0572f' },
  carport: { variantLabel: t('Roof'), variants: [['glass', t('Glass')], ['solar', t('Solar panels')]], variantDef: 'glass', body: t('Frame color'), bodyList: FRAME_COLORS, bodyDef: '#2f3236', note: t('Bind a light for the strips under the roof and the power sensor of its solar panels.') },
  avReceiver: { body: t('Color'), bodyDef: '#1d1f22' },
  subwoofer: { body: t('Color'), bodyDef: '#232528' },
  ceilingSpeaker: { body: t('Color'), bodyDef: '#ffffff' },
  arcade: { body: t('Color'), bodyList: ACCENT_COLORS, bodyDef: '#27304a' },
  vrHeadset: { body: t('Color'), bodyDef: '#f0f0ee' },
  pixelClock: { body: t('Color'), bodyDef: '#1b1d20', note: t('Bind a temperature sensor: it takes turns with the time.') },
  guitar: { variantLabel: t('Type'), variants: [['acoustic', t('Acoustic')], ['electric', t('Electric')]], variantDef: 'acoustic', body: t('Color'), bodyList: ACCENT_COLORS },
  gameTable: {
    variantLabel: t('Game'),
    variants: [
      ['billiards', t('Billiards')],
      ['tennis', t('Table tennis')],
      ['football', t('Table football')],
    ],
    variantDef: 'billiards',
    variantLen: { billiards: 2.5, tennis: 2.76, football: 1.4 },
    variantLen2: { billiards: 1.4, tennis: 1.7, football: 1.24 },
    top: t('Playing field color'),
    topList: [
      [t('Green'), '#2f7d57'],
      [t('Blue'), '#2c5f94'],
      [t('Burgundy'), '#7a2f3a'],
      [t('Anthracite'), '#3b4148'],
    ],
  },
  weightBench: { body: t('Cushion color'), bodyList: FABRIC_COLORS, bodyDef: '#26282c' },
  irBlaster: { body: t('Color'), bodyDef: '#141518' },
  smartGarden: { body: t('Color'), bodyDef: '#ffffff', note: t('Bind its grow light or plug, and a soil or water sensor if it has one.') },
  standMixer: { body: t('Color'), bodyList: ACCENT_COLORS, bodyDef: '#b8423c' },
  windTurbine: { body: t('Color'), bodyDef: '#f0f1f2', note: t('Bind its power or a wind speed sensor: the more wind, the faster it spins.') },
  pizzaOven: { body: t('Color'), bodyDef: '#e6ded0' },
  beehive: { variantLabel: t('Type'), variants: [['house', t('Bee house')], ['box', t('Hive boxes')]], variantDef: 'house', body: t('Color') },
  well: { body: t('Stone color'), bodyDef: '#a39d92' },
  flagpole: {
    variantLabel: t('Flag'),
    variants: [
      ['plain', t('One color')],
      ['bands', t('Three bands')],
    ],
    // No flag of a country unless somebody chooses one
    variantDef: 'plain',
    body: t('Flag color'),
    bodyList: ACCENT_COLORS,
    bodyDef: '#2f5fb4',
    top: t('Bottom band'),
    topList: ACCENT_COLORS,
    topDef: '#cf3b36',
    topFor: 'bands',
  },
  satelliteDish: { variantLabel: t('Type'), variants: [['dish', t('Dish')], ['flat', t('Flat antenna')]], variantDef: 'dish', body: t('Color'), bodyDef: '#f0f1f2' },
  snowman: { body: t('Scarf color'), bodyList: ACCENT_COLORS, bodyDef: '#e2564b' },
  tractor: { body: t('Color'), bodyList: ACCENT_COLORS, bodyDef: '#3f7d3a' },
  caravan: { variantLabel: t('Type'), variants: [['camper', t('Motorhome')], ['trailer', t('Caravan')]], variantDef: 'camper', variantLen: { camper: 2.3, trailer: 2.3 }, variantLen2: { camper: 6.2, trailer: 5.8 }, body: t('Color'), bodyDef: '#f4f3ef', top: t('Stripe color'), topList: ACCENT_COLORS, topDef: '#7f9aa3', note: t('Bind its location (device_tracker): the parking spot is empty while it is away.') },
  eScooter: { body: t('Color'), bodyList: ACCENT_COLORS, bodyDef: '#2c2f33' },
  thermostat: {
    ledLabel: t('Underfloor heating'),
    led: [
      ['none', t('None')],
      ['floor', t('Whole room')],
    ],
    ledHint: t('While it heats, the pipes glow in the floor of the room it hangs in.'),
  },
  smartButton: {
    variantLabel: t('Type'),
    variants: [
      ['button', t('Button')],
      ['dial', t('Rotary dial')],
      ['remote', t('Remote')],
      ['cube', t('Cube')],
    ],
    variantDef: 'button',
  },
  motionSensor: { variantLabel: t('Type'), variants: [['pir', t('Motion')], ['mmwave', t('Presence (radar)')]], variantDef: 'pir' },
  pegboard: { body: t('Panel color') },
  deskPalm: { body: t('Pot color'), bodyDef: '#ffffff' },
  painting: { body: t('Frame color') },
  aquarium: { body: t('Cabinet color') },
  // Pets: the cat's coat, the dog's breed (scene/petModel.ts > CAT_LOOKS, DOG_LOOKS), item colors
  cat: {
    variantLabel: t('Color'),
    variants: [
      ['tabby', t('Orange tabby')],
      ['black', t('Black')],
      ['white', t('White')],
      ['grey', t('Gray tabby')],
    ],
    variantDef: 'tabby',
    note: t("This is the cat's home. In view mode it wanders on its own: to the food and water bowl, the litter box, its bed, the sofa, the cat tree and the window; it sleeps at night. Click it and it meows and purrs."),
  },
  dog: {
    variantLabel: t('Breed'),
    variants: [
      ['golden', t('Golden retriever')],
      ['labrador', t('Black labrador')],
      ['terrier', t('Small terrier')],
      ['dalmatian', t('Dalmatian')],
    ],
    variantDef: 'golden',
    note: t("This is the dog's home. In view mode it wanders on its own: to its bowl, its bed or its dog house, plays with its toy and follows the people at home; it sleeps at night. Click it and it barks and wags its tail."),
  },
  catBed: { body: t('Color'), bodyList: PET_COLORS, bodyDef: '#c9c2b7' },
  dogBed: { body: t('Color'), bodyList: PET_COLORS, bodyDef: '#93a195' },
  petBowl: {
    variantLabel: t('Bowl'),
    variants: [
      ['double', t('Food and water')],
      ['food', t('Food only')],
      ['water', t('Water only')],
    ],
    variantDef: 'double',
    body: t('Base color'),
    bodyList: PET_COLORS,
    bodyDef: '#3b4148',
  },
  petFeeder: { body: t('Body color'), note: t("Bind the smart feeder's switch, button or sensor: when it feeds, the cat and the dog run to the bowl.") },
  litterBox: { variantLabel: t('Type'), variants: [['open', t('Open')], ['covered', t('Covered')], ['robot', t('Self-cleaning')]], variantDef: 'open', body: t('Color'), bodyList: PET_COLORS, bodyDef: '#c9c5bc' },
  catTree: { body: t('Carpet color'), bodyList: PET_COLORS, bodyDef: '#efe4cf' },
  dogHouse: { body: t('Wood color'), bodyList: TOP_COLORS, bodyDef: '#dcb98c' },
  petToy: { variantLabel: t('Toy'), variants: [['ball', t('Ball')], ['bone', t('Bone')], ['mouse', t('Plush mouse')]], variantDef: 'ball' },
  // household items (kit/household.tsx)
  neonSign: { variantLabel: t('Shape'), variants: [['heart', t('Heart')], ['wave', t('Wave')], ['bolt', t('Lightning bolt')]], variantDef: 'heart', body: t('Color'), bodyList: ACCENT_COLORS, bodyDef: '#e2564b' },
  ironingBoard: { body: t('Cover color'), bodyList: BODY_COLORS, bodyDef: '#93a195' },
  barStool: { body: t('Color'), bodyList: BODY_COLORS, bodyDef: '#1f2440' },
  crib: { body: t('Color'), bodyList: BODY_COLORS, bodyDef: '#ffffff' },
  multicooker: { variantLabel: t('Type'), variants: [['multicooker', t('Multicooker')], ['rice', t('Rice cooker')]], variantDef: 'multicooker' },
  pouf: { variantLabel: t('Type'), variants: [['pouf', t('Pouf')], ['beanbag', t('Bean bag')], ['ottoman', t('Ottoman')]], variantDef: 'pouf', body: t('Upholstery'), bodyList: FABRIC_COLORS.concat([[t('Mint'), '#8fd8bd']]), bodyDef: '#b8654a' },
  yogaMat: { variantLabel: t('Type'), variants: [['flat', t('Rolled out')], ['rolled', t('Rolled up')]], variantDef: 'flat', body: t('Color'), bodyList: ACCENT_COLORS, bodyDef: '#93a195' },
  piano: { variantLabel: t('Type'), variants: [['upright', t('Upright')], ['digital', t('Digital')]], variantDef: 'upright' },
  officeChair: { body: t('Seat color'), bodyList: BODY_COLORS, bodyDef: '#3b4148' },
  christmasTree: {
    variantLabel: t('Stand'),
    variants: [
      ['pot', t('In a pot')],
      ['ground', t('Planted')],
    ],
    variantDef: 'pot',
    get note() {
      return t('Bind the smart plug (switch) or light that powers the tree: the lights twinkle and the star glows while it is on. Set its height below; indoors it must fit under the ceiling, outdoors it can grow up to {height}.', { height: formatLength(5, currentUnits(), 0) })
    },
  },
  vase: { variantLabel: t('Type'), variants: [['tulips', t('Tulips')], ['branches', t('Branches')], ['dried', t('Dried flowers')]], variantDef: 'tulips', body: t('Color'), bodyList: BODY_COLORS, bodyDef: '#ffffff' },
  photoFrame: { variantLabel: t('Type'), variants: [['print', t('Printed')], ['digital', t('Digital')]], variantDef: 'print' },
  chevalMirror: { body: t('Frame color'), bodyList: TOP_COLORS, bodyDef: '#8a5a3b' },
  petCage: { variantLabel: t('Type'), variants: [['bird', t('Bird cage')], ['small', t('Small animal cage')], ['terrarium', t('Terrarium')]], variantDef: 'bird' },
  hammock: { body: t('Color'), bodyList: ACCENT_COLORS, bodyDef: '#e2564b' },
  ladder: { variantLabel: t('Type'), variants: [['leaning', t('Leaning')], ['step', t('Step ladder')]], variantDef: 'leaning' },
  column: { variantLabel: t('Shape'), variants: [['round', t('Round')], ['square', t('Square')]], variantDef: 'round', body: t('Color'), bodyList: BODY_COLORS, bodyDef: '#ffffff' },
  // Front of the house and street
  streetLamp: {
    variantLabel: t('Model'),
    variants: [
      ['single', t('Single arm')],
      ['double', t('Double arm')],
      ['classic', t('Classic lantern')],
    ],
    variantDef: 'single',
    note: t("Bind the street lamp's light or switch: at night it lights the road and the sidewalk. The end of the arm is the lamp's front: turn the arm toward the road (R) and the light falls on the area below it."),
  },
  bench: {
    variantLabel: t('Type'),
    variants: [
      ['park', t('With backrest')],
      ['flat', t('Backless')],
    ],
    variantDef: 'park',
    top: t('Slat color'),
    topList: [
      [t('Light wood'), '#c49a6c'],
      [t('Walnut'), '#8a5a3b'],
      [t('Green'), '#4f8a6e'],
      [t('White'), '#f4f2ee'],
      [t('Anthracite'), '#3a3f5c'],
    ],
    topDef: '#c49a6c',
  },
  wheelieBin: {
    body: t('Color'),
    bodyList: [
      [t('Gray'), '#5d6274'],
      [t('Green'), '#3e8e62'],
      [t('Blue (paper)'), '#3d6fd6'],
      [t('Yellow (packaging)'), '#e6b52e'],
      [t('Brown (organic)'), '#7a5236'],
    ],
    bodyDef: '#5d6274',
  },
  trafficSign: {
    variantLabel: t('Sign'),
    variants: [
      ['stop', tc('sign', 'Stop')],
      ['parking', tc('sign', 'Parking')],
      ['crossing', t('Crosswalk')],
      ['speed', t('Speed 30')],
      ['noEntry', t('No entry')],
      ['yield', t('Yield')],
    ],
    variantDef: 'stop',
  },
  bollard: { variantLabel: t('Type'), variants: [['steel', t('Steel')], ['concrete', t('Concrete')]], variantDef: 'steel' },
  rock: { variantLabel: t('Type'), variants: [['cluster', t('Stone cluster')], ['boulder', t('Boulder')]], variantDef: 'cluster' },
  planter: {
    variantLabel: t('Material'),
    variants: [
      ['wood', tc('material', 'Wood')],
      ['concrete', t('Concrete')],
      ['corten', t('Corten steel')],
    ],
    variantDef: 'wood',
  },
  pergola: {
    variantLabel: t('Type'),
    variants: [
      ['pergola', t('Pergola')],
      ['gazebo', t('Gazebo')],
    ],
    variantDef: 'pergola',
    note: t('It stands overhead like a roof: a garden table, picnic table, bench or sun lounger can go under it.'),
  },
  fountain: { note: t("Bind the pump's plug or valve: while it is on, water spouts from the top, spills from the bowl into the basin and ripples spread.") },
  outdoorShower: { note: t("Bind the outdoor shower's valve or switch: water rains from the head while it is on.") },
  slide: { body: t('Slide color'), bodyList: ACCENT_COLORS, bodyDef: '#f0a63a' },
  streetTree: { variantLabel: t('Type'), variants: [['round', t('Round crown')], ['columnar', t('Cypress')]], variantDef: 'round' },
  utilityPole: { variantLabel: t('Material'), variants: [['wood', tc('material', 'Wood')], ['concrete', t('Concrete')]], variantDef: 'wood' },
  gardenShed: {
    body: t('Color'),
    bodyList: [
      [t('Sage'), '#a6bc9d'],
      [tc('material', 'Wood'), '#c49a6c'],
      [t('Gray blue'), '#8a98b8'],
      [t('White'), '#f4f2ee'],
      [t('Terracotta'), '#c4714d'],
    ],
    bodyDef: '#a6bc9d',
    note: t('Bind the door sensor or the lock: the doors swing out while the door (or the lock) is open.'),
  },
}

/** Kinds with adjustable length: length (local x) limits (m); the card shows label when given */
export const RESIZABLE: Partial<Record<ItemKind, { min: number; max: number; label?: string; def?: number }>> = {
  desk: { min: 0.8, max: 2.6 },
  kitchenCounter: { min: 0.3, max: 5, label: t('Counter length') },
  kitchenIsland: { min: 0.9, max: 4, label: t('Island length') },
  wallCabinet: { min: 0.3, max: 4, label: t('Cabinet width') },
  tallCabinet: { min: 0.3, max: 1.2, label: t('Cabinet width') },
  cookerHood: { min: 0.5, max: 1.2, label: t('Hood width') },
  sink: { min: 0.6, max: 1.4, label: t('Cabinet width') },
  tvUnit: { min: 0.8, max: 3.2, label: t('Unit length') },
  window: { min: 0.5, max: 3, label: t('Window width') },
  rug: { min: 0.5, max: 5, label: t('Rug width') },
  doormat: { min: 0.4, max: 3, label: t('Doormat width') },
  ceilingFan: { min: 0.8, max: 1.6, label: t('Blade span') },
  trackLight: { min: 0.6, max: 3, label: t('Track length') },
  projectorScreen: { min: 1.2, max: 3.5, label: t('Screen width') },
  bush: { min: 0.6, max: 6, label: t('Length') },
  flowerBed: { min: 0.6, max: 6, label: t('Flower bed length') },
  stringLights: { min: 1, max: 10, label: t('String length') },
  pool: { min: 1.5, max: 12, label: t('Pool length') },
  fence: { min: 0.5, max: 12, label: t('Fence length') },
  awning: { min: 1, max: 6, label: t('Awning width') },
  bench: { min: 0.9, max: 3, label: t('Bench length') },
  bikeRack: { min: 0.9, max: 4, label: t('Bike rack length') },
  steppingStones: { min: 0.8, max: 8, label: t('Path length') },
  planter: { min: 0.6, max: 4, label: t('Planter length') },
  speedBump: { min: 1, max: 10, label: t('Speed bump length') },
  infraredPanel: { min: 0.6, max: 1.8, label: t('Width') },
  drivewayGate: { min: 2.5, max: 7, label: t('Gate width') },
  barrier: { min: 2.2, max: 6, label: t('Barrier length') },
  ledStrip: { min: 0.3, max: 8 },
  christmasTree: { min: 0.6, max: 5, label: t('Tree height'), def: 2 },
  utilityLight: { min: 0.6, max: 2.4, label: t('Fixture length'), def: 1.2 },
  tree: { min: 0.8, max: 8, label: t('Tree height'), def: 4 },
  // A garden light's len is its height and len2 its width; each model has its own size (gardenLightDimensions)
  gardenLight: { min: 0.15, max: 1.8, label: t('Fixture height'), def: 0.8 },
}

/** Warm light of a solar garden light that turns on by itself at night */
export const SOLAR_LIGHT = '#ffd29a'

/** Size of each garden light model as built (m): height, width and the height of its lamp. */
const GARDEN_LIGHT_DIMENSIONS: Record<string, { height: number; width: number; lightY: number }> = {
  post: { height: 1.191, width: 0.25, lightY: 0.99 },
  bollard: { height: 0.62, width: 0.17, lightY: 0.54 },
  mushroom: { height: 0.555, width: 0.28, lightY: 0.44 },
  contemporary: { height: 0.603, width: 0.36, lightY: 0.54 },
  tiered: { height: 0.8, width: 0.26, lightY: 0.61 },
  pagoda: { height: 0.897, width: 0.38, lightY: 0.61 },
  spike: { height: 0.15, width: 0.1, lightY: 0.15 },
}
export const gardenLightDimensions = (variant?: string) => GARDEN_LIGHT_DIMENSIONS[variant ?? 'post'] ?? GARDEN_LIGHT_DIMENSIONS.post

/** How much a garden light is stretched from its model's size: up (Item.len, its height) and across (Item.len2, its width). */
export function gardenLightScale(variant?: string, len?: number, len2?: number) {
  const model = gardenLightDimensions(variant)
  return { y: (len ?? model.height) / model.height, xz: (len2 ?? model.width) / model.width }
}
/**
 * Christmas tree size: Item.len is the tree's HEIGHT (not its width), 2 m by default. The whole model scales with it, so the
 * footprint (1 m at 2 m), the label, the light it casts and the selection box follow. Indoors it must fit under the ceiling
 * (rules.ts > checkItem); outdoors it can reach 5 m.
 */
export const TREE_DEF_H = 2
export const treeScale = (len?: number) => (len ?? TREE_DEF_H) / TREE_DEF_H
/** Trees */
export const REGULAR_TREE_DEF_H = 4
export const regularTreeScale = (height?: number) => Math.max(0.8, Math.min(8, height ?? REGULAR_TREE_DEF_H)) / REGULAR_TREE_DEF_H
/** No furniture, device or person reaches higher above the floor of its room (m); walls end at 2.6 */
export const ROOM_REACH = 3
/** The few that do (m), with a little to spare; measured by tools/flicker-check.mjs */
const TALL: Partial<Record<ItemKind, number>> = { windTurbine: 6.4, utilityPole: 5.6, flagpole: 5.4, streetTree: 4.5, streetLamp: 4.3, basketballHoop: 4.1, stairs: 4, pergola: 3.1, caravan: 3.1 }
/** How high an item reaches above the spot it stands on (m); at least ROOM_REACH */
export const reachOf = ({ kind, len }: Pick<Item, 'kind' | 'len'>) =>
  Math.max(ROOM_REACH, kind === 'tree' ? (len ?? REGULAR_TREE_DEF_H) * 1.15 + 0.1 : kind === 'christmasTree' ? (len ?? TREE_DEF_H) * 1.2 + 0.1 : (TALL[kind] ?? 0))
/** Height of an item's DOM label: the catalog's labelY, scaled for kinds whose size changes their height (Christmas tree). */
export const labelYOf = (kind: ItemKind, len?: number) => {
  if (kind === 'christmasTree') {
    return CATALOG[kind].labelY * treeScale(len)
  }

  if (kind === 'tree') {
    return CATALOG[kind].labelY * regularTreeScale(len)
  }
  // A garden light's len is its height
  if (kind === 'gardenLight' && len != null) return len + 0.1
  return CATALOG[kind].labelY
}
/**
 * Sliding glass door (Item.variant 'sliding', GitHub issue #6): its width is Item.len, set in the card.
 */
export const SLIDING_DOOR = { min: 1.2, max: 3.6, def: 1.8, label: t('Door width') }
/** Hinged door rough opening width. Missing len preserves legacy 1 m doors. */
export const HINGED_DOOR = { min: 0.6, max: 1.2, def: 1, label: t('Door width') }
/** Shared wall length needed for a standard 1 m interior door plus corner clearance. */
export const STANDARD_DOOR_WALL_MIN = 1.3
export const hingedDoorWidth = (len?: number) => typeof len === 'number' && Number.isFinite(len) ? Math.max(HINGED_DOOR.min, Math.min(HINGED_DOOR.max, len)) : HINGED_DOOR.def
export const isSlidingDoor = (it: { kind: ItemKind; variant?: string }) => it.kind === 'door' && it.variant === 'sliding'
/**
 * Doorless wall opening (a door with Item.variant 'opening'): a passage cut into the wall, always open, no leaf. Width
 * Item.len, height Item.len2 from door height up to the ceiling (a full-height opening leaves no wall above it), so a wall
 * can be partly open: a 4 m wall with a 3 m opening keeps a 1 m stub.
 */
export const WALL_OPENING = { min: 0.6, max: 4, def: 1.2, label: t('Width') }
/** Heights of a wall opening: door height, or up to the ceiling (geometry.ts > WALL_H) */
export const OPENING_DOOR_H = 2.23
export const OPENING_FULL_H = 2.6
export const isWallOpening = (it: { kind: ItemKind; variant?: string }) => it.kind === 'door' && it.variant === 'opening'
/**
 * Garage door (GitHub issue #10): the opening is Item.len wide, from a single door (2.4 m) to a double door for two cars
 * (4.8 m); the frame adds 10 cm on each side (sizeOf). The wall cut, walking, pets and daylight follow it
 * (geometry.ts > apertureOf).
 */
export const GARAGE_DOOR = { min: 2.2, max: 5.5, def: 2.4, label: t('Door width') }
export const garageDoorWidth = (it: { len?: number }) => it.len ?? GARAGE_DOOR.def
/** Rough opening width in metres, shared by geometry, rendering and placement. */
export const doorWidth = (it: { kind: ItemKind; variant?: string; len?: number }) =>
  isSlidingDoor(it) ? (it.len ?? SLIDING_DOOR.def) : isWallOpening(it) ? (it.len ?? WALL_OPENING.def) : hingedDoorWidth(it.len)

/** Second size (Item.len2): the arm of an L counter (L shapes only), the height of a window */
export const RESIZABLE2: Partial<Record<ItemKind, { min: number; max: number; label: string; def: number; onlyL?: boolean }>> = {
  kitchenCounter: { min: 0.9, max: 4, label: t('Arm length (from the corner)'), def: 1.8, onlyL: true },
  sofa: { min: 1.5, max: 3.2, label: t('L arm length (from the corner)'), def: 2, onlyL: true },
  window: { min: 0.5, max: 2.3, label: t('Window height'), def: 1.2 },
  rug: { min: 0.5, max: 5, label: t('Rug length'), def: 1.8 },
  doormat: { min: 0.3, max: 1.5, label: t('Doormat length'), def: 0.45 },
  pool: { min: 1, max: 8, label: t('Pool width'), def: 2.5 },
  // Island depth: 0.6 m is cabinets only, anything more is the seating overhang at the back
  kitchenIsland: { min: 0.6, max: 1.4, label: t('Island depth'), def: 0.95 },
  gardenLight: { min: 0.1, max: 0.6, label: t('Fixture width'), def: 0.25 },
}

/**
 * A second, preset card of a kind in the build bar: the same kind, added with these settings when dropped. Full-height
 * window: 2.1 m high, 8 cm above the floor (0.82 m below the default bottom edge at 0.9 m).
 */
export interface ItemPreset {
  id: string
  kind: ItemKind
  label: string
  sub: string
  extra: Partial<Pick<Item, 'len' | 'len2' | 'y' | 'variant' | 'mount' | 'fixed' | 'double' | 'sink' | 'dishwasher' | 'led' | 'kitchen'>>
}
export const ITEM_PRESETS: ItemPreset[] = [
  { id: 'outdoorWallLight', kind: 'wallLight', label: t('Outdoor wall light'), sub: t('Lantern / sconce'), extra: { variant: 'traditional' } },
  { id: 'windowFull', kind: 'window', label: t('Full-height window'), get sub() { return formatCardSize(1.2, 2.1, currentUnits()) }, extra: { len2: 2.1, y: -0.82 } },
  // A window that does not open (fixed glazing): no sash and no swing arc; Opens / Fixed in its card switches it
  { id: 'windowFixed', kind: 'window', label: t('Fixed window'), sub: t('does not open'), extra: { fixed: true } },
  // Two sashes opening from the middle, each with its own sensor; Opens / Double / Fixed in its card switches it
  { id: 'windowDouble', kind: 'window', label: t('Double window'), sub: t('opens on both sides'), extra: { double: true, len: 1.6 } },
  // What shades it from outside; the card has the other shades and their colors
  { id: 'windowShutter', kind: 'window', label: t('Window with roller shutter'), sub: t('rolls down outside'), extra: { variant: 'shutter' } },
  { id: 'windowLouver', kind: 'window', label: t('Window with outdoor blinds'), sub: t('slats outside'), extra: { variant: 'louver' } },
  { id: 'windowHinged', kind: 'window', label: t('Window with wooden shutters'), sub: t('two wings outside'), extra: { variant: 'hinged' } },
  // A sliding glass door (patio door): two glass panels, the width is set in its card
  { id: 'doorSliding', kind: 'door', label: t('Sliding glass door'), sub: t('slides open'), extra: { variant: 'sliding', len: SLIDING_DOOR.def } },
  // A passage cut into the wall with no door (an open plan with a wall stub, a hallway arch)
  { id: 'wallOpening', kind: 'door', label: t('Wall opening'), sub: t('no door'), extra: { variant: 'opening', len: WALL_OPENING.def } },
  // A garage door for two cars side by side; the width is set in its card
  { id: 'garageDoorDouble', kind: 'garageDoor', label: t('Double garage door'), sub: t('two cars wide'), extra: { len: 4.8 } },
  // The power strip can hang on the wall too
  { id: 'powerStripWall', kind: 'powerStrip', label: t('Wall power strip'), sub: t('wall mounted · 2-8 outlets'), extra: { mount: 'wall' } },
  // Whole kitchens, then the elements one by one: a counter with a single section each (model/kitchen.ts)
  { id: 'kitchenL', kind: 'kitchenCounter', label: t('L-shaped kitchen'), get sub() { return formatCardSize(3, 2.4, currentUnits()) }, extra: { variant: 'lRight', len: 3, len2: 2.4, kitchen: { base: ['doors', 'drawers', 'range', 'drawers'], wall: ['door', 'door', 'hood', 'door'], right: ['sink', 'dishwasher', 'doors'] } } },
  { id: 'kitchenU', kind: 'kitchenCounter', label: t('U-shaped kitchen'), get sub() { return formatCardSize(3, 2.4, currentUnits()) }, extra: { variant: 'u', len: 3, len2: 2.4, kitchen: { base: ['drawers', 'sink', 'dishwasher'], wall: ['door', 'glass', 'door'], left: ['doors', 'range', 'drawers'], right: ['drawers', 'doors', 'open'] } } },
  ...(
    [
      ['unitDrawers', t('Base unit with drawers'), 0.6, 'drawers'],
      ['unitDoors', t('Base unit with doors'), 0.8, 'doors'],
      ['unitSink', t('Sink unit'), 0.8, 'sink'],
      ['unitHob', t('Hob with drawers'), 0.8, 'hob'],
      ['unitRange', t('Hob with oven'), 0.6, 'range'],
      ['unitOven', t('Built-in oven'), 0.6, 'oven'],
      ['unitDishwasher', t('Built-in dishwasher'), 0.6, 'dishwasher'],
      ['unitOpen', t('Base unit with shelves'), 0.4, 'open'],
      ['unitRack', t('Bottle rack'), 0.3, 'rack'],
      ['unitWine', t('Built-in wine fridge'), 0.4, 'wine'],
      ['unitBins', t('Waste bin unit'), 0.45, 'bins'],
      ['unitGap', t('Worktop over an appliance'), 0.7, 'gap'],
    ] as [string, string, number, string][]
  ).map(([id, label, len, unit]): ItemPreset => ({ id, kind: 'kitchenCounter', label, get sub() { return formatCardSize(len, 0.6, currentUnits()) }, extra: { len, kitchen: { base: [unit], wall: ['none'] } } })),
  { id: 'unitCorner', kind: 'kitchenCounter', label: t('Corner unit'), get sub() { return formatCardSize(1, 1, currentUnits()) }, extra: { variant: 'lLeft', len: 1, len2: 1, kitchen: { base: ['doors'], wall: ['none'], left: ['doors'] } } },
  // A longer island with the sink in the middle and the dishwasher beside it; the card changes both
  { id: 'islandSink', kind: 'kitchenIsland', label: t('Island with sink'), sub: t('sink · dishwasher'), extra: { len: 2.4, kitchen: { base: ['drawers', 'dishwasher', 'sink', 'doors'] } } },
  { id: 'islandHob', kind: 'kitchenIsland', label: t('Island with hob'), sub: t('hob · drawers'), extra: { len: 2.4, kitchen: { base: ['drawers', 'hob', 'drawers', 'doors'] } } },
  { id: 'breakfastBar', kind: 'kitchenIsland', label: t('Breakfast bar'), sub: t('for bar stools'), extra: { len: 1.6, len2: 0.6, kitchen: { base: ['gap', 'gap'] } } },
  { id: 'wallGlass', kind: 'wallCabinet', label: t('Glass wall cabinet'), get sub() { return formatCardSize(0.8, 0.36, currentUnits()) }, extra: { len: 0.8, kitchen: { wall: ['glass'] } } },
  { id: 'wallShelf', kind: 'wallCabinet', label: t('Kitchen shelves'), get sub() { return formatCardSize(0.9, 0.36, currentUnits()) }, extra: { len: 0.9, kitchen: { wall: ['shelf'] } } },
  { id: 'wallHigh', kind: 'wallCabinet', label: t('High wall cabinet'), sub: t('up to the ceiling'), extra: { len: 1.2, variant: 'high' } },
  { id: 'tallOven', kind: 'tallCabinet', label: t('Oven column'), sub: t('oven · microwave'), extra: { variant: 'oven' } },
  { id: 'tallFridge', kind: 'tallCabinet', label: t('Built-in fridge'), sub: t('fridge · freezer'), extra: { variant: 'fridge' } },
  { id: 'tallCoffee', kind: 'tallCabinet', label: t('Coffee column'), sub: t('coffee machine · oven'), extra: { variant: 'coffee' } },
  { id: 'tallWine', kind: 'tallCabinet', label: t('Wine column'), sub: t('wine fridge'), extra: { variant: 'wine' } },
  { id: 'tallGlass', kind: 'tallCabinet', label: t('Glass cabinet'), sub: t('for glasses and plates'), extra: { variant: 'glass' } },
  { id: 'hoodSlanted', kind: 'cookerHood', label: t('Slanted hood'), sub: t('black glass'), extra: { variant: 'slanted', len: 0.8 } },
  // Rug shapes; all the same kind, the card changes shape and size
  { id: 'rugRound', kind: 'rug', label: t('Round rug'), get sub() { return t('Ø {d} · can be oval', { d: formatLength(1.6, currentUnits(), 1) }) }, extra: { variant: 'round', len: 1.6, len2: 1.6 } },
  { id: 'rugCowhide', kind: 'rug', label: t('Cowhide'), get sub() { return formatCardSize(1.6, 2, currentUnits()) }, extra: { variant: 'cowhide', len: 1.6, len2: 2 } },
  { id: 'rugSheep', kind: 'rug', label: t('Sheepskin'), get sub() { return formatCardSize(0.7, 1, currentUnits()) }, extra: { variant: 'sheep', len: 0.7, len2: 1 } },
  // Bed sizes and the loveseat: the same kinds, the card switches the size
  { id: 'bedSingle', kind: 'bed', label: t('Single bed'), get sub() { return formatCardSize(1, 2.1, currentUnits()) }, extra: { variant: 'single', len: 1 } },
  { id: 'bedKing', kind: 'bed', label: t('King-size bed'), get sub() { return formatCardSize(2, 2.1, currentUnits()) }, extra: { variant: 'king', len: 2 } },
  { id: 'loveseat', kind: 'sofa', label: t('Loveseat'), sub: t('2 seats'), extra: { variant: '2', len: 1.6 } },
  // A big tree planted in the garden or on a terrace; the height slider in its card goes from 0.6 to 5 m
  { id: 'christmasTreeOutdoor', kind: 'christmasTree', label: t('Outdoor Christmas tree'), get sub() { return t('{h} · planted', { h: formatLength(3.5, currentUnits(), 1) }) }, extra: { variant: 'ground', len: 3.5 } },
  { id: 'sectional', kind: 'sofa', label: t('Sectional sofa'), sub: t('L-shaped'), extra: { variant: 'lRight', len: 2.6, len2: 2 } },
  { id: 'stairsU', kind: 'stairs', label: t('U-shaped stairs'), sub: t('two flights and a landing'), extra: { variant: 'uRight', len: 2.1, len2: 2.6 } },
  // Types that people look for by their own name (the search finds them too)
  { id: 'ottoman', kind: 'pouf', label: t('Ottoman'), sub: t('footrest'), extra: { variant: 'ottoman' } },
  { id: 'floorHeating', kind: 'thermostat', label: t('Underfloor heating'), sub: t('the floor glows while it heats'), extra: { led: 'floor' } },
  { id: 'tableTennis', kind: 'gameTable', label: t('Table tennis'), get sub() { return formatCardSize(2.76, 1.7, currentUnits()) }, extra: { variant: 'tennis', len: 2.76, len2: 1.7 } },
  { id: 'tableFootball', kind: 'gameTable', label: t('Table football'), get sub() { return formatCardSize(1.4, 1.24, currentUnits()) }, extra: { variant: 'football', len: 1.4, len2: 1.24 } },
  { id: 'caravanTrailer', kind: 'caravan', label: t('Caravan'), get sub() { return formatCardSize(2.3, 5.8, currentUnits()) }, extra: { variant: 'trailer', len: 2.3, len2: 5.8 } },
  { id: 'carportSolar', kind: 'carport', label: t('Solar carport'), sub: t('with solar panels'), extra: { variant: 'solar' } },
  { id: 'presenceSensor', kind: 'motionSensor', label: t('Presence sensor'), sub: t('radar'), extra: { variant: 'mmwave' } },
  { id: 'riceCooker', kind: 'multicooker', label: t('Rice cooker'), sub: t('goes on a counter'), extra: { variant: 'rice' } },
]

/** What a kind comes with when its own card is dropped (the card shows it like that): a row of elements instead of plain doors */
export const PLACED_AS: Partial<Record<ItemKind, ItemPreset['extra']>> = {
  kitchenCounter: { kitchen: { base: ['drawers', 'sink', 'doors'], wall: ['door', 'door', 'door'] } },
  kitchenIsland: { kitchen: { base: ['drawers', 'doors', 'drawers'] } },
}

/** Window size: width (Item.len), height (Item.len2), bottom edge 0.9 m above the floor (moves with Item.y). */
export const WINDOW_BOTTOM = 0.9
export const windowSize = (it: { len?: number; len2?: number }) => ({ w: it.len ?? 1.2, h: it.len2 ?? 1.2 })

/** The item's real footprint: the adjusted length if there is one. */
export function sizeOf(kind: ItemKind, len?: number, len2?: number): [number, number] {
  const [w, d] = CATALOG[kind].size
  // A garden light's len is its height: its footprint is its width (len2), square
  if (kind === 'gardenLight') return [len2 ?? w, len2 ?? d]
  // The second size only for kinds that use it as depth (ceiling strip, rug); the L arm of a counter is computed separately.
  if (kind === 'ceilingStrip' || kind === 'rug' || kind === 'doormat' || kind === 'pool' || kind === 'kitchenIsland' || kind === 'stairs' || kind === 'gameTable' || kind === 'caravan') return [len ?? w, len2 ?? d]
  // A garage door: its opening and the frame
  if (kind === 'garageDoor') return [(len ?? GARAGE_DOOR.def) + 0.2, d]
  // A ceiling fan is round: the blade span in both directions
  if (kind === 'ceilingFan') return [len ?? w, len ?? d]
  // A Christmas tree's len is its height; the round footprint grows with it
  if (kind === 'christmasTree') return [w * treeScale(len), d * treeScale(len)]
 // For regular trees, Item.len represents height.
 // Scale both footprint dimensions together.
  if (kind === 'tree') {const s = regularTreeScale(len)
  return [w * s, d * s]
}
  // All other items use their existing dimensions.
  return [len ?? w, d]
}

/**
 * Game console model and pose (Item.variant `${brand}-${pose}`: PlayStation or Xbox, vertical or horizontal). PlayStation
 * vertical when not given. Length: the footprint width (m).
 */
export const CONSOLE_LEN: Record<string, number> = { 'ps5-v': 0.13, 'ps5-h': 0.37, 'xbox-v': 0.08, 'xbox-h': 0.28 }
export const consoleModel = (variant?: string) => ({ brand: variant?.startsWith('xbox') ? 'xbox' : 'ps5', pose: variant?.endsWith('-h') ? 'h' : 'v' }) as const

/** Beam angle of a downlight (degrees, full cone): limits of the card slider and the default (Item.beam). */
export const BEAM = { min: 20, max: 150, def: 90 }

/** What also hangs on the outside of a house wall with no garden or porch in front of it (geometry.ts > behindWall) */
export const ON_FACADE: ItemKind[] = ['wallLight', 'doorbell']

/** What is a light of the home: counted, switched off with all others, part of the moods and groups, as bright in 3D as in Home Assistant. A new lamp belongs here. */
export const LIGHT_KINDS: ItemKind[] = [
  'pendant', 'floorLamp', 'deskLamp', 'wallLight', 'ledStrip', 'mirrorLight', 'downlight', 'ceilingStrip', 'ceilingLight', 'trackLight', 'tableLamp', 'gardenLight', 'stringLights', 'streetLamp', 'utilityLight',
  'nightLight', 'floodlight', 'lightPanels', 'neonSign', 'candles', 'christmasTree',
]

export function isLightKind(kind: ItemKind) {
  return LIGHT_KINDS.includes(kind)
}

export const KINDS_BY_GROUP: Record<KindGroup, ItemKind[]> = (Object.keys(CATALOG) as ItemKind[]).reduce(
  (acc, k) => {
    acc[CATALOG[k].group].push(k)
    return acc
  },
  { light: [], climate: [], media: [], security: [], sensor: [], device: [], kitchen: [], appliance: [], bath: [], furniture: [], decor: [], pet: [], outdoor: [], garage: [], structure: [] } as Record<KindGroup, ItemKind[]>,
)
