"""Occupancy from the activity of one or more sensors."""

from collections.abc import Mapping
from datetime import datetime

from custom_components.room_panels.areas.house import (
    AreaInfo,
    AreaSettings,
    ScheduleCondition,
)
from custom_components.room_panels.areas.plugins import (
    Conditions,
    Plugin,
    Summary,
    Target,
)


class Presence(Plugin):
    """Use the longest applicable delay for a shared sensor."""

    key = "presence"

    def applies(
        self, _key: str, condition: ScheduleCondition, facts: Conditions
    ) -> bool:
        """Use the delayed occupancy of the area or group."""
        options = condition["options"]
        if options.keys() != {"area"} or options["area"] not in facts.occupied:
            return False
        return condition["kind"] == (
            "occupied" if facts.occupied[options["area"]] else "unoccupied"
        )

    def modify(self, area: AreaInfo, settings: AreaSettings) -> AreaSettings:
        """Fall back to the native occupancy entity."""
        presence = settings.get("presence", {})
        if area["occupancy"] and not presence.get("sensors"):
            return {
                **settings,
                "presence": {**presence, "sensors": [area["occupancy"]]},
            }
        return settings

    def contribute(
        self, target: Target, settings: Mapping[str, AreaSettings]
    ) -> Summary:
        """Keep the individual clear times in a group."""
        sources: dict[str, int] = {}
        for area in target.areas:
            presence = settings.get(area, {}).get("presence", {})
            for entity in presence.get("sensors", []):
                sources[entity] = max(
                    sources.get(entity, 0), presence.get("clear_after", 5)
                )
        return Summary("occupied", sources)


class Activity:
    """Remember when activity ended, including across a restart."""

    def __init__(self, last_active: dict[str, float]) -> None:
        """Restore the time of the last signal per sensor."""
        self.last_active = last_active
        self._active: set[str] = set()

    def update(
        self, now: datetime, sources: Mapping[str, int], active: set[str]
    ) -> float | None:
        """Return the latest pending expiry, or none if no timer is needed."""
        stamp = now.timestamp()
        for entity in self._active - active:
            self.last_active[entity] = stamp
        self._active = active
        self.last_active = {
            entity: last
            for entity, last in self.last_active.items()
            if entity in sources
            and entity not in active
            and last + 60 * sources[entity] > stamp
        }
        if active:
            return None
        return max(
            (last + 60 * sources[entity] for entity, last in self.last_active.items()),
            default=None,
        )

    def snapshot(self, now: datetime) -> dict[str, float]:
        """Record ongoing activity at shutdown and keep existing deadlines."""
        return {**self.last_active, **dict.fromkeys(self._active, now.timestamp())}
