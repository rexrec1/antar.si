/*
 * House plan data model. Units are meters; x to the right, z to the front (toward the camera), y up.
 * Rooms are axis-aligned rectangles: (x, z) the back-left corner, w the width (x), d the depth (z).
 */

/**
 * Floor. Outdoor floors model the area outside, like the front of the house: road (asphalt, markings along the long side),
 * sidewalk (paving stones, a curb on the edge facing the road and the grass), crosswalk, parking (bay lines), gravel,
 * water (a pond: below the ground, stone rim, drifting glints).
 */
export type FloorMaterial = 'wood' | 'tile' | 'carpet' | 'concrete' | 'grass' | 'deck' | 'paving' | 'road' | 'sidewalk' | 'crosswalk' | 'parking' | 'gravel' | 'water' | 'herringbone' | 'walnut' | 'marble' | 'terrazzo' | 'slate'

/**
 * Room type, for homes with a garden, a balcony or several floors: room (default) and garage have walls; balcony and
 * terrace are outdoor with railings along their edges; garden is outdoor without walls. A room next to an outdoor space
 * draws that wall at full thickness like an exterior wall (geometry.ts > wallRuns).
 */
export type RoomType = 'room' | 'garage' | 'balcony' | 'terrace' | 'garden'

/** Axis-aligned rectangle: (x, z) the back-left corner, w the width (x), d the depth (z). */
export interface Rect {
  x: number
  z: number
  w: number
  d: number
}

/**
 * Room: the main rectangle (x, z, w, d) plus optional extra parts. L, T and U shaped rooms and hallways are built from
 * several parts; there is no wall where parts meet (geometry.ts > wallRuns).
 */
export interface Room extends Rect {
  id: string
  name: string
  floor: FloorMaterial
  /** Linked Home Assistant area (area_id); room temperature and humidity are computed from it */
  areaId?: string | null
  /** Extra rectangular parts (for L, T, U shapes) */
  parts?: Rect[]
  /** Room type; 'room' when not given (indoor with walls) */
  type?: RoomType
  /**
   * Walls left out (open plan, a passage, a porch open to the garden): ids of neighboring rooms with no wall in between
   * (either room listing the other is enough) and sides ('back' | 'front' | 'left' | 'right') with no wall toward open
   * space (geometry.ts > wallOpen). A balcony or terrace side here has no railing.
   */
  open?: string[]
  /**
   * Half walls (a low divider between a kitchen and a living room): the same keys as `open`; HALF_WALL_H high. A wall
   * listed in both is open.
   */
  half?: string[]
  /** Color of its walls inside, #rrggbb (houseLook.ts > WALL_COLORS); white when not given */
  paint?: string
}

