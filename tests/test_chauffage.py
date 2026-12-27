"""Tests for taking over the schedules of Chauffage."""

from datetime import date
import json
from pathlib import Path

import pytest

from custom_components.room_panels.areas.house.store import checked_house, empty_house
from custom_components.room_panels.areas.schedules.chauffage import convert, load
from custom_components.room_panels.areas.schedules.schedule import Subject, day_of

DAYS = [date(2026, 12, 21 + weekday) for weekday in range(7)]
USUAL = [["00:00", "eco"], ["06:30", "comfort"], ["22:00", "eco"]]
LAZY = [["00:00", "eco"], ["09:00", "comfort"], ["22:00", "eco"]]
OFFICE = [["00:00", "eco"], ["08:00", "comfort"], ["17:00", "eco"]]


def week(work, weekend=None):
    return [work] * 5 + [weekend or work] * 2


@pytest.fixture
def house():
    house = empty_house()
    house["areas"] = {
        area: {"heating": {"climate": f"climate.{area}"}}
        for area in ("living", "kitchen", "office", "cellar")
    }
    return house


def stored(**more):
    normal = {
        "living": week(USUAL, LAZY),
        "kitchen": week(USUAL, LAZY),
        "office": week(OFFICE),
        "unknown": week(USUAL),
    }
    holidays = {**normal, "living": week(LAZY), "kitchen": week(LAZY)}
    return {
        "schedules": [
            {"id": "normal", "name": "Normal"},
            {"id": "holidays", "name": "Holidays"},
        ],
        "thermostats": {
            f"climate.{area}": {
                "weeks": {"normal": normal[area], "holidays": holidays[area]},
                "mapping": {},
            }
            for area in normal
        },
        "rules": [],
        **more,
    }


def applied(layers, area):
    return [
        [
            (part.begin, part.end, part.value)
            for part in day_of(layers, "heating", Subject(area), day, {})
        ]
        for day in DAYS
    ]


def expected(slots):
    minutes = [int(s[0][:2]) * 60 + int(s[0][3:]) for s in slots] + [1440]
    return [
        (begin, end, slot[1])
        for begin, end, slot in zip(minutes, minutes[1:], slots, strict=False)
    ]


def test_the_result_heats_exactly_as_before(house) -> None:
    result = convert(stored(), house)
    checked_house({**house, "schedules": result["schedules"]})
    holidays, normal = result["schedules"]
    assert applied([normal], "living") == list(map(expected, week(USUAL, LAZY)))
    assert applied([normal], "office") == list(map(expected, week(OFFICE)))
    assert _values(applied([holidays, normal], "living")) == _values(
        list(map(expected, week(LAZY)))
    )
    assert applied([holidays, normal], "office") == applied([normal], "office")


def _values(days):
    """Forget which layer a part came from, which splits it."""
    return [
        [next(v for b, e, v in day if b <= minute < e) for minute in range(1440)]
        for day in days
    ]


def test_only_differences_stay_in_overrides(house) -> None:
    holidays, normal = convert(stored(), house)["schedules"]
    assert [row["target"] for row in normal["rows"]["heating"]] == [None, "office"]
    [row] = holidays["rows"]["heating"]
    assert row["target"] is None
    assert row["except_areas"] == ["cellar", "office"]
    [work, weekend] = row["week"]
    assert [(p["begin"]["at"], p["end"]["at"]) for p in work["parts"]] == [(390, 540)]
    assert weekend["parts"] == []
    assert holidays["condition"] == {"kind": "manual", "options": {}}


def test_areas_that_it_did_not_heat_stay_alone(house) -> None:
    result = convert(stored(), house)
    assert applied(result["schedules"], "cellar") == [[]] * 7
    assert result["areas"] == ["kitchen", "living", "office"]
    assert result["missing"] == ["climate.unknown"]


def test_uses_the_preset_that_a_thermostat_has_for_it(house) -> None:
    data = stored(rules=[{"template": "x", "schedule": None}])
    office = data["thermostats"]["climate.office"]
    office["mapping"] = {"comfort": {"preset_mode": "warm"}}
    office["weeks"]["normal"][0] = [["00:00", None, {"hvac_mode": "off"}], *OFFICE[1:]]
    result = convert(data, house)
    monday = applied(result["schedules"][-1:], "office")[0]
    assert monday == [(0, 480, "off"), (480, 1020, "warm"), (1020, 1440, "eco")]
    assert result["has_rules"]


def test_reads_what_is_stored(tmp_path: Path) -> None:
    assert load(tmp_path) is None
    file = tmp_path / "chauffage"
    file.write_text(json.dumps({"version": 7, "data": stored()}))
    assert load(tmp_path) == stored()
    file.write_text(json.dumps({"version": 1, "data": {"modes": []}}))
    assert load(tmp_path) is None
    file.write_text("broken")
    assert load(tmp_path) is None


def test_a_heated_group_does_not_take_the_week_from_its_areas(house) -> None:
    house["groups"] = [
        {"id": "ground", "name": "", "icon": None, "areas": ["living", "kitchen"]}
    ]
    house["areas"]["ground"] = {"heating": {"climate": "climate.ground"}}
    data = stored()
    data["thermostats"]["climate.old"] = {"weeks": {}, "mapping": {}}
    result = convert(data, house)
    normal = result["schedules"][-1:]
    for area in ("living", "kitchen"):
        days = [
            day_of(normal, "heating", Subject(area, ["ground"]), day, {})
            for day in DAYS
        ]
        assert all(days)
    assert applied(normal, "ground") == [[]] * 7
    assert result["missing"] == ["climate.unknown"]


def test_temperature_import(house):
    data = stored(
        presets=[{"id": "eco", "temperature": 17.5}],
        options={
            "override_duration": 90,
            "manual_override_end": "next_slot_within_duration",
        },
    )
    office = data["thermostats"]["climate.office"]
    office["mapping"] = {"comfort": {"temperature": 21.5}}
    office["preset_temperatures"] = {"eco": 16}
    imported = convert(data, house)
    assert imported["by_hand"] == {"minutes": 90, "end": "earlier"}
    assert imported["area_presets"] == {"office": {"eco": 16, "comfort": 21.5}}
    assert imported["presets"] == {"eco": 17.5}
    assert applied(imported["schedules"][-1:], "office")[0][1] == (480, 1020, "21.5")
