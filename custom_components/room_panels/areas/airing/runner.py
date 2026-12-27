"""Raise a shutter for airing and restore it after the last sash closes."""

import asyncio
from collections import defaultdict
from datetime import datetime
from typing import TypedDict

from custom_components.room_panels.areas.house.model import House
from custom_components.room_panels.areas.schedules.commands import (
    FULLY_OPEN,
    GRACE,
    Commands,
    available,
    is_there,
)
from homeassistant.core import (
    CALLBACK_TYPE,
    Event,
    EventStateChangedData,
    HomeAssistant,
    State,
    callback,
)
from homeassistant.helpers.event import async_call_later, async_track_state_change_event
from homeassistant.helpers.storage import Store


class Cycle(TypedDict):
    """What still belongs to this shutter after a restart."""

    contacts: list[str]
    position: int | None
    manual: bool


def _position(state: State | None) -> int | None:
    if not state or not available(state):
        return None
    value = state.attributes.get("current_position")
    if isinstance(value, (int, float)) and 0 <= value <= FULLY_OPEN:
        return round(value)
    return {"closed": 0, "open": FULLY_OPEN}.get(state.state)


def _up(state: State) -> bool:
    return is_there(state, FULLY_OPEN) or _position(state) == FULLY_OPEN


def _bindings(house: House) -> tuple[dict[str, set[str]], dict[str, set[str]]]:
    links: defaultdict[str, set[str]] = defaultdict(set)
    doors: defaultdict[str, set[str]] = defaultdict(set)
    if {"openings", "airing"}.issubset(house["plugins"]):
        for opening in house["openings"]:
            shutter = opening.get("shutter", "")
            if not shutter.startswith("cover."):
                continue
            for contact in (opening.get("contact"), opening.get("second_contact")):
                if contact:
                    if not opening.get("stays_shut"):
                        links[shutter].add(contact)
                    if opening["kind"] == "door":
                        doors[shutter].add(contact)
    return links, doors


