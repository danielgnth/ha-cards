"""Per-area control of scheduled heating."""

from collections.abc import Mapping

from custom_components.room_panels.areas.house.model import AreaSettings, House
from custom_components.room_panels.areas.plugins.base import Plugin, Summary, Target


class HeatingSchedule(Plugin):
    """Provide one switch on the device of each heated area."""

    key = "heating"

    def observe(self, house: House) -> None:
        """Follow the schedules plugin."""
        self.enabled = "schedules" in house["plugins"]

    def contribute(
        self, target: Target, settings: Mapping[str, AreaSettings]
    ) -> Summary | None:
        """Allow pausing even before the first slot starts."""
        if self.enabled and settings.get(target.id, {}).get("heating", {}).get(
            "climate"
        ):
            return Summary("heating_schedule", {})
        return None
