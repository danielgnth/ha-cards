"""Takes over the weeks of Chauffage, another integration for heating schedules.

It has a full week for each thermostat in each of its schedules. Here, only what differs
from the usual week stays in the overrides.
"""

from collections import Counter
from collections.abc import Collection, Mapping, Sequence
from itertools import pairwise
import json
from pathlib import Path
from typing import Any, Final

from custom_components.room_panels.areas.house.model import (
    ByHand,
    House,
    ScheduleDays,
    ScheduleImport,
    ScheduleLayer,
    SchedulePart,
    ScheduleRow,
)
from custom_components.room_panels.areas.house.suggestions import (
    async_place_thermostats,
)
from custom_components.room_panels.const import DAY
from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import STORAGE_DIR

_MAX_TEMPERATURE = 100
COLORS: Final = ("#6fb6dc", "#b07fd0", "#7fc49a", "#e0a35c", "#d98080")

type _Day = tuple[tuple[int, int, str], ...]
"""Begin, end and preset of each part."""
type _Week = tuple[_Day, ...]


def load(storage: Path) -> dict[str, Any] | None:
    """Read what Chauffage has stored, if it is installed. Does blocking I/O."""
    try:
        data = json.loads((storage / "chauffage").read_bytes())["data"]
    except FileNotFoundError, ValueError, KeyError, TypeError:
        return None
    known = isinstance(data, dict) and {"schedules", "thermostats"} <= data.keys()
    return data if known else None


async def async_import_chauffage(
    hass: HomeAssistant, house: House
) -> ScheduleImport | None:
    """Return its schedules for a house, or nothing if it is not installed."""
    storage = Path(hass.config.path(STORAGE_DIR))
    if (data := await hass.async_add_executor_job(load, storage)) is None:
        return None
    if entries := hass.config_entries.async_entries("chauffage"):
        data["options"] = entries[0].options
    return convert(
        data, house, async_place_thermostats(hass, house, scheduled_thermostats(data))
    )


def scheduled_thermostats(data: Mapping[str, Any]) -> dict[str, Any]:
    """Return what it knows about each thermostat that has a week."""
    return {
        climate: thermostat
        for climate, thermostat in data["thermostats"].items()
        if thermostat.get("weeks")
    }


def convert(
    data: Mapping[str, Any], house: House, placed: Mapping[str, str] | None = None
) -> ScheduleImport:
    """Return its schedules as layers for heating. Nothing is stored.

    `placed` has the areas of thermostats that the house does not know yet.
    """
    placed = placed or {}
    area_of = {
        climate: area
        for area, settings in house["areas"].items()
        if (climate := settings.get("heating", {}).get("climate"))
        and area not in placed.values()
    } | dict(placed)
    scheduled = scheduled_thermostats(data)
    thermostats = {
        area_of[climate]: thermostat
        for climate, thermostat in scheduled.items()
        if climate in area_of
    }
    names = {schedule["id"]: schedule["name"] for schedule in data["schedules"]}
    usual = next(
        (
            key
            for key in (data.get("default_schedule"), "normal", *names)
            if key in names
        ),
        None,
    )
    weeks = {
        key: {
            area: _week(thermostat["weeks"][key], thermostat.get("mapping", {}))
            for area, thermostat in thermostats.items()
            if key in thermostat.get("weeks", {})
        }
        for key in names
    }
    usual_weeks = weeks.get(usual or "", {})
    layers: list[ScheduleLayer] = []
    for key, name in names.items():
        if key == usual:
            continue
        differing = {
            area: difference
            for area, week in weeks[key].items()
            if any(difference := _difference(week, usual_weeks.get(area)))
        }
        layer = _layer(
            f"chauffage_{key}", name, _rows(differing, house, area_of.values())
        )
        layer["color"] = COLORS[len(layers) % len(COLORS)]
        layer["condition"] = {"kind": "manual", "options": {}}
        layers.append(layer)
    layers.append(
        _layer("normal", "Normal", _rows(usual_weeks, house, area_of.values()))
    )
    return {
        "schedules": layers,
        "presets": {
            p["id"]: p["temperature"]
            for p in data.get("presets", [])
            if _temperature(p.get("temperature"))
        },
        "area_presets": {
            area: presets
            for area, thermostat in thermostats.items()
            if (presets := _presets(thermostat))
        },
        "by_hand": _by_hand(data),
        "areas": sorted(thermostats),
        "heating": {area: climate for climate, area in placed.items()},
        "missing": sorted(set(scheduled) - set(area_of)),
        "has_rules": bool(data.get("rules")),
    }


