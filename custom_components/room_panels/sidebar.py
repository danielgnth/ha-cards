"""One dashboard per room in the Home Assistant sidebar."""

import logging

from homeassistant.components import frontend, panel_custom
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .assets import Assets
from .const import (
    EDITOR_ELEMENT,
    EDITOR_URL_PATH,
    PANEL_ELEMENT,
    SIDEBAR_URL_PREFIX,
)
from .models import RoomConfig

_LOGGER = logging.getLogger(__name__)


async def async_add_editor(
    hass: HomeAssistant, entry: ConfigEntry, assets: Assets
) -> None:
    """Add the page on which administrators set up rooms."""
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=EDITOR_URL_PATH,
        webcomponent_name=EDITOR_ELEMENT,
        sidebar_title="Room Panels",
        sidebar_icon="mdi:tablet-dashboard",
        module_url=assets.editor_module,
        require_admin=True,
    )
    entry.async_on_unload(
        lambda: frontend.async_remove_panel(
            hass, EDITOR_URL_PATH, warn_if_unknown=False
        )
    )


async def async_add_dashboard(
    hass: HomeAssistant, entry: ConfigEntry, room: RoomConfig, assets: Assets
) -> None:
    """Add the dashboard of a room, until the entry is unloaded."""
    path = f"{SIDEBAR_URL_PREFIX}{room.slug.replace('_', '-')}"
    if frontend.async_panel_exists(hass, path):
        # The wall page still works, so this is no reason to fail.
        _LOGGER.warning(
            "Cannot add a dashboard for %s, because /%s is in use", room.name, path
        )
        return
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=path,
        webcomponent_name=PANEL_ELEMENT,
        sidebar_title=room.name,
        sidebar_icon=room.icon,
        module_url=assets.lovelace_module,
        config={"slug": room.slug},
    )
    entry.async_on_unload(
        lambda: frontend.async_remove_panel(hass, path, warn_if_unknown=False)
    )