class Airing:
    """Track real contact edges independently of whether schedules are enabled."""

    def __init__(self, hass: HomeAssistant, commands: Commands) -> None:
        """Share the bridge and take over scheduled moves while airing."""
        self._hass = hass
        self._commands = commands
        self._store = Store[dict[str, Cycle]](hass, 1, "room_panels.airing")
        self._cycles: dict[str, Cycle] = {}
        self._links: dict[str, list[str]] = {}
        self._doors: dict[str, set[str]] = {}
        self._watch: dict[str, set[str]] = {}
        self._stop: CALLBACK_TYPE | None = None
        self._running = False
        self._open: set[str] = set()
        self._late: set[str] = set()
        """Were on their way when the window opened. Where to is not known."""
        self._travel: dict[str, CALLBACK_TYPE] = {}
        self._waiting: dict[str, asyncio.Task[None]] = {}
        self._writing: asyncio.Task[None] | None = None

    async def async_load(self) -> None:
        """Read before subscribing, so a first report cannot start a cycle."""
        self._cycles = await self._store.async_load() or {}

    def _save(self) -> None:
        snapshot = {key: cycle.copy() for key, cycle in self._cycles.items()}
        self._writing = self._hass.async_create_task(self._store.async_save(snapshot))

    def configure(self, house: House) -> None:
        """Do not restore an old position to a newly assigned shutter."""
        links, doors = _bindings(house)
        self._links = {key: sorted(ids) for key, ids in links.items()}
        self._doors = doors
        for shutter, cycle in list(self._cycles.items()):
            if self._links.get(shutter) != cycle["contacts"]:
                self._forget(shutter)
        if self._running:
            self._listen()

    @callback
    def start(self, _hass: HomeAssistant) -> None:
        """Resume only known cycles. Never open at startup."""
        self._running = True
        self._commands.defer = self._defer
        self._listen()

    def stop(self) -> None:
        """Invalidate queued calls without cancelling a service in progress."""
        self._running = False
        self._commands.defer = None
        self._waiting.clear()
        for cancel in self._travel.values():
            cancel()
        self._travel.clear()
        if self._stop:
            self._stop()
            self._stop = None

    def _listen(self) -> None:
        if self._stop:
            self._stop()
            self._stop = None
        watch: defaultdict[str, set[str]] = defaultdict(set)
        for shutter, contacts in self._links.items():
            for entity in (shutter, *contacts, *self._doors[shutter]):
                watch[entity].add(shutter)
        self._watch = watch
        self._late.clear()
        self._open = {
            entity for entity in watch if self._hass.states.is_state(entity, "on")
        }
        if watch:
            self._stop = async_track_state_change_event(
                self._hass, watch, self._changed
            )
        for shutter in list(self._cycles):
            self._check(shutter)

    def _defer(self, shutter: str, position: int) -> bool:
        cycle = self._cycles.get(shutter)
        # What was moved by hand is left to the schedules, as without airing.
        if not cycle or cycle["manual"]:
            return False
        cycle["position"] = None if position == FULLY_OPEN else position
        self._save()
        return True

    def _forget(self, shutter: str) -> None:
        self._settled(shutter)
        self._waiting.pop(shutter, None)
        del self._cycles[shutter]
        self._save()

    @callback
    def _changed(self, event: Event[EventStateChangedData]) -> None:
        entity = event.data["entity_id"]
        old, new = event.data["old_state"], event.data["new_state"]
        for shutter in self._watch.get(entity, ()):
            if shutter in self._cycles:
                self._check(shutter)
            elif entity == shutter:
                self._catch_up(shutter)
            elif (
                entity in self._links[shutter]
                and old
                and new
                and available(old)
                and available(new)
                and self._open.isdisjoint(self._links[shutter])
                and old.state == "off"
                and new.state == "on"
            ):
                self._begin(shutter)
        if new and new.state == "on":
            self._open.add(entity)
        elif new and new.state == "off":
            self._open.discard(entity)

    def _catch_up(self, shutter: str) -> None:
        if shutter in self._late:
            self._late.discard(shutter)
            if not self._open.isdisjoint(self._links[shutter]):
                self._begin(shutter)

    def _begin(self, shutter: str) -> None:
        state = self._hass.states.get(shutter)
        if state and state.state in ("opening", "closing"):
            self._late.add(shutter)
            return
        position = _position(state)
        if not state or position is None:
            return
        up = _up(state)
        cycle: Cycle = {
            "contacts": self._links[shutter],
            "position": None if up else position,
            "manual": False,
        }
        self._cycles[shutter] = cycle
        self._save()
        if not up:
            self._queue(shutter, cycle, start=position)

    def _all_closed(self, shutter: str) -> bool:
        return all(
            (state := self._hass.states.get(entity))
            and available(state)
            and state.state == "off"
            for entity in (*self._links[shutter], *self._doors[shutter])
        )

    def _settled(self, shutter: str) -> None:
        if cancel := self._travel.pop(shutter, None):
            cancel()

    def _check(self, shutter: str) -> None:
        cycle = self._cycles[shutter]
        state = self._hass.states.get(shutter)
        if state and available(state) and not cycle["manual"]:
            if _up(state) and state.state != "closing":
                self._settled(shutter)
            elif state.state == "closing" or (
                shutter not in self._travel
                and shutter not in self._waiting
                and state.state != "opening"
            ):
                cycle["manual"] = True
                self._save()
        if not self._all_closed(shutter):
            return
        if cycle["manual"] or cycle["position"] is None:
            self._forget(shutter)
        elif state and available(state) and _up(state):
            self._queue(shutter, cycle)

    def _queue(self, shutter: str, cycle: Cycle, *, start: int | None = None) -> None:
        if shutter not in self._waiting:
            self._waiting[shutter] = self._hass.async_create_task(
                self._move(shutter, cycle, start=start), eager_start=False
            )

    async def _move(
        self, shutter: str, cycle: Cycle, *, start: int | None = None
    ) -> None:
        if self._writing:
            await asyncio.shield(self._writing)
        async with self._commands.turn():
            if self._waiting.get(shutter) is not asyncio.current_task():
                return
            del self._waiting[shutter]
            state = self._hass.states.get(shutter)
            if start is not None:
                if state and available(state) and _position(state) != start:
                    cycle["manual"] = True
                    self._save()
                await self._raise(shutter, cycle, state)
            elif self._all_closed(shutter) and state and available(state):
                position = cycle["position"]
                self._forget(shutter)
                if position is not None and _up(state) and not cycle["manual"]:
                    await self._commands.move(state, position)

    async def _raise(self, shutter: str, cycle: Cycle, state: State | None) -> None:
        """Check again after waiting for another motor on the bridge."""
        if (
            not state
            or not available(state)
            or not any(
                self._hass.states.is_state(key, "on") for key in cycle["contacts"]
            )
        ):
            self._forget(shutter)
            return
        if cycle["manual"] or _up(state):
            self._check(shutter)
            return

        @callback
        def expired(_now: datetime) -> None:
            # A stopped motor must not block all later schedules.
            self._travel.pop(shutter, None)
            self._check(shutter)

        self._travel[shutter] = async_call_later(self._hass, GRACE, expired)
        sent = await self._commands.move(state, FULLY_OPEN)
        if not sent and self._cycles.get(shutter) is cycle:
            self._forget(shutter)
