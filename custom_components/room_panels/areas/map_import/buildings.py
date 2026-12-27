"""Understands how buildings are described by surveys and by OpenStreetMap."""

from collections import defaultdict
from collections.abc import Iterable, Iterator, Sequence
from typing import Any, Final

from custom_components.room_panels.areas.house.model import PlanPoint, SurveyedBuilding

from .places import Middle

type Point = tuple[float, float, float]
"""To the east, to the south, and up."""

_GROUND: Final = 710
_ROOF: Final = 712
_LOWER: Final = {"garage", "garages", "carport", "shed", "hut", "roof", "greenhouse"}
_FARTHEST: Final = 100_000
_STOREY: Final = 2.9
_MOST_CORNERS: Final = 200
_LARGEST_ROOF: Final = 18_000
"""No house has more, and it has to fit into `surroundings.py`."""


def _turn(a: Point, b: Point, c: Point) -> float:
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])


def _is_inside(p: Point, a: Point, b: Point, c: Point) -> bool:
    """Test another corner. One on the edge is in the way as well."""
    if p[:2] in (a[:2], b[:2], c[:2]):
        return False
    return _turn(a, b, p) >= 0 and _turn(b, c, p) >= 0 and _turn(c, a, p) >= 0


def triangles(ring: Sequence[Point]) -> Iterator[tuple[Point, Point, Point]]:
    """Cut off one corner after the other that has no other corner inside."""
    left = list(ring)
    area = sum(
        a[0] * b[1] - b[0] * a[1]
        for a, b in zip(left, [*left[1:], left[0]], strict=True)
    )
    if area < 0:
        left.reverse()
    while len(left) >= 3:  # noqa: PLR2004
        for i, corner in enumerate(left):
            before, after = left[i - 1], left[(i + 1) % len(left)]
            if _turn(before, corner, after) > 1e-6 and not any(  # noqa: PLR2004
                _is_inside(p, before, corner, after) for p in left
            ):
                yield before, corner, after
                del left[i]
                break
        else:
            # Only corners in line are left, or the outline crosses itself.
            del left[0]


def _checked(height: float) -> float:
    if not abs(height) < _FARTHEST:
        msg = "Not on earth"
        raise ValueError(msg)
    return round(height, 2)


def _ring(
    middle: Middle, corners: Iterable[Sequence[float]], height: float = 0
) -> list[Point]:
    points: list[Point] = []
    for corner in corners:
        x, y = middle.metres(corner[0], corner[1])
        if not (abs(x) < _FARTHEST and abs(y) < _FARTHEST):
            msg = "Not nearby"
            raise ValueError(msg)
        point = (
            round(x, 2),
            round(y, 2),
            _checked(corner[2]) if len(corner) > 2 else height,  # noqa: PLR2004
        )
        if not points or point != points[-1]:
            points.append(point)
    if len(points) > 1 and points[0] == points[-1]:
        points.pop()
    return points


def _flat(faces: Iterable[Sequence[Point]]) -> list[float]:
    return [
        value
        for ring in faces
        for triangle in triangles(ring)
        for corner in triangle
        for value in corner
    ]


def _outline(ring: Sequence[Point]) -> list[PlanPoint]:
    return [{"x": x, "y": y} for x, y, _ in ring]


def surveyed(features: Iterable[Any], middle: Middle) -> list[SurveyedBuilding]:
    """Put together buildings of the surveys, which come as one surface each."""
    parts: dict[object, dict[int, list[list[Point]]]] = defaultdict(
        lambda: defaultdict(list)
    )
    for feature in features:
        properties, geometry = feature["properties"], feature["geometry"]
        polygons = geometry["coordinates"]
        if geometry["type"] == "Polygon":
            polygons = [polygons]
        rings = [_ring(middle, polygon[0]) for polygon in polygons]
        parts[properties["building_id"]][properties["surface_class"]] += [
            ring
            for ring in rings
            if 3 <= len(ring) <= _MOST_CORNERS  # noqa: PLR2004
        ]
    result: list[SurveyedBuilding] = []
    for surfaces in parts.values():
        ground, roof = surfaces[_GROUND], surfaces[_ROOF]
        faces = _flat(roof) if ground else []
        if 0 < len(faces) <= _LARGEST_ROOF:
            result.append(
                {
                    "outlines": [_outline(ring) for ring in ground],
                    "base": min(z for ring in ground for *_, z in ring),
                    "roof": faces,
                    "has_roof": True,
                }
            )
    return result


def _number(tags: dict[str, str], key: str) -> float | None:
    try:
        return float(tags.get(key, "").removesuffix("m").strip().replace(",", "."))
    except ValueError:
        return None


def _height(tags: dict[str, str]) -> float:
    if height := _number(tags, "height"):
        return min(300, max(2, height))
    if levels := _number(tags, "building:levels"):
        return min(300, max(1, levels) * _STOREY)
    return 2.6 if tags.get("building") in _LOWER else 2 * _STOREY


def mapped(elements: Iterable[Any], middle: Middle) -> list[SurveyedBuilding]:
    """Turn outlines of OpenStreetMap into buildings that stand at height 0."""
    result: list[SurveyedBuilding] = []
    for element in elements:
        tags = element.get("tags", {})
        if element["type"] == "relation":
            ways = [
                m["geometry"]
                for m in element.get("members", [])
                if m.get("role") == "outer" and m.get("geometry")
            ]
        else:
            ways = [element.get("geometry", [])]
        height = _height(tags)
        rings = [
            _ring(middle, ((p["lon"], p["lat"]) for p in way), height)
            for way in ways
            if 3 < len(way) <= _MOST_CORNERS and way[0] == way[-1]  # noqa: PLR2004
        ]
        if 0 < len(faces := _flat(rings)) <= _LARGEST_ROOF:
            result.append(
                {
                    "outlines": [_outline(ring) for ring in rings],
                    "base": 0,
                    "roof": faces,
                    "has_roof": False,
                }
            )
    return result


def lifted(building: SurveyedBuilding, by: float) -> SurveyedBuilding:
    """Put a building on higher or lower ground."""
    return {
        **building,
        "base": round(building["base"] + by, 2),
        "roof": [
            round(value + by, 2) if i % 3 == 2 else value  # noqa: PLR2004
            for i, value in enumerate(building["roof"])
        ],
    }
