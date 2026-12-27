"""Conditions built into schedules."""

from datetime import UTC, date, datetime
import re
from typing import Final

from custom_components.room_panels.areas.house.model import House, ScheduleCondition
from custom_components.room_panels.areas.plugins.base import Conditions, Plugin

UNSURE: Final = ("unknown", "unavailable")


def _dates(options: dict[str, str], facts: Conditions) -> bool:
    if options.keys() != {"from", "to"}:
        return False
    points = []
    for key in ("from", "to"):
        value = options[key]
        if not re.fullmatch(
            r"[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?",
            value,
        ):
            return False
        try:
            local = datetime.fromisoformat(value).replace(tzinfo=facts.now.tzinfo)
            instant = local.astimezone(UTC)
            if instant.astimezone(local.tzinfo) != local:
                return False
            points.append(instant)
        except ValueError, OverflowError:
            return False
    facts.boundaries.update(points)
    return points[0] <= facts.now.astimezone(UTC) < points[1]


def _season(options: dict[str, str], today: date) -> bool:
    if options.keys() != {"from", "to"}:
        return False
    start, end = options["from"], options["to"]
    try:
        for value in (start, end):
            date.fromisoformat(f"2000-{value}")
            if not re.fullmatch(r"[0-9]{2}-[0-9]{2}", value):
                return False
    except ValueError:
        return False
    day = today.isoformat()[5:]
    return start <= day <= end if start <= end else day >= start or day <= end


def _state(condition: ScheduleCondition, facts: Conditions) -> bool | None:
    """Return nothing while the entity does not know."""
    options = condition["options"]
    entity = options.get("entity", "")
    if facts.is_fed_back(entity):
        return False
    state = facts.state(entity)
    if state is None or state.state in UNSURE:
        return None
    if condition["kind"] == "state":
        return options.keys() == {"entity", "state"} and state.state == options["state"]
    if not entity.startswith("calendar.") or state.state != "on":
        return False
    if options.keys() == {"entity"}:
        return True
    title = state.attributes.get("message")
    return (
        options.keys() == {"entity", "contains"}
        and isinstance(title, str)
        and options["contains"].casefold() in title.casefold()
    )


class Schedules(Plugin):
    """Follow local time and the state of external entities."""

    key = "schedules"

    def __init__(self) -> None:
        """Remember what applied before an entity became unavailable."""
        self._last: dict[str, bool] = {}
        self._conditions: dict[str, ScheduleCondition | None] = {}

    def observe(self, house: House) -> None:
        """Forget what no longer holds for an edited override."""
        now = {layer["id"]: layer["condition"] for layer in house["schedules"]}
        self._last = {
            key: value
            for key, value in self._last.items()
            if now.get(key) == self._conditions.get(key)
        }
        self._conditions = now

    def _steady(self, key: str, *, result: bool | None) -> bool:
        """Something that drops out must not move shutters back and forth."""
        if result is not None:
            self._last[key] = result
        return self._last.get(key, False)

    def applies(
        self, key: str, condition: ScheduleCondition, facts: Conditions
    ) -> bool:
        """Invalid and unfamiliar conditions stay inactive."""
        options = condition["options"]
        match condition["kind"]:
            case "manual":
                return not options and key in facts.manual
            case "season":
                return _season(options, facts.now.date())
            case "dates":
                return _dates(options, facts)
            case "state" | "calendar":
                return self._steady(key, result=_state(condition, facts))
            case "nobody_home" if not options:
                facts.domains.add("person")
                where = {p.state for p in facts.hass.states.async_all("person")}
                if "home" in where:
                    return self._steady(key, result=False)
                unsure = not where or not where.isdisjoint(UNSURE)
                return self._steady(key, result=None if unsure else True)
            case _:
                return False
