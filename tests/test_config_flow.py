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
    assert entry.version == 2
    assert not entry.subentries
    assert entry.data == {
        "rooms": {"office": {"name": "Office", "climate": "climate.heating"}}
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
