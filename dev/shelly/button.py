"""Buttons that would turn the screen on and off."""

from homeassistant.components.button import ButtonEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .device import DEVICE


class ScreenButton(ButtonEntity):
    """Remembers when it was pressed, as every button does."""

    _attr_has_entity_name = True
    _attr_device_info = DEVICE

    def __init__(self, key: str, name: str) -> None:
        """Name it as the real one."""
        self._attr_unique_id = f"wall-{key}"
        self._attr_name = name

    async def async_press(self) -> None:
        """Do nothing."""


async def async_setup_entry(
    _hass: HomeAssistant,
    _entry: ConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Add both."""
    async_add_entities(
        [
            ScreenButton("turn_on_screen", "Turn on the screen"),
            ScreenButton("turn_off_screen", "Turn off the screen"),
        ]
    )
