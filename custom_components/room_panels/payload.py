"""Builds the room as panels receive it."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from homeassistant.const import ATTR_ICON
from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er

from .icons import IconLibrary
from .models import RoomConfig, RoomItem, RoomPlan, css_color, language_or
from .protocol import HouseActionKey, Room, RoomEntity, RoomPlan as SentPlan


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
            *(shape.icon for shape in (room.plan.shapes if room.plan else ())),
        ]
    )

    def item_payload(item: RoomItem) -> RoomEntity:
        return {
            "entity": item.entity,
            "name": item.name,
            "icon": paths.get(names.get(item) or ""),
        }

    def plan_payload(plan: RoomPlan) -> SentPlan:
        return {
            "name": plan.name,
            "tap": plan.tap,
            "shapes": [
                {
                    "kind": shape.kind,
                    "name": shape.name,
                    "icon": paths.get(shape.icon or ""),
                    "action": shape.action,
                    "x": shape.x,
                    "y": shape.y,
                    "width": shape.width,
                    "height": shape.height,
                }
                for shape in plan.shapes
            ],
            "lights": [
                {
                    **item_payload(light),
                    "x": light.x,
                    "y": light.y,
                    "shape": light.shape,
                    "reach": light.reach,
                    "angle": light.angle,
                    "direction": light.direction,
                }
                for light in plan.lights
            ],
        }

    return {
        "slug": room.slug,
        "name": room.name,
        "language": language_or(room.language, hass.config.language),
        "temperature_unit": hass.config.units.temperature_unit,
        "time_zone": hass.config.time_zone,
        "build": build,
        "clock": room.clock,
        "layout": room.layout,
        "section_spacing": room.section_spacing,
        "top_spacing": room.top_spacing,
        "popup_spacing": room.popup_spacing,
        "button_size": room.button_size,
        "tab_size": room.tab_size,
        "scenes": [
            {**item_payload(scene), "color": css_color(scene.color)}
            for scene in room.scenes
        ],
        "plan": plan_payload(room.plan) if room.plan else None,
        "lighting": [
            {
                "name": section.name,
                "lights": [item_payload(light) for light in section.lights],
                "lights_buttons": section.lights_buttons,
                "lights_collapsed": section.lights_collapsed,
            }
            for section in room.lighting
            if section.lights
        ],
        "covers": [
            {
                **item_payload(cover),
                "positions": _favorite_positions(hass, cover.entity),
            }
            for cover in room.covers
        ],
        "cover_targets": list(room.cover_targets),
        "cover_actions": [item_payload(action) for action in room.cover_actions],
        "covers_collapsed": room.covers_collapsed,
        "heating": [
            {
                "name": section.name,
                "climate": (
                    {"entity": section.climate, "presets": list(room.climate_presets)}
                    if section.climate
                    else None
                ),
                "climate_target": section.climate_target,
                "temperature": section.temperature,
                "humidity": section.humidity,
            }
            for section in room.heating
            if not section.is_empty
        ],
        "actions": [
            {**item_payload(action), "color": css_color(action.color)}
            for action in room.actions
        ],
        "house_actions": [
            {"key": key, "targets": list(targets)}
            for key, targets in house.actions.items()
        ],
        "status": {
            "checks": list(room.status),
            "battery_below": room.battery_below,
            "ignored": list(room.status_ignored),
        },
        "cameras": [item_payload(camera) for camera in room.cameras],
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
