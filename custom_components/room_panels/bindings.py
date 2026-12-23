"""Uses what Home Assistant already knows about the area of a room."""

from dataclasses import replace

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import area_registry as ar

from .models import RoomConfig


@callback
def async_bind_area(hass: HomeAssistant, room: RoomConfig) -> RoomConfig:
    """Fill in the sensors chosen for the area, unless the room has its own.

    Not stored with the room, so it follows changes to the area.
    """
    area = ar.async_get(hass).async_get_area(room.area) if room.area else None
    if area is None:
        return room
    return replace(
        room,
        temperature=room.temperature or area.temperature_entity_id,
        humidity=room.humidity or area.humidity_entity_id,
    )
