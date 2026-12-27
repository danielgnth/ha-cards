"""What Better Areas knows about the house, as it is stored and as its page gets it.

`scripts/generate_protocol.py` turns this into `house.generated.ts` in
`frontend/src/shared/domain`. What Home Assistant stores about an area itself (name,
icon, floor, temperature, humidity) is never copied into the parts that are stored.
"""

from typing import Literal, NotRequired, TypedDict

type PluginKey = Literal[
    "lights", "heating", "openings", "presence", "schedules", "alarm", "airing"
]

type OpeningKind = Literal["window", "door", "garage", "passage"]
"""A passage is a gap in a wall. It has neither a contact nor a shutter."""

type Hinge = Literal["left", "right"]
"""Seen from the side of the wall that the area is on."""

type WallSide = Literal["left", "right"]
"""Seen from the beginning of a wall towards its end."""

type WallKind = Literal[
    "outer", "inner", "half", "railing", "fence", "hedge", "divider"
]
"""A divider separates two rooms where there is no wall. Only the editor draws it."""

type BuildingKind = Literal["house", "garage", "shed", "apartment"]
"""An apartment has no roof of its own."""

type RoomKind = Literal[
    "room",
    "balcony",
    "terrace",
    "lawn",
    "path",
    "driveway",
    "flowerbed",
    "gravel",
    "pool",
    "hole",
]
"""Everything but a room is outdoors, or on the outside of a floor. A hole is where a
floor is missing, such as above stairs."""

type RoofKind = Literal["flat", "shed", "gable", "hip"]

type RoofColor = Literal["brown", "red", "anthracite", "gray", "green", "light"]

type RoofPartKind = Literal["solar", "chimney", "skylight"]

type RailingKind = Literal["bars", "glass", "solid", "none"]
"""What is around a balcony, wherever there is no wall."""

type FloorKind = Literal["stone", "wood", "tiles"]

type ItemKind = Literal[
    "light",
    "motion",
    "presence",
    "bluetooth",
    "thermostat",
    "sensor",
    "camera",
    "device",
    "panel",
]
"""Presence is a radar (mmWave), which also notices somebody who sits still. Bluetooth
listens for watches and phones. A device is anything else that can be switched. A panel
is a display that shows a room of Room Panels, so it has no entity."""

type ObjectKind = Literal[
    "sofa",
    "armchair",
    "table",
    "round_table",
    "chair",
    "desk",
    "bed",
    "wardrobe",
    "shelf",
    "tv",
    "rug",
    "plant",
    "fireplace",
    "piano",
    "counter",
    "stove",
    "sink",
    "fridge",
    "bathtub",
    "shower",
    "toilet",
    "washbasin",
    "washer",
    "stairs",
    "quarter_stairs",
    "half_stairs",
    "curved_stairs",
    "spiral_stairs",
    "chimney",
    "tree",
    "conifer",
    "bush",
    "car",
    "bicycle",
    "garden_table",
    "lounger",
    "parasol",
    "grill",
    "hot_tub",
    "trampoline",
    "sandpit",
    "swing",
    "bin",
    "charger",
    "post",
]

type ScheduleKind = Literal["heating", "shutters"]

type SunEvent = Literal["sunrise", "sunset"]

type GlowShape = Literal["round", "beam"]

type HoldEnd = Literal["duration", "next", "earlier"]
"""When a change by hand ends: after a time, when the schedule changes next, or
whichever of both comes first."""


class _AreaLight(TypedDict):
    entity: str


class AreaLight(_AreaLight, total=False):
    """A light of an area, or a switch that counts as one."""

    name: str
    icon: str


class AreaHeating(TypedDict, total=False):
    """What heats an area."""

    climate: str
    presets: dict[str, float]
    """Temperatures of presets that differ from the ones for the whole house."""


class AreaPresence(TypedDict, total=False):
    """How to know whether somebody is there."""

    sensors: list[str]
    clear_after: int
    """Minutes without any of them until nobody is there anymore."""


class AreaSettings(TypedDict, total=False):
    """What the plugins know about an area. Each has the field of its own name."""

    lights: list[AreaLight]
    heating: AreaHeating
    presence: AreaPresence


class AreaGroup(TypedDict):
    """Several areas that count as one, such as a guest room and its bathroom."""

    id: str
    name: str
    icon: str | None
    areas: list[str]


class OpeningPlace(TypedDict):
    """Where an opening is on a plan."""

    plan: str
    wall: str
    """The id of a `Wall` of that plan. It moves with it."""
    at: float
    """From the beginning of the wall to the middle of the opening."""
    width: float
    side: WallSide
    """The side of the wall that its area is on."""


