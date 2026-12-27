"""Tests for the commands of the editor."""

import pytest

from custom_components.room_panels.areas.manager import DATA_AREAS
from custom_components.room_panels.rooms.registry import DATA_REGISTRY
from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry as ar, entity_registry as er


@pytest.fixture
async def call(hass: HomeAssistant, loaded, hass_ws_client):
    client = await hass_ws_client(hass)

    async def send(command: str, **data):
        await client.send_json_auto_id(
            {"type": f"room_panels/editor/{command}", **data}
        )
        response = await client.receive_json()
        await hass.async_block_till_done()
        return response

    return send


async def test_adds_changes_and_removes_rooms(call, loaded) -> None:
    lights = [{"entity": "light.desk", "name": "", "icon": None}]
    base = {"id": "a", "kind": "lights", "column": "left"}
    config = {"sections": [{**base, "name": "", "items": lights}]}
    result = await call("save", name=" Büro ", config=config)
    assert result["result"]["slug"] == "buro"
    # The answer is what is stored now.
    assert result["result"]["rooms"] == (await call("load"))["result"]["rooms"]
    rooms = {room["slug"]: room for room in result["result"]["rooms"]}
    assert rooms["buro"] == {
        "slug": "buro",
        "name": "Büro",
        # Cleared fields are not stored.
        "config": {"sections": [{**base, "items": [{"entity": "light.desk"}]}]},
    }

    await call("save", slug="living_room", name="Lounge", config={"links": ["buro"]})
    rooms = {room["slug"]: room for room in (await call("load"))["result"]["rooms"]}
    # The address stays, and what is not sent is gone.
    assert rooms["living_room"]["name"] == "Lounge"
    assert "sections" not in rooms["living_room"]["config"]

    # Not a room, or no longer.
    await call("save", slug="living_room", name="A", config={"links": ["x", "buro"]})
    await call("save_defaults", defaults={"links": ["x"]})
    stored = (await call("load"))["result"]
    configs = {room["slug"]: room["config"] for room in stored["rooms"]}
    assert configs["living_room"]["links"] == ["buro"]
    assert stored["defaults"]["links"] == []

    await call("delete", slug="buro")
    [room] = (await call("load"))["result"]["rooms"]
    assert room["config"]["links"] == []


async def test_remembers_what_was_removed(call) -> None:
    await call("save", slug="living_room", name="A", config={"ignored": ["switch.a"]})
    [room] = (await call("load"))["result"]["rooms"]
    assert room["config"]["ignored"] == ["switch.a"]


async def test_rooms_follow_the_defaults_unless_they_set_their_own(
    hass: HomeAssistant, call, loaded
) -> None:
    def rooms():
        return hass.data[DATA_REGISTRY].rooms

    defaults = (await call("load"))["result"]["defaults"]
    assert (defaults["section_spacing"], defaults["clock"]) == (12, False)
    await call("save", name="Garden", config={})
    await call(
        "save",
        name="Office",
        config={"links": [], "section_spacing": 30, "language": "system"},
    )
    changed = {
        **defaults,
        "clock": True,
        "language": "de",
        "section_spacing": 0,
        "button_size": 48,
        "links": ["garden"],
        "climate_presets": ["eco"],
    }
    assert (await call("save_defaults", defaults=changed))["success"]
    assert (await call("load"))["result"]["defaults"] == {
        **changed,
    }

    living_room, office = rooms()["living_room"], rooms()["office"]
    assert (living_room.clock, living_room.section_spacing) == (True, 0)
    assert (living_room.button_size, living_room.tab_size) == (48, 36)

    assert living_room.climate_presets == ("eco",)
    # Set to none, which is not the same as not set.
    assert (office.clock, office.section_spacing, office.links) == (True, 30, ())

    # A group that a room has is its own as a whole.
    voice = {**changed, "tts_engine": "tts.global"}
    assert (await call("save_defaults", defaults=voice))["success"]
    await call("save", slug="office", name="Office", config={"announce": True})
    assert rooms()["living_room"].tts_engine == "tts.global"
    assert rooms()["office"].tts_engine is None
    await call("save", slug="office", name="Office", config={"language": "system"})

    # Home Assistant's own language can be chosen in spite of the default.
    assert (living_room.language, office.language) == ("de", "system")
    assert hass.data[DATA_REGISTRY].language == "de"

    # A tab never opens the room it is on.
    registry = hass.data[DATA_REGISTRY]
    assert [link.slug for link in registry.linked_from(living_room)] == ["garden"]
    assert registry.linked_from(rooms()["garden"]) == []

    # Rooms that follow the defaults still do so after another room was deleted.
    await call("delete", slug="garden")
    assert (await call("load"))["result"]["defaults"]["links"] == []
    stored = {
        room["slug"]: room["config"] for room in (await call("load"))["result"]["rooms"]
    }
    assert "links" not in stored["living_room"]


