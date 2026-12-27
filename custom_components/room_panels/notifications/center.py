"""What displays show on top of everything else, until it is over or dismissed."""

from collections.abc import Callable, Collection, Iterable
from dataclasses import dataclass, field
from datetime import datetime
from time import monotonic
from typing import Final
from uuid import uuid4

from custom_components.room_panels.const import DOMAIN, SIGNAL_NOTIFICATIONS_CHANGED
from custom_components.room_panels.rooms.models import RoomConfig
from custom_components.room_panels.rooms.protocol import PanelNotification
from custom_components.room_panels.rooms.registry import DATA_REGISTRY
from custom_components.room_panels.screens.keeper import DATA_SCREENS
from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import async_call_later
from homeassistant.util.hass_dict import HassKey

from .speech import async_speak

# A display that connects later shows it, but does not start to talk about it.
_SPOKEN_FOR_SECONDS: Final = 20


@dataclass(frozen=True, slots=True, kw_only=True)
class Notification:
    """Something to tell the people in a room."""

    id: str
    """Another one with the same id takes its place."""
    title: str | None = None
    message: str
    speech: str
    icon: str = "mdi:bell"
    color: str | None = None
    camera: str | None = None
    """Its picture is shown, and a tap opens the video."""
    about: str | None = None
    """The entity that it reveals something of. Only shown to who may read that."""
    is_urgent: bool = True
    """Whether it turns on a screen that is off at night."""


@dataclass(slots=True)
class _Shown:
    notification: Notification
    icon: str | None
    audio: str | None
    volume: int
    shown_at: float
    occurrence: str = field(default_factory=lambda: uuid4().hex)
    cancel: CALLBACK_TYPE | None = None


class NotificationCenter:
    """Knows what is shown on each display.

    Lives as long as Home Assistant runs, so changing a room hides nothing.
    """

    def __init__(self, hass: HomeAssistant) -> None:
        """Initialize without any notifications."""
        self._hass = hass
        self._shown: dict[str, dict[str, _Shown]] = {}
        self._occasions: dict[tuple[str, str], datetime] = {}
        # What waits for its icon. Whatever happens to it meanwhile takes it out.
        self._pending: dict[tuple[str, str], Notification] = {}

    async def async_show(
        self,
        notices: Iterable[tuple[RoomConfig, Notification]],
        *,
        duration: float | None = None,
        speak: bool | None = None,
        occasion: datetime | None = None,
    ) -> None:
        """Show notifications, each in its room.

        `speak` replaces the setting of the rooms. With an `occasion`, a room is only
        told once about it, even if someone dismissed that.
        """
        notices = [
            (room, notification)
            for room, notification in notices
            if occasion is None
            or self._occasions.get((room.slug, notification.id)) != occasion
        ]
        for room, notification in notices:
            self._pending[room.slug, notification.id] = notification
        icons = await self._hass.data[DATA_REGISTRY].icons.async_resolve(
            notification.icon for _, notification in notices
        )
        screens = self._hass.data[DATA_SCREENS]
        speaking = [
            room for room, _ in notices if (room.announce if speak is None else speak)
        ]
        raised = await screens.async_raise_voices(
            room for room in speaking if not room.media_player
        )
        spoken_on: set[str] = set()
        for room, notification in notices:
            key = (room.slug, notification.id)
            if self._pending.get(key) is not notification:
                continue
            if occasion is not None:
                self._occasions[key] = occasion
            audio = None
            # Rooms can share a player.
            if room in speaking and room.media_player not in spoken_on:
                audio = async_speak(self._hass, room, notification.speech)
                if room.media_player:
                    spoken_on.add(room.media_player)
            self._show(
                room.slug,
                _Shown(
                    notification,
                    icon=icons.get(notification.icon),
                    audio=audio,
                    volume=100 if room.slug in raised else room.announce_volume,
                    shown_at=monotonic(),
                ),
                duration,
            )
            screens.async_wake(room, is_urgent=notification.is_urgent)

    @callback
    def _show(self, slug: str, shown: _Shown, duration: float | None) -> None:
        notification_id = shown.notification.id
        self._remove(slug, notification_id)
        if duration is not None:

            @callback
            def expire(_now: datetime) -> None:
                # Not what waits to take its place.
                del self._shown[slug][notification_id]
                self._tell(slug)

            shown.cancel = async_call_later(self._hass, duration, expire)
        self._shown.setdefault(slug, {})[notification_id] = shown
        self._tell(slug)

    @callback
    def _tell(self, slug: str) -> None:
        async_dispatcher_send(self._hass, SIGNAL_NOTIFICATIONS_CHANGED, slug)
        if not self._shown.get(slug):
            self._hass.data[DATA_SCREENS].async_rest(slug)

    @callback
    def async_dismiss(
        self, notification_id: str, slugs: Collection[str] | None = None
    ) -> None:
        """Hide a notification in some rooms, or in all of them."""
        everywhere = {*self._shown, *(slug for slug, _ in self._pending)}
        for slug in everywhere if slugs is None else slugs:
            if self._remove(slug, notification_id):
                self._tell(slug)

    @callback
    def async_shown(self) -> list[tuple[str, str]]:
        """Return the room and the id of everything that is shown."""
        return [
            (slug, shown_id) for slug in self._shown for shown_id in self._shown[slug]
        ]

    @callback
    def async_end(self, notification_id: str, slug: str | None = None) -> None:
        """Hide a notification in one room or in all, because its reason is gone."""
        self.async_dismiss(notification_id, None if slug is None else [slug])
        for key in list(self._occasions):
            if key[1] == notification_id and slug in (None, key[0]):
                del self._occasions[key]

    @callback
    def async_retain_rooms(self, slugs: Collection[str]) -> None:
        """Forget rooms that were deleted. Another one can get the same slug later."""
        for slug, notification_id in [*self.async_shown(), *self._pending]:
            if slug not in slugs:
                self.async_dismiss(notification_id, [slug])
        self._occasions = {k: v for k, v in self._occasions.items() if k[0] in slugs}

    def _remove(self, slug: str, notification_id: str) -> bool:
        self._pending.pop((slug, notification_id), None)
        shown = self._shown.get(slug, {}).pop(notification_id, None)
        if shown and shown.cancel:
            shown.cancel()
        return shown is not None

    @callback
    def async_payload(
        self, slug: str, can_read: Callable[[str], bool]
    ) -> list[PanelNotification]:
        """Return what the display of a room receives, the newest first."""
        now = monotonic()
        return [
            {
                "id": notification.id,
                "occurrence": shown.occurrence,
                "title": notification.title,
                "message": notification.message,
                "icon": shown.icon,
                "color": notification.color,
                "camera": (
                    {"entity": notification.camera, "name": None, "icon": None}
                    if notification.camera and can_read(notification.camera)
                    else None
                ),
                "audio": (
                    shown.audio if now - shown.shown_at < _SPOKEN_FOR_SECONDS else None
                ),
                "volume": shown.volume,
            }
            for shown in reversed(self._shown.get(slug, {}).values())
            for notification in (shown.notification,)
            if notification.about is None or can_read(notification.about)
        ]


DATA_NOTIFICATIONS: HassKey[NotificationCenter] = HassKey(f"{DOMAIN}_notifications")
