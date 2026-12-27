"""Better Areas storage, commands and live devices."""

from datetime import timedelta
import json
from pathlib import Path
from typing import get_args, is_typeddict

import probatio
import pytest
from pytest_homeassistant_custom_component.common import (
    async_fire_time_changed,
    async_mock_load_restore_state_from_storage,
)

from custom_components.room_panels.areas.house.geometry import (
    blank_plan,
    borders,
    host,
    outdoors,
)
from custom_components.room_panels.areas.house.model import House
from custom_components.room_panels.areas.house.store import (
    INVALID,
    KEY,
    SCHEMAS,
    HouseStore,
    checked_house,
    empty_house,
)
from custom_components.room_panels.areas.manager import DATA_AREAS
from custom_components.room_panels.areas.plugins.base import (
    Plugin,
    Plugins,
    Summary,
    Target,
)
from custom_components.room_panels.areas.plugins.lights import Lights
from custom_components.room_panels.areas.plugins.presence import Presence
from custom_components.room_panels.const import DOMAIN
from homeassistant.helpers import (
    area_registry as ar,
    device_registry as dr,
    entity_registry as er,
    floor_registry as fr,
    restore_state,
)

PREFIX = "room_panels/areas/"


def test_every_stored_field_is_checked():
    def visit(annotation):
        if is_typeddict(annotation):
            schema = SCHEMAS[annotation]
            assert {str(key) for key in schema} == annotation.__annotations__.keys()
            for field in annotation.__annotations__.values():
                visit(field)
        for arg in get_args(annotation):
            visit(arg)

    visit(House)


def test_empty_house():
    house = checked_house(empty_house())
    assert house["plugins"] == [
        "lights",
        "heating",
        "openings",
        "presence",
        "schedules",
    ]
    [normal] = house["schedules"]
    assert normal["id"] == "normal"
    assert normal["condition"] is None
    house["plugins"].extend(["alarm"])
    assert checked_house(house) == house


def group(key="suite", areas=("office", "bath")):
    return {"id": key, "name": "Suite", "areas": list(areas), "icon": None}


NORMAL = empty_house()["schedules"][0]
OVERRIDE = {**NORMAL, "id": "winter", "condition": {"kind": "season", "options": {}}}


@pytest.mark.parametrize(
    "changes",
    [
        {"groups": [group(), group()]},
        {"groups": [group(), group("other", ["suite"])]},
        {"plugins": ["lights", "lights"]},
        {"plugins": ["bogus"]},
        {"schedules": [NORMAL, {**NORMAL, "id": "other"}]},
        {"schedules": [NORMAL, OVERRIDE]},
        {"schedules": [{**NORMAL, "rows": {"bad": []}}]},
        {"areas": {"unknown": {"presence": {"clear_after": True}}}},
        {"areas": {"unknown": {"presence": {"sensors": ["bad"]}}}},
        {"areas": {"unknown": {"lights": [{"entity": "light.a", "extra": True}]}}},
        {
            "openings": [
                {
                    "id": "door",
                    "kind": "door",
                    "area": "room",
                    "place": {"room": "missing", "side": "top", "at": 1, "width": 2},
                }
            ]
        },
    ],
)
def test_bad_houses(changes):
    with pytest.raises(probatio.Invalid):
        checked_house({**empty_house(), **changes})


def test_broken_plugin_does_not_stop_others(caplog):
    class Broken(Plugin):
        key = "openings"

        def contribute(self, *_args):
            raise RuntimeError

    plugins = Plugins(Broken(), Lights(), Presence())
    plugins.observe(empty_house())
    area = {"id": "office", "occupancy": "binary_sensor.motion"}
    settings = plugins.modify(area, {"lights": [{"entity": "light.desk"}]})
    assert list(
        plugins.contribute(Target("office", "Office"), {"office": settings})
    ) == [
        Summary("lights_on", {"light.desk": 0}),
        Summary("occupied", {"binary_sensor.motion": 5}),
    ]
    assert "plugin openings failed" in caplog.text


@pytest.fixture
async def manager(hass, loaded):
    return hass.data[DATA_AREAS]


async def advance(hass, freezer, minutes):
    freezer.tick(timedelta(minutes=minutes))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()