class _Opening(TypedDict):
    id: str
    kind: OpeningKind
    area: str | None


class Opening(_Opening, total=False):
    """A window, a door or a gate."""

    name: str
    contact: str
    """Is on while it is open."""
    second_contact: str
    """The sash opposite the selected hinge."""
    stays_shut: bool
    """Exclude this opening from airing."""
    shutter: str
    place: OpeningPlace
    is_double: bool
    """Has two sashes. The first contact belongs to the selected hinge."""
    opens_outwards: bool
    hinge: Hinge
    is_alarmed: bool
    sill: float
    """How high above the floor it begins."""
    height: float


class PlanPoint(TypedDict):
    """In metres, to the right and down. All plans share the same origin."""

    x: float
    y: float


class _RoofPart(TypedDict):
    id: str
    kind: RoofPartKind
    x: float
    y: float
    """The middle, on the plans of the building."""


class RoofPart(_RoofPart, total=False):
    """Solar panels, a chimney or a window on the roof. It lies on whatever is there."""

    columns: int
    rows: int
    """How many panels there are next to and above each other."""
    is_landscape: bool
    angle: int
    """In degrees. Only on a flat roof, as anything else follows the slope."""
    height: float
    """How far a chimney reaches over the roof."""
    width: float
    depth: float
    """Of a chimney. It goes through the whole building, so all floors show it."""
    level: int
    """The lowest floor that a chimney goes through. Without it, it goes through all."""


class _BuildingRoof(TypedDict):
    kind: RoofKind
    pitch: int
    """In degrees. A flat one ignores it."""
    turns: int
    """How often it is turned by a quarter, from its usual direction."""


class BuildingRoof(_BuildingRoof, total=False):
    """What the roof looks like. Where it is follows from the walls below it."""

    color: RoofColor
    overhang: float
    """How far it reaches over the walls, in metres."""
    parts: list[RoofPart]


class _Building(TypedDict):
    id: str
    name: str
    kind: BuildingKind


class Building(_Building, total=False):
    """The house, a garage or a shed. Each has floors of its own."""

    angle: int
    """How far it is turned on the plot, in degrees, clockwise. Its floors are drawn
    as if it was not."""
    pivot: PlanPoint
    """The place that stays where it is when it is turned."""
    roof: BuildingRoof
    """Without it, the usual one of its kind."""
    elevation: float
    """How high its ground floor is, in metres. 0 is where the plot has its zero."""


class _Wall(TypedDict):
    id: str
    kind: WallKind
    begin: PlanPoint
    end: PlanPoint


class Wall(_Wall, total=False):
    """A straight wall, or a fence."""

    height: float
    """In metres. What is missing depends on the kind and on the floor."""


class _PlanRoom(TypedDict):
    id: str
    kind: RoomKind
    area: str | None
    outline: list[PlanPoint]
    """Its corners, along the middle of the walls. The editor keeps them in step."""


class PlanRoom(_PlanRoom, total=False):
    """A room, or a part of the garden. An area may have several."""

    name: str
    """Only without an area, which has a name of its own."""
    railing: RailingKind
    """Of a balcony."""
    floor: FloorKind
    """Of a balcony or a terrace."""
    elevation: float
    """Outdoors, how high it is. A terrace without it is at 0, all others follow the
    ground."""
    slope: float
    """How far around it the ground takes to get there, in metres."""


class ItemTarget(TypedDict):
    """Two sensors with the place of somebody, as a radar sees it."""

    x: str
    y: str


class _PlanItem(TypedDict):
    id: str
    kind: ItemKind
    entity: str | None
    """Nothing until somebody has chosen what it is."""
    x: float
    y: float


class PlanItem(_PlanItem, total=False):
    """A light, a sensor or another device on a plan."""

    shape: GlowShape
    reach: float
    """How far it shines or sees, in metres."""
    angle: int
    """How wide a beam is, in degrees."""
    direction: int
    """In degrees, clockwise from the right."""
    height: float
    """In metres above the floor."""
    targets: list[ItemTarget]
    panel: str
    """What a panel shows. It can be gone by now."""
    screen: str
    """The device of the display, so that Home Assistant can switch its screen."""


class _PlanObject(TypedDict):
    id: str
    kind: ObjectKind
    x: float
    y: float
    """The middle, as `x`."""
    width: float
    depth: float
    angle: int
    """In degrees, clockwise."""


class PlanObject(_PlanObject, total=False):
    """Furniture, stairs, a tree or a car. It does nothing."""

    height: float
    is_mirrored: bool
    """Of stairs, which turn to the right without it."""


