"""WebSocket commands of the editor in the sidebar. Only for administrators."""

from collections.abc import Awaitable, Callable
from functools import wraps
from typing import Any, cast

import probatio

from custom_components.room_panels.areas.manager import DATA_AREAS
from custom_components.room_panels.const import DOMAIN
from custom_components.room_panels.displays.pairing import (
    DATA_PAIRING,
    PairingFailedError,
)
from custom_components.room_panels.rooms.bindings import Bindings, visible_room
from custom_components.room_panels.rooms.drafts import (
    EditorSnapshot,
    RoomConfig as RoomConfigDraft,
    RoomSuggestion,
    SavedRoom,
)
from custom_components.room_panels.rooms.models import RoomConfig
from custom_components.room_panels.rooms.payload import House, async_room_payload
from custom_components.room_panels.rooms.registry import DATA_REGISTRY
from custom_components.room_panels.rooms.store import (
    InvalidRoomError,
    async_delete_room,
    async_save_defaults,
    async_save_room,
    clean_config,
    clean_defaults,
    stored_defaults,
    stored_rooms,
    with_defaults,
)
from custom_components.room_panels.rooms.suggestions import async_suggest_room, sources
from custom_components.room_panels.screens.devices import all_screens
from homeassistant.components import websocket_api
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import area_registry as ar

# Those of real rooms cannot contain a space.
PREVIEW_SLUG = "room preview"

type _Command = Callable[
    [HomeAssistant, websocket_api.ActiveConnection, dict[str, Any]], None
]
type _EntryCommand = Callable[
    [HomeAssistant, websocket_api.ActiveConnection, dict[str, Any], ConfigEntry], None
]


@callback
def async_register_editor(hass: HomeAssistant) -> None:
    """Register all commands."""
    for command in (
        handle_load,
        handle_save_defaults,
        handle_suggest,
        handle_preview,
        handle_save,
        handle_delete,
        handle_displays,
        handle_pair_display,
        handle_remove_display,
    ):
        websocket_api.async_register_command(hass, command)


def _with_entry(command: _EntryCommand) -> _Command:
    """Pass the config entry, and report rooms that cannot be saved."""

    @wraps(command)
    def wrapper(
        hass: HomeAssistant,
        connection: websocket_api.ActiveConnection,
        msg: dict[str, Any],
    ) -> None:
        entries = hass.config_entries.async_entries(DOMAIN)
        if not entries:
            connection.send_error(msg["id"], "not_loaded", "Room Panels is not set up")
            return
        try:
            command(hass, connection, msg, entries[0])
        except InvalidRoomError as err:
            connection.send_error(msg["id"], err.reason, "The room cannot be saved")

    return wrapper


def _snapshot(hass: HomeAssistant, entry: ConfigEntry) -> EditorSnapshot:
    return {
        "sources": sources(hass, hass.data[DATA_AREAS].snapshot()),
        "rooms": [
            {
                "slug": slug,
                "name": room["name"],
                "config": cast(
                    RoomConfigDraft, {k: v for k, v in room.items() if k != "name"}
                ),
            }
            for slug, room in stored_rooms(entry).items()
        ],
        "defaults": stored_defaults(entry),
        "screens": [
            {
                "id": screen.id,
                "name": screen.name,
                "area": screen.area,
                "turn_on": screen.turn_on,
                "turn_off": screen.turn_off,
            }
            for screen in sorted(
                all_screens(hass), key=lambda screen: (screen.area or "", screen.name)
            )
        ],
    }


@websocket_api.websocket_command({probatio.Required("type"): "room_panels/editor/load"})
@websocket_api.require_admin
@callback
@_with_entry
def handle_load(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    entry: ConfigEntry,
) -> None:
    """Return everything as it is stored."""
    connection.send_result(msg["id"], _snapshot(hass, entry))


@websocket_api.websocket_command(
    {
        probatio.Required("type"): "room_panels/editor/save_defaults",
        probatio.Required("defaults"): dict,
    }
)
@websocket_api.require_admin
@callback
@_with_entry
def handle_save_defaults(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    entry: ConfigEntry,
) -> None:
    """Change the settings for all rooms."""
    async_save_defaults(hass, entry, msg["defaults"])
    connection.send_result(msg["id"], _snapshot(hass, entry))


