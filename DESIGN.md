# Moj dom 3D: DESIGN.md

The single source of truth for visual and interface decisions. In code: UI tokens in `src/index.css`, device colors in `src/ui/tints.ts`, 3D colors in `src/scene/kit/palette.ts`, the house from outside in `src/model/houseLook.ts`.

## 1. Art direction

**The house itself is the control panel.** A modern isometric dollhouse, like an architect's model that came alive: every item carries the state of its real device. Neutral glass floats over the scene; the scene always plays the lead, and color belongs to the devices.

- **Day:** a bright studio in warm daylight, soft shadows, real materials (oak, linen, painted wall, stone, brushed steel) in calm natural tones. Lamps that are on still show, faintly.
- **Morning and evening:** the sun comes in low and golden from where it stands outside, one side of the house glows, the other lies in cool shade, and the shadows reach far over the ground. The studio around the home takes the color of the sky: warm towards the sun, cooler away from it. Everything keeps its own color, never an orange filter over the picture; behind clouds the evening goes pale.
- **Blue hour:** after sunset the sky keeps a last violet and blue light, lamps and lit windows already show, outlines stay readable.
- **Night:** a graphite blue ground, moonlight, and lamps that light their rooms with real light that falls through doors and windows onto the ground outside. Night is the product's strongest moment; give it care.
- **From outside** the house looks like one: a white facade, wood at the entrance, dark window frames, an anthracite tiled roof with gutters. The roof lifts like a dollhouse lid as soon as you come closer or press it.
- **Walls** read like a sketch: camera-facing exterior walls are cut low, far ones stay full height; interior walls are full height and can be lowered. Cut edges are dark, so the plan reads at a glance.
- **Objects** are built from geometry with small bevels, true to the size and proportions of the real thing. A clear silhouette first, then the one or two details that make it recognizable (a handle, a display, a seam).
- **Motion tells state:** a fan spins, steam rises, a drum turns, a door opens, a robot drives its lanes, a plant droops. Plus short transitions that tell a change of context: switching homes the camera rises, glides sideways and descends (about 2.6 s); the Dashboard's cards rise one after another (200-520 ms). All soft; none with "reduce motion". No decorative animation.
- **Made for a tablet on the wall:** it must read from two meters away and work with a thumb. One large value per tile, large controls, nothing that depends on hovering.

## 2. Color

### Interface (day / night)

| Token | Day | Night | Use |
| --- | --- | --- | --- |
| `--ground` | `#e6e8ea` | `#11141a` | Scene and page background |
| `--surface` | white 76% | `rgb(25 27 33)` 74% | Floating cards (`.glass`) |
| `--surface-solid` | `#ffffff` | `#1b1d23` | Cards without glass (Lite), dialogs |
| `--surface-2` | `#f0f1f4` | `#282b33` | Tiles and sections inside cards |
| `--ink` / `-2` / `-3` | `#15171c` / `#50555f` / `#737883` | `#f4f5f7` / `#b7bbc5` / `#8b909c` | Text: value, label, detail |
| `--line` | `#e2e4e9` | `#32353f` | Dividers, outlines |
| `--brand` | `#3d5afe` | `#93a5ff` | The app itself: selection, the tool in use, primary button. Never a device |

The active tab and the active choice among equals are filled with `--ink` (black by day, white at night), not with the brand color.

### What devices do

One color per meaning, everywhere (chips, tiles, switches, sliders, Dashboard, clock). A component gets it from `tintOf` / `tintIn` and paints with `var(--tint)`; the class `.tinted` makes an icon disc of it.

| Token | Day | Night | Meaning |
| --- | --- | --- | --- |
| `--sun` | `#f7b52c` | `#ffc650` | Light that is on |
| `--heat` | `#f4642e` | `#ff8a58` | Heating |
| `--cool` | `#2f80ff` | `#62a5ff` | Cooling, water |
| `--cover` | `#0f9f8f` | `#3ccfbe` | Blinds, shutters, curtains |
| `--media` | `#8451f0` | `#ae8bff` | TV, speakers |
| `--air` | `#1098b8` | `#4ac7e4` | Fans, purifiers, ventilation |
| `--ok` | `#16915a` | `#4fd394` | Safe, locked, produced power |
| `--warn` | `#b96a00` | `#ffb74a` | Open, needs a look |
| `--miss` | `#dc4437` | `#ff7a6d` | Alarm, unlocked, delete |

