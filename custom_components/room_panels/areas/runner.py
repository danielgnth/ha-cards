"""Follow schedule boundaries and inputs while the entry is loaded."""

import asyncio
from datetime import UTC, date, datetime, time, timedelta
from hashlib import sha256
import json
from typing import Any, Final, Literal, TypedDict

from homeassistant.const import EVENT_CORE_CONFIG_UPDATE
from homeassistant.core import (
    CALLBACK_TYPE,
    Event,
    EventStateChangedData,
    HomeAssistant,
    callback,
)
from homeassistant.helpers.event import (
    TrackStates,
    async_track_point_in_utc_time,
    async_track_state_change_filtered,
)
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .commands import (
    GRACE,
    Commands,
    Target,
    assigned,
    available,
    controlled,
    preset,
    targets,
)
from .house import (
    House,
    HouseHint,
    ScheduleDay,
    ScheduleKind,
    ScheduleLayer,
    ScheduleNow,
    ScheduleState,
)
from .plugins import Conditions, Plugins
from .schedule import Segment, value_at
from .timetable import Day, boundaries, minute, next_change, projected, resolve

_COMMANDED: Final = (
    "preset_mode",
    "preset_modes",
    "supported_features",
    "temperature",
)
"""Attributes of a device that matter to what it is told."""
HEATING_GRACE: Final = timedelta(days=7)
"""Warming up late is harmless, unlike moving a shutter late."""

type Mode = Literal["start", "baseline", "live"]


class Journal(TypedDict):
    """The last observation, including commands still waiting for a device."""

    house: str
    observed: float
    manual: list[str]
    holds: dict[str, float]
    shutters: dict[str, str | None]
    pending: dict[str, float]
    doors: dict[str, bool]


def _entities(house: House) -> frozenset[str]:
    return frozenset(entity for entity, *_ in assigned(house))


