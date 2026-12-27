"""Turns screens on and off: at night, with nobody at home, and to show something."""

import asyncio
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from datetime import datetime, timedelta
import logging
from typing import Any, Final

from custom_components.room_panels.areas.manager import DATA_AREAS
from custom_components.room_panels.const import DOMAIN
from custom_components.room_panels.rooms.models import RoomConfig
from homeassistant.components.button import DOMAIN as BUTTON, SERVICE_PRESS
from homeassistant.const import (
    ATTR_ENTITY_ID,
    STATE_HOME,
    STATE_ON,
    STATE_UNAVAILABLE,
    STATE_UNKNOWN,
)
from homeassistant.core import (
    CALLBACK_TYPE,
    Event,
    EventStateChangedData,
    HassJob,
    HomeAssistant,
    State,
    callback,
)
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.event import (
    TrackStates,
    async_call_later,
    async_track_state_change_event,
    async_track_state_change_filtered,
    async_track_time_change,
)
from homeassistant.util import dt as dt_util
from homeassistant.util.hass_dict import HassKey

from .devices import ScreenDevice, find_screen
from .links import linked_rooms, placed_screens
from .loudness import Loudness

_LOGGER = logging.getLogger(__name__)

PERSON: Final = "person"
# A notification can stay until somebody closes it, but not keep a screen on all night.
NOTIFICATION_TIME: Final = timedelta(minutes=5)
# Nobody wants it to go off as soon as they step aside.
LINGER_TIME: Final = timedelta(seconds=30)


@dataclass(slots=True)
class _Screen:
    device: ScreenDevice
    room: RoomConfig
    """What it shows, which also says when it is off."""
    is_off: bool = False
    """What it was last told. A touch turns it on without telling anybody."""
    kept_until: datetime | None = None
    cancel: CALLBACK_TYPE | None = None


