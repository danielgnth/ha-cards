"""Integration tests for the sources and visibility of room sections."""

from copy import deepcopy
from dataclasses import replace
from datetime import datetime
import json
from unittest.mock import patch

import pytest

from custom_components.room_panels.areas.house.migration import migrate
from custom_components.room_panels.areas.house.store import empty_house
from custom_components.room_panels.areas.manager import DATA_AREAS
from custom_components.room_panels.rooms.bindings import Bindings, shown
from custom_components.room_panels.rooms.models import RoomConfig, SectionConfig
from custom_components.room_panels.rooms.payload import House, async_room_payload
from custom_components.room_panels.rooms.registry import DATA_REGISTRY
from custom_components.room_panels.rooms.store import clean_config, migrate_room
from custom_components.room_panels.rooms.suggestions import async_suggest_room, sources
from homeassistant.helpers import area_registry as ar, entity_registry as er
from homeassistant.util import dt as dt_util

from .test_websocket import subscribe


def section(kind, **settings):
    return {"id": kind, "kind": kind, "column": "left", **settings}


@pytest.fixture
async def house(hass, loaded):
    areas = ar.async_get(hass)
    hass.states.async_set("sensor.warmth", "21", {"device_class": "temperature"})
    areas.async_create("Study", temperature_entity_id="sensor.warmth")
    areas.async_create("Hall")
    data = empty_house()
    data["areas"] = {
        "study": {
            "lights": [
                {"entity": "light.one", "name": "One"},
                {"entity": "light.two", "icon": "mdi:desk"},
            ],
            "heating": {"climate": "climate.study"},
        },
        "hall": {
            "lights": [{"entity": "light.hall"}],
            "heating": {"climate": "climate.hall"},
        },
    }
    data["groups"] = [
        {"id": "both", "areas": ["study", "hall"], "name": "Both", "icon": None}
    ]
    data["openings"] = [
        {
            "id": key,
            "area": "study",
            "kind": "window",
            "shutter": f"cover.{key}",
            "contact": f"binary_sensor.{key}",
            "is_double": True,
            "second_contact": f"binary_sensor.other_{key}",
            "place": {
                "room": "study",
                "side": "top",
                "at": float(i + 1) * 2,
                "width": 1.0,
            },
        }
        for i, key in enumerate(["west", "east"])
    ]
    data["plans"] = [
        {
            "id": "floor",
            "name": "Floor",
            "floor": None,
            "rooms": [
                {
                    "id": key,
                    "area": key,
                    "x": i * 8.0,
                    "y": 0.0,
                    "width": 8.0,
                    "height": 6.0,
                    "is_outdoors": key == "yard",
                }
                for i, key in enumerate(["study", "hall", "yard"])
            ],
            "items": [
                {"x": x, "y": 2.0, "entity": f"light.{key}"}
                for key, x in [
                    ("one", 1.0),
                    ("two", 3.0),
                    ("hall", 10.0),
                    ("yard", 18.0),
                ]
            ],
        }
    ]
    manager = hass.data[DATA_AREAS]
    manager.save(migrate(hass, data, empty_house()), manager.revision)
    await hass.async_block_till_done()
    return manager


async def test_full_width_separates_columns(hass, house):
    config = clean_config(
        {
            "sections": [
                section("covers", column="right", areas=["study"]),
                section("lights", areas=["study"]),
                section("climate", column="full", areas=["study"]),
                section("lights", id="other", column="right", areas=["hall"]),
                section("lights", id="last", areas=["study"]),
            ]
        }
    )
    room = Bindings(hass).bind(RoomConfig.from_config("example", "Example", config))
    sent = await async_room_payload(
        hass, hass.data[DATA_REGISTRY].icons, room, House([], {}), "test"
    )
    assert [(s["kind"], s["column"]) for s in sent["sections"]] == [
        ("lights", "left"),
        ("covers", "right"),
        ("climate", "full"),
        ("lights", "left"),
        ("lights", "right"),
    ]


