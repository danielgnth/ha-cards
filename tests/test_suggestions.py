"""Tests for the suggestions."""

from custom_components.room_panels.areas.house.suggestions import async_suggest_area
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
    add("switch", "plug")
    add("switch", "child_lock", entity_category=er.EntityCategory.CONFIG)
    add("switch", "heater")
    thermostat = registry.async_get_or_create("climate", "versatile_thermostat", "1")
    controls = {"underlying_entities": ["switch.heater"]}
    hass.states.async_set(
        thermostat.entity_id, "heat", {"vtherm_over_switch": controls}
    )
    add("cover", "hidden", hidden_by=er.RegistryEntryHider.USER)
    add("sensor", "temperature", original_device_class="temperature")

    suggestions = async_suggest_area(hass, area.id)
    assert suggestions["lights"] == [
        {"entity": "light.lamp"},
        {"entity": "light.strip"},
        # Neither settings of devices nor what heats.
        {"entity": "switch.plug"},
    ]
    assert suggestions["heating"] == {"climate": thermostat.entity_id}


async def test_prefers_a_versatile_thermostat(hass: HomeAssistant) -> None:
    area = ar.async_get(hass).async_create("Office")
    registry = er.async_get(hass)

    def add(platform: str, name: str) -> str:
        entry = registry.async_get_or_create(
            "climate", platform, name, suggested_object_id=name
        )
        return entry.entity_id

    def suggested() -> str | None:
        heating = async_suggest_area(hass, area.id).get("heating", {})
        return heating.get("climate")

    assert suggested() is None
    valve = add("test", "a_valve")
    registry.async_update_entity(valve, area_id=area.id)
    other = add("versatile_thermostat", "b_other")
    controls = {"underlying_entities": ["climate.elsewhere"]}
    hass.states.async_set(other, "heat", {"vtherm_over_climate": controls})
    assert suggested() == valve

    # Not in the area itself, but it controls the one that is.
    versatile = add("versatile_thermostat", "c_office")
    controls = {"underlying_entities": [valve]}
    hass.states.async_set(versatile, "heat", {"vtherm_over_climate": controls})
    assert suggested() == versatile

    registry.async_update_entity(other, area_id=area.id)
    assert suggested() == other


async def test_a_thermostat_for_several_areas_belongs_to_its_own(
    hass: HomeAssistant,
) -> None:
    areas = ar.async_get(hass)
    upper, lower = areas.async_create("Upper hall"), areas.async_create("Lower hall")
    registry = er.async_get(hass)

    def add(platform: str, name: str, area: ar.AreaEntry) -> str:
        entry = registry.async_get_or_create(
            "climate", platform, name, suggested_object_id=name
        )
        registry.async_update_entity(entry.entity_id, area_id=area.id)
        return entry.entity_id

    radiators = [add("test", "a_upper", upper), add("test", "a_lower", lower)]
    versatile = add("versatile_thermostat", "hall", upper)
    controls = {"underlying_entities": radiators}
    hass.states.async_set(versatile, "heat", {"vtherm_over_climate": controls})
    # Schedules leave a thermostat alone that two areas have.
    assert async_suggest_area(hass, upper.id)["heating"] == {"climate": versatile}
    assert "heating" not in async_suggest_area(hass, lower.id)
    own = add("test", "b_heater", lower)
    assert async_suggest_area(hass, lower.id)["heating"] == {"climate": own}