@websocket_api.websocket_command(
    {
        probatio.Required("type"): "room_panels/editor/suggest",
        probatio.Required("area"): str,
    }
)
@websocket_api.require_admin
@callback
def handle_suggest(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return what an area contains."""
    if (area := ar.async_get(hass).async_get_area(msg["area"])) is None:
        connection.send_error(msg["id"], "not_found", "Unknown area")
        return
    config = async_suggest_room(hass, area.id)
    if area.icon:
        config["icon"] = area.icon
    suggestion: RoomSuggestion = {"name": area.name, "config": config}
    connection.send_result(msg["id"], suggestion)


@websocket_api.websocket_command(
    {
        probatio.Required("type"): "room_panels/editor/preview",
        probatio.Required("name"): str,
        probatio.Required("config"): dict,
        # The settings for all rooms, which may not be saved either.
        probatio.Required("defaults"): dict,
        probatio.Optional("slug"): probatio.Any(str, None),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def handle_preview(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return a room as displays would receive it, without saving it."""
    registry = hass.data[DATA_REGISTRY]
    try:
        config = with_defaults(
            clean_defaults(msg["defaults"]), clean_config(msg["config"])
        )
    except InvalidRoomError as err:
        connection.send_error(msg["id"], err.reason, "Invalid room")
        return
    room = visible_room(
        hass,
        Bindings(hass).bind(RoomConfig.from_config(PREVIEW_SLUG, msg["name"], config)),
        lambda _: True,
    )
    links = [
        link for link in registry.linked_from(room) if link.slug != msg.get("slug")
    ]
    connection.send_result(
        msg["id"],
        await async_room_payload(
            hass,
            registry.icons,
            room,
            House(
                links, {key: registry.house_targets(key) for key in room.house_actions}
            ),
            PREVIEW_SLUG,
        ),
    )


@websocket_api.websocket_command(
    {
        probatio.Required("type"): "room_panels/editor/save",
        # Without a slug, the room is new.
        probatio.Optional("slug"): probatio.Any(str, None),
        probatio.Required("name"): str,
        probatio.Required("config"): dict,
    }
)
@websocket_api.require_admin
@callback
@_with_entry
def handle_save(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    entry: ConfigEntry,
) -> None:
    """Save a room."""
    slug = async_save_room(hass, entry, msg.get("slug"), msg["name"], msg["config"])
    saved: SavedRoom = {**_snapshot(hass, entry), "slug": slug}
    connection.send_result(msg["id"], saved)


@websocket_api.websocket_command(
    {
        probatio.Required("type"): "room_panels/editor/delete",
        probatio.Required("slug"): str,
    }
)
@websocket_api.require_admin
@callback
@_with_entry
def handle_delete(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    entry: ConfigEntry,
) -> None:
    """Remove a room."""
    async_delete_room(hass, entry, msg["slug"])
    connection.send_result(msg["id"], _snapshot(hass, entry))


async def _send_pairing_result(
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
    result: Awaitable[Any],
) -> None:
    try:
        connection.send_result(msg["id"], await result)
    except PairingFailedError as err:
        connection.send_error(msg["id"], err.reason, "Pairing failed")


@websocket_api.websocket_command(
    {probatio.Required("type"): "room_panels/editor/displays"}
)
@websocket_api.require_admin
@websocket_api.async_response
async def handle_displays(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return the displays that logged in with a code."""
    displays = hass.data[DATA_PAIRING].async_list_displays()
    await _send_pairing_result(connection, msg, displays)


@websocket_api.websocket_command(
    {
        probatio.Required("type"): "room_panels/editor/pair_display",
        probatio.Required("code"): str,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def handle_pair_display(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Log in the display that shows this code."""
    display = hass.data[DATA_PAIRING].async_approve(msg["code"])
    await _send_pairing_result(connection, msg, display)


@websocket_api.websocket_command(
    {
        probatio.Required("type"): "room_panels/editor/remove_display",
        probatio.Required("display_id"): str,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def handle_remove_display(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Log out a display."""
    removal = hass.data[DATA_PAIRING].async_remove_display(msg["display_id"])
    await _send_pairing_result(connection, msg, removal)
