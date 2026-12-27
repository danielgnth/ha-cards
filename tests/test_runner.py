"""Schedules as Home Assistant sees them."""

import asyncio
from copy import deepcopy
from datetime import UTC, date, datetime
from unittest.mock import patch

import pytest
from pytest_homeassistant_custom_component.common import (
    async_fire_time_changed,
    async_mock_service,
)

from custom_components.room_panels.areas.manager import (
    DATA_AREAS,
    AreaManager,
    ConflictError,
)
from custom_components.room_panels.areas.store import empty_house
from custom_components.room_panels.const import DOMAIN
from homeassistant.core import Context
from homeassistant.helpers import area_registry as ar, entity_registry as er

from .test_areas import advance, group
from .test_schedule import layer, part, row

PREFIX = "room_panels/areas/schedules/"
COVER = "cover.blind"
CLIMATE = "climate.room"


def override(name, condition, **options):
    return {**layer(name), "condition": {"kind": condition, "options": options}}


def thermostat(hass, mode, *, context=None, features=16):
    hass.states.async_set(
        CLIMATE,
        "heat",
        {
            "supported_features": features,
            "preset_modes": ["ECO", "Comfort", "away"],
            "preset_mode": mode,
        },
        context=context,
    )


def blind(hass, state="open", features=4, position=None):
    attributes = {"supported_features": features, "current_position": position}
    hass.states.async_set(COVER, state, attributes)


def equipped_house():
    house = empty_house()
    house["areas"]["office"] = {"heating": {"climate": CLIMATE}}
    house["openings"] = [
        {"id": name, "kind": "window", "area": "office", "shutter": COVER}
        for name in ("left", "right")
    ]
    return house


def setup_house():
    house = equipped_house()
    house["schedules"][-1]["rows"] = {
        "heating": [row(None, part(0, 12, "eco"), part(12, 24, "comfort"))],
        "shutters": [row(None, part(0, 12, "0"), part(12, 24, "80"))],
    }
    return house


@pytest.fixture
async def manager(hass, loaded, freezer):
    await hass.config.async_set_time_zone("UTC")
    freezer.move_to("2026-12-25 11:59:00+00:00")
    ar.async_get(hass).async_create("Office")
    await hass.async_block_till_done()
    return hass.data[DATA_AREAS]


def current(manager, kind="heating", area="office"):
    return next(
        item
        for item in manager.schedules.state["now"]
        if item["kind"] == kind and item["area"] == area
    )


async def test_dates_and_seasons(hass, manager, freezer):
    house = equipped_house()
    window = override(
        "window", "dates", **{"from": "2026-12-25T12:00", "to": "2026-12-25T12:01"}
    )
    window["rows"] = {"heating": [row(None, part(0, 24, "away"))]}
    winter = override("winter", "season", **{"from": "11-01", "to": "03-31"})
    winter["rows"] = {"heating": [row(None, part(0, 24, "eco"))]}
    house["schedules"][:0] = [
        window,
        winter,
        override("unknown", "unknown"),
        override("disabled", "manual", unexpected="x"),
        override("wrong", "dates", **{"from": "invalid", "to": "bad"}),
        override("summer", "season", **{"from": "04-01", "to": "10-31"}),
        override("bad", "season", **{"from": "02-30", "to": "03-31"}),
        override("late", "season", **{"from": "12-26", "to": "12-26"}),
    ]
    manager.save(house, manager.revision)
    assert manager.schedules.state["layers"] == ["winter", "normal"]
    await advance(hass, freezer, 1)
    assert current(manager)["value"] == "away"
    assert current(manager)["until"] == "2026-12-25T12:01:00+00:00"
    await advance(hass, freezer, 1)
    assert current(manager)["value"] == "eco"
    await advance(hass, freezer, 719)
    assert manager.schedules.state["layers"] == ["winter", "late", "normal"]


async def test_february_29(hass, manager, freezer):
    house = empty_house()
    house["schedules"].insert(
        0, override("leap", "season", **{"from": "02-29", "to": "02-29"})
    )
    freezer.move_to("2028-02-28 23:59:00+00:00")
    manager.save(house, manager.revision)
    assert manager.schedules.state["layers"] == ["normal"]
    await advance(hass, freezer, 1)
    assert manager.schedules.state["layers"] == ["leap", "normal"]
    await advance(hass, freezer, 1440)
    assert manager.schedules.state["layers"] == ["normal"]