async def test_storage_and_renames(hass, manager, freezer):
    registry = er.async_get(hass)
    lamp = registry.async_get_or_create(
        "light", "test", "lamp", suggested_object_id="lamp"
    )
    house = empty_house()
    house["areas"] = {
        "gone": {
            "lights": [{"entity": lamp.entity_id, "name": lamp.entity_id}],
            "heating": {"climate": "climate.missing"},
        }
    }
    house["plans"] = [
        {
            **outdoors([]),
            "id": "ground",
            "floor": None,
            "name": "Ground",
            "rooms": [],
            "items": [
                {
                    "id": "lamp",
                    "kind": "light",
                    "x": 1,
                    "y": 1,
                    "entity": lamp.entity_id,
                }
            ],
        }
    ]
    house["openings"] = [{"id": "window", "kind": "window", "area": "gone"}]
    manager.save(house, manager.revision)
    registry.async_update_entity(lamp.entity_id, new_entity_id="light.renamed")
    await hass.async_block_till_done()
    snapshot = manager.snapshot()
    assert snapshot["revision"] == manager.revision
    assert {hint["kind"] for hint in snapshot["hints"]} == {
        "without_area",
        "entity_missing",
        "contact_missing",
    }
    changed = snapshot["house"]
    assert changed["plans"][0]["items"][0]["entity"] == "light.renamed"
    assert changed["areas"]["gone"]["lights"] == [
        {"entity": "light.renamed", "name": "light.lamp"}
    ]
    await advance(hass, freezer, 1)
    store = HouseStore(hass)
    await store.async_load()
    assert store.house == changed


async def test_a_damaged_house_is_put_aside(hass, hass_storage, caplog):
    damaged = {"plugins": ["unknown"]}
    hass_storage[KEY] = {"version": 1, "key": KEY, "data": damaged}
    store = HouseStore(hass)
    await store.async_load()
    assert store.house == empty_house()
    assert hass_storage[INVALID]["data"] == damaged
    assert "put aside" in caplog.text


async def test_only_what_matters_is_reported(hass, manager):
    house = empty_house()
    office = ar.async_get(hass).async_create("Office")
    hass.states.async_set("light.desk", "on")
    house["areas"] = {office.id: {"lights": [{"entity": "light.desk"}]}}
    house["openings"] = [{"id": "door", "kind": "door", "area": office.id}]
    manager.save(house, manager.revision)
    assert manager.snapshot()["hints"] == []
    house["plans"] = [plan_with(office.id)]
    manager.save(house, manager.revision)
    assert [hint["kind"] for hint in manager.snapshot()["hints"]] == [
        "light_not_placed"
    ]


def plan_with(area):
    room = {
        "id": "room",
        "area": area,
        "kind": "room",
        "outline": [{"x": x, "y": y} for x, y in [(0, 0), (1, 0), (1, 1)]],
    }
    return {**outdoors([]), "rooms": [room]}


def entity(hass, key):
    domain = "binary_sensor" if key.endswith("_occupied") else "sensor"
    return er.async_get(hass).async_get_entity_id(domain, DOMAIN, "area_" + key)


def state(hass, key):
    return hass.states.get(entity(hass, key)).state


async def test_live_devices(hass, manager, loaded):
    registry = ar.async_get(hass)
    office = registry.async_create("Office")
    registry.async_create("Empty")
    hass.states.async_set("light.desk", "on")
    hass.states.async_set("binary_sensor.window", "off")
    house = empty_house()
    house["areas"][office.id] = {"lights": [{"entity": "light.desk"}]}
    house["openings"] = [
        {
            "id": "window",
            "kind": "window",
            "area": office.id,
            "contact": "binary_sensor.window",
        }
    ]
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    devices = dr.async_get(hass)
    [device] = dr.async_entries_for_config_entry(devices, loaded.entry_id)
    assert device.identifiers == {(DOMAIN, "area_office")}
    assert device.entry_type == dr.DeviceEntryType.SERVICE
    assert device.area_id == office.id
    assert device.name == office.name
    assert state(hass, "office_lights_on") == "1"
    assert state(hass, "office_openings_open") == "0"
    hass.states.async_set("binary_sensor.window", "on")
    hass.states.async_set("light.desk", "off")
    registry.async_update(office.id, name="Study")
    await hass.async_block_till_done()
    assert state(hass, "office_lights_on") == "0"
    assert state(hass, "office_openings_open") == "1"
    assert devices.async_get(device.id).name == "Study"
    house["plugins"].remove("lights")
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert entity(hass, "office_lights_on") is None
    assert state(hass, "office_openings_open") == "1"
    manager.save(empty_house(), manager.revision)
    await hass.async_block_till_done()
    assert not dr.async_entries_for_config_entry(devices, loaded.entry_id)
    assert not er.async_entries_for_config_entry(er.async_get(hass), loaded.entry_id)


