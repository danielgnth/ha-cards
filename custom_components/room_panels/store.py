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
    ACTION_DOMAINS,
    CONF_ACTIONS,
    CONF_ANNOUNCE,
    CONF_AREA,
    CONF_BATTERY_BELOW,
    CONF_BUTTON_SIZE,
    CONF_CAMERA,
    CONF_CAMERAS,
    CONF_CLIMATE,
    CONF_CLIMATE_PRESETS,
    CONF_CLIMATE_TARGET,
    CONF_CLOCK,
    CONF_COLOR,
    CONF_COVER_ACTIONS,
    CONF_COVER_TARGETS,
    CONF_COVERS,
    CONF_COVERS_COLLAPSED,
    CONF_DEFAULTS,
    CONF_DOORBELLS,
    CONF_ENTITY,
    CONF_HEATING,
    CONF_HOUSE_ACTIONS,
    CONF_HUMIDITY,
    CONF_ICON,
    CONF_IGNORED,
    CONF_IS_PAGE,
    CONF_LANGUAGE,
    CONF_LAYOUT,
    CONF_LIGHTING,
    CONF_LIGHTS,
    CONF_LIGHTS_BUTTONS,
    CONF_LIGHTS_COLLAPSED,
    CONF_LINKS,
    CONF_MEDIA_PLAYER,
    CONF_NAME,
    CONF_OPENINGS_AFTER,
    CONF_OPENINGS_IGNORED,
    CONF_POPUP_SPACING,
    CONF_ROOMS,
    CONF_SCENES,
    CONF_SECTION_SPACING,
    CONF_SHOW_IN_SIDEBAR,
    CONF_STATUS,
    CONF_STATUS_IGNORED,
    CONF_TAB_NAME,
    CONF_TAB_NAMES,
    CONF_TAB_SIZE,
    CONF_TEMPERATURE,
    CONF_TOP_SPACING,
    CONF_TTS_ENGINE,
    COVER_ACTION_DOMAINS,
    DEFAULT_BUTTON_SIZE,
    DEFAULT_POPUP_SPACING,
    DEFAULT_SECTION_SPACING,
    DEFAULT_TAB_SIZE,
    DEFAULT_TOP_SPACING,
    DOORBELL_DOMAINS,
    HOUSE_ACTIONS,
    LANGUAGE_SYSTEM,
    LANGUAGES,
    MAX_SIZE,
    MAX_SPACING,
    MIN_SIZE,
    SECTIONS,
    STATUS_CHECKS,
)
from .models import RoomConfig

_COLOR = probatio.All([cv.byte], probatio.Length(min=3, max=3))


def _items(*domains: str) -> list[Any]:
    """Return the schema of a list of entities, of any domain unless some are given."""
    return [
        {
            probatio.Required(CONF_ENTITY): (
                cv.entity_domain(list(domains)) if domains else cv.entity_id
            ),
            probatio.Optional(CONF_NAME): cv.string,
            probatio.Optional(CONF_ICON): cv.icon,
            probatio.Optional(CONF_COLOR): _COLOR,
        }
    ]


_ITEMS = _items()

_DOORBELL = {
    probatio.Required(CONF_ENTITY): cv.entity_domain(list(DOORBELL_DOMAINS)),
    probatio.Optional(CONF_NAME): cv.string,
    probatio.Optional(CONF_ICON): cv.icon,
    probatio.Optional(CONF_CAMERA): cv.entity_domain("camera"),
}

_LIGHTING = {
    probatio.Optional(CONF_NAME): cv.string,
    probatio.Optional(CONF_LIGHTS): _ITEMS,
    probatio.Optional(CONF_LIGHTS_BUTTONS): cv.boolean,
    probatio.Optional(CONF_LIGHTS_COLLAPSED): cv.boolean,
}

_HEATING = {
    probatio.Optional(CONF_NAME): cv.string,
    probatio.Optional(CONF_CLIMATE): cv.entity_id,
    probatio.Optional(CONF_CLIMATE_TARGET): cv.boolean,
    probatio.Optional(CONF_TEMPERATURE): cv.entity_id,
    probatio.Optional(CONF_HUMIDITY): cv.entity_id,
}

_LAYOUT = {
    probatio.Optional("left", default=list): [probatio.In(SECTIONS)],
    probatio.Optional("right", default=list): [probatio.In(SECTIONS)],
}

_SPACING = probatio.All(probatio.Coerce(int), probatio.Range(min=0, max=MAX_SPACING))
_SIZE = probatio.All(probatio.Coerce(int), probatio.Range(min=MIN_SIZE, max=MAX_SIZE))

