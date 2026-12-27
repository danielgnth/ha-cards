"""A small drawn house for development and browser tests."""

from typing import Any

type Record = dict[str, Any]
type Box = tuple[float, float, float, float]


def _room(key: str, area: str, box: Box, kind: str = "room") -> Record:
    x, y, w, d = box
    return {
        "id": key,
        "area": area,
        "kind": kind,
        "outline": [
            {"x": a, "y": b}
            for a, b in [(x, y), (x + w, y), (x + w, y + d), (x, y + d)]
        ],
    }


def _wall(key: str, line: Box, kind: str = "outer") -> Record:
    x, y, a, b = line
    return {"id": key, "kind": kind, "begin": {"x": x, "y": y}, "end": {"x": a, "y": b}}


def _box(key: str, kind: str, box: Box, **options: Any) -> Record:
    x, y, w, d = box
    return {
        "id": key,
        "kind": kind,
        "x": x,
        "y": y,
        "width": w,
        "depth": d,
        "angle": 0,
        **options,
    }


def _floor(
    key: str, name: str, floor: str | None, building: str | None, level: int = 0
) -> Record:
    return {
        "id": key,
        "name": name,
        "building": building,
        "floor": floor,
        "level": level,
        "height": 2.8,
        "walls": [],
        "rooms": [],
        "items": [],
        "objects": [],
        "roofs": [],
    }


def _ground(floor: str, areas: dict[str, str]) -> Record:
    plan = _floor("downstairs", "Ground floor", floor, "house")
    plan["rooms"] = [
        _room(key, areas[key], box)
        for key, box in [
            ("lounge", (0, 3, 7, 5)),
            ("kitchen", (7, 0, 5, 3)),
            ("study", (7, 3, 5, 5)),
            ("hall", (0, 0, 7, 3)),
        ]
    ]
    plan["walls"] = [
        _wall(key, line)
        for key, line in [
            ("north_west", (0, 0, 7, 0)),
            ("north_east", (7, 0, 12, 0)),
            ("south_west", (0, 8, 7, 8)),
            ("south_east", (7, 8, 12, 8)),
            ("west_top", (0, 0, 0, 3)),
            ("west_bottom", (0, 3, 0, 8)),
            ("east_top", (12, 0, 12, 3)),
            ("east_bottom", (12, 3, 12, 8)),
        ]
    ]
    plan["walls"] += [
        _wall(key, line, "inner")
        for key, line in [
            ("hall_lounge", (0, 3, 7, 3)),
            ("kitchen_study", (7, 3, 12, 3)),
            ("hall_kitchen", (7, 0, 7, 3)),
            ("lounge_study", (7, 3, 7, 8)),
        ]
    ]
    plan["items"] = [
        {
            "id": "ceiling",
            "kind": "light",
            "entity": "light.ceiling",
            "reach": 5,
            "x": 3.5,
            "y": 5,
        },
        {
            "id": "strip",
            "kind": "light",
            "entity": "light.strip",
            "reach": 3.5,
            "x": 1.25,
            "y": 7,
        },
        {
            "id": "lamp",
            "kind": "light",
            "entity": "switch.wall_lamp",
            "reach": 4.5,
            "x": 9.5,
            "y": 1,
        },
        {
            "id": "motion",
            "kind": "motion",
            "entity": "binary_sensor.hall_motion",
            "x": 0.2,
            "y": 1.5,
            "reach": 5,
            "angle": 75,
            "direction": 0,
        },
        {
            "id": "radar",
            "kind": "presence",
            "entity": "binary_sensor.study_radar",
            "x": 11.8,
            "y": 5,
            "reach": 4,
            "angle": 110,
            "direction": 180,
        },
        {
            "id": "receiver",
            "kind": "bluetooth",
            "entity": "binary_sensor.bluetooth_receiver",
            "x": 6,
            "y": 6,
            "reach": 4,
        },
    ]
    plan["roofs"] = [
        _box("porch", "shed", (3, 9, 4, 2), base=2.3, rise=0.4, has_posts=True)
    ]
    return plan


def draw_house(house: Record, ground: str, upper: str, areas: dict[str, str]) -> None:
    house["buildings"] = [
        {"id": "house", "kind": "house", "name": "House"},
        {"id": "garage", "kind": "garage", "name": "Garage"},
    ]
    upstairs = _floor("upstairs", "Upstairs", upper, "house", 1)
    upstairs["rooms"] = [
        _room("bedroom", areas["bedroom"], (0, 0, 12, 8)),
        _room("balcony", areas["bedroom"], (7, 8, 5, 2), "balcony")
        | {"railing": "bars"},
    ]
    upstairs["walls"] = [
        _wall(f"upper_{i}", line)
        for i, line in enumerate(
            [(0, 0, 12, 0), (12, 0, 12, 8), (0, 8, 12, 8), (0, 0, 0, 8)]
        )
    ]
    upstairs["items"] = [
        {
            "id": "desk",
            "kind": "light",
            "entity": "light.desk",
            "x": 4,
            "y": 5,
            "reach": 3,
        }
    ]
    garage = _floor("carport", "Garage", None, "garage")
    garage["rooms"] = [_room("parking", areas["garage"], (14, 0, 4, 6))]
    garage["walls"] = [
        _wall(f"garage_{i}", line)
        for i, line in enumerate(
            [(14, 0, 18, 0), (18, 0, 18, 6), (14, 6, 18, 6), (14, 0, 14, 6)]
        )
    ]
    garden = _floor("outdoors", "Outdoors", None, None)
    garden["rooms"] = [
        _room(key, areas["garden"], box, key)
        for key, box in [
            ("lawn", (-3, -2, 24, 17)),
            ("terrace", (0, 8, 7, 4)),
            ("driveway", (14, 6, 4, 9)),
        ]
    ]
    garden["objects"] = [
        _box(f"tree_{i}", "tree", (x, y, 2, 2), height=4)
        for i, (x, y) in enumerate([(-1.5, 2), (9, 13), (19, 10)])
    ]
    house["plans"] = [_ground(ground, areas), upstairs, garage, garden]
    house["trackers"] = [
        {
            "id": "watch",
            "name": "Watch",
            "entity": "sensor.watch_area",
            "icon": "mdi:watch",
        }
    ]