async def test_live_conditions(hass, manager, freezer):
    house = empty_house()
    house["groups"] = [group(areas=["office"])]
    house["areas"]["office"] = {
        "presence": {"sensors": ["binary_sensor.motion"], "clear_after": 2}
    }
    house["schedules"][:0] = [
        override("guests", "calendar", entity="calendar.events", contains="GUEST"),
        override("busy", "calendar", entity="calendar.events"),
        override("away", "nobody_home"),
        override("hot", "state", entity="sensor.weather", state="hot"),
        override("invalid", "state", entity="sensor.weather", state="unavailable"),
        override("here", "occupied", area="suite"),
        override("empty", "unoccupied", area="office"),
        override("missing", "unoccupied", area="missing"),
    ]
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert manager.schedules.state["layers"] == ["empty", "normal"]
    hass.states.async_set("binary_sensor.motion", "on")
    hass.states.async_set("calendar.events", "on", {"message": "Our guests"})
    hass.states.async_set("person.visitor", "away")
    hass.states.async_set("sensor.weather", "hot")
    await hass.async_block_till_done()
    assert manager.schedules.state["layers"] == [
        "guests",
        "busy",
        "away",
        "hot",
        "here",
        "normal",
    ]
    hass.states.async_set("binary_sensor.motion", "off")
    hass.states.async_set("calendar.events", "on", {"message": "Work"})
    hass.states.async_set("person.visitor", "home")
    hass.states.async_set("sensor.weather", "unavailable")
    await hass.async_block_till_done()
    assert manager.schedules.state["layers"] == ["busy", "hot", "here", "normal"]
    hass.states.async_set("person.visitor", "unknown")
    hass.states.async_set("sensor.weather", "cold")
    await hass.async_block_till_done()
    assert manager.schedules.state["layers"] == ["busy", "here", "normal"]
    await advance(hass, freezer, 2)
    assert manager.schedules.state["layers"] == ["busy", "empty", "normal"]


async def test_in_use_and_cycles(hass, manager, freezer):
    house = equipped_house()
    house["plugins"].append("in_use")
    house["groups"] = [group("first", ["office"]), group("second", ["office"])]
    house["areas"]["office"]["in_use"] = {"heating": "away", "shutters": 0}
    house["schedules"][-1]["rows"] = {
        "in_use": [
            row("first", part(0, 24, "on")),
            row("second", part(0, 24, "off")),
            row("office", part(12, 13, "on")),
        ]
    }
    cycle = override("loop", "in_use", area="office")
    cycle["rows"] = {
        "heating": [row(None, part(0, 24, "eco"))],
        "in_use": [row("office", part(0, 24, "off"))],
    }
    house["schedules"].insert(0, cycle)
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert current(manager, "shutters")["value"] == "0"
    assert current(manager)["reason"] == "not_in_use"
    assert current(manager)["layer"] is None
    assert hass.states.get("binary_sensor.office_in_use").state == "off"
    assert (
        hass.states.get(
            er.async_get(hass).async_get_entity_id(
                "binary_sensor", DOMAIN, "area_second_in_use"
            )
        ).state
        == "off"
    )
    await advance(hass, freezer, 1)
    assert current(manager)["value"] == "eco"
    assert hass.states.get("binary_sensor.office_in_use").state == "on"
    await advance(hass, freezer, 60)
    assert current(manager)["value"] == "away"
    house["plugins"].remove("in_use")
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert hass.states.get("binary_sensor.office_in_use") is None
    assert manager.schedules.state["layers"] == ["normal"]


async def test_an_area_out_of_use_follows_its_group(hass, manager):
    house = setup_house()
    house["plugins"].append("in_use")
    house["groups"] = [group("suite", ["office"])]
    house["areas"]["suite"] = {"in_use": {"heating": "away", "shutters": 10}}
    house["areas"]["office"]["in_use"] = {"shutters": 20}
    normal = house["schedules"][0]
    normal["rows"]["in_use"] = [row("suite", part(0, 24, "off"))]
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert (current(manager)["value"], current(manager)["reason"]) == (
        "away",
        "not_in_use",
    )
    assert current(manager, "shutters")["value"] == "20"


async def test_only_shows_areas_with_something_to_control(hass, manager):
    ar.async_get(hass).async_create("Cellar")
    house = setup_house()
    house["groups"] = [group("suite", ["office"])]
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert {item["area"] for item in manager.schedules.state["now"]} == {"office"}
    assert {day["area"] for day in manager.schedules.state["today"]} == {"office"}


async def test_switch(hass, manager, loaded):
    house = empty_house()
    house["schedules"].insert(0, override("guests", "manual"))
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    registry = er.async_get(hass)
    entity = registry.async_get_entity_id("switch", DOMAIN, "schedule_guests")
    assert hass.states.get(entity).state == "off"
    await hass.services.async_call(
        "switch", "turn_on", {"entity_id": entity}, blocking=True
    )
    await hass.async_block_till_done()
    assert manager.schedules.state["layers"] == ["guests", "normal"]
    assert await hass.config_entries.async_reload(loaded.entry_id)
    await hass.async_block_till_done()
    assert hass.states.get(entity).state == "on"
    house["schedules"][0]["name"] = "Visitors"
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert registry.async_get(entity).original_name == "Visitors"
    manager.save(empty_house(), manager.revision)
    await hass.async_block_till_done()
    assert not registry.async_get(entity)


async def test_edges_and_saves(hass, manager, freezer, loaded):
    calls = async_mock_service(hass, "cover", "set_cover_position")
    blind(hass)
    house = setup_house()
    manager.save(house, manager.revision)
    house["schedules"][0]["rows"]["shutters"][0]["week"][0]["parts"][0]["value"] = "10"
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert not calls
    await advance(hass, freezer, 1)
    assert [call.data["position"] for call in calls] == [80]
    blind(hass, "closed")
    await hass.async_block_till_done()
    assert await hass.config_entries.async_reload(loaded.entry_id)
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert len(calls) == 1


