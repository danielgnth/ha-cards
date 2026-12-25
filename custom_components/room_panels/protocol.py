"""What displays receive.

`scripts/generate_protocol.py` turns this into `protocol.generated.ts` in
`frontend/src/domain`, so both sides always agree. Texts below a field become its
description there.
"""

from typing import Final, Literal, NotRequired, TypedDict, get_args

type Section = Literal[
    "scenes",
    "plan",
    "lights",
    "covers",
    "climate",
    "actions",
    "status",
    "cameras",
]
"""The parts of a room, by name of their feature."""
SECTIONS: Final[tuple[Section, ...]] = get_args(Section.__value__)

type StatusCheck = Literal[
    "batteries", "openings", "locks", "alarms", "lights", "updates"
]
"""What can be checked in the whole house."""
STATUS_CHECKS: Final[tuple[StatusCheck, ...]] = get_args(StatusCheck.__value__)

type HouseActionKey = Literal["lights_off", "covers_close", "covers_open"]
"""For the lights and covers of all rooms."""
HOUSE_ACTIONS: Final[tuple[HouseActionKey, ...]] = get_args(HouseActionKey.__value__)


type PlanTap = Literal["light", "room"]
"""What a tap on a floor plan switches: one light, or all of a room."""
PLAN_TAPS: Final[tuple[PlanTap, ...]] = get_args(PlanTap.__value__)

type ShapeKind = Literal["room", "area", "building"]
"""Rooms have walls, buildings keep the light out, and areas do neither."""
SHAPE_KINDS: Final[tuple[ShapeKind, ...]] = get_args(ShapeKind.__value__)

type LightShape = Literal["around", "beam"]
"""Where a light on a floor plan shines."""
LIGHT_SHAPES: Final[tuple[LightShape, ...]] = get_args(LightShape.__value__)


class RoomEntity(TypedDict):
    """An entity on the panel."""

    entity: str
    name: str | None
    """Configured name. `null` falls back to the entity's friendly name."""
    icon: str | None
    """SVG path, resolved by the integration so no icon set ships to the display."""


class RoomScene(RoomEntity):
    """Something to run or to switch, in a color of its own."""

    color: str | None
    """Any CSS color."""


class RoomCover(RoomEntity):
    """A shutter, blind, awning or garage door."""

    positions: list[int] | None
    """Favorites from Home Assistant, from closed to open. `null` if there are none."""


class RoomClimate(TypedDict):
    """A thermostat."""

    entity: str
    presets: list[str]
    """In order. Empty means everything the thermostat supports."""


class RoomLighting(TypedDict):
    """One section for lights. A room can have several, such as one for a corner."""

    name: str | None
    """The heading. `null` just calls it lights."""
    lights: list[RoomEntity]
    lights_buttons: bool
    """Whether there are buttons that switch all of them."""
    lights_collapsed: bool
    """Shows them only after a tap on the heading."""


class PlanShape(TypedDict):
    """A rectangle on a floor plan, in cells of its grid."""

    kind: ShapeKind
    name: str | None
    icon: str | None
    """SVG path."""
    action: str | None
    """Runs with a tap, instead of switching the lights."""
    x: float
    y: float
    width: float
    height: float


class PlanLight(RoomEntity):
    """A light where it is on a floor plan."""

    x: float
    y: float
    shape: LightShape
    reach: float
    """How far it shines, in cells. Walls end it earlier."""
    angle: int
    """How wide a beam is, in degrees."""
    direction: int
    """Of a beam, in degrees: 0 is up, 90 to the right."""


class RoomPlan(TypedDict):
    """A garden, a room or a floor from above."""

    name: str | None
    """The heading. `null` just calls it a floor plan."""
    tap: PlanTap
    shapes: list[PlanShape]
    """What comes later lies on top."""
    lights: list[PlanLight]


class RoomHeating(TypedDict):
    """One section for heating. A room can have several, such as for each radiator."""

    name: str | None
    """The heading. `null` just calls it heating."""
    climate: RoomClimate | None
    climate_target: bool
    """Whether the target is shown next to the temperature."""
    temperature: str | None
    """A sensor, which may measure somewhere else than the thermostat."""
    humidity: str | None


class HouseAction(TypedDict):
    """Does something with the lights or covers of all rooms."""

    key: HouseActionKey
    targets: list[str]
    """Only commanded, never shown."""


class RoomLayout(TypedDict):
    """On narrow displays, the right column follows below the left one."""

    left: list[Section]
    right: list[Section]


class RoomLink(TypedDict):
    """Another room that can be opened from this one."""

    slug: str
    name: str
    icon: str | None


class StatusRequest(TypedDict):
    """What to check in the house."""

    checks: list[StatusCheck]
    battery_below: int
    """In percent."""
    ignored: list[str]
    """Entities nobody wants to hear about."""


class Room(TypedDict):
    """The whole setup of a room, except for the states of its entities."""

    slug: str
    name: str
    language: str
    temperature_unit: str
    time_zone: str
    """IANA name, as displays may be set to another one."""
    build: str
    """Changes whenever the served frontend changes."""
    clock: bool
    layout: RoomLayout | None
    """`null` until someone arranges the sections."""
    section_spacing: int
    """Between two sections, in pixels."""
    top_spacing: int
    """Above everything else."""
    popup_spacing: int
    """Above a popup that fills the display."""
    button_size: int
    """Height of the buttons next to headings, in pixels. The rest grows with it."""
    tab_size: int
    scenes: list[RoomScene]
    plan: RoomPlan | None
    lighting: list[RoomLighting]
    covers: list[RoomCover]
    cover_targets: list[str]
    """Driven by "open all" and "close all"."""
    cover_actions: list[RoomEntity]
    """Scenes, scripts, automations or buttons that move all covers in another way."""
    covers_collapsed: bool
    """Shows the covers only after a tap on the heading."""
    heating: list[RoomHeating]
    actions: list[RoomScene]
    """Things to run, or to switch on and off."""
    house_actions: list[HouseAction]
    status: StatusRequest
    cameras: list[RoomEntity]
    links: list[RoomLink]
    """Shown as tabs."""
    tab_names: bool
    """Whether the tabs show names, or only icons."""


class RoomSummary(TypedDict):
    """A room to choose."""

    slug: str
    name: str


class StatusItem(TypedDict):
    """Something that needs attention."""

    entity: str
    name: str
    area: str | None
    value: float | str | None
    """The level of a battery, or the version of an update."""
    unclear: bool
    """Nobody can tell, for example because a lock is offline."""


type HouseStatus = dict[StatusCheck, list[StatusItem]]
"""What needs attention. Sent again whenever it changes."""


class PanelNotification(TypedDict):
    """Something to tell the people in a room, on top of whatever is shown."""

    id: str
    """Of what it is about. Another one can take its place."""
    occurrence: str
    """Of this very one, to tell whether it is new."""
    title: str | None
    message: str
    icon: str | None
    """SVG path."""
    color: str | None
    """Any CSS color."""
    camera: RoomEntity | None
    """Shown as a picture, and as a video after a tap."""
    audio: str | None
    """Speech for the display to play. Only sent while the notification is new."""
    volume: int
    """Of the speech, in percent."""


class PairingRequest(TypedDict):
    """What a display without a login gets."""

    code: str
    """Shown on the display and entered in the editor."""
    secret: str
    """Only this display knows it. Needed to pick up the login."""
    language: str


class PairingClaim(TypedDict):
    """Whether somebody entered the code."""

    state: Literal["waiting", "expired", "paired"]
    refresh_token: NotRequired[str]
    """The login, once it is paired."""