@pytest.mark.parametrize(
    "defaults",
    [
        {"section_spacing": -1},
        {"top_spacing": 999},
        {"button_size": 4},
        {"heating": [{"climate": "a.b"}]},
        {"language": "xx"},
    ],
)
async def test_refuses_unusable_defaults(call, loaded, defaults) -> None:
    before = dict(loaded.data)
    error = (await call("save_defaults", defaults=defaults))["error"]
    assert error["code"] == "invalid"
    assert dict(loaded.data) == before


@pytest.mark.parametrize(
    ("data", "code"),
    [
        ({"name": " ", "config": {}}, "name_missing"),
        ({"name": "living ROOM", "config": {}}, "name_taken"),
        ({"slug": "gone", "name": "A", "config": {}}, "room_missing"),
        ({"name": "A", "config": {"heating": [{"climate": "nonsense"}]}}, "invalid"),
        ({"name": "A", "config": {"unknown": 1}}, "invalid"),
        (
            {
                "name": "A",
                "config": {"sections": [{"id": "a", "kind": "bad", "column": "left"}]},
            },
            "invalid",
        ),
        (
            {
                "name": "A",
                "config": {
                    "sections": [
                        {
                            "id": "a",
                            "kind": "covers",
                            "column": "left",
                            "cover_actions": [{"entity": "lock.a"}],
                        }
                    ]
                },
            },
            "invalid",
        ),
        (
            {
                "name": "A",
                "config": {
                    "sections": [{"id": "a", "kind": "status", "column": "left"}] * 2
                },
            },
            "invalid",
        ),
    ],
)
async def test_refuses_unusable_rooms(call, loaded, data, code) -> None:
    before = dict(loaded.data)
    assert (await call("save", **data))["error"]["code"] == code
    assert dict(loaded.data) == before


async def test_previews_without_saving(hass: HomeAssistant, call, loaded) -> None:
    before = dict(loaded.data)
    hass.states.async_set("sensor.a", "20")
    area = ar.async_get(hass).async_create("Office")
    config = {
        "area": area.id,
        "sections": [
            {
                "kind": "scenes",
                "column": "left",
                "id": "a",
                "items": [
                    {"entity": "scene.a", "icon": "mdi:sofa", "color": [1, 2, 3]}
                ],
            }
        ],
        "links": ["living_room"],
        "clock": True,
    }
    room = (
        await call(
            "preview",
            name="New",
            config=config,
            defaults={"clock": False, "popup_spacing": 40},
        )
    )["result"]
    assert (room["slug"], room["name"]) == ("room preview", "New")
    assert room["sections"][0]["scenes"][0]["color"] == "rgb(1, 2, 3)"
    assert room["sections"][0]["scenes"][0]["icon"].startswith("M")
    assert room["links"][0]["name"] == "Living room"
    assert (room["clock"], room["time_zone"]) == (True, hass.config.time_zone)
    assert (room["popup_spacing"], room["section_spacing"]) == (40, 12)
    assert room["sections"][0]["column"] == "left"
    assert dict(loaded.data) == before


async def test_suggests_the_content_of_an_area(hass: HomeAssistant, call) -> None:
    area = ar.async_get(hass).async_create("Office", icon="mdi:desk")
    registry = er.async_get(hass)
    light = registry.async_get_or_create("light", "test", "1", suggested_object_id="a")
    registry.async_update_entity(light.entity_id, area_id=area.id)
    manager = hass.data[DATA_AREAS]
    house = manager.snapshot()["house"]
    house["areas"][area.id] = {"lights": [{"entity": "light.a"}]}
    manager.save(house, manager.revision)
    result = (await call("suggest", area=area.id))["result"]
    assert result["name"] == "Office"
    assert result["config"]["icon"] == "mdi:desk"
    assert result["config"]["sections"] == [
        {"id": "lights", "kind": "lights", "column": "left", "areas": [area.id]}
    ]


async def test_is_only_for_administrators(
    hass: HomeAssistant, loaded, hass_ws_client, hass_read_only_access_token
) -> None:
    client = await hass_ws_client(hass, hass_read_only_access_token)
    for command, data in {
        "load": {},
        "suggest": {"area": "a"},
        "preview": {"name": "a", "config": {}, "defaults": {}},
        "save_defaults": {"defaults": {}},
        "save": {"name": "a", "config": {}},
        "delete": {"slug": "living_room"},
    }.items():
        await client.send_json_auto_id(
            {"type": f"room_panels/editor/{command}", **data}
        )
        assert (await client.receive_json())["error"]["code"] == "unauthorized"
    assert "living_room" in loaded.data["rooms"]