- A lamp's own color wins over yellow: its bar, its icon and its swatch show the color it really has.
- A device that is off is gray. Color never stands alone: an icon or a word says the same.
- Text and signs on a filled device color come from `onTint` (or the class `text-on-tint`), never plain white: by day they are white, at night dark, since the colors of the night are light.
- Charts have their own steps of these hues (`--chart*`, `--from-*`), checked for contrast on both surfaces and for color blindness.

### 3D

The palette (`palette.ts`) is natural and slightly cool: walls `#f2efe9` with a dark cut edge `#5b5e66`, oak `#c99f6e`, walnut `#7d583d`, linen `#e3dccf`, sage fronts `#93a195`, slate sofas `#636c78`, cognac leather `#a9693f`, anthracite metal `#3b4148`, steel `#c4c6c9`. Small things (books, throws, flowers, toys) carry the strong colors. The brand blue is only for selection, guides and handles, never for furniture. There are no separate night materials; the light changes.

State colors in the scene: cooling `#7cc7ff`, heating `#ffa36b`, alarm `#e2564b`, status light on `#2fbf71`.

**Finishes** are computed in the shader from positions in meters (`kit/surface.ts`), sharp from up close and calm from afar: wood grain, fabric weave with a soft edge, painted wall, stone, tiles, parquet, herringbone, grass, roof tiles, facade cladding. Steel reflects a studio environment; nothing is mirror-like.

## 3. Typography

| Role | Font | Where |
| --- | --- | --- |
| Interface | Plus Jakarta Sans (variable) | The whole UI, values included; large values with tight tracking |
| Technical | JetBrains Mono 400/500 | Entity ids, addresses, keys |

Fonts come from `@fontsource` packages (no internet needed; they work in the Home Assistant app too). Scale: 10.5-11 (badges, entity ids) · 12-13 (details) · 14-15 (names, buttons) · 17-20 (card titles, values) · 26-44 (the clock, the climate target) · larger only on the wall clock. Weights 500 to 650.

Scripts outside the bundled subsets (for example Cyrillic in the UI font, Devanagari, Chinese, Japanese, Korean) fall back to the system font through the font stacks in `index.css`. Headings are sentence case; no uppercase labels above them.

## 4. Layout

