# Better Areas

Better Areas knows **what is where** in and around the house: lights, heating, sensors, windows, doors and
shutters of each area, the plans of all buildings and the schedules. Room Panels only decides **how to show it**.
Both are one integration with two entries in the sidebar.

This describes the design.

## Principles

1. **Home Assistant stays the owner of what it knows.** Name, icon, floor, temperature, humidity and,
   once it stores that, occupancy of an area are read from and written to its registry. The same goes
   for the area of an entity. We never keep a copy.
2. **One description for both sides.** `areas/house/model.py` types what is stored and sent. TypeScript gets
   it from `pnpm generate`. Do not describe the same thing twice.
3. **Features are plugins.** The core knows areas, groups, plans and layers of schedules. Everything
   else, such as lights or the alarm, registers itself. A plugin that is switched off disappears
   everywhere and keeps its settings.
4. **Simple first.** What most people need is on top, the rest is behind "Customize".

## Storage

`areas/house/store.py` keeps a `House` in `.storage/room_panels.areas`, apart from the config entry, so that
Better Areas could become an integration of its own. Saving it does not reload the integration.

Unknown areas and entities stay stored: they may come back. They only produce a hint.

## Plugins

`areas/plugins/base.py` has the base class, and `areas/plugins/<key>.py` one module per plugin, which knows no
other plugin. There are three kinds of hooks:

| Kind       | What it does                                        | Examples                                                             |
| ---------- | --------------------------------------------------- | -------------------------------------------------------------------- |
| Contribute | Adds something. All contributions are used          | fields of an area, entities of its device, conditions, kinds of rows |
| Observe    | Is told what happened. Cannot change it             | the house changed, an area became occupied, a schedule applied       |
| Modify     | Changes a value on its way. Runs in a defined order | the occupancy that Home Assistant stores is used without own sensors |

An error in a plugin is logged and must never stop the others. For now, the hooks are only for our own
plugins. They become public once they have settled.

## Areas and groups

A group is several areas that count as one, such as a guest room and its bathroom. It has the same kind
of settings, device and schedule row as an area. Somebody in one of its areas is in all of it.

Each managed area and group gets a **device**, even before it has entities. The plugins add
occupancy, light and opening counts, and group temperatures and humidity. **Window open** lists
open windows and doors and is unknown when all contacts are unavailable. Scheduled rooms also
show what applies now and the next change within the runner’s forecast. The heating switch pauses
the schedule independently of these sensors.

## The house

A **building** (house, garage, shed) has floors of its own, and each floor is a plan. **Outdoors** is a
plan as well, but belongs to no building. All plans share one origin and are in metres, so that floors lie on
top of each other and the garden around them. Moving a building moves all its plans.

A plan consists of:

- **Walls**, from one point to another. Outer walls, inner walls, half walls, railings, fences and hedges only
  differ in how thick and high they are. A divider separates two rooms where there is no wall.
- **Rooms**, each with its outline. The editor finds what walls enclose and keeps the outlines in step, so
  displays never have to work it out. Balconies, terraces, lawns and the like are drawn directly. The railing of a
  balcony is part of it (`railingsOf()`), wherever no wall is, so it cannot come apart from its floor.
- **Openings**, which belong to a wall and move with it.
- **Things that do something:** lights, detectors, thermostats, cameras. They are placed first and get their entity
  afterwards, so an entity may be missing.
- **Things that do nothing:** furniture, trees, cars, and small roofs, such as above a door or for a car.
- **The roof of a building** is shown like another floor on top, but it only has a look: its shape, pitch and direction
  (`Building.roof`), with solar panels, chimneys and roof windows on it. Where it is follows from the walls below
  (`shared/house/roof.ts`): the largest rectangle gets the main roof, and each part that sticks out a wing that leads into
  it. What a smaller floor above leaves free gets a flat one. Only a flat in a larger building has none.
- **Buildings can be turned** on the plot. Their own plans are always drawn straight, and `onLot()` turns them for
  outdoors and 3D.
