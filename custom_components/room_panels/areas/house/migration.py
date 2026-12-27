"""Convert the first rectangle plans from half-metre cells."""

from collections import defaultdict
from dataclasses import dataclass
from itertools import pairwise
import math
from typing import Any, cast

from homeassistant.core import HomeAssistant, valid_entity_id
from homeassistant.helpers import floor_registry as fr

from .geometry import blank_plan, host, on_border, outdoors
from .model import (
    BuildingKind,
    House,
    OpeningPlace,
    Plan,
    PlanItem,
    PlanRoom,
    RoomKind,
    WallKind,
)


def _outside(area: str) -> RoomKind:
    for word, kind in (
        ("terr", "terrace"),
        ("patio", "terrace"),
        ("drive", "driveway"),
        ("einfahrt", "driveway"),
        ("balc", "balcony"),
        ("balk", "balcony"),
    ):
        if word in area.casefold():
            return cast(RoomKind, kind)
    return "lawn"


def _metres(value: float) -> float:
    if not math.isfinite(value):
        raise ValueError
    return value / 2


def _room(old: dict[str, Any]) -> PlanRoom:
    x, y, w, h = (_metres(old[k]) for k in ("x", "y", "width", "height"))
    if w <= 0 or h <= 0 or not old.get("area") or not old.get("id"):
        raise ValueError
    return {
        "id": old["id"],
        "area": old["area"],
        "kind": _outside(old["area"]) if old["is_outdoors"] else "room",
        "outline": [
            {"x": x, "y": y},
            {"x": x + w, "y": y},
            {"x": x + w, "y": y + h},
            {"x": x, "y": y + h},
        ],
    }


@dataclass(frozen=True)
class _Edge:
    room: PlanRoom
    side: str
    start: float
    end: float


def _walls(plan: Plan, openings: list[dict[str, Any]]) -> None:
    lines = defaultdict[tuple[bool, float], list[_Edge]](list)
    for room in plan["rooms"]:
        a, _, b, _ = room["outline"]
        for side, y in (("top", a["y"]), ("bottom", b["y"])):
            lines[True, y].append(_Edge(room, side, a["x"], b["x"]))
        for side, x in (("left", a["x"]), ("right", b["x"])):
            lines[False, x].append(_Edge(room, side, a["y"], b["y"]))
    for (horizontal, fixed), edges in lines.items():
        cuts = sorted({point for edge in edges for point in (edge.start, edge.end)})
        for start, end in pairwise(cuts):
            shared = [e for e in edges if e.start <= start and end <= e.end]
            if not shared or (
                len(shared) > 1 and len({e.room["area"] for e in shared}) == 1
            ):
                continue
            key = f"{plan['id']}_wall_{len(plan['walls'])}"
            kind: WallKind = "inner" if len(shared) > 1 else "outer"
            plan["walls"].append(
                {
                    "id": key,
                    "kind": kind,
                    "begin": {"x": start, "y": fixed}
                    if horizontal
                    else {"x": fixed, "y": start},
                    "end": {"x": end, "y": fixed}
                    if horizontal
                    else {"x": fixed, "y": end},
                }
            )
            for edge in shared:
                _place(plan, openings, edge, start, end)


def _place(
    plan: Plan,
    openings: list[dict[str, Any]],
    edge: _Edge,
    start: float,
    end: float,
) -> None:
    for opening in openings:
        old = opening.get("place")
        if (
            not isinstance(old, dict)
            or old.get("room") != edge.room["id"]
            or old.get("side") != edge.side
        ):
            continue
        try:
            at = edge.start + _metres(old["at"])
            width = _metres(old["width"])
        except KeyError, TypeError, ValueError:
            continue
        if start <= at <= end and width > 0:
            opening["place"] = OpeningPlace(
                plan=plan["id"],
                wall=plan["walls"][-1]["id"],
                at=at - start,
                width=width,
                side="right" if edge.side in ("top", "right") else "left",
            )