export type ItemKind =
  // lights
  | 'pendant'
  | 'floorLamp'
  | 'deskLamp'
  | 'wallLight'
  | 'ledStrip'
  | 'mirrorLight'
  | 'downlight'
  | 'ceilingStrip'
  | 'utilityLight'
  // devices
  | 'tv'
  | 'console'
  | 'monitor'
  | 'acUnit'
  | 'radiator'
  | 'boiler'
  | 'diffuser'
  | 'fan'
  | 'ceilingFan'
  | 'ceilingLight'
  | 'trackLight'
  | 'tableLamp'
  | 'thermostat'
  | 'airPurifier'
  | 'humidifier'
  | 'dehumidifier'
  | 'heater'
  | 'waterHeater'
  | 'fireplace'
  | 'acOutdoor'
  | 'towelWarmer'
  | 'speaker'
  | 'soundbar'
  | 'projector'
  | 'projectorScreen'
  | 'laserProjector'
  | 'computer'
  | 'doorbell'
  | 'smokeDetector'
  | 'siren'
  | 'leakSensor'
  | 'airQuality'
  | 'smartButton'
  | 'wallPanel'
  | 'router'
  | 'nas'
  | 'printer'
  | 'petFeeder'
  | 'powerMeter'
  | 'coffeeMachine'
  | 'kettle'
  | 'microwave'
  | 'airFryer'
  | 'waterValve'
  | 'homeBattery'
  | 'tree'
  | 'bush'
  | 'flowerBed'
  | 'gardenLight'
  | 'stringLights'
  | 'sprinkler'
  | 'lawnMower'
  | 'grill'
  | 'parasol'
  | 'lounger'
  | 'outdoorTable'
  | 'pool'
  | 'hotTub'
  | 'gate'
  | 'fence'
  | 'mailbox'
  | 'solarPanel'
  | 'weatherStation'
  | 'swing'
  | 'clothesRack'
  | 'awning'
  | 'car'
  | 'evCharger'
  | 'bicycle'
  | 'motorcycle'
  | 'workbench'
  | 'toolWall'
  | 'storageRack'
  | 'stairs'
  | 'garageDoor'
  // front of the house and street (kit/street.tsx)
  | 'streetLamp'
  | 'bench'
  | 'streetBin'
  | 'wheelieBin'
  | 'recycleBins'
  | 'hydrant'
  | 'trafficSign'
  | 'bollard'
  | 'bikeRack'
  | 'busStop'
  | 'steppingStones'
  | 'rock'
  | 'planter'
  | 'pergola'
  | 'fountain'
  | 'birdBath'
  | 'slide'
  | 'trampoline'
  | 'sandbox'
  | 'streetTree'
  | 'utilityPole'
  | 'outdoorShower'
  | 'manhole'
  | 'speedBump'
  | 'trafficCone'
  | 'gardenShed'
  | 'picnicTable'
  | 'plug'
  | 'powerStrip'
  | 'wallSwitch'
  | 'camera'
  | 'robotVacuum'
  | 'alarmPanel'
  // sensors
  | 'motionSensor'
  | 'tempSensor'
  | 'vibrationSensor'
  // structure
  | 'door'
  | 'window'
  // furniture
  | 'sofa'
  | 'armchair'
  | 'coffeeTable'
  | 'roundTable'
  | 'rug'
  | 'doormat'
  | 'bed'
  | 'nightstand'
  | 'wardrobe'
  | 'desk'
  | 'chair'
  | 'gamingChair'
  | 'diningTable'
  | 'kitchenCounter'
  | 'kitchenIsland'
  | 'tvUnit'
  | 'fridge'
  | 'stove'
  | 'sink'
  | 'bathtub'
  | 'toilet'
  | 'washbasin'
  | 'shoeCabinet'
  | 'bookshelf'
  | 'plant'
  | 'drawerUnit'
  | 'wardrobeSingle'
  | 'dresser'
  | 'mirrorCabinet'
  | 'laundryBasket'
  | 'trashBin'
  // appliances
  | 'washer'
  | 'dryer'
  | 'dishwasher'
  | 'oven'
  | 'tallCabinet'
  | 'wallCabinet'
  | 'cookerHood'
  | 'waterDispenser'
  // small devices
  | 'wallFan'
  | 'deskFan'
  | 'homepod'
  | 'deskCamera'
  | 'stickVacuum'
  | 'shower'
  // desk and decor
  | 'keyboard'
  | 'mouse'
  | 'mousePad'
  | 'monitorV'
  | 'deskPlant'
  | 'deskPalm'
  | 'pegboard'
  | 'painting'
  | 'aquarium'
  | 'fishbowl'
  | 'mirror'
  | 'soapDispenser'
  // pets (cats and dogs in the house) and their things
  | 'cat'
  | 'dog'
  | 'catBed'
  | 'dogBed'
  | 'petBowl'
  | 'litterBox'
  | 'catTree'
  | 'dogHouse'
  | 'petToy'
  // household items (kit/household.tsx)
  | 'nightLight'
  | 'floodlight'
  | 'lightPanels'
  | 'neonSign'
  | 'portableAc'
  | 'woodStove'
  | 'exhaustFan'
  | 'turntable'
  | 'floorSpeaker'
  | 'streamingBox'
  | 'smartDisplay'
  | 'voiceAssistant'
  | 'safe'
  | 'fireExtinguisher'
  | 'chime'
  | 'parkingSensor'
  | 'smartHub'
  | 'serverRack'
  | 'solarInverter'
  | 'phone'
  | 'ups'
  | 'toaster'
  | 'multicooker'
  | 'blender'
  | 'freezer'
  | 'wineFridge'
  | 'ironingBoard'
  | 'bathScale'
  | 'toothbrush'
  | 'sauna'
  | 'barStool'
  | 'crib'
  | 'pouf'
  | 'coatRack'
  | 'treadmill'
  | 'exerciseBike'
  | 'rowingMachine'
  | 'yogaMat'
  | 'piano'
  | 'officeChair'
  | 'wallClock'
  | 'alarmClock'
  | 'vase'
  | 'photoFrame'
  | 'candles'
  | 'christmasTree'
  | 'wallShelf'
  | 'hangingPlant'
  | 'chevalMirror'
  | 'whiteboard'
  | 'petFountain'
  | 'petDoor'
  | 'petCage'
  | 'chickenCoop'
  | 'hoseReel'
  | 'rainBarrel'
  | 'greenhouse'
  | 'hammock'
  | 'patioHeater'
  | 'firePit'
  | 'birdFeeder'
  | 'generator'
  | 'ladder'
  | 'skylight'
  | 'column'
  // technical side of the house (kit/utility.tsx)
  | 'heatPump'
  | 'ventilation'
  | 'bufferTank'
  | 'infraredPanel'
  | 'manifold'
  | 'ceilingAc'
  | 'flowMeter'
  | 'waterSoftener'
  | 'waterPump'
  | 'fuseBox'
  | 'accessPoint'
  | 'irrigation'
  | 'rangeHood'
  // the way in (kit/entrance.tsx)
  | 'keypad'
  | 'intercom'
  | 'parcelBox'
  | 'drivewayGate'
  | 'barrier'
  | 'carport'
  // sound, games, small helpers (kit/leisure.tsx)
  | 'avReceiver'
  | 'subwoofer'
  | 'ceilingSpeaker'
  | 'arcade'
  | 'vrHeadset'
  | 'pixelClock'
  | 'guitar'
  | 'gameTable'
  | 'weightBench'
  | 'irBlaster'
  | 'smartGarden'
  | 'standMixer'
  // around the house (kit/yard.tsx)
  | 'windTurbine'
  | 'pizzaOven'
  | 'beehive'
  | 'well'
  | 'flagpole'
  | 'satelliteDish'
  | 'basketballHoop'
  | 'snowman'
  | 'tractor'
  | 'caravan'
  | 'eScooter'

