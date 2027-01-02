# Moj dom 3D on a wall tablet

An Android tablet on the wall can run the whole home: the screen stays on, a clock takes over while nobody touches it, open
cards close by themselves, and a PIN keeps children and guests out of the settings. All of it is one switch, and every
part can be changed.

- [Which app to open it in](#which-app-to-open-it-in)
- [Turning the wall tablet on](#turning-the-wall-tablet-on)
- [Building on a tablet or a phone](#building-on-a-tablet-or-a-phone)
- [Keeping the screen on](#keeping-the-screen-on)
- [The clock](#the-clock)
- [Photos](#photos)
- [The PIN](#the-pin)
- [Leaving and good night](#leaving-and-good-night)
- [What helps in daily use](#what-helps-in-daily-use)
- [If the tablet is slow](#if-the-tablet-is-slow)

Any size works. On a tablet of 8 inches or more that hangs on its side, the card of a device or room stands beside the home;
on an upright one it opens from below, and the home moves up.

First [install Moj dom 3D in Home Assistant](home-assistant.md) and draw your home, on a computer or
[on the tablet itself](#building-on-a-tablet-or-a-phone): the plan is stored in Home Assistant, so every device has it as soon as it
signs in with **the same Home Assistant user**. (Another user starts with
an empty plan. To give the tablet its own user, use **Plan history > Download all homes** and open that file on the tablet in
**Edit**.)

## Which app to open it in

| | Good for | Know that |
| --- | --- | --- |
| **Home Assistant app** (Play Store) | The simplest way: already signed in, Moj dom 3D is in the sidebar | Turn on **Settings > Companion app > Other settings > Keep screen on**, and hide the sidebar in your Home Assistant profile. Assist can be typed to, not spoken to. |
| **Fully Kiosk Browser** | A tablet that shows nothing else: starts by itself, no bars, wakes when its camera sees motion | Some functions belong to its paid Plus license, among them **Advanced Web Settings > Enable JavaScript Interface**, which lets Moj dom 3D dim the real screen at night and use the tablet's own motion detection. |
| **Chrome** | Trying it out | Choose **Add to Home screen** in the menu: from that icon Moj dom 3D opens without the address bar. |

Address for Fully Kiosk and Chrome:

- installed from the Marketplace ([option 1](home-assistant.md#option-1-marketplace)):
  `http://homeassistant.local:8123/homescape_files/`. Only Moj dom 3D shows, without Home Assistant around it.
- as an app ([option 2](home-assistant.md#option-2-app-home-assistant-os)): open Moj dom 3D from Home Assistant's sidebar once
  and use the address you see then.
- with the files in `/config/www` ([option 3](home-assistant.md#option-3-files-in-configwww-and-a-webpage-dashboard)):
  `http://homeassistant.local:8123/local/homescape/index.html`.

The first time, Home Assistant's own login page asks for the user and password; Moj dom 3D never sees them.

**Home Assistant runs on the tablet itself?** Then its address in the tablet's browser is `http://127.0.0.1:8123`. Install
Moj dom 3D from the Marketplace, open it from the sidebar, or use `http://127.0.0.1:8123/homescape_files/` for the app alone.
For a browser this address is as good as https: it keeps the screen on reliably and lets you speak to Assist. Home Assistant
and the 3D home share one processor then: if it gets slow, see [below](#if-the-tablet-is-slow).

## Turning the wall tablet on

**Settings** (the gear at the top right; on a phone in the "More" menu) **> Wall tablet > This tablet hangs on the wall**.

| Setting | With the switch on | What it does |
| --- | --- | --- |
| Keep the screen on | on | See [below](#keeping-the-screen-on). |
| Clock while nobody touches it | 5 min | A large clock covers the home. |
| What it shows | Large clock | Or **Photos**: [your own pictures](#photos) with a small clock. Or **Living home**: the camera walks slowly around your home. |
| Darker at night | on | From 23:00 to 7:00, and while the alarm is set to night, the clock is dark; in Fully Kiosk the screen is too. |
| Wake it by motion | only by a touch | Pick a motion or presence sensor near the tablet: when it sees someone, the home comes back. |
| Back to the whole home | 2 min | Open cards close and the whole home shows again. |
| It opens with | 3D home | Or the Dashboard, and on which floor. |
| PIN for changes | none | See [below](#the-pin). |

The settings belong to the device: your phone and your computer keep their own. While someone draws the plan or watches a
camera, the clock and the way back wait at least 15 minutes.

## Building on a tablet or a phone

In **Edit** your finger always moves the camera, whatever lies under it, so nothing gets moved by accident:

| What you want | What you do |
| --- | --- |
| Look around | One finger turns the picture, two fingers zoom and move it. |
| Add something | Tap a card at the bottom, then the place in the home. Or pull the card up into the home. |
| Choose something | Tap it. It gets a blue outline and a pill with round buttons. |
| Move it | Drag the **round blue button**. Or rest your finger on it until it comes along, then drag. |
| Turn it, flip a door | The buttons beside the blue one. |
| Change its height on a wall | Drag the arrow beside the blue button up or down. |
| Move it by a hair | The four arrows on the card, also held down. |
| Move a wall of a room | Tap the room, then drag the arrow beside that wall. |
| All settings | **More** on the card (on a phone), for instance the elements of a kitchen. |

A second finger always turns and zooms. If something was just being moved, it goes back to where it stood; the arrow for undo at the
top takes back everything else. On a phone the small arrow in the corner of the cards folds them away.

## Keeping the screen on

How it works depends on where Moj dom 3D runs; the setting says which of these it is:

- **https address, or `127.0.0.1`:** the browser is asked to keep the screen on. This is the reliable way.
- **http address** (usual at home): browsers do not offer that call there, so a tiny silent video plays instead. This works
  in most browsers, but not in all: if the tablet still goes dark, set the screen timeout in Android's display settings to
  the longest value, or use one of the next two.
- **Home Assistant app:** use its own **Keep screen on** as well.
- **Fully Kiosk Browser:** its own settings decide.

Keep the tablet plugged in. If it offers a battery protection (charging up to 80 %), turn it on: a battery that is always
full ages quickly.

## The clock

It shows the time, the weather with the coming days, and up to six lines that are worth knowing right now: what needs a look,
running timers, the bins to put out, the newest message of Home Assistant, the next event, music, open doors and windows, lights, the alarm, who
is home. The text moves a little every minute, so nothing burns into the screen, and the 3D home rests to save power.

It goes away

- on a touch: that touch does nothing else, no light is switched by accident,
- when the chosen sensor sees someone,
- when someone rings the doorbell (the live picture opens),
- when the alarm goes off or a timer rings.

## Photos

The tablet can be a photo frame while nobody uses it: **What it shows > Photos**. The pictures come from Home Assistant, in
random order, a new one every 45 seconds. A small clock, the weather and the three most important lines stay on them.

1. In Home Assistant, open **Media** in the sidebar, then **My media**, and add your photos. A folder of its own ("Family")
   keeps them apart from other files. Albums of photo services you have connected to Home Assistant work too.
2. In Moj dom 3D, under **What it shows > Photos**, press **Change**, open that folder and press **Show the photos in this
   folder**. Folders inside it are included.

JPEG, PNG, WebP and AVIF work. Photos an iPhone saves as HEIC cannot be shown by most tablets and are skipped: export them as
JPEG. When there is no photo to show, the clock takes over.

## The PIN

With a PIN, editing the plan, the settings, the connection and the homes ask for it. Lights and devices stay free for
everyone. A second switch also asks for it before a lock is opened, the garage or a gate is raised and the alarm is turned
off. Once entered, it is not asked again until nobody has touched the tablet for a few minutes.

It is a child lock of this one browser, **not** a protection of your home: whoever can open Home Assistant in another way does
not need it. Locks and alarms that ask for a code in Home Assistant still ask for it. If you want a tablet that cannot open
the front door at all, give it a Home Assistant user of its own and leave the lock out of its plan.

If you forget it, clear the site data of the browser: the plan comes back from Home Assistant.

## Leaving and good night

Two buttons in the card of the home (and on the Dashboard) see to the whole home at once. Each opens a window that first
shows what is still on, open or unlocked:

| | **Leaving** | **Good night** |
| --- | --- | --- |
| Lights | all inside; the ones outside if you want | all but the bedrooms; those if you want |
| Music and TV | off | off, not in the bedrooms |
| Air conditioning, fans | off | stay as they are |
| Door locks | locked | locked, the car too |
| Garage and gate | if you want | closed |
| Windows with a motor | closed | closed, not in the bedrooms |
| Blinds and curtains | if you want | closed |
| Robot vacuum | starts if you want | |
| Alarm | away | night |

Every line has a switch, and a press on a line with several devices lets you leave single ones out (the lamp of the
aquarium). The tablet remembers both. **Also run** adds a scene or a script of Home Assistant, for instance one that lowers
the heating. Open doors and windows that cannot be closed from here, and a stove or an iron that is still on, are named at
the top.

After the press every line gets a check mark when its devices have followed, and says which one does not answer. A lock, a
garage door or an alarm gets it only when Home Assistant knows its state. If your alarm system has several panels, the one
that stands in your plan is used.

On a tablet on the wall, **Leaving** does not lock you in: the lock of the front door, the light in its room, the garage
and the alarm wait until the door has been opened and closed again (with a door contact bound to the door in **Edit**),
or for a minute (without one). **Now** does not wait, **Stop** leaves the rest as it is. Any other lock waits too while
its own door stands open. On a phone nothing waits: whoever presses it there is on the way already. After **Good night**
the light in the room of the tablet stays on for 45 seconds (if the tablet is in your plan: the item **Wall tablet**),
and the tablet shows the dark clock.

## What helps in daily use

- **Hold for what matters:** locks, garage doors, gates and turning the alarm off need a press of about a second, so a touch
  in passing opens nothing.
- **Favorites:** the star at the top of a device's card pins it. What is pinned stands in the card of the home, under the
  scenes, and first on the Dashboard, with its button. **Customize** on the Dashboard pins, hides and reorders everything
  else: scenes, helpers, automations. What is hidden in Home Assistant (**Visible** in
  the settings of an entity) does not appear here either.
- **Helpers:** the switches, numbers, choices, times, texts and counters you create in Home Assistant under **Settings >
  Devices & services > Helpers** can be set from the tablet, for instance a guest mode or the time to wake up that your
  automations use. Give a helper an area, and it stands with that room; the others share a card on the Dashboard.
- **Automations** have a card on the Dashboard with a switch and a button that runs them right away.
- **Search** (the magnifier): a few letters find a device, a room, a scene, an automation or a helper, with its button in the
  list; also devices that have no place in the plan yet.
- **Cameras:** a press on a camera shows its live picture; it can be made small and stay beside the home.
- **Who was at the door:** when somebody rings, the live picture opens, and the tablet keeps three pictures of the camera there, even
  if that window is switched off. If nobody opens the door, it says so afterwards: a chip and a line on the clock with the face of
  whoever rang, until someone looks. The pictures stand in the house log, in the card of the doorbell and below the cameras on the
  Dashboard, for ten days and on this tablet only; a press opens them large, to be saved or deleted. It works with a doorbell that
  has a camera (or a camera beside it), and only while Moj dom 3D is open. If nothing happens when yours rings, bind its button to
  the doorbell of the plan in **Edit**. **Settings > Sounds and messages > Keep pictures of who rings** switches it off and deletes
  them.
- **Heat map:** the thermometer in the column of buttons (on a phone in the menu with three dots) colors every room by its temperature:
  blue is cold, orange warm, white comfortable, gray has no sensor. Below it stand the coldest and the warmest room, and the
  buttons for humidity and, where something measures it, CO₂.
- **House log:** the clock with the arrow in the column of buttons (on a phone in the menu with three dots) lists what happened at
  home: who came and who left, doors and windows, who rang, locks and the alarm; lights, devices and motion have buttons of their
  own. The arrows beside the day go back up to nine days. Drag the slider at the bottom, and the 3D home shows how it was at that
  moment; the play button lets the whole day run by. Press a room or a device to see only what happened there. Meanwhile nothing
  can be switched by accident, and **Now** brings the present back. It reads the history Home Assistant keeps anyway (ten days,
  unless you changed that) and stores nothing itself.
- **What needs a look:** a chip at the top left when a window is open while the heating runs, the garage has been open for a
  while, a battery is low, a plant wants water or water runs where it should not.
- **Timers:** create them in Home Assistant under **Helpers** (type **Timer**), for instance one for the kitchen. A touch starts
  one for 1 to 30 minutes, its chip counts down on every tablet, and it rings until someone presses it. Timers your automations
  count down with (a light that goes off after two minutes) stand in the list, but do not ring.
- **The washing machine has finished:** also the dryer, the dishwasher and a 3D printer. The tablet plays a melody (not between
  23:00 and 7:00), shows a green chip and a line on the clock, and the machine in the 3D home gets a green display. It goes
  away when you press **Emptied**, when the machine starts again, or when its door is opened (if a door contact is connected to
  it). It works with a machine that reports its state, or with a plug that measures power: connect the power sensor to the machine
  in **Edit**. To switch it off: **Settings > Sounds and messages > Say when a machine has finished**.
- **Waste collection:** from five in the afternoon on the day before, the tablet says which bins go out, on the screen, in its chips and
  on the clock, and the bins stand in front of the 3D home in their colors. Press **Bins are out** and they roll to the street; the
  other tablets and phones know it too. The days come from you or from Home Assistant:
  - **Enter them in the app:** press **Enter the waste collection** in the card of the whole home (or **Settings > Sounds and
    messages > Days of the waste collection**). Press a day in the month, choose the bins that are emptied then and how often:
    every week, every two, three or four weeks, every month, or once. A day that is left out for a holiday: press it, press the
    bin, **Only this day**. Later the same window opens from the chip with the bin, **Change the days**.
  - The integration **Waste Collection Schedule** from the Marketplace knows the collections of many towns, also from a calendar
    file of yours. Its calendar and its sensors are found by themselves.
  - Any other calendar of Home Assistant with the kinds as titles of its events: Paper, Packaging, Organic waste, Mixed waste,
    Glass.

  If the app does not recognize your calendar, pick it under **Settings > Sounds and messages > Calendar of the waste collection**.
  The reminder is switched off there too.
- **Morning and evening light:** the home stands in the light of the sun outside: golden with long shadows after sunrise and before
  sunset, blue when it gets dark. The sun in the top bar (on a phone in the menu with three dots) and **Settings > Appearance > Time
  of day** keep a morning, a day, an evening or a night that you like; **Automatic** follows the sun again.
- **The garden through the year:** trees blossom in spring, turn yellow and red in autumn, drop their leaves and stand bare in
  winter, by the date and by where your home is. **Settings > Appearance > Garden through the year** keeps the season you like best.
- **Festive lights:** in December the house in the picture has lights on its roof, and on New Year's Eve the tablet counts down and
  fireworks go up over it. **Settings > Appearance** has the switch, the color of the lights and a button to try the fireworks.
- **Music and radio:** press a speaker or a TV, then **Choose what to play**: radio stations, playlists and whatever else
  Home Assistant lists for that player. What was chosen last stays on its card, one press away. The radio stations come from
  the integration **Radio Browser**, which Home Assistant sets up by itself. Speakers that Home Assistant can group (Sonos,
  Bluesound, Music Assistant and others) show **Plays together with**.
- **Announcements:** **Announce** in the card of the home (the megaphone on the Dashboard) tells everyone something: press a
  ready message such as "Dinner is ready." or write one, pick the speakers once, and they say it. It speaks on voice
  assistants of Home Assistant, on Amazon Echo devices (integration **Alexa Devices**), on a tablet with **Fully Kiosk** and on
  every speaker Home Assistant can play something on. Speakers need a voice of Home Assistant: **Settings > Voice
  assistants**, or an integration such as **Google Translate text-to-speech** or **Piper**. The button is there as soon as
  something at home can speak.
- **Lists and calendars:** the shopping list and the family calendar of Home Assistant have a chip and a card on the Dashboard.
- **Assist:** write to it in the search (the magnifier). The microphone shows only in Chrome on an https address or on
  `127.0.0.1`.
- **Messages:** persistent notifications of your automations ("Water the garden") appear on the screen and on the
  clock until someone dismisses them.
- **Updates:** Moj dom 3D says when there is a new version and what is new in it. Press **Update**, put it off until tomorrow, or
  skip it until the next one ([more about updates](home-assistant.md#updates)). After an update on another device, a wall tablet
  loads the new version by itself while nobody uses it.
- **Sound:** browsers keep a page silent until it is touched for the first time. After a restart of the tablet touch the screen
  once, so timers, the doorbell and alerts can be heard. An app that lets pages play sound by themselves can spare you that
  (Fully Kiosk: **Web Content Settings > Autoplay Audio**; Home Assistant app: **Settings > Companion app > Autoplay videos**).

## If the tablet is slow

Moj dom 3D measures how fast the tablet draws and lowers the picture quality by itself (**Settings > Appearance > Picture
quality > Auto**). **Lite** draws no shadows and no constant animation. **Large clock** instead of **Living home** lets the
tablet rest and stay cool. A tablet with Android 10 or newer and an up-to-date Chrome (or Android System WebView) is a good
start; very old ones may not draw 3D at all: the app then says so, with what to try.
