"""Stores rooms in the config entry. Changing one reloads the integration."""

from collections.abc import Collection, Mapping
from dataclasses import fields
from itertools import chain
from typing import Any

import probatio

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import config_validation as cv
from homeassistant.util import slugify

from .const import CONF_DEFAULTS, CONF_ROOMS
from .drafts import (
    ACTION_DOMAINS,
    DOORBELL_DOMAINS,
    LANGUAGES,
    SHARED_GROUPS,
    TRIGGER_DOMAINS,
    RoomConfig as RoomDraftConfig,
    RoomErrorCode,
    SharedConfig,
)
from .models import RoomConfig
from .protocol import (
    HOUSE_ACTIONS,
    LIGHT_SHAPES,
    PLAN_TAPS,
    SECTIONS,
    SHAPE_KINDS,
    STATUS_CHECKS,
)


def _optional(fields: Mapping[str, Any]) -> dict[Any, Any]:
    return {probatio.Optional(name): check for name, check in fields.items()}


def _number(low: int, high: int) -> Any:
    return probatio.All(probatio.Coerce(int), probatio.Range(min=low, max=high))


def _items(*domains: str, **more: Any) -> list[Any]:
    """Return the schema of a list of entities, of any domain unless some are given."""
    entity = cv.entity_domain(list(domains)) if domains else cv.entity_id
    details = {"name": cv.string, "icon": cv.icon, **more}
    return [{probatio.Required("entity"): entity, **_optional(details)}]


def _cells(low: int, high: int) -> Any:
    """Return the check of something on the grid of floor plans, 24 by 19 cells."""
    return probatio.All(probatio.Coerce(float), probatio.Range(min=low, max=high))


def _required(fields: Mapping[str, Any]) -> dict[Any, Any]:
    return {probatio.Required(name): check for name, check in fields.items()}


COLOR = probatio.All([cv.byte], probatio.Length(min=3, max=3))
_ITEMS = _items(color=COLOR)

# What can be set for all rooms. A room without one of these follows that.
SHARED_FIELDS: dict[str, Any] = {
    "language": probatio.In(LANGUAGES),
    "clock": cv.boolean,
    "layout": {
        probatio.Optional("left", default=list): [probatio.In(SECTIONS)],
        probatio.Optional("right", default=list): [probatio.In(SECTIONS)],
    },
    "section_spacing": _number(0, 120),
    "top_spacing": _number(0, 120),
    "popup_spacing": _number(0, 120),
    "button_size": _number(24, 72),
    "tab_size": _number(24, 72),
    "climate_presets": [cv.string],
    "links": [cv.string],
    "tab_names": cv.boolean,
    "openings_after": _number(0, 24 * 60),
    "openings_ignored": [cv.entity_id],
    "doorbells": _items(*DOORBELL_DOMAINS, camera=cv.entity_domain("camera")),
    "announce": cv.boolean,
    "announce_volume": _number(0, 100),
    "tts_engine": cv.entity_domain("tts"),
}