async def test_group_means_and_occupancy(hass, manager, freezer):
    house = empty_house()
    for name, value, delay in (("Office", 20, 1), ("Bath", 24, 5)):
        key = name.lower()
        temp = f"sensor.{key}_temp"
        humidity = f"sensor.{key}_humidity"
        hass.states.async_set(
            temp,
            str(value),
            {"device_class": "temperature", "unit_of_measurement": "°C"},
        )
        hass.states.async_set(
            humidity,
            str(value * 2),
            {"device_class": "humidity", "unit_of_measurement": "%"},
        )
        ar.async_get(hass).async_create(
            name, temperature_entity_id=temp, humidity_entity_id=humidity
        )
        house["areas"][key] = {
            "presence": {"sensors": [f"media_player.{key}"], "clear_after": delay}
        }
    house["groups"] = [group()]
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert float(state(hass, "suite_temperature")) == 22
    assert float(state(hass, "suite_humidity")) == 44
    hass.states.async_set("sensor.bath_temp", "unavailable")
    hass.states.async_set("media_player.office", "playing")
    await hass.async_block_till_done()
    assert float(state(hass, "suite_temperature")) == 20
    assert state(hass, "suite_occupied") == "on"
    assert state(hass, "bath_occupied") == "off"
    hass.states.async_set("media_player.office", "off")
    await hass.async_block_till_done()
    await advance(hass, freezer, 2)
    assert state(hass, "suite_occupied") == "off"
    hass.states.async_set("media_player.bath", "home")
    await hass.async_block_till_done()
    assert state(hass, "suite_occupied") == "on"


@pytest.mark.parametrize("active", [True, False])
async def test_restart_counts_time_offline(hass, manager, loaded, freezer, active):
    ar.async_get(hass).async_create("Office")
    house = empty_house()
    house["areas"]["office"] = {"presence": {"sensors": ["binary_sensor.motion"]}}
    hass.states.async_set("binary_sensor.motion", "on")
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    if not active:
        hass.states.async_set("binary_sensor.motion", "off")
        await hass.async_block_till_done()
    await advance(hass, freezer, 2)
    assert state(hass, "office_occupied") == "on"
    await restore_state.async_get(hass).async_dump_states()
    assert await hass.config_entries.async_unload(loaded.entry_id)
    hass.states.async_set("binary_sensor.motion", "off")
    await advance(hass, freezer, 2)
    await async_mock_load_restore_state_from_storage(hass)
    assert await hass.config_entries.async_setup(loaded.entry_id)
    await hass.async_block_till_done()
    assert state(hass, "office_occupied") == "on"
    await advance(hass, freezer, 2)
    assert state(hass, "office_occupied") == ("on" if active else "off")
    await advance(hass, freezer, 2)
    assert state(hass, "office_occupied") == "off"
    assert (
        len(er.async_entries_for_config_entry(er.async_get(hass), loaded.entry_id)) == 1
    )


async def test_self_references(hass, manager):
    ar.async_get(hass).async_create("Office")
    house = empty_house()
    house["areas"]["office"] = {"presence": {"sensors": ["binary_sensor.motion"]}}
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    own = entity(hass, "office_occupied")
    assert own
    assert not manager.suggest("office")
    house["areas"]["office"]["presence"]["sensors"] = [own]
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert entity(hass, "office_occupied") is None


