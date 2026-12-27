"""The house, stored independently of the Room Panels config entry."""

from collections.abc import Iterable
from copy import deepcopy
import logging
import math
from typing import Any, Final, cast, get_args

import probatio as p

from custom_components.room_panels.const import DAY
from homeassistant.core import HomeAssistant
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.storage import Store

from . import model as h
from .migration import migrate, raise_chimneys, tie_railings

_LOGGER = logging.getLogger(__name__)

VERSION: Final = 2
MINOR_VERSION: Final = 3
KEY: Final = "room_panels.areas"
INVALID: Final = f"{KEY}.invalid"

SCHEMAS: dict[type, dict[Any, Any]] = {}


def _fields(model: Any, **checks: Any) -> dict[Any, Any]:
    required = model.__required_keys__
    schema = {
        (p.Required(key) if key in required else p.Optional(key)): check
        for key, check in checks.items()
    }
    SCHEMAS[model] = schema
    return schema


def _integer(value: object) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        msg = "Expected a whole number"
        raise p.Invalid(msg)
    return value


def _finite(value: float) -> float:
    if not math.isfinite(value):
        msg = "Expected a finite coordinate"
        raise p.Invalid(msg)
    return value


_ID = p.All(str, p.Match(r"\S"))
_NUMBER = p.All(float, _finite)
_SIZE = p.All(_NUMBER, p.Range(min=0, min_included=False))
_MINUTE = p.All(_integer, p.Range(min=0, max=DAY))
_ENTITY = p.All(str, cv.entity_id)
_NULLABLE = p.Any(None, str)

