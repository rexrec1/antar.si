# Running Moj dom 3D inside Home Assistant

Moj dom 3D can open from Home Assistant's sidebar. Inside Home Assistant it reuses the frontend's own login: there is no
second sign-in and Moj dom 3D never stores a token. Pick one of the two ways below.

| | App (ingress) | Files in `/config/www` + Webpage dashboard |
| --- | --- | --- |
| Works on | Home Assistant OS, Supervised | Every installation (also Container and Core) |
| Updates | From the Apps page | Copy the new build over the old one |
| Sidebar entry | Automatic ("Moj dom 3D"), for every user | You add a Webpage dashboard |

Apps were called add-ons before Home Assistant 2026.2.

## Option 1: app

<a href="https://my.home-assistant.io/redirect/supervisor_addon/?addon=4a200cee_homescape&amp;repository_url=https%3A%2F%2Fgithub.com%2Frexrec1%2Fantar.si"><img src="media/button-install.svg" alt="Install Moj dom 3D in Home Assistant" height="72"></a>

1. Press the button. Your own Home Assistant opens and asks, the first time, whether to **add the repository** of the app: add it.
   (The page in between, My Home Assistant, wants to know the address of your Home Assistant once. It stays in your browser.)
2. The page of **Moj dom 3D** opens in Home Assistant: press **Install**, then **Start**, and turn on **Show in sidebar**.
3. Open **Moj dom 3D** from the sidebar.

The same by hand: go to **Settings > Apps**, select **Install app**, choose **Repositories** in the top-right menu, add
`https://github.com/rexrec1/antar.si`, close the dialog, find **Moj dom 3D** in the list and go on with step 2.

