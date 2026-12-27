"""WebSocket commands used by the panels."""

import asyncio
from collections.abc import Callable
from datetime import datetime
from typing import Any, Final

import probatio

from custom_components.room_panels.const import (
    SIGNAL_NOTIFICATIONS_CHANGED,
    SIGNAL_ROOMS_CHANGED,
)
from custom_components.room_panels.notifications.center import DATA_NOTIFICATIONS
from custom_components.room_panels.rooms.bindings import condition_entity, visible_room
from custom_components.room_panels.rooms.models import RoomConfig
from custom_components.room_panels.rooms.payload import House, async_room_payload
from custom_components.room_panels.rooms.protocol import (
    STATUS_CHECKS,
    HouseActionKey,
    Room,
    RoomSummary,
)
from custom_components.room_panels.rooms.registry import DATA_REGISTRY
from custom_components.room_panels.rooms.status import StatusWatcher
from custom_components.room_panels.screens.links import async_screens
from homeassistant.auth.models import User
from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.components import websocket_api
from homeassistant.const import ATTR_ICON
from homeassistant.core import (
    CALLBACK_TYPE,
    Event,
    EventStateChangedData,
    HomeAssistant,
    callback,
)
from homeassistant.helpers import area_registry as ar, entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.event import (
    async_call_later,
    async_track_state_change_event,
    async_track_time_change,
)

# Changing any room reloads the integration, which must not blank the panels.
RELOAD_GRACE_SECONDS: Final = 5


@callback
def async_register_commands(hass: HomeAssistant) -> None:
    """Register all commands."""
    websocket_api.async_register_command(hass, handle_list_rooms)
    websocket_api.async_register_command(hass, handle_icons)
    websocket_api.async_register_command(hass, handle_screens)
    websocket_api.async_register_command(hass, handle_subscribe_room)
    websocket_api.async_register_command(hass, handle_subscribe_status)
    websocket_api.async_register_command(hass, handle_subscribe_notifications)
    websocket_api.async_register_command(hass, handle_dismiss_notification)


def _reader(user: User) -> Callable[[str], bool]:
    """Return what decides whether the user may see an entity."""
    return lambda entity_id: (
        user.is_admin or user.permissions.check_entity(entity_id, POLICY_READ)
    )


