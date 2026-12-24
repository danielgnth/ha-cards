"""The configured room, independent of how Home Assistant stores it."""

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Any, Self

from .const import (
    CONF_AREA,
    CONF_CLIMATE,
    CONF_CLIMATE_PRESETS,
    CONF_CLOCK,
    CONF_COLOR,
    CONF_COVER_TARGETS,
    CONF_COVERS,
    CONF_ENTITY,
    CONF_HUMIDITY,
    CONF_ICON,
    CONF_LAYOUT,
    CONF_LIGHTS,
    CONF_LINKS,
    CONF_NAME,
    CONF_POPUP_SPACING,
    CONF_SCENES,
    CONF_SECTION_SPACING,
    CONF_SHOW_IN_SIDEBAR,
    CONF_TEMPERATURE,
    CONF_TOP_SPACING,
    DEFAULT_POPUP_SPACING,
    DEFAULT_ROOM_ICON,
    DEFAULT_SECTION_SPACING,
    DEFAULT_TOP_SPACING,
)


@dataclass(frozen=True, slots=True)
class RoomItem:
    """An entity on the panel, with optional overrides for how it looks."""

    entity: str
    name: str | None = None
    icon: str | None = None
    color: str | None = None

    @classmethod
    def from_config(cls, config: Mapping[str, Any]) -> Self:
        """Create an item from one row of the room form."""
        color = config.get(CONF_COLOR)
        return cls(
            entity=config[CONF_ENTITY],
            name=config.get(CONF_NAME) or None,
            icon=config.get(CONF_ICON) or None,
            color=f"rgb({color[0]}, {color[1]}, {color[2]})" if color else None,
        )


@dataclass(frozen=True, slots=True)
class RoomConfig:
    """Everything the user configured for one room."""

    slug: str
    name: str
    icon: str = DEFAULT_ROOM_ICON
    show_in_sidebar: bool = True
    area: str | None = None
    clock: bool = False
    layout: Mapping[str, Sequence[str]] | None = None
    """Sections by column, `left` and `right`. Without it, displays decide."""
    section_spacing: int = DEFAULT_SECTION_SPACING
    top_spacing: int = DEFAULT_TOP_SPACING
    popup_spacing: int = DEFAULT_POPUP_SPACING
    scenes: tuple[RoomItem, ...] = ()
    lights: tuple[RoomItem, ...] = ()
    covers: tuple[RoomItem, ...] = ()
    cover_targets: tuple[str, ...] = ()
    climate: str | None = None
    climate_presets: tuple[str, ...] = ()
    temperature: str | None = None
    humidity: str | None = None
    links: tuple[str, ...] = ()
    """Slugs of other rooms."""

    @classmethod
    def from_config(cls, slug: str, name: str, config: Mapping[str, Any]) -> Self:
        """Create a room from the stored form data."""

        def items(key: str) -> tuple[RoomItem, ...]:
            return tuple(RoomItem.from_config(row) for row in config.get(key) or ())

        covers = items(CONF_COVERS)
        return cls(
            slug=slug,
            name=name,
            icon=config.get(CONF_ICON) or DEFAULT_ROOM_ICON,
            show_in_sidebar=config.get(CONF_SHOW_IN_SIDEBAR, True),
            area=config.get(CONF_AREA),
            clock=config.get(CONF_CLOCK, False),
            layout=config.get(CONF_LAYOUT),
            section_spacing=config.get(CONF_SECTION_SPACING, DEFAULT_SECTION_SPACING),
            top_spacing=config.get(CONF_TOP_SPACING, DEFAULT_TOP_SPACING),
            popup_spacing=config.get(CONF_POPUP_SPACING, DEFAULT_POPUP_SPACING),
            scenes=items(CONF_SCENES),
            lights=items(CONF_LIGHTS),
            covers=covers,
            cover_targets=tuple(
                config.get(CONF_COVER_TARGETS) or (cover.entity for cover in covers)
            ),
            climate=config.get(CONF_CLIMATE),
            climate_presets=tuple(config.get(CONF_CLIMATE_PRESETS) or ()),
            temperature=config.get(CONF_TEMPERATURE),
            humidity=config.get(CONF_HUMIDITY),
            links=tuple(config.get(CONF_LINKS) or ()),
        )

    @property
    def items(self) -> tuple[RoomItem, ...]:
        """Return everything that is shown with a name and an icon."""
        return (*self.scenes, *self.lights, *self.covers)

    def visible_to(self, can_read: Callable[[str], bool]) -> Self:
        """Return the room without anything the user has no access to."""

        def items(all_items: tuple[RoomItem, ...]) -> tuple[RoomItem, ...]:
            return tuple(item for item in all_items if can_read(item.entity))

        def entity(entity_id: str | None) -> str | None:
            return entity_id if entity_id and can_read(entity_id) else None

        return replace(
            self,
            scenes=items(self.scenes),
            lights=items(self.lights),
            covers=items(self.covers),
            cover_targets=tuple(filter(can_read, self.cover_targets)),
            climate=entity(self.climate),
            temperature=entity(self.temperature),
            humidity=entity(self.humidity),
        )
