"""Contributions, observations and ordered changes by enabled features."""

from collections.abc import Iterable, Iterator, Mapping
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import datetime
import logging
from typing import ClassVar, Literal

from custom_components.room_panels.const import DOMAIN
from homeassistant.core import HomeAssistant, State, valid_entity_id
from homeassistant.helpers import entity_registry as er

from .house import (
    AreaInfo,
    AreaSettings,
    House,
    PluginKey,
    ScheduleCondition,
    ScheduleKind,
)
from .schedule import Segment

_LOGGER = logging.getLogger(__name__)

type Metric = Literal[
    "lights_on", "openings_open", "occupied", "in_use", "temperature", "humidity"
]


@dataclass(frozen=True, slots=True)
class Summary:
    """One entity of an area device, with the delay in minutes of each source."""

    metric: Metric
    sources: Mapping[str, int]


@dataclass(frozen=True, slots=True)
class Target:
    """An area, or a group and the members whose values it includes."""

    id: str
    name: str
    members: tuple[str, ...] | None = None

    @property
    def areas(self) -> tuple[str, ...]:
        """Return the ids whose settings apply."""
        return (self.id, *(self.members or ()))


@dataclass(slots=True)
class Conditions:
    """Inputs for one evaluation and what could change the result."""

    hass: HomeAssistant
    now: datetime
    manual: set[str]
    occupied: Mapping[str, bool]
    controlled: frozenset[str] = frozenset()
    """What schedules move. A condition on it would never come to rest."""
    in_use: dict[str, bool] = field(default_factory=dict)
    entities: set[str] = field(default_factory=set)
    domains: set[str] = field(default_factory=set)
    boundaries: set[datetime] = field(default_factory=set)

    def at(self, now: datetime) -> Conditions:
        """Return the same inputs for another time."""
        return Conditions(self.hass, now, self.manual, self.occupied, self.controlled)

    def state(self, entity: str) -> State | None:
        """Watch a condition source without feeding schedule output back into it."""
        if not valid_entity_id(entity) or self.is_fed_back(entity):
            return None
        self.entities.add(entity)
        return self.hass.states.get(entity)

    def is_fed_back(self, entity: str) -> bool:
        """Return whether schedules change it themselves."""
        entry = er.async_get(self.hass).async_get(entity)
        return entity in self.controlled or bool(
            entry and entry.platform == DOMAIN and entry.unique_id.endswith("_in_use")
        )


class Plugin:
    """Hooks run in registration order. Modified settings are never stored.

    Schedule conditions can be contributed like device entities, and the segments
    from day_of can be modified in the same order as area settings.
    """

    key: ClassVar[PluginKey]

    def observe(self, house: House) -> None:
        """Observe a new house."""

    def modify(self, _area: AreaInfo, settings: AreaSettings) -> AreaSettings:
        """Apply defaults to settings on their way to the devices."""
        return settings

    def applies(
        self, _key: str, _condition: ScheduleCondition, _facts: Conditions
    ) -> bool:
        """Test one of this plugin's conditions."""
        return False

    def modify_segments(
        self,
        _area: str,
        _kind: ScheduleKind,
        segments: list[Segment],
        _usage: list[Segment],
    ) -> list[Segment]:
        """Adjust a day's schedule."""
        return segments

    def contribute(
        self, _target: Target, _settings: Mapping[str, AreaSettings]
    ) -> Summary | None:
        """Describe an entity for the device."""
        return None


class Plugins:
    """Run each hook independently, including when a feature fails."""

    def __init__(self, *plugins: Plugin) -> None:
        """Register built-in plugins in order."""
        self._plugins = plugins
        self._active: tuple[Plugin, ...] = ()

    def for_preview(self, house: House) -> Plugins:
        """Return new ones for an unsaved house, which leave these as they are."""
        plugins = Plugins(*(type(plugin)() for plugin in self._plugins))
        plugins.observe(house)
        return plugins

    @staticmethod
    @contextmanager
    def _guard(plugin: Plugin) -> Iterator[None]:
        try:
            yield
        except Exception:
            _LOGGER.exception("Better Areas plugin %s failed", plugin.key)

    def observe(self, house: House) -> None:
        """Select plugins and tell them what changed."""
        self._active = tuple(
            plugin for plugin in self._plugins if plugin.key in house["plugins"]
        )
        for plugin in self._active:
            with self._guard(plugin):
                plugin.observe(house)

    def modify(self, area: AreaInfo, settings: AreaSettings) -> AreaSettings:
        """Chain modifiers, keeping the previous value on failure."""
        for plugin in self._active:
            with self._guard(plugin):
                settings = plugin.modify(area, settings)
        return settings

    def applies(
        self, key: str, condition: ScheduleCondition, facts: Conditions
    ) -> bool:
        """Ask the plugins about an override."""
        for plugin in self._active:
            with self._guard(plugin):
                if plugin.applies(key, condition, facts):
                    return True
        return False

    def modify_segments(
        self,
        area: str,
        kind: ScheduleKind,
        segments: list[Segment],
        usage: list[Segment],
    ) -> list[Segment]:
        """Let plugins adjust the day's segments in order."""
        for plugin in self._active:
            with self._guard(plugin):
                segments = plugin.modify_segments(area, kind, segments, usage)
        return segments

    def contribute(
        self, target: Target, settings: Mapping[str, AreaSettings]
    ) -> Iterable[Summary]:
        """Collect every plugin's device contributions."""
        for plugin in self._active:
            summary = None
            with self._guard(plugin):
                summary = plugin.contribute(target, settings)
            if summary is not None:
                yield summary
