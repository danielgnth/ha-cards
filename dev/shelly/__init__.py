"""Stands in for the Shelly integration, with a wall display that is not there.

`scripts/dev_home.py` puts it where Home Assistant prefers it over its own. It only has
what Room Panels looks for.
"""

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant

PLATFORMS = (Platform.BUTTON, Platform.MEDIA_PLAYER)


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up the display."""
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True