@websocket_api.websocket_command({probatio.Required("type"): "room_panels/list_rooms"})
@callback
def handle_list_rooms(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return the names of all rooms."""
    rooms: list[RoomSummary] = [
        {"slug": room.slug, "name": room.name}
        for room in hass.data[DATA_REGISTRY].rooms.values()
    ]
    connection.send_result(msg["id"], rooms)


@websocket_api.websocket_command({probatio.Required("type"): "room_panels/screens"})
@websocket_api.require_admin
@callback
def handle_screens(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return the displays that can be linked to a room."""
    connection.send_result(msg["id"], async_screens(hass))


@websocket_api.websocket_command(
    {
        probatio.Required("type"): "room_panels/icons",
        probatio.Required("icons"): probatio.All([str], probatio.Length(max=1000)),
    }
)
@websocket_api.async_response
async def handle_icons(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return the paths of icons by their name, without those that do not exist."""
    icons = hass.data[DATA_REGISTRY].icons
    connection.send_result(msg["id"], await icons.async_resolve(msg["icons"]))


@websocket_api.websocket_command(
    {
        probatio.Required("type"): "room_panels/subscribe_room",
        probatio.Required("slug"): str,
    }
)
@callback
def handle_subscribe_room(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Send a room now and whenever its setup changes."""
    message_id = msg["id"]

    @callback
    def send(room: Room | None) -> None:
        connection.send_event(message_id, {"room": room})

    subscription = RoomSubscription(hass, connection.user, msg["slug"], send)
    connection.subscriptions[message_id] = subscription.async_stop
    connection.send_result(message_id)
    subscription.async_start()


@websocket_api.websocket_command(
    {
        probatio.Required("type"): "room_panels/subscribe_status",
        probatio.Required("checks"): [probatio.In(STATUS_CHECKS)],
        probatio.Required("battery_below"): int,
        probatio.Required("ignored"): [str],
    }
)
@callback
def handle_subscribe_status(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Send what needs attention in the house, now and whenever that changes."""
    message_id = msg["id"]
    watcher = StatusWatcher(
        hass,
        {
            "checks": msg["checks"],
            "battery_below": msg["battery_below"],
            "ignored": msg["ignored"],
        },
        _reader(connection.user),
        lambda status: connection.send_event(message_id, {"status": status}),
    )
    connection.subscriptions[message_id] = watcher.async_stop
    connection.send_result(message_id)
    watcher.async_start()


@websocket_api.websocket_command(
    {
        probatio.Required("type"): "room_panels/subscribe_notifications",
        probatio.Required("slug"): str,
    }
)
@callback
def handle_subscribe_notifications(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Send what a display shows on top of its room, now and whenever that changes."""
    message_id, slug = msg["id"], msg["slug"]
    can_read = _reader(connection.user)

    @callback
    def send(changed: str) -> None:
        if changed == slug:
            shown = hass.data[DATA_NOTIFICATIONS].async_payload(slug, can_read)
            connection.send_event(message_id, {"notifications": shown})

    connection.subscriptions[message_id] = async_dispatcher_connect(
        hass, SIGNAL_NOTIFICATIONS_CHANGED, send
    )
    connection.send_result(message_id)
    send(slug)


@websocket_api.websocket_command(
    {
        probatio.Required("type"): "room_panels/dismiss_notification",
        probatio.Required("slug"): str,
        probatio.Required("notification"): str,
    }
)
@callback
def handle_dismiss_notification(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Hide a notification in one room."""
    hass.data[DATA_NOTIFICATIONS].async_dismiss(msg["notification"], [msg["slug"]])
    connection.send_result(msg["id"])


class RoomSubscription:
    """Keeps one panel up to date with the setup of its room, not with states."""

    def __init__(
        self,
        hass: HomeAssistant,
        user: User,
        slug: str,
        send: Callable[[Room | None], None],
    ) -> None:
        """Initialize the subscription."""
        self._hass = hass
        self._can_read = _reader(user)
        self._slug = slug
        self._send = send
        self._lock = asyncio.Lock()
        self._sent: list[Room | None] = []
        self._stopped = False
        self._conditions: set[str] = set()
        self._clock: CALLBACK_TYPE | None = None
        self._tracked: tuple[str, ...] = ()
        self._stop_tracking: CALLBACK_TYPE | None = None
        self._stop_listening: list[CALLBACK_TYPE] = []
        self._cancel_withdrawal: CALLBACK_TYPE | None = None

    @callback
    def async_start(self) -> None:
        """Send the room and start following changes."""
        self._stop_listening = [
            async_dispatcher_connect(
                self._hass, SIGNAL_ROOMS_CHANGED, self._async_refresh
            ),
            self._hass.bus.async_listen(
                er.EVENT_ENTITY_REGISTRY_UPDATED, self._handle_registry_update
            ),
            self._hass.bus.async_listen(
                ar.EVENT_AREA_REGISTRY_UPDATED, self._handle_area_update
            ),
        ]
        self._async_refresh()

    @callback
    def async_stop(self) -> None:
        """Stop following changes."""
        self._stopped = True
        for stop in self._stop_listening:
            stop()
        self._stop_listening = []
        self._track(())
        self._watch_time(active=False)
        self._keep_room()

    @callback
    def _async_refresh(self) -> None:
        self._hass.async_create_task(self._async_update(), "room_panels refresh")

    async def _async_update(self) -> None:
        """Send the room if its payload changed."""
        # One at a time, so the last one sent is always the newest. Changes while
        # icons are read cause another run, because tracking starts before.
        async with self._lock:
            registry = self._hass.data[DATA_REGISTRY]
            room, assets = registry.rooms.get(self._slug), registry.assets
            if room is None or assets is None:
                self._track(())
                self._watch_time(active=False)
                self._withdraw_room()
                return
            self._keep_room()
            self._conditions = {
                entity
                for s in room.sections
                if (entity := condition_entity(self._hass, s))
                and self._can_read(entity)
            }
            self._watch_time(active=any(s.when == "time" for s in room.sections))
            room = visible_room(self._hass, room, self._can_read)
            self._track(tuple(sorted(self._conditions.union(room.tracked))))
            payload = await async_room_payload(
                self._hass,
                registry.icons,
                room,
                House(registry.linked_from(room), self._house_actions(room)),
                assets.build,
            )
            if registry.assets is assets:
                self._send_once(payload)

    def _watch_time(self, *, active: bool) -> None:
        if active and not self._clock and not self._stopped:
            self._clock = async_track_time_change(self._hass, self._tick, second=0)
        elif not active and self._clock:
            self._clock()
            self._clock = None

    @callback
    def _tick(self, _now: datetime) -> None:
        self._async_refresh()

    def _house_actions(self, room: RoomConfig) -> dict[HouseActionKey, list[str]]:
        registry = self._hass.data[DATA_REGISTRY]
        return {
            key: [
                entity
                for entity in registry.house_targets(key)
                if self._can_read(entity)
            ]
            for key in room.house_actions
        }

    @callback
    def _withdraw_room(self) -> None:
        """Tell the panel that the room is gone, unless it is only reloading."""
        if not self._sent or self._sent == [None]:
            self._send_once(None)
        elif self._cancel_withdrawal is None and not self._stopped:

            @callback
            def withdraw(_now: datetime) -> None:
                self._cancel_withdrawal = None
                self._send_once(None)

            self._cancel_withdrawal = async_call_later(
                self._hass, RELOAD_GRACE_SECONDS, withdraw
            )

    @callback
    def _keep_room(self) -> None:
        if self._cancel_withdrawal:
            self._cancel_withdrawal()
            self._cancel_withdrawal = None

    @callback
    def _send_once(self, payload: Room | None) -> None:
        if not self._stopped and self._sent != [payload]:
            self._sent = [payload]
            self._send(payload)

    @callback
    def _track(self, entity_ids: tuple[str, ...]) -> None:
        """Follow icon changes, including entities that load after us at startup."""
        if self._stopped:
            entity_ids = ()
        if entity_ids == self._tracked:
            return
        if self._stop_tracking:
            self._stop_tracking()
            self._stop_tracking = None
        self._tracked = entity_ids
        if entity_ids:
            self._stop_tracking = async_track_state_change_event(
                self._hass, entity_ids, self._handle_state_change
            )

    @callback
    def _handle_state_change(self, event: Event[EventStateChangedData]) -> None:
        old, new = event.data["old_state"], event.data["new_state"]
        old_icon = old and old.attributes.get(ATTR_ICON)
        new_icon = new and new.attributes.get(ATTR_ICON)
        is_turned = (old and old.state) != (new and new.state)
        if old_icon != new_icon or (
            is_turned and event.data["entity_id"] in self._conditions
        ):
            self._async_refresh()

    @callback
    def _handle_registry_update(
        self, event: Event[er.EventEntityRegistryUpdatedData]
    ) -> None:
        if event.data["entity_id"] in self._tracked:
            self._async_refresh()

    @callback
    def _handle_area_update(
        self, _event: Event[ar.EventAreaRegistryUpdatedData]
    ) -> None:
        # Rare, and nothing is sent unless the area of this room changed.
        self._async_refresh()
