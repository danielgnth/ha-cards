"""The configured room, independent of how Home Assistant stores it."""

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, fields, replace
from functools import cache
from typing import Any, Self, get_args, get_type_hints

from custom_components.room_panels.areas.house.model import Opening, Plan

from .drafts import Language, Visibility
from .protocol import (
    Column,
    HouseActionKey,
    PlanContent,
    PlanTap,
    Section,
    StatusCheck,
)


class _Form:
    """A model whose fields have the names of the stored ones."""

    __slots__ = ()

    @classmethod
    def from_form(cls, form: Mapping[str, Any], **known: Any) -> Self:
        """Take over what somebody filled in. The rest keeps its default."""
        values: dict[str, Any] = known
        for name, row in _row_types(cls).items():  # type: ignore[arg-type]
            value = form.get(name)
            if name in known or value is None or value in ("", []):
                continue
            if isinstance(value, (list, tuple)):
                value = tuple(row.from_form(item) if row else item for item in value)
            elif row:
                value = row.from_form(value)
            values[name] = value
        return cls(**values)


@cache
def _row_types(model: Any) -> dict[str, type[_Form] | None]:
    """Return the fields of a model, with the model of their rows if they have some."""
    hints = get_type_hints(model)
    return {field.name: _row_type(hints[field.name]) for field in fields(model)}


def _row_type(hint: Any) -> type[_Form] | None:
    kinds = [kind for kind in get_args(hint) if isinstance(kind, type)]
    return next((kind for kind in kinds if issubclass(kind, _Form)), None)


@dataclass(frozen=True, slots=True)
class RoomItem(_Form):
    """An entity on the panel, with optional overrides for how it looks."""

    entity: str
    name: str | None = None
    icon: str | None = None
    color: tuple[int, ...] | None = None
    accent: tuple[int, ...] | None = None


@dataclass(frozen=True, slots=True)
class RoomDoorbell(_Form):
    """Something that tells when somebody is at the door."""

    entity: str
    name: str | None = None
    icon: str | None = None
    camera: str | None = None


@dataclass(frozen=True, slots=True)
class SectionConfig(_Form):
    """A stored section. Area binding fills items and plan content on a copy."""

    id: str
    kind: Section
    column: Column
    name: str | None = None
    areas: tuple[str, ...] = ()
    items: tuple[RoomItem, ...] = ()
    hidden: tuple[str, ...] = ()
    lights_buttons: bool = True
    lights_collapsed: bool = False
    covers_buttons: bool = True
    covers_collapsed: bool = False
    cover_targets: tuple[str, ...] = ()
    cover_actions: tuple[RoomItem, ...] = ()
    climate_target: bool = True
    temperature: str | None = None
    humidity: str | None = None
    sensor_area: str | None = None
    house_actions: tuple[HouseActionKey, ...] = ()
    status: tuple[StatusCheck, ...] = ()
    battery_below: int = 20
    status_ignored: tuple[str, ...] = ()
    plan: str | None = None
    outdoors: bool = False
    building: str | None = None
    tap: PlanTap = "light"
    when: Visibility = "always"
    inverted: bool = False
    condition_area: str | None = None
    entity: str | None = None
    state: str | None = None
    start: str | None = None
    end: str | None = None
    content: PlanContent | None = None

    @property
    def devices(self) -> tuple[RoomItem, ...]:
        """What is on the plan besides lights."""
        plans = self.content["house"]["plans"] if self.content else []
        return tuple(
            RoomItem(item["entity"])
            for plan in plans
            for item in plan["items"]
            if item["entity"] and item["kind"] != "light"
        )

    def visible_to(self, can_read: Callable[[str], bool]) -> Self:
        """Filter command targets as well as visible entities."""

        def readable(entity: str | None) -> str | None:
            return entity if entity and can_read(entity) else None

        return replace(
            self,
            items=tuple(i for i in self.items if can_read(i.entity)),
            cover_actions=tuple(i for i in self.cover_actions if can_read(i.entity)),
            cover_targets=tuple(filter(can_read, self.cover_targets)),
            status_ignored=tuple(filter(can_read, self.status_ignored)),
            temperature=readable(self.temperature),
            humidity=readable(self.humidity),
            content=visible_plan(self.content, can_read) if self.content else None,
        )


def _visible_opening(opening: Opening, can_read: Callable[[str], bool]) -> Opening:
    shown = opening.copy()
    if "contact" in opening and not can_read(opening["contact"]):
        shown.pop("contact")
    if "second_contact" in opening and not can_read(opening["second_contact"]):
        shown.pop("second_contact")
    if "shutter" in opening and not can_read(opening["shutter"]):
        shown.pop("shutter")
    return shown


