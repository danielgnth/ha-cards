"""Guesses what belongs in an area."""

from collections import defaultdict
from collections.abc import Iterable, Mapping
from typing import Final

from custom_components.room_panels.const import DOMAIN
from homeassistant.components.binary_sensor import BinarySensorDeviceClass
from homeassistant.const import ATTR_DEVICE_CLASS
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import (
    device_registry as dr,
    entity_registry as er,
)

from .model import AreaSettings, House

VERSATILE_THERMOSTAT: Final = "versatile_thermostat"


@callback
def async_suggest_area(hass: HomeAssistant, area_id: str) -> AreaSettings:
    """Find lights, a thermostat and sensors that indicate presence."""
    entries = area_entities(hass, area_id)
    settings: AreaSettings = {}
    if lights := lamps(hass, entries):
        settings["lights"] = [{"entity": light.entity_id} for light in lights]
    if climate := thermostat(hass, entries):
        settings["heating"] = {"climate": climate}
    sensors = [
        entry.entity_id
        for entry in entries
        if entry.domain == "binary_sensor"
        and device_class(hass, entry)
        in (
            BinarySensorDeviceClass.MOTION,
            BinarySensorDeviceClass.OCCUPANCY,
            BinarySensorDeviceClass.PRESENCE,
        )
    ]
    if sensors:
        settings["presence"] = {"sensors": sensors}
    return settings


def lamps(
    hass: HomeAssistant, entries: list[er.RegistryEntry]
) -> list[er.RegistryEntry]:
    """Return lights and switches likely to be lamps."""
    lights = _without_segments([entry for entry in entries if entry.domain == "light"])
    switches = _without_heaters(
        hass, [entry for entry in entries if entry.domain == "switch"]
    )
    return [*lights, *switches]


def thermostat(hass: HomeAssistant, entries: list[er.RegistryEntry]) -> str | None:
    """Return the thermostat of an area.

    A Versatile Thermostat takes the place of the one it controls, so it comes first.
    Often only the latter is assigned to the area. One that controls radiators in
    several areas belongs to its own, as schedules leave one of two areas alone.
    """
    climates = [entry for entry in entries if entry.domain == "climate"]
    for entry in climates:
        if _is_versatile(entry):
            return entry.entity_id
    in_area = {entry.entity_id for entry in entries}
    taken: set[str] = set()
    for entry in _versatile_thermostats(hass):
        controlled = in_area.intersection(_controlled_by(hass, entry.entity_id))
        if controlled and not _area_of(hass, entry.entity_id):
            return entry.entity_id
        taken |= controlled
    return next((c.entity_id for c in climates if c.entity_id not in taken), None)


def async_place_thermostats(
    hass: HomeAssistant, house: House, climates: Iterable[str]
) -> dict[str, str]:
    """Return areas for thermostats that the house does not know, by their entity.

    They come from Home Assistant. An area that already has another thermostat keeps it,
    unless a Versatile Thermostat controls that one.
    """
    known = {
        climate: area
        for area, settings in house["areas"].items()
        if (climate := settings.get("heating", {}).get("climate"))
    }
    current = {area: climate for climate, area in known.items()}
    placed: dict[str, str] = {}
    for climate in climates:
        if climate in known:
            continue
        behind = sorted(_controlled_by(hass, climate))
        area = next(filter(None, (_area_of(hass, e) for e in (climate, *behind))), None)
        if area and current.get(area, climate) in (climate, *behind):
            placed[climate] = area
            current[area] = climate
    return placed


def _area_of(hass: HomeAssistant, entity_id: str) -> str | None:
    entry = er.async_get(hass).async_get(entity_id)
    return er.async_get_effective_area_id(hass, entry) if entry else None


def _versatile_thermostats(hass: HomeAssistant) -> list[er.RegistryEntry]:
    return [
        entry
        for entry in er.async_get(hass).entities.values()
        if entry.domain == "climate"
        and _is_versatile(entry)
        and not (entry.disabled or entry.hidden)
    ]


def _is_versatile(entry: er.RegistryEntry) -> bool:
    return entry.platform == VERSATILE_THERMOSTAT or "versatile" in entry.entity_id


def _controlled_by(hass: HomeAssistant, entity_id: str) -> set[str]:
    """Return the climates, switches or valves behind a Versatile Thermostat."""
    if (state := hass.states.get(entity_id)) is None:
        return set()
    # It depends on their kind which attribute they are in.
    return {
        controlled
        for key, details in state.attributes.items()
        if key.startswith("vtherm_over_") and isinstance(details, Mapping)
        for controlled in details.get("underlying_entities") or ()
    }


def _without_heaters(
    hass: HomeAssistant, switches: list[er.RegistryEntry]
) -> list[er.RegistryEntry]:
    """Drop switches that a thermostat turns on and off."""
    heaters = {
        controlled
        for thermostat in _versatile_thermostats(hass)
        for controlled in _controlled_by(hass, thermostat.entity_id)
    }
    return [switch for switch in switches if switch.entity_id not in heaters]


def area_entities(hass: HomeAssistant, area_id: str) -> list[er.RegistryEntry]:
    """Find visible sources assigned directly or through their device."""
    registry = er.async_get(hass)
    entries = {
        entry.entity_id: entry for entry in er.async_entries_for_area(registry, area_id)
    }
    for device in dr.async_entries_for_area(dr.async_get(hass), area_id):
        for entry in er.async_entries_for_device(registry, device.id):
            if entry.area_id is None:
                entries[entry.entity_id] = entry
    return sorted(
        (
            entry
            for entry in entries.values()
            if entry.platform != DOMAIN
            and not entry.disabled
            and not entry.hidden
            and entry.entity_category is None
        ),
        key=lambda entry: entry.entity_id,
    )


def _without_segments(lights: list[er.RegistryEntry]) -> list[er.RegistryEntry]:
    """Drop the segments of LED strips, which come as one light each."""
    by_device: defaultdict[str | None, list[str]] = defaultdict(list)
    for light in lights:
        by_device[light.device_id].append(light.entity_id)
    return [
        light
        for light in lights
        if light.device_id is None
        or not any(
            light.entity_id.startswith(f"{other}_")
            for other in by_device[light.device_id]
        )
    ]


def device_class(hass: HomeAssistant, entry: er.RegistryEntry) -> str | None:
    """Return the device class, falling back to the current state."""
    if device_class := entry.device_class or entry.original_device_class:
        return device_class
    state = hass.states.get(entry.entity_id)
    return state.attributes.get(ATTR_DEVICE_CLASS) if state else None
