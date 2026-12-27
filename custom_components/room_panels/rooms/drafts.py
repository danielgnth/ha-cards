"""What the editor changes and the config entry stores.

`scripts/generate_protocol.py` turns this into `protocol.generated.ts` in
`frontend/src/pages/editor`. `store.py` checks the values. A field that is missing there
or here fails a test.
"""

from typing import Final, Literal, TypedDict, get_args

from .protocol import (
    Column,
    HouseActionKey,
    PlanTap,
    Screen,
    Section,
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
    accent: tuple[int, int, int]
    """Foreground of an icon or label. Color is the background of an action."""


class DraftDoorbell(_Item, total=False):
    """Something that tells when somebody is at the door."""

    name: str
    icon: str
    camera: str
    """Without it, the one of the same device."""


type Visibility = Literal["always", "wide", "occupied", "dark", "time", "state"]
"""`wide` is where there is space for two columns, which only the display knows."""
VISIBILITIES: Final[tuple[Visibility, ...]] = get_args(Visibility.__value__)


class _Section(TypedDict):
    id: str
    kind: Section
    column: Column


class DraftSection(_Section, total=False):
    """An ordered selection from areas, followed by any remaining area items."""

    name: str
    areas: list[str]
    items: list[DraftItem]
    hidden: list[str]
    lights_buttons: bool
    lights_collapsed: bool
    covers_buttons: bool
    covers_collapsed: bool
    cover_targets: list[str]
    cover_actions: list[DraftItem]
    climate_target: bool
    temperature: str
    humidity: str
    sensor_area: str
    house_actions: list[HouseActionKey]
    status: list[StatusCheck]
    battery_below: int
    status_ignored: list[str]
    plan: str
    outdoors: bool
    building: str
    """Outdoors, look closely at this one."""
    tap: PlanTap
    when: Visibility
    inverted: bool
    condition_area: str
    entity: str
    state: str
    start: str
    end: str


class _SectionSource(TypedDict):
    id: str
    name: str
    icon: str | None
    items: dict[Section, list[DraftItem]]
    temperature: str | None
    humidity: str | None


class SectionSource(_SectionSource, total=False):
    """Area or group available to the section picker."""

    members: list[str]
    """Member areas when a heating group expands into per-area blocks."""


class PlanBuilding(TypedDict):
    """A building that a section can look at closely."""

    id: str
    name: str


class PlanSource(TypedDict):
    """Views available on one plan."""

    id: str
    name: str
    areas: list[str]
    outdoors: bool
    buildings: list[PlanBuilding]
    """Those on the plot, if this is the plan of the outdoors."""


class Sources(TypedDict):
    """Content available to the panel editor."""

    areas: list[SectionSource]
    plans: list[PlanSource]


class SharedConfig(TypedDict, total=False):
    """What can be set for all rooms. A room without one of these follows that."""

    language: Language
    clock: bool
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
    """In percent of what the display is set to, or of all it can do if it is linked.
    Other players have their own."""
    tts_engine: str
    """Without it, the integration chooses one."""
    screen_notifications: bool
    """Notifications turn on the screen of a linked display."""
    screen_approach: bool
    screen_away: bool
    """Off while nobody is at home."""
    screen_night: bool
    screen_night_from: str
    screen_night_until: str


SHARED_GROUPS: Final = {
    "language": ("language",),
    "clock": ("clock",),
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
    "screen": (
        "screen_notifications",
        "screen_approach",
        "screen_away",
        "screen_night",
        "screen_night_from",
        "screen_night_until",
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
    sections: list[DraftSection]
    ignored: list[str]
    """Exclusions remembered when adopting an area from a migrated room."""
    media_player: str
    """Speaks notifications instead of the display itself."""
    screens: list[str]
    """The devices of displays that show this room, so that Home Assistant can turn
    their screen on and off."""


class RoomDraft(TypedDict):
    """A room in the editor."""

    slug: str | None
    """`null` until the room is saved for the first time."""
    name: str
    config: RoomConfig


class EditorSnapshot(TypedDict):
    """Everything that is stored. The answer to each change, so nobody has to ask."""

    sources: Sources
    rooms: list[RoomDraft]
    defaults: SharedConfig
    screens: list[Screen]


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
