<h1 align="center">Moj dom 3D</h1>

<p align="center">Your Home Assistant home as a live, interactive 3D dollhouse, made for the tablet on your wall.</p>

<p align="center">
  <a href="https://my.home-assistant.io/redirect/hacs_repository/?owner=rexrec1&amp;repository=antar.si&amp;category=integration"><img src="docs/media/button-marketplace.svg" alt="Install Moj dom 3D from the Marketplace of Home Assistant" height="72"></a>
  <a href="https://my.home-assistant.io/redirect/supervisor_addon/?addon=4a200cee_homescape&amp;repository_url=https%3A%2F%2Fgithub.com%2Frexrec1%2Fantar.si"><img src="docs/media/button-install.svg" alt="Install Moj dom 3D as an app of Home Assistant OS" height="72"></a>
</p>

<p align="center">
  <a href="https://rexrec1.github.io/antar.si/">Try it in the browser</a> ·
  <a href="docs/home-assistant.md">How to install it</a> ·
  <a href="docs/wall-tablet.md">Hang it on the wall</a> ·
  <a href="https://rexrec1.github.io/antar.si/promo.mp4">Watch the video</a>
  (<a href="https://rexrec1.github.io/antar.si/promo-sl.mp4">v slovenščini</a>)
</p>

<p align="center">
  <a href="https://github.com/rexrec1/antar.si/actions/workflows/ci.yml"><img src="https://github.com/rexrec1/antar.si/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-blue" alt="License: GPL-3.0"></a>
</p>

<p align="center">
  <a href="https://rexrec1.github.io/antar.si/promo.mp4"><img src="docs/media/promo.webp" alt="Moj dom 3D: the roof lifts off a lit house, a tap lights the lamps, a camera opens its live picture, the father comes home to his teenagers, a lamp changes its color, snow falls on the house, and a walk leads into the kitchen. A press opens the whole video." width="880"></a>
</p>

Moj dom 3D draws your home in 3D in the browser and keeps it in sync with Home Assistant: lights glow in their rooms, the
TV plays, doors and windows open with their sensors, the vacuum drives its lanes, and people and pets move through the
house. Tap anything to switch it, open it for every control, tap a camera for its live picture. The first plan is built
automatically from your Home Assistant areas and devices; you shape it further directly in 3D.

| | |
| --- | --- |
| ![The sample home at night: lamps light their rooms and shine out of the windows](docs/screenshots/night.png) | ![An evening in autumn: a low sun lights the house and the yellow trees, their shadows reach over the lawn and the walls](docs/screenshots/evening.png) |
| ![A green kitchen in the evening: drawers, sink and dishwasher under one worktop, two ovens at work, light below the wall cabinets](docs/screenshots/kitchen.png) | ![Building the kitchen in 3D: an element of the counter is chosen, the card beside it offers what else it could be](docs/screenshots/building.png) |
| ![A family of four with their names in front of the television, the dog beside them](docs/screenshots/people.png) | ![Dashboard with a card per room, security, timers and the calendar](docs/screenshots/dashboard.png) |
| ![All cameras side by side](docs/screenshots/cameras.png) | ![The house log: someone rang at three o'clock, their picture hangs at the front door of the 3D home](docs/screenshots/visitors.png) |
| ![The closed house in the evening: snow lies on the roof, the trees and the garden](docs/screenshots/winter.png) | ![The clock of a wall tablet with the weather and what needs a look](docs/screenshots/clock.png) |

## Features

- **Live 3D home**: lights, climate, covers, media players, fans, vacuums, locks, alarms, sensors and more, each with its
  own 3D look and movement. Real materials, soft shadows, lamps that light their rooms and shine out of the windows at
  night. The light follows the sun outside: golden with long shadows in the morning and the evening, a blue hour, then the night.
  When your weather entity says snow, it settles on the trees and the roof.
- **295 kinds of things**, from light bulbs, blinds and heat pumps to a robot mower, a litter box and a pizza oven. They
  show what their entities say: readings on displays, open doors and lids, turning drums, a charging car, a thirsty plant.
- **Recognizes your devices**: names in 15 languages, one device is one item however many entities it has, and everything
  gets a sensible place.
- **Live cameras**: tap a camera in the 3D home and its video opens (WebRTC, HLS, MJPEG or pictures, whatever the camera
  offers), with sound, zoom, pan and tilt, all cameras side by side, or a small window beside the home. When someone
  rings, the picture opens by itself with the door's lock next to it, and a few pictures are kept: you see later who was there.
- **People by themselves**: Home Assistant's people are in the house with their names and photos: women, men and teenagers,
  each with a look of their own. They come in through the front door, leave through it, and go where your motion, occupancy,
  presence and room sensors find someone.
- **Control everything with a thumb**: brightness in the light's own color, white from candle to daylight, a color wheel,
  effects and moods for a whole room; the picture of a blind to drag; a dial for the climate; cover art, volume, radio
  stations and playlists; the robot's own map and single rooms to clean. What a stray touch must not do (unlock, open the
  garage, disarm) has to be held.