_PRESETS = {_ID: p.All(_NUMBER, p.Range(min=0, max=100))}
_SETTINGS = _fields(
    h.AreaSettings,
    lights=[_fields(h.AreaLight, entity=_ENTITY, name=str, icon=str)],
    heating=_fields(h.AreaHeating, climate=_ENTITY, presets=_PRESETS),
    presence=_fields(
        h.AreaPresence,
        sensors=p.All([_ENTITY], p.Unique()),
        clear_after=p.All(_integer, p.Range(min=0, max=2**31 - 1)),
    ),
)
_GROUP = _fields(
    h.AreaGroup, id=_ID, name=str, icon=_NULLABLE, areas=p.All([_ID], p.Unique())
)
_PLACE = _fields(
    h.OpeningPlace,
    plan=_ID,
    wall=_ID,
    side=p.In(get_args(h.WallSide.__value__)),
    at=_NUMBER,
    width=_SIZE,
)
_OPENING = _fields(
    h.Opening,
    id=_ID,
    kind=p.In(get_args(h.OpeningKind.__value__)),
    area=p.Any(None, _ID),
    sill=_NUMBER,
    height=_SIZE,
    name=str,
    contact=_ENTITY,
    second_contact=_ENTITY,
    stays_shut=bool,
    shutter=_ENTITY,
    place=_PLACE,
    is_double=bool,
    opens_outwards=bool,
    hinge=p.In(get_args(h.Hinge.__value__)),
    is_alarmed=bool,
)
_LEVEL = p.All(_NUMBER, p.Range(min=-1000, max=1000))
_POINT = _fields(h.PlanPoint, x=_NUMBER, y=_NUMBER)
_WALL = _fields(
    h.Wall,
    id=_ID,
    kind=p.In(get_args(h.WallKind.__value__)),
    begin=_POINT,
    end=_POINT,
    height=_SIZE,
)
_ROOM = _fields(
    h.PlanRoom,
    id=_ID,
    area=p.Any(None, _ID),
    kind=p.In(get_args(h.RoomKind.__value__)),
    name=str,
    outline=p.All([_POINT], p.Length(min=3)),
    railing=p.In(get_args(h.RailingKind.__value__)),
    floor=p.In(get_args(h.FloorKind.__value__)),
    elevation=_LEVEL,
    slope=p.All(_NUMBER, p.Range(min=0, max=100)),
)
_GROUND = _fields(
    h.GroundPoint, id=_ID, x=_NUMBER, y=_NUMBER, height=_LEVEL, reach=_SIZE
)
_ITEM = _fields(
    h.PlanItem,
    id=_ID,
    kind=p.In(get_args(h.ItemKind.__value__)),
    entity=p.Any(None, _ENTITY),
    x=_NUMBER,
    y=_NUMBER,
    height=_NUMBER,
    targets=[_fields(h.ItemTarget, x=_ENTITY, y=_ENTITY)],
    panel=_ID,
    screen=_ID,
    shape=p.In(get_args(h.GlowShape.__value__)),
    reach=_SIZE,
    angle=p.All(_integer, p.Range(min=0, max=360)),
    direction=_integer,
)
_BOX = {
    "id": _ID,
    "x": _NUMBER,
    "y": _NUMBER,
    "width": _SIZE,
    "depth": _SIZE,
    "angle": _integer,
}
_OBJECT = _fields(
    h.PlanObject,
    **_BOX,
    kind=p.In(get_args(h.ObjectKind.__value__)),
    height=_SIZE,
    is_mirrored=bool,
)
_ROOF = _fields(
    h.Roof,
    **_BOX,
    kind=p.In(get_args(h.RoofKind.__value__)),
    base=_NUMBER,
    rise=_NUMBER,
    has_posts=bool,
    color=p.In(get_args(h.RoofColor.__value__)),
)
_PANELS = p.All(_integer, p.Range(min=1, max=40))
_ROOF_PART = _fields(
    h.RoofPart,
    id=_ID,
    kind=p.In(get_args(h.RoofPartKind.__value__)),
    x=_NUMBER,
    y=_NUMBER,
    columns=_PANELS,
    rows=_PANELS,
    is_landscape=bool,
    angle=p.All(_integer, p.Range(min=0, max=359)),
    height=_SIZE,
    width=_SIZE,
    depth=_SIZE,
    level=_integer,
)
_PLAN = _fields(
    h.Plan,
    id=_ID,
    name=str,
    floor=_NULLABLE,
    building=p.Any(None, _ID),
    level=_integer,
    height=_SIZE,
    walls=[_WALL],
    rooms=[_ROOM],
    items=[_ITEM],
    objects=[_OBJECT],
    roofs=[_ROOF],
    ground=[_GROUND],
    picture=_fields(
        h.PlanPicture,
        image=p.All(str, p.Match(r"^[0-9a-f]{32}\Z")),
        x=_NUMBER,
        y=_NUMBER,
        width=_SIZE,
        height=_SIZE,
    ),
)
_MOMENT = _fields(
    h.Moment,
    at=_MINUTE,
    sun=p.In(get_args(h.SunEvent.__value__)),
    offset=_integer,
    not_before=_MINUTE,
    not_after=_MINUTE,
)
_PART = _fields(h.SchedulePart, begin=_MOMENT, end=_MOMENT, value=str)
_DAYS = _fields(
    h.ScheduleDays,
    days=p.All([p.All(_integer, p.Range(min=0, max=6))], p.Unique()),
    parts=[_PART],
)
_ROW = _fields(
    h.ScheduleRow,
    target=p.Any(None, _ID),
    except_areas=p.All([_ID], p.Unique()),
    week=[_DAYS],
)
_CONDITION = _fields(h.ScheduleCondition, kind=_ID, options={str: str})
_CHANGE = _fields(h.PresetChange, target=p.Any(None, _ID), temperatures=_PRESETS)
_LAYER = _fields(
    h.ScheduleLayer,
    id=_ID,
    name=str,
    color=_NULLABLE,
    is_enabled=bool,
    condition=p.Any(None, _CONDITION),
    rows={p.In(get_args(h.ScheduleKind.__value__)): [_ROW]},
    presets=[_CHANGE],
)
_SCHEMA = p.Schema(
    _fields(
        h.House,
        plugins=p.All([p.In(get_args(h.PluginKey.__value__))], p.Unique()),
        areas={_ID: _SETTINGS},
        groups=[_GROUP],
        openings=[_OPENING],
        plans=[_PLAN],
        buildings=[
            _fields(
                h.Building,
                id=_ID,
                name=str,
                kind=p.In(get_args(h.BuildingKind.__value__)),
                angle=p.All(_integer, p.Range(min=0, max=359)),
                pivot=_POINT,
                elevation=_LEVEL,
                roof=_fields(
                    h.BuildingRoof,
                    kind=p.In(get_args(h.RoofKind.__value__)),
                    pitch=p.All(_integer, p.Range(min=5, max=60)),
                    turns=p.All(_integer, p.Range(min=0, max=3)),
                    color=p.In(get_args(h.RoofColor.__value__)),
                    overhang=p.All(_NUMBER, p.Range(min=0, max=3)),
                    parts=[_ROOF_PART],
                ),
            )
        ],
        trackers=[_fields(h.Tracker, id=_ID, name=str, icon=_NULLABLE, entity=_ENTITY)],
        presets=_PRESETS,
        by_hand=_fields(
            h.ByHand,
            minutes=p.All(_integer, p.Range(min=5, max=7 * DAY)),
            end=p.In(get_args(h.HoldEnd.__value__)),
        ),
        schedules=[_LAYER],
        alarm=p.Any(None, _ENTITY),
        north=p.All(_integer, p.Range(min=0, max=359)),
    )
)


def empty_house() -> h.House:
    """Return a new house with just the normal schedule."""
    return {
        "plugins": ["lights", "heating", "openings", "presence", "schedules"],
        "areas": {},
        "groups": [],
        "openings": [],
        "plans": [],
        "buildings": [],
        "trackers": [],
        "presets": {"frost": 7, "eco": 17, "comfort": 20, "boost": 22},
        "by_hand": {"minutes": 120, "end": "duration"},
        "alarm": None,
        "north": 0,
        "schedules": [
            {
                "id": "normal",
                "name": "Normal",
                "color": None,
                "is_enabled": True,
                "condition": None,
                "rows": {},
            }
        ],
    }