```
┌ (home · floor) ───────── ( View | Dashboard | Edit ) ───────── (search · walk · sound · light · settings · connection) ┐
│ (2) (29) (22.5°) (21° Clear) (1 open) (56) (4 kW) ...      chips, one scrolling row        ┌ tools ┐ ┌── Card 380 ──┐ │
│ Edit: tool palette                                                                         │  pill │ │ clock, alerts│ │
│                                                                                            └───────┘ │ rooms, or the│ │
│                              3D house (fits the area left of the card)                               │ room / device│ │
│                                                                                                      └──────────────┘ │
│ View: (Whole home) (Room 22.8°) (Room) ...                 room bar, full width                                       │
│ Edit: search · tabs · cards with 3D thumbnails             build bar, ~190 px tall                                    │
└───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- Everything floats in pills and cards 16 px from the edges (8 px on phones), 8 px apart. Radii: cards 28 px, dialogs and popovers 22 px, tiles and buttons 14 px, small buttons 10 px, bars and chips fully round.
- **Touch targets at least 44 px** (`h-11`), the main ones 48-64 px. Fine sliders exist only in Edit.
- The card stands beside the home from 1024 px on, and on small tablets on their side (8 inches are about 960 x 600). On low screens in Edit the build bar ends at the card, which keeps the whole height.
- Narrow screens (upright tablets, phones): the card opens from the bottom as a sheet whose height can be dragged; the top bar shows icons, the rest is in its three-dot menu; the tool column is gone.
- Short screens (≤ 859 px tall, such as a tablet lying on its side): the tool column keeps the whole home, plan view, roof and people, the rest is behind three dots.
- A row that does not fit scrolls sideways (with a plain mouse wheel too) and fades out at its end. Text in other languages can be much longer than English: buttons, segments and rows truncate (…) instead of overflowing.

## 5. Component language

- **Glass (`.glass`):** a translucent surface with a 22 px blur, a hairline border and a soft two-layer shadow. The blur is computed again on every 3D frame, so only the picture quality High has it; below that the cards are nearly solid, in Lite solid.
- **Icon disc:** every device, room, chip and alert starts with a round icon, neutral when nothing happens, tinted when on. A room's disc is filled sun yellow while a light is on in it.
- **Tile:** a `surface-2` rectangle with the disc at the top left, the value large at the top right, then the name and one line of state. The whole tile is the button.
- **Big slider (`BigSlider`):** the bar itself is the control, 64 px tall (52 in rows, 40 on the Dashboard); the filled part has the device's color, name and value stand in the bar, a short grip marks the edge. No separate knob.
- **Switch:** 48 × 28 px, in the device's color when on.
- **Segments:** a rounded track with one raised choice, for two to five equal options.
- **Hold button:** for what a stray touch must not do (unlock, open the garage, disarm): tinted, says "Hold to ...", fills while held for 0.7 s; a short press only changes its label to "Hold the button" for two seconds.
- **Popover:** opens below its chip or button, 340 px wide (the width of the screen on phones), scrolls inside, closes with a press outside.
- **Dialogs** stand in the middle over a dimmed scene (from the bottom on phones) with a round close button; a button that deletes asks for a second press and turns red.
- **Waste collection:** a month whose days carry small dots in the colors of the bins; the picked day is dark. Beside it (below on phones) the bins as chips in their color, how often each comes, and the list of what was entered, the next one first.
- **Cards** never scroll sideways.

### Top bar, chips and tools

- **Top bar:** three pills. Left: a black house badge, the home switcher, the floor switcher with the number of floors. Middle: View · Dashboard · Edit. Right: search, fullscreen, walk, sound, time of day, settings and the connection (a filled brand blue circle while connected, with a label when it is not).
- **Chips** (View): one row of round pills under the bar, each an icon disc and a value: what needs a look (amber or red, only when there is something), timers, the next waste collection with a dot in the color of each bin, lights on, temperature, weather, open doors, running devices, power, security, people, cameras, to-do lists, calendar. A press opens the list behind the chip with the switches in it. No captions: the icon and the value have to be enough, the full name is in the tooltip.
- **Tool column:** a vertical pill beside the card: card open / closed, whole home, plan view, roof, people, then rotate or pan, zoom, turn, room names, inner walls, help. The tool in use has a brand blue tint.
- **Room bar:** a black "Whole home" pill, then a round icon, name and temperature for every room.
- **Search (⌘K):** a glass card in the upper third with a large field; results with their disc, name, place and state and a round power button; scenes, automations, helpers and devices without a place in the plan as rows with their own control, which open below when pressed; a sentence nobody in the list answers to can be sent to Home Assistant's Assist, the answer stands above the list.
- **Settings:** one dialog with pages (Wall tablet, Appearance, Sounds and messages, Home Assistant) in a list on the left (on phones a row on top), rows of a name, one short explanation and the switch or choice on the right.
- **Home and floor menus:** rows with a check on the active one, a pencil and a bin at the end; floors have a badge (ground, 1, 2, B1). Below: add a floor or a basement, show the lower floors, the roof.
- **Lost connection:** a glass pill with a red icon under the top bar says so after four seconds, with "Try now"; the house keeps its last states.
- **Demo page** (https://rexrec1.github.io/antar.si/): instead of the connection a filled "Get Moj dom 3D" button and "GitHub"; on the first visit a centered intro card whose main button installs the app in Home Assistant.

### View cards

- **Home:** a large clock and the date, amber or red rows for what needs a look (a clock button puts one off until tomorrow), scenes as chips, the favorites as rows with their control, rooms as tiles in two columns.
- **Values** (helpers and settings of a device): a slider where the range is short, else a field between round - and + buttons; a choice as a pill that opens its list; day and time in the tablet's own calendar and clock; a counter with a large number. **Run** is a round play button that turns into a check mark for a moment.
- **Room:** name and air, a big slider for all its lights, **moods** as swatches showing their colors (Bright, Cozy, Movie, Night light, Sunset, Ocean, Forest, Northern lights), then the devices as tiles; a press on a tile switches, its corner opens the device. Its helpers stand below as rows.
- **Light:** the brightness bar in the light's own color, then as far as the lamp can: White (a bar from candle to daylight, with named stops), Color (a large wheel and swatches), Effects.
- **Climate:** a 270° dial in the color of the mode, the target very large in the middle, the current temperature and what it is doing below it, round - and + buttons, modes as tiles.
- **Cover:** a picture of the blind, curtain, awning or garage door that is the control: drag its edge. Open, stop, close below it; slats have a second bar.
- **Player:** cover art as a blurred backdrop, title and artist, progress, large previous / play / next, a volume bar, the sources.
- **Lock, alarm, robot, fan, water heater...:** one large picture or value, then two or three large buttons. The robot's card shows its own map and the rooms to clean as chips.
- **History:** one line, or bars per hour, in the device's color, with a range switch; a band for doors, lights and motion. A finger on it shows the value of that moment.
- **Energy:** the home in the middle, around it sun, wind, grid, battery and car, with dots running the way the power goes, faster for more; the ring around the home shows where it comes from.

### Cameras

A dark theater over the dimmed home: the live picture edge to edge with rounded corners, a red "Live" dot, name and room at the top, round glass buttons below (sound, picture, full screen, small window), pan and tilt as a small pad, the door lock and the light of the same device beside it, the other cameras as a strip of small pictures. The grid shows all of them. The small window floats over the home and can be dragged. A camera without a picture says in one sentence why, on the same dark surface.

Who rang is shown in the same dark theater: the time and the door at the top, the moments of the ring as a row of times, the others who rang as a strip of small pictures. In the log, in alerts and on the clock the picture of a visitor stands where the icon would be, always with the words beside it.

### Dashboard

A frosted backdrop, at most 1500 px wide: the home's name and the date, "Turn off all lights (N)" and "Customize" on the right; five summary tiles; then room cards in a masonry layout of up to three columns, and a 380 px column with security, timers, calendar, lists, helpers, locks, safety, cameras, players, energy, people and automations. Long lists fold and get a search field. A room card has its disc, name and air, a row for all its lights, and a row per device: tinted disc, name, state, the one control that fits (switch, - / +, arrows, play, hold button), a brightness bar under a light that is on.

**Customizing:** the controls give way to tools (grip, arrows, star, eye); hidden things stay visible at half strength until "Done".

### The wall clock

A graphite gradient with a cool light in one corner, nearly black at night. The time as large as fits, a faint AM / PM, the date below; on the right the weather and the next days; at the bottom up to six rows with discs: what needs a look, a running timer, messages, the next event, music, open windows, lights, who is home. At night it dims (with Fully Kiosk Browser the real screen too). The whole picture shifts by a few pixels every minute so nothing burns in. The other clock is the living home itself: the camera walks slowly around it, a smaller time stands in the corner.

### Edit mode

- **Build bar (like a building game):** a search box and icon tabs (Rooms, Furniture, Lights, Climate, Media, Security, Sensors, Smart devices, Kitchen, Appliances, Bathroom, Desk and decor, Pets, Garden and balcony, Garage and vehicles, Doors and windows), below them cards with the item's real 3D thumbnail, name and size. The active card has a brand border. A finger scrolls the cards sideways; pulled up or held for a moment a card comes along, a tap chooses it.
- **Ghost:** the item itself, translucent and gently floating over a footprint: green where it fits, red where it does not, with a tag that says "drop" or why not.
- **Selection:** a 3.5 px brand blue outline around the item, its bounding box and its footprint; area selection a dashed box; hover only a faint footprint. A small glass bubble above it: rotate, duplicate, delete, flip. Rooms show edge handles.
- **Moving with a finger:** a glass pill below what is selected, with a round 56 px button in the brand color in its middle: the only thing a finger moves it by. Beside it 44 px buttons to turn it, flip a door, or an arrow for its height on a wall; a room has a smaller round button with a double arrow beside each of its walls. They follow what they move, and the panels fade while something is carried.
- **The low card of a phone:** icon, name and place, "More" and a cross in the first row; four arrows, copy and delete in the second. At most 120 px high, so the home stays in sight; the build bar is gone meanwhile.
- **The kitchen's card** draws the front of the kitchen as it stands, wall cabinets above, base units below: each element a button of its own shape (drawers, doors, rings of a hob, the window of an oven), the chosen one filled with the brand color. Below it the kinds to choose from, in two columns, and the buttons to move it, add another and take it away.
- **Wall item height:** up / down arrows in a brand blue circle at the item's side, facing the camera, always large enough to grab.
- **Cards:** sections in outlined boxes, segments for kinds, fine sliders for sizes, round swatches for colors (the chosen one ringed). A setting that does not fit stays unchanged and a toast says why.
- **Bindings:** rows with name, kind and state; the main entity carries a "Main" badge, the others a star (make main) and a cross. The picker shows suggestions first.
- **Exterior:** facade, cladding, roof style, roof color, solar panels, as swatches and segments.
- **Starting over** and **deleting a room** say what goes with it in numbers, ask once more in red, and can be undone.
- **Empty plan:** a hint card in the middle of the empty ground; the right card has the steps, "Set up automatically from Home Assistant areas" and the devices without a place.

### The quick pill and labels

- **Room label:** a white pill with name, temperature, humidity and a yellow dot while a light is on; its size in Edit. Two labels never lie on each other: the smaller room's gives way.
- **Quick pill** (hovering a device, or touching a cabinet with a light): the round main button in the device's color, name and state, one extra control by kind and an arrow for the details. Above the item, never under the pointer or over a panel. A press on the item switches it; what has to be held opens its card instead.
- **First-person walk:** a small white crosshair that turns into a sun yellow ring over a device; name, state and keys at the bottom; on touch a joystick and "Run". Full-height walls and ceilings, sun only through windows and open doors.

### The scene

- **Light:** one soft sun with percentage-closer shadows, a studio environment for reflections, contact shadows where things meet the floor. Each lamp lights only its own room; through an open door a door-shaped beam falls into the next one; at night windows glow onto the ground. A strip LED is a continuous line with a soft wash on the surface it hits, never dots. No halos in front of lamps: the lamp body glows and the room shows the light.
- **Walls and corners** join seamlessly, 10 cm thick, with a dark base on the ground floor.
- **Doors:** white frame; interior doors oak, the front door anthracite, a steel handle whose lock is red when locked and green when unlocked; a blue arc on the floor shows the swing. **Windows:** anthracite frame, clear glass that brightens with the day, linen curtains by default; blinds and shutters inside or outside follow their motor.
- **Kitchens:** fronts in one plane without handles by default, a dark gap along the worktop instead; also glossy, with bar handles, or framed with knobs. Sage, cream or wood below a pale stone worktop with a thin edge, black, steel or brass metal, glass cabinets with plates and glasses in them, the worktop's stone going on up the wall to the wall cabinets. Joints are painted lines that fade from afar. Hobs show their hot zones, ovens glow, hoods draw the steam.
- **Appliances:** steel, white and black glass; drums turn, displays say how long it still takes.
- **Devices** look like products of today: white or anthracite bodies, one small status light, a readable display where the real one has it (temperature, remaining time, percentage). They are recognizable by their silhouette in a thumbnail of 66 px.
- **Screens:** a TV that is on plays a film (letterboxed, five short scenes); paused, it freezes with a pause sign. Monitors show a desktop. Off, dark glass.
- **Plants and garden:** leaves with a slight stir, grass that breaks into tufts from up close, water one looks into: the light that plays on its floor, steps bent by the waves, the sky on top, foam where it falls, trees in two greens, flowers as the strongest color outside.
- **The garden goes through the year:** fine bare branches in winter, a haze of buds, pink and white blossom, fresh green, ocher, gold and red in October, then leaves on the lawn. The colors are those of a real garden, a little muted; only a few leaves are in the air at a time. The lawn is freshest in May and dull in winter.
- **Vehicles:** modern shapes with dark glass, light strips front and back; a translucent ghost while the car is away.
- **Roof:** tiled, metal or flat; gutters, ridge caps, a chimney for a fireplace, solar panels that shimmer while they produce.
- **People:** friendly figures between a game character and a real person: women (1.66 m), men (1.77 m), teenage girls (1.54 m) and boys (1.59 m), each with a slightly larger head and eyes than in life, a small nose and a calm smile. Bodies and clothes are soft, continuous shapes, never assembled boxes: knits with stitches, hoodies, open shirts and blazers over a tee, denim, wide trousers, sneakers; hair in locks that catch the light. Clothes are in warm, unsaturated colors, teenagers may wear one brighter piece. They walk, sit, type, cook, read, watch TV, sleep; they never stand in the way of a press. Home Assistant's people have their names (and photos in the lists).
- **Pets, passing cars, pedestrians and birds** make the house live, quietly: nothing outside is louder or brighter than what happens in the house.
- **Festive lights:** strings of small warm bulbs that follow the edges of the roof, hang in the conifers and on the railings, with a wreath on the front door; cold or colored ones as a choice. They glow, they do not blink. **Fireworks** at midnight on New Year's Eve are the one moment the interface steps aside: large digits, one greeting, a dark sky with the year written in it.
- **Waste bins:** the only bright colors in front of the house (gray, yellow, blue, brown, green), because the color is the message. They wait by the wall with a small tag, and roll off leaned back on their wheels.
- **Heat map:** the only time the home gives its colors away. Each room with all that stands in it looks like clay in one color: blue
  for cold (and damp), a light neutral for comfortable, orange for warm (dry, stale); mid gray where nothing measures. Everything
  outside is gray. Light and shade only model the shapes, so a color means the same at noon and at night. The value stands large in
  the room's tag: color never says it alone. Two hues and a neutral middle, checked for color blindness; never a rainbow.
- **House log:** the home goes back in time without a filter or a frame around it: the same picture in the light of that moment, a dark
  tag where something is just happening. The list is a calm column of times, each with a small disc in the color of its kind (people
  blue, doors teal, visits purple, security red); what is still ahead of the shown moment is faint. The slider is one bar across the
  screen: the night shaded, a thin tick in the same colors for every event, a thumb a finger can hold.
- **An alarm** turns every room red and pulses, with a red edge around the screen and a band to disarm it.

### Sound

- Natural and mechanical sounds are realistic recordings (AI-generated, Stable Audio 3); electronic beeps are synthesized. Realistic but soft: apart from alerts no sound dominates, and interface sounds are short and dull. Sounds come from the device's place; in the walk they are muffled from other rooms.
- The speaker button opens a switch, a master level and eight categories with their own switch and level.

## 6. Icons

Every UI icon is **Lucide** (`lucide-react`), 18-22 px with a 2-2.2 px stroke. Item kinds: `ui/kindIcons.ts`; rooms by what they are used for: `ui/roomIcons.ts`. No hand-drawn SVG icons and no emoji.

## 7. Don'ts

- External 3D models, photo textures, HDR skies.
- Decorative animation that does not tell state.
- Device colors for the interface, or the brand color for a device.
- A control that only works by hovering, or smaller than 44 px outside Edit.
- Cards so large they cover the scene: the house must always stay visible.
- Em dash and en dash characters.
