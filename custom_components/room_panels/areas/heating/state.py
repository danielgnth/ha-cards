"""Heating state kept across schedule edges and Home Assistant restarts."""

from collections.abc import Awaitable, Callable
from datetime import datetime, timedelta
from typing import Any, NotRequired, TypedDict

from custom_components.room_panels.areas.house.model import House, ThermostatHold
from homeassistant.core import HomeAssistant, State
from homeassistant.util import dt as dt_util

from .presets import Borrowed, Presets
from .thermostat import Action, Thermostat, read

_DELAY = timedelta(minutes=2)
_DIFFERENT = timedelta(minutes=5)


class Report(TypedDict):
    """Expected device response, including reports that lose their context."""

    entity: str
    context: str
    data: dict[str, Any]
    expires: float


class Memory(TypedDict):
    """Persistent state other than the holds themselves."""

    paused: list[str]
    learned: dict[str, dict[str, float]]
    restart: dict[str, str]
    reports: list[Report]
    following: dict[str, str | None]
    borrowed: NotRequired[dict[str, Borrowed]]


def _echo(report: Report, before: Thermostat, after: Thermostat) -> bool:
    data = report["data"]
    if "temperature" in data:
        return after.same(data["temperature"]) or (
            before.preset != "none"
            and after.preset == "none"
            and before.temperature == after.temperature
        )
    if "hvac_mode" in data:
        return before.mode != after.mode and after.mode == data["hvac_mode"]
    return (
        after.preset == str(data.get("preset_mode")).casefold()
        and before.preset != after.preset
    )


def _turned(before: Thermostat, after: Thermostat, *, user: bool) -> str | None:
    if before.problem or after.problem:
        return None
    if (before.mode == "off") != (after.mode == "off") or before.preset != after.preset:
        return after.value
    if (
        after.mode == "off"
        or before.temperature is None
        or after.temperature is None
        or after.same(before.temperature)
    ):
        return None
    if after.preset == "none" or user:
        return str(after.temperature)
    return None


class Heating:
    """Track only assigned thermostats, with one hold per area."""

    def __init__(
        self,
        hass: HomeAssistant,
        changed: Callable[[], None],
        saved: Callable[[], Awaitable[None]],
    ) -> None:
        """Start without any authority to turn on an off thermostat."""
        self.hass = hass
        self.presets = Presets(hass, changed, saved)
        self.house: House
        self.holds: dict[str, ThermostatHold] = {}
        self.paused: set[str] = set()
        self.learned: dict[str, dict[str, float]] = {}
        self.restart: dict[str, str] = {}
        self.reports: list[Report] = []
        self.following: dict[str, str | None] = {}
        self.different: dict[str, datetime] = {}
        self.reapply: set[str] = set()

    def restore(self, memory: Memory) -> None:
        """Load the last observed state."""
        self.paused = set(memory["paused"])
        self.learned = memory["learned"]
        self.restart = memory["restart"]
        self.reports = memory["reports"]
        self.following = memory["following"]
        self.presets.borrowed = memory.get("borrowed", {})

    def snapshot(self) -> Memory:
        """Save copies so later changes can be detected."""
        return {
            "paused": sorted(self.paused),
            "learned": {k: v.copy() for k, v in self.learned.items()},
            "restart": self.restart.copy(),
            "reports": self.reports.copy(),
            "following": self.following.copy(),
            "borrowed": {k: v.copy() for k, v in self.presets.borrowed.items()},
        }

    def device(self, area: str, state: State | None = None) -> Thermostat:
        """Combine per-area and house defaults, separate from native presets."""
        settings = self.house["areas"].get(area, {}).get("heating", {})
        entity = settings.get("climate", "")
        return read(
            state or self.hass.states.get(entity),
            self.presets.defaults(self.house, area),
            self.learned.setdefault(entity, {}),
        )

    def observe(self, entity: str, area: str, value: str | None) -> None:
        """Start a warning clock only for unexplained differences."""
        device = self.device(area)
        hold = self.holds.get(area)
        if not hold or device.value == hold["value"]:
            device.learn()
        if device.problem or not value or area in self.paused or device.matches(value):
            self.different.pop(entity, None)
        else:
            self.different.setdefault(entity, dt_util.utcnow() + _DIFFERENT)

    def expect(
        self, entity: str, context: str, action: Action, device: Thermostat
    ) -> None:
        """Remember the intended response before calling the service."""
        service, data = action
        if service == "turn_off":
            data = {"hvac_mode": "off"}
        elif service == "turn_on":
            data = {"hvac_mode": self.restart.get(entity, "heat")}
        if data.get("hvac_mode") == "off":
            self.restart[entity] = device.mode
        now = dt_util.utcnow()
        self.reports = [r for r in self.reports if r["expires"] > now.timestamp()][
            -255:
        ]
        self.reports.append(
            {
                "context": context,
                "entity": entity,
                "data": data,
                "expires": (now + _DELAY).timestamp(),
            }
        )

    def manual(self, area: str, old: State, new: State) -> str | None:
        """Ignore startup, protection, automations and delayed service echoes."""
        before = self.device(area, old)
        after = self.device(area, new)
        entity = new.entity_id
        if not after.problem and after.mode != "off" and before.mode == "off":
            self.restart.pop(entity, None)
        if before.problem and not after.problem:
            self.reapply.add(entity)
        context = new.context
        if area in self.paused or (context.parent_id and not context.user_id):
            return None
        value = _turned(before, after, user=bool(context.user_id))
        if not value:
            return None
        for report in self.reports:
            if report["entity"] != entity:
                continue
            if report["context"] in (context.id, context.parent_id):
                return None
            if (
                not context.user_id
                and report["expires"] > dt_util.utcnow().timestamp()
                and _echo(report, before, after)
            ):
                return None
        if value == "off":
            self.restart[entity] = before.mode
        else:
            self.restart.pop(entity, None)
        return value

    def begin(
        self,
        area: str,
        value: str,
        until: datetime,
        *,
        following: bool = False,
        planned: str | None = None,
    ) -> None:
        """Preserve the start when extending an existing value."""
        now = dt_util.utcnow()
        if until <= now:
            msg = "Hold must end in the future"
            raise ValueError(msg)
        prior = self.holds.get(area)
        since = prior["since"] if prior and prior["value"] == value else now.isoformat()
        self.holds[area] = {"since": since, "until": until.isoformat(), "value": value}
        if following:
            self.following[area] = planned
        else:
            self.following.pop(area, None)

    def release(self, area: str) -> None:
        """Resume once, even if the value has not changed."""
        self.following.pop(area, None)
        if self.holds.pop(area, None):
            self.reapply.add(
                self.house["areas"].get(area, {}).get("heating", {}).get("climate", "")
            )
