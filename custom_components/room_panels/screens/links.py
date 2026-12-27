"""Knows which display shows which room.

Somebody can say so for the room, or where the display hangs on a floor plan. The plan
is about one certain display, so it counts more.
"""

from collections.abc import Iterable, Mapping

from custom_components.room_panels.areas.house.model import House
from custom_components.room_panels.areas.manager import DATA_AREAS
from custom_components.room_panels.rooms.models import RoomConfig
from custom_components.room_panels.rooms.protocol import Screen
from custom_components.room_panels.rooms.registry import DATA_REGISTRY
from homeassistant.core import HomeAssistant, callback

from .devices import all_screens


def placed_screens(house: House) -> dict[str, str]:
    """Return the rooms of the displays on floor plans, by their device."""
    return {
        item["screen"]: item["panel"]
        for plan in house["plans"]
        for item in plan["items"]
        if item["kind"] == "panel" and "screen" in item and "panel" in item
    }


def linked_rooms(
    rooms: Iterable[RoomConfig], placed: Mapping[str, str]
) -> dict[str, RoomConfig]:
    """Return the room of each display that is linked, by its device."""
    by_slug = {room.slug: room for room in rooms}
    linked = {
        device: by_slug[slug] for device, slug in placed.items() if slug in by_slug
    }
    for room in by_slug.values():
        for device in room.screens:
            linked.setdefault(device, room)
    return linked


@callback
def async_screens(hass: HomeAssistant) -> list[Screen]:
    """Return all displays that can be linked, and what they are linked to."""
    placed = placed_screens(hass.data[DATA_AREAS].snapshot()["house"])
    linked = linked_rooms(hass.data[DATA_REGISTRY].rooms.values(), placed)
    screens: list[Screen] = []
    for screen in all_screens(hass):
        room = linked.get(screen.id)
        screens.append(
            {
                "id": screen.id,
                "name": screen.name,
                "area": screen.area,
                "turn_on": screen.turn_on,
                "turn_off": screen.turn_off,
                "panel": room.slug if room else None,
                "is_placed": room is not None and placed.get(screen.id) == room.slug,
            }
        )
    return sorted(screens, key=lambda screen: (screen["area"] or "", screen["name"]))
