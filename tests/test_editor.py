"""Tests for the commands of the editor."""

import pytest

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
    config = {"lights": [{"entity": "light.desk", "name": "", "icon": None}]}
    result = await call("save", name=" Büro ", config=config)
    assert result["result"] == {"slug": "buro"}
    rooms = {room["slug"]: room for room in (await call("list"))["result"]}
    assert rooms["buro"] == {
        "slug": "buro",
        "name": "Büro",
        # Cleared fields are not stored.
        "config": {"lights": [{"entity": "light.desk"}], "show_in_sidebar": True},
    }

    await call("save", slug="living_room", name="Lounge", config={"links": ["buro"]})
    rooms = {room["slug"]: room for room in (await call("list"))["result"]}
    # The address stays, and what is not sent is gone.
    assert rooms["living_room"]["name"] == "Lounge"
    assert "covers" not in rooms["living_room"]["config"]

    await call("delete", slug="buro")
    [room] = (await call("list"))["result"]
    assert room["config"]["links"] == []


@pytest.mark.parametrize(
    ("data", "code"),
    [
        ({"name": " ", "config": {}}, "name_missing"),
        ({"name": "living ROOM", "config": {}}, "name_taken"),
        ({"slug": "gone", "name": "A", "config": {}}, "room_missing"),
        ({"name": "A", "config": {"climate": "nonsense"}}, "invalid"),
        ({"name": "A", "config": {"unknown": 1}}, "invalid"),
        ({"name": "A", "config": {"layout": {"left": ["nonsense"]}}}, "invalid"),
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
        "scenes": [{"entity": "scene.a", "icon": "mdi:sofa", "color": [1, 2, 3]}],
        "links": ["living_room"],
        "clock": True,
        # Empty columns are left out by the form.
        "layout": {"left": ["climate", "scenes"], "right": []},
    }
    room = (await call("preview", name="New", config=config))["result"]
    assert (room["slug"], room["name"]) == ("preview", "New")
    assert room["scenes"][0]["color"] == "rgb(1, 2, 3)"
    assert room["scenes"][0]["icon"].startswith("M")
    assert room["links"][0]["name"] == "Living room"
    assert (room["clock"], room["time_zone"]) == (True, hass.config.time_zone)
    assert room["layout"] == {"left": ["climate", "scenes"], "right": []}
    assert dict(loaded.data) == before


async def test_suggests_the_content_of_an_area(hass: HomeAssistant, call) -> None:
    area = ar.async_get(hass).async_create("Office", icon="mdi:desk")
    registry = er.async_get(hass)
    light = registry.async_get_or_create("light", "test", "1", suggested_object_id="a")
    registry.async_update_entity(light.entity_id, area_id=area.id)
    result = (await call("suggest", area=area.id))["result"]
    assert result["name"] == "Office"
    assert result["config"]["icon"] == "mdi:desk"
    assert result["config"]["lights"] == [{"entity": "light.a"}]


async def test_is_only_for_administrators(
    hass: HomeAssistant, loaded, hass_ws_client, hass_read_only_access_token
) -> None:
    client = await hass_ws_client(hass, hass_read_only_access_token)
    for command, data in {
        "list": {},
        "suggest": {"area": "a"},
        "preview": {"name": "a", "config": {}},
        "save": {"name": "a", "config": {}},
        "delete": {"slug": "living_room"},
    }.items():
        await client.send_json_auto_id(
            {"type": f"room_panels/editor/{command}", **data}
        )
        assert (await client.receive_json())["error"]["code"] == "unauthorized"
    assert "living_room" in loaded.data["rooms"]
