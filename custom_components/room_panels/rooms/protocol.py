"""What displays receive.

`scripts/generate_protocol.py` turns this into `protocol.generated.ts` in
`frontend/src/shared/domain`, so both sides always agree. Texts below a field become its
description there.
"""

from typing import Final, Literal, NotRequired, TypedDict, get_args

from custom_components.room_panels.areas.house.model import (
    AreaInfo,
    AreaSettings,
    Building,
    Opening,
    Plan,
    PluginKey,
    Tracker,
)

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

type Column = Literal["left", "right", "full"]


class RoomEntity(TypedDict):
    """An entity on the panel."""

    entity: str
    name: str | None
    """Configured name. `null` falls back to the entity's friendly name."""
    icon: str | None
    """SVG path, resolved by the integration so no icon set ships to the display."""
    accent: NotRequired[str]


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
    icon: NotRequired[str]
    accent: NotRequired[str]
    presets: list[str]
    """In order. Empty means everything the thermostat supports."""


class _Named(TypedDict):
    name: str | None


class RoomLighting(_Named):
    """One section for lights. A room can have several, such as one for a corner."""

    lights: list[RoomEntity]
    lights_buttons: bool
    """Whether there are buttons that switch all of them."""
    lights_collapsed: bool
    """Shows them only after a tap on the heading."""


class RoomHeating(_Named):
    """One section for heating. A room can have several, such as for each radiator."""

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


type Width = Literal["wide", "narrow"]
"""Whether a display has space for two columns."""


class _Block(TypedDict):
    id: str
    column: Column
    only: NotRequired[Width]
    """Displays of another width leave it out."""


class SceneBlock(_Block, _Named):
    """Scene buttons."""

    kind: Literal["scenes"]
    scenes: list[RoomScene]


class LightBlock(_Block, RoomLighting):
    """Lights with their own heading and controls."""

    kind: Literal["lights"]


class CoverBlock(_Block, _Named):
    """Shutters and their collective controls."""

    kind: Literal["covers"]
    covers: list[RoomCover]
    cover_targets: list[str]
    cover_actions: list[RoomEntity]
    covers_collapsed: bool


class HeatingBlock(_Block, RoomHeating):
    """One thermostat or sensor group."""

    kind: Literal["climate"]


class ActionBlock(_Block, _Named):
    """Individual and whole-house buttons."""

    kind: Literal["actions"]
    actions: list[RoomScene]
    house_actions: list[HouseAction]


class StatusBlock(_Block, _Named):
    """A selection of checks for the house."""

    kind: Literal["status"]
    status: StatusRequest


class CameraBlock(_Block, _Named):
    """Cameras to show together."""

    kind: Literal["cameras"]
    cameras: list[RoomEntity]


class PlanHouse(TypedDict):
    """Geometry and references needed for one display."""

    plugins: list[PluginKey]
    buildings: list[Building]
    areas: dict[str, AreaSettings]
    plans: list[Plan]
    openings: list[Opening]
    trackers: list[Tracker]
    alarm: str | None


class PlanCloseUp(TypedDict):
    """One building and what is around it on the plot, in metres."""

    name: str
    x: float
    y: float
    width: float
    height: float


class PlanContent(TypedDict):
    """Only the part of one floor that the panel shows."""

    house: PlanHouse
    areas: list[AreaInfo]
    outdoors: bool
    is_whole: bool
    """Or only some of its areas, which are looked at closely then."""
    close_up: PlanCloseUp | None
    """The building that is looked at closely outdoors."""


class PlanBlock(_Block, _Named):
    """A floor, outdoors or one area."""

    kind: Literal["plan"]
    tap: PlanTap
    content: PlanContent
    icons: dict[str, str]
    """SVG paths by entity, of all that have an icon of their own."""
    lights: list[RoomEntity]
    covers: list[RoomCover]


type RoomSection = (
    SceneBlock
    | LightBlock
    | CoverBlock
    | HeatingBlock
    | ActionBlock
    | StatusBlock
    | CameraBlock
    | PlanBlock
)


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
    section_spacing: int
    """Between two sections, in pixels."""
    top_spacing: int
    """Above everything else."""
    popup_spacing: int
    """Above a popup that fills the display."""
    button_size: int
    """Height of the buttons next to headings, in pixels. The rest grows with it."""
    tab_size: int
    sections: list[RoomSection]
    links: list[RoomLink]
    """Shown as tabs."""
    tab_names: bool
    """Whether the tabs show names, or only icons."""


class RoomSummary(TypedDict):
    """A room to choose."""

    slug: str
    name: str


class Screen(TypedDict):
    """A display that Home Assistant can control. Only administrators get them."""

    id: str
    """Of its device."""
    name: str
    area: str | None
    """Where it is. Many people give all of them the same name."""
    turn_on: str
    turn_off: str
    panel: str | None
    """The room that it shows, as far as somebody has said so."""
    is_placed: bool
    """Whether that is said on a floor plan, and not for the room."""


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
