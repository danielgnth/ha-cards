"""Windows and doors with contacts."""

from collections import defaultdict
from collections.abc import Mapping

from custom_components.room_panels.areas.house.model import AreaSettings, House
from custom_components.room_panels.areas.plugins.base import Plugin, Summary, Target
from homeassistant.core import HomeAssistant


def paired_contacts(house: House) -> dict[str, str]:
    """Link the two reports of one window for status and reminders."""
    pairs = {}
    if "openings" in house["plugins"]:
        for opening in house["openings"]:
            first, second = opening.get("contact"), opening.get("second_contact")
            if first and second and first != second:
                pairs[first] = second
                pairs[second] = first
    return pairs


class Openings(Plugin):
    """Group contacts by area when the house changes."""

    key = "openings"

    def observe(self, house: House) -> None:
        """Index all contacts, including those outside a plan."""
        self._openings: defaultdict[str, list[tuple[str, tuple[str, ...]]]] = (
            defaultdict(list)
        )
        for opening in house["openings"]:
            contacts = tuple(
                contact
                for contact in (opening.get("contact"), opening.get("second_contact"))
                if contact
            )
            if contacts and (area := opening["area"]):
                self._openings[area].append((opening.get("name", ""), contacts))

    def contribute(
        self, target: Target, _settings: Mapping[str, AreaSettings]
    ) -> tuple[Summary, ...]:
        """Keep both sashes together even for a group of rooms."""
        openings = tuple(item for area in target.areas for item in self._openings[area])
        sources = {entity: 0 for _, contacts in openings for entity in contacts}
        return (
            Summary("openings_open", sources, openings=openings),
            Summary("window_open", sources, openings=openings),
        )


def open_names(hass: HomeAssistant, summary: Summary) -> list[str] | None:
    """Distinguish a closed room from one with no live contacts."""
    names = []
    known = False
    for name, contacts in summary.openings:
        for entity in contacts:
            if entity not in summary.sources:
                continue
            state = hass.states.get(entity)
            if not state or state.attributes.get("restored"):
                continue
            if state.state == "on":
                names.append(name or state.name)
                known = True
                break
            if state.state == "off":
                known = True
    return names if known else None