async def test_commands(hass, hass_ws_client, manager):
    subscriber = await hass_ws_client(hass)
    await subscriber.send_json_auto_id({"type": PREFIX + "subscribe"})
    assert (await subscriber.receive_json())["success"]
    assert (await subscriber.receive_json())["event"] == manager.snapshot()
    floor = fr.async_get(hass).async_create("Ground", level=0)
    area = ar.async_get(hass).async_create("Office", floor_id=floor.floor_id)
    snapshot = (await subscriber.receive_json())["event"]
    assert snapshot["areas"][0]["floor"] == floor.floor_id
    assert snapshot["floors"][0]["level"] == 0
    registry = er.async_get(hass)
    lamp = registry.async_get_or_create(
        "light", "test", "lamp", suggested_object_id="lamp"
    )
    registry.async_update_entity(lamp.entity_id, area_id=area.id)
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": PREFIX + "suggest", "area": area.id})
    assert (await client.receive_json())["result"] == {
        "lights": [{"entity": lamp.entity_id}]
    }
    save = {
        "type": PREFIX + "save",
        "revision": snapshot["revision"],
        "house": {**empty_house(), "alarm": "alarm_control_panel.home"},
    }
    await client.send_json_auto_id(save)
    result = (await client.receive_json())["result"]
    assert result == {"revision": manager.revision, "surroundings": 0}
    assert (await subscriber.receive_json())["event"]["revision"] == manager.revision
    await client.send_json_auto_id(save)
    assert (await client.receive_json())["error"]["code"] == "conflict"
    await client.send_json_auto_id({**save, "revision": manager.revision, "house": {}})
    response = await client.receive_json()
    assert response["error"]["code"] == "invalid"
    assert response["error"]["message"]


async def test_admin_only(hass, loaded, hass_ws_client, hass_read_only_access_token):
    client = await hass_ws_client(hass, hass_read_only_access_token)
    for command, args in (
        ("subscribe", {}),
        ("save", {"house": {}, "revision": 0}),
        ("suggest", {"area": "office"}),
    ):
        await client.send_json_auto_id({"type": PREFIX + command, **args})
        assert (await client.receive_json())["error"]["code"] == "unauthorized"


async def test_rebind_and_reload(hass, manager, loaded):
    registry = ar.async_get(hass)
    office = registry.async_create("Office")
    house = empty_house()
    house["areas"]["office"] = {"lights": [{"entity": "light.first"}]}
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    original = entity(hass, "office_lights_on")
    house["areas"]["office"]["lights"] = [{"entity": "light.second"}]
    manager.save(house, manager.revision)
    hass.states.async_set("light.first", "on")
    await hass.async_block_till_done()
    assert state(hass, "office_lights_on") == "0"
    assert await hass.config_entries.async_reload(loaded.entry_id)
    hass.states.async_set("light.second", "on")
    await hass.async_block_till_done()
    assert state(hass, "office_lights_on") == "1"
    assert entity(hass, "office_lights_on") == original
    assert (
        len(er.async_entries_for_config_entry(er.async_get(hass), loaded.entry_id)) == 1
    )
    registry.async_delete(office.id)
    await hass.async_block_till_done()
    assert entity(hass, "office_lights_on") is None
    assert manager.snapshot()["house"] == house
    registry.async_create("Office")
    await hass.async_block_till_done()
    assert state(hass, "office_lights_on") == "1"


async def test_save_again_before_platform_adds_the_entity(hass, manager, loaded):
    ar.async_get(hass).async_create("Office")
    house = empty_house()
    house["areas"]["office"] = {"lights": [{"entity": "light.desk"}]}
    manager.save(house, manager.revision)
    manager.save(empty_house(), manager.revision)
    await hass.async_block_till_done()
    assert not er.async_entries_for_config_entry(er.async_get(hass), loaded.entry_id)
    assert not dr.async_entries_for_config_entry(dr.async_get(hass), loaded.entry_id)


