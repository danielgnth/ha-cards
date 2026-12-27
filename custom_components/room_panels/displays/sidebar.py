"""One dashboard per room in the Home Assistant sidebar."""

from dataclasses import dataclass
from functools import partial
import logging

from custom_components.room_panels.assets import Assets
from custom_components.room_panels.const import (
    AREAS_ELEMENT,
    AREAS_URL_PATH,
    EDITOR_ELEMENT,
    EDITOR_URL_PATH,
    PANEL_ELEMENT,
    SIDEBAR_URL_PREFIX,
)
from custom_components.room_panels.rooms.models import RoomConfig
from homeassistant.components import frontend, panel_custom
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

_LOGGER = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class _Page:
    """A page in the sidebar for administrators."""

    path: str
    element: str
    title: str
    icon: str
    module: str


async def async_add_pages(
    hass: HomeAssistant, entry: ConfigEntry, assets: Assets
) -> None:
    """Add the pages on which administrators set up areas and rooms."""
    for page in (
        _Page(
            AREAS_URL_PATH,
            AREAS_ELEMENT,
            "Better Areas",
            "mdi:floor-plan",
            assets.areas_module,
        ),
        _Page(
            EDITOR_URL_PATH,
            EDITOR_ELEMENT,
            "Room Panels",
            "mdi:tablet-dashboard",
            assets.editor_module,
        ),
    ):
        await panel_custom.async_register_panel(
            hass,
            frontend_url_path=page.path,
            webcomponent_name=page.element,
            sidebar_title=page.title,
            sidebar_icon=page.icon,
            module_url=page.module,
            require_admin=True,
        )
        entry.async_on_unload(
            partial(frontend.async_remove_panel, hass, page.path, warn_if_unknown=False)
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
