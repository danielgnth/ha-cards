"""Read what a thermostat was asked to do and plan the necessary service calls."""

from collections.abc import Mapping
from math import floor, isfinite
from typing import Any

from custom_components.room_panels.areas.house.model import ThermostatProblem
from homeassistant.components.climate import ClimateEntityFeature as Feature
from homeassistant.core import State

_EPSILON = 1e-6

type Action = tuple[str, dict[str, Any]]


def number(value: Any) -> float | None:
    """Accept only finite thermostat settings."""
    try:
        n = float(value)
    except TypeError, ValueError, OverflowError:
        return None
    return n if isfinite(n) else None


def _mapping(value: Any) -> Mapping[str, Any]:
    return value if isinstance(value, Mapping) else {}


def _strings(value: Any) -> list[str]:
    return (
        [s for s in value if isinstance(s, str)]
        if isinstance(value, (list, tuple))
        else []
    )


class Thermostat:
    """A snapshot in Home Assistant's temperature unit."""

    leaves_preset = False

    def __init__(
        self, state: State | None, defaults: dict[str, float], learned: dict[str, float]
    ) -> None:
        """Read only climate attributes, never the measured room temperature."""
        a = state.attributes if state else {}
        self.mode = state.state if state else "unavailable"
        self.modes = _strings(a.get("hvac_modes"))
        self.features = (
            Feature(a.get("supported_features") or 0)
            if isinstance(a.get("supported_features"), int)
            else Feature(0)
        )
        self.preset = str(a.get("preset_mode") or "none").casefold()
        self.presets = {s.casefold(): s for s in _strings(a.get("preset_modes"))}
        self.temperature = number(a.get("temperature"))
        minimum = number(a.get("min_temp"))
        maximum = number(a.get("max_temp"))
        self.low = minimum if minimum is not None else 7.0
        self.high = max(self.low, maximum if maximum is not None else 35.0)
        step = number(a.get("target_temp_step"))
        self.step = step if step and step >= _EPSILON else 0.5
        self.defaults = defaults
        self.learned = learned
        self.published = _mapping(a.get("preset_temperatures"))
        self.problem: ThermostatProblem | None = None
        self.until: str | None = None
        if (
            self.mode in ("unknown", "unavailable")
            or a.get("restored")
            or not isinstance(a.get("supported_features"), int)
            or a.get("is_ready") is False
            or (
                a.get("preset_mode") is None
                and self.temperature is None
                and not (self.mode == "off" and self.modes)
            )
        ):
            self.problem = "unavailable"

    @property
    def value(self) -> str | None:
        """Return the requested preset, manual temperature or off."""
        if self.mode == "off":
            return "off"
        if self.preset != "none":
            return self.presets.get(self.preset, self.preset)
        return str(self.temperature) if self.temperature is not None else None

    def rounded(self, temperature: float) -> float:
        """Respect the advertised limits even when a step crosses one."""
        bounded = min(self.high, max(self.low, temperature))
        rounded = round(floor(bounded / self.step + 0.5) * self.step, 6)
        return min(self.high, max(self.low, rounded))

    def same(self, temperature: float | None) -> bool:
        """Allow the device to round to its own step."""
        return (
            self.temperature is not None
            and temperature is not None
            and abs(self.temperature - temperature) <= self.step / 2 + _EPSILON
        )

    def _key(self, value: str) -> str:
        return value.casefold() + ("_cool" if self.mode == "cool" else "") + "_temp"

    def learn(self) -> None:
        """Remember preset temperatures only on devices that do not publish them."""
        if (
            not self.problem
            and not self.published
            and self.preset != "none"
            and self.mode != "off"
            and self.temperature is not None
        ):
            self.learned[self._key(self.preset)] = self.temperature

    def native(self, value: str) -> str | None:
        """Get the preset spelling accepted by this device."""
        if self.features & Feature.PRESET_MODE and number(value) is None:
            return self.presets.get(value.casefold())
        return None

    def degrees(self, value: str | None) -> float | None:
        """Resolve a schedule value to a setpoint where known."""
        if not value or value.casefold() == "off":
            return None
        if self.native(value):
            return number((self.published or self.learned).get(self._key(value)))
        temp = number(value)
        if temp is None:
            temp = self.defaults.get(value.casefold())
        return self.rounded(temp) if temp is not None else None

    def matches(self, value: str) -> bool:
        """Accept a manual return to the preset's temperature."""
        if self.mode == "off" or value.casefold() == "off":
            return self.mode == value.casefold()
        if self.native(value) and self.preset == value.casefold():
            return True
        return self.preset == "none" and self.same(self.degrees(value))

    def choices(self) -> list[str]:
        """Offer fallbacks only if the device accepts a temperature."""
        modes = dict(self.presets) if self.features & Feature.PRESET_MODE else {}
        if self.features & Feature.TARGET_TEMPERATURE:
            modes = {**dict.fromkeys(self.defaults, ""), **modes}
        return [v for v in modes if v not in ("none", "off")]

    def _restore(self, previous: str) -> Action:
        if self.modes:
            mode = next(
                (
                    m
                    for m in (previous, "heat", *self.modes)
                    if m != "off" and m in self.modes
                ),
                None,
            )
            if mode:
                return "set_hvac_mode", {"hvac_mode": mode}
        return "turn_on", {}

    def actions(self, value: str, previous: str | None) -> list[Action]:
        """Only restart a thermostat we stopped or whose off hold ended."""
        if self.problem:
            return []
        if value.casefold() == "off":
            if self.mode == "off":
                return []
            if self.features & Feature.TURN_OFF:
                return [("turn_off", {})]
            return (
                [("set_hvac_mode", {"hvac_mode": "off"})] if "off" in self.modes else []
            )
        if self.mode == "off" and previous is None:
            return []
        calls = [self._restore(previous)] if self.mode == "off" and previous else []
        if preset := self.native(value):
            if self.preset != preset.casefold() or calls:
                calls.append(("set_preset_mode", {"preset_mode": preset}))
            return calls
        return self._temperature(value, calls)

    def _temperature(self, value: str, calls: list[Action]) -> list[Action]:
        degrees = self.degrees(value)
        if degrees is None or not self.features & Feature.TARGET_TEMPERATURE:
            return []
        if (
            self.preset != "none"
            and not self.leaves_preset
            and (manual := self.native("none"))
        ):
            calls.append(("set_preset_mode", {"preset_mode": manual}))
        if calls or self.preset != "none" or not self.same(degrees):
            calls.append(("set_temperature", {"temperature": degrees}))
        return calls


