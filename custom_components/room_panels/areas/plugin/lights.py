"""Lights that are on, including switches used as lamps."""

from collections.abc import Mapping

from custom_components.room_panels.areas.house import AreaSettings
from custom_components.room_panels.areas.plugins import Plugin, Summary, Target


class Lights(Plugin):
    """Count each lamp only once across a group."""

    key = "lights"

    def contribute(
        self, target: Target, settings: Mapping[str, AreaSettings]
    ) -> Summary:
        """Return the lamps and switches of the area."""
        return Summary(
            "lights_on",
            {
                light["entity"]: 0
                for area in target.areas
                for light in settings.get(area, {}).get("lights", [])
            },
        )
