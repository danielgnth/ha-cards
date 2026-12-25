"""Tests for the WebSocket commands."""

from datetime import timedelta

import pytest
from pytest_homeassistant_custom_component.common import async_fire_time_changed

from custom_components.room_panels.registry import DATA_REGISTRY
from custom_components.room_panels.websocket import RELOAD_GRACE_SECONDS
from homeassistant.auth.permissions import PolicyPermissions
from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry as ar, entity_registry as er
from homeassistant.util import dt as dt_util


@pytest.fixture
async def client(hass: HomeAssistant, loaded, hass_ws_client):
    return await hass_ws_client(hass)


def set_rooms(hass: HomeAssistant, entry, **rooms) -> None:
    hass.config_entries.async_update_entry(entry, data={"rooms": rooms})


async def subscribe(client, slug: str):
    await client.send_json_auto_id({"type": "room_panels/subscribe_room", "slug": slug})
    assert (await client.receive_json())["success"]
    return (await client.receive_json())["event"]["room"]


async def test_lists_rooms(client) -> None:
    await client.send_json_auto_id({"type": "room_panels/list_rooms"})
    response = await client.receive_json()
    assert response["result"] == [{"slug": "living_room", "name": "Living room"}]


async def test_sends_the_room(client) -> None:
    room = await subscribe(client, "living_room")
    assert room["scenes"] == [
        {
            "entity": "scene.on",
            "name": "On",
            "icon": None,
            "color": "rgb(255, 235, 59)",
        }
    ]
    [heating] = room["heating"]
    assert heating["climate"] == {"entity": "climate.heating", "presets": []}
    assert (heating["name"], heating["climate_target"]) == (None, True)
    # Without separate targets, "open all" moves the covers shown.
    assert room["cover_targets"] == ["cover.window"]


async def test_sends_buttons_and_language(hass: HomeAssistant, loaded, client) -> None:
    before = await subscribe(client, "living_room")
    assert before["language"] == "en"
    action = {"entity": "scene.half", "name": "Half", "icon": "mdi:sofa"}
    room = {
        "name": "Living room",
        "language": "de",
        "cover_actions": [action],
        "covers_collapsed": True,
        "lighting": [
            {"lights": [{"entity": "light.a"}]},
            {"name": "Nothing yet"},
            {
                "name": "Desk",
                "lights": [{"entity": "light.b"}],
                "lights_buttons": False,
                "lights_collapsed": True,
            },
        ],
    }
    set_rooms(hass, loaded, living_room=room)
    await hass.async_block_till_done()
    sent = (await client.receive_json())["event"]["room"]
    assert (sent["language"], sent["covers_collapsed"]) == ("de", True)
    lights, desk = sent["lighting"]
    assert (lights["name"], lights["lights_buttons"]) == (None, True)
    assert (desk["name"], desk["lights_buttons"]) == ("Desk", False)
    assert (desk["lights"][0]["entity"], desk["lights_collapsed"]) == ("light.b", True)
    [sent_action] = sent["cover_actions"]
    assert (sent_action["entity"], sent_action["name"]) == ("scene.half", "Half")
    assert sent_action["icon"].startswith("M")


PLAN = {
    "tap": "room",
    "shapes": [
        {
            "name": "Office",
            "icon": "mdi:desk",
            "action": "script.work",
            "x": 0,
            "y": 0.5,
            "width": 12,
            "height": 8,
        },
        {"kind": "building", "x": 12, "y": 0, "width": 4, "height": 4},
    ],
    "lights": [
        {"entity": "light.a", "x": 3, "y": 4},
        {"entity": "switch.b", "name": "B", "x": 6, "y": 4, "shape": "beam"},
    ],
}