async def test_never_closes_behind_an_open_door(hass, manager, freezer):
    calls = async_mock_service(hass, "cover", "set_cover_position")
    house = setup_house()
    house["openings"][0] |= {"kind": "door", "contact": "binary_sensor.terrace"}
    hass.states.async_set("binary_sensor.terrace", "on")
    blind(hass, position=100)
    manager.save(house, manager.revision)
    await advance(hass, freezer, 60)
    assert not calls
    hass.states.async_set("binary_sensor.terrace", "off")
    await hass.async_block_till_done()
    assert [call.data["position"] for call in calls] == [80]


async def test_opens_behind_an_open_door(hass, manager, freezer):
    calls = async_mock_service(hass, "cover", "set_cover_position")
    house = setup_house()
    house["openings"][0] |= {"kind": "door", "contact": "binary_sensor.terrace"}
    hass.states.async_set("binary_sensor.terrace", "on")
    blind(hass, position=0)
    manager.save(house, manager.revision)
    await advance(hass, freezer, 1)
    assert [call.data["position"] for call in calls] == [80]


async def test_spares_a_shutter_that_is_already_there(hass, manager, freezer):
    calls = async_mock_service(hass, "cover", "set_cover_position")
    blind(hass, position=79)
    manager.save(setup_house(), manager.revision)
    await advance(hass, freezer, 1)
    assert not calls


@pytest.mark.parametrize("minutes", [0, 9, 10, 11])
async def test_missed_boundary(hass, manager, freezer, loaded, minutes):
    expected = int(minutes < 10)
    calls = async_mock_service(hass, "cover", "set_cover_position")
    blind(hass)
    manager.save(setup_house(), manager.revision)
    await hass.async_block_till_done()
    assert await hass.config_entries.async_unload(loaded.entry_id)
    await advance(hass, freezer, minutes + 1)
    assert not calls
    assert await hass.config_entries.async_setup(loaded.entry_id)
    await hass.async_block_till_done()
    assert len(calls) == expected
    assert await hass.config_entries.async_reload(loaded.entry_id)
    assert len(calls) == expected


@pytest.mark.parametrize(("minutes", "expected"), [(2, 1), (10, 0)])
async def test_unavailable(hass, manager, freezer, minutes, expected):
    calls = async_mock_service(hass, "cover", "set_cover_position")
    blind(hass, "unavailable")
    manager.save(setup_house(), manager.revision)
    await advance(hass, freezer, 1)
    assert not calls
    await advance(hass, freezer, minutes)
    blind(hass)
    await hass.async_block_till_done()
    assert len(calls) == expected
    blind(hass, "unavailable")
    blind(hass)
    await hass.async_block_till_done()
    assert len(calls) == expected


async def test_by_hand(hass, manager, freezer, loaded):
    calls = async_mock_service(hass, "climate", "set_preset_mode")
    thermostat(hass, "away")
    house = setup_house()
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert [call.data["preset_mode"] for call in calls] == ["ECO"]
    await advance(hass, freezer, 0.5)
    thermostat(hass, "eco", context=calls[0].context)
    await hass.async_block_till_done()
    assert current(manager)["reason"] == "schedule"
    await advance(hass, freezer, 0.5)
    assert calls[-1].data["preset_mode"] == "Comfort"
    thermostat(hass, "Comfort")
    await hass.async_block_till_done()
    assert current(manager)["reason"] == "schedule"
    thermostat(hass, "away")
    await hass.async_block_till_done()
    assert current(manager)["reason"] == "by_hand"
    assert current(manager)["value"] == "away"
    manager.save(house, manager.revision)
    assert await hass.config_entries.async_reload(loaded.entry_id)
    await advance(hass, freezer, 119)
    assert len(calls) == 2
    await advance(hass, freezer, 1)
    assert len(calls) == 3
    assert current(manager)["reason"] == "schedule"


async def test_a_change_before_there_is_a_schedule_is_not_kept(hass, manager):
    calls = async_mock_service(hass, "climate", "set_preset_mode")
    house = setup_house()
    schedules = house["schedules"]
    house["schedules"] = empty_house()["schedules"]
    thermostat(hass, "comfort")
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    thermostat(hass, "away")
    await hass.async_block_till_done()
    manager.save({**house, "schedules": schedules}, manager.revision)
    await hass.async_block_till_done()
    assert [call.data["preset_mode"] for call in calls] == ["ECO"]


async def test_missing_preset_and_no_feature(hass, manager):
    calls = async_mock_service(hass, "climate", "set_preset_mode")
    thermostat(hass, "away", features=0)
    house = setup_house()
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert not calls
    house["schedules"][-1]["rows"]["heating"] = [row(None, part(0, 24, "missing"))]
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert not calls
    assert {
        "kind": "preset_missing",
        "subject": CLIMATE,
        "area": "office",
    } in manager.snapshot()["hints"]


