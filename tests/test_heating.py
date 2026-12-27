"""Heating schedules on real Home Assistant state and service events."""

import pytest
from pytest_homeassistant_custom_component.common import async_mock_service

from custom_components.room_panels.areas.manager import AreaManager
from homeassistant.auth.const import GROUP_ID_USER
from homeassistant.core import Context

from .test_areas import advance
from .test_runner import (
    CLIMATE,
    current,
    setup_house,
)
from .test_schedule import part, row

PREFIX = "room_panels/areas/thermostat/"


def plain(hass, temp=17, mode="heat", context=None, **extra):
    hass.states.async_set(
        CLIMATE,
        mode,
        {
            "temperature": temp,
            "supported_features": 129,
            "hvac_modes": ["heat", "cool", "off"],
            "min_temp": 8,
            "max_temp": 26,
            "target_temp_step": 0.5,
            **extra,
        },
        context=context,
    )


async def configure(hass, manager, house=None):
    manager.save(house or setup_house(), manager.revision)
    await hass.async_block_till_done()


async def test_plain(hass, manager, freezer):
    calls = async_mock_service(hass, "climate", "set_temperature")
    plain(hass, 16)
    house = setup_house()
    house["areas"]["office"]["heating"]["presets"] = {"eco": 18.4}
    await configure(hass, manager, house)
    assert calls[-1].data["temperature"] == 18.5
    plain(hass, 18.5)
    await advance(hass, freezer, 1)
    assert calls[-1].data["temperature"] == 20
    manager.schedules.hold(CLIMATE, {"value": "27.5", "minutes": 30})
    await hass.async_block_till_done()
    assert calls[-1].data["temperature"] == 26
    plain(hass, 26)
    await advance(hass, freezer, 30)
    assert calls[-1].data["temperature"] == 20


@pytest.mark.parametrize(
    ("end", "minutes"), [("duration", 120), ("next", 1), ("earlier", 1)]
)
async def test_manual_temperature(hass, manager, freezer, end, minutes):
    calls = async_mock_service(hass, "climate", "set_temperature")
    plain(hass)
    house = setup_house()
    house["by_hand"]["end"] = end
    await configure(hass, manager, house)
    events = []
    hass.bus.async_listen("room_panels_heating_by_hand", events.append)
    plain(hass, 21.5)
    await hass.async_block_till_done()
    assert current(manager)["reason"] == "by_hand"
    assert events[0].data["value"] == "21.5"
    await advance(hass, freezer, minutes)
    assert current(manager)["reason"] == "schedule"
    assert calls[-1].data["temperature"] == 20


async def test_automation_and_return(hass, manager):
    plain(hass)
    await configure(hass, manager)
    plain(hass, 21, context=Context(parent_id="automation"))
    await hass.async_block_till_done()
    assert current(manager)["reason"] == "schedule"
    plain(hass, 22)
    await hass.async_block_till_done()
    assert current(manager)["reason"] == "by_hand"
    plain(hass, 17)
    await hass.async_block_till_done()
    assert current(manager)["reason"] == "schedule"


@pytest.mark.parametrize("manual", [True, False])
async def test_turn_back_on(hass, manager, freezer, manual):
    off = async_mock_service(hass, "climate", "turn_off")
    on = async_mock_service(hass, "climate", "set_hvac_mode")
    temp = async_mock_service(hass, "climate", "set_temperature")
    plain(hass, mode="cool")
    house = setup_house()
    if not manual:
        house["schedules"][-1]["rows"]["heating"] = [
            row(None, part(0, 12, "off"), part(12, 24, "comfort"))
        ]
    await configure(hass, manager, house)
    assert len(off) == int(not manual)
    plain(hass, mode="off")
    await hass.async_block_till_done()
    assert (current(manager)["reason"] == "by_hand") == manual
    assert not on
    await advance(hass, freezer, 1)
    assert on[-1].data["hvac_mode"] == "cool"
    assert temp[-1].data["temperature"] == 20


async def test_untouched_off(hass, manager, freezer):
    on = async_mock_service(hass, "climate", "set_hvac_mode")
    plain(hass, mode="off")
    await configure(hass, manager)
    await advance(hass, freezer, 1)
    assert not on


async def test_switch_and_memory(hass, manager, freezer, loaded):
    calls = async_mock_service(hass, "climate", "set_temperature")
    plain(hass)
    await configure(hass, manager)
    entity = "switch.office_heating_schedule"
    assert hass.states.is_state(entity, "on")
    await hass.services.async_call(
        "switch", "turn_off", {"entity_id": entity}, blocking=True
    )
    await advance(hass, freezer, 1)
    assert not calls
    assert current(manager)["reason"] == "paused"
    fresh = AreaManager(hass)
    await fresh.async_load()
    assert fresh.schedules.heating.paused == {"office"}
    await hass.services.async_call(
        "switch", "turn_on", {"entity_id": entity}, blocking=True
    )
    await hass.async_block_till_done()
    assert calls[-1].data["temperature"] == 20


