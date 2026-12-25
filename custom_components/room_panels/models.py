"""The configured room, independent of how Home Assistant stores it."""

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, fields, replace
from functools import cache
from typing import Any, Self, get_args, get_type_hints

from .drafts import Language
from .protocol import (
    HouseActionKey,
    LightShape,
    PlanTap,
    RoomLayout,
    ShapeKind,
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


@dataclass(frozen=True, slots=True)
class RoomDoorbell(_Form):
    """Something that tells when somebody is at the door."""

    entity: str
    name: str | None = None
    icon: str | None = None
    camera: str | None = None


@dataclass(frozen=True, slots=True)
class RoomLighting(_Form):
    """One section for lights."""

    name: str | None = None
    lights: tuple[RoomItem, ...] = ()
    lights_buttons: bool = True
    lights_collapsed: bool = False


@dataclass(frozen=True, slots=True, kw_only=True)
class PlanShape(_Form):
    """A rectangle on a floor plan."""

    x: float
    y: float
    width: float
    height: float
    kind: ShapeKind = "room"
    name: str | None = None
    icon: str | None = None
    action: str | None = None


@dataclass(frozen=True, slots=True, kw_only=True)
class PlanLight(RoomItem):
    """A light where it is on a floor plan."""

    x: float
    y: float
    shape: LightShape = "around"
    reach: float = 8
    angle: int = 70
    direction: int = 0


@dataclass(frozen=True, slots=True)
class RoomPlan(_Form):
    """A garden, a room or a floor from above."""

    name: str | None = None
    tap: PlanTap = "light"
    shapes: tuple[PlanShape, ...] = ()
    lights: tuple[PlanLight, ...] = ()


@dataclass(frozen=True, slots=True)
class RoomHeating(_Form):
    """One section for heating."""

    name: str | None = None
    climate: str | None = None
    climate_target: bool = True
    temperature: str | None = None
    humidity: str | None = None

    @property
    def is_empty(self) -> bool:
        """Return whether there is nothing to show."""
        return not (self.climate or self.temperature or self.humidity)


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
    layout: RoomLayout | None = None
    section_spacing: int = 12
    top_spacing: int = 4
    popup_spacing: int = 24
    button_size: int = 32
    tab_size: int = 36
    scenes: tuple[RoomItem, ...] = ()
    plan: RoomPlan | None = None
    lighting: tuple[RoomLighting, ...] = ()
    covers: tuple[RoomItem, ...] = ()
    cover_targets: tuple[str, ...] = ()
    cover_actions: tuple[RoomItem, ...] = ()
    covers_collapsed: bool = False
    heating: tuple[RoomHeating, ...] = ()
    climate_presets: tuple[str, ...] = ()
    actions: tuple[RoomItem, ...] = ()
    house_actions: tuple[HouseActionKey, ...] = ()
    status: tuple[StatusCheck, ...] = ()
    battery_below: int = 20
    status_ignored: tuple[str, ...] = ()
    cameras: tuple[RoomItem, ...] = ()
    openings_after: int = 0
    openings_ignored: tuple[str, ...] = ()
    doorbells: tuple[RoomDoorbell, ...] = ()
    announce: bool = False
    announce_volume: int = 100
    tts_engine: str | None = None
    media_player: str | None = None
    links: tuple[str, ...] = ()
    tab_names: bool = True
    tab_name: str | None = None

    @classmethod
    def from_config(cls, slug: str, name: str, config: Mapping[str, Any]) -> Self:
        """Create a room from what is stored, on top of the global settings."""
        room = cls.from_form(config, slug=slug, name=name)
        # Without others, "open all" moves the covers that are shown.
        shown = tuple(cover.entity for cover in room.covers)
        return replace(room, cover_targets=room.cover_targets or shown)

    @property
    def lights(self) -> tuple[RoomItem, ...]:
        """Return the lights of all sections, and those on the floor plan."""
        sections = (light for section in self.lighting for light in section.lights)
        return (*sections, *(self.plan.lights if self.plan else ()))

    @property
    def items_with_icon(self) -> tuple[RoomItem, ...]:
        """Return what is shown with an icon that can be chosen."""
        return (*self.scenes, *self.lights, *self.cover_actions, *self.actions)

    @property
    def tracked(self) -> tuple[str, ...]:
        """Return the entities whose registration or icon is part of the setup."""
        covers = (cover.entity for cover in self.covers)
        icons = (item.entity for item in self.items_with_icon)
        return tuple(sorted({*covers, *icons}))

    def visible_to(self, can_read: Callable[[str], bool]) -> Self:
        """Return the room without anything the user has no access to."""

        def items[T: RoomItem](all_items: tuple[T, ...]) -> tuple[T, ...]:
            return tuple(item for item in all_items if can_read(item.entity))

        def entity(entity_id: str | None) -> str | None:
            return entity_id if entity_id and can_read(entity_id) else None

        return replace(
            self,
            scenes=items(self.scenes),
            plan=self.plan
            and replace(
                self.plan,
                shapes=tuple(
                    replace(shape, action=entity(shape.action))
                    for shape in self.plan.shapes
                ),
                lights=items(self.plan.lights),
            ),
            lighting=tuple(
                replace(section, lights=items(section.lights))
                for section in self.lighting
            ),
            covers=items(self.covers),
            cover_actions=items(self.cover_actions),
            actions=items(self.actions),
            cameras=items(self.cameras),
            cover_targets=tuple(filter(can_read, self.cover_targets)),
            status_ignored=tuple(filter(can_read, self.status_ignored)),
            heating=tuple(
                replace(
                    section,
                    climate=entity(section.climate),
                    temperature=entity(section.temperature),
                    humidity=entity(section.humidity),
                )
                for section in self.heating
            ),
        )


def language_or(language: Language, system: str) -> str:
    """Return a language as it is set, which may be the one of the system."""
    return system if language == "system" else language


def css_color(color: Sequence[int] | None) -> str | None:
    """Return a color from a form as displays use it."""
    return f"rgb({', '.join(map(str, color))})" if color else None
