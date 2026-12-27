<img src="assets/icon.svg" width="64" height="64" alt="">

# Room Panels

A Home Assistant integration that gives every room its own fast dashboard, made for wall displays
such as the Shelly Wall Display: light scenes, lights, shutters and heating.

- **A page per room for wall displays** at `/wall/<room>`. It does not load the Home Assistant
  frontend, about 43 KiB of compressed script.
- **Only relevant updates.** The page subscribes to the entities of its room. Home Assistant filters
  on the server, so the display never hears about the rest of the home.
- **Feels like Home Assistant.** Same animations and the same popups: hold a light for brightness,
  color and color temperature, tap the heating for its dial, or a shutter for its window.
- **Sections from Better Areas.** Put kitchen and living room shutters together and show each area's
  heating below them. Changes in Better Areas reach open displays automatically.
- **Floor plans.** Show a floor, one area, the outdoors or one building outdoors from a plan in Better Areas.
- **Schedules** for heating and shutters, by time and sun, with overrides for winter, guests or holidays
  that combine.
- **Airing.** Turn on **Open shutters with their window** in Better Areas → Plugins to raise a
  shutter when you open a window or door. It returns to its previous position when the last sash
  closes. A double window can have two contacts and still counts as one.
- **Room devices** in Home Assistant show open windows and the current and next schedule values.
- **Notifications.** A window left open in another room, the doorbell with its camera, or whatever an
  automation wants to say, on top of the page and spoken if you like.
- **Pages for the whole house.** Switch a guest mode, run scripts, turn off all lights, see low
  batteries, open windows and updates, and watch your cameras. Open them as a tab on any display.
- **The same room in the sidebar** and as a dashboard card (`custom:room-panels-card`), following
  your theme.
- **Connected with a code.** No typing of passwords on the wall, and no administrator rights for the
  display.
- **Made to be left alone.** Displays reconnect after restarts, follow configuration changes and
  load new versions by themselves.
- **Set up in the sidebar**, in an editor with a live preview in the exact size of your display.
  In English and German.

## Installation

Needs Home Assistant 2026.10 or newer.

1. In HACS, add this repository as a custom repository of type _Integration_ and install
   **Room Panels**. Only later updates need a restart of Home Assistant.
2. **Settings → Devices & services → Add integration → Room Panels.**
3. In **Better Areas**, choose lights, openings and heating for your areas.
4. Open **Room Panels** and choose **New room**. Select an area to start with its controls.
   The preview uses live devices. Its buttons really work.

Choose areas or groups for each section with the chips. Add as many sections of a kind as you need.
Open **Customize** to reorder items, hide one, add individual controls, change a heading or choose
when the section appears. It can follow occupancy, use of an area, darkness, a time range or an
entity state. Each condition can be reversed.

Rooms saved before 0.8 keep their lists and arrangement. Choose an area on an existing list to see
what would change. **Follow area** keeps matching customizations. **Add to my list** keeps your
other controls too. Save to update open displays.

Under **Customize the whole panel**, choose **Global** or **This room** for language, spacing, button
sizes, clock, presets, notifications and tabs. Each panel has its own section order.

| Setting                                   | Use                                                                                                                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Area                                      | The home area of this display determines which open windows count as elsewhere.                                                                         |
| Arrangement                               | Drag the sections within and between two columns. Narrow displays show the left column first, then the right one. A section can also be as wide as both |
| Spacing                                   | At the very top, between the sections, and above popups that fill the display                                                                           |
| Button sizes                              | Of the buttons next to headings, such as “All off”, and of the tabs. Text and icons grow with them                                                      |
| Language                                  | Of the displays: German, English, or the one of Home Assistant (**Settings → System → General**). Also applies to tabs                                  |
| Clock                                     | In the top right, in the time zone of Home Assistant                                                                                                    |
| Scenes                                    | Order, name, icon and color can be set for each scene. The one activated last is highlighted, no matter how it was activated                            |
| Lights                                    | Lights, and switches such as smart plugs with a lamp. A switch looks and works like a light without a dimmer                                            |
| Light sections                            | Such as one for the ceiling and one for a corner, below each other, with a name and buttons of their own                                                |
| Shutters                                  | The popup offers the favorite positions chosen in Home Assistant's own popup, or 75%, 50% and 25%                                                       |
| Buttons for all lights                    | “All off” and “All on” next to the heading. Can be left out                                                                                             |
| Only the heading and buttons              | Hides the lights or the shutters. A tap on the heading shows them in a popup                                                                            |
| More buttons for all shutters             | Scenes, scripts, automations or buttons that move the shutters to other positions                                                                       |
| Other shutters for open all and close all | Only if these differ from the ones shown, for example slower variants                                                                                   |
| Heating sections                          | Each area gets a block with its thermostat and the temperature and humidity sensors set in Home Assistant. You can override the sensors.                |
| Target next to the temperature            | What the thermostat heats to, in the heading of the heating. On unless switched off                                                                     |
| Presets                                   | Which presets to show, and in which order                                                                                                               |
| Tabs                                      | Buttons at the top that open other rooms. For things outside the room, such as the garden, add a room for them and hide it from the sidebar             |
| Names on tabs                             | Or only icons. A room can have a shorter name for its tab, in its general settings                                                                      |