# What can be set for all rooms. A room without one of these follows the default.
_SHARED: dict[Any, Any] = {
    probatio.Optional(CONF_LANGUAGE): probatio.In(LANGUAGES),
    probatio.Optional(CONF_CLOCK): cv.boolean,
    probatio.Optional(CONF_LAYOUT): _LAYOUT,
    probatio.Optional(CONF_SECTION_SPACING): _SPACING,
    probatio.Optional(CONF_TOP_SPACING): _SPACING,
    probatio.Optional(CONF_POPUP_SPACING): _SPACING,
    probatio.Optional(CONF_BUTTON_SIZE): _SIZE,
    probatio.Optional(CONF_TAB_SIZE): _SIZE,
    probatio.Optional(CONF_CLIMATE_PRESETS): [cv.string],
    probatio.Optional(CONF_LINKS): [cv.string],
    probatio.Optional(CONF_TAB_NAMES): cv.boolean,
    probatio.Optional(CONF_OPENINGS_AFTER): probatio.All(
        probatio.Coerce(int), probatio.Range(min=0, max=24 * 60)
    ),
    probatio.Optional(CONF_OPENINGS_IGNORED): [cv.entity_id],
    probatio.Optional(CONF_DOORBELLS): [_DOORBELL],
    probatio.Optional(CONF_ANNOUNCE): cv.boolean,
    probatio.Optional(CONF_TTS_ENGINE): cv.entity_domain("tts"),
}

_DEFAULTS_SCHEMA = probatio.Schema(_SHARED)

_CONFIG_SCHEMA = probatio.Schema(
    {
        **_SHARED,
        # Only for the editor: a page has no area.
        probatio.Optional(CONF_IS_PAGE): cv.boolean,
        probatio.Optional(CONF_AREA): cv.string,
        probatio.Optional(CONF_TAB_NAME): cv.string,
        probatio.Optional(CONF_ICON): cv.icon,
        probatio.Optional(CONF_SHOW_IN_SIDEBAR, default=True): cv.boolean,
        probatio.Optional(CONF_SCENES): _ITEMS,
        probatio.Optional(CONF_LIGHTING): [_LIGHTING],
        probatio.Optional(CONF_COVERS): _ITEMS,
        # Removed by someone, so filling in the area does not bring them back.
        probatio.Optional(CONF_IGNORED): [cv.entity_id],
        probatio.Optional(CONF_COVER_TARGETS): [cv.entity_id],
        probatio.Optional(CONF_COVER_ACTIONS): _items(*COVER_ACTION_DOMAINS),
        probatio.Optional(CONF_COVERS_COLLAPSED): cv.boolean,
        probatio.Optional(CONF_HEATING): [_HEATING],
        probatio.Optional(CONF_ACTIONS): _items(*ACTION_DOMAINS),
        probatio.Optional(CONF_HOUSE_ACTIONS): [probatio.In(HOUSE_ACTIONS)],
        probatio.Optional(CONF_STATUS): [probatio.In(STATUS_CHECKS)],
        probatio.Optional(CONF_BATTERY_BELOW): probatio.All(
            probatio.Coerce(int), probatio.Range(min=1, max=100)
        ),
        probatio.Optional(CONF_STATUS_IGNORED): [cv.entity_id],
        probatio.Optional(CONF_CAMERAS): _items("camera"),
        probatio.Optional(CONF_MEDIA_PLAYER): cv.entity_domain("media_player"),
    }
)