class Versatile(Thermostat):
    """Distinguish a requested setting from frost and window protection."""

    leaves_preset = True

    def __init__(
        self, state: State, defaults: dict[str, float], learned: dict[str, float]
    ) -> None:
        """Ignore stale manual targets while a preset is selected."""
        super().__init__(state, defaults, learned)
        a = state.attributes
        requested = _mapping(a.get("requested_state"))
        if requested.get("preset") is not None:
            self.preset = str(requested["preset"]).casefold()
        if (
            self.preset == "none"
            and (t := number(requested.get("target_temperature"))) is not None
        ):
            self.temperature = t
        mode = requested.get("hvac_mode")
        if mode and (not self.modes or mode in self.modes):
            self.mode = mode
        specific = _mapping(a.get("specific_states"))
        timed = _mapping(
            a.get("timed_preset_manager") or specific.get("timed_preset_manager")
        )
        window = _mapping(a.get("window_manager") or specific.get("window_manager"))
        reason = str(specific.get("hvac_off_reason") or a.get("hvac_off_reason"))
        if specific.get("last_central_mode") == "Frost protection":
            self.problem = "central_mode"
        elif timed.get("is_active"):
            self.problem = "timed_preset"
            self.until = timed.get("end_time")
        elif window.get("window_state") == "on" or "window" in reason:
            self.problem = "window_open"
        elif "auto_start_stop" in reason:
            self.problem = "stopped"


def read(
    state: State | None, defaults: dict[str, float], learned: dict[str, float]
) -> Thermostat:
    """Select the adapter from the attributes published by the integration."""
    if state and state.attributes.keys() & {
        "requested_state",
        "specific_states",
        "window_manager",
        "timed_preset_manager",
        "hvac_off_reason",
    }:
        return Versatile(state, defaults, learned)
    return Thermostat(state, defaults, learned)
