"""The display that all entities belong to."""

from homeassistant.helpers.device_registry import DeviceInfo

DEVICE = DeviceInfo(
    identifiers={("shelly", "wall")},
    name="Hallway display",
    manufacturer="Shelly",
    model="Shelly Wall Display",
)
