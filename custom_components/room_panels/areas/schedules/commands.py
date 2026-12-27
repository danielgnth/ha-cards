"""Translate schedule edges into device commands."""

import asyncio
from asyncio import sleep
from collections.abc import AsyncIterator, Callable, Iterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import timedelta
import logging
from typing import Any, Literal

from custom_components.room_panels.areas.heating.state import Heating
from custom_components.room_panels.areas.heating.thermostat import Action
from custom_components.room_panels.areas.house.model import (
    House,
    HouseHint,
    ScheduleKind,
)
from homeassistant.components.cover import CoverEntityFeature
from homeassistant.core import Context, HomeAssistant, State
from homeassistant.util import dt as dt_util

_LOGGER = logging.getLogger(__name__)
GRACE = timedelta(minutes=10)
FULLY_OPEN = 100
_TOLERANCE = 2
_DOOR_WAIT = timedelta(days=1)
_PAUSE = 0.3
_MOVES = (
    CoverEntityFeature.SET_POSITION | CoverEntityFeature.OPEN | CoverEntityFeature.CLOSE
)


@dataclass(frozen=True, slots=True)
class Target:
    """The schedule controlling one physical entity."""

    area: str
    kind: ScheduleKind
    value: str | None
    doors: frozenset[str] = frozenset()
    """Contacts of the doors behind a shutter."""


def assigned(house: House) -> Iterator[tuple[str, str, ScheduleKind, str]]:
    """Yield each entity with its area, its kind and the contact of its door."""
    if "heating" in house["plugins"]:
        for area, settings in house["areas"].items():
            entity = settings.get("heating", {}).get("climate", "")
            if entity.startswith("climate."):
                yield entity, area, "heating", ""
    if "openings" in house["plugins"]:
        for opening in house["openings"]:
            entity = opening.get("shutter", "")
            if opening["area"] and entity.startswith("cover."):
                door = opening.get("contact", "") if opening["kind"] == "door" else ""
                yield entity, opening["area"], "shutters", door
                if opening["kind"] == "door" and (
                    other := opening.get("second_contact")
                ):
                    yield entity, opening["area"], "shutters", other


def controlled(house: House) -> set[tuple[str, ScheduleKind]]:
    """Return where a schedule has something to command."""
    return {(area, kind) for _, area, kind, _ in assigned(house)}


def targets(
    house: House, values: dict[tuple[str, ScheduleKind], str | None]
) -> dict[str, Target]:
    """Only address known areas, skipping conflicting assignments."""
    found: dict[str, Target] = {}
    owners: dict[str, str] = {}
    conflicts = set()
    for entity, area, kind, door in assigned(house):
        if owners.setdefault(entity, area) != area:
            conflicts.add(entity)
        if (area, kind) not in values:
            continue
        doors = frozenset({door} if door else ())
        if other := found.get(entity):
            doors |= other.doors
        found[entity] = Target(area, kind, values[area, kind], doors)
    return {key: value for key, value in found.items() if key not in conflicts}


def available(state: State | None) -> bool:
    """Ignore startup placeholders and unavailable devices."""
    return (
        state is not None
        and state.state not in ("unknown", "unavailable")
        and not state.attributes.get("restored")
    )


def is_there(state: State, position: int) -> bool:
    """Spare a shutter a command that would not move it. Many stop a little off."""
    current = state.attributes.get("current_position")
    if isinstance(current, (int, float)):
        return abs(current - position) <= _TOLERANCE
    return state.state == "closed" and position == 0


def _position(value: str | None) -> int | None:
    if (
        not value
        or len(value) > len(str(FULLY_OPEN))
        or not value.isascii()
        or not value.isdecimal()
    ):
        return None
    position = int(value)
    return position if position <= FULLY_OPEN else None


def _service(state: State, target: Target) -> tuple[str, dict[str, Any]] | None:
    features = state.attributes.get("supported_features", 0)
    position = _position(target.value)
    if not isinstance(features, int) or position is None or is_there(state, position):
        return None
    if features & CoverEntityFeature.SET_POSITION:
        return "set_cover_position", {"position": position}
    if position == FULLY_OPEN:
        return "open_cover", {}
    if position == 0:
        return "close_cover", {}
    return None


