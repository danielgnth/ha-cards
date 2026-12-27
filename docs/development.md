# Development

## Setup

Needs Node 24 or newer, [pnpm](https://pnpm.io) and [uv](https://docs.astral.sh/uv/).

```sh
pnpm install && uv sync
pnpm dev        # Vite with hot reload, in one terminal
pnpm dev:home   # a throwaway Home Assistant with a configured room, in another
```

`pnpm dev:home` prints two addresses: the room inside Home Assistant (login `dev` / `dev`) and the
page for wall displays. Edits to elements and their styles appear at once and keep the state of the
page. Changes to Python need a restart of `pnpm dev:home`. `pnpm dev:home --reset` starts from
scratch.

### Against your own Home Assistant

Install the integration there and start Vite with the address you use for Home Assistant, because
Vite refuses all others. `http://homeassistant.local:8123` and `localhost` always work.

```sh
HA_ORIGIN=http://192.168.1.10:8123 pnpm dev
```

Then open the integration's options and enter
`http://localhost:5173` as development server. Home Assistant now loads the sources from your
machine in every browser, so only the browser on this machine works until you clear the field.

- Chrome asks for permission to access your local network. Allow it, or nothing loads.
- If Home Assistant uses HTTPS, `localhost` still works, other addresses do not.
- To try it on a real display, run `pnpm dev --host` and enter the network address instead.

## Commands

| Command                         |                                                                                                                              |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `pnpm verify`                   | Everything below except the end-to-end tests. Runs before each push                                                          |
| `pnpm check`                    | Biome, types, module boundaries, unused code                                                                                 |
| `pnpm check:python`             | Ruff, mypy, module boundaries                                                                                                |
| `pnpm test`, `pnpm test:python` | Unit tests, including the lint rules                                                                                         |
| `pnpm test:e2e`                 | Builds and tests in a browser against a real Home Assistant. Needs `pnpm exec playwright install --only-shell chromium` once |
| `pnpm generate`                 | Writes the TypeScript types that come from Python                                                                            |
| `pnpm fix`                      | Formats and fixes what can be fixed automatically                                                                            |
| `pnpm run package`              | Builds the archive that HACS installs                                                                                        |

The browser tests use port 8129 and start a second Home Assistant on port 8130 for the restart
test. Set `RP_RESTART_PORT` if that port is in use. Run the suite after `pnpm verify` finishes so
both builds keep their assets until the end of their tests.

## Commits and releases

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org), such as
`feat(editor): add a clock`. A Git hook and GitHub check them. They decide the next version:

| Commit                                             | Next version | In the changelog |
| -------------------------------------------------- | ------------ | ---------------- |
| `fix: …`                                           | 1.2.**4**    | yes              |
| `feat: …`                                          | 1.**3**.0    | yes              |
| `feat!: …`, or `BREAKING CHANGE: …` in the footer  | **2**.0.0    | yes              |
| `build`, `chore`, `ci`, `docs`, `refactor`, `test` | none         | no               |