- **A new floor** goes on top or below, and begins with the walls of the one next to it.

The symbols of openings are icons outside the wall:

- **Shutter:** an icon with a ring. The filled part of the ring is how far it is closed.
- **Contact:** a window or door icon, so one can see what is monitored. Open is amber.
- **Alarm** (plugin): a shield takes the place of the contact. Gray while the alarm is off, green while it
  is armed, red if the opening is open then.

**Motion** detectors, **radars** (mmWave) and **Bluetooth** receivers show how far they reach while they are selected.
Their icon is green while they see somebody. Choosing the entity of a detector adds it to the sensors of its area. A radar that reports places
shows them as dots. A **tracker** is a person, a watch or a phone whose sensor names an area, as Bermuda and
ESPresense do. Somebody who is tracked in an area is in it.

### Airing

A double window or door can have two contacts. The first belongs to the sash with the selected
hinge. Either contact opens the window on the plan and both together still count as one opening.

**Open shutters with their window** is off by default and needs **Windows and shutters**.
Choose **Leave the shutter alone** on any opening to exclude it. Otherwise, opening it raises
its shutter fully, or once it has stopped if it is moving. Better Areas saves the previous position across restarts and restores it
when all linked contacts are closed. A schedule change while airing replaces the return position.
Moving the shutter yourself cancels the return, and schedules apply again at once. Shutters without position feedback can only
open and close.

### Editing

Drawing comes first, with a bar of tools on the left as in every drawing program: select, walls, doors and windows,
rooms, things, furniture, outdoors, small roofs. What is selected is set in the panel on the right. Nothing asks for an
entity before it is placed, and lists of entities begin with those of the area it was placed in.

Everything snaps to corners, walls and a grid of 10 cm, unless Alt, ⌘ or Ctrl is held. **Walls stay straight:** one that is
connected only moves sideways, together with all that go straight on from it, and a corner takes both of its walls along.
Space moves the plan, whatever tool is chosen.

