"""Builds the room as panels receive it."""

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass

from homeassistant.const import ATTR_ICON
from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er

from .icons import IconLibrary
from .models import RoomConfig, RoomItem, SectionConfig, css_color, language_or
from .protocol import (
    HouseActionKey,
    Room,
    RoomClimate,
    RoomCover,
    RoomEntity,
    RoomScene,
    RoomSection,
    Width,
    _Block,
)


def _icon_name(hass: HomeAssistant, item: RoomItem) -> str | None:
    """Return the icon the user chose, on the panel or for the entity."""
    if item.icon:
        return item.icon
    if (entry := er.async_get(hass).async_get(item.entity)) and entry.icon:
        return entry.icon
    if state := hass.states.get(item.entity):
        icon: str | None = state.attributes.get(ATTR_ICON)
        return icon
    return None


def _favorite_positions(hass: HomeAssistant, entity_id: str) -> list[int] | None:
    """Return the favorites from the popup of Home Assistant, unless never changed."""
    entry = er.async_get(hass).async_get(entity_id)
    options = entry.options.get("cover") if entry else None
    positions = options.get("favorite_positions") if options else None
    if positions is None:
        return None
    return sorted({min(100, max(0, round(position))) for position in positions})


@dataclass(frozen=True, slots=True)
class House:
    """What a room needs from outside of it."""

    links: Sequence[RoomConfig]
    """The rooms behind its tabs."""
    actions: Mapping[HouseActionKey, Sequence[str]]
    """What each of its actions for the whole house commands."""


async def async_room_payload(
    hass: HomeAssistant,
    icons: IconLibrary,
    room: RoomConfig,
    house: House,
    build: str,
) -> Room:
    """Return everything a panel needs, except for the entity states."""
    # By item, as the same entity can have another icon elsewhere on the page.
    names = {item: _icon_name(hass, item) for item in room.items_with_icon}
    paths = await icons.async_resolve(
        [
            *names.values(),
            *(link.icon for link in house.links),
        ]
    )

    def item_payload(item: RoomItem) -> RoomEntity:
        entity: RoomEntity = {
            "entity": item.entity,
            "name": item.name,
            "icon": paths.get(names.get(item) or ""),
        }

        if accent := css_color(item.accent):
            entity["accent"] = accent
        return entity

    def cover_payload(item: RoomItem) -> RoomCover:
        return {
            **item_payload(item),
            "positions": _favorite_positions(hass, item.entity),
        }

    return {
        "slug": room.slug,
        "name": room.name,
        "language": language_or(room.language, hass.config.language),
        "temperature_unit": hass.config.units.temperature_unit,
        "time_zone": hass.config.time_zone,
        "build": build,
        "clock": room.clock,
        "section_spacing": room.section_spacing,
        "top_spacing": room.top_spacing,
        "popup_spacing": room.popup_spacing,
        "button_size": room.button_size,
        "tab_size": room.tab_size,
        "sections": [
            sent
            for section in room.sections
            if (sent := _block(section, room, house, item_payload, cover_payload))
        ],
        "links": [
            {
                "slug": link.slug,
                "name": link.tab_name or link.name,
                "icon": paths.get(link.icon),
            }
            for link in house.links
        ],
        "tab_names": room.tab_names,
    }


def _base(s: SectionConfig) -> _Block:
    if s.when == "wide":
        only: Width = "narrow" if s.inverted else "wide"
        return {"id": s.id, "column": s.column, "only": only}
    return {"id": s.id, "column": s.column}


def _block(
    s: SectionConfig,
    room: RoomConfig,
    house: House,
    item_payload: Callable[[RoomItem], RoomEntity],
    cover_payload: Callable[[RoomItem], RoomCover],
) -> RoomSection | None:
    def button(item: RoomItem) -> RoomScene:
        return {**item_payload(item), "color": css_color(item.color)}

    base = _base(s)
    if s.kind == "lights" and s.items:
        return {
            **base,
            "kind": "lights",
            "name": s.name,
            "lights": [item_payload(i) for i in s.items],
            "lights_buttons": s.lights_buttons,
            "lights_collapsed": s.lights_collapsed,
        }
    if s.kind == "covers" and (
        s.items or s.cover_actions or (s.cover_targets and s.covers_buttons)
    ):
        return {
            **base,
            "kind": "covers",
            "name": s.name,
            "covers": [cover_payload(i) for i in s.items],
            "cover_actions": [item_payload(i) for i in s.cover_actions],
            "cover_targets": list(s.cover_targets) if s.covers_buttons else [],
            "covers_collapsed": s.covers_collapsed,
        }
    if s.kind == "climate" and (s.items or s.temperature or s.humidity):
        return {
            **base,
            "kind": "climate",
            "name": s.name,
            "climate": _thermostat(s, room, item_payload),
            "temperature": s.temperature,
            "humidity": s.humidity,
            "climate_target": s.climate_target,
        }
    if s.kind == "scenes" and s.items:
        return {
            **base,
            "kind": "scenes",
            "name": s.name,
            "scenes": [button(i) for i in s.items],
        }
    if s.kind == "cameras" and s.items:
        return {
            **base,
            "kind": "cameras",
            "name": s.name,
            "cameras": [item_payload(i) for i in s.items],
        }
    if s.kind == "actions" and (s.items or s.house_actions):
        return {
            **base,
            "kind": "actions",
            "name": s.name,
            "actions": [button(i) for i in s.items],
            "house_actions": [
                {"key": key, "targets": list(house.actions[key])}
                for key in s.house_actions
            ],
        }
    if s.kind == "status" and s.status:
        return {
            **base,
            "kind": "status",
            "name": s.name,
            "status": {
                "checks": list(s.status),
                "battery_below": s.battery_below,
                "ignored": list(s.status_ignored),
            },
        }
    if s.kind == "plan" and s.content:
        return {
            **base,
            "kind": "plan",
            "name": s.name,
            "content": s.content,
            "icons": {
                item.entity: path
                for item in (*s.items, *s.devices)
                if (path := item_payload(item)["icon"])
            },
            "tap": s.tap,
            "lights": [item_payload(i) for i in s.items],
            "covers": [cover_payload(RoomItem(i)) for i in s.cover_targets],
        }
    return None


def _thermostat(
    section: SectionConfig,
    room: RoomConfig,
    item_payload: Callable[[RoomItem], RoomEntity],
) -> RoomClimate | None:
    if not section.items:
        return None
    item = item_payload(section.items[0])
    climate: RoomClimate = {
        "entity": item["entity"],
        "presets": list(room.climate_presets),
    }
    if icon := item["icon"]:
        climate["icon"] = icon
    if accent := item.get("accent"):
        climate["accent"] = accent
    return climate
