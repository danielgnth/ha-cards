"""Tests for what an assistant can look at, and for taking over Chauffage in a home."""

import json
from pathlib import Path

import probatio
import pytest

from custom_components.room_panels.areas.manager import DATA_AREAS
from homeassistant.core import Context, HomeAssistant
from homeassistant.helpers import area_registry as ar, entity_registry as er
from homeassistant.helpers.llm import LLMContext, ToolInput, async_get_api

DAY = [["00:00", "eco"], ["06:00", "comfort"], ["22:00", "eco"]]


@pytest.fixture
def ask(hass: HomeAssistant, loaded, hass_admin_user):
    async def ask(tool: str, user=hass_admin_user, **arguments):
        context = LLMContext("test", Context(user_id=user and user.id), "en", "x", None)
        api = await async_get_api(hass, "room_panels", context)
        [found] = [t for t in api.tools if t.name == f"room_panels__{tool}"]
        return await found.async_call(
            hass, ToolInput(found.name, arguments), api.llm_context
        )

    return ask


@pytest.fixture
def chauffage(hass: HomeAssistant, tmp_path: Path, monkeypatch):
    """Store schedules of Chauffage for thermostats that only Home Assistant knows."""
    monkeypatch.setattr(hass.config, "config_dir", str(tmp_path))
    registry = er.async_get(hass)

    def place(name: str, platform: str, area: str | None) -> None:
        entry = registry.async_get_or_create(
            "climate", platform, name, object_id_base=name
        )
        if area:
            area_id = ar.async_get(hass).async_get_or_create(area).id
            registry.async_update_entity(entry.entity_id, area_id=area_id)

    place("bath", "versatile_thermostat", "Bath")
    # Only the one behind it belongs to an area.
    place("hall", "versatile_thermostat", None)
    place("hall_radiator", "demo", "Hall")
    behind = {"vtherm_over_climate": {"underlying_entities": ["climate.hall_radiator"]}}
    hass.states.async_set("climate.hall", "heat", behind)
    place("nowhere", "versatile_thermostat", None)
    # An area has one thermostat, so the second one has to wait for a decision.
    place("second", "demo", "Bath")
    data = {
        "schedules": [{"id": "normal", "name": "Normal"}],
        "thermostats": {
            f"climate.{name}": {"weeks": {"normal": [DAY] * 7}}
            for name in ("bath", "hall", "nowhere", "second")
        },
    }
    (tmp_path / ".storage").mkdir()
    (tmp_path / ".storage" / "chauffage").write_text(json.dumps({"data": data}))


async def test_chauffage_uses_the_areas_of_home_assistant(
    hass: HomeAssistant, loaded, chauffage, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)

    async def imported(**more):
        await client.send_json_auto_id(
            {"type": "room_panels/areas/schedules/import", **more}
        )
        return await client.receive_json()

    result = (await imported())["result"]
    assert result["heating"] == {"bath": "climate.bath", "hall": "climate.hall"}
    assert result["areas"] == ["bath", "hall"]
    assert result["missing"] == ["climate.nowhere", "climate.second"]
    [normal] = result["schedules"]
    [row] = normal["rows"]["heating"]
    assert row["target"] is None

    # What is chosen in the draft counts, except for a radiator that it controls.
    house = hass.data[DATA_AREAS].snapshot()["house"]
    draft = {
        **house,
        "areas": {
            "bath": {"heating": {"climate": "climate.second"}},
            "hall": {"heating": {"climate": "climate.hall_radiator"}},
        },
    }
    result = (await imported(house=draft))["result"]
    assert result["heating"] == {"hall": "climate.hall"}
    assert result["missing"] == ["climate.bath", "climate.nowhere"]
    assert (await imported(house={"areas": 1}))["error"]["code"] == "invalid"


async def test_an_assistant_can_look_at_everything(
    hass: HomeAssistant, ask, chauffage
) -> None:
    overview = (await ask("get_overview")).data
    assert overview["state"] == "loaded"
    assert overview["panels"] == {"living_room": "Living room"}
    assert overview["home_assistant_areas"]["bath"] == "Bath"
    assert overview["areas"] == {}
    for part in ("areas", "openings", "schedules", "buildings", "plans", "settings"):
        assert not (await ask("get_house", part=part)).error
    assert (await ask("get_house", part="plans", plan="attic")).error
    assert (await ask("get_house", part="secrets")).error
    panel = (await ask("get_panel", panel="living_room")).data
    assert panel["panel"]["name"] == "Living room"
    assert (await ask("get_panel", panel="attic")).error
    assert "now" in (await ask("get_schedule_state")).data["state"]
    preview = (await ask("preview_chauffage_import")).data
    assert preview["missing"] == ["climate.nowhere", "climate.second"]
    assert hass.data[DATA_AREAS].snapshot()["house"]["areas"] == {}


async def test_only_administrators_get_answers(
    hass: HomeAssistant, ask, hass_read_only_user
) -> None:
    assert (await ask("get_overview", user=hass_read_only_user)).error
    assert (await ask("get_overview", user=None)).error


async def test_all_tools_only_read(hass: HomeAssistant, loaded) -> None:
    context = LLMContext("test", None, "en", "x", None)
    api = await async_get_api(hass, "room_panels", context)
    assert len(api.tools) == 5
    assert all(tool.annotations.read_only for tool in api.tools)
    # The MCP server does this for all tools at once, so one that fails hides them all.
    schemas = {
        tool.name: probatio.to_openapi(tool.parameters, openapi_version="3.1.0")
        for tool in api.tools
    }
    assert schemas["room_panels__get_house"]["required"] == ["part"]
    assert schemas["room_panels__get_overview"]["properties"] == {}
