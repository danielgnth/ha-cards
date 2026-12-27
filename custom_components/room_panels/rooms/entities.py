"""Finds out what belongs to an entity."""

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import (
    area_registry as ar,
    device_registry as dr,
    entity_registry as er,
)


@callback
def async_area_of(hass: HomeAssistant, entity_id: str) -> ar.AreaEntry | None:
    """Return the area of an entity, or else of its device."""
    entry = er.async_get(hass).async_get(entity_id)
    if entry is None:
        return None
    area_id = entry.area_id
    if area_id is None and entry.device_id:
        device = dr.async_get(hass).async_get(entry.device_id)
        area_id = device.area_id if device else None
    return ar.async_get(hass).async_get_area(area_id) if area_id else None


@callback
def async_camera_beside(hass: HomeAssistant, entity_id: str) -> str | None:
    """Return the camera of the same device, as doorbells have one."""
    registry = er.async_get(hass)
    entry = registry.async_get(entity_id)
    if entry is None or entry.device_id is None:
        return None
    return next(
        (
            other.entity_id
            for other in er.async_entries_for_device(registry, entry.device_id)
            if other.domain == "camera"
        ),
        None,
    )
