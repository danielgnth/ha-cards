# Better Areas

Better Areas knows **what is where** in the house: lights, heating, sensors, windows, doors and
shutters of each area, the floor plans and the schedules. Room Panels only decides **how to show it**.
Both are one integration with two entries in the sidebar.

This describes the design.

## Principles

1. **Home Assistant stays the owner of what it knows.** Name, icon, floor, temperature, humidity and,
   once it stores that, occupancy of an area are read from and written to its registry. The same goes
   for the area of an entity. We never keep a copy.
2. **One description for both sides.** `areas/house.py` types what is stored and sent. TypeScript gets
   it from `pnpm generate`. Do not describe the same thing twice.
3. **Features are plugins.** The core knows areas, groups, plans and layers of schedules. Everything
   else, such as lights or the alarm, registers itself. A plugin that is switched off disappears
   everywhere and keeps its settings.
4. **Simple first.** What most people need is on top, the rest is behind "Customize".

## Storage

`areas/store.py` keeps a `House` in `.storage/room_panels.areas`, apart from the config entry, so that
Better Areas could become an integration of its own. Saving it does not reload the integration.

Unknown areas and entities stay stored: they may come back. They only produce a hint.

## Plugins

`areas/plugins.py` has the base class, and `areas/plugin/<key>.py` one module per plugin, which knows no
other plugin. There are three kinds of hooks:

| Kind       | What it does                                        | Examples                                                             |
| ---------- | --------------------------------------------------- | -------------------------------------------------------------------- |
| Contribute | Adds something. All contributions are used          | fields of an area, entities of its device, conditions, kinds of rows |
| Observe    | Is told what happened. Cannot change it             | the house changed, an area became occupied, a schedule applied       |
| Modify     | Changes a value on its way. Runs in a defined order | "not in use" replaces the preset that the schedule has               |

An error in a plugin is logged and must never stop the others. For now, the hooks are only for our own
plugins. They become public once they have settled.

## Areas and groups

A group is several areas that count as one, such as a guest room and its bathroom. It has the same kind
of settings, device and schedule row as an area. Somebody in one of its areas is in all of it.

Each area and each group gets a **device** with entities that sum it up. Which ones depends on the
plugins: occupied, in use, lights on, open windows, temperature and humidity. Areas without anything to
sum up get none.

## Floor plan

There is one plan for each floor, in cells of half a metre. Outdoors is part of the ground floor, so
house, garage and garden line up. A view is a part of a plan: a floor, outdoors, or one area.

Openings belong to a side of a room and move with it. Their symbols are icons outside the wall:

- **Shutter:** an icon with a ring. The filled part of the ring is how far it is closed.
- **Contact:** a window or door icon, so one can see what is monitored. Open is amber.
- **Alarm** (plugin): a shield takes the place of the contact. Gray while the alarm is off, green while it
  is armed, red if the opening is open then.

A window has a width and one or two sashes, opens inwards or outwards, and has its hinge left or right.
Of two sashes, only the one with the hinge is drawn open.

Rooms linked to areas, and openings linked to a sensor and a shutter, are ideas from
[easy-floorplan](https://github.com/irori-org/easy-floorplan) (MIT). No code was taken over. If that changes,
name it at that place and add its license.

## Schedules

Heating, shutters and "in use" are edited in the same way, with one bar for each area, as in
[Chauffage](https://github.com/armellarcier/ha-chauffage).

There is one **normal** schedule, and **overrides** that only say what differs. An override has one
condition: dates, a season, a calendar, a switch, or something that a plugin provides, such as "an area is
in use" and later "the sun shines on a window". Parts of a schedule have no conditions of their own.

Two rules decide what applies (`areas/schedule.py`):

1. **The upper layer wins, but only at the times for which it has a value.** So several overrides can apply
   at once: "Winter" heats up earlier while "Guests" keeps the guest toilet warm for longer.
2. **Within a layer, the more specific row wins:** the area, then its group, then "All areas". So "All areas"
   is set once, and only what differs needs a row. An override for all areas can leave some out.

A part begins and ends at a time, or at sunrise or sunset with an offset and limits ("at sunset, but not
after 21:00").

On top of that, in this order: an area that is **not in use** gets what is set for that, and a change **by
hand** wins until it ends. The page always shows what applies right now, and why.

### What it never does to real devices

- A shutter moves only when what applies changes. Saving, reloading or starting Home Assistant never moves
  one. After a restart, it only catches up on a change that is less than 10 minutes ago.
- A shutter never closes while its door is open, because somebody may be outside. It waits for the door.
- A sensor that drops out keeps the override it decides about as it was. The same goes for the contact of a
  door, and for people whose place is unknown.
- An override cannot depend on the state of a shutter or thermostat that schedules control. That would move
  it back and forth forever.
- What is waiting, because a device is unavailable or in a queue, is kept during a reload and a restart, unless
  something else would have applied in between. A call that is on its way is neither stopped nor repeated.
- Somebody who is known to be at home ends “nobody is at home” at once, whatever the others report.
- Heating that was changed by hand is left alone for two hours, or until somebody ends that.
- One device that belongs to two areas gets no commands at all.