class Runner:
    """One clock and one set of subscriptions for the house."""

    def __init__(
        self, hass: HomeAssistant, plugins: Plugins, hints_changed: CALLBACK_TYPE
    ) -> None:
        """Prepare storage independently of entry reloads."""
        self._hass = hass
        self._plugins = plugins
        self._hints_changed = hints_changed
        self._store = Store[Journal](hass, 1, "room_panels.schedules")
        self._journal: Journal | None = None
        self._commands = Commands(hass, self._remember)
        self._listeners: set[CALLBACK_TYPE] = set()
        self._cancel: CALLBACK_TYPE | None = None
        self._stop_config: CALLBACK_TYPE | None = None
        self._stop_states: CALLBACK_TYPE | None = None
        self._occupied: dict[str, bool] = {}
        self._areas: list[str] = []
        self._house: House
        self._signature = ""
        self.manual: set[str] = set()
        self.in_use: dict[str, bool] = {}
        self.hints: list[HouseHint] = []
        self.state: ScheduleState = {"day": "", "layers": [], "today": [], "now": []}

    async def async_load(self) -> None:
        """Restore overrides before the switch platform starts."""
        self._journal = await self._store.async_load()
        if self._journal:
            self.manual.update(self._journal["manual"])
            self._commands.holds.update(self._journal["holds"])
            self._commands.doors.update(self._journal.get("doors", {}))

    @callback
    def start(self, hass: HomeAssistant) -> None:
        """Wait for platforms and Home Assistant before applying anything."""
        self._stop_config = hass.bus.async_listen(
            EVENT_CORE_CONFIG_UPDATE, self._config
        )
        # The journal decides what is still worth doing.
        self._commands.pending.clear()
        self._run("start", correct=True)

    def stop(self) -> None:
        """Withdraw every listener and queued command."""
        self._clear()
        if self._stop_config:
            self._stop_config()
            self._stop_config = None
        self._commands.stop()
        self._occupied.clear()

    def _clear(self) -> None:
        if self._cancel:
            self._cancel()
            self._cancel = None
        if self._stop_states:
            self._stop_states()
            self._stop_states = None

    def configure(self, house: House, areas: list[str]) -> None:
        """Establish a baseline without moving shutters."""
        saved = getattr(self, "_house", None) is not house
        self._house = house
        self._areas = areas
        self.manual.intersection_update(layer["id"] for layer in self.switches())
        self._run("baseline", correct=saved)

    @property
    def enabled(self) -> bool:
        """Return whether the schedule plugin is on."""
        return "schedules" in self._house["plugins"]

    def switches(self) -> list[ScheduleLayer]:
        """Return the manual layers, including those temporarily disabled."""
        return [
            layer
            for layer in self._house["schedules"]
            if layer["condition"] == {"kind": "manual", "options": {}}
        ]

    def set_manual(self, key: str, *, enabled: bool) -> None:
        """Toggle an override without saving the house."""
        if enabled:
            self.manual.add(key)
        else:
            self.manual.discard(key)
        self._run()

    def occupied(
        self, area: str, *, value: bool | None, baseline: bool = False
    ) -> None:
        """Receive the delayed result directly from presence."""
        if self._occupied.get(area) == value:
            return
        if value is None:
            self._occupied.pop(area, None)
        else:
            self._occupied[area] = value
        if any(
            (c := layer["condition"])
            and c["kind"] in ("occupied", "unoccupied")
            and c["options"].get("area") == area
            for layer in self._house["schedules"]
        ):
            self._run(
                "baseline" if baseline else "live",
                correct=baseline and value is not None,
            )

    def listen(self, listener: CALLBACK_TYPE) -> CALLBACK_TYPE:
        """Subscribe to changes of the schedule state."""
        self._listeners.add(listener)
        return lambda: self._listeners.discard(listener)

    def resume(self, kind: ScheduleKind, area: str) -> None:
        """End a heating hold now."""
        if kind == "heating" and area in self._commands.holds:
            self._commands.holds[area] = 0
            self._run()

    def preview(
        self, house: House, layers: list[str] | None, day: date
    ) -> list[ScheduleDay]:
        """Resolve an unsaved house, by its conditions unless layers are given."""
        local = datetime.combine(day, time(), dt_util.get_default_time_zone())
        facts = Conditions(
            self._hass, local, self.manual, self._occupied, _entities(house)
        )
        plugins = self._plugins.for_preview(house)
        selected = None if layers is None else set(layers)
        result = resolve(house, self._areas, plugins, facts, selected)
        if selected is None:
            result = projected(house, self._areas, plugins, facts, result)
        return result.only(controlled(house)).export()

    @callback
    def _config(self, _event: Event[Any]) -> None:
        self._run("baseline")

    @callback
    def _tick(self, _now: datetime) -> None:
        self._cancel = None
        self._run()

    @callback
    def _changed(self, event: Event[EventStateChangedData]) -> None:
        old, new = event.data["old_state"], event.data["new_state"]
        if old and new:
            is_commanded = new.entity_id in self._commands.current
            relevant = _COMMANDED if is_commanded else ("message",)
            is_same = (
                available(new) == available(old)
                if is_commanded
                else new.state == old.state
            )
            if is_same and all(
                old.attributes.get(key) == new.attributes.get(key) for key in relevant
            ):
                return
            self._commands.manual_change(old, new)
        self._commands.note_doors()
        self._run()

    def _run(self, mode: Mode = "live", *, correct: bool = False) -> None:
        if not self._stop_config:
            return
        self._clear()
        now = dt_util.utcnow()
        local = dt_util.as_local(now)
        enabled = self.enabled
        if mode != "live":
            data = [
                self._house,
                sorted(self._areas),
                str(local.tzinfo),
                self._hass.config.latitude,
                self._hass.config.longitude,
                self._hass.config.elevation,
            ]
            self._signature = sha256(
                json.dumps(data, sort_keys=True).encode()
            ).hexdigest()
        facts = Conditions(
            self._hass, local, self.manual, self._occupied, _entities(self._house)
        )
        day = (
            resolve(self._house, self._areas, self._plugins, facts)
            if enabled
            else Day([], {})
        )
        self.in_use = facts.in_use
        expired = {
            area for area, end in self._commands.holds.items() if end <= now.timestamp()
        }
        for area in expired:
            del self._commands.holds[area]
        values = {
            key: part.value if (part := value_at(parts, minute(local))) else None
            for key, parts in day.bars.items()
        }
        desired = targets(self._house, values)
        edges = self._edges(desired, facts, expired, mode=mode, correct=correct)
        self._commands.update(desired, edges)
        self._publish(day, facts)
        if enabled:
            self._watch(day, facts, desired)

    def _remember(self) -> asyncio.Task[None] | None:
        now = dt_util.utcnow()
        record: Journal = {
            "house": self._signature,
            "observed": now.timestamp(),
            "manual": sorted(self.manual),
            "holds": self._commands.holds.copy(),
            "shutters": {
                entity: target.value
                for entity, target in self._commands.current.items()
                if target.kind == "shutters"
            },
            "pending": self._commands.pending.copy(),
            "doors": self._commands.doors.copy(),
        }
        if not self._journal or record != {
            **self._journal,
            "observed": record["observed"],
        }:
            self._journal = record
            return self._hass.async_create_task(self._store.async_save(record))
        return None

    def _edges(
        self,
        desired: dict[str, Target],
        facts: Conditions,
        expired: set[str],
        *,
        mode: Mode,
        correct: bool,
    ) -> dict[str, float]:
        now = facts.now.astimezone(UTC)
        result = (
            self._catch_up(desired, now, facts.boundaries) if mode == "start" else {}
        )
        for entity, target in desired.items():
            previous = self._commands.current.get(entity)
            if target.value is None:
                continue
            if (target.kind == "heating" and (correct or target.area in expired)) or (
                mode == "live" and previous != target
            ):
                grace = HEATING_GRACE if target.kind == "heating" else GRACE
                result[entity] = (now + grace).timestamp()
        return result

    def _catch_up(
        self, desired: dict[str, Target], now: datetime, dates: set[datetime]
    ) -> dict[str, float]:
        """Require evidence of a missed edge under the same configuration."""
        saved = self._journal
        if not saved or saved["house"] != self._signature:
            return {}
        # Replay the short offline window once for all shutters.
        points = {point for point in dates if now - GRACE < point <= now}
        minute_start = now.replace(second=0, microsecond=0)
        points.update(
            minute_start - timedelta(minutes=i)
            for i in range(GRACE // timedelta(minutes=1))
        )
        shutters = {
            entity: target
            for entity, target in desired.items()
            if target.kind == "shutters" and entity in saved["shutters"]
        }
        result = {}
        for point in sorted(points, reverse=True):
            if point.timestamp() <= saved["observed"]:
                break
            before = dt_util.as_local(point - timedelta(microseconds=1))
            bars = self._bars(before)
            for entity, target in shutters.items():
                part = value_at(bars[target.area, target.kind], minute(before))
                if entity not in result and (part.value if part else None) != (
                    target.value
                ):
                    result[entity] = (point + GRACE).timestamp()
        waiting = {
            entity: until
            for entity, until in saved["pending"].items()
            if entity in shutters
            and entity not in result
            and until > now.timestamp()
            and saved["shutters"][entity] == shutters[entity].value
        }
        if waiting:
            since = datetime.fromtimestamp(saved["observed"], UTC)
            steady = self._steady({e: shutters[e] for e in waiting}, since, now)
            result.update({e: waiting[e] for e in steady})
        return result

    def _bars(self, local: datetime) -> dict[tuple[str, ScheduleKind], list[Segment]]:
        facts = Conditions(
            self._hass, local, self.manual, self._occupied, _entities(self._house)
        )
        return resolve(self._house, self._areas, self._plugins, facts).bars

    def _steady(
        self, targets: dict[str, Target], since: datetime, now: datetime
    ) -> set[str]:
        """Return those for which nothing else applied in between, at any boundary."""
        result = set(targets)
        moment = since
        while result and moment < now:
            local = dt_util.as_local(moment)
            facts = Conditions(
                self._hass, local, self.manual, self._occupied, _entities(self._house)
            )
            bars = resolve(self._house, self._areas, self._plugins, facts).bars
            for entity in tuple(result):
                target = targets[entity]
                part = value_at(bars[target.area, target.kind], minute(local))
                if not part or part.value != target.value:
                    result.discard(entity)
            minutes = {
                m
                for parts in bars.values()
                for part in parts
                for m in (part.begin, part.end)
            }
            points = boundaries(local, minutes) | facts.boundaries
            moment = min(point for point in points if point > moment)
        return result

    def _watch(self, day: Day, facts: Conditions, desired: dict[str, Target]) -> None:
        watched = TrackStates(
            all_states=False,
            entities=facts.entities.union(
                desired, *(target.doors for target in desired.values())
            ),
            domains=facts.domains,
        )
        self._stop_states = async_track_state_change_filtered(
            self._hass, watched, self._changed
        ).async_remove
        minutes = {
            m
            for parts in day.bars.values()
            for part in parts
            for m in (part.begin, part.end)
        }
        points = boundaries(facts.now, minutes) | facts.boundaries
        points.update(
            datetime.fromtimestamp(end, UTC) for end in self._commands.holds.values()
        )
        soonest = min(point for point in points if point > facts.now.astimezone(UTC))
        self._cancel = async_track_point_in_utc_time(self._hass, self._tick, soonest)

    def _publish(self, day: Day, facts: Conditions) -> None:
        today = (
            projected(self._house, self._areas, self._plugins, facts, day)
            if self.enabled
            else day
        )
        wanted = controlled(self._house)
        day, today = day.only(wanted), today.only(wanted)
        state: ScheduleState = {
            "day": facts.now.date().isoformat(),
            "layers": [layer["id"] for layer in day.layers],
            "today": today.export(),
            "now": self._now(day, today, facts.now),
        }
        if state != self.state:
            self.state = state
            for listener in tuple(self._listeners):
                listener()
        hints = self._commands.hints()
        if hints != self.hints:
            self.hints = hints
            self._hints_changed()

    def _now(self, day: Day, today: Day, now: datetime) -> list[ScheduleNow]:
        result = []
        at = minute(now)
        for (area, kind), parts in day.bars.items():
            hold = self._commands.holds.get(area) if kind == "heating" else None
            configured = kind == "in_use" and "in_use" in self._house["areas"].get(
                area, {}
            )
            if not parts and not today.bars[area, kind] and not hold and not configured:
                continue
            part = value_at(parts, at)
            item: ScheduleNow = {
                "area": area,
                "kind": kind,
                "value": part.value if part else ("on" if kind == "in_use" else None),
                "layer": part.layer if part else None,
                "reason": "not_in_use" if part and part.layer is None else "schedule",
                "until": next_change(now, today.bars[area, kind]),
            }
            if hold:
                entity = (
                    self._house["areas"]
                    .get(area, {})
                    .get("heating", {})
                    .get("climate", "")
                )
                state = self._hass.states.get(entity)
                item["reason"] = "by_hand"
                item["value"] = preset(state) if state else None
                item["layer"] = None
                item["until"] = datetime.fromtimestamp(hold, now.tzinfo).isoformat()
            result.append(item)
        return result