async def test_device_assignment_updates_hints(hass, manager, loaded):
    office = ar.async_get(hass).async_create("Office")
    registry = dr.async_get(hass)
    device = registry.async_get_or_create(
        config_entry_id=loaded.entry_id, identifiers={("test", "office")}
    )
    lamp = er.async_get(hass).async_get_or_create(
        "light", "test", "lamp", device_id=device.id, config_entry=loaded
    )
    house = empty_house()
    house["areas"]["office"] = {"lights": [{"entity": lamp.entity_id}]}
    house["plans"] = [plan_with("office")]
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    assert {hint["kind"] for hint in manager.snapshot()["hints"]} == {
        "without_area",
        "light_not_placed",
    }
    changes = []
    stop = manager.listen(lambda: changes.append(manager.snapshot()))
    registry.async_update_device(device.id, area_id=office.id)
    await hass.async_block_till_done()
    stop()
    [snapshot] = changes
    assert [hint["kind"] for hint in snapshot["hints"]] == ["light_not_placed"]
    assert manager.suggest(office.id) == {"lights": [{"entity": lamp.entity_id}]}


def test_schedules_check_nested_rows():
    house = empty_house()
    row = {
        "target": None,
        "except_areas": ["missing"],
        "week": [
            {
                "days": [0, 1],
                "parts": [
                    {
                        "begin": {
                            "at": 360,
                            "sun": "sunrise",
                            "offset": 15,
                            "not_before": 330,
                        },
                        "end": {"at": 1440},
                        "value": "comfort",
                    }
                ],
            }
        ],
    }
    house["schedules"] = [{**OVERRIDE, "rows": {"heating": [row]}}, NORMAL]
    assert checked_house(house) == house
    row["week"][0]["parts"][0]["end"]["at"] = 1441
    with pytest.raises(probatio.Invalid, match="at"):
        checked_house(house)


async def test_suggest_presence_and_respect_disabled_plugins(hass, manager):
    area = ar.async_get(hass).async_create("Office")
    registry = er.async_get(hass)
    motion = registry.async_get_or_create(
        "binary_sensor", "test", "motion", original_device_class="motion"
    )
    registry.async_update_entity(motion.entity_id, area_id=area.id)
    assert manager.suggest(area.id) == {"presence": {"sensors": [motion.entity_id]}}
    house = empty_house()
    house["plugins"].remove("presence")
    manager.save(house, manager.revision)
    assert not manager.suggest(area.id)


async def test_occupancy_uses_the_most_recent_signal(hass, manager, freezer):
    ar.async_get(hass).async_create("Office")
    house = empty_house()
    house["areas"]["office"] = {
        "presence": {"sensors": ["binary_sensor.motion", "person.guest"]}
    }
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    for source, value in (("binary_sensor.motion", "on"), ("person.guest", "home")):
        hass.states.async_set(source, value)
        await hass.async_block_till_done()
        hass.states.async_set(source, "off")
        await hass.async_block_till_done()
        await advance(hass, freezer, 4)
        assert state(hass, "office_occupied") == "on"
    await advance(hass, freezer, 2)
    assert state(hass, "office_occupied") == "off"


async def test_import_without_chauffage(hass, manager, hass_ws_client):
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "room_panels/areas/schedules/import"})
    answer = await client.receive_json()
    assert answer["error"]["code"] == "not_found"


async def test_migrate_partial_edges_and_outdoors(hass, hass_storage):
    old = empty_house()
    old["plugins"].append("in_use")
    old["areas"]["a"] = {"in_use": {"heating": "away"}}
    old["schedules"].insert(
        0, {**OVERRIDE, "condition": {"kind": "in_use", "options": {}}}
    )
    old["schedules"][-1]["rows"]["in_use"] = []
    old["plans"] = [
        {
            "id": "floor",
            "name": "Floor",
            "floor": None,
            "rooms": [
                {
                    "id": key,
                    "area": key,
                    "x": x,
                    "y": y,
                    "width": 6,
                    "height": 6,
                    "is_outdoors": key == "terrace",
                }
                for key, x, y in [("a", 0, 0), ("b", 6, 2), ("terrace", 0, 6)]
            ],
            "items": [{"x": 2, "y": 8, "reach": 4, "entity": "light.garden"}],
        }
    ]
    old["openings"] = [
        {
            "id": "door",
            "kind": "door",
            "area": "a",
            "place": {"room": "a", "side": "right", "at": 4, "width": 2},
        }
    ]
    hass_storage[KEY] = {"version": 1, "key": KEY, "data": old}
    store = HouseStore(hass)
    await store.async_load()
    house = store.house
    assert hass_storage[KEY]["version"] == 2
    floor, garden = house["plans"]
    [shared] = [w for w in floor["walls"] if w["kind"] == "inner"]
    assert shared["begin"] == {"x": 3, "y": 1}
    assert shared["end"] == {"x": 3, "y": 3}
    assert house["openings"][0]["place"] == {
        "wall": shared["id"],
        "plan": "floor",
        "at": 1,
        "side": "right",
        "width": 1,
    }
    assert garden["items"][0]["reach"] == 2
    assert garden["rooms"][0]["kind"] == "terrace"
    assert house["areas"] == {"a": {}}
    assert house["schedules"] == [NORMAL]