@pytest.mark.parametrize(
    ("attributes", "problem"),
    [
        (
            {"specific_states": {"last_central_mode": "Frost protection"}},
            "central_mode",
        ),
        (
            {
                "timed_preset_manager": {
                    "is_active": True,
                    "end_time": "2026-12-25T13:00:00+00:00",
                }
            },
            "timed_preset",
        ),
        ({"window_manager": {"window_state": "on"}}, "window_open"),
        (
            {"specific_states": {"hvac_off_reason": "hvac_off_auto_start_stop"}},
            "stopped",
        ),
        ({"is_ready": False}, "unavailable"),
    ],
)
async def test_versatile(hass, manager, freezer, attributes, problem):
    calls = async_mock_service(hass, "climate", "set_preset_mode")
    params = {
        "supported_features": 17,
        "preset_modes": ["eco", "comfort", "none"],
        "preset_mode": "eco",
        "preset_temperatures": {"eco_temp": 17, "eco_cool_temp": 24},
        "requested_state": {"preset": "eco", "hvac_mode": "cool"},
    }
    plain(hass, mode="off", **params, **attributes)
    await configure(hass, manager)
    state = manager.schedules.thermostat(CLIMATE)
    assert state["problem"] == problem
    assert state["planned"]["temperature"] == 24
    await advance(hass, freezer, 1)
    assert not calls
    plain(hass, mode="cool", **params)
    await hass.async_block_till_done()
    assert calls[-1].data["preset_mode"] == "comfort"
    assert current(manager)["reason"] == "schedule"


async def test_actions(hass, manager, freezer):
    calls = async_mock_service(hass, "climate", "set_temperature")
    plain(hass)
    await configure(hass, manager)
    await hass.services.async_call(
        "room_panels",
        "hold_heating",
        {"entity_id": CLIMATE, "value": "19", "duration": {"minutes": 15}},
        blocking=True,
    )
    await hass.async_block_till_done()
    assert calls[-1].data["temperature"] == 19
    plain(hass, 19)
    await advance(hass, freezer, 1)
    await hass.services.async_call(
        "room_panels", "resume_heating", {"entity_id": CLIMATE}, blocking=True
    )
    await hass.async_block_till_done()
    assert calls[-1].data["temperature"] == 20


async def test_thermostat_dialog(hass, manager, hass_ws_client, freezer):
    async_mock_service(hass, "climate", "set_temperature")
    plain(hass)
    await configure(hass, manager)
    subscriber = await hass_ws_client(hass)
    await subscriber.send_json_auto_id(
        {"type": PREFIX + "subscribe", "entity_id": CLIMATE}
    )
    assert (await subscriber.receive_json())["success"]
    data = (await subscriber.receive_json())["event"]
    assert len(data["week"]) == 7
    assert data["next"]["value"] == "comfort"
    assert data["next"]["until"] == "2026-12-25T12:00:00+00:00"
    assert data["layers"][0]["rows"] == {}
    client = await hass_ws_client(hass)
    for command, options in [
        ("hold", {"value": "23", "minutes": 15}),
        ("hold", {"end": "next"}),
        ("release", {}),
        ("pause", {"is_paused": True}),
    ]:
        await client.send_json_auto_id(
            {"type": PREFIX + command, "entity_id": CLIMATE, **options}
        )
        assert (await client.receive_json())["success"]
        state = (await subscriber.receive_json())["event"]
        assert state == manager.schedules.thermostat(CLIMATE)
    assert state["is_paused"]


async def test_no_access(hass, manager, hass_ws_client, hass_read_only_access_token):
    client = await hass_ws_client(hass, hass_read_only_access_token)
    for command in ("subscribe", "release", "hold"):
        await client.send_json_auto_id({"type": PREFIX + command, "entity_id": CLIMATE})
        assert (await client.receive_json())["error"]["code"] == "unauthorized"


async def test_back_to_learned_preset_and_stale_report(hass, manager, freezer):
    calls = async_mock_service(hass, "climate", "set_preset_mode")
    presets = {"supported_features": 17, "preset_modes": ["eco", "comfort", "none"]}
    plain(hass, 18, preset_mode="eco", **presets)
    await configure(hass, manager)
    plain(hass, 21, preset_mode="none", **presets)
    await hass.async_block_till_done()
    assert current(manager)["reason"] == "by_hand"
    plain(hass, 18, preset_mode="none", **presets)
    await hass.async_block_till_done()
    assert current(manager)["reason"] == "schedule"
    assert calls[-1].data["preset_mode"] == "eco"
    await advance(hass, freezer, 1)
    plain(hass, 18, preset_mode="eco", **presets)
    await hass.async_block_till_done()
    assert current(manager)["reason"] == "schedule"
    assert current(manager)["value"] == "comfort"


