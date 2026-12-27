"""The rooms that are currently set up."""

from collections.abc import Iterable, Mapping
from typing import Any

from custom_components.room_panels.areas.manager import DATA_AREAS
from custom_components.room_panels.assets import Assets
from custom_components.room_panels.const import DOMAIN, SIGNAL_ROOMS_CHANGED
from homeassistant.core import Event, HomeAssistant, callback
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.util.hass_dict import HassKey

from .bindings import Bindings, condition_entity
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
        self._pending = False
        self._conditions: list[str | None] = []
        """What decides about each section. It can appear later than the section."""
        self._stored: tuple[RoomConfig, ...] = ()
        hass.data[DATA_AREAS].listen(self._refresh)
        hass.bus.async_listen(er.EVENT_ENTITY_REGISTRY_UPDATED, self._registry_changed)
        hass.bus.async_listen(dr.EVENT_DEVICE_REGISTRY_UPDATED, self._registry_changed)

    @callback
    def _registry_changed(self, event: Event[Any]) -> None:
        entity = event.data.get("entity_id", "")
        if not self._pending and (
            not entity
            or entity.startswith(("scene.", "camera.", "binary_sensor.", "sensor."))
        ):
            self._pending = True
            self._hass.loop.call_soon(self._refresh)

    @callback
    def _refresh(self) -> None:
        self._pending = False
        before = self._rooms, self._conditions
        self._bind()
        if (self._rooms, self._conditions) != before:
            async_dispatcher_send(self._hass, SIGNAL_ROOMS_CHANGED)

    @callback
    def _bind(self) -> None:
        if not self._stored:
            return
        bindings = Bindings(self._hass)
        self._rooms = {r.slug: bindings.bind(r) for r in self._stored}
        self._conditions = [
            condition_entity(self._hass, section)
            for room in self._rooms.values()
            for section in room.sections
        ]
        self.lights = frozenset(
            i.entity for room in self._rooms.values() for i in room.lights
        )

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
        self._stored = tuple(rooms)
        self.assets = assets
        self._language = language
        self._bind()
        async_dispatcher_send(self._hass, SIGNAL_ROOMS_CHANGED)

    @callback
    def async_unload(self) -> None:
        """Withdraw all rooms and tell open panels."""
        self._stored = ()
        self._rooms = {}
        self.lights = frozenset()
        self.assets = None
        async_dispatcher_send(self._hass, SIGNAL_ROOMS_CHANGED)


DATA_REGISTRY: HassKey[RoomRegistry] = HassKey(DOMAIN)
