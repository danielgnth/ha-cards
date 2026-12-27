"""What Better Areas knows about the house, as it is stored and as its page gets it.

`scripts/generate_protocol.py` turns this into `house.generated.ts` in
`frontend/src/domain`. What Home Assistant stores about an area itself (name, icon,
floor, temperature, humidity) is never copied into the parts that are stored.
"""

from typing import Literal, TypedDict

type PluginKey = Literal[
    "lights", "heating", "openings", "presence", "in_use", "schedules", "alarm"
]

type OpeningKind = Literal["window", "door", "garage", "passage"]
"""A passage is a gap in a wall. It has neither a contact nor a shutter."""

type Side = Literal["top", "right", "bottom", "left"]

type Hinge = Literal["left", "right"]
"""Seen from inside the room."""

type ScheduleKind = Literal["heating", "shutters", "in_use"]

type SunEvent = Literal["sunrise", "sunset"]

type GlowShape = Literal["round", "beam"]


class _AreaLight(TypedDict):
    entity: str


class AreaLight(_AreaLight, total=False):
    """A light of an area, or a switch that counts as one."""

    name: str
    icon: str


class AreaHeating(TypedDict, total=False):
    """What heats an area."""

    climate: str


class AreaPresence(TypedDict, total=False):
    """How to know whether somebody is there."""

    sensors: list[str]
    clear_after: int
    """Minutes without any of them until nobody is there anymore."""


class AreaUse(TypedDict, total=False):
    """What changes while an area is not in use."""

    heating: str
    """The preset."""
    shutters: int
    """The position, from 0 for closed to 100."""


class AreaSettings(TypedDict, total=False):
    """What the plugins know about an area. Each has the field of its own name."""

    lights: list[AreaLight]
    heating: AreaHeating
    presence: AreaPresence
    in_use: AreaUse


class AreaGroup(TypedDict):
    """Several areas that count as one, such as a guest room and its bathroom."""

    id: str
    name: str
    icon: str | None
    areas: list[str]


class OpeningPlace(TypedDict):
    """Where an opening is on the plan."""

    room: str
    """The id of a `PlanRoom`."""
    side: Side
    at: float
    """From the left or upper end of that side to the middle of the opening."""
    width: float


class _Opening(TypedDict):
    id: str
    kind: OpeningKind
    area: str


class Opening(_Opening, total=False):
    """A window, a door or a gate."""

    name: str
    contact: str
    """Is on while it is open."""
    shutter: str
    place: OpeningPlace
    is_double: bool
    """Has two sashes. Only the one with the hinge is ever drawn open."""
    opens_outwards: bool
    hinge: Hinge
    is_alarmed: bool


class PlanRoom(TypedDict):
    """A rectangle on a plan, in cells of half a metre. An area may have several."""

    id: str
    area: str
    x: float
    y: float
    width: float
    height: float
    is_outdoors: bool


class _PlanItem(TypedDict):
    entity: str
    x: float
    y: float


class PlanItem(_PlanItem, total=False):
    """A light or sensor on a plan."""

    shape: GlowShape
    reach: float
    angle: int
    """How wide a beam is, in degrees."""
    direction: int
    """In degrees, clockwise from the right."""


class Plan(TypedDict):
    """One floor from above. Outdoors is part of the ground floor."""

    id: str
    name: str
    floor: str | None
    """The id of the floor in Home Assistant."""
    rooms: list[PlanRoom]
    items: list[PlanItem]


class _Moment(TypedDict):
    at: int
    """In minutes since midnight. With the sun, only shown and to fall back to."""


class Moment(_Moment, total=False):
    """When a part of a schedule begins or ends."""

    sun: SunEvent
    offset: int
    """Minutes after the sun event, or before it if negative."""
    not_before: int
    not_after: int


class SchedulePart(TypedDict):
    """A time of the day with one value. Between parts, the layers below apply."""

    begin: Moment
    end: Moment
    value: str
    """A preset for heating, a position for shutters, `on` or `off` for in use."""


