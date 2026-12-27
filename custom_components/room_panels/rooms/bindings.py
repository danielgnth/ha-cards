"""Resolve a panel from a single revision of Better Areas."""

from collections.abc import Callable, Iterable
from dataclasses import replace

from custom_components.room_panels.areas.house.geometry import (
    borders,
    host,
    surroundings,
)
from custom_components.room_panels.areas.house.model import (
    AreaSettings,
    Building,
    House,
    HouseSnapshot,
    Opening,
    Plan,
)
from custom_components.room_panels.areas.manager import DATA_AREAS
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util

from .drafts import SectionSource
from .models import RoomConfig, RoomItem, SectionConfig
from .protocol import PlanCloseUp
from .suggestions import sources, summary_entity

# Displays only show them with the plugin, so they must not get their states either.
_DETECTORS = frozenset({"motion", "presence", "bluetooth"})


def _plan(
    hass: HomeAssistant, snapshot: HouseSnapshot, s: SectionConfig
) -> SectionConfig | None:
    house = snapshot["house"]
    plan = next(
        (
            p
            for p in house["plans"]
            if (p["building"] is None if s.outdoors else p["id"] == s.plan)
        ),
        None,
    )
    if not plan:
        return None
    building = _building(house, plan, s)
    cutout = surroundings(house, building) if building else None
    if cutout:
        plan = cutout.of(plan)
    elif s.building:
        return None
    rooms = [r for r in plan["rooms"] if not s.areas or r["area"] in s.areas]
    if s.areas and not rooms:
        return None
    outdoors = plan["building"] is None
    plugins = house["plugins"]
    items = [
        i
        for i in plan["items"]
        if i["entity"]
        and i["entity"] not in s.hidden
        and (i["kind"] != "light" or "lights" in plugins)
        and (i["kind"] not in _DETECTORS or "presence" in plugins)
        # Without a choice of areas, everything is shown, also what is in none.
        and (not s.areas or host(plan, i["x"], i["y"]) in rooms)
    ]
    lights = {i["entity"] for i in items if i["kind"] == "light"}
    plans: list[Plan] = [{**plan, "rooms": rooms, "items": items}]
    openings = [
        o
        for o in _openings(house, plans, is_whole=not s.areas)
        if not cutout
        or o["place"]["plan"] != plan["id"]
        or cutout.has_opening(plan, o["place"])
    ]
    alarm = (
        house["alarm"]
        if "alarm" in plugins and any(o.get("is_alarmed") for o in openings)
        else None
    )
    settings: dict[str, AreaSettings] = {}
    areas = []
    for info in snapshot["areas"]:
        key = info["id"]
        if not any(r["area"] == key for r in rooms):
            continue
        area = info.copy()
        area["humidity"] = None
        area["occupancy"] = (
            summary_entity(hass, key, "occupied") if "presence" in plugins else None
        )
        areas.append(area)
        source = house["areas"].get(key, {})
        settings[key] = {
            "lights": [
                light for light in source.get("lights", []) if light["entity"] in lights
            ]
        }
        if "heating" in plugins and (
            entity := source.get("heating", {}).get("climate")
        ):
            settings[key]["heating"] = {"climate": entity}
    metadata = {
        light["entity"]: RoomItem.from_form(light)
        for value in settings.values()
        for light in value.get("lights", [])
    }
    close_up: PlanCloseUp | None = (
        {
            "name": building["name"],
            "x": cutout.left,
            "y": cutout.top,
            "width": cutout.right - cutout.left,
            "height": cutout.bottom - cutout.top,
        }
        if building and cutout
        else None
    )
    return replace(
        s,
        # Several lamps may hang on one switch, which is there only once.
        items=tuple(
            metadata.get(entity, RoomItem(entity))
            for entity in dict.fromkeys(
                i["entity"] for i in items if i["entity"] and i["kind"] == "light"
            )
        ),
        cover_targets=tuple(
            dict.fromkeys(o["shutter"] for o in openings if "shutter" in o)
        ),
        content={
            "areas": areas,
            "outdoors": outdoors,
            "is_whole": not s.areas,
            "close_up": close_up,
            "house": {
                "plugins": plugins,
                "areas": settings,
                "plans": plans,
                "buildings": [
                    b
                    for b in house["buildings"]
                    if any(p["building"] == b["id"] for p in plans)
                ],
                "trackers": house["trackers"] if "presence" in plugins else [],
                "openings": openings,
                "alarm": alarm,
            },
        },
    )


def _building(house: House, plan: Plan, s: SectionConfig) -> Building | None:
    if plan["building"]:
        return None
    return next((b for b in house["buildings"] if b["id"] == s.building), None)


def _ordered(s: SectionConfig, areas: list[SectionSource]) -> tuple[RoomItem, ...]:
    inherited: dict[str, RoomItem] = {}
    for area in areas:
        for item in area["items"].get(s.kind, []):
            inherited.setdefault(item["entity"], RoomItem.from_form(item))
    result = []
    for explicit in s.items:
        item_config = explicit
        if original := inherited.pop(explicit.entity, None):
            item_config = replace(
                explicit,
                name=explicit.name or original.name,
                icon=explicit.icon or original.icon,
            )
        result.append(item_config)
    return (*result, *(i for key, i in inherited.items() if key not in s.hidden))