# Here an empty list differs from following the default, such as no tabs.
_MAY_BE_EMPTY = (
    CONF_CLIMATE_PRESETS,
    CONF_DOORBELLS,
    CONF_LINKS,
    CONF_OPENINGS_IGNORED,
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


def _clean(schema: probatio.Schema, config: Mapping[str, Any]) -> dict[str, Any]:
    empty: dict[str, Any] = {key: [] for key in _MAY_BE_EMPTY if config.get(key) == []}
    try:
        cleaned: dict[str, Any] = schema({**_without_empty(config), **empty})
    except probatio.Invalid as err:
        raise InvalidRoomError(RoomError.INVALID) from err
    return cleaned


def clean_config(config: Mapping[str, Any]) -> dict[str, Any]:
    """Return the valid configuration of a room, or raise InvalidRoomError."""
    return _clean(_CONFIG_SCHEMA, config)


def clean_defaults(defaults: Mapping[str, Any]) -> dict[str, Any]:
    """Return valid settings for all rooms, or raise InvalidRoomError."""
    return _clean(_DEFAULTS_SCHEMA, defaults)


def stored_defaults(entry: ConfigEntry) -> dict[str, Any]:
    """Return the settings for all rooms. The layout and the voice can be missing."""
    return {
        CONF_LANGUAGE: LANGUAGE_SYSTEM,
        CONF_CLOCK: False,
        CONF_SECTION_SPACING: DEFAULT_SECTION_SPACING,
        CONF_TOP_SPACING: DEFAULT_TOP_SPACING,
        CONF_POPUP_SPACING: DEFAULT_POPUP_SPACING,
        CONF_BUTTON_SIZE: DEFAULT_BUTTON_SIZE,
        CONF_TAB_SIZE: DEFAULT_TAB_SIZE,
        CONF_CLIMATE_PRESETS: [],
        CONF_LINKS: [],
        CONF_TAB_NAMES: True,
        CONF_OPENINGS_AFTER: 0,
        CONF_OPENINGS_IGNORED: [],
        CONF_DOORBELLS: [],
        CONF_ANNOUNCE: False,
        **entry.data.get(CONF_DEFAULTS, {}),
    }


def default_language(entry: ConfigEntry) -> str | None:
    """Return the language for all rooms, unless it is the one of the system."""
    language: str = stored_defaults(entry)[CONF_LANGUAGE]
    return None if language == LANGUAGE_SYSTEM else language


def stored_rooms(entry: ConfigEntry) -> dict[str, dict[str, Any]]:
    """Return the configuration of all rooms by slug, including their names."""
    return dict(entry.data.get(CONF_ROOMS, {}))


def load_rooms(entry: ConfigEntry) -> list[RoomConfig]:
    """Return all rooms, with the defaults for what they do not set themselves."""
    defaults = stored_defaults(entry)
    return [
        RoomConfig.from_config(slug, room[CONF_NAME], {**defaults, **room})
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
    _async_store(hass, entry, {CONF_ROOMS: rooms})
    return slug


@callback
def async_delete_room(hass: HomeAssistant, entry: ConfigEntry, slug: str) -> None:
    """Remove a room, also from all tabs."""

    def without_link(config: Mapping[str, Any]) -> dict[str, Any]:
        if CONF_LINKS not in config:
            return dict(config)
        return {**config, CONF_LINKS: [x for x in config[CONF_LINKS] if x != slug]}

    rooms = {
        other: without_link(room)
        for other, room in stored_rooms(entry).items()
        if other != slug
    }
    defaults = without_link(entry.data.get(CONF_DEFAULTS, {}))
    _async_store(hass, entry, {CONF_ROOMS: rooms, CONF_DEFAULTS: defaults})


@callback
def async_save_defaults(
    hass: HomeAssistant, entry: ConfigEntry, defaults: Mapping[str, Any]
) -> None:
    """Change the settings for all rooms."""
    _async_store(hass, entry, {CONF_DEFAULTS: clean_defaults(defaults)})


@callback
def _async_store(
    hass: HomeAssistant, entry: ConfigEntry, changes: dict[str, dict[str, Any]]
) -> None:
    hass.config_entries.async_update_entry(entry, data={**entry.data, **changes})


# Fields of a room from when it could have one section only for lights and heating.
_ONLY_SECTION = {
    CONF_LIGHTING: (CONF_LIGHTS, CONF_LIGHTS_BUTTONS, CONF_LIGHTS_COLLAPSED),
    CONF_HEATING: (
        CONF_CLIMATE,
        CONF_CLIMATE_TARGET,
        CONF_TEMPERATURE,
        CONF_HUMIDITY,
    ),
}


@callback
def async_migrate_sections(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Turn the lights and the heating of each room into their first section."""

    def migrated(room: Mapping[str, Any]) -> dict[str, Any]:
        result = dict(room)
        for sections, fields in _ONLY_SECTION.items():
            section = {key: result.pop(key) for key in fields if key in result}
            if section:
                result[sections] = [section]
        return result

    rooms = {slug: migrated(room) for slug, room in stored_rooms(entry).items()}
    hass.config_entries.async_update_entry(
        entry, data={**entry.data, CONF_ROOMS: rooms}, minor_version=2
    )


@callback
def async_migrate_subentries(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Take over rooms from before the editor, when each was a subentry."""
    # Fields that no longer exist would make the editor refuse the room.
    known = {str(field) for field in _CONFIG_SCHEMA.schema}.union(
        *_ONLY_SECTION.values()
    )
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
