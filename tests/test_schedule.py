"""Tests for schedules and what their overrides make of them."""

from datetime import date

import pytest

from custom_components.room_panels.areas.schedules.schedule import (
    Segment,
    Subject,
    day_of,
    minute_of,
    value_at,
)
from custom_components.room_panels.const import DAY

FRIDAY = date(2026, 12, 25)
SATURDAY = date(2026, 12, 26)
SUN = {"sunrise": 8 * 60 + 16, "sunset": 15 * 60 + 57}
ALL_DAYS = list(range(7))


def part(begin, end, value):
    def moment(at):
        return at if isinstance(at, dict) else {"at": round(at * 60)}

    return {"begin": moment(begin), "end": moment(end), "value": value}


def row(target, *parts, days=ALL_DAYS, without=()):
    return {
        "target": target,
        "except_areas": list(without),
        "week": [{"days": days, "parts": list(parts)}],
    }


def layer(name, *rows, kind="heating"):
    return {
        "id": name,
        "name": name,
        "color": None,
        "is_enabled": True,
        "condition": None,
        "rows": {kind: list(rows)},
    }


NORMAL = layer(
    "normal",
    row(None, part(0, 6.5, "eco"), part(6.5, 22, "comfort"), part(22, 24, "eco")),
    row("stairs", part(0, 24, "eco")),
)


def shown(segments):
    return [(s.begin / 60, s.end / 60, s.value, s.layer) for s in segments]


def heating(layers, area="living", day=FRIDAY, groups=()):
    return shown(day_of(layers, "heating", Subject(area, groups), day, SUN))


def test_an_area_follows_all_areas_unless_it_has_a_row_of_its_own() -> None:
    assert heating([NORMAL])[1] == (6.5, 22, "comfort", "normal")
    assert heating([NORMAL], "stairs") == [(0, 24, "eco", "normal")]


def test_an_override_only_changes_the_times_it_has() -> None:
    winter = layer("winter", row(None, part(5.5, 7, "comfort")))
    assert heating([winter, NORMAL]) == [
        (0, 5.5, "eco", "normal"),
        (5.5, 7, "comfort", "winter"),
        (7, 22, "comfort", "normal"),
        (22, 24, "eco", "normal"),
    ]


def test_overrides_combine_and_the_upper_one_wins() -> None:
    winter = layer("winter", row(None, part(5, 7, "comfort")))
    guests = layer("guests", row("living", part(6, 23, "boost")))
    assert heating([guests, winter, NORMAL]) == [
        (0, 5, "eco", "normal"),
        (5, 6, "comfort", "winter"),
        (6, 23, "boost", "guests"),
        (23, 24, "eco", "normal"),
    ]
    assert heating([winter, guests, NORMAL])[1:3] == [
        (5, 7, "comfort", "winter"),
        (7, 23, "boost", "guests"),
    ]


def test_an_override_for_all_areas_can_leave_some_out() -> None:
    away = layer("away", row(None, part(0, 24, "frost"), without=["stairs", "suite"]))
    assert heating([away, NORMAL]) == [(0, 24, "frost", "away")]
    assert heating([away, NORMAL], "stairs") == [(0, 24, "eco", "normal")]
    assert heating([away, NORMAL], "guest", groups=["suite"]) == heating([NORMAL])


def test_an_area_wins_over_its_group() -> None:
    both = layer("both", row("suite", part(0, 24, "eco")), row("bath", part(7, 8, "x")))
    assert heating([both], "guest", groups=["suite"]) == [(0, 24, "eco", "both")]
    assert heating([both], "bath", groups=["suite"]) == [(7, 8, "x", "both")]


def test_days_differ() -> None:
    weekend = layer("normal", row(None, part(8, 9, "comfort"), days=[5, 6]))
    assert heating([weekend]) == []
    assert heating([weekend], day=SATURDAY) == [(8, 9, "comfort", "normal")]


@pytest.mark.parametrize(
    ("limits", "expected"),
    [
        ({}, 957),
        ({"offset": 20}, 977),
        ({"offset": -30}, 927),
        ({"not_before": 1000}, 1000),
        ({"not_after": 900}, 900),
        ({"offset": 900}, DAY),
        ({"offset": -2000}, 0),
    ],
)
def test_the_sun_decides_within_limits(limits, expected) -> None:
    assert minute_of({"at": 1080, "sun": "sunset", **limits}, SUN) == expected


def test_without_a_sunset_the_time_is_used() -> None:
    assert minute_of({"at": 1080, "sun": "sunset"}, {}) == 1080


def test_a_shared_moment_moves_both_parts() -> None:
    dusk = {"at": 1080, "sun": "sunset"}
    shutters = layer(
        "normal", row(None, part(8, dusk, "100"), part(dusk, 24, "0")), kind="shutters"
    )
    assert day_of([shutters], "shutters", Subject("living"), FRIDAY, SUN) == [
        Segment(480, 957, "100", "normal"),
        Segment(957, DAY, "0", "normal"),
    ]


def test_a_part_that_the_sun_turned_around_is_skipped() -> None:
    late = layer("late", row(None, part({"at": 0, "sun": "sunset"}, 15, "x")))
    assert heating([late, NORMAL]) == heating([NORMAL])


def test_what_applies_at_a_time() -> None:
    segments = day_of([NORMAL], "heating", Subject("living"), FRIDAY, SUN)
    assert value_at(segments, 390) == Segment(390, 1320, "comfort", "normal")
    assert value_at(segments, 389) == Segment(0, 390, "eco", "normal")
    assert value_at([], 389) is None
