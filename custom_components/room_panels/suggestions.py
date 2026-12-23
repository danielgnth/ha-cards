"""Guesses what belongs on a room's panel from its area."""

from collections import defaultdict
from typing import Any

from homeassistant.components.sensor import SensorDeviceClass
from homeassistant.const import ATTR_DEVICE_CLASS
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import (
    area_registry as ar,
    device_registry as dr,
    entity_registry as er,
)

from .const import (
    CONF_CLIMATE,
    CONF_COVERS,
    CONF_ENTITY,
    CONF_HUMIDITY,
    CONF_LIGHTS,
    CONF_SCENES,
    CONF_TEMPERATURE,
)


@callback
def async_suggest_room(hass: HomeAssistant, area_id: str) -> dict[str, Any]:
    """Return form values for an area."""
    entries = _area_entities(hass, area_id)

    def of_domain(domain: str) -> list[er.RegistryEntry]:
        return [entry for entry in entries if entry.domain == domain]

    def rows(found: list[er.RegistryEntry]) -> list[dict[str, str]]:
        return [{CONF_ENTITY: entry.entity_id} for entry in found]

    suggestions: dict[str, Any] = {
        CONF_SCENES: rows(of_domain("scene")),
        CONF_LIGHTS: rows(_without_segments(of_domain("light"))),
        CONF_COVERS: rows(of_domain("cover")),
    }
    if climates := of_domain("climate"):
        suggestions[CONF_CLIMATE] = climates[0].entity_id

    # The sensors chosen for the area are used anyway. Only guess without them.
    area = ar.async_get(hass).async_get_area(area_id)
    for key, chosen, device_class in (
        (
            CONF_TEMPERATURE,
            area and area.temperature_entity_id,
            SensorDeviceClass.TEMPERATURE,
        ),
        (CONF_HUMIDITY, area and area.humidity_entity_id, SensorDeviceClass.HUMIDITY),
    ):
        if chosen:
            continue
        for entry in of_domain("sensor"):
            if _device_class(hass, entry) == device_class:
                suggestions[key] = entry.entity_id
                break
    return suggestions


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
