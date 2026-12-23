"""Tests for the suggestions."""

from custom_components.room_panels.suggestions import async_suggest_room
from homeassistant.core import HomeAssistant
from homeassistant.helpers import (
    area_registry as ar,
    device_registry as dr,
    entity_registry as er,
)


async def test_suggests_what_is_in_the_area(hass: HomeAssistant, loaded) -> None:
    area = ar.async_get(hass).async_create("Office")
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=loaded.entry_id, identifiers={("test", "strip")}
    )
    dr.async_get(hass).async_update_device(device.id, area_id=area.id)
    registry = er.async_get(hass)

    def add(domain: str, object_id: str, **options) -> None:
        registry.async_get_or_create(
            domain,
            "test",
            object_id,
            suggested_object_id=object_id,
            device_id=device.id,
            config_entry=loaded,
            **options,
        )

    add("light", "strip")
    add("light", "strip_segment_001")
    add("light", "strip_segment_002")
    add("light", "lamp")
    add("cover", "hidden", hidden_by=er.RegistryEntryHider.USER)
    add("sensor", "temperature", original_device_class="temperature")

    suggestions = async_suggest_room(hass, area.id)
    assert suggestions["lights"] == [
        {"entity": "light.lamp"},
        {"entity": "light.strip"},
    ]
    assert suggestions["covers"] == []
    assert suggestions["temperature"] == "sensor.temperature"
    assert "humidity" not in suggestions

    # What is chosen for the area is not copied, so that later changes count.
    hass.states.async_set("sensor.chosen", "20", {"device_class": "temperature"})
    ar.async_get(hass).async_update(area.id, temperature_entity_id="sensor.chosen")
    assert "temperature" not in async_suggest_room(hass, area.id)
