"""Keep area devices and their entities in step with the house."""

from collections.abc import Callable

from custom_components.room_panels.const import DOMAIN
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import (
    CALLBACK_TYPE,
    Event,
    EventStateChangedData,
    HomeAssistant,
    callback,
)
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.entity import Entity
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.event import async_track_state_change_event
from homeassistant.util import slugify

from .manager import DATA_AREAS
from .plugins.base import Summary, Target


def _identifier(target: Target) -> tuple[str, str]:
    return DOMAIN, f"area_{target.id}"


def _unique_id(target: Target, summary: Summary) -> str:
    return f"area_{target.id}_{summary.metric}"


def domain_of(summary: Summary) -> str:
    """Return the platform of a summary."""
    if summary.metric == "heating_schedule":
        return "switch"
    return (
        "binary_sensor" if summary.metric in ("occupied", "window_open") else "sensor"
    )


def setup_devices(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Remove obsolete devices and follow name changes."""
    manager = hass.data[DATA_AREAS]
    registry = dr.async_get(hass)

    @callback
    def sync() -> None:
        desired = {_identifier(target): target for target in manager.devices}
        for identifier, target in desired.items():
            if not registry.async_get_device_by_identifier(identifier, entry.entry_id):
                registry.async_get_or_create(
                    config_entry_id=entry.entry_id,
                    identifiers={identifier},
                    name=target.name,
                    entry_type=dr.DeviceEntryType.SERVICE,
                    suggested_area=target.name if target.members is None else None,
                )
        for device in dr.async_entries_for_config_entry(registry, entry.entry_id):
            for identifier in device.identifiers:
                if identifier[0] != DOMAIN or not identifier[1].startswith("area_"):
                    continue
                if (wanted := desired.get(identifier)) is None:
                    registry.async_remove_device(device.id)
                elif device.name != wanted.name:
                    registry.async_update_device(device.id, name=wanted.name)
                break

    entry.async_on_unload(manager.listen(sync))
    sync()


def setup_entities(
    hass: HomeAssistant,
    entry: ConfigEntry,
    add: AddConfigEntryEntitiesCallback,
    domain: str,
    factory: Callable[[Target, Summary], AreaEntity],
) -> None:
    """Reconcile a platform, including stale entries from a previous run."""
    manager = hass.data[DATA_AREAS]
    registry = er.async_get(hass)
    current: dict[str, AreaEntity] = {}

    @callback
    def sync() -> None:
        wanted = {
            _unique_id(target, summary): (target, summary)
            for target, summaries in manager.devices.items()
            for summary in summaries
            if domain_of(summary) == domain
        }
        for item in er.async_entries_for_config_entry(registry, entry.entry_id):
            if (
                item.platform == DOMAIN
                and item.domain == domain
                and item.unique_id.startswith("area_")
                and item.unique_id not in wanted
            ):
                registry.async_remove(item.entity_id)
        for key in current.keys() - wanted.keys():
            del current[key]
        new = []
        for key, (target, summary) in wanted.items():
            if key in current:
                current[key].configure(summary)
            else:
                current[key] = factory(target, summary)
                new.append(current[key])
        if new:
            add(new)

    entry.async_on_unload(manager.listen(sync))
    sync()


class AreaEntity(Entity):
    """A summary that listens only to its current sources."""

    _attr_has_entity_name = True
    _attr_should_poll = False

    def __init__(self, target: Target, summary: Summary) -> None:
        """Attach to the service device for this area or group."""
        self.area_key = target.id
        self.summary = summary
        self._attr_unique_id = _unique_id(target, summary)
        # Home Assistant would put the name of the area in front of that of the device,
        # which is the same.
        object_id = slugify(f"{target.name} {summary.metric}")
        self.entity_id = f"{domain_of(summary)}.{object_id}"
        self._attr_translation_key = summary.metric
        self._attr_device_info = dr.DeviceInfo(
            identifiers={_identifier(target)},
            name=target.name,
            entry_type=dr.DeviceEntryType.SERVICE,
            suggested_area=target.name if target.members is None else None,
        )
        self._unsubscribe: CALLBACK_TYPE | None = None

    async def async_added_to_hass(self) -> None:
        """Start tracking once Home Assistant has added the entity."""
        await super().async_added_to_hass()
        self._track()
        self.async_on_remove(self._stop)

    def configure(self, summary: Summary) -> None:
        """Rebind in place, keeping the entity identity and its history."""
        if summary != self.summary:
            self.summary = summary
            if self._unsubscribe:
                self._stop()
                self._track()
                self.async_write_ha_state()

    def _stop(self) -> None:
        if self._unsubscribe:
            self._unsubscribe()
            self._unsubscribe = None

    def _track(self) -> None:
        self._unsubscribe = async_track_state_change_event(
            self.hass, self.summary.sources, self._changed
        )
        self.refresh()

    @callback
    def _changed(self, _event: Event[EventStateChangedData]) -> None:
        previous = self.state, self.extra_state_attributes
        self.refresh()
        if previous != (self.state, self.extra_state_attributes):
            self.async_write_ha_state()

    def refresh(self) -> None:
        """Compute the new value."""
        raise NotImplementedError
