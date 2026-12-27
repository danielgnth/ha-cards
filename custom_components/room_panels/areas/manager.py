"""Combine the stored house with Home Assistant's registries."""

from collections.abc import Callable, Iterable
from dataclasses import replace
import json
from typing import Any, Final
from zlib import crc32

import probatio

from custom_components.room_panels.const import DOMAIN
from homeassistant.core import CALLBACK_TYPE, Event, HomeAssistant, callback
from homeassistant.helpers import (
    area_registry as ar,
    device_registry as dr,
    entity_registry as er,
    floor_registry as fr,
)
from homeassistant.util.hass_dict import HassKey

from .airing.runner import Airing
from .house.draft import async_draft_house
from .house.model import AreaInfo, AreaSettings, House, HouseSnapshot
from .house.references import hints, renamed
from .house.store import HouseStore, checked_house
from .house.suggestions import async_suggest_area
from .map_import.surroundings import SurroundingsStore, checked_surroundings
from .plugins.base import Plugins, Summary, Target
from .plugins.heating import HeatingSchedule
from .plugins.lights import Lights
from .plugins.openings import Openings, paired_contacts
from .plugins.presence import Presence, with_trackers
from .plugins.schedules import Schedules
from .schedules.runner import Runner, scheduled

UNCHANGED: Final = object()


class ConflictError(Exception):
    """The house was edited since this client loaded it."""


def _info(area: ar.AreaEntry) -> AreaInfo:
    return {
        "id": area.id,
        "name": area.name,
        "icon": area.icon,
        "floor": area.floor_id,
        "temperature": area.temperature_entity_id,
        "humidity": area.humidity_entity_id,
        "occupancy": getattr(area, "occupancy_entity_id", None),
    }


def _means(target: Target, areas: dict[str, AreaInfo]) -> Iterable[Summary]:
    if not target.members:
        return
    for metric in ("temperature", "humidity"):
        yield Summary(
            metric,
            {
                entity: 0
                for member in target.members
                if (entity := areas[member][metric])
            },
        )


def _managed_devices(
    house: House, targets: list[Target]
) -> dict[Target, list[Summary]]:
    """Keep devices for configured rooms even without a live source."""
    devices: dict[Target, list[Summary]] = {}
    managed = set(house["areas"]) | {op["area"] for op in house["openings"]}
    managed.update(
        room["area"]
        for plan in house["plans"]
        for room in plan["rooms"]
        if room.get("area")
    )
    plans = scheduled(house)
    for target in targets:
        if target.id in managed or target.members is not None:
            devices[target] = []
        if (target.id, "heating") in plans:
            devices.setdefault(target, []).extend(
                (Summary("heating_now", {}), Summary("heating_next", {}))
            )
        if (target.id, "shutters") in plans:
            devices.setdefault(target, []).extend(
                (Summary("shutters_now", {}), Summary("shutters_next", {}))
            )
    return devices


