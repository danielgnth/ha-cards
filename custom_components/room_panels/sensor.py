"""Counts for area devices and mean readings for groups."""

import math
from statistics import fmean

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
from .areas.plugins.base import Summary, Target


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Publish area and group sensors."""
    setup_entities(hass, entry, async_add_entities, "sensor", AreaSensor)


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
