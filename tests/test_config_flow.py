"""Tests for the config flow."""

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.room_panels.const import DOMAIN
from homeassistant.config_entries import (
    SOURCE_USER,
    ConfigEntryState,
    ConfigSubentryData,
)
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType


async def test_adds_the_integration_once(hass: HomeAssistant) -> None:
    flow = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": SOURCE_USER}
    )
    result = await hass.config_entries.flow.async_configure(flow["flow_id"], {})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    again = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": SOURCE_USER}
    )
    assert again["reason"] == "single_instance_allowed"


async def test_takes_over_rooms_from_before_the_editor(hass: HomeAssistant) -> None:
    entry = MockConfigEntry(
        domain=DOMAIN,
        version=1,
        subentries_data=[
            ConfigSubentryData(
                data={
                    "climate": "climate.heating",
                    # Removed since.
                    "active_scene": "input_select.scene",
                },
                subentry_type="room",
                title="Office",
                unique_id="office",
            )
        ],
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    assert (entry.version, entry.minor_version) == (2, 3)
    assert not entry.subentries
    office = {
        "name": "Office",
        "sections": [
            {
                "id": "climate-0",
                "kind": "climate",
                "column": "right",
                "items": [{"entity": "climate.heating"}],
            }
        ],
    }
    assert entry.data == {"rooms": {"office": office}}


async def test_keeps_lights_and_heating_from_before_there_were_sections(
    hass: HomeAssistant,
) -> None:
    heating = {
        "climate": "climate.heating",
        "climate_target": False,
        "temperature": "sensor.temperature",
        "humidity": "sensor.humidity",
    }
    lighting = {
        "lights": [{"entity": "light.desk"}],
        "lights_buttons": False,
        "lights_collapsed": True,
    }
    shared = {
        "defaults": {"clock": True, "tab_names": False},
        "display_user": "abc",
    }
    # From before names of tabs could be hidden, so it followed in that.
    office = {"name": "Office", "climate_presets": ["eco"], "links": ["garden"]}
    entry = MockConfigEntry(
        domain=DOMAIN,
        version=2,
        minor_version=1,
        data={
            **shared,
            "rooms": {
                "office": {**office, **heating, **lighting},
                "garden": {"name": "Garden"},
            },
        },
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    assert (entry.version, entry.minor_version) == (2, 3)
    assert entry.data == {
        **shared,
        "rooms": {
            "office": {
                **office,
                "tab_names": False,
                "sections": [
                    {
                        "id": "lights-0",
                        "kind": "lights",
                        "column": "left",
                        "items": lighting.pop("lights"),
                        **lighting,
                    },
                    {
                        "id": "climate-0",
                        "kind": "climate",
                        "column": "right",
                        "items": [{"entity": heating.pop("climate")}],
                        **heating,
                    },
                ],
            },
            "garden": {"name": "Garden", "sections": []},
        },
    }


async def test_development_server_works_without_a_build(
    hass: HomeAssistant, entry, build
) -> None:
    (build / "manifest.json").unlink()
    entry.add_to_hass(hass)
    assert not await hass.config_entries.async_setup(entry.entry_id)
    flow = await hass.config_entries.options.async_init(entry.entry_id)
    await hass.config_entries.options.async_configure(
        flow["flow_id"], {"dev_server": "http://localhost:5173/"}
    )
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.LOADED
    assert entry.options == {"dev_server": "http://localhost:5173"}


@pytest.mark.parametrize(
    "url",
    [
        "javascript:alert(1)",
        "http://user:secret@localhost:5173",
        "http://localhost:5173/?token=secret",
        "http://localhost:5173/path",
    ],
)
async def test_rejects_unsuitable_development_servers(
    hass: HomeAssistant, loaded, url
) -> None:
    flow = await hass.config_entries.options.async_init(loaded.entry_id)
    result = await hass.config_entries.options.async_configure(
        flow["flow_id"], {"dev_server": url}
    )
    assert result["errors"] == {"dev_server": "invalid_url"}
