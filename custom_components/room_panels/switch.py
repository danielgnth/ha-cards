"""Manual overrides on the schedules device."""

from typing import Any

from homeassistant.components.switch import SwitchEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .areas.entity import AreaEntity, setup_entities
from .areas.manager import DATA_AREAS
from .areas.schedules.runner import Runner
from .const import DOMAIN

_DEVICE = (DOMAIN, "schedules")


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Follow additions, removals and renames of manual layers."""
    setup_entities(hass, entry, async_add_entities, "switch", HeatingSchedule)
    manager = hass.data[DATA_AREAS]
    runner = manager.schedules
    registry = er.async_get(hass)
    devices = dr.async_get(hass)
    current: dict[str, Manual] = {}

    @callback
    def sync() -> None:
        wanted = (
            {f"schedule_{layer['id']}": layer for layer in runner.switches()}
            if runner.enabled
            else {}
        )
        for item in er.async_entries_for_config_entry(registry, entry.entry_id):
            if (
                item.platform == DOMAIN
                and item.domain == "switch"
                and item.unique_id.startswith("schedule_")
                and item.unique_id not in wanted
            ):
                registry.async_remove(item.entity_id)
        for key in current.keys() - wanted.keys():
            del current[key]
        new = []
        for key, layer in wanted.items():
            if key in current:
                current[key].rename(layer["name"])
            else:
                current[key] = Manual(runner, key, layer["id"], layer["name"])
                new.append(current[key])
        if new:
            async_add_entities(new)
        if not wanted and (
            device := devices.async_get_device_by_identifier(_DEVICE, entry.entry_id)
        ):
            devices.async_remove_device(device.id)

    entry.async_on_unload(manager.listen(sync))
    sync()


class Manual(SwitchEntity):
    """A manual condition persisted by the runner."""

    _attr_has_entity_name = True
    _attr_should_poll = False
    _attr_translation_key = "schedule"
    _attr_device_info = dr.DeviceInfo(
        identifiers={_DEVICE},
        translation_key="schedules",
        entry_type=dr.DeviceEntryType.SERVICE,
    )

    def __init__(self, runner: Runner, key: str, layer: str, name: str) -> None:
        """Bind to the stable layer id."""
        self._runner = runner
        self._layer = layer
        self._attr_unique_id = key
        self._attr_name = name
        self._attr_is_on = layer in runner.manual

    def rename(self, name: str) -> None:
        """Keep the original name current without replacing a user's name."""
        if self._attr_name != name:
            self._attr_name = name
            if self.hass:
                er.async_get(self.hass).async_update_entity(
                    self.entity_id, original_name=name
                )
                self.async_write_ha_state()

    async def async_added_to_hass(self) -> None:
        """Follow changes from the schedules page and elsewhere."""
        self.async_on_remove(self._runner.observe(self._refresh))
        self._refresh()

    @callback
    def _refresh(self) -> None:
        enabled = self._layer in self._runner.manual
        if enabled != self._attr_is_on:
            self._attr_is_on = enabled
            self.async_write_ha_state()

    async def async_turn_on(self, **_kwargs: Any) -> None:
        """Apply this override."""
        self._set(enabled=True)

    async def async_turn_off(self, **_kwargs: Any) -> None:
        """Release this override."""
        self._set(enabled=False)

    def _set(self, *, enabled: bool) -> None:
        self._runner.set_manual(self._layer, enabled=enabled)
        self._refresh()


class HeatingSchedule(AreaEntity, SwitchEntity):
    """Follow the heating schedule while on."""

    def _track(self) -> None:
        self._runner = self.hass.data[DATA_AREAS].schedules
        self._unsubscribe = self._runner.observe(self.refresh)
        self.refresh()

    def refresh(self) -> None:
        """Reflect changes from dialogs and actions."""
        enabled = self.area_key not in self._runner.heating.paused
        if enabled != self._attr_is_on:
            self._attr_is_on = enabled
            self.async_write_ha_state()

    async def async_turn_on(self, **_kwargs: Any) -> None:
        """Apply what currently holds."""
        self._runner.pause(self.area_key, paused=False)

    async def async_turn_off(self, **_kwargs: Any) -> None:
        """Leave the thermostat alone."""
        self._runner.pause(self.area_key, paused=True)
