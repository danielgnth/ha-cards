"""Uses what Home Assistant already knows about the area of a room."""

from dataclasses import replace

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import area_registry as ar

from .models import RoomConfig, RoomHeating


@callback
def async_bind_area(hass: HomeAssistant, room: RoomConfig) -> RoomConfig:
    """Fill in the sensors chosen for the area, unless the room has its own.

    They belong to its first heating section, others may measure something else.
    Not stored with the room, so it follows changes to the area.
    """
    area = ar.async_get(hass).async_get_area(room.area) if room.area else None
    if area is None:
        return room
    first, *others = room.heating or (RoomHeating(),)
    bound = replace(
        first,
        temperature=first.temperature or area.temperature_entity_id,
        humidity=first.humidity or area.humidity_entity_id,
    )
    return replace(room, heating=(bound, *others))
