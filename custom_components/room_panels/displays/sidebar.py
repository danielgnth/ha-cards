"""The pages in the sidebar of Home Assistant, and a dashboard for each room there."""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime
import logging
from typing import Final

from custom_components.room_panels.assets import Assets
from custom_components.room_panels.const import (
    AREAS_ELEMENT,
    AREAS_URL_PATH,
    DOMAIN,
    EDITOR_ELEMENT,
    EDITOR_URL_PATH,
    PANEL_ELEMENT,
    SIDEBAR_URL_PREFIX,
)
from custom_components.room_panels.rooms.models import RoomConfig
from homeassistant.components import frontend, panel_custom
from homeassistant.core import CALLBACK_TYPE, HassJob, HomeAssistant, callback
from homeassistant.helpers.event import async_call_later
from homeassistant.util.hass_dict import HassKey

_LOGGER = logging.getLogger(__name__)

# Slow machines need a while to set everything up again.
RELOAD_SECONDS: Final = 30


@dataclass(frozen=True, slots=True, kw_only=True)
class _Page:
    path: str
    element: str
    title: str
    icon: str
    module: str
    slug: str | None = None
    """The room of a dashboard. All others are only for administrators."""


class Sidebar:
    """Adds pages, and keeps them while the integration reloads.

    Saving a room does that. If its page was gone for only a moment, Home Assistant
    would leave the editor and show its first dashboard.
    """

    def __init__(self, hass: HomeAssistant) -> None:
        """Initialize without any pages."""
        self._hass = hass
        self._pages: dict[str, _Page] = {}
        self._cancel_removal: CALLBACK_TYPE | None = None

    async def async_show(self, rooms: Iterable[RoomConfig], assets: Assets) -> None:
        """Show these pages. Those that stay the same are left alone."""
        self._keep()
        pages = {page.path: page for page in _pages(rooms, assets)}
        for path in self._pages.keys() - pages.keys():
            self._remove(path)
        for path, page in pages.items():
            if self._pages.get(path) == page:
                continue
            self._remove(path)
            if frontend.async_panel_exists(self._hass, path):
                # The wall page still works, so this is no reason to fail.
                _LOGGER.warning(
                    "Cannot add a page for %s, because /%s is in use", page.title, path
                )
                continue
            # Does not wait for anything, so nobody sees that it was gone.
            await panel_custom.async_register_panel(
                self._hass,
                frontend_url_path=path,
                webcomponent_name=page.element,
                sidebar_title=page.title,
                sidebar_icon=page.icon,
                module_url=page.module,
                config={"slug": page.slug} if page.slug else None,
                require_admin=page.slug is None,
            )
            self._pages[path] = page

    @callback
    def async_unload(self) -> None:
        """Remove all pages, unless they are shown again soon."""
        self._keep()

        @callback
        def remove(_now: datetime) -> None:
            self._cancel_removal = None
            self.async_clear()

        self._cancel_removal = async_call_later(
            self._hass, RELOAD_SECONDS, HassJob(remove, cancel_on_shutdown=True)
        )

    @callback
    def async_clear(self) -> None:
        """Remove all pages now."""
        self._keep()
        for path in list(self._pages):
            self._remove(path)

    def _keep(self) -> None:
        if self._cancel_removal:
            self._cancel_removal()
            self._cancel_removal = None

    def _remove(self, path: str) -> None:
        if self._pages.pop(path, None):
            frontend.async_remove_panel(self._hass, path, warn_if_unknown=False)


def _pages(rooms: Iterable[RoomConfig], assets: Assets) -> list[_Page]:
    return [
        _Page(
            path=AREAS_URL_PATH,
            element=AREAS_ELEMENT,
            title="Better Areas",
            icon="mdi:floor-plan",
            module=assets.areas_module,
        ),
        _Page(
            path=EDITOR_URL_PATH,
            element=EDITOR_ELEMENT,
            title="Room Panels",
            icon="mdi:tablet-dashboard",
            module=assets.editor_module,
        ),
        *(
            _Page(
                path=f"{SIDEBAR_URL_PREFIX}{room.slug.replace('_', '-')}",
                element=PANEL_ELEMENT,
                title=room.name,
                icon=room.icon,
                module=assets.lovelace_module,
                slug=room.slug,
            )
            for room in rooms
            if room.show_in_sidebar
        ),
    ]


DATA_SIDEBAR: HassKey[Sidebar] = HassKey(f"{DOMAIN}_sidebar")