ROOM_FIELDS: dict[str, Any] = {
    **SHARED_FIELDS,
    "is_page": cv.boolean,
    "area": cv.string,
    "tab_name": cv.string,
    "icon": cv.icon,
    "show_in_sidebar": cv.boolean,
    "scenes": _ITEMS,
    "plan": _optional(
        {
            "name": cv.string,
            "tap": probatio.In(PLAN_TAPS),
            "shapes": [
                {
                    **_required(
                        {
                            "x": _cells(0, 24),
                            "y": _cells(0, 19),
                            "width": _cells(1, 24),
                            "height": _cells(1, 19),
                        }
                    ),
                    **_optional(
                        {
                            "kind": probatio.In(SHAPE_KINDS),
                            "name": cv.string,
                            "icon": cv.icon,
                            "action": cv.entity_domain(list(TRIGGER_DOMAINS)),
                        }
                    ),
                }
            ],
            "lights": [
                {
                    probatio.Required("entity"): cv.entity_domain(["light", "switch"]),
                    **_required({"x": _cells(0, 24), "y": _cells(0, 19)}),
                    **_optional(
                        {
                            "name": cv.string,
                            "icon": cv.icon,
                            "shape": probatio.In(LIGHT_SHAPES),
                            "reach": _cells(2, 24),
                            "angle": _number(10, 180),
                            "direction": _number(0, 360),
                        }
                    ),
                }
            ],
        }
    ),
    "lighting": [
        _optional(
            {
                "name": cv.string,
                "lights": _ITEMS,
                "lights_buttons": cv.boolean,
                "lights_collapsed": cv.boolean,
            }
        )
    ],
    "covers": _ITEMS,
    "ignored": [cv.entity_id],
    "cover_targets": [cv.entity_id],
    "cover_actions": _items(*TRIGGER_DOMAINS, color=COLOR),
    "covers_collapsed": cv.boolean,
    "heating": [
        _optional(
            {
                "name": cv.string,
                "climate": cv.entity_id,
                "climate_target": cv.boolean,
                "temperature": cv.entity_id,
                "humidity": cv.entity_id,
            }
        )
    ],
    "actions": _items(*ACTION_DOMAINS, color=COLOR),
    "house_actions": [probatio.In(HOUSE_ACTIONS)],
    "status": [probatio.In(STATUS_CHECKS)],
    "battery_below": _number(1, 100),
    "status_ignored": [cv.entity_id],
    "cameras": _items("camera", color=COLOR),
    "media_player": cv.entity_domain("media_player"),
}

_DEFAULTS_SCHEMA = probatio.Schema(_optional(SHARED_FIELDS))
_ROOM_SCHEMA = probatio.Schema(_optional(ROOM_FIELDS))

# Here an empty list differs from following the global settings, such as no tabs.
_MAY_BE_EMPTY = [
    name for name, check in SHARED_FIELDS.items() if isinstance(check, list)
]


class InvalidRoomError(Exception):
    """The room cannot be saved."""

    def __init__(self, reason: RoomErrorCode) -> None:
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


def _clean(schema: probatio.Schema, config: Mapping[str, Any]) -> Any:
    empty: dict[str, Any] = {key: [] for key in _MAY_BE_EMPTY if config.get(key) == []}
    try:
        return schema({**_without_empty(config), **empty})
    except probatio.Invalid as err:
        raise InvalidRoomError("invalid") from err


def clean_config(config: Mapping[str, Any]) -> RoomDraftConfig:
    """Return the valid configuration of a room, or raise InvalidRoomError."""
    cleaned: RoomDraftConfig = _clean(_ROOM_SCHEMA, config)
    return cleaned


def clean_defaults(defaults: Mapping[str, Any]) -> SharedConfig:
    """Return valid settings for all rooms, or raise InvalidRoomError."""
    cleaned: SharedConfig = _clean(_DEFAULTS_SCHEMA, defaults)
    return cleaned


def stored_defaults(entry: ConfigEntry) -> SharedConfig:
    """Return the settings for all rooms. The layout and the voice can be missing."""
    defaults: SharedConfig = {
        **_model_defaults(),
        **entry.data.get(CONF_DEFAULTS, {}),
    }
    return defaults


def _model_defaults() -> SharedConfig:
    defaults: Any = {
        field.name: list(field.default)
        if isinstance(field.default, tuple)
        else field.default
        for field in fields(RoomConfig)
        if field.name in SHARED_FIELDS and field.default is not None
    }
    shared: SharedConfig = defaults
    return shared


def stored_rooms(entry: ConfigEntry) -> dict[str, dict[str, Any]]:
    """Return the configuration of all rooms by slug, including their names."""
    return dict(entry.data.get(CONF_ROOMS, {}))