async def test_disabled_and_unload(hass, manager, loaded, freezer):
    calls = async_mock_service(hass, "climate", "set_preset_mode")
    shutters = async_mock_service(hass, "cover", "set_cover_position")
    thermostat(hass, "away")
    blind(hass)
    house = setup_house()
    house["plugins"].remove("schedules")
    manager.save(house, manager.revision)
    await advance(hass, freezer, 1)
    assert not calls
    assert not shutters
    assert await hass.config_entries.async_unload(loaded.entry_id)
    await advance(hass, freezer, 24 * 60)
    assert not calls
    assert not shutters


async def test_cold_start_and_manual_restore(hass, manager, loaded, freezer):
    heat = async_mock_service(hass, "climate", "set_preset_mode")
    shutters = async_mock_service(hass, "cover", "set_cover_position")
    thermostat(hass, "ECO")
    blind(hass)
    house = setup_house()
    house["schedules"].insert(0, override("guests", "manual"))
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    manager.schedules.set_manual("guests", enabled=True)
    thermostat(hass, "away")
    await hass.async_block_till_done()
    await advance(hass, freezer, 0.5)
    assert await hass.config_entries.async_unload(loaded.entry_id)
    await advance(hass, freezer, 2)
    fresh = AreaManager(hass)
    await fresh.async_load()
    fresh.schedules.start(hass)
    await hass.async_block_till_done()
    assert fresh.schedules.manual == {"guests"}
    assert current(fresh)["reason"] == "by_hand"
    assert not heat
    assert len(shutters) == 1
    fresh.schedules.stop()
    fresh = AreaManager(hass)
    await fresh.async_load()
    fresh.schedules.start(hass)
    await hass.async_block_till_done()
    assert len(shutters) == 1
    fresh.schedules.resume("heating", "office")
    await hass.async_block_till_done()
    assert heat[-1].data["preset_mode"] == "Comfort"
    fresh.schedules.stop()


@pytest.mark.parametrize(
    ("day", "expected"), [("2026-03-29", "comfort"), ("2026-10-25", "eco")]
)
async def test_clock_changes(hass, manager, freezer, day, expected):
    await hass.config.async_set_time_zone("Europe/Berlin")
    freezer.move_to(day + " 00:59:00+00:00")
    house = equipped_house()
    house["schedules"][0]["rows"] = {
        "heating": [row(None, part(0, 2.5, "eco"), part(2.5, 24, "comfort"))]
    }
    manager.save(house, manager.revision)
    assert current(manager)["value"] == ("eco" if expected == "comfort" else "comfort")
    await advance(hass, freezer, 1)
    assert current(manager)["value"] == expected
    await advance(hass, freezer, 30)
    assert current(manager)["value"] == "comfort"


async def test_sun_and_limits(hass, manager, freezer):
    house = equipped_house()
    dusk = {"at": 650, "sun": "sunset", "offset": 15, "not_after": 720}
    house["schedules"][0]["rows"] = {"shutters": [row(None, part(dusk, 24, "0"))]}
    with patch(
        "custom_components.room_panels.areas.timetable.get_astral_event_date",
        return_value=datetime(2026, 12, 25, 15, tzinfo=UTC),
    ):
        manager.save(house, manager.revision)
        assert current(manager, "shutters")["value"] is None
        await advance(hass, freezer, 1)
        assert current(manager, "shutters")["value"] == "0"


async def test_websocket(hass, manager, hass_ws_client):
    heat = async_mock_service(hass, "climate", "set_preset_mode")
    thermostat(hass, "ECO")
    house = setup_house()
    house["plugins"].append("in_use")
    house["areas"]["office"]["in_use"] = {"heating": "away"}
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    subscriber = await hass_ws_client(hass)
    await subscriber.send_json_auto_id({"type": PREFIX + "subscribe"})
    assert (await subscriber.receive_json())["success"]
    assert (await subscriber.receive_json())["event"] == manager.schedules.state
    thermostat(hass, "away")
    assert (await subscriber.receive_json())["event"] == manager.schedules.state
    assert current(manager)["reason"] == "by_hand"
    client = await hass_ws_client(hass)
    await client.send_json_auto_id(
        {"type": PREFIX + "resume", "kind": "heating", "area": "office"}
    )
    assert (await client.receive_json())["success"]
    assert (await subscriber.receive_json())["event"] == manager.schedules.state
    assert heat[-1].data["preset_mode"] == "ECO"
    draft = deepcopy(house)
    draft["areas"]["office"]["in_use"] = {"heating": "comfort"}
    draft["schedules"] = [layer("normal", row(None, part(0, 24, "off")), kind="in_use")]
    msg = {
        "type": PREFIX + "preview",
        "house": draft,
        "layers": ["normal"],
        "day": "2027-01-03",
    }
    await client.send_json_auto_id(msg)
    result = (await client.receive_json())["result"]
    assert next(bar for bar in result if bar["kind"] == "heating")["segments"] == [
        {"begin": 0, "end": 1440, "layer": None, "row": None, "value": "comfort"}
    ]
    assert current(manager)["value"] == "eco"
    for changes in (
        {"day": "bad"},
        {"house": {}},
        {"house": {**draft, "schedules": []}},
    ):
        await client.send_json_auto_id({**msg, **changes})
        assert (await client.receive_json())["error"]["code"] == "invalid"


