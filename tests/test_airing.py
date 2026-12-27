"""One shutter follows all its contacts, even across a restart."""

import asyncio
from unittest.mock import patch

import pytest
from pytest_homeassistant_custom_component.common import async_mock_service

from custom_components.room_panels.areas.house.store import empty_house
from custom_components.room_panels.areas.manager import AreaManager

from .test_areas import advance
from .test_runner import COVER, blind, door_house, override, setup_house
from .test_schedule import part, row

LEFT = "binary_sensor.left"
RIGHT = "binary_sensor.right"
OTHER = "binary_sensor.other"


def airing_house():
    house = empty_house()
    house["plugins"].append("airing")
    house["openings"] = [
        {
            "id": "window",
            "kind": "window",
            "name": "Desk",
            "area": "office",
            "is_double": True,
            "contact": LEFT,
            "second_contact": RIGHT,
            "shutter": COVER,
        }
    ]
    return house


@pytest.fixture
async def moves(hass, manager):
    calls = async_mock_service(hass, "cover", "set_cover_position")
    blind(hass, position=37)
    for contact in (LEFT, RIGHT, OTHER):
        hass.states.async_set(contact, "off")
    manager.save(airing_house(), manager.revision)
    await hass.async_block_till_done()
    with patch("custom_components.room_panels.areas.schedules.commands.sleep"):
        yield lambda: [call.data["position"] for call in calls]


async def contact(hass, entity, state):
    hass.states.async_set(entity, state)
    await hass.async_block_till_done()


@pytest.mark.parametrize("disabled", ["airing", "openings", "stays_shut"])
async def test_opt_in(hass, manager, moves, disabled):
    assert "airing" not in empty_house()["plugins"]
    house = airing_house()
    if disabled == "stays_shut":
        house["openings"][0]["stays_shut"] = True
    else:
        house["plugins"].remove(disabled)
    manager.save(house, manager.revision)
    await contact(hass, LEFT, "on")
    await contact(hass, LEFT, "off")
    assert moves() == []


async def test_last_contact_and_last_window(hass, manager, moves):
    house = airing_house()
    house["plugins"].remove("schedules")
    house["openings"].append(
        {"id": "door", "kind": "door", "contact": OTHER, "area": None, "shutter": COVER}
    )
    manager.save(house, manager.revision)
    await contact(hass, RIGHT, "on")
    blind(hass, "opening", position=53)
    await contact(hass, LEFT, "on")
    blind(hass, position=98)
    await contact(hass, OTHER, "on")
    await contact(hass, LEFT, "off")
    await contact(hass, RIGHT, "unknown")
    await contact(hass, OTHER, "off")
    assert moves() == [100]
    await contact(hass, RIGHT, "off")
    assert moves() == [100, 37]


async def test_no_start_from_missing_or_restored_state(hass, manager, moves):
    for state in ("unknown", "unavailable"):
        await contact(hass, LEFT, state)
        await contact(hass, LEFT, "on")
        await contact(hass, LEFT, "off")
    hass.states.async_set(LEFT, "off", {"restored": True})
    await contact(hass, LEFT, "on")
    manager.airing.stop()
    manager.airing.start(hass)
    await contact(hass, RIGHT, "on")
    await contact(hass, RIGHT, "off")
    await contact(hass, LEFT, "off")
    assert moves() == []


async def test_close_before_final_report(hass, moves):
    await contact(hass, RIGHT, "on")
    await contact(hass, RIGHT, "off")
    assert moves() == [100]
    blind(hass, position=100)
    await hass.async_block_till_done()
    assert moves() == [100, 37]


@pytest.mark.parametrize("stays_open", [True, False])
async def test_opened_while_the_shutter_goes_down(hass, moves, stays_open):
    blind(hass, "closing", position=30)
    await contact(hass, LEFT, "on")
    blind(hass, "closing", position=10)
    await hass.async_block_till_done()
    assert moves() == []
    if not stays_open:
        await contact(hass, LEFT, "off")
    blind(hass, "closed", position=0)
    await hass.async_block_till_done()
    assert moves() == ([100] if stays_open else [])
    blind(hass, position=100)
    await contact(hass, LEFT, "off")
    assert moves() == ([100, 0] if stays_open else [])


@pytest.mark.parametrize("position", [98, 100])
async def test_already_open(hass, moves, position):
    blind(hass, position=position)
    await contact(hass, LEFT, "on")
    await contact(hass, LEFT, "off")
    assert moves() == []


async def test_no_position(hass, moves):
    opened = async_mock_service(hass, "cover", "open_cover")
    closed = async_mock_service(hass, "cover", "close_cover")
    blind(hass, "closed", features=3)
    await contact(hass, LEFT, "on")
    blind(hass, "open", features=3)
    await contact(hass, LEFT, "off")
    await contact(hass, RIGHT, "on")
    await contact(hass, RIGHT, "off")
    assert len(opened) == len(closed) == 1
    assert moves() == []


