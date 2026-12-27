"""Public values on the Home Assistant device of an area."""

from datetime import datetime
from unittest.mock import patch

from custom_components.room_panels.areas.house.references import renamed
from custom_components.room_panels.areas.house.store import checked_house, empty_house
from custom_components.room_panels.const import DOMAIN
from custom_components.room_panels.rooms.status import async_house_status
from custom_components.room_panels.sensor import ScheduleSensor
from homeassistant.helpers import device_registry as dr, entity_registry as er

from .test_airing import LEFT, RIGHT, airing_house
from .test_areas import advance, group
from .test_heating import plain
from .test_runner import CLIMATE, setup_house
from .test_schedule import part, row


async def test_settings_alone_keep_the_device(hass, manager, loaded):
    house = empty_house()
    house["areas"]["office"] = {"heating": {"presets": {"eco": 16}}}
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    devices = dr.async_entries_for_config_entry(dr.async_get(hass), loaded.entry_id)
    [device] = devices
    assert device.identifiers == {(DOMAIN, "area_office")}
    assert not er.async_entries_for_device(er.async_get(hass), device.id)


async def test_contacts_and_groups(hass, manager):
    house = airing_house()
    house["groups"] = [group(areas=["office"])]
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert any(hint["subject"] == RIGHT for hint in manager.snapshot()["hints"])
    assert hass.states.is_state("binary_sensor.office_window_open", "unknown")
    for entity in (LEFT, RIGHT):
        hass.states.async_set(entity, "on", {"device_class": "window"})
    await hass.async_block_till_done()
    for area in ("office", "suite"):
        sensor = hass.states.get(f"binary_sensor.{area}_window_open")
        assert sensor.state == "on"
        assert sensor.attributes["openings"] == ["Desk"]
        assert sensor.attributes["device_class"] == "window"
        assert hass.states.is_state(f"sensor.{area}_openings_open", "1")
    request = {"checks": ["openings"], "ignored": [], "battery_below": 20}
    assert len(async_house_status(hass, request, lambda _: True)["openings"]) == 1
    [only] = async_house_status(hass, request, lambda e: e != LEFT)["openings"]
    assert only["entity"] == RIGHT
    hass.states.async_set(LEFT, "off")
    await hass.async_block_till_done()
    assert hass.states.is_state("binary_sensor.office_window_open", "on")
    hass.states.async_set(RIGHT, "unavailable")
    await hass.async_block_till_done()
    assert hass.states.is_state("binary_sensor.office_window_open", "off")
    hass.states.async_set(LEFT, "unknown")
    await hass.async_block_till_done()
    assert hass.states.is_state("binary_sensor.office_window_open", "unknown")


def test_second_contact_follows_renames_and_sash_count():
    house = renamed(airing_house(), RIGHT, "binary_sensor.other")
    assert house["openings"][0]["second_contact"] == "binary_sensor.other"
    house["openings"][0]["is_double"] = False
    assert "second_contact" not in checked_house(house)["openings"][0]


async def test_schedule_sensors(hass, manager, freezer):
    plain(hass)
    house = setup_house()
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    current = hass.states.get("sensor.office_heating_now")
    assert current.state == "eco"
    assert current.attributes["temperature"] == 17
    assert current.attributes["schedule"] == "Normal"
    assert current.attributes["reason"] == "schedule"
    assert current.attributes["until"] == "2026-12-25T12:00:00+00:00"
    assert hass.states.is_state("switch.office_heating_schedule", "on")
    for kind, value in (("heating", "comfort"), ("shutters", "80")):
        change = hass.states.get(f"sensor.office_{kind}_next")
        assert datetime.fromisoformat(change.state).hour == 12
        assert change.attributes["device_class"] == "timestamp"
        assert change.attributes["value"] == value
    with patch.object(ScheduleSensor, "async_write_ha_state") as write:
        manager.schedules.configure(house, ["office"])
        write.assert_not_called()
    manager.schedules.hold(CLIMATE, {"value": "21", "minutes": 10})
    current = hass.states.get("sensor.office_heating_now")
    assert current.state == "21"
    assert current.attributes["reason"] == "by_hand"
    change = hass.states.get("sensor.office_heating_next")
    assert datetime.fromisoformat(change.state).minute == 9
    assert change.attributes["value"] == "comfort"
    manager.schedules.pause("office", paused=True)
    assert hass.states.get("sensor.office_heating_now").attributes["reason"] == "paused"
    assert hass.states.is_state("sensor.office_heating_next", "unknown")
    await advance(hass, freezer, 1)
    assert hass.states.is_state("sensor.office_shutters_now", "80")
    assert hass.states.get("sensor.office_shutters_next").attributes["value"] == "0"


async def test_no_change_within_forecast(hass, manager):
    house = setup_house()
    house["schedules"][-1]["rows"] = {"heating": [row(None, part(0, 24, "off"))]}
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert hass.states.is_state("sensor.office_heating_now", "off")
    assert hass.states.is_state("sensor.office_heating_next", "unknown")
    assert not hass.states.get("sensor.office_shutters_now")