async def test_sends_the_floor_plan(hass: HomeAssistant, loaded, client) -> None:
    assert (await subscribe(client, "living_room"))["plan"] is None
    set_rooms(hass, loaded, living_room={"name": "Office", "plan": PLAN})
    await hass.async_block_till_done()
    plan = (await client.receive_json())["event"]["room"]["plan"]
    office, building = plan["shapes"]
    assert (plan["name"], plan["tap"]) == (None, "room")
    assert (office["kind"], office["y"], office["action"]) == (
        "room",
        0.5,
        "script.work",
    )
    assert office["icon"].startswith("M")
    assert (building["name"], building["icon"]) == (None, None)
    first, second = plan["lights"]
    assert (first["shape"], first["reach"], first["name"]) == ("around", 8, None)
    assert (second["shape"], second["angle"], second["name"]) == ("beam", 70, "B")
    # They count as lights of the house.
    assert hass.data[DATA_REGISTRY].lights == {"light.a", "switch.b"}


async def test_an_entity_can_look_different_in_two_places(
    hass: HomeAssistant, loaded, client
) -> None:
    scene = {"entity": "scene.half", "icon": "mdi:sofa"}
    action = {"entity": "scene.half", "icon": "mdi:home"}
    room = {"name": "Room", "scenes": [scene], "cover_actions": [action]}
    set_rooms(hass, loaded, living_room=room)
    await hass.async_block_till_done()
    sent = await subscribe(client, "living_room")
    icons = {sent["scenes"][0]["icon"], sent["cover_actions"][0]["icon"]}
    assert len(icons - {None}) == 2


async def test_unknown_room_appears_once_it_is_added(client) -> None:
    assert await subscribe(client, "kitchen") is None


async def test_sends_icons_of_entities_that_load_later(
    hass: HomeAssistant, client
) -> None:
    room = await subscribe(client, "living_room")
    assert room["scenes"][0]["icon"] is None
    hass.states.async_set("scene.on", "2026-01-01", {"icon": "mdi:sofa"})
    room = (await client.receive_json())["event"]["room"]
    assert room["scenes"][0]["icon"].startswith("M")


async def test_stays_silent_when_only_states_change(
    hass: HomeAssistant, client
) -> None:
    await subscribe(client, "living_room")
    hass.states.async_set("cover.window", "open")
    hass.states.async_set("cover.window", "closed", {"current_position": 0})
    await hass.async_block_till_done()
    await client.send_json_auto_id({"type": "ping"})
    assert (await client.receive_json())["type"] == "pong"


async def test_open_panels_follow_configuration_changes(
    hass: HomeAssistant, loaded, client
) -> None:
    await subscribe(client, "living_room")
    set_rooms(hass, loaded, living_room={"name": "Lounge"})
    await hass.async_block_till_done()
    room = (await client.receive_json())["event"]["room"]
    assert room["name"] == "Lounge"
    assert room["scenes"] == []
    # The reload in between must not show up as a missing room.
    async_fire_time_changed(
        hass, dt_util.utcnow() + timedelta(seconds=RELOAD_GRACE_SECONDS + 1)
    )
    await client.send_json_auto_id({"type": "ping"})
    assert (await client.receive_json())["type"] == "pong"


async def test_open_panels_stop_when_the_integration_is_disabled(
    hass: HomeAssistant, loaded, client
) -> None:
    await subscribe(client, "living_room")
    await hass.config_entries.async_unload(loaded.entry_id)
    await hass.async_block_till_done()
    async_fire_time_changed(
        hass, dt_util.utcnow() + timedelta(seconds=RELOAD_GRACE_SECONDS + 1)
    )
    assert (await client.receive_json())["event"]["room"] is None