async def test_delayed_difference_and_automation(hass, manager, freezer):
    plain(hass)
    await configure(hass, manager)
    plain(hass, 22, context=Context(parent_id="automation"))
    await advance(hass, freezer, 1)
    assert manager.schedules.thermostat(CLIMATE)["problem"] is None
    await advance(hass, freezer, 5)
    assert manager.schedules.thermostat(CLIMATE)["problem"] == "different"
    plain(hass, 20)
    await hass.async_block_till_done()
    assert manager.schedules.thermostat(CLIMATE)["problem"] is None


async def test_no_commands_for_duplicate_thermostat(hass, manager):
    calls = async_mock_service(hass, "climate", "set_temperature")
    plain(hass, 18)
    house = setup_house()
    house["areas"]["unknown"] = {"heating": {"climate": CLIMATE}}
    await configure(hass, manager, house)
    assert not calls
    assert manager.schedules.thermostat(CLIMATE) is None


async def test_legacy_hold(hass, manager, hass_storage, freezer):
    calls = async_mock_service(hass, "climate", "set_temperature")
    plain(hass)
    await configure(hass, manager)
    await advance(hass, freezer, 0.5)
    journal = hass_storage["room_panels.schedules"]["data"]
    journal["holds"] = {"office": journal["observed"] + 3600}
    journal.pop("heating")
    manager.schedules.stop()
    plain(hass, 22)
    fresh = AreaManager(hass)
    await fresh.async_load()
    fresh.schedules.start(hass)
    try:
        assert current(fresh)["reason"] == "by_hand"
        assert not calls
        await advance(hass, freezer, 61)
        assert calls[-1].data["temperature"] == 20
    finally:
        fresh.schedules.stop()


async def test_non_admin_dialog_and_unassigned_entity(hass, manager, hass_ws_client):
    user = await hass.auth.async_create_user("Display", group_ids=[GROUP_ID_USER])
    token = await hass.auth.async_create_refresh_token(
        user, client_id="https://example.org"
    )
    client = await hass_ws_client(hass, hass.auth.async_create_access_token(token))
    await client.send_json_auto_id({"type": PREFIX + "subscribe", "entity_id": CLIMATE})
    assert (await client.receive_json())["success"]
    assert (await client.receive_json())["event"] is None
    plain(hass)
    await configure(hass, manager)
    assert (await client.receive_json())["event"]["planned"]["value"] == "eco"
    plain(hass, mode="unavailable")
    assert (await client.receive_json())["event"]["problem"] == "unavailable"
    await client.send_json_auto_id(
        {"type": PREFIX + "hold", "entity_id": CLIMATE, "until": "not a date"}
    )
    assert (await client.receive_json())["error"]["code"] == "invalid"


async def test_explicit_temperature_leaves_preset(hass, manager):
    modes = async_mock_service(hass, "climate", "set_preset_mode")
    temp = async_mock_service(hass, "climate", "set_temperature")
    plain(hass, preset_modes=["Eco", "none"], preset_mode="Eco", supported_features=17)
    await configure(hass, manager)
    manager.schedules.hold(CLIMATE, {"value": "21.3", "minutes": 30})
    await hass.async_block_till_done()
    assert modes[-1].data["preset_mode"] == "none"
    assert temp[-1].data["temperature"] == 21.5
    plain(
        hass,
        21.5,
        preset_modes=["Eco", "none"],
        preset_mode="none",
        supported_features=17,
    )
    await hass.async_block_till_done()
    assert current(manager)["value"] == "21.3"


async def test_week_and_hold_skip_same_value(hass, manager, freezer):
    plain(hass)
    house = setup_house()
    house["schedules"][-1]["rows"]["heating"] = [
        row(None, part(0, 12, "eco"), part(12, 13, "eco"), part(13, 24, "comfort"))
    ]
    house["schedules"].insert(
        0,
        {
            "id": "visit",
            "name": "Visit",
            "is_enabled": True,
            "color": None,
            "condition": {
                "kind": "dates",
                "options": {"from": "2026-12-26T14:00", "to": "2026-12-26T16:00"},
            },
            "rows": {"heating": [row(None, part(0, 24, "22"))]},
        },
    )
    house["by_hand"]["end"] = "next"
    await configure(hass, manager, house)
    plain(hass, 19)
    await hass.async_block_till_done()
    data = manager.schedules.thermostat(CLIMATE)
    assert data["next"]["until"] == "2026-12-25T13:00:00+00:00"
    assert data["hold"]["until"] == data["next"]["until"]
    assert data["week"][1]["segments"][2] == {
        "begin": 840,
        "end": 960,
        "value": "22",
        "layer": "visit",
        "row": None,
    }
    await advance(hass, freezer, 1)
    assert current(manager)["reason"] == "by_hand"