async def test_admin_only(hass, loaded, hass_ws_client, hass_read_only_access_token):
    client = await hass_ws_client(hass, hass_read_only_access_token)
    for command, args in (
        ("subscribe", {}),
        ("resume", {"area": "office", "kind": "heating"}),
        ("preview", {"day": "2026-12-25", "house": {}}),
    ):
        await client.send_json_auto_id({"type": PREFIX + command, **args})
        assert (await client.receive_json())["error"]["code"] == "unauthorized"


@pytest.mark.parametrize(
    ("value", "action"),
    [
        ("0", "close_cover"),
        ("100", "open_cover"),
        ("50", None),
        ("-1", None),
        ("101", None),
        ("bad", None),
    ],
)
async def test_position_fallback(hass, manager, freezer, value, action):
    blind(hass, features=3)
    calls = {
        name: async_mock_service(hass, "cover", name)
        for name in ("open_cover", "close_cover", "set_cover_position")
    }
    house = setup_house()
    house["schedules"][0]["rows"]["shutters"] = [row(None, part(12, 24, value))]
    manager.save(house, manager.revision)
    await advance(hass, freezer, 1)
    assert [name for name, seen in calls.items() if seen] == (
        [action] if action else []
    )


async def test_unavailable_edge_discarded_after_edit(hass, manager, freezer):
    calls = async_mock_service(hass, "cover", "set_cover_position")
    blind(hass, "unavailable")
    house = setup_house()
    manager.save(house, manager.revision)
    await advance(hass, freezer, 1)
    house["schedules"][0]["rows"]["shutters"] = [row(None, part(0, 24, "100"))]
    manager.save(house, manager.revision)
    blind(hass)
    await hass.async_block_till_done()
    assert not calls


async def test_bridge_and_service_error(hass, manager, freezer, caplog):
    seen = []

    async def move(call):
        seen.append(call.data["entity_id"])
        if len(seen) == 1:
            raise RuntimeError

    hass.services.async_register("cover", "set_cover_position", move)
    blind(hass)
    hass.states.async_set("cover.second", "closed", {"supported_features": 4})
    house = setup_house()
    house["openings"][1]["shutter"] = "cover.second"
    manager.save(house, manager.revision)
    with patch("custom_components.room_panels.areas.commands.sleep") as pause:
        await advance(hass, freezer, 1)
    assert seen == [COVER, "cover.second"]
    assert caplog.text.count("Schedule failed to call") == 1
    pause.assert_awaited_once_with(pytest.approx(0.3))


async def test_manual_layer_edges_and_plugin_off(hass, manager):
    calls = async_mock_service(hass, "cover", "set_cover_position")
    blind(hass)
    house = setup_house()
    guests = override("guests", "manual")
    guests["rows"] = {"shutters": [row(None, part(0, 24, "75"))]}
    house["schedules"].insert(0, guests)
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    manager.schedules.set_manual("guests", enabled=True)
    await hass.async_block_till_done()
    assert [call.data["position"] for call in calls] == [75]
    house["plugins"].remove("schedules")
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert not er.async_get(hass).async_get_entity_id(
        "switch", DOMAIN, "schedule_guests"
    )
    assert len(calls) == 1


@pytest.mark.parametrize("seconds", [100, 689, 690])
async def test_offline_date_edge_to_the_second(hass, manager, loaded, freezer, seconds):
    calls = async_mock_service(hass, "cover", "set_cover_position")
    blind(hass)
    house = setup_house()
    house["schedules"][-1]["rows"]["shutters"] = [row(None, part(0, 24, "100"))]
    guests = override(
        "guests", "dates", **{"from": "2026-12-25T12:00:30", "to": "2026-12-25T14:00"}
    )
    guests["rows"] = {"shutters": [row(None, part(0, 24, "75"))]}
    house["schedules"].insert(0, guests)
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert await hass.config_entries.async_unload(loaded.entry_id)
    await advance(hass, freezer, seconds / 60)
    assert await hass.config_entries.async_setup(loaded.entry_id)
    await hass.async_block_till_done()
    assert len(calls) == int(seconds < 690)


async def test_disabled_layer_and_first_start(hass, manager, freezer, loaded):
    cover = async_mock_service(hass, "cover", "set_cover_position")
    heat = async_mock_service(hass, "climate", "set_preset_mode")
    blind(hass)
    thermostat(hass, "ECO")
    house = setup_house()
    guests = override("guests", "state", entity="input_boolean.guests", state="on")
    guests["is_enabled"] = False
    guests["rows"] = {"shutters": [row(None, part(0, 24, "100"))]}
    house["schedules"].insert(0, guests)
    manager.save(house, manager.revision)
    hass.states.async_set("input_boolean.guests", "on")
    await advance(hass, freezer, 0.5)
    assert manager.schedules.state["layers"] == ["normal"]
    assert await hass.config_entries.async_unload(loaded.entry_id)
    thermostat(hass, "away")
    fresh = AreaManager(hass)
    await fresh.async_load()
    fresh.schedules.start(hass)
    await hass.async_block_till_done()
    assert not cover
    assert [call.data["preset_mode"] for call in heat] == ["ECO"]
    fresh.schedules.stop()


