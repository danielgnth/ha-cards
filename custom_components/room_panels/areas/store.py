"""The house, stored independently of the Room Panels config entry."""

from collections.abc import Iterable
import logging
import math
from typing import Any, Final, cast, get_args

import probatio as p

from homeassistant.core import HomeAssistant
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.storage import Store

from . import house as h
from .schedule import DAY

_LOGGER = logging.getLogger(__name__)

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

_SETTINGS = _fields(
    h.AreaSettings,
    lights=[_fields(h.AreaLight, entity=_ENTITY, name=str, icon=str)],
    heating=_fields(h.AreaHeating, climate=_ENTITY),
    presence=_fields(
        h.AreaPresence,
        sensors=p.All([_ENTITY], p.Unique()),
        clear_after=p.All(_integer, p.Range(min=0, max=2**31 - 1)),
    ),
    in_use=_fields(
        h.AreaUse, heating=str, shutters=p.All(_integer, p.Range(min=0, max=100))
    ),
)
_GROUP = _fields(
    h.AreaGroup, id=_ID, name=str, icon=_NULLABLE, areas=p.All([_ID], p.Unique())
)
_PLACE = _fields(
    h.OpeningPlace,
    room=_ID,
    side=p.In(get_args(h.Side.__value__)),
    at=_NUMBER,
    width=_SIZE,
)
_OPENING = _fields(
    h.Opening,
    id=_ID,
    kind=p.In(get_args(h.OpeningKind.__value__)),
    area=_ID,
    name=str,
    contact=_ENTITY,
    shutter=_ENTITY,
    place=_PLACE,
    is_double=bool,
    opens_outwards=bool,
    hinge=p.In(get_args(h.Hinge.__value__)),
    is_alarmed=bool,
)
_ROOM = _fields(
    h.PlanRoom,
    id=_ID,
    area=_ID,
    x=_NUMBER,
    y=_NUMBER,
    width=_SIZE,
    height=_SIZE,
    is_outdoors=bool,
)
_ITEM = _fields(
    h.PlanItem,
    entity=_ENTITY,
    x=_NUMBER,
    y=_NUMBER,
    shape=p.In(get_args(h.GlowShape.__value__)),
    reach=_SIZE,
    angle=p.All(_integer, p.Range(min=0, max=360)),
    direction=_integer,
)
_PLAN = _fields(h.Plan, id=_ID, name=str, floor=_NULLABLE, rooms=[_ROOM], items=[_ITEM])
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
_LAYER = _fields(
    h.ScheduleLayer,
    id=_ID,
    name=str,
    color=_NULLABLE,
    is_enabled=bool,
    condition=p.Any(None, _CONDITION),
    rows={p.In(get_args(h.ScheduleKind.__value__)): [_ROW]},
)
_SCHEMA = p.Schema(
    _fields(
        h.House,
        plugins=p.All([p.In(get_args(h.PluginKey.__value__))], p.Unique()),
        areas={_ID: _SETTINGS},
        groups=[_GROUP],
        openings=[_OPENING],
        plans=[_PLAN],
        schedules=[_LAYER],
        alarm=p.Any(None, _ENTITY),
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
        "alarm": None,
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
    rooms = _unique(
        "room", (room["id"] for plan in house["plans"] for room in plan["rooms"])
    )
    _unique("opening", (opening["id"] for opening in house["openings"]))
    for opening in house["openings"]:
        if (place := opening.get("place")) and place["room"] not in rooms:
            msg = f"Opening {opening['id']} refers to unknown room {place['room']}"
            raise p.Invalid(msg)
        if opening["kind"] == "passage" and (
            "contact" in opening or "shutter" in opening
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


class HouseStore:
    """Keep the current house and coalesce writes to disk."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Open the versioned store."""
        self._hass = hass
        self._store = Store[h.House](hass, 1, KEY)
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
