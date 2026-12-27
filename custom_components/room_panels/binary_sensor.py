"""Occupancy of areas and groups."""

from datetime import UTC, datetime

from homeassistant.components.binary_sensor import (
    BinarySensorDeviceClass,
    BinarySensorEntity,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.event import async_track_point_in_utc_time
from homeassistant.helpers.restore_state import RestoredExtraData, RestoreEntity
from homeassistant.util import dt as dt_util

from .areas.entity import AreaEntity, setup_entities
from .areas.manager import DATA_AREAS
from .areas.plugins.openings import open_names
from .areas.plugins.presence import Activity, activity_sources


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Publish occupied areas and groups."""
    setup_entities(
        hass,
        entry,
        async_add_entities,
        "binary_sensor",
        lambda target, summary: (
            WindowOpen if summary.metric == "window_open" else Occupied
        )(target, summary),
    )


class WindowOpen(AreaEntity, BinarySensorEntity):
    """Report each open window or door once."""

    _attr_device_class = BinarySensorDeviceClass.WINDOW

    def refresh(self) -> None:
        """Leave the state unknown without any working contacts."""
        names = open_names(self.hass, self.summary)
        self._attr_is_on = None if names is None else bool(names)
        self._attr_extra_state_attributes = {"openings": names or []}


class Occupied(AreaEntity, BinarySensorEntity, RestoreEntity):
    """Hold occupancy until the last source's delay expires."""

    _attr_device_class = BinarySensorDeviceClass.OCCUPANCY
    _cancel: CALLBACK_TYPE | None = None

    async def async_added_to_hass(self) -> None:
        """Restore activity before checking the live sources."""
        previous = await self.async_get_last_extra_data()
        self._activity = Activity(previous.as_dict() if previous else {})
        self.async_on_remove(self._cancel_timer)
        await super().async_added_to_hass()

        self.async_on_remove(
            lambda: self.hass.data[DATA_AREAS].schedules.occupied(
                self.area_key, value=None, baseline=True
            )
        )

    def _track(self) -> None:
        self._initial = True
        super()._track()
        self._initial = False

    @property
    def extra_restore_state_data(self) -> RestoredExtraData:
        """Save absolute times so that time offline counts."""
        return RestoredExtraData(self._activity.snapshot(dt_util.utcnow()))

    def _cancel_timer(self) -> None:
        if self._cancel:
            self._cancel()
            self._cancel = None

    def refresh(self) -> None:
        """Start or cancel delayed clearing."""
        self._cancel_timer()
        sources, active = activity_sources(self.hass, self.summary)
        expires = self._activity.update(dt_util.utcnow(), sources, active)
        self._attr_is_on = bool(active or expires)
        self.hass.data[DATA_AREAS].schedules.occupied(
            self.area_key, value=self._attr_is_on, baseline=self._initial
        )
        if expires:
            self._cancel = async_track_point_in_utc_time(
                self.hass, self._expired, datetime.fromtimestamp(expires, UTC)
            )

    @callback
    def _expired(self, _now: datetime) -> None:
        self._cancel = None
        self.refresh()
        self.async_write_ha_state()