async def test_tracker_without_motion(hass, loaded, freezer):
    area = ar.async_get(hass).async_create("Small Office", aliases={"Blue Room"})
    manager = hass.data[DATA_AREAS]
    house = empty_house()
    house["trackers"] = [
        {"id": "watch", "name": "Watch", "icon": None, "entity": "sensor.watch_area"}
    ]
    house["areas"][area.id] = {"presence": {"clear_after": 1}}
    manager.save(house, manager.revision)
    await hass.async_block_till_done()
    for location in ("BLUE_ROOM", "Small Office", area.id):
        hass.states.async_set("sensor.watch_area", location)
        await hass.async_block_till_done()
        assert hass.states.is_state("binary_sensor.small_office_occupied", "on")
        hass.states.async_set("sensor.watch_area", "home")
        await hass.async_block_till_done()
        assert hass.states.is_state("binary_sensor.small_office_occupied", "on")
        await advance(hass, freezer, 2)
        assert hass.states.is_state("binary_sensor.small_office_occupied", "off")


@pytest.mark.parametrize(
    "changes",
    [
        {"by_hand": {"minutes": 4, "end": "duration"}},
        {"by_hand": {"minutes": 10081, "end": "earlier"}},
        {"presets": {"eco": float("inf")}},
        {"areas": {"a": {"heating": {"presets": {"eco": 101}}}}},
        {"plans": [outdoors([]), {**outdoors([]), "id": "another"}]},
        {"plans": [{**outdoors([]), "building": "missing"}]},
        {
            "plans": [
                {
                    **outdoors([]),
                    "rooms": [
                        {
                            "id": "room",
                            "kind": "room",
                            "area": None,
                            "outline": [{"x": 0, "y": 0}] * 2,
                        }
                    ],
                }
            ]
        },
        {"plans": [{**outdoors([]), "height": float("nan")}]},
        {
            "trackers": [
                {"id": "watch", "name": "", "icon": None, "entity": "sensor.area"}
            ]
            * 2
        },
    ],
)
def test_house_constraints(changes):
    with pytest.raises(probatio.Invalid):
        checked_house({**empty_house(), **changes})


def test_concave_and_overlapping_rooms():
    def room(name, outline):
        return {
            "id": name,
            "kind": "room",
            "area": None,
            "outline": [{"x": x, "y": y} for x, y in outline],
        }

    plan = outdoors([])
    big = room("big", [(0, 0), (6, 0), (6, 6), (0, 6)])
    small = room("small", [(0, 0), (4, 0), (4, 2), (2, 2), (2, 4), (0, 4)])
    plan["rooms"] = [small, big]
    assert host(plan, 1, 3) == small
    assert host(plan, 3, 3) == big
    assert host(plan, 8, 2) is None


def test_a_window_in_a_slanted_wall_borders_its_room():
    """The corners of a room are rounded, and a third of a metre never fits."""
    plan = blank_plan("ground", "Ground floor", None, 0)
    begin, end = {"x": 0.0, "y": 0.0}, {"x": 10 / 3, "y": 4.7}
    plan["walls"] = [{"id": "slanted", "kind": "outer", "begin": begin, "end": end}]
    corners = [begin, {"x": 3.333, "y": 4.7}, {"x": 0.0, "y": 4.7}]
    plan["rooms"] = [{"id": "attic", "kind": "room", "area": None, "outline": corners}]
    place = {"plan": "ground", "wall": "slanted", "at": 3.1, "width": 1, "side": "left"}
    assert borders(plan, plan["rooms"], place)
    assert not borders(plan, [], place)