def _heating(
    s: SectionConfig, areas: list[SectionSource], sensors: SectionSource | None
) -> Iterable[SectionConfig]:
    by_entity = {i["entity"]: a for a in areas for i in a["items"].get("climate", [])}
    blocks: list[tuple[RoomItem | None, SectionSource | None]] = [
        (item, by_entity.get(item.entity)) for item in s.items
    ]
    placed = {item.entity for item in s.items} | set(s.hidden)
    for member in areas:
        if climates := member["items"].get("climate"):
            for climate in climates:
                if climate["entity"] not in placed:
                    blocks.append((RoomItem.from_form(climate), member))
                    placed.add(climate["entity"])
        elif member["temperature"] or member["humidity"]:
            blocks.append((None, member))
    if not blocks and not areas:
        blocks.append((None, None))
    for index, (item, area) in enumerate(blocks):
        source = area or sensors
        temperature = s.temperature or (source and source["temperature"])
        humidity = s.humidity or (source and source["humidity"])
        name = (item and item.name) or (
            area and area["name"]
            if len(areas) > 1
            else s.name or (area and area["name"])
        )
        yield replace(
            s,
            id=f"{s.id}/{index}",
            name=name,
            items=(item,) if item else (),
            temperature=None if temperature in s.hidden else temperature,
            humidity=None if humidity in s.hidden else humidity,
        )


class Bindings:
    """Look up area items once for all rooms."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Read a consistent view of the house."""
        self.hass = hass
        self.snapshot = hass.data[DATA_AREAS].snapshot()
        house = self.snapshot["house"]
        self.members = {
            g["id"]: g["areas"]
            for g in house["groups"]
            if not house["areas"].get(g["id"], {}).get("heating")
        }
        self.by_id = {a["id"]: a for a in sources(hass, self.snapshot)["areas"]}

    def bind(self, room: RoomConfig) -> RoomConfig:
        """Resolve selections without modifying the saved room."""
        return replace(
            room,
            sections=tuple(block for s in room.sections for block in self._blocks(s)),
        )

    def _blocks(self, s: SectionConfig) -> Iterable[SectionConfig]:
        if s.kind == "plan":
            if plan := _plan(self.hass, self.snapshot, s):
                yield plan
            return
        if s.kind == "climate":
            keys = dict.fromkeys(
                member for key in s.areas for member in self.members.get(key, [key])
            )
            areas = [self.by_id[k] for k in keys if k in self.by_id]
            yield from _heating(s, areas, self.by_id.get(s.sensor_area or ""))
            return
        areas = [self.by_id[k] for k in s.areas if k in self.by_id]
        items = _ordered(s, areas)
        targets = s.cover_targets
        if s.kind == "covers" and not targets:
            targets = tuple(i.entity for i in items)
        yield replace(s, items=items, cover_targets=targets)


def condition_entity(hass: HomeAssistant, s: SectionConfig) -> str | None:
    """Resolve the server-side input, never a client subscription."""
    if s.when == "dark":
        return "sun.sun"
    if s.when == "state":
        return s.entity
    if s.when == "occupied" and s.condition_area:
        return summary_entity(hass, s.condition_area, s.when)
    return None


def shown(
    hass: HomeAssistant, s: SectionConfig, can_read: Callable[[str], bool]
) -> bool:
    """Use Home Assistant local time, including intervals over midnight."""
    # How wide a display is only turns out there.
    if s.when in ("always", "wide"):
        return True
    if s.when == "time":
        if not s.start or not s.end:
            return False
        now = dt_util.now().strftime("%H:%M")
        match = (
            s.start <= now < s.end
            if s.start <= s.end
            else now >= s.start or now < s.end
        )
    else:
        entity = condition_entity(hass, s)
        if not entity or not can_read(entity):
            return False
        value = (
            s.state
            if s.when == "state"
            else "below_horizon"
            if s.when == "dark"
            else "on"
        )
        match = bool(value and hass.states.is_state(entity, value))
    return match != s.inverted


def visible_room(
    hass: HomeAssistant, room: RoomConfig, can_read: Callable[[str], bool]
) -> RoomConfig:
    """Decide visibility before resolving icons or building any payload."""
    return replace(
        room, sections=tuple(s for s in room.sections if shown(hass, s, can_read))
    ).visible_to(can_read)


def _openings(house: House, plans: list[Plan], *, is_whole: bool) -> list[Opening]:
    plan = plans[0]
    outdoors = plan["building"] is None
    rooms = plan["rooms"]
    plugins = house["plugins"]
    openings: list[Opening] = []
    if outdoors:
        plans.extend(
            Plan(**{**p, "rooms": [], "items": [], "objects": []})
            for p in house["plans"]
            if p["building"] and p["level"] == 0
        )
    silhouettes = {p["id"] for p in plans[1:]}
    for opening in house["openings"]:
        if "openings" not in plugins or not (place := opening.get("place")):
            continue
        if (is_whole and place["plan"] == plan["id"]) or borders(plan, rooms, place):
            openings.append(opening)
        elif place["plan"] in silhouettes:
            outline = opening.copy()
            outline.pop("contact", None)
            outline.pop("second_contact", None)
            outline.pop("shutter", None)
            outline.pop("is_alarmed", None)
            outline["area"] = None
            openings.append(outline)
    return openings
