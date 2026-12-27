"""Tests for the icon library."""

import json

import pytest

from custom_components.room_panels.rooms.icons import IconLibrary
from homeassistant.core import HomeAssistant


@pytest.fixture
def directory(tmp_path):
    metadata = {"parts": [{"file": "one"}, {"start": "m", "file": "two"}]}
    (tmp_path / "iconMetadata.json").write_text(json.dumps(metadata))
    (tmp_path / "one.json").write_text(json.dumps({"lamp": "M1"}))
    (tmp_path / "two.json").write_text(json.dumps({"m": "M2", "sofa": "M3"}))
    return tmp_path


async def test_finds_icons_in_the_right_part(hass: HomeAssistant, directory) -> None:
    library = IconLibrary(hass, directory)
    icons = ["mdi:lamp", "mdi:m", "mdi:sofa", "mdi:nope", "phu:other", None]
    assert await library.async_resolve(icons) == {
        "mdi:lamp": "M1",
        "mdi:m": "M2",
        "mdi:sofa": "M3",
    }


async def test_survives_missing_files(hass: HomeAssistant, tmp_path) -> None:
    library = IconLibrary(hass, tmp_path)
    assert await library.async_resolve(["mdi:sofa"]) == {}


async def test_reads_the_real_frontend(hass: HomeAssistant) -> None:
    paths = await IconLibrary(hass).async_resolve(
        ["mdi:account", "mdi:sofa", "mdi:zip-box"]
    )
    assert len(paths) == 3
