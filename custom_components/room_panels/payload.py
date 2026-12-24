"""Builds the room as panels receive it.

Keep in sync with `frontend/src/domain/room.ts`.
"""

from collections.abc import Sequence
from typing import Any

from homeassistant.const import ATTR_ICON
from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er

from .icons import IconLibrary
from .models import RoomConfig, RoomItem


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


async def async_room_payload(
    hass: HomeAssistant,
    icons: IconLibrary,
    room: RoomConfig,
    links: Sequence[RoomConfig],
    build: str,
) -> dict[str, Any]:
    """Return everything a panel needs, except for the entity states."""
    names = {item.entity: _icon_name(hass, item) for item in room.items}
    paths = await icons.async_resolve([*names.values(), *(link.icon for link in links)])

    def item_payload(item: RoomItem) -> dict[str, Any]:
        return {
            "entity": item.entity,
            "name": item.name,
            "icon": paths.get(names[item.entity] or ""),
        }

    return {
        "slug": room.slug,
        "name": room.name,
        "language": hass.config.language,
        "temperature_unit": hass.config.units.temperature_unit,
        "time_zone": hass.config.time_zone,
        "build": build,
        "clock": room.clock,
        "layout": room.layout,
        "scenes": [
            {**item_payload(scene), "color": scene.color} for scene in room.scenes
        ],
        "lights": [item_payload(light) for light in room.lights],
        "covers": [item_payload(cover) for cover in room.covers],
        "cover_targets": list(room.cover_targets),
        "climate": (
            {"entity": room.climate, "presets": list(room.climate_presets)}
            if room.climate
            else None
        ),
        "temperature": room.temperature,
        "humidity": room.humidity,
        "links": [
            {"slug": link.slug, "name": link.name, "icon": paths.get(link.icon)}
            for link in links
        ],
    }