### Floor plan

Add a **Floor plan** section, select a plan from Better Areas and choose a view. Tap a light to
switch it, or set taps to switch all the lights in its room. Hold to open the light controls or the
list of lights in that room. Tap a shutter symbol for its controls.

### Pages

**New page** adds one that belongs to no room. To open it from a display, choose it under **Tabs** in the
global settings or in a room. Rooms can have the same things, through **Add section**.

| Setting             | Use                                                                                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Actions             | Switches and helpers show whether they are on. Scenes, scripts, automations and buttons just run                                                                    |
| For the whole house | All lights off, all shutters closed or open. That means the lights, switches and shutters of all your rooms here                                                    |
| Status of the house | Counts low batteries, open windows and doors, unlocked locks, alarms, lights and updates. A tap lists them. Home Assistant sends displays only what needs attention |
| Cameras             | A picture every ten seconds, and live after a tap: as video if the camera supports WebRTC in Home Assistant, otherwise as a series of pictures, without sound       |

### Notifications

Displays can show something on top of their room until it is over or somebody closes it. Set up what they
tell by themselves under **Notifications**, globally or for a room:

- **Windows and doors left open elsewhere**, after as many minutes as you like. Those in the area of the
  room itself do not count, and the notification disappears once they are closed.
- **Doorbells**: a sensor, an event or a button. The camera of the same device is shown, or another one
  you choose, and a tap opens its video.
- **Speech**: with a text-to-speech integration, the display reads them out itself, once somebody has
  touched it since it was started. Or choose a media player for the room. The media player that Home
  Assistant offers for a Shelly display does not work for this, as it only plays files stored on it.

For everything else, use the action **Room Panels: Show notification** in an automation:

```yaml
triggers:
  - trigger: state
    entity_id: sensor.washing_machine
    to: finished
actions:
  - action: room_panels.notify
    data:
      title: Washing machine
      message: The laundry is done.
      icon: mdi:washing-machine
      id: laundry # replaces the one before, and hides it with room_panels.dismiss_notification
      rooms: [living_room] # all of them without this
      duration: 600 # in seconds, or until somebody closes it
      speak: true
```