class ScreenKeeper:
    """Controls the screens that are linked to a room.

    Lives as long as Home Assistant runs, so changing a room switches nothing.
    """

    def __init__(self, hass: HomeAssistant) -> None:
        """Initialize without any screens."""
        self._hass = hass
        self._rooms: tuple[RoomConfig, ...] = ()
        self._screens: dict[str, _Screen] = {}
        self._placed: dict[str, str] = {}
        self._linked: dict[str, RoomConfig] = {}
        self._tracked: frozenset[str] = frozenset()
        self._stop_listening: list[CALLBACK_TYPE] = []
        self._loudness = Loudness(hass)

    @callback
    def async_start(self, rooms: Iterable[RoomConfig]) -> None:
        """Take over what the rooms say about their screens."""
        self.async_stop()
        self._rooms = tuple(rooms)
        self._placed = self._places()
        self._linked = linked_rooms(self._rooms, self._placed)
        before, self._screens = self._screens, {}
        for device_id, room in self._linked.items():
            if (device := find_screen(self._hass, device_id)) is None:
                continue
            screen = before.pop(device_id, None) or _Screen(device, room)
            screen.device, screen.room = device, room
            self._screens[device_id] = screen
        for screen in before.values():
            self._keep(screen, None)
        self._tracked = frozenset(
            entity
            for screen in self._screens.values()
            for entity in (screen.device.turn_on, *screen.device.near)
        )
        self._listen()
        self._apply_all()

    @callback
    def async_stop(self) -> None:
        """Stop following the house. Screens stay as they are."""
        for stop in self._stop_listening:
            stop()
        self._stop_listening = []

    def _places(self) -> dict[str, str]:
        return placed_screens(self._hass.data[DATA_AREAS].snapshot()["house"])

    @callback
    def _handle_house(self) -> None:
        """Follow displays that are placed on a plan, or taken away again."""
        if self._places() != self._placed:
            self.async_start(self._rooms)

    def _listen(self) -> None:
        self._stop_listening = [self._hass.data[DATA_AREAS].listen(self._handle_house)]
        if not self._linked:
            return
        self._stop_listening.append(
            self._hass.bus.async_listen(
                er.EVENT_ENTITY_REGISTRY_UPDATED, self._handle_registry
            )
        )
        if self._tracked:
            self._stop_listening.append(
                async_track_state_change_event(
                    self._hass, self._tracked, self._handle_state
                )
            )
        rooms = [screen.room for screen in self._screens.values()]
        if any(room.screen_away for room in rooms):
            anybody = TrackStates(all_states=False, entities=set(), domains={PERSON})
            people = async_track_state_change_filtered(
                self._hass, anybody, self._apply_all
            )
            self._stop_listening.append(people.async_remove)
        times = {
            time
            for room in rooms
            if room.screen_night
            for time in (room.screen_night_from, room.screen_night_until)
        }
        for time in times:
            hour, minute = map(int, time.split(":"))
            self._stop_listening.append(
                async_track_time_change(
                    self._hass, self._apply_all, hour=hour, minute=minute, second=0
                )
            )

    @callback
    def async_wake(self, room: RoomConfig, *, is_urgent: bool) -> None:
        """Turn on the screens of a room, because there is something to see.

        What can wait does not turn on a screen that is off on purpose.
        """
        if not room.screen_notifications:
            return
        for screen in self._of(room):
            if is_urgent or not self._is_unwanted(screen.room):
                self._keep(screen, NOTIFICATION_TIME)
                self._turn(screen, is_off=False)

    @callback
    def async_rest(self, slug: str) -> None:
        """Let the screens of a room go off again, as nothing is shown anymore."""
        for screen in self._screens.values():
            if screen.room.slug == slug and screen.cancel:
                self._keep(screen, LINGER_TIME)

    async def async_raise_voices(self, rooms: Iterable[RoomConfig]) -> set[str]:
        """Set the volume of the displays that are about to speak.

        Returns the rooms where that worked. There, the page plays as loud as it can.
        """
        speaking = [
            (room, screen.device.player)
            for room in rooms
            if room.announce_volume
            for screen in self._of(room)
            if screen.device.player
        ]
        done = await asyncio.gather(
            *(
                self._loudness.async_set(player, room.announce_volume / 100)
                for room, player in speaking
            )
        )
        return {
            room.slug
            for (room, _), is_set in zip(speaking, done, strict=True)
            if is_set
        }

    def _of(self, room: RoomConfig) -> Iterator[_Screen]:
        return (s for s in self._screens.values() if s.room.slug == room.slug)

    def _keep(self, screen: _Screen, time: timedelta | None) -> None:
        """Keep a screen on for a while, whatever the room says."""
        if screen.cancel:
            screen.cancel()
        screen.cancel = screen.kept_until = None
        if time is None:
            return

        @callback
        def expire(_now: datetime) -> None:
            screen.cancel = screen.kept_until = None
            self._apply(screen)

        screen.kept_until = dt_util.utcnow() + time
        job = HassJob(expire, cancel_on_shutdown=True)
        screen.cancel = async_call_later(self._hass, time, job)

    @callback
    def _handle_registry(self, event: Event[er.EventEntityRegistryUpdatedData]) -> None:
        """Follow renamed entities, and displays that were set up again."""
        data: Any = event.data
        entry = er.async_get(self._hass).async_get(data["entity_id"])
        if (entry and entry.device_id in self._linked) or not self._tracked.isdisjoint(
            {data["entity_id"], data.get("old_entity_id")}
        ):
            self.async_start(self._rooms)

    @callback
    def _handle_state(self, event: Event[EventStateChangedData]) -> None:
        entity_id = event.data["entity_id"]
        old, new = event.data["old_state"], event.data["new_state"]
        for screen in self._screens.values():
            if entity_id == screen.device.turn_on:
                if not _is_available(old) and _is_available(new):
                    # Displays start with their screen on.
                    screen.is_off = False
                    self._apply(screen)
            elif entity_id in screen.device.near and screen.room.screen_approach:
                self._handle_approach(screen, was_near=_is_on(old), is_near=_is_on(new))

    def _handle_approach(
        self, screen: _Screen, *, was_near: bool, is_near: bool
    ) -> None:
        if is_near and not was_near:
            self._turn(screen, is_off=False)
        elif was_near and not is_near:
            until = dt_util.utcnow() + LINGER_TIME
            if screen.kept_until is None or screen.kept_until < until:
                self._keep(screen, LINGER_TIME)

    @callback
    def _apply_all(self, *_: Any) -> None:
        for screen in self._screens.values():
            self._apply(screen)

    def _apply(self, screen: _Screen) -> None:
        is_near = screen.room.screen_approach and any(
            _is_on(self._hass.states.get(entity)) for entity in screen.device.near
        )
        is_off = (
            screen.cancel is None and not is_near and self._is_unwanted(screen.room)
        )
        if is_off != screen.is_off:
            self._turn(screen, is_off=is_off)

    def _is_unwanted(self, room: RoomConfig) -> bool:
        """Return if the screen is off unless there is a reason."""
        if room.screen_night:
            now = dt_util.now().strftime("%H:%M")
            begin, end = room.screen_night_from, room.screen_night_until
            if begin <= now < end if begin <= end else now >= begin or now < end:
                return True
        return room.screen_away and self._is_nobody_home()

    def _is_nobody_home(self) -> bool:
        where = {person.state for person in self._hass.states.async_all(PERSON)}
        return bool(where) and where.isdisjoint(
            {STATE_HOME, STATE_UNAVAILABLE, STATE_UNKNOWN}
        )

    def _turn(self, screen: _Screen, *, is_off: bool) -> None:
        """Say it even if nothing changed, as displays also turn off by themselves."""
        button = screen.device.turn_off if is_off else screen.device.turn_on
        if not _is_available(self._hass.states.get(screen.device.turn_on)):
            return
        screen.is_off = is_off
        self._hass.async_create_task(self._async_press(button), "room_panels screen")

    async def _async_press(self, button: str) -> None:
        try:
            await self._hass.services.async_call(
                BUTTON, SERVICE_PRESS, {ATTR_ENTITY_ID: button}, blocking=True
            )
        except HomeAssistantError as err:
            _LOGGER.warning("Cannot switch a screen with %s: %s", button, err)


def _is_available(state: State | None) -> bool:
    # A button that was never pressed is unknown.
    return state is not None and state.state != STATE_UNAVAILABLE


def _is_on(state: State | None) -> bool:
    return state is not None and state.state == STATE_ON


DATA_SCREENS: HassKey[ScreenKeeper] = HassKey(f"{DOMAIN}_screens")