- **For the tablet on the wall**: one switch keeps the screen on, shows a clock or your photos while nobody touches it, brings
  the whole home back and protects the settings with a PIN. **Leaving** and **Good night** see to the whole home with one
  press, **Announce** lets every speaker say that dinner is ready. See [Moj dom 3D on a wall tablet](docs/wall-tablet.md).
- **What the home wants to tell you**: a window open while heating, water where it should not be, empty batteries, a stuck
  robot; Home Assistant's messages; timers with a bell; calendars and to-do lists; the forecast; the history of every
  sensor; where power comes from and goes; Assist in the search.
- **House log**: who came and who left, which doors opened, who rang, with their picture. A slider takes the 3D home back to any
  moment of the last ten days, or lets the whole day run by like a film.
- **More to see at a glance**: a heat map of temperature, humidity and CO₂; the bins of tomorrow's waste collection in front of the
  house; lights on the roof in December, and fireworks at midnight on New Year's Eve.
- **A garden that goes through the year**: blossom in spring, red and yellow leaves in autumn that fall onto the lawn, bare branches
  in winter, by the date and the place of your home, or always the season you like.
- **Dashboard**: every room and device as cards you can arrange, hide and pin. Your helpers (guest mode, wake-up time, a
  counter) and automations are there too, ready to be set, switched and run.
- **Search for everything**: devices, rooms, scenes, automations and helpers, each with its button right in the list.
- **Build your plan in 3D**: draw rooms and wall segments, add floors and roofs, place things, bind them to entities. Leave
  walls out, make them half walls or cut doorless openings into them. Stairs, L-shaped sofas, garage doors as
  wide as two cars; facade, cladding, roof and solar panels. Several homes, each with its own floors. On a phone or a tablet your
  finger moves the camera and a round button moves what you have selected, so nothing gets moved by accident.
- **Kitchens out of elements**: drawers, doors, sink, hob, oven, dishwasher, wine fridge, corner, wall cabinets, tall cabinets, hoods and
  islands, side by side without a gap, or a whole kitchen in the shape of an L or a U. Press an element to change it; every door and
  drawer opens, and the machines built in show when they run.
- **Start from a floor plan** (beta): turn a picture, PDF or SVG of your floor plan into rooms, walls, doors and windows. You
  correct and check the result before anything is added, and the file never leaves your browser. See
  [importing a floor plan](docs/floor-plan-import.md).
- **Houses and flats**: an apartment mode for a flat on any floor of a building, with the street far below and no roof.
- **Walk through it**: a first-person mode with the real sun position, stairs between floors and doors that open.
- **Life in the house**: people cook, read, watch TV and sleep at night; pets, visitors, street life outside. Spatial sound:
  appliances, rain, birds and the street, quieter behind walls.
- **15 languages**: English, Deutsch, Español, Français, Italiano, Nederlands, Polski, Português, Русский, Slovenščina,
  Türkçe, हिन्दी, 日本語, 한국어, 中文. The language of Home Assistant or of the device is used automatically.
- **Fully local**: Moj dom 3D is static files served by your Home Assistant and runs in your browser. No cloud, no account, no
  tracking, and it never sees your password. Once installed it works on your home network even without internet.