def _convert(plan: Plan, old: dict[str, Any], garden: Plan) -> None:
    for rect in old.get("rooms", []):
        try:
            room = _room(rect)
        except KeyError, ValueError, TypeError:
            continue
        plan["rooms"].append(room)
    for i, source in enumerate(old.get("items", [])):
        try:
            entity = source["entity"]
            if not isinstance(entity, str) or not valid_entity_id(entity):
                continue
            item = cast(PlanItem, source.copy())
            item["id"] = f"{plan['id']}_item_{i}"
            item["kind"] = (
                "light" if entity.startswith(("light.", "switch.")) else "sensor"
            )
            item["x"], item["y"] = _metres(source["x"]), _metres(source["y"])
            if "reach" in source:
                item["reach"] = _metres(source["reach"])
        except KeyError, TypeError, ValueError:
            continue
        container = host(plan, item["x"], item["y"])
        dest = garden if container and container["kind"] != "room" else plan
        dest["items"].append(item)
    garden["rooms"].extend(r for r in plan["rooms"] if r["kind"] != "room")
    plan["rooms"] = [r for r in plan["rooms"] if r["kind"] == "room"]


def migrate(hass: HomeAssistant, old: dict[str, Any], house: House) -> House:
    """Keep unknown registry references and unplace orphaned openings."""
    house["plugins"] = [key for key in old["plugins"] if key != "in_use"]
    house["areas"] = old["areas"]
    for settings in old["areas"].values():
        settings.pop("in_use", None)
    house["alarm"] = old.get("alarm")
    house["groups"] = old.get("groups", [])
    house["schedules"] = [
        layer
        for layer in old["schedules"]
        if (layer.get("condition") or {}).get("kind") != "in_use"
    ]
    for layer in old["schedules"]:
        layer["rows"].pop("in_use", None)
    house["buildings"] = [
        {"id": "house", "kind": "house", "name": hass.config.location_name}
    ]
    floors = sorted(
        fr.async_get(hass).async_list_floors(),
        key=lambda f: (f.level is None, f.level or 0, f.name),
    )
    levels = {
        f.floor_id: f.level if f.level is not None else i for i, f in enumerate(floors)
    }
    sources = [p for p in old["plans"] if isinstance(p, dict) and p.get("id")]
    plans = [
        blank_plan(
            p["id"],
            p.get("name") or p["id"],
            p.get("floor"),
            levels.get(p.get("floor") or "", i),
        )
        for i, p in enumerate(sources)
    ]
    garden = outdoors(plans)
    for plan, source in zip(plans, sources, strict=True):
        _convert(plan, source, garden)
    house["plans"] = [*plans, garden]
    house["openings"] = old["openings"]
    for plan in house["plans"]:
        _walls(plan, old["openings"])
    for opening in old["openings"]:
        if not isinstance(opening.get("place"), dict) or "wall" not in opening["place"]:
            opening.pop("place", None)
    return house


def tie_railings(house: dict[str, Any]) -> None:
    """Make railings part of their balcony. They used to be walls of their own."""
    for plan in house.get("plans", []):
        loose = [w for w in plan["walls"] if w["kind"] == "railing"]
        for room in plan["rooms"]:
            if room["kind"] != "balcony":
                continue
            around = {
                wall["id"]
                for wall in loose
                if on_border(room, wall["begin"]) and on_border(room, wall["end"])
            }
            room.setdefault("railing", "bars" if around else "none")
            plan["walls"] = [w for w in plan["walls"] if w["id"] not in around]


_ONE_CHIMNEY = 0.75
"""In metres. Closer together, they were the same one, drawn on every floor."""


def raise_chimneys(house: dict[str, Any]) -> None:
    """Let chimneys go through the whole building. They used to be on a single floor."""
    buildings = {building["id"]: building for building in house.get("buildings", [])}
    for plan in house.get("plans", []):
        if not (building := buildings.get(plan["building"])):
            continue
        for old in [o for o in plan["objects"] if o["kind"] == "chimney"]:
            plan["objects"].remove(old)
            roof = building.setdefault("roof", usual_roof(building["kind"]))
            parts = roof.setdefault("parts", [])
            if any(
                part["kind"] == "chimney"
                and math.hypot(part["x"] - old["x"], part["y"] - old["y"])
                < _ONE_CHIMNEY
                for part in parts
            ):
                continue
            place = {key: old[key] for key in ("id", "x", "y", "width", "depth")}
            angle = old["angle"] % 360
            parts.append({**place, "kind": "chimney", "angle": angle})


def usual_roof(kind: BuildingKind) -> dict[str, Any]:
    """Return what a building has as long as nobody has chosen a roof."""
    if kind == "shed":
        return {"kind": "shed", "pitch": 10, "turns": 0}
    is_flat = kind in ("garage", "apartment")
    return {
        "kind": "flat" if is_flat else "gable",
        "pitch": 30 if is_flat else 35,
        "turns": 0,
    }
