"""Counts for area devices and mean readings for groups."""

import math
from statistics import fmean
from typing import Any

from homeassistant.components.sensor import (
    SensorDeviceClass,
    SensorEntity,
    SensorStateClass,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import ATTR_UNIT_OF_MEASUREMENT, PERCENTAGE, STATE_ON
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.util.unit_conversion import TemperatureConverter

from .areas.entity import AreaEntity, setup_entities
from .areas.house.model import ScheduleKind
from .areas.manager import DATA_AREAS
from .areas.plugins.base import Summary, Target
from .areas.plugins.openings import open_names


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Publish area and group sensors."""

    def create(target: Target, summary: Summary) -> AreaEntity:
        if summary.metric.endswith(("_now", "_next")):
            return ScheduleSensor(target, summary)
        return AreaSensor(target, summary)

    setup_entities(hass, entry, async_add_entities, "sensor", create)


class ScheduleSensor(AreaEntity, SensorEntity):
    """Follow the runner even when only tomorrow's override changed."""

    def __init__(self, target: Target, summary: Summary) -> None:
        """Separate the next timestamp from the current text value."""
        super().__init__(target, summary)
        self._kind: ScheduleKind = (
            "heating" if summary.metric.startswith("heating") else "shutters"
        )
        if summary.metric.endswith("_next"):
            self._attr_device_class = SensorDeviceClass.TIMESTAMP

    def _track(self) -> None:
        self._runner = self.hass.data[DATA_AREAS].schedules
        self.refresh()
        self._unsubscribe = self._runner.observe(self._update)

    def _update(self) -> None:
        previous = self._attr_native_value, self._attr_extra_state_attributes
        self.refresh()
        if previous != (self._attr_native_value, self._attr_extra_state_attributes):
            self.async_write_ha_state()

    def refresh(self) -> None:
        """Use exactly the effective value shown by Better Areas."""
        runner = self._runner
        if self.device_class == SensorDeviceClass.TIMESTAMP:
            self._attr_native_value, value = runner.following(self.area_key, self._kind)
            self._attr_extra_state_attributes = {"value": value}
            return
        now = next(
            (
                item
                for item in runner.state["now"]
                if item["area"] == self.area_key and item["kind"] == self._kind
            ),
            None,
        )
        self._attr_native_value = now["value"] if now else None
        attributes: dict[str, Any] = {}
        if now:
            attributes = {
                "schedule": runner.layer_name(now["layer"]),
                "reason": now["reason"],
                "until": now["until"],
            }
            if self._kind == "heating":
                attributes["temperature"] = now["temperature"]
        self._attr_extra_state_attributes = attributes


class AreaSensor(AreaEntity, SensorEntity):
    """Number of active sources, or mean of the available readings."""

    _attr_state_class = SensorStateClass.MEASUREMENT

    def __init__(self, target: Target, summary: Summary) -> None:
        """Use the units of the installation for group readings."""
        super().__init__(target, summary)
        if summary.metric == "humidity":
            self._attr_device_class = SensorDeviceClass.HUMIDITY
            self._attr_native_unit_of_measurement = PERCENTAGE
        elif summary.metric == "temperature":
            self._attr_device_class = SensorDeviceClass.TEMPERATURE

    def refresh(self) -> None:
        """Count active contacts or lamps, or average valid measurements."""
        if self.summary.metric == "openings_open":
            self._attr_native_value = len(open_names(self.hass, self.summary) or [])
            return
        states = [
            state
            for entity in self.summary.sources
            if (state := self.hass.states.get(entity))
        ]
        if not self.device_class:
            self._attr_native_value = sum(state.state == STATE_ON for state in states)
            return
        readings = []
        unit = self.hass.config.units.temperature_unit
        if self.device_class == SensorDeviceClass.TEMPERATURE:
            self._attr_native_unit_of_measurement = unit
        for state in states:
            try:
                value = float(state.state)
                if self.device_class == SensorDeviceClass.TEMPERATURE:
                    source = state.attributes.get(ATTR_UNIT_OF_MEASUREMENT, unit)
                    value = TemperatureConverter.convert(value, source, unit)
            except ValueError, HomeAssistantError:
                continue
            if math.isfinite(value):
                readings.append(value)
        self._attr_native_value = fmean(readings) if readings else None
