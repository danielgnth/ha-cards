"""Occupancy from the activity of one or more sensors."""

from collections.abc import Mapping
from datetime import datetime

from custom_components.room_panels.areas.house.model import (
    AreaInfo,
    AreaSettings,
    House,
    ScheduleCondition,
)
from custom_components.room_panels.areas.plugins.base import (
    Conditions,
    Plugin,
    Summary,
    Target,
)
from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry as ar
from homeassistant.util import slugify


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


def with_trackers(
    hass: HomeAssistant, house: House, target: Target, summary: Summary
) -> Summary:
    """Track every member separately so each keeps its own clear time."""
    trackers = frozenset(t["entity"] for t in house["trackers"])
    if not trackers:
        return summary
    sources = {**dict.fromkeys(trackers, 0), **summary.sources}
    locations = []
    for key in target.areas:
        if area := ar.async_get(hass).async_get_area(key):
            names = frozenset(
                slugify(s.casefold()) for s in (key, area.name, *area.aliases)
            )
            delay = (
                house["areas"].get(key, {}).get("presence", {}).get("clear_after", 5)
            )
            locations.append((key, names, delay))
    return Summary("occupied", sources, trackers, tuple(locations))


def activity_sources(
    hass: HomeAssistant, summary: Summary
) -> tuple[dict[str, int], set[str]]:
    """Use one activity clock per tracker and area, even in a group."""
    sources = {}
    active = set()
    for entity, minutes in summary.sources.items():
        state = hass.states.get(entity)
        value = state.state if state else "unknown"
        if entity not in summary.trackers:
            sources[entity] = minutes
            if value in ("on", "home", "playing"):
                active.add(entity)
            continue
        location = slugify(value.casefold())
        for area, names, delay in summary.locations:
            key = f"{entity}/{area}"
            sources[key] = delay
            if (
                location not in ("unknown", "unavailable", "not_home", "home", "")
                and location in names
            ):
                active.add(key)
    return sources, active
