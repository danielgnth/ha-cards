"""Queries on plan geometry in metres."""

from itertools import pairwise
from math import hypot

from .model import OpeningPlace, Plan, PlanPoint, PlanRoom


def _edges(room: PlanRoom) -> pairwise[tuple[PlanPoint, PlanPoint]]:
    points = room["outline"]
    return pairwise([*points, points[0]])


_CLOSE = 0.01
"""A centimetre. The corners of slanted rooms are rounded."""


def _on(a: PlanPoint, b: PlanPoint, x: float, y: float) -> bool:
    dx, dy = b["x"] - a["x"], b["y"] - a["y"]
    px, py = x - a["x"], y - a["y"]
    if not (length := hypot(dx, dy)):
        return False
    along = (dx * px + dy * py) / length
    return (
        abs(dx * py - dy * px) / length <= _CLOSE
        and -_CLOSE <= along <= length + _CLOSE
    )


def _contains(room: PlanRoom, x: float, y: float) -> bool:
    inside = False
    for a, b in _edges(room):
        if _on(a, b, x, y):
            return True
        if (a["y"] > y) != (b["y"] > y) and x < a["x"] + (b["x"] - a["x"]) * (
            y - a["y"]
        ) / (b["y"] - a["y"]):
            inside = not inside
    return inside


def on_border(room: PlanRoom, point: PlanPoint) -> bool:
    """Test whether a point is on the outline of a room."""
    return any(_on(a, b, point["x"], point["y"]) for a, b in _edges(room))


def _size(room: PlanRoom) -> float:
    return abs(sum(a["x"] * b["y"] - a["y"] * b["x"] for a, b in _edges(room)))


def host(plan: Plan, x: float, y: float) -> PlanRoom | None:
    """Return the smallest enclosing room, including the boundary."""
    return min(
        (r for r in plan["rooms"] if r["kind"] != "hole" and _contains(r, x, y)),
        key=_size,
        default=None,
    )


def borders(plan: Plan, rooms: list[PlanRoom], place: OpeningPlace) -> bool:
    """Test the opening's centre, since a wall can span several rooms."""
    if place["plan"] != plan["id"]:
        return False
    wall = next(w for w in plan["walls"] if w["id"] == place["wall"])
    start, end = wall["begin"], wall["end"]
    dx, dy = end["x"] - start["x"], end["y"] - start["y"]
    if not (length := hypot(dx, dy)):
        return False
    x = start["x"] + dx * place["at"] / length
    y = start["y"] + dy * place["at"] / length
    return any(_on(a, b, x, y) for room in rooms for a, b in _edges(room))


def blank_plan(key: str, name: str, floor: str | None, level: int) -> Plan:
    """Start a floor without assuming a layout."""
    return {
        "id": key,
        "name": name,
        "building": "house",
        "floor": floor,
        "level": level,
        "height": 2.8,
        "walls": [],
        "items": [],
        "objects": [],
        "rooms": [],
        "roofs": [],
    }


def outdoors(plans: list[Plan]) -> Plan:
    """Avoid collisions with floor ids chosen by Home Assistant."""
    key = "outdoors"
    while any(p["id"] == key for p in plans):
        key += "_"
    return {**blank_plan(key, "Outdoors", None, 0), "building": None}