def _unique(kind: str, ids: Iterable[str]) -> set[str]:
    seen: set[str] = set()
    for key in ids:
        if key in seen:
            msg = f"Duplicate {kind} id: {key}"
            raise p.Invalid(msg)
        seen.add(key)
    return seen


def checked_house(data: object) -> h.House:
    """Validate a whole house, including references between its parts."""
    house = cast(h.House, _SCHEMA(data))
    groups = _unique("group", (group["id"] for group in house["groups"]))
    if any(groups.intersection(group["areas"]) for group in house["groups"]):
        msg = "A group cannot contain another group"
        raise p.Invalid(msg)
    for settings in house["areas"].values():
        _unique("light", (light["entity"] for light in settings.get("lights", [])))
    _unique("plan", (plan["id"] for plan in house["plans"]))
    buildings = _unique("building", (b["id"] for b in house["buildings"]))
    _unique("tracker", (t["id"] for t in house["trackers"]))
    plans = house["plans"]
    if sum(pn["building"] is None for pn in plans) > 1 or any(
        pn["building"] is not None and pn["building"] not in buildings for pn in plans
    ):
        msg = "Unknown building or multiple outdoor plans"
        raise p.Invalid(msg)
    for key in ("rooms", "items", "walls", "objects", "roofs"):
        _unique(key, (entry["id"] for plan in plans for entry in plan[key]))
    _unique("ground", (g["id"] for plan in plans for g in plan.get("ground", [])))
    walls = {(plan["id"], wall["id"]) for plan in plans for wall in plan["walls"]}
    _unique("opening", (opening["id"] for opening in house["openings"]))
    for opening in house["openings"]:
        if (place := opening.get("place")) and (
            place["plan"],
            place["wall"],
        ) not in walls:
            msg = "Unknown wall"
            raise p.Invalid(msg)
        if not opening.get("is_double"):
            opening.pop("second_contact", None)
        if opening["kind"] == "passage" and (
            "contact" in opening or "second_contact" in opening or "shutter" in opening
        ):
            msg = "A passage cannot have a contact or shutter"
            raise p.Invalid(msg)
    layers = house["schedules"]
    _unique("schedule", (layer["id"] for layer in layers))
    if (
        not layers
        or layers[-1]["condition"] is not None
        or any(layer["condition"] is None for layer in layers[:-1])
    ):
        msg = "Only the last schedule layer must have no condition"
        raise p.Invalid(msg)
    return house


def _readable[T](parts: list[T], schema: p.Schema) -> list[T]:
    result = []
    for part in parts:
        try:
            schema(part)
        except p.Invalid:
            continue
        result.append(part)
    return result


class _Storage(Store[h.House]):
    """Whatever has been drawn stays usable: `tests/house-*.json` never change.

    New fields are optional, or get their default here with the next minor version.
    """

    async def _async_migrate_func(
        self, old_major_version: int, _old_minor_version: int, old_data: dict[str, Any]
    ) -> h.House:
        if old_major_version == VERSION:
            tie_railings(old_data)
            raise_chimneys(old_data)
            return cast(h.House, {"north": 0, **old_data})
        if (
            old_major_version != 1
            or not {"areas", "plans", "openings", "plugins", "schedules"}
            <= old_data.keys()
        ):
            return cast(h.House, old_data)
        try:
            converted = migrate(self.hass, deepcopy(old_data), empty_house())
            for plan in converted["plans"]:
                plan["items"] = _readable(plan["items"], p.Schema(_ITEM))
            converted["openings"] = _readable(converted["openings"], p.Schema(_OPENING))
            return checked_house(converted)
        except (
            KeyError,
            AttributeError,
            TypeError,
            ValueError,
            OverflowError,
            p.Invalid,
        ):
            # Preserve the original when even the schedules or settings are damaged.
            return cast(h.House, old_data)


class HouseStore:
    """Keep the current house and coalesce writes to disk."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Open the versioned store."""
        self._hass = hass
        self._store = _Storage(hass, VERSION, KEY, minor_version=MINOR_VERSION)
        self.house = empty_house()

    async def async_load(self) -> None:
        """Read a saved house, if any.

        One that cannot be read is put aside, so that the displays still work.
        """
        if (data := await self._store.async_load()) is None:
            return
        try:
            self.house = checked_house(data)
        except p.Invalid as err:
            _LOGGER.warning("No areas, put aside as %s: %s", INVALID, err)
            await Store[Any](self._hass, 1, INVALID).async_save(data)

    def save(self, house: h.House) -> None:
        """Schedule a write of the validated house."""
        self.house = house
        self._store.async_delay_save(lambda: self.house, 5)