async def test_remove_before_platform_adds_switch(hass, manager):
    house = empty_house()
    house["schedules"].insert(0, override("guests", "manual"))
    manager.save(house, manager.revision)
    manager.save(empty_house(), manager.revision)
    await hass.async_block_till_done()
    assert (
        er.async_get(hass).async_get_entity_id("switch", DOMAIN, "schedule_guests")
        is None
    )


async def door_house(hass, position=100, value="0"):
    house = setup_house()
    house["openings"][0] |= {"kind": "door", "contact": "binary_sensor.terrace"}
    parts = [part(0, 12, "50"), part(12, 24, value)]
    house["schedules"][-1]["rows"]["shutters"] = [row(None, *parts)]
    hass.states.async_set("binary_sensor.terrace", "on")
    blind(hass, position=position)
    return house


async def test_an_open_door_whose_contact_drops_out_stays_open(hass, manager, freezer):
    calls = async_mock_service(hass, "cover", "set_cover_position")
    manager.save(await door_house(hass), manager.revision)
    await advance(hass, freezer, 1)
    hass.states.async_set("binary_sensor.terrace", "unavailable")
    await hass.async_block_till_done()
    assert not calls
    hass.states.async_set("binary_sensor.terrace", "off")
    await hass.async_block_till_done()
    assert [call.data["position"] for call in calls] == [0]


async def test_opens_without_a_position_behind_an_open_door(hass, manager, freezer):
    calls = async_mock_service(hass, "cover", "open_cover")
    house = await door_house(hass, value="100")
    blind(hass, "closed", features=3)
    manager.save(house, manager.revision)
    await advance(hass, freezer, 1)
    assert len(calls) == 1


async def test_a_reload_repeats_what_was_still_waiting(hass, manager, loaded, freezer):
    calls = async_mock_service(hass, "cover", "set_cover_position")
    house = await door_house(hass)
    house["areas"]["office"]["presence"] = {"sensors": ["binary_sensor.motion"]}
    here = override("here", "occupied", area="office")
    here["rows"] = house["schedules"][-1]["rows"]
    house["schedules"] = [here, layer("normal", row(None, part(0, 24, "90")))]
    hass.states.async_set("binary_sensor.motion", "on")
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    await advance(hass, freezer, 1)
    assert await hass.config_entries.async_reload(loaded.entry_id)
    await hass.async_block_till_done()
    assert not calls
    hass.states.async_set("binary_sensor.terrace", "off")
    await hass.async_block_till_done()
    assert [call.data["position"] for call in calls] == [0]


async def test_a_reload_does_not_lose_queued_shutters(hass, manager, loaded, freezer):
    moved = []
    release = asyncio.Event()

    async def move(call):
        moved.append(call.data["entity_id"])
        await release.wait()

    hass.services.async_register("cover", "set_cover_position", move)
    house = setup_house()
    house["openings"][1]["shutter"] = "cover.second"
    for entity in (COVER, "cover.second"):
        hass.states.async_set(entity, "open", {"supported_features": 4})
    manager.save(house, manager.revision)
    freezer.tick(60)
    async_fire_time_changed(hass)
    for _ in range(20):
        await asyncio.sleep(0)
    assert len(moved) == 1
    release.set()
    with patch("custom_components.room_panels.areas.commands.sleep"):
        assert await hass.config_entries.async_reload(loaded.entry_id)
        await hass.async_block_till_done()
    assert sorted(moved) == [COVER, "cover.second"]


async def test_heating_catches_up_after_a_reload(hass, manager, loaded, freezer):
    calls = async_mock_service(hass, "climate", "set_preset_mode")
    thermostat(hass, "ECO")
    manager.save(setup_house(), manager.revision)
    await hass.async_block_till_done()
    assert await hass.config_entries.async_unload(loaded.entry_id)
    await advance(hass, freezer, 1)
    assert await hass.config_entries.async_setup(loaded.entry_id)
    await hass.async_block_till_done()
    assert [call.data["preset_mode"] for call in calls] == ["Comfort"]


async def test_heating_waits_as_long_as_it_takes(hass, manager, freezer):
    calls = async_mock_service(hass, "climate", "set_preset_mode")
    thermostat(hass, "ECO")
    manager.save(setup_house(), manager.revision)
    await hass.async_block_till_done()
    hass.states.async_set(CLIMATE, "unavailable")
    await advance(hass, freezer, 45)
    hass.states.async_set(CLIMATE, "heat", {"supported_features": 16})
    await hass.async_block_till_done()
    assert not calls
    thermostat(hass, "ECO")
    await hass.async_block_till_done()
    assert [call.data["preset_mode"] for call in calls] == ["Comfort"]


