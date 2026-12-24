"""Stores rooms in the config entry. Changing one reloads the integration."""

from collections.abc import Mapping
from enum import StrEnum
from typing import Any

import probatio

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import config_validation as cv
from homeassistant.util import slugify

from .const import (
    CONF_AREA,
    CONF_CLIMATE,
    CONF_CLIMATE_PRESETS,
    CONF_CLOCK,
    CONF_COLOR,
    CONF_COVER_TARGETS,
    CONF_COVERS,
    CONF_ENTITY,
    CONF_HUMIDITY,
    CONF_ICON,
    CONF_LAYOUT,
    CONF_LIGHTS,
    CONF_LINKS,
    CONF_NAME,
    CONF_ROOMS,
    CONF_SCENES,
    CONF_SHOW_IN_SIDEBAR,
    CONF_TEMPERATURE,
    SECTIONS,
)
from .models import RoomConfig

_COLOR = probatio.All([cv.byte], probatio.Length(min=3, max=3))
_ITEMS = [
    {
        probatio.Required(CONF_ENTITY): cv.entity_id,
        probatio.Optional(CONF_NAME): cv.string,
        probatio.Optional(CONF_ICON): cv.icon,
        probatio.Optional(CONF_COLOR): _COLOR,
    }
]

_LAYOUT = {
    probatio.Optional("left", default=list): [probatio.In(SECTIONS)],
    probatio.Optional("right", default=list): [probatio.In(SECTIONS)],
}

_CONFIG_SCHEMA = probatio.Schema(
    {
        probatio.Optional(CONF_AREA): cv.string,
        probatio.Optional(CONF_ICON): cv.icon,
        probatio.Optional(CONF_SHOW_IN_SIDEBAR, default=True): cv.boolean,
        probatio.Optional(CONF_CLOCK): cv.boolean,
        probatio.Optional(CONF_LAYOUT): _LAYOUT,
        probatio.Optional(CONF_SCENES): _ITEMS,
        probatio.Optional(CONF_LIGHTS): _ITEMS,
        probatio.Optional(CONF_COVERS): _ITEMS,
        probatio.Optional(CONF_COVER_TARGETS): [cv.entity_id],
        probatio.Optional(CONF_CLIMATE): cv.entity_id,
        probatio.Optional(CONF_CLIMATE_PRESETS): [cv.string],
        probatio.Optional(CONF_TEMPERATURE): cv.entity_id,
        probatio.Optional(CONF_HUMIDITY): cv.entity_id,
        probatio.Optional(CONF_LINKS): [cv.string],
    }
)


class RoomError(StrEnum):
    """Why a room cannot be saved. The editor has a text for each."""

    INVALID = "invalid"
    NAME_MISSING = "name_missing"
    NAME_TAKEN = "name_taken"
    ROOM_MISSING = "room_missing"


class InvalidRoomError(Exception):
    """The room cannot be saved."""

    def __init__(self, reason: RoomError) -> None:
        """Initialize the error."""
        super().__init__(reason)
        self.reason = reason


def _without_empty(value: Any) -> Any:
    """Drop cleared fields, which forms send as empty values."""
    if isinstance(value, Mapping):
        cleaned = {key: _without_empty(item) for key, item in value.items()}
        return {
            key: item for key, item in cleaned.items() if item not in (None, "", [])
        }
    if isinstance(value, list):
        return [_without_empty(item) for item in value]
    return value


def clean_config(config: Mapping[str, Any]) -> dict[str, Any]:
    """Return a valid configuration, or raise InvalidRoomError."""
    try:
        cleaned: dict[str, Any] = _CONFIG_SCHEMA(_without_empty(config))
    except probatio.Invalid as err:
        raise InvalidRoomError(RoomError.INVALID) from err
    return cleaned


def stored_rooms(entry: ConfigEntry) -> dict[str, dict[str, Any]]:
    """Return the configuration of all rooms by slug, including their names."""
    return dict(entry.data.get(CONF_ROOMS, {}))


def load_rooms(entry: ConfigEntry) -> list[RoomConfig]:
    """Return all rooms."""
    return [
        RoomConfig.from_config(slug, room[CONF_NAME], room)
        for slug, room in stored_rooms(entry).items()
    ]


@callback
def async_save_room(
    hass: HomeAssistant,
    entry: ConfigEntry,
    slug: str | None,
    name: str,
    config: Mapping[str, Any],
) -> str:
    """Add a room, or change the one with this slug. Returns the slug.

    The slug is part of the address on displays, so renaming does not change it.
    """
    rooms = stored_rooms(entry)
    name = name.strip()
    if not name:
        raise InvalidRoomError(RoomError.NAME_MISSING)
    if slug is None:
        slug = slugify(name)
        if slug in rooms:
            raise InvalidRoomError(RoomError.NAME_TAKEN)
    elif slug not in rooms:
        raise InvalidRoomError(RoomError.ROOM_MISSING)
    rooms[slug] = {CONF_NAME: name, **clean_config(config)}
    _async_store(hass, entry, rooms)
    return slug


@callback
def async_delete_room(hass: HomeAssistant, entry: ConfigEntry, slug: str) -> None:
    """Remove a room, also from the tabs of other rooms."""
    rooms = {
        other: {
            **room,
            CONF_LINKS: [link for link in room.get(CONF_LINKS, ()) if link != slug],
        }
        for other, room in stored_rooms(entry).items()
        if other != slug
    }
    _async_store(hass, entry, rooms)


@callback
def _async_store(
    hass: HomeAssistant, entry: ConfigEntry, rooms: dict[str, dict[str, Any]]
) -> None:
    hass.config_entries.async_update_entry(
        entry, data={**entry.data, CONF_ROOMS: rooms}
    )


@callback
def async_migrate_subentries(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Take over rooms from before the editor, when each was a subentry."""
    # Fields that no longer exist would make the editor refuse the room.
    known = {str(field) for field in _CONFIG_SCHEMA.schema}
    rooms = {
        subentry.unique_id: {
            CONF_NAME: subentry.title,
            **{key: value for key, value in subentry.data.items() if key in known},
        }
        for subentry in entry.subentries.values()
        if subentry.unique_id
    }
    hass.config_entries.async_update_entry(entry, data={CONF_ROOMS: rooms}, version=2)
    for subentry_id in list(entry.subentries):
        hass.config_entries.async_remove_subentry(entry, subentry_id)