To release, run the **Release** workflow on GitHub, or `pnpm release` on `main`.
[release-it](https://github.com/release-it/release-it) then runs all checks, sets the version,
updates `CHANGELOG.md`, creates the tag and publishes the release with the archive for HACS.
`pnpm release --dry-run` only shows what would happen.

The version lives in `package.json`. The release copies it to `manifest.json`, so change neither by
hand.

## How it works

```
Browser                                           Home Assistant
entries/wall      standalone page  ─┐
                                    ├─ gateway ──  room_panels/subscribe_room   setup of the room
entries/lovelace  sidebar and card ─┘             subscribe_entities + ids      states, filtered
```

Both entries show the same `<rp-room>`. They only differ in where the connection comes from: the
wall page opens its own, the other borrows the one of the Home Assistant frontend.
`entries/dashboards` loads the card on all pages of Home Assistant, but not before that is ready.

The integration sends the setup of a room with everything resolved, including icons as SVG paths.
So the display needs no icon set, and one message is enough to draw the room.

Styles and templates lose their comments and indentation in the build (`frontend/tools`), and an entry
that outgrows its budget in `vite.config.ts` fails it.

A display opens other rooms through tabs, but keeps the language of its own (`rp-room` passes it on).
`shared/gateway/older-room.ts` converts released payloads while the scripts are newer than the Python code.

The display stays subscribed to its own room while another tab is open, because that decides about the
tabs, the language and the notifications. `shareRooms()` in the gateway subscribes to each room once,
however many listen.

Things that are easy to get wrong:

- An empty `entity_ids` makes `subscribe_entities` send **everything**. The gateway never does that.
- The WebSocket library gives up on a subscription when the server rejects it, which happens while
  Home Assistant starts. `subscribePersistently()` keeps trying.
- `hass` changes with every state in the home. Cards take the connection from it and nothing else.
- A room is only shown once its states are there, and the one before stays until then
  (`RoomController`). Drawing it earlier makes the page jump. A browser test compares every frame.
- Lit goes on updating an element after it was removed. Whatever starts something in `willUpdate()` or
  `updated()` extends `LiveElement`, or `RoomElement`, which does.
- Displays run old WebViews. `BROWSER_TARGET` in `vite.config.ts` lowers syntax, `lib` in
  `frontend/tsconfig.json` rejects newer APIs, and a lint rule rejects newer CSS.
- The wall page is scaled with CSS `zoom` on larger displays, and Chrome changed what that does to
  coordinates in version 128. Use `startDrag()` instead of calculating with rectangles.

### Looking like Home Assistant

Home Assistant's elements only exist inside its frontend, so ours imitate them. Sizes, colors and
timings come from its sources: `ha-control-slider`, `ha-tile-icon`, `ha-adaptive-dialog`, the
Material ripple. Use `<rp-ripple>` in every button, `<rp-popup>` for popups, and 180 ms
`ease-in-out` for changes of state. Open popups through `LazyPopup`, which
loads their code separately.

The popup of a shutter follows `ha-state-control-cover`, the drawn window that Home Assistant has
since 2026.12, but puts everything next to each other to use the whole height. The drawing only moves
layers with `transform`: Home Assistant's own redraws its SVG for each frame, which is too slow here.

Shutters differ in what they report. Some never say that they move, or report no position on the way.
Radio motors behind a cloud, such as Somfy's, start seconds late, claim to be there already for a
moment, and stop a little off. So the reports are not shown while a command is carried out:
`shared/domain/cover-move.ts` decides from them whether it still is, and card and popup share the result
through `CoverMoves`. The terrace shutter of the development home behaves like the worst of them. A
browser test compares every frame after the finger lets go.

Popups close when they are pulled down, wherever that begins. A control that follows the finger itself
has to set `touch-action: none`, which excludes it.

A room slides in from the side of its tab with the Web Animations API, once it is drawn. That costs the
main thread nothing, unlike keeping the room before to move it out.

### Pages for the house

A page is a room with `is_page`, which only matters to the editor. Everything it can show is a section
that rooms have as well, so tabs, layout and permissions need nothing special.

What needs attention in the house is worked out by `rooms/status.py`, and only the result is sent. Do not
subscribe a display to batteries or windows instead: that would be hundreds of entities.

Live video follows Home Assistant's own player: `live-stream.ts` exchanges WebRTC offers over the
WebSocket connection. If that fails or takes too long, the popup shows the pictures of
`camera_proxy_stream`, which every camera has. The development home has no camera with video.

### Floor plans

The plan is a view of a floor in Better Areas. `rooms/bindings.py` projects the rooms, placed lights,
openings and area metadata before `visible_to()` filters nested references. A plan never carries
schedules or the rest of the house. The display loads `#features/area-plan` dynamically.
Each light binding watches its own entity, so only its glow and button update with its state.

### Sections

The order of `DraftSection` entries within each column determines display order. Entry migration
materializes the effective layout, including inherited and missing sections. The v0.7 payloads in
`tests/rooms-v07.json` were recorded before the conversion. `test_migration.py` compares the actual
blocks in display order and all remaining payload fields.

`RoomRegistry` rebinds saved selections when Better Areas or the registries change. `rooms/suggestions.py`
provides the same sources to the editor. Explicit items come first, followed by unplaced area items
except those in `hidden`. A heating selection expands into individual blocks. `RoomSubscription`
evaluates conditions and permissions on the server before building the payload. Condition inputs
never enter `watchedEntityIds()`.

### Notifications

`notifications/center.py` holds what each display shows, so that a display that connects later or reloads shows
the same. `reminders.py` adds windows and the doorbell, `services.py` what automations send. The display
gets the whole list with `room_panels/subscribe_notifications`, and only subscribes to the state of a
camera while its notification is there.

`rp-notification-center` belongs to the room of the display, whatever tab is open. It is an open
`<dialog>` above the page. A popup makes everything else inert, so if one is open when a notification
arrives, it opens as a modal of its own on top of that. `shared/ui/modals.ts` counts the popups.

Home Assistant cannot play anything on a Shelly's speaker: its media player only takes numbers of files
stored there. So `speech.py` sends the address of the speech, and `Speaker` plays it on the wall page.
Its volume is a share of what the display is set to, which a page can neither read nor change. For a linked
display, `screens/loudness.py` sets the volume itself and restores it later, and the page plays at 100 %.
WebViews only allow that for an element that a touch has started once.

### Screens

`screens/devices.py` finds the displays that the Shelly integration knows, and `RoomConfig.screens` links their devices to a
room. `ScreenKeeper` in `screens/keeper.py` presses the buttons that this integration has for the screen. Nobody can
ask a display whether its screen is on, so it only knows what it said last, and says it again when somebody comes near
or something is shown. `dev/shelly` stands in for the integration in the development home and the browser tests.

### Losing the connection

`openSocket()` in `shared/gateway/standalone.ts` takes over retry timing from `home-assistant-js-websocket`
so both the first connection and later reconnects share `ConnectionMonitor` with growing waits
(5, 10, 20, 40, then 60 seconds, resetting once a connection works or the user taps **Try again now**).
`offline` shows the countdown and retry button and is loaded with the page, as it cannot be loaded once it is
needed. Coming back online (`online` event) or returning to the page (`visibilitychange`) wakes the wait at
once. A display without a network gets no close event, so it also sends a ping every 30 seconds. What the
browser says about the network only decides about the text: some WebViews are wrong about it, so the attempts
never wait for it.

Inside Home Assistant's frontend the connection is not ours. There, rooms only show a small notice.

### Logging in displays

A display without a login posts to `/api/room_panels/pairing` and gets a code to show and a secret to
keep. It then asks `/claim` with the secret every two seconds. Once an administrator entered the code
in the editor, the answer contains a refresh token, which the page stores where Home Assistant's
frontend would. `displays/pairing.py` holds the codes in memory, so a restart makes displays show new ones.

Both addresses work without a login, so they must never tell anything about the home.

All displays belong to one system user. A normal user would also appear on the login page of trusted
networks, and Home Assistant only logs in automatically there while there is a single one.

`pnpm dev:home` trusts your machine: **Log in with a user name** needs no password there.

### The editor

Rooms are stored in the config entry (`rooms/store.py`), so saving one reloads the integration. The
editor talks to it through the commands in `editor/websocket.py`, which are for administrators only.

The global settings are stored next to the rooms. `load_rooms()` puts them below the configuration of
each room, so everything after it only knows complete rooms. A field that a room does not have
follows the global one, which is why an empty list of tabs or presets has to be kept. A new shared
field goes into `SHARED_FIELDS` in `store.py` and into `SHARED_GROUPS` in `drafts.py`. Its default is that of
`RoomConfig` in `models.py`. A room follows group by group: once it has one field of a group, the others are
its own as well. So a field that joins an existing group needs a migration, see `async_migrate_sections()`.

`Workspace` holds what is stored, what is changed and which room is open. Whatever waits for Home
Assistant looks again afterwards, as somebody may have gone on typing or left the room.

The forms are built from four elements. `rp-editor-choice` is one of a few things, next to each other. `rp-editor-list` is every list there is: entities, tabs,
presets and the sections in both columns. It answers anything that happens with the
keys as they should be now, so its owner has nothing else to handle. `rp-editor-fields` wraps Home
Assistant's form and reports only what changed. `rp-editor-shared` adds the choice between global and
own settings. Headings and distances come from `styles.ts`.

The preview is the page of the displays in a frame of their size, without a connection of its own.
The editor hands it a gateway that returns the unsaved room, while everything else is real. So
there is nothing to keep in sync when the look of a room changes.

## Modules

### In the frontend

`frontend/src` has four layers, and each folder in them is a module. Its `index.ts` is the facade and the
only file others may import, as `#layer/name`. `.dependency-cruiser.mjs` says who may use whom and enforces it.

```
entries/   what browsers load. Only starts something
pages/     put features together: room, editor, areas, lovelace
features/  one folder for everything one can see and use
shared/    what several of them need
```

| In `shared` | Role                                                                                  | May use           |
| ----------- | ------------------------------------------------------------------------------------- | ----------------- |
| `domain`    | Rooms, lights, shutters and so on, plain functions                                    |                   |
| `house`     | Walls, rooms, roofs and ground of a house, and changes to them, plain functions       | domain            |
| `i18n`      | Texts and number formats                                                              |                   |
| `ui`        | Design tokens, icon, section, ripple                                                  |                   |
| `popup`     | Dialog or bottom sheet, like Home Assistant's                                         | ui                |
| `session`   | What features of a display get: states, actions, texts. `RoomElement` base class      | domain, i18n      |
| `gateway`   | The only code of displays that talks to Home Assistant                                | domain, session   |
| `areas-kit` | What features of Better Areas get: its connection, texts, styles and choice of entity | domain, house, ui |

| In `features`                                                                                             | Role                                                                  |
| --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `actions`, `cameras`, `climate`, `clock`, `covers`, `lights`, `notifications`, `scenes`, `status`, `tabs` | What a room shows                                                     |
| `area-plan`                                                                                               | The plan of a floor in a room                                         |
| `pairing`, `offline`                                                                                      | Log in a display, and tell when Home Assistant is out of reach        |
| `plan-editor`                                                                                             | Draws a house: walls, rooms, openings, objects, roofs, ground         |
| `map-import`, `drawing-import`                                                                            | Draw it from maps, or from the drawing of an architect                |
| `house-overview`, `house3d`                                                                               | The house and its areas, flat and in three dimensions                 |
| `schedules`, `plugins`                                                                                    | The other tabs of Better Areas                                        |
| `thermostat-more-info`                                                                                    | The schedule in Home Assistant's own dialog of a thermostat           |
| `floorplan`, `thermostat`                                                                                 | Building blocks: the drawing of a floor, the schedule of a thermostat |

Features do not know each other. The exceptions are the two building blocks, `plan-editor`, which shows the
house in three dimensions, and `area-plan`, which has the buttons of `lights`.

### In Python

Home Assistant wants the entity platforms, `config_flow.py` and `const.py` at the top. Everything else is in a
package. import-linter enforces that each one only uses those below it (`pyproject.toml`).

```
editor/          commands of the editor
displays/        pages, dashboards, login and commands of displays
notifications/   what displays tell, and what causes it
assistant/       tools for language models, such as over MCP, that only read
screens/         turns the screens of linked displays on and off, and sets their volume
rooms/           how rooms are stored, what they show, what displays get of them
areas/           Better Areas
  airing/          raise and restore shutters with their windows
  schedules/       what applies when, and carrying it out
  heating/         thermostats and their presets
  plugins/         what each plugin contributes
  map_import/      buildings and ground from maps
  drawing_import/  names of rooms from a drawing
  house/           the model of the house, its storage and its checks
```

### One description for both sides

`rooms/protocol.py` describes what displays receive, and `rooms/drafts.py` what the editor changes and the config
entry stores. Python builds and checks everything against these types, and
`scripts/generate_protocol.py` translates them to TypeScript. A test fails when the generated files are
outdated, or when a setting is missing in the model or in the checks of `store.py`.

### Adding a feature

1. In `rooms`, add its fields to `drafts.py`, `store.py` and `models.py`, and what displays need of it to
   `protocol.py` and `payload.py`. Run `pnpm generate`. Add its entities to `watchedEntityIds()`, or
   the page will not receive them.
2. Create `features/<name>/` with an element extending `RoomElement`. Return the entities it shows
   from `entityIds()`: it renders again only when one of those changes.
3. Add it to `.dependency-cruiser.mjs` and import it in `pages/room/features.ts`. If it is a section, add it to `Section` in `protocol.py`, and to
   `pages/room/room-content.ts`.
4. Add its options to `section-fields.ts`, `section.ts` and `texts.ts` in `pages/editor`.

## Lint rules

Besides Biome's own rules, `lint/rules` contains GritQL rules for this project:

| Rule                           | Reason                                                                                                                                                                                |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `no-unfiltered-states`         | Displays must only receive what they show                                                                                                                                             |
| `no-hot-reload-breakers`       | `#private` members and functions in fields survive a hot reload unchanged                                                                                                             |
| `no-inline-template-functions` | They are new in each render, so Lit updates the binding each time                                                                                                                     |
| `use-element-prefix`           | All elements of a page share one registry                                                                                                                                             |
| `no-unsupported-css`           | Old WebViews                                                                                                                                                                          |
| `no-expensive-css`             | Slow processors: shadows, blur, animated layout                                                                                                                                       |
| `no-frontend-internals`        | Not an API, slow, and missing on the wall page (narrowly exempted for `features/thermostat-more-info`, which injects `<rp-thermostat-schedule>` into Home Assistant's climate dialog) |

A GritQL pattern that does not match fails silently, so each rule needs a file of the same name in
`lint/fixtures`. Lines ending with `// expect` must be reported, all others must not.
