"""What the editor changes and the config entry stores.

`scripts/generate_protocol.py` turns this into `protocol.generated.ts` in
`frontend/src/editor`. `store.py` checks the values. A field that is missing there
or here fails a test.
"""

from typing import Final, Literal, TypedDict, get_args

from .protocol import (
    HouseActionKey,
    LightShape,
    PlanTap,
    RoomLayout,
    ShapeKind,
    StatusCheck,
)

ACTION_DOMAINS: Final = (
    "automation",
    "button",
    "fan",
    "input_boolean",
    "input_button",
    "light",
    "scene",
    "script",
    "switch",
)
"""What a button for an action can run or switch."""
TRIGGER_DOMAINS: Final = (
    "automation",
    "button",
    "input_button",
    "scene",
    "script",
)
"""What only runs, and is not on or off."""
DOORBELL_DOMAINS: Final = ("binary_sensor", "event", "input_button")
OPENING_DOMAINS: Final = ("binary_sensor", "cover")
"""Where windows, doors and garages are."""

type Language = Literal["system", "de", "en"]
"""`system` is the one Home Assistant is set to."""
LANGUAGES: Final[tuple[Language, ...]] = get_args(Language.__value__)

type RoomErrorCode = Literal["invalid", "name_missing", "name_taken", "room_missing"]
"""Why a room cannot be saved."""
type PairingErrorCode = Literal["code_unknown", "display_missing", "not_loaded"]
"""Why a display cannot be logged in or out."""


class _Item(TypedDict):
    entity: str


class DraftItem(_Item, total=False):
    """Something from a list, with how it looks if that differs from the entity."""

    name: str
    icon: str
    color: tuple[int, int, int]


class DraftDoorbell(_Item, total=False):
    """Something that tells when somebody is at the door."""

    name: str
    icon: str
    camera: str
    """Without it, the one of the same device."""


class DraftLighting(TypedDict, total=False):
    """One section for lights."""

    name: str
    lights: list[DraftItem]
    lights_buttons: bool
    lights_collapsed: bool


class _Box(TypedDict):
    x: float
    y: float
    width: float
    height: float


class DraftShape(_Box, total=False):
    """A rectangle on a floor plan, in cells of its grid."""

    kind: ShapeKind
    name: str
    icon: str
    action: str


class _Point(TypedDict):
    x: float
    y: float


class DraftPlanLight(_Item, _Point, total=False):
    """A light where it is on a floor plan."""

    name: str
    icon: str
    shape: LightShape
    reach: float
    angle: int
    direction: int


class DraftPlan(TypedDict, total=False):
    """A garden, a room or a floor from above."""

    name: str
    tap: PlanTap
    shapes: list[DraftShape]
    lights: list[DraftPlanLight]


class DraftHeating(TypedDict, total=False):
    """One section for heating."""

    name: str
    climate: str
    climate_target: bool
    temperature: str
    humidity: str


class SharedConfig(TypedDict, total=False):
    """What can be set for all rooms. A room without one of these follows that."""

    language: Language
    clock: bool
    layout: RoomLayout
    section_spacing: int
    top_spacing: int
    popup_spacing: int
    button_size: int
    tab_size: int
    climate_presets: list[str]
    links: list[str]
    tab_names: bool
    openings_after: int
    """Minutes until a display tells about an open window elsewhere, or 0 for never."""
    openings_ignored: list[str]
    doorbells: list[DraftDoorbell]
    announce: bool
    """Also speaks notifications."""
    announce_volume: int
    """In percent of what the display is set to. Other players have their own."""
    tts_engine: str
    """Without it, the integration chooses one."""


SHARED_GROUPS: Final = {
    "language": ("language",),
    "clock": ("clock",),
    "layout": ("layout",),
    "spacing": ("section_spacing", "top_spacing", "popup_spacing"),
    "sizes": ("button_size", "tab_size"),
    "climate_presets": ("climate_presets",),
    "tabs": ("links", "tab_names"),
    "notifications": (
        "openings_after",
        "openings_ignored",
        "doorbells",
        "announce",
        "announce_volume",
        "tts_engine",
    ),
}
"""A room follows the global settings group by group, or has all of one itself."""


class RoomConfig(SharedConfig, total=False):
    """A room before the integration resolves it into what displays receive."""

    is_page: bool
    """A page belongs to the house, so it has no area. Only matters to the editor."""
    area: str
    icon: str
    tab_name: str
    show_in_sidebar: bool
    scenes: list[DraftItem]
    plan: DraftPlan
    lighting: list[DraftLighting]
    covers: list[DraftItem]
    ignored: list[str]
    """Removed by someone, so filling in the area does not bring them back."""
    cover_targets: list[str]
    cover_actions: list[DraftItem]
    covers_collapsed: bool
    heating: list[DraftHeating]
    actions: list[DraftItem]
    house_actions: list[HouseActionKey]
    status: list[StatusCheck]
    battery_below: int
    status_ignored: list[str]
    cameras: list[DraftItem]
    media_player: str
    """Speaks notifications instead of the display itself."""


class RoomDraft(TypedDict):
    """A room in the editor."""

    slug: str | None
    """`null` until the room is saved for the first time."""
    name: str
    config: RoomConfig


class EditorSnapshot(TypedDict):
    """Everything that is stored. The answer to each change, so nobody has to ask."""

    rooms: list[RoomDraft]
    defaults: SharedConfig


class SavedRoom(EditorSnapshot):
    """The answer to saving a room."""

    slug: str
    """Part of the address of the room, and new if the room is."""


class RoomSuggestion(TypedDict):
    """What an area contains."""

    name: str
    config: RoomConfig


class Display(TypedDict):
    """A display that logged in with a code."""

    id: str
    name: str
    """The room it showed when it was paired."""
    address: str | None
    last_used: str | None
