"""Preset temperatures, which are the same as in Versatile Thermostat."""

import pytest
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry,
    async_mock_service,
)

from custom_components.room_panels.areas.heating.presets import changes
from homeassistant.helpers import device_registry as dr, entity_registry as er

from .test_heating import configure, plain
from .test_runner import CLIMATE, setup_house

ECO = "number.office_preset_eco_temp"
COMFORT = "number.central_preset_comfort_temp"


def override(temperatures, target=None, key="winter"):
    return {
        "id": key,
        "name": "Winter",
        "color": None,
        "is_enabled": True,
        "condition": {"kind": "manual", "options": {}},
        "rows": {},
        "presets": [{"target": target, "temperatures": temperatures}],
    }


@pytest.fixture
def versatile(hass):
    """A thermostat with a number of its own, or one that uses the central ones."""
    entry = MockConfigEntry(domain="versatile_thermostat")
    entry.add_to_hass(hass)
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=entry.entry_id, identifiers={("versatile_thermostat", "office")}
    )
    registry = er.async_get(hass)

    def add(domain, name, unique_id, *, on_device=True):
        registry.async_get_or_create(
            domain,
            "versatile_thermostat",
            unique_id,
            suggested_object_id=name,
            device_id=device.id if on_device else None,
        )

    add("climate", CLIMATE.split(".")[1], "office")
    return add


@pytest.fixture
def numbers(hass):
    """Behave like the numbers: report the new value."""
    calls = []

    async def set_value(call):
        calls.append((call.data["entity_id"], call.data["value"]))
        hass.states.async_set(call.data["entity_id"], str(call.data["value"]))

    hass.services.async_register("number", "set_value", set_value)
    return calls


def temperatures(manager, area="office"):
    return next(p for p in manager.schedules.state["presets"] if p["area"] == area)


def test_changes_by_layer_and_target():
    upper = override({"eco": 15}, key="away")
    lower = override({"eco": 18, "comfort": 21})
    lower["presets"].append({"target": "office", "temperatures": {"comfort": 22}})
    assert changes([upper, lower], [None]) == {"eco": 15, "comfort": 21}
    assert changes([upper, lower], ["office", None]) == {"eco": 15, "comfort": 22}
    assert changes([lower], ["upstairs", None]) == {"eco": 18, "comfort": 21}


async def test_borrows_the_number_while_an_override_applies(
    hass, manager, versatile, numbers
):
    versatile("number", "office_preset_eco_temp", "office_preset_eco_temp")
    hass.states.async_set(ECO, "17.0")
    plain(hass, 17)
    house = setup_house()
    house["schedules"].insert(0, override({"eco": 18.5}))
    await configure(hass, manager, house)
    assert not numbers
    assert temperatures(manager)["source"] == "versatile"
    assert temperatures(manager)["usual"] == {"eco": 17.0}

    manager.schedules.set_manual("winter", enabled=True)
    await hass.async_block_till_done()
    assert numbers == [(ECO, 18.5)]
    assert temperatures(manager)["usual"] == {"eco": 17.0}
    assert temperatures(manager)["now"] == {"eco": 18.5}

    # The usual one can be changed meanwhile, and waits.
    assert manager.schedules.set_preset("office", "eco", 16.5)
    await hass.async_block_till_done()
    assert numbers == [(ECO, 18.5)]

    manager.schedules.set_manual("winter", enabled=False)
    await hass.async_block_till_done()
    assert numbers == [(ECO, 18.5), (ECO, 16.5)]
    assert temperatures(manager)["now"] == {"eco": 16.5}


async def test_keeps_what_somebody_changed_in_versatile_thermostat(
    hass, manager, versatile, numbers
):
    versatile("number", "office_preset_eco_temp", "office_preset_eco_temp")
    hass.states.async_set(ECO, "17.0")
    plain(hass, 17)
    house = setup_house()
    house["schedules"].insert(0, override({"eco": 18.5}))
    await configure(hass, manager, house)
    manager.schedules.set_manual("winter", enabled=True)
    await hass.async_block_till_done()
    hass.states.async_set(ECO, "19.0")
    await hass.async_block_till_done()
    manager.schedules.set_manual("winter", enabled=False)
    await hass.async_block_till_done()
    assert numbers == [(ECO, 18.5)]
    assert hass.states.get(ECO).state == "19.0"


async def test_central_numbers_count_for_all(hass, manager, versatile, numbers):
    key = "central_configuration_preset_comfort_temp"
    versatile("number", "central_preset_comfort_temp", key, on_device=False)
    hass.states.async_set(COMFORT, "20.5")
    plain(hass, 17)
    await configure(hass, manager)
    assert temperatures(manager)["source"] == "central"
    assert temperatures(manager, None)["usual"]["comfort"] == 20.5
    assert manager.schedules.set_preset(None, "comfort", 21)
    await hass.async_block_till_done()
    assert numbers == [(COMFORT, 21)]
    assert temperatures(manager, None)["now"]["comfort"] == 21
    assert not manager.schedules.set_preset(None, "boost", 22)


async def test_other_thermostats_follow_an_override(hass, manager):
    calls = async_mock_service(hass, "climate", "set_temperature")
    plain(hass, 17)
    house = setup_house()
    house["schedules"].insert(0, override({"eco": 15}, target="office"))
    await configure(hass, manager, house)
    assert not calls
    manager.schedules.set_manual("winter", enabled=True)
    await hass.async_block_till_done()
    assert calls[-1].data["temperature"] == 15
    plain(hass, 15)
    manager.schedules.set_manual("winter", enabled=False)
    await hass.async_block_till_done()
    assert calls[-1].data["temperature"] == 17


async def test_survives_a_restart(hass, manager, versatile, numbers):
    versatile("number", "office_preset_eco_temp", "office_preset_eco_temp")
    hass.states.async_set(ECO, "17.0")
    plain(hass, 17)
    house = setup_house()
    house["schedules"].insert(0, override({"eco": 18.5}))
    await configure(hass, manager, house)
    manager.schedules.set_manual("winter", enabled=True)
    await hass.async_block_till_done()
    memory = manager.schedules.heating.snapshot()
    assert memory["borrowed"] == {ECO: {"usual": 17.0, "written": 18.5}}