def with_defaults(
    defaults: Mapping[str, Any], room: Mapping[str, Any]
) -> dict[str, Any]:
    """Return a room with the global settings for the groups that it does not have.

    One that it has counts as a whole: a missing voice is the usual one, not the global.
    """
    followed = {
        name
        for group in SHARED_GROUPS.values()
        if not any(name in room for name in group)
        for name in group
    }
    return {**{k: v for k, v in defaults.items() if k in followed}, **room}


def load_rooms(entry: ConfigEntry) -> list[RoomConfig]:
    """Return all rooms, with the defaults for what they do not set themselves."""
    defaults = stored_defaults(entry)
    return [
        RoomConfig.from_config(slug, room["name"], with_defaults(defaults, room))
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
        raise InvalidRoomError("name_missing")
    if slug is None:
        slug = slugify(name)
        if slug in rooms:
            raise InvalidRoomError("name_taken")
    elif slug not in rooms:
        raise InvalidRoomError("room_missing")
    rooms[slug] = {
        "name": name,
        **_with_known_links(clean_config(config), {*rooms, slug}),
    }
    _async_store(hass, entry, {CONF_ROOMS: rooms})
    return slug


@callback
def async_delete_room(hass: HomeAssistant, entry: ConfigEntry, slug: str) -> None:
    """Remove a room, also from all tabs."""
    others = {k: room for k, room in stored_rooms(entry).items() if k != slug}
    rooms = {k: _with_known_links(room, others) for k, room in others.items()}
    defaults = _with_known_links(entry.data.get(CONF_DEFAULTS, {}), others)
    _async_store(hass, entry, {CONF_ROOMS: rooms, CONF_DEFAULTS: defaults})


@callback
def async_save_defaults(
    hass: HomeAssistant, entry: ConfigEntry, defaults: Mapping[str, Any]
) -> None:
    """Change the settings for all rooms."""
    cleaned = _with_known_links(clean_defaults(defaults), stored_rooms(entry))
    _async_store(hass, entry, {CONF_DEFAULTS: cleaned})


def _with_known_links(
    config: Mapping[str, Any], slugs: Collection[str]
) -> dict[str, Any]:
    """Drop tabs of deleted rooms, which a draft from before can still have."""
    if "links" not in config:
        return dict(config)
    return {**config, "links": [slug for slug in config["links"] if slug in slugs]}


@callback
def _async_store(
    hass: HomeAssistant, entry: ConfigEntry, changes: Mapping[str, Mapping[str, Any]]
) -> None:
    hass.config_entries.async_update_entry(entry, data={**entry.data, **changes})


# Fields of a room from when it could have one section only for lights and heating.
_ONLY_SECTION = {
    "lighting": ("lights", "lights_buttons", "lights_collapsed"),
    "heating": ("climate", "climate_target", "temperature", "humidity"),
}


@callback
def async_migrate_sections(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Turn the lights and the heating of each room into their first section.

    Also completes groups of settings. Until then, a room could have only a part of one,
    such as tabs from before their names could be hidden, and follow in the rest.
    """
    defaults = stored_defaults(entry)

    def migrated(room: Mapping[str, Any]) -> dict[str, Any]:
        result = dict(room)
        for group in SHARED_GROUPS.values():
            if any(name in room for name in group):
                missing = [name for name in group if name not in room]
                result |= {k: v for k, v in defaults.items() if k in missing}
        for sections, names in _ONLY_SECTION.items():
            section = {key: result.pop(key) for key in names if key in result}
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
    known = {*ROOM_FIELDS, *chain.from_iterable(_ONLY_SECTION.values())}
    rooms = {
        subentry.unique_id: {
            "name": subentry.title,
            **{key: value for key, value in subentry.data.items() if key in known},
        }
        for subentry in entry.subentries.values()
        if subentry.unique_id
    }
    hass.config_entries.async_update_entry(entry, data={CONF_ROOMS: rooms}, version=2)
    for subentry_id in list(entry.subentries):
        hass.config_entries.async_remove_subentry(entry, subentry_id)
