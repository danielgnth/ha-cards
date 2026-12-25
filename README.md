<img src="assets/icon.svg" width="64" height="64" alt="">

# Room Panels

A Home Assistant integration that gives every room its own fast dashboard, made for wall displays
such as the Shelly Wall Display: light scenes, lights, shutters and heating.

- **A page per room for wall displays** at `/wall/<room>`. It does not load the Home Assistant
  frontend, only about 30 KB of script.
- **Only relevant updates.** The page subscribes to the entities of its room. Home Assistant filters
  on the server, so the display never hears about the rest of the home.
- **Feels like Home Assistant.** Same animations and the same popups: hold a light for brightness,
  color and color temperature, tap the heating for its dial, or a shutter for its window.
- **Floor plans.** Draw a garden, a room or a whole floor in the editor, put your lights where they are,
  and see on the display what they light up. Tap near a light to switch it.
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
3. Open **Room Panels** in the sidebar and add a room. Choose an area to have its scenes, lights,
   switches, shutters, thermostat and sensors filled in. What you remove is not filled in again. The
   preview shows the room as on your display while you edit, and its buttons really work.

Rooms can be changed at any time. Open displays update on their own.

**Global settings** apply to all rooms: language, arrangement, spacing, button
sizes, clock, presets and tabs. Each
room follows them, or has its own when you choose **This room** there.

| Setting                                   | Use                                                                                                                                             |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Area                                      | Its temperature and humidity sensors are used, also when you change them later in the settings of the area. The fields for sensors replace them |
| Arrangement                               | Drag the sections within and between two columns. Narrow displays show the left column first, then the right one                                |
| Spacing                                   | At the very top, between the sections, and above popups that fill the display                                                                   |
| Button sizes                              | Of the buttons next to headings, such as “All off”, and of the tabs. Text and icons grow with them                                              |
| Language                                  | Of the displays: German, English, or the one of Home Assistant (**Settings → System → General**). Also applies to tabs                          |
| Clock                                     | In the top right, in the time zone of Home Assistant                                                                                            |
| Scenes                                    | Order, name, icon and color can be set for each scene. The one activated last is highlighted, no matter how it was activated                    |
| Lights                                    | Lights, and switches such as smart plugs with a lamp. A switch looks and works like a light without a dimmer                                    |
| Light sections                            | Such as one for the ceiling and one for a corner, below each other, with a name and buttons of their own                                        |
| Shutters                                  | The popup offers the favorite positions chosen in Home Assistant's own popup, or 75%, 50% and 25%                                               |
| Buttons for all lights                    | “All off” and “All on” next to the heading. Can be left out                                                                                     |
| Only the heading and buttons              | Hides the lights or the shutters. A tap on the heading shows them in a popup                                                                    |
| More buttons for all shutters             | Scenes, scripts, automations or buttons that move the shutters to other positions                                                               |
| Other shutters for open all and close all | Only if these differ from the ones shown, for example slower variants                                                                           |
| Heating sections                          | For each radiator or floor heating, below each other. Their order and names can be set. The first one uses the sensors of the area              |
| Thermostat                                | Filling in from an area prefers a Versatile Thermostat to the thermostat that it controls                                                       |
| Target next to the temperature            | What the thermostat heats to, in the heading of the heating. On unless switched off                                                             |
| Presets                                   | Which presets to show, and in which order                                                                                                       |
| Tabs                                      | Buttons at the top that open other rooms. For things outside the room, such as the garden, add a room for them and hide it from the sidebar     |
| Names on tabs                             | Or only icons. A room can have a shorter name for its tab, in its general settings                                                              |

### Floor plan

**Draw a floor plan** in a room or page shows it from above, as a section like all others. It begins with
one room and the first lights that are there already.

| Setting         | Use                                                                                                                                                            |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Drawing         | Drag shapes and lights to move them, and the round handles to change their size, or how far, how wide and where to a light shines                              |
| Rooms           | Have walls, which end the light                                                                                                                                |
| Areas           | Such as a lawn or a terrace, which light passes                                                                                                                |
| Buildings       | Keep the light out, such as the house in the middle of a garden. One without a name is a plain wall                                                            |
| Lights          | Shine all around or in one direction. On the display, their light has their color and brightness                                                               |
| A tap switches  | One light, which can be missed by a finger's breadth and more, or the whole room, for a floor with several. Holding opens the light, or the lights of the room |
| Runs with a tap | A scene, script or automation that a room or area starts instead of switching its lights                                                                       |

### Pages

**New page** adds one that belongs to no room. To open it from a display, choose it under **Tabs** in the
global settings or in a room. Rooms can have the same things, under **More**.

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

A notification cannot wake up a display whose screen is off.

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

## Development

See [docs/development.md](docs/development.md).