@pytest.mark.parametrize("during", ["manual", "reassign", "disable"])
async def test_abandon_restore(hass, manager, moves, during):
    await contact(hass, LEFT, "on")
    blind(hass, position=100)
    await hass.async_block_till_done()
    house = airing_house()
    if during == "manual":
        blind(hass, position=55)
        await hass.async_block_till_done()
        blind(hass, position=100)
    elif during == "reassign":
        house["openings"][0]["second_contact"] = OTHER
    else:
        house["plugins"].remove("airing")
    manager.save(house, manager.revision)
    await contact(hass, LEFT, "off")
    assert moves() == [100]


@pytest.mark.parametrize("closed_offline", [False, True])
async def test_persistent_position(hass, moves, freezer, loaded, closed_offline):
    await contact(hass, LEFT, "on")
    blind(hass, position=100)
    await advance(hass, freezer, 1)
    assert await hass.config_entries.async_unload(loaded.entry_id)
    if closed_offline:
        await contact(hass, LEFT, "off")
    fresh = AreaManager(hass)
    await fresh.async_load()
    fresh.airing.start(hass)
    await hass.async_block_till_done()
    if not closed_offline:
        assert moves() == [100]
        await contact(hass, LEFT, "off")
    assert moves() == [100, 37]
    fresh.airing.stop()


@pytest.mark.parametrize("kind", ["door", "window"])
async def test_schedule_becomes_return_position(hass, manager, freezer, moves, kind):
    house = airing_house()
    house["openings"][0]["kind"] = kind
    house["schedules"] = setup_house()["schedules"]
    manager.save(house, manager.revision)
    await contact(hass, RIGHT, "on")
    blind(hass, position=100)
    await advance(hass, freezer, 1)
    assert moves() == [100]
    await contact(hass, RIGHT, "off")
    assert moves() == [100, 80]


async def test_schedules_go_on_after_a_move_by_hand(hass, manager, freezer, moves):
    house = airing_house()
    house["schedules"] = setup_house()["schedules"]
    manager.save(house, manager.revision)
    await contact(hass, LEFT, "on")
    blind(hass, position=100)
    await hass.async_block_till_done()
    blind(hass, position=55)
    await advance(hass, freezer, 1)
    assert moves() == [100, 80]
    await contact(hass, LEFT, "off")
    assert moves() == [100, 80]


async def test_second_door_contact_without_airing(hass, manager, freezer, moves):
    house = await door_house(hass)
    house["openings"][0].update(is_double=True, second_contact=RIGHT)
    hass.states.async_set("binary_sensor.terrace", "off")
    hass.states.async_set(RIGHT, "on")
    manager.save(house, manager.revision)
    await advance(hass, freezer, 1)
    await contact(hass, RIGHT, "unavailable")
    assert moves() == []
    await contact(hass, RIGHT, "off")
    assert moves() == [0]


async def test_stopped_motor_does_not_hold_later_schedules(
    hass, manager, freezer, moves
):
    house = airing_house()
    house["schedules"] = setup_house()["schedules"]
    manager.save(house, manager.revision)
    await contact(hass, LEFT, "on")
    blind(hass, position=55)
    await contact(hass, LEFT, "off")
    await advance(hass, freezer, 11)
    assert moves() == [100]
    await advance(hass, freezer, 720)
    assert moves() == [100, 0]


async def test_shared_queue_rechecks_before_moving(hass, manager, moves):
    async with manager.schedules.commands.turn():
        hass.states.async_set(LEFT, "on")
        await asyncio.sleep(0)
        hass.states.async_set(LEFT, "off")
    await hass.async_block_till_done()
    assert moves() == []


async def test_manual_move_while_queued(hass, manager, moves):
    async with manager.schedules.commands.turn():
        hass.states.async_set(LEFT, "on")
        await asyncio.sleep(0)
        blind(hass, position=50)
    await hass.async_block_till_done()
    await contact(hass, LEFT, "off")
    assert moves() == []


async def test_schedule_and_airing_use_one_bridge(hass, manager):
    house = airing_house()
    layer = override("guests", "manual")
    layer["rows"] = {"shutters": [row(None, part(0, 24, "80"))]}
    house["schedules"].insert(0, layer)
    house["openings"].append(
        {"kind": "window", "id": "second", "shutter": "cover.second", "area": "office"}
    )
    blind(hass, position=25)
    hass.states.async_set("cover.second", "closed", {"supported_features": 4})
    hass.states.async_set(LEFT, "off")
    hass.states.async_set(RIGHT, "off")
    manager.save(house, manager.revision)
    calls = async_mock_service(hass, "cover", "set_cover_position")
    with patch("custom_components.room_panels.areas.schedules.commands.sleep") as pause:
        await contact(hass, LEFT, "on")
        manager.schedules.set_manual("guests", enabled=True)
        await hass.async_block_till_done()
    assert [call.data["position"] for call in calls] == [100, 80]
    pause.assert_awaited_once()