If the original [Homescape](https://github.com/muratozturkdev/homescape), on which this app is based, is installed already, use
only one of the two: both keep your plan in the same place, under your Home Assistant user. This version takes the plan over as
it is and keeps a copy of it (home menu > **Plan history**). Once you have edited the plan here, the original says that it comes
from a newer version and leaves it alone.

### What the installation does

Home Assistant downloads the ready-made files of the app (about 20 MB, published by this repository with every release) and puts
them behind a small web server that only Home Assistant can reach. In the first minutes after a release these files may not be
there yet: then the app is built from its source on your device, which takes a few minutes on a Raspberry Pi. The log of the
Supervisor says which of the two it was.

To install your own build instead (for example while developing):

```bash
npm install
npm run build:app   # builds and copies dist/ to homescape/www/
```

Copy the `homescape/` folder to `/addons/homescape/` on the Home Assistant machine (Samba or SSH app), then check for updates
on the Install app page; the app appears under **Local apps**. With `homescape/www/` present the app uses those files and
downloads nothing.

## Option 2: files in /config/www and a Webpage dashboard

1. Download the ready-made files, [homescape.tar.gz](https://rexrec1.github.io/antar.si/app/homescape.tar.gz) (about 20 MB), and
   unpack them. Or build them yourself on a computer with Node.js 22.13 or newer: download this repository, then
   `npm install && npm run build`; the files are in `dist/`.
2. Copy the files to `/config/www/homescape/` on the Home Assistant machine, so that `/config/www/homescape/index.html`
   exists. (Create the `www` folder if it is missing and restart Home Assistant once, so it starts serving `/local/`.)
3. Open **Settings > Dashboards > Add dashboard > Webpage**, enter `/local/homescape/index.html`, give it a title
   (Moj dom 3D) and an icon (`mdi:home-variant-outline`), and save. It appears in the sidebar.

Files under `/config/www` are served without authentication: anyone who can reach your Home Assistant can download the
app's code, but not your data. Your entities, areas and plan are only loaded over the authenticated connection.

## How the connection works

- **Inside the Home Assistant frontend** (app panel or Webpage dashboard), Moj dom 3D runs in a same-origin iframe and uses
  the frontend's connection (`window.parent.hassConnection`). The language follows your Home Assistant profile unless you
  pick another one in Moj dom 3D's settings.
- **Opened directly from Home Assistant's address** (for example `http://homeassistant.local:8123/local/homescape/index.html`
  in a new tab), Moj dom 3D signs in through Home Assistant's own login page at that address.
- **Anywhere else** (the development server, your own web server), use the connection button in the top right: sign in with
  Home Assistant (OAuth, recommended) or paste a long-lived access token. When the app is served from another origin
  (for example `https://homescape.example.com`), allow it in Home Assistant: **Settings > System > Network > HTTP server >
  CORS allowed origins**. Older versions have this setting in `configuration.yaml` instead:

  ```yaml
  http:
    cors_allowed_origins:
      - https://homescape.example.com
  ```

  The development server (`npm run dev` with `HA_URL` in `.env.local`) proxies Home Assistant, so no CORS setting is
  needed there.

## The first plan

On the first visit Moj dom 3D lays out your home from Home Assistant's areas: rooms with furniture, doors and windows, and your
devices in them. The better Home Assistant knows your home, the closer the plan is to it:

1. **Areas** (**Settings > Areas, labels & zones**): one for every room, also for the garage, the terrace, the garden and the
   driveway. Moj dom 3D tells from the name what kind of room it is, in 15 languages.
2. **Floors** (on the same page): put every area on its floor and give the floor its level, 0 for the ground floor, 1 above it,
   -1 for the basement. They become the floors of the plan, with stairs from one to the next.
3. **Devices**: put each device into the area it stands in.

A home with floors, with seven rooms or more, or with anything outdoors (a garage, a terrace, a balcony) becomes a house: a hall
with the front door and the stairs, the living room next to the terrace, windows in the outer walls, the garage with its
driveway. A smaller home is laid out in rows. Move, resize and turn everything in **Edit** until it looks like yours.

To lay it out again after you have changed the areas, empty the plan in **Edit** (the eraser in the toolbar; a copy is kept) and
press **Or set it up automatically from the Home Assistant areas**.

## Who lives here

The people of Home Assistant (**Settings > People**) move in by themselves, with their names and photos. They are in the 3D home
while Home Assistant says they are home, leave through the front door and come back through it. When a sensor knows the room
somebody is in (Bermuda, ESPresense), they are in that room.

Home Assistant does not know what anybody looks like. The button with the figures in the column on the right (on a phone **People
and pets** in the menu with the three dots) shows the household: give everyone a look, **Woman**, **Man**, **Teen girl** or **Teen
boy**, and a bed for the night, add people who have no account in Home Assistant, and cats and dogs.

## Where your data lives

Moj dom 3D has no server and no account, and your home stays in your network. To start from a picture of your home, see
[importing a floor plan](floor-plan-import.md); for a tablet on the wall, [Moj dom 3D on a wall tablet](wall-tablet.md).

| What | Where | Who can see it |
| --- | --- | --- |
| Your homes and plans | Home Assistant, in your user's frontend storage (`/config/.storage/frontend.user_data_<user id>`, key `homescape-plan`) | Your Home Assistant user |
| Previous versions of the plan | The same place, key `homescape-plan-backups` (up to 3) | Your Home Assistant user |
| A working copy and up to 5 replaced versions | This browser's local storage | This browser |
| Floor plan pictures and their drafts | This browser's database (IndexedDB `homescape-floor-plans`) | Everyone who uses Moj dom 3D in this browser |
| Settings of this device (wall tablet, PIN, picture quality, sound, language, connection) | This browser's local storage | This browser |

- **No internet needed.** Moj dom 3D makes no requests outside your Home Assistant: no cloud, no account, no tracking.
  Once installed it keeps working on your home network when the internet is down. (Installing or updating the app
  downloads it from GitHub, so that step needs a connection.) One thing is up to Home Assistant: for live video over WebRTC
  the browser uses the STUN server Home Assistant names for it, to find the way between the camera and the tablet, just like
  Home Assistant's own dashboards. The video itself goes straight from Home Assistant to the browser.
- **The app stores nothing.** Updating, stopping or uninstalling the Moj dom 3D app, or deleting the files in `/config/www`,
  does not touch your plan.
- **Backups:** Home Assistant backups include your plan, because they include `/config/.storage`. They do not include floor
  plan drafts: [save a project file](floor-plan-import.md#saving-your-work) to keep one.
- **Each Home Assistant user has their own plan.** Someone signing in with another user starts with their own. To share a
  home, sign in with the same user on those devices, or use **Plan history > Download all homes** and open the file in
  **Edit**.
- **The demo connection and the sample home are not saved to Home Assistant.** Edits made there stay in that browser.
- **Removing a Home Assistant user** removes that user's frontend storage, and with it their plan.

### What Moj dom 3D does to Home Assistant

It reads states, areas, devices and entities, the history, energy statistics, calendars, to-do lists, weather forecasts and
messages it shows, and the pictures of your cameras. It reads and writes the two storage keys above (plus
`homescape-plan-unreadable` if you choose to replace a plan it cannot read). It calls a service only when you press a
control, and sends text to Assist only when you write to it. It does not change your configuration, entities, dashboards or
automations; an automation can only be switched off and on and run from its list.

### How your plan is protected

- Nothing is written unless the plan in Home Assistant was read first; a failed read changes nothing.
- A plan Moj dom 3D cannot read, or one saved by a newer version, is never overwritten. Sync stops and your edits stay on
  that device until you update.
- Only your edits are written. A plan generated automatically never replaces the one in Home Assistant, so a device that
  lost its browser data gets your plan back.
- Before a plan is replaced, a copy is kept. Open the home menu and choose **Plan history** to see the copies, restore one
  or download all homes as a file.
- Plans saved by older versions are upgraded when they load, both from the browser and from Home Assistant.