async def test_a_whole_plan_shows_what_is_in_no_room(hass, house):
    snapshot = house.snapshot()["house"]
    yard = next(p for p in snapshot["plans"] if p["building"] is None)
    lamp = {"id": "lamp", "kind": "light", "entity": "light.lamp", "x": 90, "y": 90}
    plans = [
        {**p, "items": [*p["items"], lamp]} if p is yard else p
        for p in snapshot["plans"]
    ]
    house.save({**snapshot, "plans": plans}, house.revision)
    config = clean_config(
        {
            "sections": [
                section("plan", plan="floor", outdoors=True),
                section("plan", id="area", plan=yard["id"], areas=["yard"]),
            ]
        }
    )
    room = Bindings(hass).bind(RoomConfig.from_config("example", "Example", config))
    everything, area = room.sections
    assert [i.entity for i in everything.items] == ["light.yard", "light.lamp"]
    assert [i.entity for i in area.items] == ["light.yard"]


async def test_a_building_is_shown_with_what_is_around_it(hass, house):
    snapshot = deepcopy(house.snapshot()["house"])
    yard = next(p for p in snapshot["plans"] if p["building"] is None)
    yard["items"].append(
        {"id": "far", "kind": "light", "entity": "light.far", "x": 90, "y": 90}
    )
    yard["walls"] = [
        {
            "id": "fence",
            "kind": "fence",
            "begin": {"x": 0, "y": 5},
            "end": {"x": 60, "y": 5},
        }
    ]
    snapshot["openings"] += [
        {
            "id": key,
            "area": None,
            "kind": "door",
            "contact": f"binary_sensor.{key}",
            "place": {
                "plan": yard["id"],
                "wall": "fence",
                "at": at,
                "width": 1.0,
                "side": "left",
            },
        }
        for key, at in (("near_gate", 5.0), ("far_gate", 50.0))
    ]
    building = snapshot["buildings"][0]["id"]
    house.save(snapshot, house.revision)
    outside = next(p for p in sources(hass, house.snapshot())["plans"] if p["outdoors"])
    assert [b["id"] for b in outside["buildings"]] == [building]

    def bind():
        config = clean_config(
            {
                "sections": [
                    section("plan", plan=yard["id"], building=building),
                    section("plan", id="gone", plan=yard["id"], building="gone"),
                ]
            }
        )
        room = RoomConfig.from_config("example", "Example", config)
        (only,) = Bindings(hass).bind(room).sections
        return only

    shown = bind()
    assert shown.content["close_up"] == {
        "name": snapshot["buildings"][0]["name"],
        "x": -2.5,
        "y": -2.5,
        "width": 13.0,
        "height": 8.0,
    }
    assert [i.entity for i in shown.items] == ["light.yard"]
    plan = shown.content["house"]["plans"][0]
    assert {p["x"] for p in plan["rooms"][0]["outline"]} == {8.0, 10.5}
    sent = json.dumps(shown.content)
    assert "binary_sensor.near_gate" in sent
    assert "far" not in sent

    # Turned upright, the house no longer reaches the yard.
    turned = deepcopy(house.snapshot()["house"])
    turned["buildings"][0].update(angle=90, pivot={"x": 0, "y": 0})
    house.save(turned, house.revision)
    shown = bind()
    box = shown.content["close_up"]
    assert box["x"] == pytest.approx(-5.5)
    assert (box["width"], box["height"]) == pytest.approx((8, 13))
    assert not shown.items
    assert not shown.content["areas"]


async def test_lamps_on_one_switch_are_one_light(hass, house):
    snapshot = house.snapshot()["house"]
    yard = next(p for p in snapshot["plans"] if p["building"] is None)
    lamps = [
        {"id": f"lamp{x}", "kind": "light", "entity": "switch.lamps", "x": x, "y": 90}
        for x in (90, 91)
    ]
    plans = [
        {**p, "items": [*p["items"], *lamps]} if p is yard else p
        for p in snapshot["plans"]
    ]
    house.save({**snapshot, "plans": plans}, house.revision)
    config = clean_config({"sections": [section("plan", plan="", outdoors=True)]})
    room = Bindings(hass).bind(RoomConfig.from_config("example", "Example", config))
    (shown,) = room.sections
    assert [i.entity for i in shown.items] == ["light.yard", "switch.lamps"]
    plans = shown.content["house"]["plans"]
    entities = [i["entity"] for plan in plans for i in plan["items"]]
    assert entities.count("switch.lamps") == 2


