"""The configured room, independent of how Home Assistant stores it."""

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Any, Self

from .const import (
    CONF_ACTIONS,
    CONF_ANNOUNCE,
    CONF_AREA,
    CONF_BATTERY_BELOW,
    CONF_BUTTON_SIZE,
    CONF_CAMERA,
    CONF_CAMERAS,
    CONF_CLIMATE,
    CONF_CLIMATE_PRESETS,
    CONF_CLIMATE_TARGET,
    CONF_CLOCK,
    CONF_COLOR,
    CONF_COVER_ACTIONS,
    CONF_COVER_TARGETS,
    CONF_COVERS,
    CONF_COVERS_COLLAPSED,
    CONF_DOORBELLS,
    CONF_ENTITY,
    CONF_HEATING,
    CONF_HOUSE_ACTIONS,
    CONF_HUMIDITY,
    CONF_ICON,
    CONF_LANGUAGE,
    CONF_LAYOUT,
    CONF_LIGHTING,
    CONF_LIGHTS,
    CONF_LIGHTS_BUTTONS,
    CONF_LIGHTS_COLLAPSED,
    CONF_LINKS,
    CONF_MEDIA_PLAYER,
    CONF_NAME,
    CONF_OPENINGS_AFTER,
    CONF_OPENINGS_IGNORED,
    CONF_POPUP_SPACING,
    CONF_SCENES,
    CONF_SECTION_SPACING,
    CONF_SHOW_IN_SIDEBAR,
    CONF_STATUS,
    CONF_STATUS_IGNORED,
    CONF_TAB_NAME,
    CONF_TAB_NAMES,
    CONF_TAB_SIZE,
    CONF_TEMPERATURE,
    CONF_TOP_SPACING,
    CONF_TTS_ENGINE,
    DEFAULT_BATTERY_BELOW,
    DEFAULT_BUTTON_SIZE,
    DEFAULT_POPUP_SPACING,
    DEFAULT_ROOM_ICON,
    DEFAULT_SECTION_SPACING,
    DEFAULT_TAB_SIZE,
    DEFAULT_TOP_SPACING,
    LANGUAGE_SYSTEM,
)


def css_color(color: Sequence[int]) -> str:
    """Return a color from a form as displays use it."""
    red, green, blue = color
    return f"rgb({red}, {green}, {blue})"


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
            color=css_color(color) if color else None,
        )


@dataclass(frozen=True, slots=True)
class RoomDoorbell:
    """Something that tells when somebody is at the door."""

    entity: str
    name: str | None = None
    icon: str | None = None
    camera: str | None = None
    """Without it, the one of the same device."""

    @classmethod
    def from_config(cls, config: Mapping[str, Any]) -> Self:
        """Create a doorbell from one row of the form."""
        return cls(
            entity=config[CONF_ENTITY],
            name=config.get(CONF_NAME) or None,
            icon=config.get(CONF_ICON) or None,
            camera=config.get(CONF_CAMERA),
        )


def _items(config: Mapping[str, Any], key: str) -> tuple[RoomItem, ...]:
    return tuple(RoomItem.from_config(row) for row in config.get(key) or ())


@dataclass(frozen=True, slots=True)
class RoomLighting:
    """One section for lights. A room can have several, such as one for a corner."""

    name: str | None = None
    """Its heading. Without it, it is just called lights."""
    lights: tuple[RoomItem, ...] = ()
    lights_buttons: bool = True
    """Whether there are buttons that switch all of them."""
    lights_collapsed: bool = False

    @classmethod
    def from_config(cls, config: Mapping[str, Any]) -> Self:
        """Create a section from its form."""
        return cls(
            name=config.get(CONF_NAME) or None,
            lights=_items(config, CONF_LIGHTS),
            lights_buttons=config.get(CONF_LIGHTS_BUTTONS, True),
            lights_collapsed=config.get(CONF_LIGHTS_COLLAPSED, False),
        )


@dataclass(frozen=True, slots=True)
class RoomHeating:
    """One section for heating. A room can have several, such as for each radiator."""

    name: str | None = None
    """Its heading. Without it, it is just called heating."""
    climate: str | None = None
    climate_target: bool = True
    """Whether the target is shown next to the temperature."""
    temperature: str | None = None
    humidity: str | None = None

    @classmethod
    def from_config(cls, config: Mapping[str, Any]) -> Self:
        """Create a section from its form."""
        return cls(
            name=config.get(CONF_NAME) or None,
            climate=config.get(CONF_CLIMATE),
            climate_target=config.get(CONF_CLIMATE_TARGET, True),
            temperature=config.get(CONF_TEMPERATURE),
            humidity=config.get(CONF_HUMIDITY),
        )

    @property
    def is_empty(self) -> bool:
        """Return whether there is nothing to show."""
        return not (self.climate or self.temperature or self.humidity)


