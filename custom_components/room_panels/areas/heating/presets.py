"""Keeps the temperatures of presets the same here and in Versatile Thermostat.

It has a number entity for each preset, of the thermostat itself or of its central
configuration. That number is the only one: we read it, and write it when somebody
changes it here. While an override wants another temperature, the number is changed and
put back afterwards.
"""

import asyncio
from collections.abc import Awaitable, Callable, Iterable, Iterator, Sequence
import logging
from typing import Final, TypedDict

from custom_components.room_panels.areas.house.model import (
    House,
    PresetTemperatures,
    ScheduleLayer,
)
from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er

from .thermostat import number

_LOGGER = logging.getLogger(__name__)

PLATFORM: Final = "versatile_thermostat"
PRESETS: Final = ("frost", "eco", "comfort", "boost")
_SAME: Final = 0.01

type Temperatures = dict[str, float]


class Borrowed(TypedDict):
    """A number that an override has changed."""

    usual: float
    written: float


def changes(
    layers: Iterable[ScheduleLayer], targets: Sequence[str | None]
) -> Temperatures:
    """Return what overrides change, the upper ones first.

    `targets` begins with the most specific one, such as an area, its groups, and
    nothing for all areas.
    """
    result: Temperatures = {}
    for layer in layers:
        found = {row["target"]: row["temperatures"] for row in layer.get("presets", [])}
        for target in targets:
            result = {**found.get(target, {}), **result}
    return result


def _climates(house: House) -> Iterator[tuple[str, str]]:
    for area, settings in house["areas"].items():
        if climate := settings.get("heating", {}).get("climate"):
            yield area, climate