async def test_a_schedule_cannot_depend_on_what_it_moves(hass, manager):
    calls = async_mock_service(hass, "cover", "set_cover_position")
    house = setup_house()
    loop = override("loop", "state", entity=COVER, state="open")
    loop["rows"] = {"shutters": [row(None, part(0, 24, "0"))]}
    house["schedules"].insert(0, loop)
    blind(hass, "closed")
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    blind(hass, "open")
    await hass.async_block_till_done()
    assert manager.schedules.state["layers"] == ["normal"]
    assert not calls


async def test_dropouts_change_nothing(hass, manager):
    house = empty_house()
    house["schedules"][:0] = [
        override("away", "nobody_home"),
        override("busy", "calendar", entity="calendar.events"),
    ]
    hass.states.async_set("person.visitor", "not_home")
    hass.states.async_set("calendar.events", "on")
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert manager.schedules.state["layers"] == ["away", "busy", "normal"]
    hass.states.async_set("person.visitor", "unavailable")
    hass.states.async_remove("calendar.events")
    await hass.async_block_till_done()
    assert manager.schedules.state["layers"] == ["away", "busy", "normal"]
    house["schedules"][1]["condition"]["options"]["entity"] = "calendar.other"
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert manager.schedules.state["layers"] == ["away", "normal"]


async def test_turning_it_further_extends_a_change_by_hand(hass, manager, freezer):
    async_mock_service(hass, "climate", "set_preset_mode")

    def turned(temperature):
        presets = {"preset_modes": ["eco", "comfort"], "preset_mode": "none"}
        attributes = {"supported_features": 16, "temperature": temperature, **presets}
        hass.states.async_set(CLIMATE, "heat", attributes)

    thermostat(hass, "ECO")
    manager.save(setup_house(), manager.revision)
    await hass.async_block_till_done()
    turned(22)
    await advance(hass, freezer, 110)
    assert current(manager)["reason"] == "by_hand"
    turned(23)
    await advance(hass, freezer, 30)
    assert current(manager)["reason"] == "by_hand"


async def test_in_use_is_decided_layer_by_layer(hass, manager):
    house = equipped_house()
    house["plugins"].append("in_use")
    house["groups"] = [group("suite", ["office"]), group("upstairs", ["office"])]
    away = override("away", "manual")
    away["rows"] = {"in_use": [row(None, part(0, 24, "off"), without=["office"])]}
    house["schedules"].insert(0, away)
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    manager.schedules.set_manual("away", enabled=True)
    assert manager.schedules.in_use == {
        "office": True,
        "suite": False,
        "upstairs": False,
    }
    away["rows"]["in_use"] = [
        row("suite", part(8, 10, "on")),
        row("upstairs", part(0, 24, "off")),
    ]
    house["schedules"][-1]["rows"]["in_use"] = [row("office", part(0, 24, "on"))]
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert manager.schedules.in_use["office"] is False


async def test_a_waiting_door_is_not_written_down_again_and_again(
    hass, manager, freezer, hass_storage
):
    async_mock_service(hass, "cover", "set_cover_position")
    house = await door_house(hass)
    house["schedules"].insert(0, override("away", "nobody_home"))
    hass.states.async_set("person.visitor", "home", {"latitude": 1})
    manager.save(house, manager.revision)
    await advance(hass, freezer, 1)
    written = hass_storage["room_panels.schedules"]
    with patch.object(manager.schedules, "_run") as run:
        hass.states.async_set("person.visitor", "home", {"latitude": 2})
        await hass.async_block_till_done()
        run.assert_not_called()
    freezer.tick(1)
    hass.states.async_set("person.visitor", "work")
    await hass.async_block_till_done()
    assert hass_storage["room_panels.schedules"] == written


@pytest.mark.parametrize("dropout", ["unavailable", None])
async def test_remembers_an_open_door_while_nothing_waits(
    hass, manager, freezer, dropout
):
    calls = async_mock_service(hass, "cover", "set_cover_position")
    house = await door_house(hass)
    hass.states.async_set("binary_sensor.terrace", "off")
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    hass.states.async_set("binary_sensor.terrace", "on")
    await hass.async_block_till_done()
    if dropout:
        hass.states.async_set("binary_sensor.terrace", dropout)
    else:
        hass.states.async_remove("binary_sensor.terrace")
    await advance(hass, freezer, 1)
    assert not calls


async def test_somebody_at_home_ends_nobody_home(hass, manager):
    house = empty_house()
    house["schedules"].insert(0, override("away", "nobody_home"))
    for person in ("one", "two"):
        hass.states.async_set(f"person.{person}", "not_home")
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    hass.states.async_set("person.one", "unavailable")
    hass.states.async_set("person.two", "home")
    await hass.async_block_till_done()
    assert manager.schedules.state["layers"] == ["normal"]