async def test_without_presence_no_detector_is_sent(hass, house):
    snapshot = house.snapshot()["house"]
    yard = next(p for p in snapshot["plans"] if p["building"] is None)
    radar = {
        "id": "radar",
        "kind": "presence",
        "entity": "binary_sensor.radar",
        "x": 90,
        "y": 90,
        "targets": [{"x": "sensor.x", "y": "sensor.y"}],
    }
    plans = [
        {**p, "items": [*p["items"], radar]} if p is yard else p
        for p in snapshot["plans"]
    ]
    plan = section("plan", plan="", outdoors=True)
    config = clean_config({"sections": [plan]})

    def kinds(plugins: list[str]) -> set[str]:
        changed = {**snapshot, "plans": plans, "plugins": plugins}
        house.save(changed, house.revision)
        room = Bindings(hass).bind(RoomConfig.from_config("example", "E", config))
        shown = next(s for s in room.sections if s.kind == "plan")
        return {i["kind"] for p in shown.content["house"]["plans"] for i in p["items"]}

    assert "presence" in kinds([*{*snapshot["plugins"], "presence"}])
    assert "presence" not in kinds([p for p in snapshot["plugins"] if p != "presence"])


async def test_area_items_and_permissions(hass, house):
    registry = er.async_get(hass)
    scene = registry.async_get_or_create("scene", "test", "evening")
    registry.async_update_entity(scene.entity_id, area_id="study")
    suggestion = async_suggest_room(hass, "study")
    assert [s["kind"] for s in suggestion["sections"]] == [
        "scenes",
        "lights",
        "covers",
        "climate",
    ]
    assert all(
        s["areas"] == ["study"] and "items" not in s for s in suggestion["sections"]
    )
    config = clean_config(
        {
            "sections": [
                section(
                    "lights",
                    areas=["both", "study"],
                    items=[
                        {"entity": "light.two", "name": "Desk"},
                        {"entity": "light.extra"},
                    ],
                    hidden=["light.one"],
                ),
                section("climate", areas=["study", "hall"]),
                section("covers", areas=["study"]),
                section("plan", plan="floor", areas=["study"]),
                section("plan", id="outside", plan="floor", outdoors=True),
            ]
        }
    )
    room = Bindings(hass).bind(RoomConfig.from_config("example", "Example", config))
    lights, study, hall, covers, plan, outside = room.sections
    assert [i.entity for i in lights.items] == [
        "light.two",
        "light.extra",
        "light.hall",
    ]
    assert (lights.items[0].name, lights.items[0].icon) == ("Desk", "mdi:desk")
    assert (study.name, study.temperature, hall.name) == (
        "Study",
        "sensor.warmth",
        "Hall",
    )
    assert covers.cover_targets == ("cover.west", "cover.east")
    assert [i.entity for i in plan.items] == ["light.one", "light.two"]
    assert [i.entity for i in outside.items] == ["light.yard"]
    visible = room.visible_to(lambda entity: entity in ("light.two", "cover.east"))
    sent = await async_room_payload(
        hass, hass.data[DATA_REGISTRY].icons, visible, House([], {}), "test"
    )
    assert [s["kind"] for s in sent["sections"]] == ["lights", "covers", "plan", "plan"]
    for forbidden in (
        "sensor.warmth",
        "climate.study",
        "light.one",
        "light.hall",
        "light.extra",
        "cover.west",
        "binary_sensor.east",
        "binary_sensor.other_east",
        "light.yard",
    ):
        assert forbidden not in json.dumps(sent)
    sent_plan = sent["sections"][2]["content"]["house"]
    assert list(sent_plan["areas"]) == ["study"]
    assert "schedules" not in sent_plan
    assert "presets" not in sent_plan
    assert len(sent_plan["plans"][0]["rooms"]) == 1
    assert len(plan.content["house"]["plans"][0]["items"]) == 2


async def test_live_area_and_condition_updates(hass, house, loaded, hass_ws_client):
    config = {
        "name": "Test",
        "sections": [
            section(
                "lights",
                areas=["study"],
                when="state",
                entity="input_boolean.show",
                state="on",
            ),
            section("climate", areas=["study"]),
        ],
    }
    hass.config_entries.async_update_entry(loaded, data={"rooms": {"test": config}})
    await hass.async_block_till_done()
    client = await hass_ws_client(hass)

    async def update():
        await hass.async_block_till_done()
        return (await client.receive_json(timeout=3))["event"]["room"]["sections"]

    initial = await subscribe(client, "test")
    assert [s["kind"] for s in initial["sections"]] == ["climate"]
    hass.states.async_set("input_boolean.show", "on")
    blocks = await update()
    assert len(blocks[0]["lights"]) == 2
    assert "input_boolean.show" not in json.dumps(blocks)
    data = deepcopy(house.snapshot()["house"])
    data["areas"]["study"]["lights"].append({"entity": "light.new"})
    house.save(data, house.revision)
    assert (await update())[0]["lights"][-1]["entity"] == "light.new"
    ar.async_get(hass).async_update("study", name="Office")
    assert (await update())[1]["name"] == "Office"
    hass.states.async_set("input_boolean.show", "off")
    assert [s["kind"] for s in await update()] == ["climate"]