A notification only turns on a screen that is off if the display is linked, see
[Turning the screen on and off](#turning-the-screen-on-and-off).

## Better Areas

The second entry in the sidebar holds what is where in your home. Panels, schedules and automations
build on it. Name, icon, floor, temperature and humidity of an area stay in Home Assistant itself.

**Plan** is a drawing board with its tools on the left: draw the walls, divide the rooms with more walls,
then say which area each room is. Every floor has its own plan, any building can have several, and
outdoors is a plan of its own around all of them.

- **Windows, doors and garage doors** go onto a wall. Choose their contact and shutter afterwards. The
  ring around a shutter shows how far it is closed.
- **Devices** are placed first, then you choose which one it is: lights, thermostats, motion sensors,
  mmWave radars and Bluetooth receivers.
- **Wall displays** can be placed as well. A tap opens the panel that they show.
- **People and watches** appear where they are, from a radar with coordinates, from
  [Bermuda](https://github.com/agittins/bermuda), or as the room that a sensor names.
- **Furniture, trees, balconies and carports**, and the small roof above the entrance.
- **Stairs** in five shapes, straight, with a turn, curved or spiral, and openings in the floor above them. **Chimneys** go
  through all floors and out of the roof.
- **Panels show the plan**, a whole floor or close up on one room. Any part of a panel can be limited to displays
  that are wide enough for two columns.
- **Rooms** lists all of them by floor, with their temperature, lights, active schedule override and open windows.
  Each has a page with what applies today, its schedules and active overrides, its presets (including override
  temperatures) and everything in it, next to where it is, in 2D and 3D.
- **Every building has a roof**, which follows its walls. Choose its shape, color, pitch and overhang, and place solar
  panels, chimneys and roof windows on it. Turn whole buildings on the plot.
- **Set where north is**, and the sun shines through your windows as it does right now.
- **Turn the grid** if your house does not stand along it. One click lines it up with a building.
- **New floors** begin with the walls of the one below. Basements work as well.
- **2D or 3D**, with the lights as they are right now. A tap switches one. From outside, choose what is around the house:
  a studio, plain ground or a sky, and let the sun move through any day. **Sun path** shows its way over your house.
- **Several lamps on one switch**: duplicate a lamp, or choose the same light or switch again. They go on together.
- **The ground** can rise and fall, so that cellar windows look out and the driveway goes down to the garage.
- **From a map:** your house with its outer walls, height and roof, the ground and the houses next door. In Germany with the
  data of the surveys, elsewhere from OpenStreetMap. Only when you ask for it, the place of your house is sent to those maps.
- **From a drawing:** upload the plan of your architect as a PDF or a picture. Walls, windows and doors are found in your
  browser. If you like, an AI Task of Home Assistant reads the names of the rooms.
- **Combine areas** that belong together, such as a guest room and its bathroom. Schedules, panels and
  automations can use them like one.
- **Each area gets a device** with entities for automations: occupied, lights on, open windows, and a
  switch for its heating schedule.

### Schedules

Heating and shutters have one normal week, divided as you like, such as Monday, Tuesday to Friday,
Saturday and Sunday. Set it once for all areas, and give only those a row of their own that differ.
Look at it room by room, or day by day with all rooms below each other.
Heating takes a preset, a temperature, or off.

**Overrides** hold nothing but what is different: _Winter_ closes the shutters at sunset, _Guests_ heats the
guest room. They apply between dates, in a season, by a calendar, by a switch, or depending on your home.
Manual overrides can be switched on and off right on the Schedules and room pages without saving, staying in
sync with their Home Assistant switch entity; other overrides show whether they apply now, and any override
can be tried out with the separate preview button. Several can apply at once. Where they contradict each other,
the upper one wins. **What happens** shows the result and where it comes from.

- Shutters only move when something changes, never because you saved or restarted.
- A shutter does not close while the contact of its door says that it is open.
- Heating that you change by hand stays for a while, and then the schedule goes on. How long is set once
  for the house.
- The popup of a thermostat shows the rest of the day below its dial, in Home Assistant and on displays.
  There you extend a change by hand, keep it until the next part of the schedule, or end it.
- With a [Versatile Thermostat](https://github.com/jmcollin78/versatile_thermostat), the temperatures of
  the presets are its own numbers. Change them on either side. An override can change them while it applies.
- `room_panels.hold_heating` and `room_panels.resume_heating` do the same in automations.

If you use [Chauffage](https://github.com/armellarcier/ha-chauffage), the page offers to take over its weeks. Thermostats go
to the areas that they have in Home Assistant.
Pause it for these thermostats before you save, or both will work against each other.

## Setting up a Shelly Wall Display

The editor shows the address of each room. Enter it as the Home Assistant address on the display:

```
http://<address of Home Assistant>:8123/wall/<room>
```

The display shows a six-digit code. In Home Assistant, open **Room Panels** in the sidebar, choose
**Displays** and enter it. The display opens its room a moment later and stays logged in.

All displays share a user that Room Panels creates for them. It has no administrator rights, no
password, and only works in your home network. Like any user of Home Assistant, it can control all
devices, not only those of the room. The same page lists the connected displays and logs them out
again, for example when you give one away.

Codes are valid for ten minutes, and the display then shows a new one. To use an existing user
instead, choose **Log in with a user name** on the display.

### Turning the screen on and off

A Shelly Wall Display that Home Assistant knows through its Shelly integration can be linked to the
panel it shows: open the panel, **Customize the whole panel**, **Wall display**, or choose it where you place the
panel on a floor plan. Nothing has to be installed on
the display for that. Then, as you like it,

- notifications and the doorbell turn on its screen,
- it is off at night, or while nobody is at home, and somebody who comes near turns it on, if the
  display has a sensor for that,
- it speaks at exactly the volume you have set, and goes back to its own afterwards.

At night, forgotten windows do not turn it on, but the doorbell and your automations do. While it
is off, a touch turns it on as well. The display does not tell Home Assistant about that, so set in its own settings
after how long it goes off again.

## Looking for problems with an assistant

With the [Model Context Protocol Server](https://www.home-assistant.io/integrations/mcp_server/) of Home Assistant, an
assistant such as Claude can look at your setup: areas, floor plans, schedules, panels, and what the import from
Chauffage would do. The tools of Room Panels only read, and only answer administrators. The server shares them if it is
set to share everything, or once you choose **Room Panels** in its options. Voice assistants do not get them unless you choose that.

## Development

See [docs/development.md](docs/development.md).
