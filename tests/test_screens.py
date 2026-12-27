"""Tests for the screens of displays that are linked to a room."""

from copy import deepcopy
from datetime import timedelta

import pytest
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry,
    async_fire_time_changed,
    async_mock_service,
)

from custom_components.room_panels.areas.house.geometry import blank_plan
from custom_components.room_panels.areas.manager import DATA_AREAS
from homeassistant.core import HomeAssistant
from homeassistant.helpers import (
    area_registry as ar,
    device_registry as dr,
    entity_registry as er,
)

ON, OFF = "button.hall_on", "button.hall_off"
NEAR, PLAYER = "binary_sensor.hall_near", "media_player.hall"
NIGHT = {"screen_night": True, "screen_night_from": "22:00"}


@pytest.fixture
async def device(hass: HomeAssistant, loaded, freezer) -> str:
    """Return a display as the Shelly integration adds it."""
    await hass.config.async_set_time_zone("UTC")
    freezer.move_to("2026-12-25 12:00:00+00:00")
    entry = MockConfigEntry(domain="shelly")
    entry.add_to_hass(hass)
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=entry.entry_id, identifiers={("shelly", "A")}, name="Hall"
    )
    for entity_id, unique_id, device_class in (
        (ON, "A-turn_on_screen", None),
        (OFF, "A-turn_off_screen", None),
        (NEAR, "A-occupancy:0-occupancy", "occupancy"),
        (PLAYER, "A-media", None),
        ("binary_sensor.hall_cloud", "A-cloud", "connectivity"),
    ):
        domain, name = entity_id.split(".")
        er.async_get(hass).async_get_or_create(
            domain,
            "shelly",
            unique_id,
            object_id_base=name.removeprefix("hall_"),
            device_id=device.id,
            original_device_class=device_class,
        )
        hass.states.async_set(entity_id, "off" if domain == "binary_sensor" else "idle")
    hass.states.async_set(PLAYER, "idle", {"volume_level": 0.3})
    return device.id


@pytest.fixture
def pressed(hass: HomeAssistant, device):
    """Return what tells which buttons were pressed since the last time."""
    calls = async_mock_service(hass, "button", "press")

    def take() -> list[str]:
        entities = [call.data["entity_id"] for call in calls]
        calls.clear()
        return entities

    return take


@pytest.fixture
def link(hass: HomeAssistant, loaded, device):
    async def link(**settings) -> None:
        rooms = {
            "hall": {"name": "Hall", "screens": [device], **settings},
            "garden": {"name": "Garden"},
        }
        hass.config_entries.async_update_entry(loaded, data={"rooms": rooms})
        await hass.async_block_till_done()

    return link


async def set_state(hass: HomeAssistant, entity_id: str, state: str) -> None:
    hass.states.async_set(entity_id, state)
    await hass.async_block_till_done()


async def go_to(hass: HomeAssistant, freezer, time: str) -> None:
    freezer.move_to(f"2026-12-25 {time}+00:00")
    async_fire_time_changed(hass)
    await hass.async_block_till_done()


async def wait(hass: HomeAssistant, freezer, **duration) -> None:
    freezer.tick(timedelta(**duration))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()


async def notify(hass: HomeAssistant, service: str = "notify", **data) -> None:
    await hass.services.async_call("room_panels", service, data, blocking=True)
    await hass.async_block_till_done()


async def shown_volume(hass: HomeAssistant, hass_ws_client) -> int:
    client = await hass_ws_client(hass)
    await client.send_json_auto_id(
        {"type": "room_panels/subscribe_notifications", "slug": "hall"}
    )
    assert (await client.receive_json())["success"]
    [shown] = (await client.receive_json())["event"]["notifications"]
    return shown["volume"]


async def test_the_editor_offers_displays(
    hass: HomeAssistant, device, hass_ws_client
) -> None:
    area = ar.async_get(hass).async_create("Hallway")
    dr.async_get(hass).async_update_device(device, area_id=area.id)
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "room_panels/editor/load"})
    assert (await client.receive_json())["result"]["screens"] == [
        {
            "id": device,
            "name": "Hall",
            "area": "Hallway",
            "turn_on": ON,
            "turn_off": OFF,
            "panel": None,
            "is_placed": False,
        }
    ]


async def test_goes_off_at_night_and_on_in_the_morning(
    hass: HomeAssistant, pressed, link, freezer
) -> None:
    await link(**NIGHT)
    assert pressed() == []
    await go_to(hass, freezer, "22:00:00")
    assert pressed() == [OFF]
    # Neither does saving a room switch anything again.
    await link(**NIGHT, clock=True)
    assert pressed() == []
    freezer.move_to("2026-12-26 06:00:00+00:00")
    async_fire_time_changed(hass)
    await hass.async_block_till_done()
    assert pressed() == [ON]


async def test_somebody_near_turns_it_on(
    hass: HomeAssistant, pressed, link, freezer
) -> None:
    await link(**NIGHT)
    await go_to(hass, freezer, "23:00:00")
    await link(**NIGHT, clock=True)
    assert pressed() == [OFF]
    await set_state(hass, NEAR, "on")
    assert pressed() == [ON]
    await set_state(hass, NEAR, "off")
    assert pressed() == []
    await wait(hass, freezer, seconds=31)
    assert pressed() == [OFF]

    await link(**NIGHT, screen_approach=False)
    await set_state(hass, NEAR, "on")
    assert pressed() == []


async def test_goes_off_while_nobody_is_home(
    hass: HomeAssistant, pressed, link
) -> None:
    await link(screen_away=True)
    # Without anybody that Home Assistant knows, nobody is away either.
    assert pressed() == []
    await set_state(hass, "person.a", "unknown")
    await set_state(hass, "person.b", "not_home")
    assert pressed() == []
    await set_state(hass, "person.a", "Work")
    assert pressed() == [OFF]
    await set_state(hass, "person.b", "home")
    assert pressed() == [ON]