async def test_leaves_out_what_the_user_may_not_see(
    hass: HomeAssistant, loaded, hass_ws_client, hass_read_only_access_token
) -> None:
    token = hass.auth.async_validate_access_token(hass_read_only_access_token)
    token.user.groups = []
    token.user.permissions = PolicyPermissions(
        {"entities": {"domains": {"scene": True}}}, None
    )
    stored = loaded.data["rooms"]["living_room"]
    ignored = {"status_ignored": ["scene.ignored", "lock.secret"]}
    set_rooms(hass, loaded, living_room={**stored, **ignored, "plan": PLAN})
    await hass.async_block_till_done()
    client = await hass_ws_client(hass, hass_read_only_access_token)
    room = await subscribe(client, "living_room")
    assert [scene["entity"] for scene in room["scenes"]] == ["scene.on"]
    assert (room["covers"], room["cover_targets"], room["heating"]) == ([], [], [])
    assert room["status"]["ignored"] == ["scene.ignored"]
    assert room["plan"]["lights"] == []
    assert [shape["action"] for shape in room["plan"]["shapes"]] == [None, None]


async def test_resolves_links_to_other_rooms(
    hass: HomeAssistant, loaded, client
) -> None:
    living_room = {"name": "Living room", "links": ["garden", "removed"]}
    garden = {"name": "Garden", "icon": "mdi:grass", "tab_name": "Out"}
    set_rooms(hass, loaded, living_room=living_room, garden=garden)
    await hass.async_block_till_done()
    room = await subscribe(client, "living_room")
    [link] = room["links"]
    assert room["tab_names"] is True
    assert (link["slug"], link["name"]) == ("garden", "Out")
    assert link["icon"].startswith("M")

    set_rooms(hass, loaded, living_room=living_room)
    await hass.async_block_till_done()
    assert (await client.receive_json())["event"]["room"]["links"] == []


async def test_follows_the_sensors_of_the_area(
    hass: HomeAssistant, loaded, client
) -> None:
    areas = ar.async_get(hass)
    for name in ("a", "b", "own"):
        hass.states.async_set(f"sensor.{name}", "20", {"device_class": "temperature"})
    area = areas.async_create("Office", temperature_entity_id="sensor.a")
    room = {"name": "Office", "area": area.id}
    set_rooms(hass, loaded, living_room=room)
    await hass.async_block_till_done()
    [heating] = (await subscribe(client, "living_room"))["heating"]
    assert (heating["climate"], heating["temperature"]) == (None, "sensor.a")

    areas.async_update(area.id, temperature_entity_id="sensor.b")
    [heating] = (await client.receive_json())["event"]["room"]["heating"]
    assert (heating["temperature"], heating["humidity"]) == ("sensor.b", None)

    # They belong to the first section, and what is set there comes first.
    sections = [
        {"name": "Radiator", "temperature": "sensor.own"},
        {"name": "Floor", "climate": "climate.floor", "climate_target": False},
        {"name": "Nothing yet"},
    ]
    set_rooms(hass, loaded, living_room={**room, "heating": sections})
    radiator, floor = (await client.receive_json())["event"]["room"]["heating"]
    assert (radiator["name"], radiator["temperature"]) == ("Radiator", "sensor.own")
    assert (floor["name"], floor["temperature"]) == ("Floor", None)
    assert floor["climate"]["entity"] == "climate.floor"
    assert floor["climate_target"] is False

    # Without the area the room keeps working.
    areas.async_delete(area.id)
    await client.send_json_auto_id({"type": "ping"})
    assert (await client.receive_json())["type"] == "pong"


async def test_sends_the_favorite_positions_of_covers(
    hass: HomeAssistant, loaded, client
) -> None:
    registry = er.async_get(hass)
    entry = registry.async_get_or_create(
        "cover", "test", "1", suggested_object_id="window"
    )
    room = await subscribe(client, "living_room")
    assert room["covers"][0]["positions"] is None

    options = {"favorite_positions": [80, 15, 80, 120]}
    registry.async_update_entity_options(entry.entity_id, "cover", options)
    room = (await client.receive_json())["event"]["room"]
    assert room["covers"][0]["positions"] == [15, 80, 100]

    options = {"favorite_positions": []}
    registry.async_update_entity_options(entry.entity_id, "cover", options)
    room = (await client.receive_json())["event"]["room"]
    assert room["covers"][0]["positions"] == []