async def test_conditions_and_inversion(hass, house):
    def check(s, expected):
        assert shown(hass, s, lambda _: True) is expected
        assert shown(hass, replace(s, inverted=True), lambda _: True) is not expected

    base = SectionConfig("a", "lights", "left")
    assert shown(hass, replace(base, inverted=True), lambda _: True)
    hass.states.async_set("sun.sun", "below_horizon")
    check(replace(base, when="dark"), expected=True)
    for metric in ("occupied",):
        entity = er.async_get(hass).async_get_or_create(
            "binary_sensor", "room_panels", f"area_study_{metric}"
        )
        hass.states.async_set(entity.entity_id, "on")
        check(replace(base, when=metric, condition_area="study"), expected=True)
        hass.states.async_set(entity.entity_id, "off")
        check(replace(base, when=metric, condition_area="study"), expected=False)
    for hour, expected in [(22, True), (1, True), (6, False), (12, False)]:
        with patch.object(
            dt_util,
            "now",
            return_value=datetime(2026, 1, 1, hour, tzinfo=dt_util.DEFAULT_TIME_ZONE),
        ):
            check(replace(base, when="time", start="22:00", end="06:00"), expected)


async def test_plans_have_the_icons_of_their_entities(
    hass, house, loaded, hass_ws_client
):
    data = deepcopy(house.snapshot()["house"])
    data["plans"][0]["items"] = [
        {"id": "a", "kind": "light", "entity": "switch.lamp", "x": 1, "y": 1},
        {"id": "b", "kind": "camera", "entity": "camera.door", "x": 1, "y": 1},
        {"id": "c", "kind": "light", "entity": "light.plain", "x": 1, "y": 1},
    ]
    house.save(data, house.revision)
    hass.states.async_set("switch.lamp", "on", {"icon": "mdi:lamp"})
    hass.states.async_set("camera.door", "idle", {"icon": "mdi:doorbell-video"})
    config = {"name": "Test", "sections": [section("plan", plan="floor")]}
    hass.config_entries.async_update_entry(loaded, data={"rooms": {"test": config}})
    await hass.async_block_till_done()
    client = await hass_ws_client(hass)
    await client.send_json_auto_id(
        {"type": "room_panels/icons", "icons": ["mdi:lamp", "mdi:none-of-these"]}
    )
    icons = (await client.receive_json())["result"]
    assert list(icons) == ["mdi:lamp"]
    [plan] = (await subscribe(client, "test"))["sections"]
    assert set(plan["icons"]) == {"switch.lamp", "camera.door"}
    assert plan["icons"]["switch.lamp"] == icons["mdi:lamp"]


async def test_displays_decide_about_their_width(hass, house, loaded, hass_ws_client):
    lamp = {"items": [{"entity": "light.one"}], "when": "wide"}
    config = {
        "name": "Test",
        "sections": [
            section("lights", id="big", **lamp),
            section("lights", id="small", inverted=True, **lamp),
            section("lights", id="any", items=lamp["items"]),
        ],
    }
    hass.config_entries.async_update_entry(loaded, data={"rooms": {"test": config}})
    await hass.async_block_till_done()
    sent = (await subscribe(await hass_ws_client(hass), "test"))["sections"]
    assert [s.get("only") for s in sent] == ["wide", "narrow", None]


async def test_a_plan_says_whether_it_is_whole(hass, house):
    plans = [
        section("plan", id="all", plan="floor"),
        section("plan", id="one", plan="floor", areas=["study"]),
    ]
    room = RoomConfig.from_config("test", "Test", clean_config({"sections": plans}))
    contents = [s.content["is_whole"] for s in Bindings(hass).bind(room).sections]
    assert contents == [True, False]


def test_unreleased_plan_does_not_prevent_migration():
    migrated = migrate_room({"plan": {}, "scenes": [{"entity": "scene.a"}]})
    assert clean_config(migrated)["sections"] == [
        section("scenes", id="scenes-0", items=[{"entity": "scene.a"}])
    ]