async def test_notifications_turn_it_on(
    hass: HomeAssistant, pressed, link, freezer
) -> None:
    await link(**NIGHT)
    await notify(hass, message="By day", rooms=["hall"], id="a")
    # It may have turned itself off.
    assert pressed() == [ON]
    await notify(hass, "dismiss_notification", id="a")
    await go_to(hass, freezer, "23:00:00")
    assert pressed() == [OFF]

    await notify(hass, message="Elsewhere", rooms=["garden"])
    assert pressed() == []
    await notify(hass, message="By night", rooms=["hall"], id="a")
    assert pressed() == [ON]
    await wait(hass, freezer, minutes=1)
    assert pressed() == []
    await notify(hass, "dismiss_notification", id="a")
    await wait(hass, freezer, seconds=31)
    assert pressed() == [OFF]

    # What nobody closes does not keep it on all night.
    await notify(hass, message="Ignored", rooms=["hall"])
    await wait(hass, freezer, minutes=6)
    assert pressed() == [ON, OFF]

    await link(**NIGHT, screen_notifications=False)
    await notify(hass, message="Quiet", rooms=["hall"])
    assert pressed() == []


async def test_forgotten_windows_do_not_wake_anybody(
    hass: HomeAssistant, pressed, link, freezer
) -> None:
    window = {"device_class": "window"}
    await link(**NIGHT, openings_after=5)
    hass.states.async_set("binary_sensor.window", "off", window)
    hass.states.async_set("binary_sensor.window", "on", window)
    await hass.async_block_till_done()
    await wait(hass, freezer, minutes=6)
    assert pressed() == [ON]
    await go_to(hass, freezer, "23:00:00")
    assert pressed() == [OFF]
    hass.states.async_set("binary_sensor.other", "off", window)
    hass.states.async_set("binary_sensor.other", "on", window)
    await hass.async_block_till_done()
    await wait(hass, freezer, minutes=6)
    assert pressed() == []


async def test_a_display_that_comes_back_follows(
    hass: HomeAssistant, pressed, link, freezer
) -> None:
    await set_state(hass, ON, "unavailable")
    await link(**NIGHT)
    await go_to(hass, freezer, "23:00:00")
    assert pressed() == []
    await set_state(hass, ON, "unknown")
    assert pressed() == [OFF]

    er.async_get(hass).async_update_entity(OFF, new_entity_id="button.renamed")
    await hass.async_block_till_done()
    await set_state(hass, NEAR, "on")
    await set_state(hass, NEAR, "off")
    await wait(hass, freezer, seconds=31)
    assert pressed() == [ON, "button.renamed"]


async def test_speaks_at_its_own_volume(
    hass: HomeAssistant, link, pressed, freezer, hass_ws_client
) -> None:
    volumes = []

    async def set_volume(call) -> None:
        volumes.append(call.data["volume_level"])
        hass.states.async_set(PLAYER, "idle", {"volume_level": volumes[-1]})

    hass.services.async_register("media_player", "volume_set", set_volume)
    await link(announce=True, announce_volume=60)
    await notify(hass, message="Hello", rooms=["hall"], id="a")
    await notify(hass, message="Again", rooms=["hall"], id="a")
    assert volumes == [0.6, 0.6]
    assert await shown_volume(hass, hass_ws_client) == 100
    await wait(hass, freezer, seconds=31)
    assert volumes == [0.6, 0.6, 0.3]

    # Whoever turns it up meanwhile meant that.
    await notify(hass, message="Hello", rooms=["hall"], id="a")
    hass.states.async_set(PLAYER, "idle", {"volume_level": 0.9})
    await wait(hass, freezer, seconds=31)
    assert volumes == [0.6, 0.6, 0.3, 0.6]


async def test_an_offline_display_speaks_as_before(
    hass: HomeAssistant, link, pressed, hass_ws_client
) -> None:
    volumes = async_mock_service(hass, "media_player", "volume_set")
    await link(announce=True, announce_volume=60)
    await set_state(hass, PLAYER, "unavailable")
    await notify(hass, message="Hello", rooms=["hall"])
    assert volumes == []
    assert await shown_volume(hass, hass_ws_client) == 60


async def test_a_display_on_a_floor_plan_is_linked(
    hass: HomeAssistant, device, pressed, link, hass_ws_client
) -> None:
    areas = hass.data[DATA_AREAS]

    async def place(**item) -> None:
        house = deepcopy(areas.snapshot()["house"])
        house["buildings"] = [{"id": "house", "kind": "house", "name": "House"}]
        plan = blank_plan("floor", "Floor", None, 0)
        display = {"id": "a", "kind": "panel", "entity": None, "x": 1, "y": 1, **item}
        house["plans"] = [{**plan, "building": "house", "items": [display]}]
        areas.save(house, areas.revision)
        await hass.async_block_till_done()

    client = await hass_ws_client(hass)

    async def linked():
        await client.send_json_auto_id({"type": "room_panels/screens"})
        [screen] = (await client.receive_json())["result"]
        return screen["panel"], screen["is_placed"]

    # The room says so.
    await link()
    assert await linked() == ("hall", False)
    # The plan knows better, but only once it is said what the display shows.
    await place(screen=device)
    assert await linked() == ("hall", False)
    await place(screen=device, panel="garden")
    assert await linked() == ("garden", True)
    await notify(hass, message="Hello", rooms=["hall"])
    assert pressed() == []
    await notify(hass, message="Hello", rooms=["garden"])
    assert pressed() == [ON]
    # A room that was deleted shows nothing.
    await place(screen=device, panel="gone")
    assert await linked() == ("hall", False)
