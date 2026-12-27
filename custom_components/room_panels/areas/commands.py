"""Translate schedule edges into device commands."""

import asyncio
from asyncio import sleep
from collections import deque
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import timedelta
import logging
from typing import Any

from homeassistant.components.climate import ClimateEntityFeature
from homeassistant.components.cover import CoverEntityFeature
from homeassistant.core import Context, HomeAssistant, State
from homeassistant.util import dt as dt_util

from .house import House, HouseHint, ScheduleKind

_LOGGER = logging.getLogger(__name__)
GRACE = timedelta(minutes=10)
BY_HAND = timedelta(hours=2)
_REPORT_DELAY = timedelta(minutes=2)
_OPEN = 100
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
            if entity.startswith("cover."):
                door = opening.get("contact", "") if opening["kind"] == "door" else ""
                yield entity, opening["area"], "shutters", door


def controlled(house: House) -> set[tuple[str, ScheduleKind]]:
    """Return where a schedule has something to command."""
    return {(area, kind) for _, area, kind, _ in assigned(house)}


def targets(
    house: House, values: dict[tuple[str, ScheduleKind], str | None]
) -> dict[str, Target]:
    """Only address known areas, skipping conflicting assignments."""
    found: dict[str, Target] = {}
    conflicts = set()
    for entity, area, kind, door in assigned(house):
        if (area, kind) not in values:
            continue
        doors = frozenset({door} if door else ())
        if other := found.get(entity):
            doors |= other.doors
            if other.area != area:
                conflicts.add(entity)
        found[entity] = Target(area, kind, values[area, kind], doors)
    return {key: value for key, value in found.items() if key not in conflicts}


def available(state: State | None) -> bool:
    """Ignore startup placeholders and unavailable devices."""
    return (
        state is not None
        and state.state not in ("unknown", "unavailable")
        and not state.attributes.get("restored")
    )


def preset(state: State) -> str | None:
    """Read the current preset, if any."""
    value = state.attributes.get("preset_mode")
    return value if isinstance(value, str) else None


def _match(state: State, value: str) -> str | None:
    modes = state.attributes.get("preset_modes")
    if not isinstance(modes, (list, tuple)):
        return None
    return next(
        (
            mode
            for mode in modes
            if isinstance(mode, str) and mode.casefold() == value.casefold()
        ),
        None,
    )


def _accepts(state: State | None, target: Target) -> bool:
    """Return whether a device is there, and knows by now what it can do."""
    if not state or not available(state):
        return False
    features = state.attributes.get("supported_features")
    if not isinstance(features, int):
        return False
    if target.kind == "shutters":
        return bool(features & _MOVES)
    return bool(
        features & ClimateEntityFeature.PRESET_MODE
        and target.value
        and _match(state, target.value)
    )


def _is_there(state: State, position: int) -> bool:
    """Spare a shutter a command that would not move it. Many stop a little off."""
    current = state.attributes.get("current_position")
    if isinstance(current, (int, float)):
        return abs(current - position) <= _TOLERANCE
    return state.state == "closed" and position == 0


def _service(state: State, target: Target) -> tuple[str, dict[str, Any]] | None:
    features = state.attributes.get("supported_features", 0)
    value = target.value
    if not value or not isinstance(features, int):
        return None
    if target.kind == "heating":
        mode = _match(state, value)
        if (
            mode
            and features & ClimateEntityFeature.PRESET_MODE
            and (preset(state) or "").casefold() != mode.casefold()
        ):
            return "set_preset_mode", {"preset_mode": mode}
        return None
    if not value.isascii() or not value.isdecimal() or len(value) > len(str(_OPEN)):
        return None
    position = int(value)
    if position > _OPEN or _is_there(state, position):
        return None
    if features & CoverEntityFeature.SET_POSITION:
        return "set_cover_position", {"position": position}
    if position == _OPEN:
        return "open_cover", {}
    if position == 0:
        return "close_cover", {}
    return None