async def test_heating_group_follows_member_order_and_keeps_each_sensor(hass, house):
    config = clean_config(
        {
            "sections": [
                section(
                    "climate",
                    areas=["both", "hall"],
                    items=[{"entity": "climate.hall", "accent": [5, 6, 7]}],
                ),
                section(
                    "lights",
                    areas=["study"],
                    items=[{"entity": "light.one", "accent": [1, 2, 3]}],
                ),
            ]
        }
    )
    room = Bindings(hass).bind(RoomConfig.from_config("example", "Example", config))
    sent = await async_room_payload(
        hass, hass.data[DATA_REGISTRY].icons, room, House([], {}), "test"
    )
    hall, study, lights = sent["sections"]
    assert hall["name"] == "Hall"
    assert hall["climate"]["accent"] == "rgb(5, 6, 7)"
    assert hall["temperature"] is None
    assert study["name"] == "Study"
    assert study["temperature"] == "sensor.warmth"
    assert lights["lights"][0]["accent"] == "rgb(1, 2, 3)"
    by_id = {a["id"]: a for a in sources(hass, house.snapshot())["areas"]}
    assert by_id["both"]["members"] == ["study", "hall"]
    assert "members" not in by_id["study"]


def test_time_picker_accepts_zero_seconds():
    config = clean_config(
        {"sections": [section("lights", when="time", start="22:00:00", end="05:00")]}
    )
    assert config["sections"][0]["start"] == "22:00"


async def test_a_section_appears_with_the_first_sensor_of_its_area(
    hass, house, loaded, hass_ws_client
):
    lights = section("lights", areas=["study"], when="occupied", condition_area="study")
    config = {"name": "Test", "sections": [lights]}
    hass.config_entries.async_update_entry(loaded, data={"rooms": {"test": config}})
    await hass.async_block_till_done()
    client = await hass_ws_client(hass)
    assert (await subscribe(client, "test"))["sections"] == []
    hass.states.async_set("binary_sensor.motion", "on")
    data = deepcopy(house.snapshot()["house"])
    data["areas"]["study"]["presence"] = {"sensors": ["binary_sensor.motion"]}
    house.save(data, house.revision)
    await hass.async_block_till_done()
    sent = (await client.receive_json(timeout=3))["event"]["room"]["sections"]
    assert [s["kind"] for s in sent] == ["lights"]


async def test_nested_radar_and_tracker_permissions(hass, house):
    data = deepcopy(house.snapshot()["house"])
    data["areas"]["study"]["heating"]["presets"] = {"private": 21}
    data["trackers"] = [
        {"entity": "sensor.watch", "name": "Watch", "id": "watch", "icon": None}
    ]
    floor = data["plans"][0]
    floor["items"].extend(
        [
            {
                "id": "radar",
                "kind": "presence",
                "x": 0.5,
                "y": 1.0,
                "entity": "binary_sensor.radar",
                "targets": [{"x": "sensor.x", "y": "sensor.y"}],
            },
            {"id": "unassigned", "kind": "light", "x": 1, "y": 1, "entity": None},
        ]
    )
    house.save(data, house.revision)
    config = clean_config(
        {
            "sections": [
                section("plan", plan="floor", areas=["study"]),
                section("plan", id="outside", plan="outdoors", outdoors=True),
            ]
        }
    )
    room = Bindings(hass).bind(RoomConfig.from_config("example", "Example", config))
    study, outer = room.visible_to(
        lambda e: e not in {"sensor.x", "sensor.watch"}
    ).sections
    content = study.content["house"]
    assert content["trackers"] == []
    assert content["areas"]["study"]["heating"] == {"climate": "climate.study"}
    assert content["plans"][0]["items"][-1]["targets"] == []
    assert all(i["entity"] for i in content["plans"][0]["items"])
    assert "sensor.y" not in json.dumps(content)
    assert room.sections[0].content["house"]["trackers"] == data["trackers"]
    garden, silhouette = outer.content["house"]["plans"]
    assert garden["building"] is None
    assert silhouette["walls"]
    assert not silhouette["rooms"]
    assert not silhouette["items"]
    assert len(outer.content["house"]["openings"]) == 2
    assert not any(
        "contact" in opening or "second_contact" in opening or "shutter" in opening
        for opening in outer.content["house"]["openings"]
    )
