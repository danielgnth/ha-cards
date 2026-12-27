"""Follow schedule boundaries and inputs while the entry is loaded."""

import asyncio
from dataclasses import replace
from datetime import UTC, date, datetime, time, timedelta
from hashlib import sha256
import json
from typing import Any, Final, Literal, TypedDict

from custom_components.room_panels.areas.heating.state import Memory
from custom_components.room_panels.areas.house.model import (
    House,
    HouseHint,
    ScheduleDay,
    ScheduleKind,
    ScheduleLayer,
    ScheduleNow,
    ScheduleState,
    ThermostatHold,
    ThermostatSchedule,
)
from custom_components.room_panels.areas.plugins.base import Conditions, Plugins
from homeassistant.const import EVENT_CORE_CONFIG_UPDATE
from homeassistant.core import (
    CALLBACK_TYPE,
    Event,
    EventStateChangedData,
    HomeAssistant,
    State,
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
    targets,
)
from .forecast import Forecast, effective, upcoming
from .schedule import Segment, Subject, row_for, value_at
from .timetable import Day, boundaries, minute, next_change, projected, resolve

_COMMANDED: Final = (
    "preset_mode",
    "preset_modes",
    "supported_features",
    "temperature",
    "hvac_modes",
    "requested_state",
    "preset_temperatures",
    "window_manager",
    "timed_preset_manager",
    "specific_states",
    "hvac_off_reason",
    "is_ready",
    "restored",
    "target_temp_step",
    "min_temp",
    "max_temp",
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
    holds: dict[str, ThermostatHold | float]
    heating: Memory
    shutters: dict[str, str | None]
    pending: dict[str, float]
    doors: dict[str, bool]


def _entities(house: House) -> frozenset[str]:
    return frozenset(entity for entity, *_ in assigned(house))


def scheduled(house: House) -> set[tuple[str, ScheduleKind]]:
    """Include inactive overrides but omit areas with no applicable row."""
    result: set[tuple[str, ScheduleKind]] = set()
    if "schedules" not in house["plugins"]:
        return result
    for area, kind in controlled(house):
        subject = Subject(
            area, [group["id"] for group in house["groups"] if area in group["areas"]]
        )
        for layer in house["schedules"]:
            row = row_for(layer["rows"].get(kind, []), subject)
            if row and any(day["parts"] for day in row["week"]):
                result.add((area, kind))
                break
    return result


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
        self.commands = Commands(hass, self._remember, self._run)
        self.heating = self.commands.heating
        self._planned: dict[str, Target] = {}
        self._observers: set[CALLBACK_TYPE] = set()
        self._days: dict[date, Day] = {}
        self._listeners: set[CALLBACK_TYPE] = set()
        self._cancel: CALLBACK_TYPE | None = None
        self._stop_config: CALLBACK_TYPE | None = None
        self._stop_states: CALLBACK_TYPE | None = None
        self._occupied: dict[str, bool] = {}
        self._areas: list[str] = []
        self._house: House
        self._signature = ""
        self.manual: set[str] = set()
        self.hints: list[HouseHint] = []
        self.state: ScheduleState = {
            "day": "",
            "layers": [],
            "today": [],
            "now": [],
            "presets": [],
        }

    async def async_load(self) -> None:
        """Restore overrides before the switch platform starts."""
        self._journal = await self._store.async_load()
        if self._journal:
            self.manual.update(self._journal["manual"])
            if "heating" in self._journal:
                self.heating.restore(self._journal["heating"])
            for area, hold in self._journal["holds"].items():
                if isinstance(hold, dict):
                    self.heating.holds[area] = hold
                else:
                    until = datetime.fromtimestamp(hold, UTC)
                    self.heating.holds[area] = {
                        "value": "",
                        "until": until.isoformat(),
                        "since": (until - timedelta(hours=2)).isoformat(),
                    }
            self.commands.doors.update(self._journal.get("doors", {}))

    @callback
    def start(self, hass: HomeAssistant) -> None:
        """Wait for platforms and Home Assistant before applying anything."""
        self._stop_config = hass.bus.async_listen(
            EVENT_CORE_CONFIG_UPDATE, self._config
        )
        # The journal decides what is still worth doing.
        if self._journal:
            self.heating.reapply.update(self._journal["pending"])
        self.commands.pending.clear()
        self._run("start", correct=True)

    def stop(self) -> None:
        """Withdraw every listener and queued command."""
        self._clear()
        if self._stop_config:
            self._stop_config()
            self._stop_config = None
        self.commands.stop()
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
        self.heating.house = house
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

    def set_manual(self, key: str, *, enabled: bool) -> bool:
        """Toggle a manual override without saving the house."""
        if not self.enabled or not any(layer["id"] == key for layer in self.switches()):
            return False
        if enabled:
            self.manual.add(key)
        else:
            self.manual.discard(key)
        self._run()
        return True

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
        if kind == "heating" and area in self.heating.holds:
            self.heating.release(area)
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
            is_commanded = new.entity_id in self.commands.current
            relevant = _COMMANDED if is_commanded else ("message",)
            is_same = (
                available(new) == available(old)
                if is_commanded and new.domain != "climate"
                else new.state == old.state
            )
            if is_same and all(
                old.attributes.get(key) == new.attributes.get(key) for key in relevant
            ):
                return
            if (
                target := self._planned.get(new.entity_id)
            ) and target.kind == "heating":
                self._manual(target, old, new)
        self.commands.note_doors()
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
        values = {
            key: part.value if (part := value_at(parts, minute(local))) else None
            for key, parts in day.bars.items()
        }
        desired = targets(self._house, values)
        repriced = self.heating.presets.apply(
            self._house, day.layers, self.heating.paused
        )
        self.heating.reapply.update(
            entity
            for entity, target in desired.items()
            if target.kind == "heating" and target.area in repriced
        )
        self._days.clear()
        self._planned = desired.copy()
        self._apply_holds(desired, now)
        edges = self._edges(desired, facts, mode=mode, correct=correct)
        self.heating.reapply.clear()
        self.commands.update(desired, edges)
        self._publish(day, facts)
        for observer in tuple(self._observers):
            observer()
        if enabled:
            self._watch(day, facts, desired)

    def _remember(self) -> asyncio.Task[None] | None:
        now = dt_util.utcnow()
        record: Journal = {
            "house": self._signature,
            "observed": now.timestamp(),
            "manual": sorted(self.manual),
            "holds": dict(self.heating.holds),
            "heating": self.heating.snapshot(),
            "shutters": {
                entity: target.value
                for entity, target in self.commands.current.items()
                if target.kind == "shutters"
            },
            "pending": self.commands.pending.copy(),
            "doors": self.commands.doors.copy(),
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
        *,
        mode: Mode,
        correct: bool,
    ) -> dict[str, float]:
        now = facts.now.astimezone(UTC)
        result = (
            self._catch_up(desired, now, facts.boundaries) if mode == "start" else {}
        )
        for entity, target in desired.items():
            previous = self.commands.current.get(entity)
            if target.value is None:
                continue
            if (
                target.kind == "heating"
                and target.area in self.heating.holds
                and entity not in self.heating.reapply
            ):
                continue
            if (
                target.kind == "heating" and (correct or entity in self.heating.reapply)
            ) or (mode == "live" and previous != target):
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
                desired,
                self.heating.presets.entities(self._house),
                *(target.doors for target in desired.values()),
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
            datetime.fromisoformat(hold["until"])
            for hold in self.heating.holds.values()
        )
        points.update(self.heating.different.values())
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
            "presets": self.heating.presets.export(self._house),
        }
        if state != self.state:
            self.state = state
            for listener in tuple(self._listeners):
                listener()
        hints = self.commands.hints()
        if hints != self.hints:
            self.hints = hints
            self._hints_changed()

    def _now(self, day: Day, today: Day, now: datetime) -> list[ScheduleNow]:
        result = []
        at = minute(now)
        for (area, kind), parts in day.bars.items():
            hold = self.heating.holds.get(area) if kind == "heating" else None
            if not parts and not today.bars[area, kind] and not hold:
                continue
            part = value_at(parts, at)
            item: ScheduleNow = {
                "area": area,
                "kind": kind,
                "value": part.value if part else None,
                "layer": part.layer if part else None,
                "reason": "schedule",
                "temperature": None,
                "until": next_change(now, today.bars[area, kind]),
            }
            result.append(effective(self.heating, item) if kind == "heating" else item)
        return result

    def set_preset(self, area: str | None, preset: str, value: float) -> bool:
        """Change a temperature that a Versatile Thermostat holds."""
        return self.heating.presets.change(self._house, area, preset, value)

    def observe(self, listener: CALLBACK_TYPE) -> CALLBACK_TYPE:
        """Observe changes to devices and future days as well as today's bars."""
        self._observers.add(listener)
        return lambda: self._observers.discard(listener)

    def _apply_holds(self, desired: dict[str, Target], now: datetime) -> None:
        for entity, target in desired.items():
            if target.kind != "heating":
                continue
            area = target.area
            hold = self.heating.holds.get(area)
            if hold and (
                datetime.fromisoformat(hold["until"]) <= now
                or self.heating.following.get(area, target.value) != target.value
            ):
                self.heating.release(area)
                hold = None
            if hold:
                if not hold["value"]:
                    hold["value"] = self.heating.device(area).value or ""
                desired[entity] = replace(target, value=hold["value"] or None)
            self.heating.observe(entity, area, desired[entity].value)

    def _parts(self, day: date, area: str, kind: ScheduleKind) -> list[Segment]:
        if day not in self._days:
            local = datetime.combine(day, time(), dt_util.get_default_time_zone())
            facts = Conditions(
                self._hass, local, self.manual, self._occupied, _entities(self._house)
            )
            resolved = resolve(self._house, self._areas, self._plugins, facts)
            self._days[day] = projected(
                self._house, self._areas, self._plugins, facts, resolved
            )
        return self._days[day].bars.get((area, kind), [])

    def _forecast(self, area: str) -> Forecast:
        return Forecast(
            area, self.heating, lambda day: self._parts(day, area, "heating")
        )

    def layer_name(self, key: str | None) -> str | None:
        """Resolve the current name even when only a layer was renamed."""
        return next(
            (layer["name"] for layer in self._house["schedules"] if layer["id"] == key),
            None,
        )

    def following(
        self, area: str, kind: ScheduleKind
    ) -> tuple[datetime | None, str | None]:
        """Look past midnight and any part covered by a manual hold."""
        if (
            not self._stop_config
            or not self.enabled
            or (kind == "heating" and area in self.heating.paused)
        ):
            return None, None
        now = dt_util.now()
        today = now.date()
        days = [self._parts(today + timedelta(days=i), area, kind) for i in range(8)]
        if kind == "heating" and (hold := self.heating.holds.get(area)):
            now = dt_util.as_local(datetime.fromisoformat(hold["until"]))
            days = days[(now.date() - today).days :]
            if not days:
                return None, None
            part = value_at(days[0], minute(now))
            value = part.value if part else None
            if value != hold["value"]:
                return now, value
        change = upcoming(now, days)
        if not change:
            return None, None
        when, part = change
        return when, part.value if part else None

    def area_for(self, entity: str) -> str:
        """Reject ambiguous and unscheduled thermostat targets."""
        target = self._planned.get(entity)
        if not target or target.kind != "heating" or not self._stop_config:
            raise ValueError
        return target.area

    def thermostat(self, entity: str) -> ThermostatSchedule | None:
        """Return the public dialog for one thermostat only."""
        try:
            area = self.area_for(entity)
        except ValueError:
            return None
        forecast = self._forecast(area)
        if not any(forecast.days) and area not in self.heating.holds:
            return None
        return forecast.export(entity)

    def pause(self, area: str, *, paused: bool) -> None:
        """Stop sending commands until the switch is turned on again."""
        if paused:
            self.heating.paused.add(area)
        else:
            self.heating.paused.discard(area)
            self.heating.reapply.update(
                e
                for e, t in self._planned.items()
                if t.area == area and t.kind == "heating"
            )
        self._run()

    def hold(self, entity: str, options: dict[str, Any]) -> None:
        """Start or extend an explicit hold."""
        area = self.area_for(entity)
        previous = self.heating.holds.get(area)
        value = options.get("value") or (
            previous["value"] if previous else self.heating.device(area).value
        )
        if (
            not value
            or not value.strip()
            or (not previous and not any(self._forecast(area).days))
        ):
            raise ValueError
        self._begin(self._planned[entity], value, options)
        self.heating.reapply.add(entity)
        self._run()

    def _begin(self, target: Target, value: str, options: dict[str, Any]) -> None:
        settings = self._house["by_hand"]
        now = dt_util.utcnow()
        end = options.get("end") or ("next" if value == "off" else settings["end"])
        until = now + timedelta(minutes=options.get("minutes", settings["minutes"]))
        following = False
        if sum(options.get(k) is not None for k in ("until", "minutes", "end")) > 1:
            raise ValueError
        if (timestamp := options.get("until")) is not None:
            until = dt_util.as_utc(datetime.fromisoformat(timestamp))
        elif "minutes" not in options and end != "duration":
            change = self._forecast(target.area).change
            next_time = change[0].astimezone(UTC) if change else now + HEATING_GRACE
            following = True
            until = min(until, next_time) if end == "earlier" else next_time
        self.heating.begin(
            target.area, value, until, following=following, planned=target.value
        )

    def _manual(self, target: Target, old: State, new: State) -> None:
        if not target.value and target.area not in self.heating.holds:
            return
        if not (value := self.heating.manual(target.area, old, new)):
            return
        device = self.heating.device(target.area, new)
        if (
            target.value
            and device.matches(target.value)
            and (value == device.value or device.same(device.degrees(target.value)))
        ):
            self.heating.release(target.area)
        else:
            self._begin(target, value, {})
            self.commands.pending.pop(new.entity_id, None)
        self._hass.bus.async_fire(
            "room_panels_heating_by_hand",
            {
                "entity_id": new.entity_id,
                "area": target.area,
                "value": value,
                "hold": self.heating.holds.get(target.area),
            },
            context=new.context,
        )