class Commands:
    """Keep only still applicable edges while a bridge or device is busy."""

    def __init__(
        self, hass: HomeAssistant, changed: Callable[[], asyncio.Task[None] | None]
    ) -> None:
        """Prepare a single queue for all shutters."""
        self.hass = hass
        self._changed = changed
        self._writing: asyncio.Task[None] | None = None
        self.current: dict[str, Target] = {}
        self.pending: dict[str, float] = {}
        self.holds: dict[str, float] = {}
        self._reports: deque[tuple[str, str, str, float]] = deque(maxlen=256)
        self._tasks: dict[asyncio.Task[None], str] = {}
        self._queued: dict[str, Target] = {}
        self._sent: dict[str, Target] = {}
        """Calls that are on their way. They are neither stopped nor repeated."""
        self.doors: dict[str, bool] = {}
        """Whether each door was open when its contact last knew."""
        self._bridge = asyncio.Lock()
        self._ready = 0.0

    def stop(self) -> None:
        """Cancel queued work on unload. It stays pending."""
        for task, entity in self._tasks.items():
            if entity not in self._sent:
                task.cancel()
        self._queued.clear()

    def manual_change(self, old: State, new: State) -> None:
        """Recognize even delayed echoes from integrations that drop context."""
        entity = new.entity_id
        target = self.current.get(entity)
        if (
            not target
            or target.value is None
            or target.kind != "heating"
            or not available(old)
            or not available(new)
            # It is only just finding out what it has.
            or not old.attributes.get("preset_modes")
        ):
            return
        mode = (preset(new) or "").casefold()
        now = dt_util.utcnow()
        if mode == (preset(old) or "").casefold():
            # A thermostat may change its target by itself, but not in somebody's name.
            is_turned = old.attributes.get("temperature") != new.attributes.get(
                "temperature"
            )
            is_continued = target.area in self.holds and mode in ("", "none")
            if is_turned and (new.context.user_id or is_continued):
                self.holds[target.area] = (now + BY_HAND).timestamp()
            return
        for key, source, expected, expires in self._reports:
            if source != entity or mode != expected:
                continue
            if key in (new.context.id, new.context.parent_id):
                return
            if not new.context.user_id and now.timestamp() < expires:
                return
        self.holds[target.area] = (now + BY_HAND).timestamp()

    def hints(self) -> list[HouseHint]:
        """Report unsupported presets while they apply."""
        return [
            {"kind": "preset_missing", "subject": entity, "area": target.area}
            for entity, target in self.current.items()
            if target.kind == "heating"
            and target.value
            and (state := self.hass.states.get(entity))
            and available(state)
            and not _match(state, target.value)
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
            if entity not in edges and target == self.current.get(entity):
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
            if target.value is None or (
                target.kind == "heating" and target.area in self.holds
            ):
                del self.pending[entity]
            elif self._locks_out(entity, target):
                if until <= now + GRACE.total_seconds():
                    self.pending[entity] = now + _DOOR_WAIT.total_seconds()
            elif (
                _accepts(self.hass.states.get(entity), target)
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

    def _locks_out(self, entity: str, target: Target) -> bool:
        """Never lower a shutter while its door is open. Somebody may be outside."""
        if not target.value or target.value == str(_OPEN):
            return False
        # A door that nobody has ever heard of may be open.
        if not any(self.doors.get(door, True) for door in target.doors):
            return False
        state = self.hass.states.get(entity)
        current = state.attributes.get("current_position") if state else None
        return not isinstance(current, (int, float)) or not (
            target.value.isdecimal() and int(target.value) >= current
        )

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
            async with self._bridge:
                if (delay := self._ready - self.hass.loop.time()) > 0:
                    await sleep(delay)
                is_done = await self._call(entity, target)
                self._ready = self.hass.loop.time() + _PAUSE
                return is_done
        return await self._call(entity, target)

    async def _call(self, entity: str, target: Target) -> bool:
        """Return whether nothing is left to do, also because it is too late."""
        now = dt_util.utcnow()
        if (
            now.timestamp() >= self.pending.get(entity, 0)
            or self.current.get(entity) is not target
            or (target.kind == "heating" and target.area in self.holds)
        ):
            return True
        state = self.hass.states.get(entity)
        if self._locks_out(entity, target):
            self.pending[entity] = (now + _DOOR_WAIT).timestamp()
            return False
        if not state or not _accepts(state, target):
            return False
        if not (call := _service(state, target)):
            return True
        service, data = call
        context = Context()
        if target.kind == "heating":
            self._reports.append(
                (
                    context.id,
                    entity,
                    data["preset_mode"].casefold(),
                    (now + _REPORT_DELAY).timestamp(),
                )
            )
        self._sent[entity] = target
        try:
            await self.hass.services.async_call(
                state.domain,
                service,
                {"entity_id": entity, **data},
                blocking=True,
                context=context,
            )
        except Exception:
            _LOGGER.exception("Schedule failed to call %s for %s", service, entity)
        # Something else may apply by now, and the same again after that.
        return self._sent.pop(entity, None) is target