def test_accepts_what_the_editor_draws():
    """Written by `plan-edits.test.ts` from hundreds of random edits."""
    path = Path(__file__).parent / "drawn-houses.json"
    houses = json.loads(path.read_text())
    assert houses
    for house in houses:
        assert checked_house(house) == house


def test_ground_and_heights_are_kept():
    garden = {
        **outdoors([]),
        "ground": [{"id": "g", "x": 1.0, "y": 2.0, "height": -1.5, "reach": 8.0}],
        "rooms": [
            {
                "id": "lawn",
                "kind": "lawn",
                "area": None,
                "outline": [{"x": x, "y": y} for x, y in [(0, 0), (9, 0), (9, 9)]],
                "elevation": -1.4,
                "slope": 3,
            }
        ],
    }
    building = {"id": "house", "name": "House", "kind": "house", "elevation": 0.3}
    house = {**empty_house(), "plans": [garden], "buildings": [building]}
    assert checked_house(house)["plans"] == [garden]
    assert checked_house(house)["buildings"] == [building]
    twice = {**garden, "ground": garden["ground"] * 2}
    with pytest.raises(probatio.Invalid):
        checked_house({**house, "plans": [twice]})


async def test_chimneys_of_every_floor_become_one(hass, hass_storage):
    house = json.loads((Path(__file__).parent / "house-2.2.json").read_text())
    building = house["buildings"][0]
    building.pop("roof", None)
    floors = [p for p in house["plans"] if p["building"] == building["id"]]
    size = {"width": 0.5, "depth": 0.7, "angle": 360}
    for i, plan in enumerate(floors):
        chimney = {"kind": "chimney", "y": 2, **size}
        plan["objects"].append({**chimney, "id": f"old{i}", "x": 3 + i / 10})
    floors[0]["objects"].append(
        {"id": "other", "kind": "chimney", "x": 7, "y": 2, **size}
    )
    hass_storage[KEY] = {"version": 2, "minor_version": 2, "key": KEY, "data": house}
    store = HouseStore(hass)
    await store.async_load()
    loaded = next(b for b in store.house["buildings"] if b["id"] == building["id"])
    parts = [p for p in loaded["roof"]["parts"] if p["kind"] == "chimney"]
    assert [(p["id"], p["x"], p["depth"], p["angle"]) for p in parts] == [
        ("old0", 3, 0.7, 0),
        ("other", 7, 0.7, 0),
    ]
    objects = [o["kind"] for p in store.house["plans"] for o in p["objects"]]
    assert "chimney" not in objects
    assert checked_house(store.house) == store.house


@pytest.mark.parametrize("version", ["2.1", "2.2", "2.3"])
async def test_whatever_was_drawn_stays(hass, hass_storage, version):
    """These files are what older versions have stored. They must never be changed.

    Add one for each new minor version instead.
    """
    path = Path(__file__).parent / f"house-{version}.json"
    house = json.loads(path.read_text())
    major, minor = map(int, version.split("."))
    hass_storage[KEY] = {
        "version": major,
        "minor_version": minor,
        "key": KEY,
        "data": json.loads(path.read_text()),
    }
    store = HouseStore(hass)
    await store.async_load()
    loaded = store.house
    assert checked_house(loaded) == loaded
    for key, value in house.items():
        if key != "plans":
            assert loaded[key] == value
    for plan, before in zip(loaded["plans"], house["plans"], strict=True):
        assert len(plan["rooms"]) == len(before["rooms"])
        kept = [w for w in before["walls"] if w["kind"] != "railing"]
        assert [w for w in plan["walls"] if w["kind"] != "railing"] == kept
        for key in ("items", "objects", "roofs"):
            assert plan[key] == before[key]
    balcony = next(
        r for p in loaded["plans"] for r in p["rooms"] if r["kind"] == "balcony"
    )
    assert balcony["railing"] == {"2.1": "bars"}.get(version, "glass")
    assert loaded["north"] == house.get("north", 0)