class Presets:
    """The numbers of all thermostats, and what overrides have done to them."""

    def __init__(
        self,
        hass: HomeAssistant,
        changed: Callable[[], None],
        saved: Callable[[], Awaitable[None]],
    ) -> None:
        """Begin without anything borrowed."""
        self._hass = hass
        self._changed = changed
        self._saved = saved
        self._calls: dict[str, asyncio.Task[None]] = {}
        self.borrowed: dict[str, Borrowed] = {}
        self.changes: dict[str | None, Temperatures] = {}
        """By area, and for the whole house."""

    def central(self) -> dict[str, str]:
        """Return the numbers of the central configuration by preset."""
        registry = er.async_get(self._hass)
        found = {
            preset: registry.async_get_entity_id(
                "number", PLATFORM, f"central_configuration_preset_{preset}_temp"
            )
            for preset in PRESETS
        }
        return {preset: entity for preset, entity in found.items() if entity}

    def own(self, climate: str) -> dict[str, str] | None:
        """Return the numbers of a thermostat, or nothing if it is another kind."""
        registry = er.async_get(self._hass)
        entry = registry.async_get(climate)
        if not entry or entry.platform != PLATFORM:
            return None
        if not entry.device_id:
            return {}
        return {
            preset: other.entity_id
            for other in er.async_entries_for_device(registry, entry.device_id)
            if other.domain == "number" and other.platform == PLATFORM
            for preset in PRESETS
            if other.unique_id.endswith(f"_preset_{preset}_temp")
        }

    def _read(self, numbers: dict[str, str], *, usual: bool) -> Temperatures:
        result = {}
        for preset, entity in numbers.items():
            state = self._hass.states.get(entity)
            value = number(state.state) if state else None
            if usual and (borrowed := self.borrowed.get(entity)):
                value = borrowed["usual"]
            if value is not None:
                result[preset] = value
        return result

    def shared(self, house: House, *, usual: bool = False) -> Temperatures:
        """Return what applies to the whole house, first of all the central numbers."""
        result = {**house["presets"], **self._read(self.central(), usual=usual)}
        return result if usual else {**result, **self.changes.get(None, {})}

    def defaults(self, house: House, area: str) -> Temperatures:
        """Return what presets mean to a thermostat that does not have them."""
        own = house["areas"].get(area, {}).get("heating", {}).get("presets", {})
        temperatures = {**self.shared(house), **own, **self.changes.get(area, {})}
        return {preset.casefold(): value for preset, value in temperatures.items()}

    def export(self, house: House) -> list[PresetTemperatures]:
        """Describe the temperatures for the page."""
        shared: PresetTemperatures = {
            "area": None,
            "source": "central" if self.central() else "house",
            "usual": self.shared(house, usual=True),
            "now": self.shared(house),
        }
        return [shared] + [
            self._describe(house, area, climate, shared)
            for area, climate in _climates(house)
        ]

    def _describe(
        self, house: House, area: str, climate: str, shared: PresetTemperatures
    ) -> PresetTemperatures:
        numbers = self.own(climate)
        if numbers:
            return {
                "area": area,
                "source": "versatile",
                "usual": self._read(numbers, usual=True),
                "now": self._read(numbers, usual=False),
            }
        if numbers is not None:
            return {**shared, "area": area, "source": "central"}
        own = house["areas"][area].get("heating", {}).get("presets", {})
        return {
            "area": area,
            "source": "area" if own else "house",
            "usual": {**shared["usual"], **own},
            "now": self.defaults(house, area),
        }

    def entities(self, house: House) -> set[str]:
        """Return the numbers whose changes matter."""
        climates = (
            s.get("heating", {}).get("climate") for s in house["areas"].values()
        )
        own = (self.own(climate) or {} for climate in climates if climate)
        return {e for numbers in (self.central(), *own) for e in numbers.values()}

    def apply(
        self, house: House, layers: list[ScheduleLayer], paused: set[str]
    ) -> set[str]:
        """Bring the numbers in line. Return areas whose temperatures have changed."""
        before = self.changes
        self.changes = {None: changes(layers, [None])}
        wanted: Temperatures = {
            entity: self.changes[None][preset]
            for preset, entity in self.central().items()
            if preset in self.changes[None]
        }
        untouched = set()
        for area, climate in _climates(house):
            groups = [g["id"] for g in house["groups"] if area in g["areas"]]
            self.changes[area] = changes(layers, [area, *groups, None])
            for preset, entity in (self.own(climate) or {}).items():
                if area in paused:
                    untouched.add(entity)
                elif preset in self.changes[area]:
                    wanted[entity] = self.changes[area][preset]
        for entity in {*wanted, *self.borrowed} - untouched - self._calls.keys():
            self._adjust(entity, wanted.get(entity))
        return {
            area
            for area, now in self.changes.items()
            if area is not None and now != before.get(area, {})
        }

    def _adjust(self, entity: str, wanted: float | None) -> None:
        state = self._hass.states.get(entity)
        if (value := number(state.state) if state else None) is None:
            return
        borrowed = self.borrowed.get(entity)
        if wanted is None:
            if not borrowed:
                return
            # Whoever has changed it since then wants to keep that.
            if abs(value - borrowed["written"]) < _SAME:
                self._write(entity, borrowed["usual"])
            del self.borrowed[entity]
        elif not borrowed or abs(borrowed["written"] - wanted) >= _SAME:
            usual = borrowed["usual"] if borrowed else value
            self.borrowed[entity] = {"usual": usual, "written": wanted}
            self._write(entity, wanted)

    def change(self, house: House, area: str | None, preset: str, value: float) -> bool:
        """Set the usual temperature, which waits while an override has another one."""
        climate = house["areas"].get(area or "", {}).get("heating", {}).get("climate")
        numbers = (climate and self.own(climate)) if area else self.central()
        if not numbers or not (entity := numbers.get(preset)):
            return False
        if borrowed := self.borrowed.get(entity):
            borrowed["usual"] = value
            self._changed()
        else:
            self._write(entity, value)
        return True

    def _write(self, entity: str, value: float) -> None:
        async def call() -> None:
            # What it was before must survive a power cut.
            await self._saved()
            try:
                await self._hass.services.async_call(
                    "number",
                    "set_value",
                    {"entity_id": entity, "value": value},
                    blocking=True,
                )
            except Exception:
                _LOGGER.exception("Failed to set the preset temperature %s", entity)

        def done(_: asyncio.Task[None]) -> None:
            self._calls.pop(entity, None)
            # Something else may be wanted by now.
            self._changed()

        task = self._hass.async_create_task(call())
        self._calls[entity] = task
        task.add_done_callback(done)
