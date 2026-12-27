"""Fixtures for Room Panels."""

import json
from pathlib import Path
from unittest.mock import patch

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.room_panels.areas.manager import DATA_AREAS
from custom_components.room_panels.assets import Assets
from custom_components.room_panels.const import DOMAIN
from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry as ar

ROOM = {
    "name": "Living room",
    "icon": "mdi:sofa",
    "show_in_sidebar": True,
    "scenes": [{"entity": "scene.on", "name": "On", "color": [255, 235, 59]}],
    "covers": [{"entity": "cover.window"}],
    "heating": [{"climate": "climate.heating"}],
}

MANIFEST = {
    "_room.js": {"file": "room-1.js"},
    "src/entries/dashboards.ts": {"file": "dashboards-1.js"},
    "src/entries/lovelace.ts": {"file": "lovelace-1.js", "imports": ["_room.js"]},
    "src/entries/editor.ts": {"file": "editor-1.js", "imports": ["_room.js"]},
    "src/entries/areas.ts": {"file": "areas-1.js"},
    "src/entries/preview.ts": {"file": "preview-1.js", "imports": ["_room.js"]},
    "src/entries/wall.ts": {"file": "wall-1.js", "imports": ["_room.js"]},
}


@pytest.fixture(autouse=True)
def _auto_enable(enable_custom_integrations: None) -> None:
    """Load integrations from this repository."""


@pytest.fixture(autouse=True)
def build(tmp_path: Path):
    """Provide a compiled frontend."""
    (tmp_path / "manifest.json").write_text(json.dumps(MANIFEST))
    with patch.object(
        Assets, "from_build", lambda directory=tmp_path: _read_build(directory)
    ):
        yield tmp_path


_read_build = Assets.from_build


@pytest.fixture
def entry() -> MockConfigEntry:
    """Return an entry with one room."""
    return MockConfigEntry(
        domain=DOMAIN,
        title="Room Panels",
        version=2,
        minor_version=2,
        data={"rooms": {"living_room": ROOM}},
    )


@pytest.fixture
async def loaded(hass: HomeAssistant, entry: MockConfigEntry) -> MockConfigEntry:
    """Set up the entry."""
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


@pytest.fixture
async def manager(hass, loaded, freezer):
    await hass.config.async_set_time_zone("UTC")
    freezer.move_to("2026-12-25 11:59:00+00:00")
    ar.async_get(hass).async_create("Office")
    await hass.async_block_till_done()
    return hass.data[DATA_AREAS]