export interface Item {
  id: string
  kind: ItemKind
  x: number
  z: number
  /** Height above the floor (like a monitor on a desk). Wall items give their own height. */
  y?: number
  /** Rotation around the Y axis (radians). The front faces local +z. */
  rot: number
  /** Name given by the user; else the main entity's name or the kind name */
  name?: string
  /**
   * Main Home Assistant entity: sets the 3D look (on/off, light, door open) and the main control.
   * Items are independent of HA; the binding is a property given later.
   */
  entityId?: string | null
  /** Extra entities: any HA entity (temperature, humidity, plug, lock, battery...). Shown and controlled on the card. */
  extras?: string[]
  /** Door/window hinge side, looking at the door from inside the room (default left) */
  hinge?: 'left' | 'right'
  /** Which way the door/window opens: into its room (in, default) or to the other side of the wall (out / neighbor room) */
  swing?: 'in' | 'out'
  /** Window that does not open (fixed glazing): one pane, no swing arc, no opening direction; a window sensor leaves it shut */
  fixed?: boolean
  /**
   * Double window (two casement sashes hinged at the outer edges, meeting at a middle post; GitHub issue #7): the left
   * sash follows the first window sensor bound to it, the right sash the second (model/sashes.ts). Ignored when fixed.
   */
  double?: boolean
  /**
   * Stairs: walls along the long sides (seen from the bottom of the stairs looking up). They render like walls, block
   * walking and items stand against their outer faces (model/stairs.ts; GitHub issue #10).
   */
  walls?: 'left' | 'right' | 'both'
  /** Length of items with adjustable length (local x, m): desk */
  len?: number
  /** Drawer unit of the desk */
  drawers?: 'none' | 'left' | 'right' | 'both'
  /** Colors: top (desktop) and body (drawers, legs) */
  top?: string
  body?: string
  /** Aquarium: last feeding time (ISO) */
  fedAt?: string
  /** Shape option: shower cabin square or round (quarter circle) */
  shape?: 'square' | 'round'
  /** Kind-specific option (catalog OPTIONS.variants): TV 'stand' (on a unit/table) | 'wall' (on the wall), mirror 'tall' | 'small', oven 'under' | 'tall', counter 'straight' | 'lLeft' | 'lRight', power strip '2'...'8' (outlets), rug 'rect' | 'round' | 'cowhide' | 'zebra' | 'sheep' (shape), ceiling fan '3' | '4' | '5' (blades) */
  variant?: string
  /** Utility light cover: none, frosted panel, wraparound diffuser or louvered grid. */
  cover?: 'none' | 'frosted' | 'wrap' | 'louver'
  /** Camera mount (model/cameraMount.ts): the surface (a wall by default), the item it is on and where on it */
  mountSurface?: 'wall' | 'tree' | 'fence' | 'gate'
  mountTargetId?: string
  mountPoint?: 'trunk' | 'panel' | 'postLeft' | 'postRight' | 'postCenter'
  /** Camera heading relative to its support, in degrees; the side of a fence or a gate it faces */
  mountYaw?: number
  mountSide?: 'front' | 'back'
  /** Second size: arm length of an L counter (from the back wall), depth (length) of a ceiling LED strip and of a rug */
  len2?: number
  /**
   * LED option. Counter: under the upper cabinets (lights the counter) or in the plinth (lights the floor).
   * TV: backlight ('back'); bed: strip on the headboard ('strip') or from behind onto the wall ('back'); ceiling fan: light
   * kit under the blades ('under'). When not given it counts as on if a suitable light is bound (bindings.ts > ledOf).
   */
  led?: 'none' | 'under' | 'plinth' | 'back' | 'strip' | 'floor'
  /**
   * Entity driving the LED feature (TV backlight, headboard, counter LED): chosen separately on the card and also bound as
   * an extra entity. Automatic when not given (bindings.ts > ledSource).
   */
  ledEntity?: string
  /**
   * Light intensity factor (1 = 100%; 10%-300% on the card). The light cast into the room and the visible glow are
   * multiplied by it; the HA brightness applies on top. Products differ in brightness, so the user adjusts it.
   */
  intensity?: number
  /** Hung on the wall (only for rules.ts > MOUNTABLE kinds: power strip). When not given, on the floor or a surface. */
  mount?: 'wall'
  /** Beam angle of a downlight (degrees, full cone; 20-150 on the card, 90 when not given). */
  beam?: number
  /**
   * Built-in sink and faucet of the kitchen counter or island: its position, or none. Counter: when not given it sits in the
   * middle unless a separate sink stands next to the counter. Island: none when not given (model/counter.ts).
   */
  sink?: 'none' | 'left' | 'center' | 'right'
  /**
   * Built-in dishwasher of the kitchen island: beside the sink on its left or right (at that end of the island without a
   * sink), or none (when not given). Left and right as seen standing at the cabinet side (model/counter.ts > islandParts).
   */
  dishwasher?: 'none' | 'left' | 'right'
  /** What a piece of kitchen furniture is made of: its sections and its fronts (model/kitchen.ts) */
  kitchen?: Kitchen
  /**
   * Group id (grouped lights bind to the same entity). Bindings of items in the same group change together (layoutStore
   * bind / unbind / makeMain).
   */
  group?: string
  /** Tilt of a garden spotlight, degrees from vertical (20 when not set) */
  tilt?: number
  /** Power source of a garden light (wired when not set): an unbound solar light turns on by itself at night */
  powerSource?: 'wired' | 'solar' | 'battery'
  /**
   * Cat or dog: the id of the item it sleeps in (a cat bed, dog bed, dog house or a person's bed on the same floor). When not
   * set, or when that item is gone, it picks a bed itself (model/pets.ts > chooseGoal).
   */
  bed?: string
}

