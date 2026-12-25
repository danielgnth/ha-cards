"""Guesses what belongs on a room's panel from its area."""

from collections import defaultdict
from collections.abc import Mapping
from typing import Final

from homeassistant.components.sensor import SensorDeviceClass
from homeassistant.const import ATTR_DEVICE_CLASS
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import (
    area_registry as ar,
    device_registry as dr,
    entity_registry as er,
)

from .drafts import DraftHeating, DraftItem, RoomConfig

VERSATILE_THERMOSTAT: Final = "versatile_thermostat"


@callback
def async_suggest_room(hass: HomeAssistant, area_id: str) -> RoomConfig:
    """Return form values for an area."""
    entries = _area_entities(hass, area_id)

    def of_domain(domain: str) -> list[er.RegistryEntry]:
        return [entry for entry in entries if entry.domain == domain]

    def rows(found: list[er.RegistryEntry]) -> list[DraftItem]:
        return [{"entity": entry.entity_id} for entry in found]

    def measuring(device_class: SensorDeviceClass) -> str | None:
        sensors = of_domain("sensor")
        found = (s for s in sensors if _device_class(hass, s) == device_class)
        return entry.entity_id if (entry := next(found, None)) else None

    suggestions: RoomConfig = {
        "scenes": rows(of_domain("scene")),
        "covers": rows(of_domain("cover")),
    }
    lights = _without_segments(of_domain("light"))
    lamps = _without_heaters(hass, of_domain("switch"))
    if found := rows([*lights, *lamps]):
        suggestions["lighting"] = [{"lights": found}]

    heating: DraftHeating = {}
    if climate := _thermostat(hass, entries):
        heating["climate"] = climate
    # The sensors chosen for the area are used anyway. Only guess without them.
    area = ar.async_get(hass).async_get_area(area_id)
    if not (area and area.temperature_entity_id) and (
        temperature := measuring(SensorDeviceClass.TEMPERATURE)
    ):
        heating["temperature"] = temperature
    if not (area and area.humidity_entity_id) and (
        humidity := measuring(SensorDeviceClass.HUMIDITY)
    ):
        heating["humidity"] = humidity
    if heating:
        suggestions["heating"] = [heating]
    return suggestions


def _thermostat(hass: HomeAssistant, entries: list[er.RegistryEntry]) -> str | None:
    """Return the thermostat of an area.

    A Versatile Thermostat takes the place of the one it controls, so it comes first.
    Often only the latter is assigned to the area.
    """
    climates = [entry for entry in entries if entry.domain == "climate"]
    for entry in climates:
        if _is_versatile(entry):
            return entry.entity_id
    in_area = {entry.entity_id for entry in entries}
    for entry in _versatile_thermostats(hass):
        if in_area.intersection(_controlled_by(hass, entry.entity_id)):
            return entry.entity_id
    return climates[0].entity_id if climates else None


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


def _area_entities(hass: HomeAssistant, area_id: str) -> list[er.RegistryEntry]:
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
            if not entry.disabled and not entry.hidden and entry.entity_category is None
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


def _device_class(hass: HomeAssistant, entry: er.RegistryEntry) -> str | None:
    if device_class := entry.device_class or entry.original_device_class:
        return device_class
    state = hass.states.get(entry.entity_id)
    return state.attributes.get(ATTR_DEVICE_CLASS) if state else None