class Commands:
    """Keep only still applicable edges while a bridge or device is busy."""

    def __init__(
        self,
        hass: HomeAssistant,
        changed: Callable[[], asyncio.Task[None] | None],
        presets_changed: Callable[[], None],
    ) -> None:
        """Prepare a single queue for all shutters."""
        self.hass = hass
        self._changed = changed
        self._writing: asyncio.Task[None] | None = None
        self.current: dict[str, Target] = {}
        self.pending: dict[str, float] = {}
        self.heating = Heating(hass, presets_changed, self.saved)
        self._tasks: dict[asyncio.Task[None], str] = {}
        self._queued: dict[str, Target] = {}
        self._sent: dict[str, Target] = {}
        """Calls that are on their way. They are neither stopped nor repeated."""
        self.doors: dict[str, bool] = {}
        """Whether each door was open when its contact last knew."""
        self.defer: Callable[[str, int], bool] | None = None
        self._bridge = asyncio.Lock()
        self._ready = 0.0

    async def saved(self) -> None:
        """Wait until what has just been decided is written down."""
        await asyncio.sleep(0)
        if self._writing:
            await asyncio.shield(self._writing)

    def stop(self) -> None:
        """Cancel queued work on unload. It stays pending."""
        for task, entity in self._tasks.items():
            if entity not in self._sent:
                task.cancel()
        self._queued.clear()

    def _accepts(self, state: State | None, target: Target) -> bool:
        if not state or not available(state):
            return False
        if target.kind == "heating":
            return self.heating.device(target.area, state).problem is None
        features = state.attributes.get("supported_features")
        return isinstance(features, int) and bool(features & _MOVES)

    def hints(self) -> list[HouseHint]:
        """Report unsupported presets while they apply."""
        return [
            {"kind": "preset_missing", "subject": entity, "area": target.area}
            for entity, target in self.current.items()
            if target.kind == "heating"
            and target.value
            and (state := self.hass.states.get(entity))
            and available(state)
            and target.value.casefold() != "off"
            and not (device := self.heating.device(target.area, state)).native(
                target.value
            )
            and device.degrees(target.value) is None
        ]

    def update(self, desired: dict[str, Target], edges: dict[str, float]) -> None:
        """Discard superseded commands before queuing any new ones."""
        now = dt_util.utcnow().timestamp()
        self.pending = {
            entity: until
            for entity, until in self.pending.items()
            if until > now
            and entity in desired
            and desired[entity] == self.current.get(entity)
        }
        # Keep identity only for uninterrupted edges, even through A -> B -> A.
        for entity, target in desired.items():
            if (
                entity not in edges or entity in self._sent
            ) and target == self.current.get(entity):
                desired[entity] = self.current[entity]
        self.current = desired
        self.pending.update(edges)
        self._sent = {
            entity: target
            for entity, target in self._sent.items()
            if desired.get(entity) == target
        }
        self.note_doors()
        ready = []
        for entity, until in self.pending.copy().items():
            target = desired[entity]
            decision = self._decision(entity, target)
            if decision == "done":
                del self.pending[entity]
            elif decision == "wait":
                if until <= now + GRACE.total_seconds():
                    self.pending[entity] = now + _DOOR_WAIT.total_seconds()
            elif (
                self._accepts(self.hass.states.get(entity), target)
                and self._queued.get(entity) is not target
                and entity not in self._sent
            ):
                self._queued[entity] = target
                ready.append(entity)
        self._writing = self._changed() or self._writing
        for entity in ready:
            task = self.hass.async_create_task(self._send(entity, desired[entity]))
            self._tasks[task] = entity
            task.add_done_callback(self._tasks.pop)

    def note_doors(self) -> None:
        """Remember what the contacts say, for when they do not know."""
        for target in self.current.values():
            for door in target.doors:
                contact = self.hass.states.get(door)
                if contact and contact.state in ("on", "off"):
                    self.doors[door] = contact.state == "on"

    def _decision(self, entity: str, target: Target) -> Literal["done", "wait", "send"]:
        """Check both when queuing and when the bridge is ready."""
        if target.value is None:
            return "done"
        if target.kind == "heating":
            return "done" if target.area in self.heating.paused else "send"
        position = _position(target.value)
        if position is None or (self.defer and self.defer(entity, position)):
            return "done"
        return "wait" if self._locks_out(entity, target, position) else "send"

    def _locks_out(self, entity: str, target: Target, position: int) -> bool:
        """Never lower a shutter while its door is open. Somebody may be outside."""
        if position == FULLY_OPEN:
            return False
        # A door that nobody has ever heard of may be open.
        if not any(self.doors.get(door, True) for door in target.doors):
            return False
        state = self.hass.states.get(entity)
        current = state.attributes.get("current_position") if state else None
        return not isinstance(current, (int, float)) or position < current

    async def _send(self, entity: str, target: Target) -> None:
        """Keep a command pending until it is through, so that a reload repeats it."""
        is_done = await self._take_turn(entity, target)
        if self._queued.get(entity) is target:
            del self._queued[entity]
        if is_done and self.current.get(entity) == target:
            self.pending.pop(entity, None)
            self._changed()

    async def _take_turn(self, entity: str, target: Target) -> bool:
        if target.kind == "shutters":
            if self._writing:
                await asyncio.shield(self._writing)
            async with self.turn():
                return await self._call(entity, target)
        return await self._call(entity, target)

    @asynccontextmanager
    async def turn(self) -> AsyncIterator[None]:
        """Share one radio bridge between schedules and airing."""
        async with self._bridge:
            if (delay := self._ready - self.hass.loop.time()) > 0:
                await sleep(delay)
            try:
                yield
            finally:
                self._ready = self.hass.loop.time() + _PAUSE

    async def move(self, state: State, position: int) -> bool:
        """Send an unscheduled move inside the caller's turn."""
        target = Target("", "shutters", str(position))
        if not self._accepts(state, target):
            return False
        action = _service(state, target)
        return bool(action and await self._invoke(state, target, action))

    async def _call(self, entity: str, target: Target) -> bool:
        """Return whether nothing is left to do, also because it is too late."""
        now = dt_util.utcnow()
        if (
            now.timestamp() >= self.pending.get(entity, 0)
            or self.current.get(entity) is not target
        ):
            return True
        decision = self._decision(entity, target)
        if decision == "done":
            return True
        state = self.hass.states.get(entity)
        if decision == "wait":
            self.pending[entity] = (now + _DOOR_WAIT).timestamp()
            return False
        if not state or not self._accepts(state, target):
            return False
        if target.kind == "heating":
            device = self.heating.device(target.area, state)
            calls = device.actions(target.value or "", self.heating.restart.get(entity))
        else:
            calls = [call] if (call := _service(state, target)) else []
        if not calls:
            return True
        self._sent[entity] = target
        try:
            for action in calls:
                if self.current.get(entity) is not target:
                    break
                if not await self._invoke(state, target, action):
                    break
        finally:
            sent = self._sent.pop(entity, None)
        return sent is target

    async def _invoke(self, state: State, target: Target, action: Action) -> bool:
        entity = state.entity_id
        service, data = action
        context = Context()
        if target.kind == "heating":
            device = self.heating.device(target.area)
            if device.problem or target.area in self.heating.paused:
                return False
            self.heating.expect(entity, context.id, action, device)
            self._changed()
        try:
            await self.hass.services.async_call(
                state.domain,
                service,
                {"entity_id": entity, **data},
                blocking=True,
                context=context,
            )
        except Exception:
            if service == "turn_off" or data.get("hvac_mode") == "off":
                self.heating.restart.pop(entity, None)
            _LOGGER.exception("Schedule failed to call %s for %s", service, entity)
            return False
        return True