- **Updates in the app**: a new version announces itself and says what is new in it. Install it with one press, without
  restarting Home Assistant, put it off until tomorrow, or skip it until the next one.
- **Your plan is safe**: it is stored in Home Assistant under your user and included in your backups. Moj dom 3D never
  overwrites data it cannot read, keeps a copy before replacing a plan, and can restore any of them from **Plan history**.
  See [where your data lives](docs/home-assistant.md#where-your-data-lives).
- **No 3D model files**: there is not a single GLB, glTF or OBJ file in Moj dom 3D. Every object, from the sofa to the
  street lamps and the people, is generated by code, and all of that code was written by AI. The sounds were made with
  AI too.

## Getting started

### In Home Assistant (recommended)

<a href="https://my.home-assistant.io/redirect/hacs_repository/?owner=rexrec1&amp;repository=antar.si&amp;category=integration"><img src="docs/media/button-marketplace.svg" alt="Install Moj dom 3D from the Marketplace of Home Assistant" height="64"></a>

1. Press the button: your own Home Assistant opens and asks to add this repository to its Marketplace. Add it.
2. On the page of **Moj dom 3D** press **Install**, then **Add** in the window that opens. The app is downloaded (about 20 MB).
3. Open **Moj dom 3D** from the sidebar. It uses your login and builds the first plan from your areas and devices.

By hand: **Marketplace > Installed > Add from link**, and paste this address:

```
https://github.com/rexrec1/antar.si
```

This works on every kind of installation, also when Home Assistant runs on the tablet itself. On **Home Assistant OS** you can
install it as an app instead, with the second button at the top. All ways, also for older versions of Home Assistant, are
described in [docs/home-assistant.md](docs/home-assistant.md).

### Standalone or for development

Requires Node.js 22.13 or newer.

```bash
npm install
cp .env.example .env.local   # optional: set HA_URL to your Home Assistant address
npm run dev                  # http://localhost:5190
```

Open the connection in the top right and **sign in with Home Assistant**: Home Assistant's own login page opens, and
your password never reaches Moj dom 3D. A long-lived access token works too. Without a connection you can explore the demo
homes.

With `HA_URL` set, the development server proxies Home Assistant, so no CORS configuration is needed. `npm run build`
produces a static site in `dist/` that can be hosted anywhere (see [docs/home-assistant.md](docs/home-assistant.md) for the
CORS setting when it is not served by Home Assistant).

## Development

```bash
npm run typecheck     # TypeScript
npm run lint          # oxlint
npm run i18n:check    # every user-facing text has a translation
npm run check         # browser regression tests (dev server running, Chrome installed)
npm run shot          # screenshot of the scene to shots/scene.png
npm run media         # the screenshots of this README and the Home Assistant app page
```

The architecture, the folder layout and the rules for the 3D scene are in [CLAUDE.md](CLAUDE.md), the visual language in
[DESIGN.md](DESIGN.md), how to contribute in [CONTRIBUTING.md](CONTRIBUTING.md). Every model can be seen on its own in the
model lab: add `#models` to the address.

Built with Vite, React, three.js with React Three Fiber, zustand, Tailwind CSS and home-assistant-js-websocket.
Third-party licenses: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Where it comes from

This is a modified version of [**Homescape** by Murat Öztürk](https://github.com/muratozturkdev/homescape), based on its
release 0.6.0. Since December 2026 this repository adds, among other things, the modern look of the house, its people and the
interface, live cameras, Home Assistant's people, 42 more kinds of things, the wall tablet mode and Slovenian; since version
0.8.0 it has a name of its own. The [changelog](homescape/CHANGELOG.md) lists everything. (Folders, addresses and stored data
keep the old name inside, so nobody loses a plan.) If you like it, give the original a star: it is how people find it.

<p align="center">
  <a href="https://github.com/muratozturkdev/homescape"><img src="docs/media/button-star.svg" alt="Star the original Homescape on GitHub" height="64"></a>
</p>

## License

Moj dom 3D is free software under the [GNU General Public License v3.0 or later](LICENSE): you may use, study, share
and change it, and anyone who distributes it, changed or not, must pass on the source under the same license. The
libraries, fonts and generated sounds it uses keep their own terms ([THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)).
