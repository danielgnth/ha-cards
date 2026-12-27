"""Resolve a local day for the page and for the runner."""

from collections.abc import Container
from dataclasses import asdict, dataclass, replace
from datetime import UTC, date, datetime, time, timedelta
from typing import cast

from homeassistant.core import HomeAssistant
from homeassistant.helpers.sun import get_astral_event_date
from homeassistant.util import dt as dt_util

from .house import (
    House,
    ScheduleDay,
    ScheduleKind,
    ScheduleLayer,
    ScheduleSegment,
    SunEvent,
)
from .plugins import Conditions, Plugins
from .schedule import DAY, Segment, Subject, day_of, joined, value_at


def minute(local: datetime) -> int:
    """Return local wall time in the units of the schedule."""
    return local.hour * 60 + local.minute


def sun_times(hass: HomeAssistant, day: date) -> dict[SunEvent, int]:
    """Get solar times for this home's local date, including across the date line."""
    result: dict[SunEvent, int] = {}
    for event in ("sunrise", "sunset"):
        for offset in (0, -1, 1):
            instant = get_astral_event_date(hass, event, day + timedelta(days=offset))
            if instant and (local := dt_util.as_local(instant)).date() == day:
                result[event] = minute(local)
                break
    return result


def instants(local: datetime) -> set[datetime]:
    """Both occurrences of a repeated time, none for a skipped one."""
    points = {local.replace(fold=fold).astimezone(UTC) for fold in (0, 1)}
    return {point for point in points if dt_util.as_local(point) == local}


def boundaries(now: datetime, minutes: set[int]) -> set[datetime]:
    """Include the clock change itself, even if it jumps across entire parts."""
    midnight = datetime.combine(now.date(), time(), now.tzinfo)
    points = {
        point
        for m in minutes | {DAY}
        for point in instants(midnight + timedelta(minutes=m))
    }
    low = midnight.astimezone(UTC)
    high = (midnight + timedelta(days=1)).astimezone(UTC)
    offset = midnight.utcoffset()
    if dt_util.as_local(high).utcoffset() != offset:
        while high - low > timedelta(minutes=1):
            middle = low + timedelta(minutes=(high - low) // timedelta(minutes=2))
            if dt_util.as_local(middle).utcoffset() == offset:
                low = middle
            else:
                high = middle
        points.add(high)
    return points


@dataclass(slots=True)
class Day:
    """The time bars of all areas and groups."""

    layers: list[ScheduleLayer]
    bars: dict[tuple[str, ScheduleKind], list[Segment]]

    def only(self, wanted: Container[tuple[str, ScheduleKind]]) -> Day:
        """Leave out areas without heating or shutters."""
        bars = {
            key: parts
            for key, parts in self.bars.items()
            if key[1] == "in_use" or key in wanted
        }
        return Day(self.layers, bars)

    def export(self) -> list[ScheduleDay]:
        """Return the bars for the page."""
        return [
            {
                "area": area,
                "kind": kind,
                "segments": [cast(ScheduleSegment, asdict(s)) for s in segments],
            }
            for (area, kind), segments in self.bars.items()
            if segments
        ]


def resolve(
    house: House,
    areas: list[str],
    plugins: Plugins,
    facts: Conditions,
    selected: set[str] | None = None,
) -> Day:
    """Evaluate use before allowing it to determine the other active layers."""
    day = facts.now.date()
    sun = sun_times(facts.hass, day)
    groups = {g["id"]: g["areas"] for g in house["groups"] if g["id"] not in areas}
    subjects = [Subject(key) for key in groups]
    subjects.extend(
        Subject(area, [key for key, members in groups.items() if area in members])
        for area in areas
    )

    def active(layer: ScheduleLayer) -> bool:
        condition = layer["condition"]
        if selected is not None:
            return layer["id"] in selected
        return layer["is_enabled"] and (
            not condition or plugins.applies(layer["id"], condition, facts)
        )

    layers = house["schedules"]
    independent = [
        layer
        for layer in layers
        if not (c := layer["condition"]) or c["kind"] != "in_use"
    ]
    base = [layer for layer in independent if active(layer)]
    result = Day(base, {})
    if "in_use" in house["plugins"]:
        for subject in subjects:
            usage = day_of(base, "in_use", subject, day, sun)
            result.bars[subject.area, "in_use"] = usage
            current = value_at(usage, minute(facts.now))
            facts.in_use[subject.area] = not current or current.value != "off"
        result.layers = [
            layer
            for layer in layers
            if layer in base or (layer not in independent and active(layer))
        ]
    for subject in subjects:
        for kind in ("heating", "shutters"):
            if ("heating" if kind == "heating" else "openings") not in house["plugins"]:
                continue
            parts = day_of(result.layers, kind, subject, day, sun)
            usage = result.bars.get((subject.area, "in_use"), [])
            result.bars[subject.area, kind] = plugins.modify_segments(
                subject.area, kind, parts, usage
            )
    return result


def projected(
    house: House, areas: list[str], plugins: Plugins, facts: Conditions, current: Day
) -> Day:
    """Clip the page's bars where a predictable condition changes during the day."""
    dates = {
        minute(local) + int(bool(local.second or local.microsecond))
        for point in facts.boundaries
        if (local := dt_util.as_local(point)).date() == facts.now.date()
    }
    watched = {
        c["options"].get("area")
        for layer in house["schedules"]
        if (c := layer["condition"]) and c["kind"] == "in_use"
    }
    if not dates and not watched:
        return current
    midnight = datetime.combine(facts.now.date(), time(), facts.now.tzinfo)
    result = Day(current.layers, {key: [] for key in current.bars})
    start = 0
    while start < DAY:
        local = midnight + timedelta(minutes=start)
        at = facts.at(local)
        day = resolve(house, areas, plugins, at)
        edges = {
            m
            for (area, kind), parts in day.bars.items()
            if kind == "in_use" and area in watched
            for part in parts
            for m in (part.begin, part.end)
        }
        end = min(m for m in dates | edges | {DAY} if m > start)
        for key, parts in day.bars.items():
            result.bars[key].extend(
                replace(s, begin=max(s.begin, start), end=min(s.end, end))
                for s in parts
                if s.begin < end and start < s.end
            )
        start = end
    for key, parts in result.bars.items():
        result.bars[key] = joined(parts)
    return result


def next_change(now: datetime, parts: list[Segment]) -> str | None:
    """Report the first actual change today, including jumps of the clock."""
    current = value_at(parts, minute(now))
    points = boundaries(now, {m for s in parts for m in (s.begin, s.end)})
    for point in sorted(points):
        if point <= now.astimezone(UTC):
            continue
        local = dt_util.as_local(point)
        if local.date() == now.date() and value_at(parts, minute(local)) != current:
            return local.isoformat()
    return None
