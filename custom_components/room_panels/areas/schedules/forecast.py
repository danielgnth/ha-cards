"""Resolve a thermostat's upcoming values without exposing other schedules."""

from collections.abc import Callable
from dataclasses import asdict
from datetime import UTC, date, datetime, timedelta
from typing import cast

from custom_components.room_panels.areas.heating.state import Heating
from custom_components.room_panels.areas.house.model import (
    ScheduleNow,
    ScheduleSegment,
    ThermostatDay,
    ThermostatSchedule,
)
from homeassistant.util import dt as dt_util

from .schedule import Segment, value_at
from .timetable import boundaries, minute


def upcoming(
    now: datetime, days: list[list[Segment]]
) -> tuple[datetime, Segment | None] | None:
    """Ignore layer or row changes that leave the value alone."""
    current = value_at(days[0], minute(now))
    for offset, parts in enumerate(days):
        local = now + timedelta(days=offset)
        times = {m for s in parts for m in (s.begin, s.end)}
        for point in sorted(boundaries(local, times | {0})):
            when = dt_util.as_local(point)
            if point <= now.astimezone(UTC) or when.date() != local.date():
                continue
            following = value_at(parts, minute(when))
            if (following.value if following else None) != (
                current.value if current else None
            ):
                return when, following
    return None


class Forecast:
    """One area, for seven days starting today, plus the next weekly boundary."""

    def __init__(
        self, area: str, heating: Heating, bars: Callable[[date], list[Segment]]
    ) -> None:
        """Resolve local days including date overrides."""
        self.now = dt_util.now()
        self.area = area
        self.heating = heating
        self.device = heating.device(area)
        self.days = [bars(self.now.date() + timedelta(days=i)) for i in range(8)]
        self.change = upcoming(self.now, self.days)

    def _value(self, part: Segment | None) -> ScheduleNow:
        value = part.value if part else None
        return {
            "area": self.area,
            "kind": "heating",
            "value": value,
            "reason": "schedule",
            "layer": part.layer if part else None,
            "until": self.change[0].isoformat() if self.change else None,
            "temperature": self.device.degrees(value),
        }

    def export(self, entity: str) -> ThermostatSchedule:
        """Send only the layer labels and colors used during this week."""
        week: list[ThermostatDay] = []
        for offset, parts in enumerate(self.days[:7]):
            week.append(
                {
                    "date": (self.now.date() + timedelta(days=offset)).isoformat(),
                    "segments": [cast(ScheduleSegment, asdict(s)) for s in parts],
                }
            )
        used = {s["layer"] for day in week for s in day["segments"]}
        planned = self._value(value_at(self.days[0], minute(self.now)))
        now = effective(self.heating, planned)
        problem = self.device.problem
        deadline = self.heating.different.get(entity)
        if not problem and deadline and deadline <= dt_util.utcnow():
            problem = "different"
        return {
            "entity": entity,
            "area": self.area,
            "week": week,
            "layers": [
                {**layer, "rows": {}, "condition": None}
                for layer in self.heating.house["schedules"]
                if layer["id"] in used
            ],
            "now": now,
            "planned": planned,
            "next": self._value(self.change[1]) if self.change else None,
            "hold": self.heating.holds.get(self.area),
            "is_paused": self.area in self.heating.paused,
            "presets": [
                {"value": v, "temperature": self.device.degrees(v)}
                for v in self.device.choices()
            ],
            "minimum": self.device.low,
            "maximum": self.device.high,
            "step": self.device.step,
            "problem": problem,
            "problem_until": self.device.until,
        }


def effective(heating: Heating, planned: ScheduleNow) -> ScheduleNow:
    """Apply holds and pauses consistently to both schedule views."""
    area = planned["area"]
    device = heating.device(area)
    now = planned.copy()
    if hold := heating.holds.get(area):
        now = {
            **now,
            "reason": "by_hand",
            "value": hold["value"],
            "until": hold["until"],
            "layer": None,
        }
    if area in heating.paused:
        now = {
            **now,
            "reason": "paused",
            "value": device.value,
            "until": None,
            "layer": None,
        }
    now["temperature"] = device.degrees(now["value"])
    return now
