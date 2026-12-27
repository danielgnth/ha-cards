"""Tests for the status of the house."""

from datetime import timedelta

import pytest
from pytest_homeassistant_custom_component.common import async_fire_time_changed

from custom_components.room_panels.rooms.store import migrate_room
from homeassistant.core import HomeAssistant
from homeassistant.helpers import (
    area_registry as ar,
    device_registry as dr,
    entity_registry as er,
)
from homeassistant.util import dt as dt_util

ALL = ["batteries", "openings", "locks", "alarms", "lights", "updates"]


@pytest.fixture
async def client(hass: HomeAssistant, loaded, hass_ws_client):
    return await hass_ws_client(hass)


async def subscribe(client, checks=ALL, ignored=()):
    await client.send_json_auto_id(
        {
            "type": "room_panels/subscribe_status",
            "checks": list(checks),
            "battery_below": 20,
            "ignored": list(ignored),
        }
    )
    assert (await client.receive_json())["success"]
    return (await client.receive_json())["event"]["status"]


async def settle(hass: HomeAssistant) -> None:
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=2))
    await hass.async_block_till_done()


def names(items) -> list[str]:
    return [item["name"] for item in items]


async def test_lists_what_needs_attention(hass: HomeAssistant, loaded, client) -> None:
    def add(entity_id: str, state: str, name: str, **attributes) -> None:
        hass.states.async_set(entity_id, state, {"friendly_name": name, **attributes})

    battery = {"device_class": "battery"}
    add("sensor.low", "7", "Low", **battery)
    add("sensor.lower", "3.5", "Lower", **battery)
    add("sensor.full", "80", "Full", **battery)
    add("sensor.gone", "unavailable", "Gone", **battery)
    add("sensor.humidity", "7", "Humidity", device_class="humidity")
    add("binary_sensor.battery", "on", "Remote", **battery)
    add("binary_sensor.window", "on", "Window", device_class="window")
    add("binary_sensor.door", "off", "Door", device_class="door")
    add("binary_sensor.motion", "on", "Motion", device_class="motion")
    add("cover.garage", "open", "Garage", device_class="garage")
    add("cover.shutter", "open", "Shutter", device_class="shutter")
    add("lock.front", "unlocked", "Front door")
    add("binary_sensor.leak", "on", "Leak", device_class="moisture")
    add("update.core", "on", "Core", latest_version="2026.12.3")

    status = await subscribe(client)
    assert names(status["batteries"]) == ["Remote", "Lower", "Low"]
    assert [item["value"] for item in status["batteries"]] == [None, 3.5, 7]
    assert names(status["openings"]) == ["Garage", "Window"]
    assert names(status["locks"]) == ["Front door"]
    assert names(status["alarms"]) == ["Leak"]
    assert status["lights"] == []
    assert status["updates"][0]["value"] == "2026.12.3"

    only = await subscribe(client, ["openings"], ["cover.garage"])
    assert list(only) == ["openings"]
    assert names(only["openings"]) == ["Window"]


async def test_names_batteries_after_their_device_and_only_once(
    hass: HomeAssistant, loaded, client
) -> None:
    area = ar.async_get(hass).async_create("Kitchen")
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=loaded.entry_id, identifiers={("test", "a")}, name="Thermostat"
    )
    dr.async_get(hass).async_update_device(device.id, area_id=area.id)
    registry = er.async_get(hass)
    for domain, state in (("binary_sensor", "on"), ("sensor", "9")):
        entry = registry.async_get_or_create(
            domain, "test", "battery", device_id=device.id, config_entry=loaded
        )
        hass.states.async_set(entry.entity_id, state, {"device_class": "battery"})
    [battery] = (await subscribe(client))["batteries"]
    assert (battery["name"], battery["area"]) == ("Thermostat", "Kitchen")
    assert battery["value"] == 9


async def test_sends_only_changes_that_matter(
    hass: HomeAssistant, loaded, client
) -> None:
    window = {"device_class": "window"}
    hass.states.async_set("binary_sensor.window", "off", window)
    hass.states.async_set("sensor.power", "1", {"device_class": "power"})
    assert (await subscribe(client))["openings"] == []

    hass.states.async_set("sensor.power", "2", {"device_class": "power"})
    hass.states.async_set("sensor.battery", "50", {"device_class": "battery"})
    hass.states.async_set("sensor.battery", "49", {"device_class": "battery"})
    await settle(hass)
    hass.states.async_set("binary_sensor.window", "on", window)
    await settle(hass)
    # The first message is already about the window.
    status = (await client.receive_json())["event"]["status"]
    assert len(status["openings"]) == 1

    hass.states.async_remove("binary_sensor.window")
    await settle(hass)
    assert (await client.receive_json())["event"]["status"]["openings"] == []


async def test_only_calls_the_house_safe_if_that_is_sure(
    hass: HomeAssistant, loaded, client
) -> None:
    garage = {"device_class": "garage"}
    hass.states.async_set("lock.front", "unlocked")
    hass.states.async_set("cover.garage", "open", garage)
    assert len(await subscribe(client, ["locks", "openings"])) == 2

    async def change(lock: str, cover: str) -> list[list[bool]]:
        hass.states.async_set("lock.front", lock)
        hass.states.async_set("cover.garage", cover, garage)
        await settle(hass)
        status = (await client.receive_json())["event"]["status"]
        return [[i["unclear"] for i in status[c]] for c in ("locks", "openings")]

    assert await change("unavailable", "unknown") == [[True], [True]]
    assert await change("locking", "closing") == [[False], [False]]
    assert await change("locked", "closed") == [[], []]


async def test_acts_on_the_lights_and_covers_of_all_rooms(
    hass: HomeAssistant, loaded, client
) -> None:
    rooms = {
        **loaded.data["rooms"],
        "office": {
            "name": "Office",
            "lighting": [
                {"name": "Desk", "lights": [{"entity": "light.desk"}]},
                {"lights": [{"entity": "switch.lamp"}]},
            ],
            "covers": [{"entity": "cover.office"}],
        },
        "house": {
            "name": "House",
            "is_page": True,
            "house_actions": ["covers_close", "lights_off"],
            "actions": [{"entity": "input_boolean.guests", "color": [1, 2, 3]}],
            "status": ["lights"],
            "cameras": [{"entity": "camera.door"}],
        },
    }
    for key in ("office", "house"):
        rooms[key] = migrate_room(rooms[key])
    hass.config_entries.async_update_entry(loaded, data={"rooms": rooms})
    await hass.async_block_till_done()
    await client.send_json_auto_id(
        {"type": "room_panels/subscribe_room", "slug": "house"}
    )
    await client.receive_json()
    room = (await client.receive_json())["event"]["room"]
    actions, status, cameras = room["sections"]
    assert actions["house_actions"] == [
        {"key": "covers_close", "targets": ["cover.office", "cover.window"]},
        {"key": "lights_off", "targets": ["light.desk", "switch.lamp"]},
    ]
    assert actions["actions"][0]["color"] == "rgb(1, 2, 3)"
    assert cameras["cameras"][0]["entity"] == "camera.door"
    assert status["status"] == {
        "checks": ["lights"],
        "battery_below": 20,
        "ignored": [],
    }

    hass.states.async_set("switch.lamp", "on", {"friendly_name": "Lamp"})
    assert names((await subscribe(client))["lights"]) == ["Lamp"]
