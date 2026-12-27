"""Compare released display output with the same rooms after entry migration."""

import json
from pathlib import Path

from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.room_panels.const import DOMAIN
from custom_components.room_panels.rooms.models import RoomConfig
from custom_components.room_panels.rooms.payload import House, async_room_payload
from custom_components.room_panels.rooms.registry import DATA_REGISTRY
from custom_components.room_panels.rooms.store import clean_config
from homeassistant.helpers import area_registry as ar


def released_blocks(old):
    """Apply the 0.7 layout and empty-section rules to recorded payloads."""
    layout = old.pop("layout")
    defaults = {
        "left": ["scenes", "lights", "actions"],
        "right": ["covers", "climate", "status", "cameras"],
    }
    used = set()
    columns = {"left": [], "right": []}
    for side, column in columns.items():
        for kind in layout[side]:
            if kind not in used:
                column.append(kind)
                used.add(kind)
    rows = {"lights": old.pop("lighting"), "climate": old.pop("heating")}
    assert old.pop("plan") is None
    for kind, fields in {
        "scenes": ["scenes"],
        "covers": ["covers", "cover_actions", "cover_targets", "covers_collapsed"],
        "actions": ["actions", "house_actions"],
        "status": ["status"],
        "cameras": ["cameras"],
    }.items():
        block = {field: old.pop(field) for field in fields}
        visible = block["status"]["checks"] if kind == "status" else any(block.values())
        rows[kind] = [{"name": None, **block}] if visible else []
    return [
        {"kind": kind, "column": side, **row}
        for side, order in columns.items()
        for kind in [*order, *(k for k in defaults[side] if k not in used)]
        for row in rows[kind]
    ]


async def test_migrated_panels_match_recorded_display_payloads(hass):
    data = json.loads(Path(__file__).with_name("rooms-v07.json").read_text())
    for name in ("temperature", "humidity"):
        hass.states.async_set(f"sensor.{name}", "20", {"device_class": name})
    ar.async_get(hass).async_create(
        "Study",
        temperature_entity_id="sensor.temperature",
        humidity_entity_id="sensor.humidity",
    )
    rooms = {slug: {"name": slug, **config} for slug, config in data["rooms"].items()}
    entry = MockConfigEntry(
        domain=DOMAIN,
        version=2,
        minor_version=2,
        data={"rooms": rooms, "defaults": data["defaults"]},
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    assert entry.minor_version == 3
    assert entry.data["defaults"] == {
        k: v for k, v in data["defaults"].items() if k != "layout"
    }
    registry = hass.data[DATA_REGISTRY]
    for slug, old in data["sent"].items():
        config = entry.data["rooms"][slug]
        clean_config({k: v for k, v in config.items() if k != "name"})
        assert all(not s.get("areas") for s in config["sections"])
        assert config.get("ignored") == rooms[slug].get("ignored")
        room = registry.rooms[slug]
        house = House(
            [RoomConfig("other", "Other")] if room.links else [],
            {
                k: ["light.desk"] if k == "lights_off" else ["cover.slow"]
                for k in room.house_actions
            },
        )
        sent = await async_room_payload(hass, registry.icons, room, house, "fixture")
        blocks = sent.pop("sections")
        assert [
            {k: v for k, v in block.items() if k != "id"} for block in blocks
        ] == released_blocks(old)
        assert sent == old
