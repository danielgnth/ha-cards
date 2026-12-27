"""A first house from what Home Assistant knows, so nobody starts with an empty page."""

from collections.abc import Sequence
import math
from typing import Final

from homeassistant.components.binary_sensor import BinarySensorDeviceClass
from homeassistant.components.cover import CoverDeviceClass
from homeassistant.core import HomeAssistant
from homeassistant.helpers import (
    area_registry as ar,
    entity_registry as er,
    floor_registry as fr,
)

from .house import AreaSettings, House, Opening, OpeningKind, Plan, PlanRoom
from .store import empty_house
from .suggestions import area_entities, async_suggest_area, device_class

ROOM_WIDTH: Final = 9
ROOM_HEIGHT: Final = 7
STRIP: Final = 5
"""How deep an area outdoors is."""

OUTDOORS: Final = (
    *("garden", "terrace", "patio", "yard", "driveway", "balcony", "outdoor"),
    *("garten", "terrasse", "hof", "einfahrt", "balkon", "außen", "draußen"),
)
"""What the names of areas outdoors contain. Home Assistant does not know which are."""

CONTACTS: Final[dict[str, OpeningKind]] = {
    BinarySensorDeviceClass.WINDOW: "window",
    BinarySensorDeviceClass.DOOR: "door",
    BinarySensorDeviceClass.OPENING: "window",
    BinarySensorDeviceClass.GARAGE_DOOR: "garage",
}
GATES: Final = (CoverDeviceClass.GARAGE, CoverDeviceClass.GATE)


def async_draft_house(hass: HomeAssistant) -> House:
    """Return a house with all areas, for the user to correct."""
    house = empty_house()
    areas = list(ar.async_get(hass).async_list_areas())
    house["areas"] = {
        area.id: settings for area in areas if (settings := _settings(hass, area.id))
    }
    house["plans"] = _plans(hass, areas)
    for plan in house["plans"]:
        for room in plan["rooms"]:
            house["openings"] += _openings(hass, room)
            _place_lights(plan, room, house["areas"].get(room["area"], {}))
    return house


def _settings(hass: HomeAssistant, area: str) -> AreaSettings:
    """Leave out switches. Most of them are not lamps, and nobody checks them all."""
    settings = async_suggest_area(hass, area)
    lights = [
        light
        for light in settings.pop("lights", [])
        if light["entity"].startswith("light.")
    ]
    if lights:
        settings["lights"] = lights
    return settings


def _plans(hass: HomeAssistant, areas: Sequence[ar.AreaEntry]) -> list[Plan]:
    floors = sorted(
        fr.async_get(hass).async_list_floors(),
        key=lambda floor: (floor.level is None, floor.level or 0, floor.name),
    )
    used = [f for f in floors if any(area.floor_id == f.floor_id for area in areas)]
    if not used:
        return [_plan("plan", hass.config.location_name, None, areas)] if areas else []
    # Outdoors belongs to the ground floor, and so does what is on no floor.
    ground = min(used, key=lambda floor: abs(floor.level or 0))
    return [
        _plan(
            floor.floor_id,
            floor.name,
            floor.floor_id,
            [
                area
                for area in areas
                if area.floor_id == floor.floor_id
                or (area.floor_id is None and floor is ground)
            ],
        )
        for floor in used
    ]


def _plan(
    key: str, name: str, floor: str | None, areas: Sequence[ar.AreaEntry]
) -> Plan:
    """Lay out the areas next to each other, with those outdoors below."""
    outdoors = [area for area in areas if _is_outdoors(area)]
    indoors = [area for area in areas if area not in outdoors]
    columns = max(1, math.ceil(math.sqrt(len(indoors))))
    rows = math.ceil(len(indoors) / columns)
    rooms = [
        _room(area, (index % columns * ROOM_WIDTH, index // columns * ROOM_HEIGHT))
        for index, area in enumerate(indoors)
    ]
    for index, area in enumerate(outdoors):
        room = _room(area, (0, rows * ROOM_HEIGHT + index * STRIP))
        room |= {
            "width": columns * ROOM_WIDTH,
            "height": STRIP,
            "is_outdoors": True,
        }
        rooms.append(room)
    return {"id": key, "name": name, "floor": floor, "rooms": rooms, "items": []}


def _is_outdoors(area: ar.AreaEntry) -> bool:
    name = area.name.casefold()
    return any(word in name for word in OUTDOORS)


def _room(area: ar.AreaEntry, corner: tuple[float, float]) -> PlanRoom:
    x, y = corner
    return {
        "id": f"room_{area.id}",
        "area": area.id,
        "x": x,
        "y": y,
        "width": ROOM_WIDTH,
        "height": ROOM_HEIGHT,
        "is_outdoors": False,
    }


def _openings(hass: HomeAssistant, room: PlanRoom) -> list[Opening]:
    """Return an opening for each contact and each shutter of a room.

    Only one of both in the room surely belong together. Otherwise the user decides.
    """
    entries = area_entities(hass, room["area"])
    shutters = [entry for entry in entries if entry.domain == "cover"]
    contacts = [
        entry
        for entry in entries
        if entry.domain == "binary_sensor" and device_class(hass, entry) in CONTACTS
    ]
    found: list[Opening] = []
    if len(shutters) == len(contacts) == 1:
        [shutter], [contact] = shutters, contacts
        found = [_opening(hass, contact, room) | {"shutter": shutter.entity_id}]
    else:
        found = [_opening(hass, entry, room) for entry in (*contacts, *shutters)]
    if not room["is_outdoors"]:
        # Next to each other on the upper wall, as far as there is space.
        for index, opening in enumerate(found[: ROOM_WIDTH // 3]):
            place = {"room": room["id"], "side": "top", "at": 1.5 + 3 * index}
            opening["place"] = {**place, "width": 2}  # type: ignore[typeddict-item]
    return found


def _opening(hass: HomeAssistant, entry: er.RegistryEntry, room: PlanRoom) -> Opening:
    kind = device_class(hass, entry)
    state = hass.states.get(entry.entity_id)
    opening: Opening = {
        "id": f"opening_{entry.id}",
        "kind": "garage" if kind in GATES else CONTACTS.get(kind or "", "window"),
        "area": room["area"],
        "name": state.name if state else entry.original_name or entry.entity_id,
    }
    if entry.domain == "cover":
        opening["shutter"] = entry.entity_id
    else:
        opening["contact"] = entry.entity_id
    return opening


def _place_lights(plan: Plan, room: PlanRoom, settings: AreaSettings) -> None:
    """Spread the lights of a room over its middle."""
    lights = settings.get("lights", [])
    step = room["width"] / (len(lights) + 1)
    plan["items"] += [
        {
            "entity": light["entity"],
            "x": round((room["x"] + step * (index + 1)) * 2) / 2,
            "y": room["y"] + room["height"] // 2,
            "shape": "round",
            "reach": 6,
        }
        for index, light in enumerate(lights)
    ]
