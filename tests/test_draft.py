"""Tests for the house that a new user starts with."""

import pytest

from custom_components.room_panels.areas.house.draft import async_draft_house
from custom_components.room_panels.areas.house.store import checked_house
from homeassistant.helpers import (
    area_registry as ar,
    entity_registry as er,
    floor_registry as fr,
)


@pytest.fixture
def add(hass):
    def add_entity(entity, area, device_class=None):
        domain, name = entity.split(".")
        registry = er.async_get(hass)
        entry = registry.async_get_or_create(
            domain,
            "test",
            name,
            suggested_object_id=name,
            original_device_class=device_class,
            original_name=name.title(),
        )
        registry.async_update_entity(entry.entity_id, area_id=area.id)

    return add_entity


async def test_floor_and_outdoor_plans(hass) -> None:
    floors = fr.async_get(hass)
    up = floors.async_create("Upstairs", level=1)
    ground = floors.async_create("Ground floor", level=0)
    floors.async_create("Attic", level=2)
    areas = ar.async_get(hass)
    areas.async_create("Living room", floor_id=ground.floor_id)
    areas.async_create("Bedroom", floor_id=up.floor_id)
    areas.async_create("Garten")
    house = async_draft_house(hass)
    assert [plan["level"] for plan in house["plans"]] == [0, 1, 2, 0]
    assert house["plans"][-1]["building"] is None
    assert all(not plan["rooms"] for plan in house["plans"])
    checked_house(house)


async def test_without_floors_all_areas_share_a_plan_without_overlap(hass) -> None:
    for number in range(5):
        ar.async_get(hass).async_create(f"Room {number}")
    plan, garden = async_draft_house(hass)["plans"]
    assert garden["building"] is None
    assert plan["floor"] is None


async def test_fills_in_lights_and_windows(hass, add) -> None:
    living = ar.async_get(hass).async_create("Living room")
    kitchen = ar.async_get(hass).async_create("Kitchen")
    add("light.ceiling", living)
    add("switch.washer", living)
    add("cover.blind", living, "shutter")
    add("binary_sensor.window", living, "window")
    add("cover.one", kitchen)
    add("cover.two", kitchen)
    add("binary_sensor.door", kitchen, "door")
    house = async_draft_house(hass)
    assert house["areas"]["living_room"] == {"lights": [{"entity": "light.ceiling"}]}
    assert all("place" not in o for o in house["openings"])
    by_area = {
        area: [o for o in house["openings"] if o["area"] == area]
        for area in ("living_room", "kitchen")
    }
    [window] = by_area["living_room"]
    assert (window["contact"], window["shutter"]) == (
        "binary_sensor.window",
        "cover.blind",
    )
    assert [o["kind"] for o in by_area["kitchen"]] == ["door", "window", "window"]
    assert not any("contact" in o and "shutter" in o for o in by_area["kitchen"])
    checked_house(house)


async def test_an_empty_home_gives_an_empty_house(hass) -> None:
    assert len(async_draft_house(hass)["plans"]) == 2
