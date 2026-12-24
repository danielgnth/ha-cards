<img src="assets/icon.svg" width="64" height="64" alt="">

# Room Panels

A Home Assistant integration that gives every room its own fast dashboard, made for wall displays
such as the Shelly Wall Display: light scenes, lights, shutters and heating.

- **A page per room for wall displays** at `/wall/<room>`. It does not load the Home Assistant
  frontend, only about 28 KB of script.
- **Only relevant updates.** The page subscribes to the entities of its room. Home Assistant filters
  on the server, so the display never hears about the rest of the home.
- **Feels like Home Assistant.** Same animations and the same popups: tap a light for
  brightness, color and color temperature, or the heating for its dial.
- **The same room in the sidebar** and as a dashboard card (`custom:room-panels-card`), following
  your theme.
- **Made to be left alone.** Displays reconnect after restarts, follow configuration changes and
  load new versions by themselves.
- **Set up in the sidebar**, in an editor with a live preview in the exact size of your display.
  In English and German.

## Installation

Needs Home Assistant 2026.10 or newer.

1. In HACS, add this repository as a custom repository of type _Integration_, install
   **Room Panels** and restart Home Assistant.
2. **Settings → Devices & services → Add integration → Room Panels.**
3. Open **Room Panels** in the sidebar and add a room. Choose an area to have its scenes, lights,
   shutters, thermostat and sensors filled in. The preview shows the room as on your display while
   you edit, and its buttons really work.

Rooms can be changed at any time. Open displays update on their own.

| Setting                                   | Use                                                                                                                                             |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Area                                      | Its temperature and humidity sensors are used, also when you change them later in the settings of the area. The fields for sensors replace them |
| Time in the top right                     | In the time zone of Home Assistant                                                                                                              |
| Layout                                    | Drag the sections within and between two columns. Narrow displays show the left column first, then the right one                                |
| Scenes                                    | Order, name, icon and color can be set for each scene. The one activated last is highlighted, no matter how it was activated                    |
| Other shutters for open all and close all | Only if these differ from the ones shown, for example slower variants                                                                           |
| Presets                                   | Which presets to show, and in which order                                                                                                       |
| Tabs                                      | Buttons at the top that open other rooms. For things outside the room, such as the garden, add a room for them and hide it from the sidebar     |

## Setting up a Shelly Wall Display

The editor shows the address of each room. Enter it as the Home Assistant address on the display:

```
http://<address of Home Assistant>:8123/wall/<room>
```

The display asks for a login once. To avoid that, create a user without administrator rights for
the displays and let Home Assistant log it in by network address. Give the display a fixed address
in your router first, and list only that address:

```yaml
homeassistant:
  auth_providers:
    - type: homeassistant
    - type: trusted_networks
      trusted_networks: [192.168.1.50/32]
      trusted_users:
        192.168.1.50/32: <id of the display user>
      allow_bypass_login: true
```

Anyone who can use the display, or its address, can then act as that user.

## Development

See [docs/development.md](docs/development.md).