class ScheduleDays(TypedDict):
    """The same day for some days of the week, of which 0 is Monday."""

    days: list[int]
    parts: list[SchedulePart]


class ScheduleRow(TypedDict):
    """The week of an area, of a group, or of all areas."""

    target: str | None
    """The id of an area or a group, or nothing for all areas."""
    except_areas: list[str]
    """Areas and groups that are left out. Only matters to a row for all areas."""
    week: list[ScheduleDays]


class ScheduleCondition(TypedDict):
    """When an override applies. Plugins provide the kinds and know their options."""

    kind: str
    options: dict[str, str]


class ScheduleLayer(TypedDict):
    """A schedule that only says what differs from the ones below it."""

    id: str
    name: str
    color: str | None
    is_enabled: bool
    condition: ScheduleCondition | None
    """The normal schedule has none."""
    rows: dict[ScheduleKind, list[ScheduleRow]]


class House(TypedDict):
    """Everything that is stored."""

    plugins: list[PluginKey]
    """Those that are switched on."""
    areas: dict[str, AreaSettings]
    """By the id of an area or a group."""
    groups: list[AreaGroup]
    openings: list[Opening]
    plans: list[Plan]
    schedules: list[ScheduleLayer]
    """The upper ones win. The last one is the normal schedule."""
    alarm: str | None
    """The control panel whose state openings show."""


class AreaInfo(TypedDict):
    """An area as Home Assistant knows it."""

    id: str
    name: str
    icon: str | None
    floor: str | None
    temperature: str | None
    humidity: str | None
    occupancy: str | None
    """Only since Home Assistant stores that."""


class FloorInfo(TypedDict):
    """A floor as Home Assistant knows it."""

    id: str
    name: str
    level: int | None


type HintKind = Literal[
    "contact_missing",
    "light_not_placed",
    "without_area",
    "entity_missing",
    "preset_missing",
]


class HouseHint(TypedDict):
    """Something that should be sorted out."""

    kind: HintKind
    subject: str
    """The id of an opening, or an entity."""
    area: str | None


class HouseSnapshot(TypedDict):
    """What the page of Better Areas gets, again after each change."""

    house: House
    areas: list[AreaInfo]
    floors: list[FloorInfo]
    hints: list[HouseHint]
    has_occupancy: bool
    """Whether this version of Home Assistant stores the occupancy of an area."""
    revision: int
    """Saving needs the one that was changed, so nobody overwrites somebody else.

    It depends on the content alone, so it also means something after a restart."""


class ScheduleSegment(TypedDict):
    """A time of a day with what applies then."""

    begin: int
    end: int
    value: str
    layer: str | None
    """The layer it comes from, or nothing if the area is not in use then."""
    row: str | None
    """The target of the row in that layer, or nothing for the one of all areas."""


class ScheduleDay(TypedDict):
    """What applies to an area on a day, from all layers together."""

    kind: ScheduleKind
    area: str
    segments: list[ScheduleSegment]


type ScheduleReason = Literal["schedule", "not_in_use", "by_hand"]


class ScheduleNow(TypedDict):
    """What applies to an area right now, and why."""

    kind: ScheduleKind
    area: str
    value: str | None
    reason: ScheduleReason
    layer: str | None
    until: str | None
    """An ISO time, or nothing if it does not end within a day."""


class ScheduleState(TypedDict):
    """What the page shows about schedules, again after each change."""

    day: str
    layers: list[str]
    """The ids of those that apply right now."""
    today: list[ScheduleDay]
    now: list[ScheduleNow]


class ScheduleImport(TypedDict):
    """The schedules of another integration, to look at before saving them."""

    schedules: list[ScheduleLayer]
    areas: list[str]
    """Those that got a week."""
    missing: list[str]
    """Thermostats that belong to no area."""
    has_rules: bool
    """It switched schedules by itself, which has to be set up again."""