class _Roof(TypedDict):
    id: str
    kind: RoofKind
    x: float
    y: float
    """The middle, as `x`."""
    width: float
    depth: float
    angle: int
    """In degrees, clockwise. The ridge follows the width. A shed is high behind."""
    base: float
    """How high its eaves are above the floor of the plan."""
    rise: float
    """From the eaves to the ridge, or how thick a flat one is."""


class Roof(_Roof, total=False):
    """A small one, such as above a door or for a car. See also `BuildingRoof`."""

    has_posts: bool
    color: RoofColor


class GroundPoint(TypedDict):
    """How high the ground is at a place outdoors."""

    id: str
    x: float
    y: float
    height: float
    """In metres. 0 is the ground floor of a building that is not raised."""
    reach: float
    """How far it changes the ground around it, in metres."""


class PlanPicture(TypedDict):
    """A drawing to trace, which only the editor shows below a plan."""

    image: str
    """The id of an image that has been uploaded to Home Assistant."""
    x: float
    y: float
    """Its upper left corner."""
    width: float
    height: float


class _Plan(TypedDict):
    id: str
    name: str
    building: str | None
    """Nothing for outdoors, of which there is only one."""
    floor: str | None
    """The id of the floor in Home Assistant."""
    level: int
    """0 for the ground floor, -1 for the basement."""
    height: float
    """From this floor to the next, in metres."""
    walls: list[Wall]
    rooms: list[PlanRoom]
    items: list[PlanItem]
    objects: list[PlanObject]
    roofs: list[Roof]


class Plan(_Plan, total=False):
    """One floor of a building from above, or everything outdoors."""

    picture: PlanPicture
    ground: list[GroundPoint]
    """Only outdoors. Without any, the ground is level, or as in `Surroundings`."""


class Tracker(TypedDict):
    """A person, a watch or a phone whose place in the house is known."""

    id: str
    name: str
    icon: str | None
    entity: str
    """Its state is the name of an area, as Bermuda and ESPresense report it."""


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
    """A position for shutters. For heating, a preset, a temperature such as `21.5`, or
    `off`."""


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


class PresetChange(TypedDict):
    """What presets mean while an override applies."""

    target: str | None
    """The id of an area or a group, or nothing for all areas."""
    temperatures: dict[str, float]


class _ScheduleLayer(TypedDict):
    id: str
    name: str
    color: str | None
    is_enabled: bool
    condition: ScheduleCondition | None
    """The normal schedule has none."""
    rows: dict[ScheduleKind, list[ScheduleRow]]


class ScheduleLayer(_ScheduleLayer, total=False):
    """A schedule that only says what differs from the ones below it."""

    presets: list[PresetChange]
    """Only an override has any. The usual temperatures are those of the house."""


class ByHand(TypedDict):
    """How long a thermostat keeps what somebody has set by hand."""

    minutes: int
    end: HoldEnd


class House(TypedDict):
    """Everything that is stored."""

    plugins: list[PluginKey]
    """Those that are switched on."""
    areas: dict[str, AreaSettings]
    """By the id of an area or a group."""
    groups: list[AreaGroup]
    openings: list[Opening]
    buildings: list[Building]
    plans: list[Plan]
    trackers: list[Tracker]
    presets: dict[str, float]
    """What a preset means to thermostats that do not have one of that name."""
    by_hand: ByHand
    schedules: list[ScheduleLayer]
    """The upper ones win. The last one is the normal schedule."""
    alarm: str | None
    """The control panel whose state openings show."""
    north: int
    """Where north is on the plot, in degrees, clockwise from the top."""


class GroundGrid(TypedDict):
    """Heights of the ground, row by row from the north-western corner."""

    x: float
    y: float
    """Where it begins, from the middle of the surroundings."""
    step: float
    columns: int
    heights: list[float]


class Neighbour(TypedDict):
    """Another building nearby. Nobody can edit it."""

    base: float
    """Where its walls begin. They go straight up to the edge of its roof."""
    roof: list[float]
    """The corners of its triangles, one coordinate after the other: x, y and height."""


class SurveyedBuilding(Neighbour):
    """A building as maps know it, to choose one's own from."""

    outlines: list[list[PlanPoint]]
    has_roof: bool
    """Otherwise only its height is known, and `roof` is flat."""


class Survey(TypedDict):
    """What maps know about a place, which is in the middle of it. Not stored."""

    grids: list[GroundGrid]
    """The finest one first. Heights are above sea level."""
    buildings: list[SurveyedBuilding]
    sources: list[str]


