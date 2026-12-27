"""Tells displays when the doorbell rings, or a window was forgotten."""

from collections import defaultdict
from collections.abc import Iterable
from datetime import datetime, timedelta
from functools import partial
from typing import Final

from custom_components.room_panels.areas.manager import DATA_AREAS
from custom_components.room_panels.const import DOMAIN
from custom_components.room_panels.rooms.drafts import OPENING_DOMAINS
from custom_components.room_panels.rooms.entities import (
    async_area_of,
    async_camera_beside,
)
from custom_components.room_panels.rooms.models import (
    RoomConfig,
    RoomDoorbell,
    language_or,
)
from custom_components.room_panels.rooms.status import is_open
from homeassistant.const import (
    EVENT_STATE_CHANGED,
    STATE_ON,
    STATE_UNAVAILABLE,
    STATE_UNKNOWN,
)
from homeassistant.core import (
    CALLBACK_TYPE,
    Event,
    EventStateChangedData,
    HomeAssistant,
    State,
    callback,
)
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.event import async_call_later
from homeassistant.util import dt as dt_util

from .center import DATA_NOTIFICATIONS, Notification
from .texts import text

DOORBELL_SECONDS: Final = 60
_OPENING: Final = "opening:"


class Reminders:
    """Watches the house for the displays that want to know."""

    def __init__(self, hass: HomeAssistant, rooms: Iterable[RoomConfig]) -> None:
        """Collect what the rooms want to know."""
        self._hass = hass
        self._center = hass.data[DATA_NOTIFICATIONS]
        self._rooms = {room.slug: room for room in rooms}
        self._by_minutes: defaultdict[int, list[RoomConfig]] = defaultdict(list)
        self._by_doorbell: defaultdict[str, list[tuple[RoomConfig, RoomDoorbell]]] = (
            defaultdict(list)
        )
        self._timers: defaultdict[str, list[CALLBACK_TYPE]] = defaultdict(list)
        self._stop_listening: CALLBACK_TYPE | None = None
        for room in self._rooms.values():
            if room.openings_after:
                self._by_minutes[room.openings_after].append(room)
            for doorbell in room.doorbells:
                self._by_doorbell[doorbell.entity].append((room, doorbell))

    @callback
    def async_start(self) -> None:
        """Start watching, also what is open already."""
        self._end_outdated()
        if not self._by_minutes and not self._by_doorbell:
            return
        self._stop_listening = self._hass.bus.async_listen(
            EVENT_STATE_CHANGED, self._handle_change, event_filter=self._is_relevant
        )
        if self._by_minutes:
            for state in filter(is_open, self._hass.states.async_all(OPENING_DOMAINS)):
                self._wait(state)

    @callback
    def _end_outdated(self) -> None:
        """Hide what was closed, or is no longer wanted, while nobody watched."""
        for slug, shown_id in self._center.async_shown():
            if shown_id.startswith(_OPENING):
                room = self._rooms.get(slug)
                entity_id = shown_id.removeprefix(_OPENING)
                if not room or not self._wants_to_know(room, entity_id):
                    self._center.async_end(shown_id, slug)

    def _wants_to_know(self, room: RoomConfig, entity_id: str) -> bool:
        """Return if this is open, and somewhere else than in the room."""
        state = self._hass.states.get(entity_id)
        entry = er.async_get(self._hass).async_get(entity_id)
        if (
            state is None
            or not is_open(state)
            or (entry and (entry.hidden or entry.platform == DOMAIN))
        ):
            return False
        area = async_area_of(self._hass, entity_id)
        # Whoever is there sees it anyway.
        is_here = area is not None and area.id == room.area
        is_ignored = entity_id in room.openings_ignored
        return bool(room.openings_after) and not is_here and not is_ignored

    @callback
    def async_stop(self) -> None:
        """Stop watching. What is shown stays."""
        if self._stop_listening:
            self._stop_listening()
            self._stop_listening = None
        for entity_id in list(self._timers):
            self._stop_waiting(entity_id)

    @callback
    def _is_relevant(self, data: EventStateChangedData) -> bool:
        """Return if a change may matter. Runs for every state in the house."""
        entity_id = data["entity_id"]
        return entity_id in self._by_doorbell or (
            bool(self._by_minutes) and entity_id.partition(".")[0] in OPENING_DOMAINS
        )

    @callback
    def _handle_change(self, event: Event[EventStateChangedData]) -> None:
        entity_id = event.data["entity_id"]
        old, new = event.data["old_state"], event.data["new_state"]
        if entity_id in self._by_doorbell and new and _has_rung(old, new):
            self._hass.async_create_task(self._ring(new), "room_panels doorbell")
        was_open, now_open = bool(old and is_open(old)), bool(new and is_open(new))
        if new and now_open and not was_open:
            self._wait(new)
        elif was_open and not now_open:
            self._stop_waiting(entity_id)
            self._center.async_end(f"{_OPENING}{entity_id}")
            if (other := self._paired(entity_id)) and is_open(other):
                self._wait(other)

    def _paired(self, entity: str) -> State | None:
        manager = self._hass.data.get(DATA_AREAS)
        if manager and (other := manager.paired.get(entity)):
            return self._hass.states.get(other)
        return None

    async def _ring(self, state: State) -> None:
        camera = async_camera_beside(self._hass, state.entity_id)
        notices = []
        for room, doorbell in self._by_doorbell[state.entity_id]:
            message = text(self._language(room), "doorbell")
            notices.append(
                (
                    room,
                    Notification(
                        id=f"doorbell:{state.entity_id}",
                        title=doorbell.name or state.name,
                        message=message,
                        speech=f"{message}.",
                        icon=doorbell.icon or "mdi:doorbell",
                        camera=doorbell.camera or camera,
                        about=state.entity_id,
                    ),
                )
            )
        await self._center.async_show(notices, duration=DOORBELL_SECONDS)

    @callback
    def _wait(self, state: State) -> None:
        """Remind the rooms once it has been open for as long as they allow."""
        self._stop_waiting(state.entity_id)
        for minutes, rooms in self._by_minutes.items():
            due = state.last_changed + timedelta(minutes=minutes)
            self._timers[state.entity_id].append(
                async_call_later(
                    self._hass,
                    max(0.0, (due - dt_util.utcnow()).total_seconds()),
                    partial(self._remind, state.entity_id, rooms),
                )
            )

    @callback
    def _stop_waiting(self, entity_id: str) -> None:
        for cancel in self._timers.pop(entity_id, ()):
            cancel()

    async def _remind(
        self, entity_id: str, rooms: list[RoomConfig], now: datetime
    ) -> None:
        rooms = [room for room in rooms if self._wants_to_know(room, entity_id)]
        state = self._hass.states.get(entity_id)
        if state is None or not rooms:
            return
        other = self._paired(entity_id)
        if other and (other.last_changed, other.entity_id) < (
            state.last_changed,
            entity_id,
        ):
            rooms = [
                room for room in rooms if not self._wants_to_know(room, other.entity_id)
            ]
        area = async_area_of(self._hass, entity_id)
        since = dt_util.as_local(state.last_changed)
        minutes = round((now - state.last_changed).total_seconds() / 60)
        notices = []
        for room in rooms:
            language = self._language(room)
            message = text(language, "open_since", time=f"{since:%H:%M}")
            notices.append(
                (
                    room,
                    Notification(
                        id=f"{_OPENING}{entity_id}",
                        title=state.name,
                        message=f"{area.name} · {message}" if area else message,
                        speech=text(
                            language, "open_for", name=state.name, minutes=minutes
                        ),
                        icon="mdi:window-open-variant",
                        about=entity_id,
                        is_urgent=False,
                    ),
                )
            )
        await self._center.async_show(notices, occasion=state.last_changed)

    def _language(self, room: RoomConfig) -> str:
        return language_or(room.language, self._hass.config.language)


def _has_rung(old: State | None, new: State) -> bool:
    """Return if this is somebody at the door, not Home Assistant starting."""
    if old is None or STATE_UNAVAILABLE in (old.state, new.state):
        return False
    if new.domain == "binary_sensor":
        return new.state == STATE_ON and old.state != STATE_ON
    # Events and buttons have the time of the last press as their state.
    return new.state not in (STATE_UNKNOWN, old.state)