@dataclass(frozen=True, slots=True)
class RoomConfig:
    """Everything the user configured for one room."""

    slug: str
    name: str
    icon: str = DEFAULT_ROOM_ICON
    show_in_sidebar: bool = True
    area: str | None = None
    language: str | None = None
    """Without it, the one of Home Assistant."""
    clock: bool = False
    layout: Mapping[str, Sequence[str]] | None = None
    """Sections by column, `left` and `right`. Without it, displays decide."""
    section_spacing: int = DEFAULT_SECTION_SPACING
    top_spacing: int = DEFAULT_TOP_SPACING
    popup_spacing: int = DEFAULT_POPUP_SPACING
    button_size: int = DEFAULT_BUTTON_SIZE
    """Height of the buttons next to headings."""
    tab_size: int = DEFAULT_TAB_SIZE
    scenes: tuple[RoomItem, ...] = ()
    lighting: tuple[RoomLighting, ...] = ()
    covers: tuple[RoomItem, ...] = ()
    cover_targets: tuple[str, ...] = ()
    cover_actions: tuple[RoomItem, ...] = ()
    """Move all covers in some other way than opening and closing them."""
    covers_collapsed: bool = False
    heating: tuple[RoomHeating, ...] = ()
    climate_presets: tuple[str, ...] = ()
    actions: tuple[RoomItem, ...] = ()
    house_actions: tuple[str, ...] = ()
    status: tuple[str, ...] = ()
    """What to check in the whole house."""
    battery_below: int = DEFAULT_BATTERY_BELOW
    status_ignored: tuple[str, ...] = ()
    cameras: tuple[RoomItem, ...] = ()
    openings_after: int = 0
    """Minutes until it tells about an open window elsewhere, or 0 for never."""
    openings_ignored: tuple[str, ...] = ()
    doorbells: tuple[RoomDoorbell, ...] = ()
    announce: bool = False
    """Whether notifications are also spoken."""
    tts_engine: str | None = None
    media_player: str | None = None
    """Speaks instead of the display itself."""
    links: tuple[str, ...] = ()
    """Slugs of other rooms."""
    tab_names: bool = True
    """Whether its tabs show names, or only icons."""
    tab_name: str | None = None
    """What tabs of other rooms call this one, if not by its name."""

    @classmethod
    def from_config(cls, slug: str, name: str, config: Mapping[str, Any]) -> Self:
        """Create a room from the stored form data."""

        def items(key: str) -> tuple[RoomItem, ...]:
            return _items(config, key)

        covers = items(CONF_COVERS)
        language = config.get(CONF_LANGUAGE, LANGUAGE_SYSTEM)
        return cls(
            slug=slug,
            name=name,
            icon=config.get(CONF_ICON) or DEFAULT_ROOM_ICON,
            show_in_sidebar=config.get(CONF_SHOW_IN_SIDEBAR, True),
            area=config.get(CONF_AREA),
            language=None if language == LANGUAGE_SYSTEM else language,
            clock=config.get(CONF_CLOCK, False),
            layout=config.get(CONF_LAYOUT),
            section_spacing=config.get(CONF_SECTION_SPACING, DEFAULT_SECTION_SPACING),
            top_spacing=config.get(CONF_TOP_SPACING, DEFAULT_TOP_SPACING),
            popup_spacing=config.get(CONF_POPUP_SPACING, DEFAULT_POPUP_SPACING),
            button_size=config.get(CONF_BUTTON_SIZE, DEFAULT_BUTTON_SIZE),
            tab_size=config.get(CONF_TAB_SIZE, DEFAULT_TAB_SIZE),
            scenes=items(CONF_SCENES),
            lighting=tuple(
                RoomLighting.from_config(section)
                for section in config.get(CONF_LIGHTING) or ()
            ),
            covers=covers,
            cover_targets=tuple(
                config.get(CONF_COVER_TARGETS) or (cover.entity for cover in covers)
            ),
            cover_actions=items(CONF_COVER_ACTIONS),
            covers_collapsed=config.get(CONF_COVERS_COLLAPSED, False),
            heating=tuple(
                RoomHeating.from_config(section)
                for section in config.get(CONF_HEATING) or ()
            ),
            climate_presets=tuple(config.get(CONF_CLIMATE_PRESETS) or ()),
            actions=items(CONF_ACTIONS),
            house_actions=tuple(config.get(CONF_HOUSE_ACTIONS) or ()),
            status=tuple(config.get(CONF_STATUS) or ()),
            battery_below=config.get(CONF_BATTERY_BELOW, DEFAULT_BATTERY_BELOW),
            status_ignored=tuple(config.get(CONF_STATUS_IGNORED) or ()),
            cameras=items(CONF_CAMERAS),
            openings_after=config.get(CONF_OPENINGS_AFTER, 0),
            openings_ignored=tuple(config.get(CONF_OPENINGS_IGNORED) or ()),
            doorbells=tuple(
                RoomDoorbell.from_config(row)
                for row in config.get(CONF_DOORBELLS) or ()
            ),
            announce=config.get(CONF_ANNOUNCE, False),
            tts_engine=config.get(CONF_TTS_ENGINE),
            media_player=config.get(CONF_MEDIA_PLAYER),
            links=tuple(config.get(CONF_LINKS) or ()),
            tab_names=config.get(CONF_TAB_NAMES, True),
            tab_name=config.get(CONF_TAB_NAME),
        )

    @property
    def lights(self) -> tuple[RoomItem, ...]:
        """Return the lights of all sections."""
        return tuple(light for section in self.lighting for light in section.lights)

    @property
    def items(self) -> tuple[RoomItem, ...]:
        """Return everything that is shown with a name and an icon."""
        return (
            *self.scenes,
            *self.lights,
            *self.covers,
            *self.cover_actions,
            *self.actions,
            *self.cameras,
        )

    def visible_to(self, can_read: Callable[[str], bool]) -> Self:
        """Return the room without anything the user has no access to."""

        def items(all_items: tuple[RoomItem, ...]) -> tuple[RoomItem, ...]:
            return tuple(item for item in all_items if can_read(item.entity))

        def entity(entity_id: str | None) -> str | None:
            return entity_id if entity_id and can_read(entity_id) else None

        return replace(
            self,
            scenes=items(self.scenes),
            lighting=tuple(
                replace(section, lights=items(section.lights))
                for section in self.lighting
            ),
            covers=items(self.covers),
            cover_actions=items(self.cover_actions),
            actions=items(self.actions),
            cameras=items(self.cameras),
            cover_targets=tuple(filter(can_read, self.cover_targets)),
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
