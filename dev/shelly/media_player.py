"""The speaker of the display."""

from homeassistant.components.media_player import (
    MediaPlayerEntity,
    MediaPlayerEntityFeature,
    MediaPlayerState,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .device import DEVICE


class Speaker(MediaPlayerEntity):
    """Only has a volume."""

    _attr_has_entity_name = True
    _attr_name = None
    _attr_device_info = DEVICE
    _attr_unique_id = "wall-media"
    _attr_state = MediaPlayerState.IDLE
    _attr_volume_level = 0.3
    _attr_supported_features = MediaPlayerEntityFeature.VOLUME_SET

    async def async_set_volume_level(self, volume: float) -> None:
        """Remember it."""
        self._attr_volume_level = volume
        self.async_write_ha_state()


async def async_setup_entry(
    _hass: HomeAssistant,
    _entry: ConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Add it."""
    async_add_entities([Speaker()])
