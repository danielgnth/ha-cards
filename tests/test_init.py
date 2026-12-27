"""Tests for setup, dashboards and the wall page."""

from pytest_homeassistant_custom_component.common import async_fire_time_changed

from custom_components.room_panels.displays.sidebar import RELOAD_SECONDS
from custom_components.room_panels.rooms.registry import DATA_REGISTRY
from homeassistant.components.frontend import (
    DATA_EXTRA_MODULE_URL,
    DATA_PANELS,
    EVENT_PANELS_UPDATED,
)
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import Event, HomeAssistant, callback

DASHBOARDS = "/room_panels_static/dashboards-1.js"
LOVELACE = "/room_panels_static/lovelace-1.js"


async def test_adds_and_removes_everything(
    hass: HomeAssistant, loaded, freezer
) -> None:
    panel = hass.data[DATA_PANELS]["room-living-room"]
    assert panel.sidebar_title == "Living room"
    assert panel.config["slug"] == "living_room"
    assert panel.config["_panel_custom"]["module_url"] == LOVELACE
    assert DASHBOARDS in hass.data[DATA_EXTRA_MODULE_URL].urls

    assert await hass.config_entries.async_unload(loaded.entry_id)
    # It may only be reloading.
    assert "room-living-room" in hass.data[DATA_PANELS]
    freezer.tick(RELOAD_SECONDS + 1)
    async_fire_time_changed(hass)
    assert not {"room-living-room", "room-panels"} & hass.data[DATA_PANELS].keys()
    assert DASHBOARDS not in hass.data[DATA_EXTRA_MODULE_URL].urls
    assert not hass.data[DATA_REGISTRY].rooms


async def test_saving_a_room_never_takes_its_page_away(
    hass: HomeAssistant, loaded, freezer
) -> None:
    told = []

    @callback
    def look(_event: Event) -> None:
        told.append(set(hass.data[DATA_PANELS]))

    hass.bus.async_listen(EVENT_PANELS_UPDATED, look)
    room = {"name": "Living room"}
    hass.config_entries.async_update_entry(
        loaded, data={"rooms": {"living_room": room, "hall": {"name": "Hall"}}}
    )
    await hass.async_block_till_done()
    assert all({"room-panels", "better-areas"} <= pages for pages in told)
    assert "room-hall" in told[-1]

    room = {"name": "Lounge"}
    hass.config_entries.async_update_entry(
        loaded, data={"rooms": {"living_room": room}}
    )
    await hass.async_block_till_done()
    freezer.tick(RELOAD_SECONDS + 1)
    async_fire_time_changed(hass)
    pages = hass.data[DATA_PANELS]
    assert pages["room-living-room"].sidebar_title == "Lounge"
    assert "room-hall" not in pages
    assert "room-panels" in pages

    assert await hass.config_entries.async_remove(loaded.entry_id)
    assert not {"room-living-room", "room-panels"} & hass.data[DATA_PANELS].keys()


async def test_tolerates_a_taken_dashboard_address(hass: HomeAssistant, entry) -> None:
    hass.data[DATA_PANELS] = {"room-living-room": object()}
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    assert "living_room" in hass.data[DATA_REGISTRY].rooms
    # What belongs to others stays when we leave.
    assert await hass.config_entries.async_unload(entry.entry_id)
    assert "room-living-room" in hass.data[DATA_PANELS]


async def test_explains_a_missing_build(hass: HomeAssistant, entry, build) -> None:
    (build / "manifest.json").unlink()
    entry.add_to_hass(hass)
    assert not await hass.config_entries.async_setup(entry.entry_id)
    assert entry.state is ConfigEntryState.SETUP_ERROR
    assert entry.error_reason_translation_key == "assets_missing"


async def test_wall_page_preloads_its_scripts(
    hass: HomeAssistant, loaded, hass_client_no_auth
) -> None:
    client = await hass_client_no_auth()
    response = await client.get("/wall/living_room")
    page = await response.text()
    assert response.headers["Cache-Control"] == "no-cache"
    assert 'rel="modulepreload" href="/room_panels_static/room-1.js"' in page
    assert 'src="/room_panels_static/wall-1.js"' in page
    # Displays recover when an update replaced the files.
    assert "onerror=" in page
    # Anyone in the network can open it, so it must not tell anything.
    assert "Living" not in page


async def test_editor_is_only_offered_to_administrators(
    hass: HomeAssistant, loaded, hass_client_no_auth
) -> None:
    panel = hass.data[DATA_PANELS]["room-panels"]
    assert panel.require_admin
    module = panel.config["_panel_custom"]["module_url"]
    assert module == "/room_panels_static/editor-1.js"
    client = await hass_client_no_auth()
    page = await (await client.get("/room_panels/preview")).text()
    assert 'src="/room_panels_static/preview-1.js"' in page


async def test_wall_page_retries_while_starting(
    hass: HomeAssistant, loaded, hass_client_no_auth
) -> None:
    await hass.config_entries.async_unload(loaded.entry_id)
    client = await hass_client_no_auth()
    response = await client.get("/wall/living_room")
    assert response.status == 503
    assert response.headers["Refresh"] == "5"


async def test_development_server_replaces_the_build(
    hass: HomeAssistant, loaded, hass_client_no_auth
) -> None:
    hass.config_entries.async_update_entry(
        loaded, options={"dev_server": "http://localhost:5173/"}
    )
    await hass.async_block_till_done()
    client = await hass_client_no_auth()
    page = await (await client.get("/wall/living_room")).text()
    assert 'src="http://localhost:5173/@vite/client"' in page
    assert 'src="http://localhost:5173/src/entries/wall.ts"' in page
