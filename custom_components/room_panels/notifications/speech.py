"""Speaks notifications, on the display itself or on another player."""

import logging

from custom_components.room_panels.rooms.models import RoomConfig
from homeassistant.const import ATTR_ENTITY_ID
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError

_LOGGER = logging.getLogger(__name__)


@callback
def async_speak(hass: HomeAssistant, room: RoomConfig, message: str) -> str | None:
    """Speak on the player of a room.

    Without one, return the address of the audio. The page on the display plays it,
    because Home Assistant cannot play anything on the speaker of a Shelly display.
    """
    if "tts" not in hass.config.components:
        _LOGGER.warning("Cannot speak without a text-to-speech integration")
        return None
    # Not installed everywhere, and only needed for this.
    from homeassistant.components import tts  # noqa: PLC0415

    engine = tts.async_resolve_engine(hass, room.tts_engine)
    if engine is None:
        _LOGGER.warning("Cannot speak, there is no such engine: %s", room.tts_engine)
        return None
    if room.media_player:
        hass.async_create_task(
            hass.services.async_call(
                "tts",
                "speak",
                {
                    ATTR_ENTITY_ID: engine,
                    "media_player_entity_id": room.media_player,
                    "message": message,
                },
            ),
            "room_panels speech",
        )
        return None
    try:
        stream = tts.async_create_stream(hass, engine)
    except HomeAssistantError as err:
        _LOGGER.warning("Cannot speak: %s", err)
        return None
    stream.async_set_message(message)
    return stream.url