def _layer(key: str, name: str, rows: list[ScheduleRow]) -> ScheduleLayer:
    return {
        "id": key,
        "name": name,
        "color": None,
        "is_enabled": True,
        "condition": None,
        "rows": {"heating": rows},
    }


def _week(days: Sequence[Any], mapping: Mapping[str, Any]) -> _Week:
    return tuple(_day(day, mapping) for day in days)


def _day(slots: Sequence[Any], mapping: Mapping[str, Any]) -> _Day:
    """Keep off slots and explicit setpoints as well as native presets."""
    starts = [_minutes(slot[0]) for slot in slots]
    parts: list[tuple[int, int, str]] = []
    for slot, begin, end in zip(slots, starts, [*starts[1:], DAY], strict=True):
        if begin >= end or not (value := _value(slot, mapping)):
            continue
        if parts and parts[-1][1:] == (begin, value):
            parts[-1] = (parts[-1][0], end, value)
        else:
            parts.append((begin, end, value))
    return tuple(parts)


def _minutes(text: str) -> int:
    hours, minutes = text.split(":")
    return int(hours) * 60 + int(minutes)


def _difference(week: _Week, usual: _Week | None) -> _Week:
    """Return the parts that are not the same in the usual week."""
    if usual is None:
        return week
    result = []
    for day, same in zip(week, usual, strict=True):
        parts: list[tuple[int, int, str]] = []
        for begin, end, value in day:
            edges = {begin, end}
            edges.update(m for p in same for m in p[:2] if begin < m < end)
            points = sorted(edges)
            for low, high in pairwise(points):
                if any(b <= low < e and v == value for b, e, v in same):
                    continue
                if parts and parts[-1][1:] == (low, value):
                    parts[-1] = (parts[-1][0], high, value)
                else:
                    parts.append((low, high, value))
        result.append(tuple(parts))
    return tuple(result)


def _rows(
    weeks: Mapping[str, _Week], house: House, heated: Collection[str]
) -> list[ScheduleRow]:
    """Turn the most common week into the one of all areas, if several share it.

    It leaves out heated areas without a week, so that nothing changes for them.
    """
    if not weeks:
        return []
    [(common, count)] = Counter(weeks.values()).most_common(1)
    rows = []
    others = set(heated) - weeks.keys()
    # To leave out a group would leave out its areas as well.
    is_clear = not any(
        group["id"] in others and not weeks.keys().isdisjoint(group["areas"])
        for group in house["groups"]
    )
    if count > 1 and is_clear:
        shared = _row(None, common)
        shared["except_areas"] = sorted(others)
        rows.append(shared)
    rows += [
        _row(area, week)
        for area, week in weeks.items()
        if not (rows and week == common)
    ]
    return rows


def _row(target: str | None, week: _Week) -> ScheduleRow:
    days: dict[_Day, list[int]] = {}
    for weekday, day in enumerate(week):
        days.setdefault(day, []).append(weekday)
    return {
        "target": target,
        "except_areas": [],
        "week": [
            ScheduleDays(days=weekdays, parts=[_part(*part) for part in day])
            for day, weekdays in days.items()
        ],
    }


def _part(begin: int, end: int, value: str) -> SchedulePart:
    return {"begin": {"at": begin}, "end": {"at": end}, "value": value}


def _temperature(value: Any) -> bool:
    return type(value) in (float, int) and 0 <= value <= _MAX_TEMPERATURE


def _value(slot: Sequence[Any], mapping: Mapping[str, Any]) -> str | None:
    preset = slot[1]
    settings = slot[2] if slot[2:] else {}
    if settings.get("hvac_mode") == "off":
        return "off"
    own = mapping.get(preset, {})
    temperature = settings.get("temperature", own.get("temperature"))
    if _temperature(temperature):
        return str(temperature)
    if preset is None:
        return None
    return str(own.get("preset_mode") or own.get("preset") or preset)


def _presets(thermostat: Mapping[str, Any]) -> dict[str, float]:
    temperatures = {
        key: t
        for key, t in thermostat.get("preset_temperatures", {}).items()
        if _temperature(t)
    }
    temperatures.update(
        {
            key: v["temperature"]
            for key, v in thermostat.get("mapping", {}).items()
            if _temperature(v.get("temperature"))
        }
    )
    return temperatures


def _by_hand(data: Mapping[str, Any]) -> ByHand:
    options = data.get("options", data)
    minutes = options.get("override_duration", 120)
    end = options.get("manual_override_end")
    return {
        "minutes": max(5, min(7 * DAY, int(minutes))),
        "end": "next"
        if end == "next_slot"
        else "earlier"
        if end == "next_slot_within_duration"
        else "duration",
    }