class Surroundings(TypedDict):
    """What maps know about the place. It is stored apart from the house.

    All places are in metres from its middle, with north at the top. `House.north` turns
    it on the plot.
    """

    x: float
    y: float
    """Where its middle is on the plot."""
    latitude: NotRequired[float]
    """Of the place that was asked about, for the way of the sun."""
    longitude: NotRequired[float]
    grids: list[GroundGrid]
    """The finest one first."""
    neighbours: list[Neighbour]
    sources: list[str]
    """Whom to name for the data."""


class ReadRoom(TypedDict):
    """A room whose name is written on a floor plan."""

    name: str
    area: str | None
    x: float
    y: float
    """Shares of the width and of the height of the picture, from 0 to 1."""


class PlanReading(TypedDict):
    """What an AI has read on the picture of a floor plan."""

    rooms: list[ReadRoom]
    width: float | None
    """Of the whole picture in reality, in metres."""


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

    It depends on the content alone, so it also means something after a restart. What
    is around the house counts as well."""
    surroundings: int
    """The revision of what is around the house, which is asked for on its own."""


class ScheduleSegment(TypedDict):
    """A time of a day with what applies then."""

    begin: int
    end: int
    value: str
    layer: str | None
    """The layer it comes from, or nothing if it was set by hand."""
    row: str | None
    """The target of the row in that layer, or nothing for the one of all areas."""


class ScheduleDay(TypedDict):
    """What applies to an area on a day, from all layers together."""

    kind: ScheduleKind
    area: str
    segments: list[ScheduleSegment]


type ScheduleReason = Literal["schedule", "by_hand", "paused"]


class ScheduleNow(TypedDict):
    """What applies to an area right now, and why."""

    kind: ScheduleKind
    area: str
    value: str | None
    reason: ScheduleReason
    layer: str | None
    until: str | None
    """An ISO time, or nothing if it does not end within a day."""
    temperature: float | None
    """What the value means to this thermostat, as far as it is known."""


type PresetSource = Literal["house", "area", "versatile", "central"]
"""Who holds the temperatures of presets: we do, for the house or for an area, or the
Versatile Thermostat itself, or its central configuration."""


class PresetTemperatures(TypedDict):
    """What presets mean to the thermostat of an area."""

    area: str | None
    """Nothing for what applies to all areas without temperatures of their own."""
    source: PresetSource
    usual: dict[str, float]
    """Without any override."""
    now: dict[str, float]


class ScheduleState(TypedDict):
    """What the page shows about schedules, again after each change."""

    day: str
    layers: list[str]
    """The ids of those that apply right now."""
    today: list[ScheduleDay]
    now: list[ScheduleNow]
    presets: list[PresetTemperatures]


type ThermostatProblem = Literal[
    "window_open", "stopped", "central_mode", "timed_preset", "unavailable", "different"
]
"""Why a thermostat does not do what applies. The first four are what a Versatile
Thermostat says about itself."""


class ThermostatPreset(TypedDict):
    """Something a thermostat can be set to."""

    value: str
    temperature: float | None


class ThermostatDay(TypedDict):
    """What applies on one of the next seven days."""

    date: str
    segments: list[ScheduleSegment]


class ThermostatHold(TypedDict):
    """What somebody has set by hand."""

    value: str
    since: str
    until: str


class ThermostatSchedule(TypedDict):
    """What the dialog of a thermostat shows, again after each change."""

    entity: str
    area: str
    week: list[ThermostatDay]
    """The first one is today."""
    layers: list[ScheduleLayer]
    """Those that the week refers to, without their rows."""
    now: ScheduleNow
    planned: ScheduleNow
    """What the schedule says now, whatever is set by hand."""
    next: ScheduleNow | None
    """What comes next in the schedule, `until` when it does."""
    hold: ThermostatHold | None
    is_paused: bool
    presets: list[ThermostatPreset]
    minimum: float
    maximum: float
    step: float
    problem: ThermostatProblem | None
    problem_until: str | None


class ScheduleImport(TypedDict):
    """The schedules of another integration, to look at before saving them."""

    schedules: list[ScheduleLayer]
    areas: list[str]
    """Those that got a week."""
    heating: dict[str, str]
    """The thermostats of areas that had none until now."""
    missing: list[str]
    """Thermostats that belong to no area, or to one that has another."""
    has_rules: bool
    """It switched schedules by itself, which has to be set up again."""
    presets: dict[str, float]
    area_presets: dict[str, dict[str, float]]
    """Temperatures by area id."""
    by_hand: ByHand