def visible_plan(content: PlanContent, can_read: Callable[[str], bool]) -> PlanContent:
    """Filter nested references without changing the house shared by other viewers."""
    house = content["house"]
    areas = []
    for info in content["areas"]:
        area = info.copy()
        for key in ("temperature", "occupancy"):
            if (entity := area[key]) and not can_read(entity):
                area[key] = None
        areas.append(area)
    settings = house["areas"].copy()
    for key, value in settings.items():
        filtered = value.copy()
        if "lights" in value:
            filtered["lights"] = [i for i in value["lights"] if can_read(i["entity"])]
        if (climate := value.get("heating", {}).get("climate")) and not can_read(
            climate
        ):
            filtered.pop("heating", None)
        settings[key] = filtered
    openings = [_visible_opening(opening, can_read) for opening in house["openings"]]
    plans = _visible_plans(house["plans"], can_read)
    return {
        **content,
        "areas": areas,
        "house": {
            **house,
            "areas": settings,
            "openings": openings,
            "alarm": house["alarm"]
            if house["alarm"] and can_read(house["alarm"])
            else None,
            "plans": plans,
            "trackers": [t for t in house["trackers"] if can_read(t["entity"])],
        },
    }


@dataclass(frozen=True, slots=True)
class RoomConfig(_Form):
    """Everything the user configured for one room, see `drafts.RoomConfig`.

    The defaults here are also those of the global settings.
    """

    slug: str
    name: str
    icon: str = "mdi:sofa"
    show_in_sidebar: bool = True
    area: str | None = None
    language: Language = "system"
    clock: bool = False
    section_spacing: int = 12
    top_spacing: int = 4
    popup_spacing: int = 24
    button_size: int = 32
    tab_size: int = 36
    sections: tuple[SectionConfig, ...] = ()
    climate_presets: tuple[str, ...] = ()
    openings_after: int = 0
    openings_ignored: tuple[str, ...] = ()
    doorbells: tuple[RoomDoorbell, ...] = ()
    announce: bool = False
    announce_volume: int = 100
    tts_engine: str | None = None
    media_player: str | None = None
    screens: tuple[str, ...] = ()
    screen_notifications: bool = True
    screen_approach: bool = True
    screen_away: bool = False
    screen_night: bool = False
    screen_night_from: str = "22:00"
    screen_night_until: str = "06:00"
    links: tuple[str, ...] = ()
    tab_names: bool = True
    tab_name: str | None = None

    @classmethod
    def from_config(cls, slug: str, name: str, config: Mapping[str, Any]) -> Self:
        """Create a room from what is stored, on top of the global settings."""
        return cls.from_form(config, slug=slug, name=name)

    @property
    def lights(self) -> tuple[RoomItem, ...]:
        """All lights commanded by house actions."""
        return tuple(
            i
            for section in self.sections
            if section.kind in ("lights", "plan")
            for i in section.items
        )

    @property
    def cover_targets(self) -> tuple[str, ...]:
        """The targets of all shutter sections."""
        return tuple(
            i
            for section in self.sections
            if section.kind in ("covers", "plan")
            for i in section.cover_targets
        )

    @property
    def house_actions(self) -> tuple[HouseActionKey, ...]:
        """Actions for which the panel needs targets."""
        return tuple(key for section in self.sections for key in section.house_actions)

    @property
    def items_with_icon(self) -> tuple[RoomItem, ...]:
        """Entities that use a custom icon."""
        return tuple(
            item
            for section in self.sections
            for item in (*section.items, *section.cover_actions, *section.devices)
            if section.kind in ("lights", "plan", "scenes", "actions")
            or item.icon
            or item in section.cover_actions
        )

    @property
    def tracked(self) -> tuple[str, ...]:
        """Registrations and icons that affect the setup."""
        return tuple(
            sorted(
                {i.entity for i in self.items_with_icon}
                | {
                    i.entity
                    for section in self.sections
                    if section.kind == "covers"
                    for i in section.items
                }
                | {
                    i
                    for section in self.sections
                    if section.kind == "plan"
                    for i in section.cover_targets
                }
            )
        )

    def visible_to(self, can_read: Callable[[str], bool]) -> Self:
        """Return the room without anything the user has no access to."""
        return replace(
            self,
            sections=tuple(section.visible_to(can_read) for section in self.sections),
        )


def language_or(language: Language, system: str) -> str:
    """Return a language as it is set, which may be the one of the system."""
    return system if language == "system" else language


def css_color(color: Sequence[int] | None) -> str | None:
    """Return a color from a form as displays use it."""
    return f"rgb({', '.join(map(str, color))})" if color else None


def _visible_plans(source: list[Plan], can_read: Callable[[str], bool]) -> list[Plan]:
    plans = []
    for plan in source:
        displayed = plan.copy()
        displayed["items"] = []
        # Only the editor needs these.
        displayed.pop("picture", None)
        displayed.pop("ground", None)
        for item in plan["items"]:
            if not item["entity"] or not can_read(item["entity"]):
                continue
            visible = item.copy()
            if "targets" in item:
                visible["targets"] = [
                    t for t in item["targets"] if can_read(t["x"]) and can_read(t["y"])
                ]
            displayed["items"].append(visible)
        plans.append(displayed)
    return plans
