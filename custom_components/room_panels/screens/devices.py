"""Finds the devices whose screen can be switched: Shelly Wall Displays.

Home Assistant's own integration does the talking. So there is no password to enter
here, and nothing to install on the display.
"""

from collections.abc import Iterator
from dataclasses import dataclass
from typing import Final

from homeassistant.components.binary_sensor import BinarySensorDeviceClass
from homeassistant.core import HomeAssistant
from homeassistant.helpers import (
    area_registry as ar,
    device_registry as dr,
    entity_registry as er,
)

PLATFORM: Final = "shelly"
_TURN_ON: Final = "-turn_on_screen"
_TURN_OFF: Final = "-turn_off_screen"
_NEAR: Final = (BinarySensorDeviceClass.OCCUPANCY, BinarySensorDeviceClass.MOTION)


@dataclass(frozen=True, slots=True, kw_only=True)
class ScreenDevice:
    """A display with the entities that control it."""

    id: str
    name: str
    area: str | None
    turn_on: str
    turn_off: str
    player: str | None
    near: tuple[str, ...]
    """On while somebody is in front of it. Older ones have none."""


def find_screen(hass: HomeAssistant, device_id: str) -> ScreenDevice | None:
    """Return a device if it has a screen that can be switched."""
    device = dr.async_get(hass).async_get(device_id)
    entries = [
        entry
        for entry in er.async_entries_for_device(er.async_get(hass), device_id)
        if entry.platform == PLATFORM
    ]
    buttons = {
        suffix: entry.entity_id
        for entry in entries
        for suffix in (_TURN_ON, _TURN_OFF)
        if entry.domain == "button" and entry.unique_id.endswith(suffix)
    }
    if device is None or len(buttons) < len((_TURN_ON, _TURN_OFF)):
        return None
    area = ar.async_get(hass).async_get_area(device.area_id or "")
    players = [entry.entity_id for entry in entries if entry.domain == "media_player"]
    return ScreenDevice(
        id=device_id,
        name=device.name_by_user or device.name or device_id,
        area=area.name if area else None,
        turn_on=buttons[_TURN_ON],
        turn_off=buttons[_TURN_OFF],
        player=players[0] if players else None,
        near=tuple(
            entry.entity_id
            for entry in entries
            if entry.domain == "binary_sensor"
            and (entry.device_class or entry.original_device_class) in _NEAR
        ),
    )


def all_screens(hass: HomeAssistant) -> Iterator[ScreenDevice]:
    """Return all displays that Home Assistant knows."""
    ids = {
        entry.device_id
        for entry in er.async_get(hass).entities.values()
        if entry.platform == PLATFORM and entry.unique_id.endswith(_TURN_ON)
    }
    for device_id in ids:
        if device_id and (screen := find_screen(hass, device_id)):
            yield screen
