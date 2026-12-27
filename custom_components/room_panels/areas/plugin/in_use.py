"""Area use and its effect on the other schedules."""

from collections.abc import Mapping
from dataclasses import replace
from typing import Literal

from custom_components.room_panels.areas.house import (
    AreaSettings,
    House,
    ScheduleCondition,
    ScheduleKind,
)
from custom_components.room_panels.areas.plugins import (
    Conditions,
    Plugin,
    Summary,
    Target,
)
from custom_components.room_panels.areas.schedule import (
    Segment,
    Subject,
    overlay,
    row_for,
)


class InUse(Plugin):
    """Replace selected values for the time an area is out of use."""

    key = "in_use"

    def observe(self, house: House) -> None:
        """Keep settings and the rows that need a device."""
        self._house = house

    def contribute(
        self, target: Target, settings: Mapping[str, AreaSettings]
    ) -> Summary | None:
        """Include areas that follow a group schedule."""
        groups = [g["id"] for g in self._house["groups"] if target.id in g["areas"]]
        subject = Subject(target.id, groups)
        if "in_use" in settings.get(target.id, {}) or (
            "schedules" in self._house["plugins"]
            and any(
                row_for(layer["rows"].get("in_use", []), subject)
                for layer in self._house["schedules"]
            )
        ):
            return Summary("in_use", {})
        return None

    def applies(
        self, _key: str, condition: ScheduleCondition, facts: Conditions
    ) -> bool:
        """Only known areas and groups can be in use."""
        options = condition["options"]
        return (
            condition["kind"] == "in_use"
            and options.keys() == {"area"}
            and facts.in_use.get(options["area"], False)
        )

    def _value(
        self, area: str, kind: Literal["heating", "shutters"]
    ) -> str | int | None:
        """Return what an area is set to, or else the first of its groups that is."""
        groups = (g["id"] for g in self._house["groups"] if area in g["areas"])
        settings = (
            self._house["areas"].get(key, {}).get("in_use", {})
            for key in (area, *groups)
        )
        return next((use[kind] for use in settings if kind in use), None)

    def modify_segments(
        self,
        area: str,
        kind: ScheduleKind,
        segments: list[Segment],
        usage: list[Segment],
    ) -> list[Segment]:
        """Fill gaps in the normal schedule as well."""
        if kind == "in_use" or (value := self._value(area, kind)) is None:
            return segments
        return overlay(
            segments,
            (
                replace(part, value=str(value), layer=None, row=None)
                for part in usage
                if part.value == "off"
            ),
        )