Rooms linked to areas, openings linked to a sensor and a shutter, and the tools on the left are ideas from
[easy-floorplan](https://github.com/irori-org/easy-floorplan) (MIT). No code was taken over. If that changes,
name it at that place and add its license.

A **hole** is a `PlanRoom` that is no room: nothing belongs to it, and `roomAt()` ignores it. Stairs begin at the front, and
their steps (`shared/house/stairs.ts`) are the same on the plan and in 3D. A **chimney** is a part of its building
(`RoofPart`), so there is just one, which all floors show. Chimneys that used to be on a single floor are converted when a
house is loaded (`raise_chimneys()`).

### Rooms

`#features/rooms` lists the areas by floor (`roomsByFloor()`), each with what `roomStatus()` says (marking active
overrides in their color). A room that is open shows `rp-room-schedule` of `#features/schedules`, once for heating
and once for shutters. It starts with a resolved **Today** bar (with a legend when more than one schedule is
involved), then active overrides open directly below, followed by the usual week and quieter collapsible inactive
overrides. Manual overrides can be switched on and off right there, preset tiles show active override temperatures
alongside the editable usual value, and each override lists any presets it changes for the room. For each schedule,
it shows the row that counts for this area (`rowFor()`): its own, that of a group, or that of all. The last two are
only shown. `withOwnRow()` gives the room a copy, so nothing changes until somebody moves a time.

The page puts the map into the slot `map`, so rooms do not depend on `#features/house3d`, which is loaded later.

### In three dimensions

`#features/house3d` draws the same house with [three.js](https://threejs.org). Only the Better Areas page loads it, and
only once somebody looks at the house in three dimensions. Displays never do. It only draws when something changes. The
icons are elements of the page on top, so they look and work as they do on the flat plan.

| File            | What it does                                                                                 |
| --------------- | -------------------------------------------------------------------------------------------- |
| `house-3d.ts`   | The element: what to show, touches on a roof, and the icons                                  |
| `world.ts`      | Renderer, sun, sky and haze                                                                  |
| `camera.ts`     | The camera, moved by `OrbitControls`, and its flight to another floor                        |
| `model.ts`      | The house as objects of three.js, one `layer.ts` per plan, and what is around it             |
| `materials.ts`  | The standard material with two additions: walls that get out of the way, and light of lamps  |
| `building.ts` … | Walls, roofs, furniture and ground as triangles (`shapes.ts`), without anything of a browser |

Several lamps may have the same entity, as they are often on one switch. It is only one light in the lists of an area, and
belongs to every area that has one of its lamps.

Lamps are no lights of three.js. Each plan has a picture of its light from above (`light-map.ts`), so walls keep it in, and
any number of lamps costs the same.

Holes are not cut out of the floor. `holeMask()` marks them in the stencil buffer, the floor leaves these places out, and
the one below is only drawn in there.

The sun shines from where it is right now, as `sun.sun` tells, and `House.north` says where north is on the plot. Walls that
are cut away for whoever looks still cast their shadow, and so does the ceiling, so it only shines in at windows.

### The ground, and what is around

The ground outdoors is level until somebody shapes it (`shared/house/ground.ts`). There are two ways, which add up:

- **Height points** (`Plan.ground`) say how high it is at a place, and how far that reaches. Between several, it rises
  and falls evenly.
- **Lawns, paths and the like** can have a height of their own (`PlanRoom.elevation`), with a slope around them. A terrace
  or a pool is always level, everything else follows the ground.

0 is the ground floor of a building, unless it is raised or lowered (`Building.elevation`). Fences, trees and lamps stand on
the ground, walls go down to it, and cellars look out where it is low enough.

Seen from outside, the house stands in a **studio**, on **plain** ground that fades away, or under a **sky**. Each browser
remembers that. The sun can be moved through any day of the year (`features/house3d/sun.ts`).

Where the sun stands follows from the date and the place of the house: the one the map was asked about, or else that of Home
Assistant (`Surroundings.latitude`). Whoever looks down at a house never sees the real sun, so under a sky it is drawn on
its way over the plot (`sun-path.ts`), in the right direction from the middle and far enough away to fit the shadows. Without that, it is in the sky where it
really is.

Houses next door that stand between the camera and the plot are see-through, and keep their shadow.

The grid is always straight on the screen. To turn it against the plot, everything on the plot turns instead, and north with
it (`shared/house/edits-plot.ts`). A house from a map stands along the grid from the start.

### From a map

`areas/map_import/survey.py` asks maps about a place, and only when somebody presses the button, because it tells their owners where the
house is. The page says to whom it goes. Nothing but the place is sent.

|           | In Germany                                                                           | Elsewhere, or if that fails           |
| --------- | ------------------------------------------------------------------------------------ | ------------------------------------- |
| Buildings | Surveys of the states, with their roofs, through [Lodapi](https://lodapi.de)         | Outlines and heights of OpenStreetMap |
| Ground    | Surveys of the states, every metre, through [hoehendaten.de](https://hoehendaten.de) | Terrain Tiles, about every 5 metres   |
| Horizon   | Terrain Tiles                                                                        | Terrain Tiles                         |

Do not use basemap.de 3D for this. Its license only allows to show the buildings, not to store them.

Somebody's own buildings are drawn as if by hand (`features/map-import/survey.ts`): straight outer walls, floors, and of all roofs that
we can draw, the one that is closest to the real one. Rooms are on no map. Everything else around the house is stored on its
own in `.storage/room_panels.surroundings`, with its sources, and can be removed or asked for again. It only fits
the house it was drawn with, so both are saved in one step and share a revision.

### From a drawing

`features/drawing-import/scan.ts` finds walls, windows and doors in the picture of a floor plan, in the browser and without help from
elsewhere. Walls are bars that are thicker than all other lines and go straight across or down, filled or with an outline.
Small boxes with a line from corner to corner are chimneys (`scan-chimneys.ts`). Slanted and round walls are not found, so
the picture stays below the plan in the editor, to trace what is missing.

If somebody chooses an AI Task of Home Assistant, it reads the names of the rooms (`areas/drawing_import/reading.py`). It is never asked
about walls, because its measures are not exact enough. Its answer is checked like any other input.

### What is stored stays readable

A plan is a lot of work, so nothing may ever break one. `tests/house-*.json` are what older versions have stored, and they
have to load without losing anything. A new field is optional, or gets its default in `_Storage` together with a new minor
version and another recorded file.

## Schedules

Heating and shutters are edited in the same way, with one bar for each area, as in
[Chauffage](https://github.com/armellarcier/ha-chauffage).

There is one **normal** schedule, and **overrides** that only say what differs. An override has one
condition: dates, a season, a calendar, a switch, or something that a plugin provides, such as "somebody is in
an area" and later "the sun shines on a window". Parts of a schedule have no conditions of their own. Saved
manual overrides can be toggled immediately through `room_panels/areas/schedules/activate`, which updates the
runner and keeps the `Manual` switch entity in sync; trial previews use a separate preview control.

Two rules decide what applies (`areas/schedules/schedule.py`):

1. **The upper layer wins, but only at the times for which it has a value.** So several overrides can apply
   at once: "Winter" heats up earlier while "Guests" keeps the guest toilet warm for longer.
2. **Within a layer, the more specific row wins:** the area, then its group, then "All areas". So "All areas"
   is set once, and only what differs needs a row. An override for all areas can leave some out.

A part begins and ends at a time, or at sunrise or sunset with an offset and limits ("at sunset, but not
after 21:00").

On top of that, a change **by hand** wins until it ends. The page always shows what applies right now, and why.

### Heating

A part has a preset, a temperature, or turns the heating off. A preset is used if the thermostat has one of that name.
Otherwise its temperature is set: that of the area, or else that of the house.

A [Versatile Thermostat](https://github.com/jmcollin78/versatile_thermostat) has a number for the temperature of each
preset, of its own or in its central configuration. **That number is the only one** (`areas/heating/presets.py`): the page shows
it, and changing it here changes it there, at once. Central numbers count for the whole house. An override can give
presets other temperatures. While it applies, the numbers are changed, and put back afterwards. Whoever changes one
meanwhile in Versatile Thermostat keeps it. What it was before is written down before it is changed.

A Versatile Thermostat is taken as it was asked, not as it changed itself, so an open window is not a change by hand. While it is in a
timed preset or in its central frost mode, it is left alone, and the page says why.

Whoever turns a thermostat, on the wall or in Home Assistant, sets it **by hand**. That lasts for two hours,
or as set for the whole house, not for a schedule: for a time, until the schedule changes next, or whichever comes first. It can be
extended, ended, or begun with an end of one's own. Going back to what the schedule says ends it as well. What an
automation sets is not by hand. A thermostat can be **paused**, then schedules leave it alone.

All of that is also in Home Assistant's own dialog of a thermostat, below its controls. There is no official way to
add something there. If Home Assistant changes the dialog, our part stays away and nothing else happens.

### What it never does to real devices

- A scheduled shutter moves only when what applies changes. Saving, reloading or starting Home Assistant never moves
  one. After a restart, it only catches up on a change that is less than 10 minutes ago.
- A shutter never closes while its door is open, because somebody may be outside. It waits for the door.
- A sensor that drops out keeps the override it decides about as it was. The same goes for the contact of a
  door, and for people whose place is unknown.
- An override cannot depend on the state of a shutter or thermostat that schedules control. That would move
  it back and forth forever.
- What is waiting, because a device is unavailable or in a queue, is kept during a reload and a restart, unless
  something else would have applied in between. A call that is on its way is neither stopped nor repeated.
- Somebody who is known to be at home ends “nobody is at home” at once, whatever the others report.
- Heating that was changed by hand is left alone until that ends.
- Schedules skip devices assigned to more than one area.
