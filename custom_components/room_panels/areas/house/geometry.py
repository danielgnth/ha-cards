"""Queries on plan geometry in metres."""

from itertools import pairwise
from math import cos, hypot, radians, sin
from typing import NamedTuple

from .model import Building, House, OpeningPlace, Plan, PlanPoint, PlanRoom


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
    if place["plan"] != plan["id"] or not (centre := _centre(plan, place)):
        return False
    return any(on_border(room, centre) for room in rooms)


def _centre(plan: Plan, place: OpeningPlace) -> PlanPoint | None:
    wall = next(w for w in plan["walls"] if w["id"] == place["wall"])
    start, end = wall["begin"], wall["end"]
    dx, dy = end["x"] - start["x"], end["y"] - start["y"]
    if not (length := hypot(dx, dy)):
        return None
    along = place["at"] / length
    return {"x": start["x"] + dx * along, "y": start["y"] + dy * along}


_AROUND = 2.5
"""How much of the plot is shown around a building, in metres."""


class Cutout(NamedTuple):
    """A part of a plan, in metres."""

    left: float
    top: float
    right: float
    bottom: float

    def has(self, point: PlanPoint) -> bool:
        """Test whether a point is in this part."""
        return (
            self.left <= point["x"] <= self.right
            and self.top <= point["y"] <= self.bottom
        )

    def has_opening(self, plan: Plan, place: OpeningPlace) -> bool:
        """Test whether an opening of the plan is in this part."""
        centre = _centre(plan, place)
        return centre is not None and self.has(centre)

    def of(self, plan: Plan) -> Plan:
        """Leave out the rooms and items that are not in this part."""
        rooms = [
            PlanRoom(**{**room, "outline": outline})
            for room in plan["rooms"]
            if (outline := self._clip(room["outline"]))
        ]
        items = [i for i in plan["items"] if self.has({"x": i["x"], "y": i["y"]})]
        return {**plan, "rooms": rooms, "items": items}

    def _clip(self, points: list[PlanPoint]) -> list[PlanPoint]:
        """Cut an outline at each of the four sides, so that labels stay in view."""
        points = _cut(points, (1, 0, self.left))
        points = _cut(points, (-1, 0, -self.right))
        points = _cut(points, (0, 1, self.top))
        return _cut(points, (0, -1, -self.bottom))


def _cut(points: list[PlanPoint], side: tuple[int, int, float]) -> list[PlanPoint]:
    """Keep what is on the inner side of a line."""
    across, down, limit = side
    result: list[PlanPoint] = []
    for a, b in pairwise([*points, *points[:1]]):
        before = a["x"] * across + a["y"] * down - limit
        after = b["x"] * across + b["y"] * down - limit
        if before >= 0:
            result.append(a)
        if before * after < 0:
            share = before / (before - after)
            result.append(
                {
                    "x": a["x"] + (b["x"] - a["x"]) * share,
                    "y": a["y"] + (b["y"] - a["y"]) * share,
                }
            )
    return result


def _on_plot(building: Building, point: PlanPoint) -> PlanPoint:
    """Turn a point of a building's own plan to where it is on the plot."""
    angle, pivot = building.get("angle"), building.get("pivot")
    if not angle or not pivot:
        return point
    turn = radians(angle)
    x, y = point["x"] - pivot["x"], point["y"] - pivot["y"]
    return {
        "x": pivot["x"] + x * cos(turn) - y * sin(turn),
        "y": pivot["y"] + x * sin(turn) + y * cos(turn),
    }


def surroundings(house: House, building: Building) -> Cutout | None:
    """Return the part of the plot with the building, if it has a ground floor."""
    corners: list[PlanPoint] = []
    for plan in house["plans"]:
        if plan["building"] != building["id"] or plan["level"] != 0:
            continue
        for wall in plan["walls"]:
            if wall["kind"] == "outer":
                corners += (wall["begin"], wall["end"])
        for room in plan["rooms"]:
            if room["kind"] == "room":
                corners += room["outline"]
    points = [_on_plot(building, corner) for corner in corners]
    if not points:
        return None
    return Cutout(
        min(p["x"] for p in points) - _AROUND,
        min(p["y"] for p in points) - _AROUND,
        max(p["x"] for p in points) + _AROUND,
        max(p["y"] for p in points) + _AROUND,
    )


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
