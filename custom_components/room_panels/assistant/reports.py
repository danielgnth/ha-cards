"""What an assistant can look at. Nothing here changes anything."""

from collections.abc import Awaitable, Callable, Mapping
from typing import Any, Final

from custom_components.room_panels.areas.manager import DATA_AREAS
from custom_components.room_panels.areas.schedules.chauffage import (
    async_import_chauffage,
)
from custom_components.room_panels.const import DOMAIN
from custom_components.room_panels.displays.pairing import DATA_PAIRING
from custom_components.room_panels.rooms.store import stored_defaults, stored_rooms
from custom_components.room_panels.screens.links import async_screens
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.loader import async_get_integration

type Report = Callable[[HomeAssistant, Mapping[str, Any]], Awaitable[Any]]

PARTS: Final = ("areas", "openings", "schedules", "buildings", "plans", "settings")
_LISTED: Final = ("areas", "groups", "openings", "schedules", "buildings", "plans")


class NothingToReportError(Exception):
    """What was asked for does not exist."""

    def __init__(self, what: str) -> None:
        """Name it."""
        super().__init__(f"There is no {what}")


async def async_overview(
    hass: HomeAssistant, _options: Mapping[str, Any]
) -> dict[str, Any]:
    """Say what is set up, in short, and what is missing."""
    integration = await async_get_integration(hass, DOMAIN)
    snapshot = hass.data[DATA_AREAS].snapshot()
    house = snapshot["house"]
    entry = _entry(hass)
    rooms = stored_rooms(entry) if entry else {}
    displays = await hass.data[DATA_PAIRING].async_list_displays() if entry else []
    return {
        "version": str(integration.version),
        "state": entry.state.value if entry else "not set up",
        "plugins": house["plugins"],
        "home_assistant_areas": {a["id"]: a["name"] for a in snapshot["areas"]},
        "areas": {
            area: {
                "lights": len(settings.get("lights", [])),
                "thermostat": settings.get("heating", {}).get("climate"),
                "presence": settings.get("presence", {}).get("sensors", []),
            }
            for area, settings in house["areas"].items()
        },
        "openings": len(house["openings"]),
        "plans": [
            {
                "id": plan["id"],
                "name": plan["name"],
                "building": plan["building"],
                "rooms": [room["area"] or room.get("name") for room in plan["rooms"]],
                "items": len(plan["items"]),
            }
            for plan in house["plans"]
        ],
        "schedules": [
            {
                "id": layer["id"],
                "name": layer["name"],
                "is_enabled": layer["is_enabled"],
                "rows": {kind: len(rows) for kind, rows in layer["rows"].items()},
            }
            for layer in house["schedules"]
        ],
        "to_sort_out": snapshot["hints"],
        "panels": {slug: room["name"] for slug, room in rooms.items()},
        # Without their address, which nobody needs for this.
        "paired_displays": [
            {"name": display["name"], "last_used": display["last_used"]}
            for display in displays
        ],
        "screens": [
            {key: screen[key] for key in ("id", "name", "area", "panel", "is_placed")}
            for screen in async_screens(hass)
        ],
    }


async def async_house(
    hass: HomeAssistant, options: Mapping[str, Any]
) -> dict[str, Any]:
    """Return a part of the house exactly as it is stored."""
    house: Mapping[str, Any] = hass.data[DATA_AREAS].snapshot()["house"]
    part = options["part"]
    if part == "settings":
        return {key: value for key, value in house.items() if key not in _LISTED}
    if part == "areas":
        return {"areas": house["areas"], "groups": house["groups"]}
    if part == "plans" and (wanted := options.get("plan")):
        plans = [plan for plan in house["plans"] if plan["id"] == wanted]
        if not plans:
            raise NothingToReportError(wanted)
        return {"plans": plans}
    return {part: house[part]}


async def async_panel(
    hass: HomeAssistant, options: Mapping[str, Any]
) -> dict[str, Any]:
    """Return a panel exactly as it is stored, and what it takes from all others."""
    entry = _entry(hass)
    rooms = stored_rooms(entry) if entry else {}
    if entry is None or options["panel"] not in rooms:
        raise NothingToReportError(options["panel"])
    return {"panel": rooms[options["panel"]], "for_all": stored_defaults(entry)}


async def async_schedules(
    hass: HomeAssistant, _options: Mapping[str, Any]
) -> dict[str, Any]:
    """Say what the schedules want right now, and why."""
    state = hass.data[DATA_AREAS].schedules.state
    return {"state": state}


async def async_chauffage(
    hass: HomeAssistant, _options: Mapping[str, Any]
) -> dict[str, Any]:
    """Say what taking over the schedules of Chauffage would do, without doing it."""
    house = hass.data[DATA_AREAS].snapshot()["house"]
    if (result := await async_import_chauffage(hass, house)) is None:
        raise NothingToReportError("Chauffage")
    return dict(result)


def _entry(hass: HomeAssistant) -> ConfigEntry | None:
    return next(iter(hass.config_entries.async_entries(DOMAIN)), None)
