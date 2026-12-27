"""Works out what applies at which time from a schedule and its overrides.

Two rules decide everything. An upper layer wins over the ones below it, but only at
the times for which it has a value. Within a layer, the row of an area wins over the
one of its group, and that over the one for all areas.
"""

from collections.abc import Collection, Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, replace
from datetime import date
from typing import Final

from .house import (
    Moment,
    ScheduleKind,
    ScheduleLayer,
    SchedulePart,
    ScheduleRow,
    SunEvent,
)

DAY: Final = 24 * 60

type SunTimes = Mapping[SunEvent, int]
"""In minutes since midnight. An event that does not happen on a day is missing."""


@dataclass(frozen=True, slots=True)
class Segment:
    """A time of a day with the value that applies, and the layer it comes from."""

    begin: int
    end: int
    value: str
    layer: str | None
    row: str | None = None


@dataclass(frozen=True, slots=True)
class Subject:
    """An area, and the groups it belongs to."""

    area: str
    groups: Collection[str] = ()


def minute_of(moment: Moment, sun: SunTimes) -> int:
    """Return when a part begins or ends on a day."""
    if (event := moment.get("sun")) is None or event not in sun:
        return moment["at"]
    minute = sun[event] + moment.get("offset", 0)
    # The earlier limit is the stronger one, should they contradict each other.
    minute = min(minute, moment.get("not_after", DAY))
    return min(max(minute, moment.get("not_before", 0)), DAY)


def row_for(rows: Sequence[ScheduleRow], subject: Subject) -> ScheduleRow | None:
    """Return the most specific row for an area."""
    own = next((row for row in rows if row["target"] == subject.area), None)
    group = next((row for row in rows if row["target"] in subject.groups), None)
    if found := own or group:
        return found
    left_out = {subject.area, *subject.groups}
    return next(
        (
            row
            for row in rows
            if row["target"] is None and left_out.isdisjoint(row["except_areas"])
        ),
        None,
    )


def _parts(
    layer: ScheduleLayer, kind: ScheduleKind, subject: Subject, day: date
) -> list[tuple[SchedulePart, str | None]]:
    """Return what a layer has for a day with its row, the stronger parts last."""
    rows = layer["rows"].get(kind, [])

    def parts_of(row: ScheduleRow) -> Iterator[tuple[SchedulePart, str | None]]:
        for days in row["week"]:
            if day.weekday() in days["days"]:
                for part in days["parts"]:
                    yield part, row["target"]

    if kind == "in_use":
        # One group out of use is enough, unless the row of the area says otherwise.
        shared = [
            part
            for row in rows
            if row["target"] in subject.groups
            for part in parts_of(row)
        ]
        if shared:
            own = [
                part
                for row in rows
                if row["target"] == subject.area
                for part in parts_of(row)
            ]
            return [*sorted(shared, key=lambda part: part[0]["value"] == "off"), *own]
    row = row_for(rows, subject)
    return list(parts_of(row)) if row else []


def day_of(
    layers: Sequence[ScheduleLayer],
    kind: ScheduleKind,
    subject: Subject,
    day: date,
    sun: SunTimes,
) -> list[Segment]:
    """Return what applies to an area on a day.

    `layers` are those that apply on it, the upper ones first. Times for which none has
    a value are missing.
    """
    result: list[Segment] = []
    for layer in reversed(layers):
        for part, row in _parts(layer, kind, subject, day):
            begin, end = minute_of(part["begin"], sun), minute_of(part["end"], sun)
            # The sun can move the end before the beginning. Then it is skipped.
            if begin < end:
                segment = Segment(begin, end, part["value"], layer["id"], row)
                result = _put_on_top(result, segment)
    return joined(result)


def value_at(segments: Sequence[Segment], minute: int) -> Segment | None:
    """Return what applies at a time."""
    return next((s for s in segments if s.begin <= minute < s.end), None)


def _put_on_top(below: Sequence[Segment], top: Segment) -> list[Segment]:
    result = [top]
    for segment in below:
        if segment.begin < top.begin:
            result.append(replace(segment, end=min(segment.end, top.begin)))
        if segment.end > top.end:
            result.append(replace(segment, begin=max(segment.begin, top.end)))
    return sorted(result, key=lambda segment: segment.begin)


def overlay(segments: list[Segment], changes: Iterable[Segment]) -> list[Segment]:
    """Apply replacements, including during gaps in a schedule."""
    for change in changes:
        segments = _put_on_top(segments, change)
    return joined(segments)


def joined(segments: Sequence[Segment]) -> list[Segment]:
    """Join adjacent parts of a layer with the same value."""
    result: list[Segment] = []
    for segment in segments:
        last = result[-1] if result else None
        if (
            last
            and last.end == segment.begin
            and (last.value, last.layer, last.row)
            == (segment.value, segment.layer, segment.row)
        ):
            result[-1] = replace(last, end=segment.end)
        else:
            result.append(segment)
    return result
