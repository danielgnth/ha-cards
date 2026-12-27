"""Windows and doors with contacts."""

from collections import defaultdict
from collections.abc import Mapping

from custom_components.room_panels.areas.house.model import AreaSettings, House
from custom_components.room_panels.areas.plugins.base import Plugin, Summary, Target


class Openings(Plugin):
    """Group contacts by area when the house changes."""

    key = "openings"

    def observe(self, house: House) -> None:
        """Index all contacts, including those outside a plan."""
        self._contacts: defaultdict[str, set[str]] = defaultdict(set)
        for opening in house["openings"]:
            if opening["area"] and (contact := opening.get("contact")):
                self._contacts[opening["area"]].add(contact)

    def contribute(
        self, target: Target, _settings: Mapping[str, AreaSettings]
    ) -> Summary:
        """Return the contacts to count."""
        return Summary(
            "openings_open",
            {entity: 0 for area in target.areas for entity in self._contacts[area]},
        )
