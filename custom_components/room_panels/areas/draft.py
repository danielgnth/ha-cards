"""A first house from what Home Assistant knows, so nobody starts with an empty page."""

from typing import Final

from homeassistant.components.binary_sensor import BinarySensorDeviceClass
from homeassistant.components.cover import CoverDeviceClass
from homeassistant.core import HomeAssistant
from homeassistant.helpers import (
    area_registry as ar,
    entity_registry as er,
    floor_registry as fr,
)

from .geometry import blank_plan, outdoors
from .house import AreaSettings, House, Opening, OpeningKind
from .store import empty_house
from .suggestions import area_entities, async_suggest_area, device_class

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
    house["buildings"] = [
        {"id": "house", "kind": "house", "name": hass.config.location_name}
    ]
    floors = sorted(
        fr.async_get(hass).async_list_floors(),
        key=lambda f: (f.level is None, f.level or 0, f.name),
    )
    plans = [
        blank_plan(
            f.floor_id, f.name, f.floor_id, f.level if f.level is not None else index
        )
        for index, f in enumerate(floors)
    ] or [blank_plan("plan", hass.config.location_name, None, 0)]
    house["plans"] = [*plans, outdoors(plans)]
    for area in areas:
        house["openings"] += _openings(hass, area.id)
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


def _openings(hass: HomeAssistant, area: str) -> list[Opening]:
    """Return an opening for each contact and each shutter of a room.

    Only one of both in the room surely belong together. Otherwise the user decides.
    """
    entries = area_entities(hass, area)
    shutters = [entry for entry in entries if entry.domain == "cover"]
    contacts = [
        entry
        for entry in entries
        if entry.domain == "binary_sensor" and device_class(hass, entry) in CONTACTS
    ]
    found: list[Opening] = []
    if len(shutters) == len(contacts) == 1:
        [shutter], [contact] = shutters, contacts
        found = [_opening(hass, contact, area) | {"shutter": shutter.entity_id}]
    else:
        found = [_opening(hass, entry, area) for entry in (*contacts, *shutters)]
    return found


def _opening(hass: HomeAssistant, entry: er.RegistryEntry, area: str) -> Opening:
    kind = device_class(hass, entry)
    state = hass.states.get(entry.entity_id)
    opening: Opening = {
        "id": f"opening_{entry.id}",
        "kind": "garage" if kind in GATES else CONTACTS.get(kind or "", "window"),
        "area": area,
        "name": state.name if state else entry.original_name or entry.entity_id,
    }
    if entry.domain == "cover":
        opening["shutter"] = entry.entity_id
    else:
        opening["contact"] = entry.entity_id
    return opening