@pytest.mark.parametrize(("user", "expected"), [("somebody", 0), (None, 1)])
async def test_another_target_without_another_preset(
    hass, manager, freezer, user, expected
):
    calls = async_mock_service(hass, "climate", "set_preset_mode")

    def turned(temperature, context=None):
        presets = {"preset_modes": ["eco", "comfort"], "preset_mode": "eco"}
        attributes = {"supported_features": 16, "temperature": temperature, **presets}
        hass.states.async_set(CLIMATE, "heat", attributes, context=context)

    turned(18)
    manager.save(setup_house(), manager.revision)
    await hass.async_block_till_done()
    turned(21, Context(user_id=user))
    await advance(hass, freezer, 1)
    assert len(calls) == expected


async def test_a_waiting_command_does_not_outlive_another_one(
    hass, manager, loaded, freezer
):
    calls = async_mock_service(hass, "cover", "set_cover_position")
    house = await door_house(hass)
    parts = [part(0, 12, "50"), part(12, 13, "0"), part(13, 14, "100")]
    parts.append(part(14, 24, "0"))
    house["schedules"][-1]["rows"]["shutters"] = [row(None, *parts)]
    manager.save(house, manager.revision)
    await advance(hass, freezer, 1)
    assert await hass.config_entries.async_unload(loaded.entry_id)
    await advance(hass, freezer, 180)
    hass.states.async_set("binary_sensor.terrace", "off")
    assert await hass.config_entries.async_setup(loaded.entry_id)
    await hass.async_block_till_done()
    assert not calls


async def test_a_waiting_command_survives_a_short_restart(
    hass, manager, loaded, freezer
):
    calls = async_mock_service(hass, "cover", "set_cover_position")
    manager.save(await door_house(hass), manager.revision)
    await advance(hass, freezer, 60)
    assert await hass.config_entries.async_unload(loaded.entry_id)
    await advance(hass, freezer, 30)
    hass.states.async_set("binary_sensor.terrace", "off")
    assert await hass.config_entries.async_setup(loaded.entry_id)
    await hass.async_block_till_done()
    assert [call.data["position"] for call in calls] == [0]


async def test_catches_up_on_a_change_back(hass, manager, loaded, freezer):
    calls = async_mock_service(hass, "cover", "set_cover_position")
    blind(hass, position=50)
    house = setup_house()
    parts = [part(0, 12, "0"), part(12, 13, "100"), part(13, 24, "0")]
    house["schedules"][-1]["rows"]["shutters"] = [row(None, *parts)]
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert await hass.config_entries.async_unload(loaded.entry_id)
    await advance(hass, freezer, 62)
    assert await hass.config_entries.async_setup(loaded.entry_id)
    await hass.async_block_till_done()
    assert [call.data["position"] for call in calls] == [0]


async def test_a_condition_ends_once_schedules_move_its_entity(hass, manager):
    house = setup_house()
    openings, house["openings"] = house["openings"], []
    house["schedules"].insert(0, override("loop", "state", entity=COVER, state="open"))
    blind(hass)
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert manager.schedules.state["layers"] == ["loop", "normal"]
    manager.save({**house, "openings": openings}, manager.revision)
    await hass.async_block_till_done()
    assert manager.schedules.state["layers"] == ["normal"]


async def test_waits_until_a_shutter_knows_what_it_can_do(hass, manager, freezer):
    calls = async_mock_service(hass, "cover", "set_cover_position")
    hass.states.async_set(COVER, "open")
    manager.save(setup_house(), manager.revision)
    await advance(hass, freezer, 1)
    assert not calls
    blind(hass)
    await hass.async_block_till_done()
    assert len(calls) == 1


async def test_saving_does_not_repeat_a_slow_command(hass, manager, freezer):
    sent = []
    release = asyncio.Event()

    async def slow(call):
        sent.append(call.data["preset_mode"])
        await release.wait()

    hass.services.async_register("climate", "set_preset_mode", slow)
    thermostat(hass, "away")
    house = setup_house()
    manager.save(house, manager.revision)
    for _ in range(20):
        await asyncio.sleep(0)
    house["schedules"][-1]["name"] = "Usual"
    manager.save(house, manager.revision)
    for _ in range(20):
        await asyncio.sleep(0)
    release.set()
    await hass.async_block_till_done()
    assert sent == ["ECO"]


async def test_a_preview_follows_the_conditions_of_the_day(hass, manager):
    house = setup_house()
    times = {"from": "2026-12-26T12:00", "to": "2026-12-26T13:00"}
    dates = override("dates", "dates", **times)
    dates["rows"] = {"heating": [row("office", part(0, 24, "away"))]}
    house["schedules"].insert(0, dates)
    [heating, _] = manager.schedules.preview(house, None, date(2026, 12, 26))
    assert [(s["begin"], s["value"], s["row"]) for s in heating["segments"]] == [
        (0, "eco", None),
        (720, "away", "office"),
        (780, "comfort", None),
    ]


async def test_a_restart_does_not_make_an_old_page_look_current(hass, manager):
    stale = manager.revision
    manager.save(setup_house(), stale)
    current_revision = manager.revision
    await hass.async_block_till_done()
    restarted = AreaManager(hass)
    restarted._store.house = manager.snapshot()["house"]  # noqa: SLF001
    assert restarted.revision == current_revision
    with pytest.raises(ConflictError):
        restarted.save(empty_house(), stale)