/**
 * A kitchen counter, an island, a wall cabinet or another piece of a kitchen (model/kitchen.ts): its sections from left to right as
 * seen standing in front of them, and how its fronts look. Missing fields: the way the kind comes.
 */
export interface Kitchen {
  /** Below the worktop: 'doors', 'drawers', 'sink', 'hob', 'dishwasher'... (BaseUnit) */
  base?: string[]
  /** Above each of them, or what a wall cabinet is made of: 'door', 'glass', 'shelf', 'hood'... (WallUnit) */
  wall?: string[]
  /** Sections of the arms of an L or U counter, each as seen from its own front */
  left?: string[]
  right?: string[]
  /** Fronts: without handles, the same glossy, with handles, framed */
  front?: 'flat' | 'gloss' | 'handle' | 'shaker'
  /** Metal of the handles, the tap and the edges */
  metal?: 'black' | 'steel' | 'brass'
  /** Color of the wall cabinets (the color of the others when not set) */
  upper?: string
}

/** A level (floor). */
export interface Level {
  id: string
  name: string
  /** Floor number: 0 ground, 1 first floor, -1 basement (0 when not given). Lower levels are drawn below in the scene. */
  elevation?: number
  rooms: Room[]
  items: Item[]
}

/**
 * How the Dashboard of a home is arranged (ui/Dashboard.tsx, model/dashboardLayout.ts); missing fields mean the default. Card
 * keys: `room:<roomId>`, `side:<name>`, `chip:<name>`, `scenes`, `favorites`. Row keys: `<itemId>|<entityId>` in a room
 * card, the entity id in the favorites and scenes cards. Saved with the plan, so it syncs like the plan.
 */