class AreaManager:
    """One house for the lifetime of Home Assistant, across entry reloads."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Prepare storage and built-in features."""
        self._hass = hass
        self._store = HouseStore(hass)
        self.surroundings = SurroundingsStore(hass)
        self._plugins = Plugins(
            HeatingSchedule(), Lights(), Openings(), Presence(), Schedules()
        )
        self.schedules = Runner(hass, self._plugins, self._refresh_soon)
        self.airing = Airing(hass, self.schedules.commands)
        self._listeners: set[Callable[[], None]] = set()
        self._pending = False
        self._snapshot: HouseSnapshot | None = None
        self.devices: dict[Target, list[Summary]] = {}
        self.paired: dict[str, str] = {}

    async def async_load(self) -> None:
        """Load the house and follow registry changes."""
        await self._store.async_load()
        await self.surroundings.async_load()
        await self.schedules.async_load()
        await self.airing.async_load()
        self._plugins.observe(self._store.house)
        self._refresh()
        bus = self._hass.bus
        bus.async_listen(ar.EVENT_AREA_REGISTRY_UPDATED, self._registry_changed)
        bus.async_listen(fr.EVENT_FLOOR_REGISTRY_UPDATED, self._registry_changed)
        bus.async_listen(dr.EVENT_DEVICE_REGISTRY_UPDATED, self._registry_changed)
        bus.async_listen(er.EVENT_ENTITY_REGISTRY_UPDATED, self._entity_changed)

    @property
    def revision(self) -> int:
        """Return a number that belongs to the house and what is around it."""
        house = json.dumps(self._store.house, sort_keys=True)
        return crc32(house.encode(), self.surroundings.revision)

    def listen(self, listener: CALLBACK_TYPE) -> CALLBACK_TYPE:
        """Listen until unsubscribed."""
        self._listeners.add(listener)
        return lambda: self._listeners.discard(listener)

    def snapshot(self) -> HouseSnapshot:
        """Return the house with current registry data."""
        house = self._store.house
        areas = [_info(area) for area in ar.async_get(self._hass).async_list_areas()]
        return {
            "house": house,
            "revision": self.revision,
            "surroundings": self.surroundings.revision,
            "has_occupancy": hasattr(ar.AreaEntry, "occupancy_entity_id"),
            "areas": areas,
            "floors": [
                {"id": floor.floor_id, "name": floor.name, "level": floor.level}
                for floor in fr.async_get(self._hass).async_list_floors()
            ],
            "hints": hints(self._hass, house, {area["id"] for area in areas})
            + self.schedules.hints,
        }

    def suggest(self, area: str) -> AreaSettings:
        """Return guesses for enabled features."""
        settings = async_suggest_area(self._hass, area)
        enabled = self._store.house["plugins"]
        if "lights" not in enabled:
            settings.pop("lights", None)
        if "presence" not in enabled:
            settings.pop("presence", None)
        if "heating" not in enabled:
            settings.pop("heating", None)
        return settings

    def draft(self) -> House:
        """Return a first house to start from. It is not stored."""
        return async_draft_house(self._hass)

    def save(
        self, data: object, revision: int, around: object = UNCHANGED
    ) -> tuple[int, int]:
        """Check and replace the house, and what is around it, or neither of them.

        Returns the new revisions of both.
        """
        if isinstance(revision, bool):
            msg = "Expected a numeric revision"
            raise probatio.Invalid(msg)
        if revision != self.revision:
            raise ConflictError
        house = checked_house(data)
        registry = ar.async_get(self._hass)
        if any(registry.async_get_area(group["id"]) for group in house["groups"]):
            msg = "Group id already used by an area"
            raise probatio.Invalid(msg)
        if around is not UNCHANGED:
            checked = None if around is None else checked_surroundings(around)
            self.surroundings.save(checked)
        self._replace(house)
        return self.revision, self.surroundings.revision

    def _replace(self, house: House) -> None:
        self._store.save(house)
        self._plugins.observe(house)
        self._refresh()

    @callback
    def _entity_changed(self, event: Event[er.EventEntityRegistryUpdatedData]) -> None:
        data = event.data
        if data["action"] == "update" and (old := data.get("old_entity_id")):
            updated = renamed(self._store.house, old, data["entity_id"])
            if updated != self._store.house:
                self._replace(updated)
                return
        self._registry_changed(event)

    @callback
    def _registry_changed(self, _event: Event[Any]) -> None:
        self._refresh_soon()

    @callback
    def _refresh_soon(self) -> None:
        if not self._pending:
            self._pending = True
            self._hass.loop.call_soon(self._refresh)

    @callback
    def _refresh(self) -> None:
        self._pending = False
        snapshot = self.snapshot()
        devices = self._devices(snapshot)
        if devices == self.devices and snapshot == self._snapshot:
            return
        changed = (
            not self._snapshot
            or devices != self.devices
            or snapshot["revision"] != self._snapshot["revision"]
            or snapshot["areas"] != self._snapshot["areas"]
        )
        self.devices = devices
        self._snapshot = snapshot
        if changed:
            house = snapshot["house"]
            self.paired = paired_contacts(house)
            self.airing.configure(house)
            self.schedules.configure(house, [area["id"] for area in snapshot["areas"]])
        for listener in tuple(self._listeners):
            listener()

    def _devices(self, snapshot: HouseSnapshot) -> dict[Target, list[Summary]]:
        house = snapshot["house"]
        areas = {area["id"]: area for area in snapshot["areas"]}
        settings = house["areas"].copy()
        targets = []
        for key, info in areas.items():
            settings[key] = self._plugins.modify(info, settings.get(key, {}))
            targets.append(Target(key, info["name"]))
        targets.extend(
            Target(
                group["id"],
                group["name"],
                tuple(key for key in group["areas"] if key in areas),
            )
            for group in house["groups"]
            if group["id"] not in areas
        )

        registry = er.async_get(self._hass)
        deleted = {
            entry.entity_id
            for entry in registry.deleted_entities.values()
            if entry.platform == DOMAIN
        }

        def external(entity: str) -> bool:
            if entry := registry.async_get(entity):
                return entry.platform != DOMAIN
            return entity not in deleted

        devices = _managed_devices(house, targets)
        for target in targets:
            for contribution in (
                *self._plugins.contribute(target, settings),
                *_means(target, areas),
            ):
                summary = contribution
                if summary.metric == "occupied":
                    summary = with_trackers(self._hass, house, target, summary)
                sources = {
                    entity: delay
                    for entity, delay in summary.sources.items()
                    if external(entity)
                }
                if sources or summary.metric == "heating_schedule":
                    devices.setdefault(target, []).append(
                        replace(summary, sources=sources)
                    )
        return devices


DATA_AREAS: HassKey[AreaManager] = HassKey(f"{DOMAIN}.areas")
