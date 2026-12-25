"""The rooms that are currently set up."""

from collections.abc import Iterable, Mapping

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.util.hass_dict import HassKey

from .assets import Assets
from .const import DOMAIN, SIGNAL_ROOMS_CHANGED
from .drafts import Language
from .icons import IconLibrary
from .models import RoomConfig, language_or
from .protocol import HouseActionKey


class RoomRegistry:
    """Facade the web-facing modules use instead of config entries.

    Lives as long as Home Assistant runs, so open panels survive a reload of the
    config entry and pick up its new rooms.
    """

    def __init__(self, hass: HomeAssistant) -> None:
        """Initialize an empty registry."""
        self._hass = hass
        self._rooms: dict[str, RoomConfig] = {}
        self.lights: frozenset[str] = frozenset()
        """Of all rooms."""
        self.assets: Assets | None = None
        self._language: Language = "system"
        self.icons = IconLibrary(hass)

    @property
    def rooms(self) -> Mapping[str, RoomConfig]:
        """Return the rooms by slug."""
        return self._rooms

    @property
    def language(self) -> str:
        """Return the language of displays that are not logged in yet."""
        return language_or(self._language, self._hass.config.language)

    def house_targets(self, action: HouseActionKey) -> list[str]:
        """Return what an action for the whole house commands, from all rooms."""
        if action == "lights_off":
            return sorted(self.lights)
        return sorted(
            {cover for room in self._rooms.values() for cover in room.cover_targets}
        )

    def linked_from(self, room: RoomConfig) -> list[RoomConfig]:
        """Return the rooms behind the tabs. Default tabs may name the room itself."""
        return [
            self._rooms[slug]
            for slug in room.links
            if slug in self._rooms and slug != room.slug
        ]

    @callback
    def async_load(
        self, rooms: Iterable[RoomConfig], assets: Assets, language: Language
    ) -> None:
        """Publish rooms and tell open panels."""
        self._rooms = {room.slug: room for room in rooms}
        self.lights = frozenset(
            light.entity for room in self._rooms.values() for light in room.lights
        )
        self.assets = assets
        self._language = language
        async_dispatcher_send(self._hass, SIGNAL_ROOMS_CHANGED)

    @callback
    def async_unload(self) -> None:
        """Withdraw all rooms and tell open panels."""
        self._rooms = {}
        self.lights = frozenset()
        self.assets = None
        async_dispatcher_send(self._hass, SIGNAL_ROOMS_CHANGED)


DATA_REGISTRY: HassKey[RoomRegistry] = HassKey(DOMAIN)