export interface DashboardLayout {
  /** Card order; cards missing from it follow in their default order */
  order?: string[]
  /** Hidden cards and summary tiles */
  hidden?: string[]
  /** Per card: row order and hidden rows */
  rows?: Record<string, { order?: string[]; hidden?: string[] }>
  /** Entities pinned to the Favorites card, in order */
  favorites?: string[]
}

export interface Layout {
  version: 1
  levels: Level[]
  /** Arrangement of the Dashboard of this home (missing: default) */
  dashboard?: DashboardLayout
  /**
   * Compass direction of the top of the plan (-z), degrees (0 north, 90 east; 0 when not given). The sun's angle on the
   * house follows it (scene/sun.ts): in walk mode sunlight comes in through the right window.
   */
  up?: number
  /**
   * The home is a flat in a building (apartment mode, model/apartment.ts): floor is the building floor of the plan's ground
   * level (elevation 0; 0 the building's ground floor). It has no roof, the street is drawn that many floors below, and
   * its entrance door opens onto the stairwell: nobody waits outside it.
   */
  apartment?: { floor: number }
  /**
   * Who lives here (model/household.ts): each person's name, gender (their look) and bed. When not set, the household is the
   * size chosen in the People panel (useView.residents) with the default looks and any free bed.
   */
  household?: Household
  /** How the house looks from outside; missing fields: model/houseLook.ts > DEFAULT_LOOK */
  look?: HouseLook
  /** Days of waste collection entered by hand (model/wasteRounds.ts); they count together with those Home Assistant knows */
  waste?: WasteRound[]
}

export type WasteKind = 'mixed' | 'packaging' | 'paper' | 'bio' | 'glass' | 'other'

/** One kind of waste and the days it is collected */
export interface WasteRound {
  id: string
  kind: WasteKind
  /** The first day: "2027-01-05" */
  from: string
  /** Comes back every so many weeks, on the same weekday of every month ("the first Tuesday"), or not at all (0) */
  every: number | 'month'
  /** Days on which it does not come after all */
  skip?: string[]
  /** What 'other' is ("Bulky waste") */
  name?: string
}

/** Roof: tiled hip roof, the same shape in standing seam metal, flat roof with a parapet ('concrete') */
export type RoofStyle = 'tile' | 'metal' | 'concrete'

/** Outside of the house (Layout.look, model/houseLook.ts) */
export interface HouseLook {
  roof?: RoofStyle
  /** Colors as hex */
  roofColor?: string
  facade?: string
  /** Cladding of the walls around the front door and of a garage */
  accent?: 'none' | 'wood' | 'stone' | 'panel'
  /** Solar panels on the roof: on the side that looks at the sun or on every side; missing: model/houseLook.ts > solarOf */
  solar?: 'none' | 'sun' | 'all'
  /** Strings of lights: missing or 'auto' in the festive season (model/festive.ts), always, never; and the color of their bulbs (missing: warm) */
  festive?: 'auto' | 'on' | 'off'
  festiveColor?: 'warm' | 'cold' | 'color'
  /** The garden: missing or 'auto' by the time of the year (model/seasons.ts), or always the same season */
  garden?: 'auto' | 'spring' | 'summer' | 'autumn' | 'winter'
}

/** Gender of a household member: picks their look (hair, clothes) in scene/humanLook.ts > residentLooks, together with their age */
export type Gender = 'female' | 'male'

/** A person living in the home (Layout.household) */
export interface Resident {
  id: string
  name: string
  gender: Gender
  /** A teenager: a little smaller and younger than a woman or a man; grown up when not set */
  age?: 'teen'
  /** Id of the bed (a `bed` item on any floor) they sleep in; any free bed when not set or when that bed is gone */
  bed?: string
  /** Their person entity in Home Assistant (person.*): they are drawn only while it says they are home */
  entity?: string
}

export interface Household {
  people: Resident[]
  /** Person entities the user removed from the household: not added by themselves again (model/residents.ts > householdOf) */
  ignored?: string[]
}

/** wall: a wall of room id (wall: its Room.open key, the neighbor room's id or the side facing open space) */
export type Selection = { type: 'room' | 'item'; id: string } | { type: 'wall'; id: string; wall: string } | null
