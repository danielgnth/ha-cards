"""Tests for what displays show on top of their room."""

import asyncio
from datetime import timedelta
from unittest.mock import patch

import pytest
from pytest_homeassistant_custom_component.common import (
    async_fire_time_changed,
    async_mock_service,
)

from custom_components.room_panels.notifications.center import DATA_NOTIFICATIONS
from custom_components.room_panels.rooms.registry import DATA_REGISTRY
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import (
    area_registry as ar,
    device_registry as dr,
    entity_registry as er,
)
from homeassistant.helpers.service import async_get_all_descriptions
from homeassistant.util import dt as dt_util

from .test_airing import LEFT, RIGHT, airing_house

WINDOW = {"device_class": "window", "friendly_name": "Kitchen window"}


@pytest.fixture
async def client(hass: HomeAssistant, loaded, hass_ws_client):
    return await hass_ws_client(hass)


@pytest.fixture
def configure(hass: HomeAssistant, loaded):
    """Return what replaces all rooms."""

    async def configure(**rooms) -> None:
        named = {slug: {"name": slug.title(), **room} for slug, room in rooms.items()}
        hass.config_entries.async_update_entry(loaded, data={"rooms": named})
        await hass.async_block_till_done()

    return configure


@pytest.fixture
def notify(hass: HomeAssistant):
    async def notify(service: str = "notify", **data) -> None:
        await hass.services.async_call("room_panels", service, data, blocking=True)

    return notify


async def subscribe(client, slug: str = "living_room"):
    await client.send_json_auto_id(
        {"type": "room_panels/subscribe_notifications", "slug": slug}
    )
    assert (await client.receive_json())["success"]
    return await received(client)


async def received(client):
    return (await client.receive_json())["event"]["notifications"]


async def is_silent(client) -> bool:
    await client.send_json_auto_id({"type": "ping"})
    return (await client.receive_json())["type"] == "pong"


async def wait(hass: HomeAssistant, freezer, **duration) -> None:
    freezer.tick(timedelta(**duration))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()


async def test_shows_replaces_and_dismisses(
    hass: HomeAssistant, client, notify, configure
) -> None:
    await configure(living_room={}, garden={})
    assert await subscribe(client) == []
    await notify(message="Elsewhere", rooms=["garden"])
    await notify(message="Done", id="laundry", icon="mdi:sofa", color=[1, 2, 3])
    [shown] = await received(client)
    assert (shown["id"], shown["title"], shown["message"]) == ("laundry", None, "Done")
    assert (shown["color"], shown["camera"]) == ("rgb(1, 2, 3)", None)
    assert shown["icon"].startswith("M")
    first = shown["occurrence"]

    await notify(message="Emptied", title="Washing machine", id="laundry")
    [shown] = await received(client)
    assert (shown["title"], shown["message"]) == ("Washing machine", "Emptied")
    assert shown["occurrence"] != first

    await notify(message="Later")
    assert [item["message"] for item in await received(client)] == ["Later", "Emptied"]
    # As the automation editor sends it when nothing is chosen.
    await notify("dismiss_notification", id="laundry", rooms=[])
    assert [item["message"] for item in await received(client)] == ["Later"]

    with pytest.raises(ServiceValidationError):
        await notify(message="Nowhere", rooms=["cellar"])


async def test_a_display_dismisses_only_its_own(
    hass: HomeAssistant, client, notify, configure
) -> None:
    await configure(living_room={}, garden={})
    await notify(message="Hello", id="a")
    assert len(await subscribe(client)) == 1
    dismiss = {"type": "room_panels/dismiss_notification", "notification": "a"}
    await client.send_json_auto_id({**dismiss, "slug": "living_room"})
    assert await received(client) == []
    assert (await client.receive_json())["success"]
    assert len(await subscribe(client, "garden")) == 1


async def test_disappears_after_its_duration(
    hass: HomeAssistant, client, notify, freezer
) -> None:
    await subscribe(client)
    await notify(message="Short", duration=30)
    assert len(await received(client)) == 1
    await wait(hass, freezer, seconds=31)
    assert await received(client) == []


async def test_both_sashes_make_one_reminder(hass, manager, configure, freezer, client):
    manager.save(airing_house(), manager.revision)
    await configure(living_room={"openings_after": 10})
    hass.states.async_set(LEFT, "on", WINDOW)
    hass.states.async_set(RIGHT, "on", WINDOW)
    await wait(hass, freezer, minutes=11)
    [notice] = await subscribe(client)
    assert notice["title"] == "Kitchen window"


async def test_tells_about_windows_left_open_elsewhere(
    hass: HomeAssistant, client, configure, freezer
) -> None:
    kitchen = ar.async_get(hass).async_create("Kitchen")
    registry = er.async_get(hass)
    window = registry.async_get_or_create(
        "binary_sensor", "test", "1", suggested_object_id="window"
    ).entity_id
    registry.async_update_entity(window, area_id=kitchen.id)
    office = {"openings_after": 10, "language": "de"}
    rooms = {
        "living_room": {"openings_after": 10},
        "office": office,
        "kitchen": {"openings_after": 10, "area": kitchen.id},
        "bath": {"openings_after": 10, "openings_ignored": [window]},
        "garden": {},
    }
    await configure(**rooms)
    assert await subscribe(client) == []

    hass.states.async_set(window, "on", WINDOW)
    await wait(hass, freezer, minutes=9)
    assert await is_silent(client)
    # Attributes change nothing about how long it has been open.
    hass.states.async_set(window, "on", {**WINDOW, "battery": 1})
    since = dt_util.as_local(hass.states.get(window).last_changed)
    await wait(hass, freezer, minutes=2)
    [shown] = await received(client)
    assert shown["title"] == "Kitchen window"
    assert shown["message"] == f"Kitchen · Open since {since:%H:%M}"
    [german] = await subscribe(client, "office")
    assert german["message"] == f"Kitchen · Offen seit {since:%H:%M} Uhr"
    for elsewhere in ("kitchen", "bath", "garden"):
        assert await subscribe(client, elsewhere) == []

    # Saving a room starts over, but nobody is told twice.
    await client.send_json_auto_id(
        {
            "type": "room_panels/dismiss_notification",
            "slug": "living_room",
            "notification": shown["id"],
        }
    )
    assert await received(client) == []
    await client.receive_json()
    await configure(**rooms, cellar={})
    await wait(hass, freezer, minutes=1)
    assert await is_silent(client)

    hass.states.async_set(window, "off", WINDOW)
    await hass.async_block_till_done()
    assert await received(client) == []
    hass.states.async_set(window, "on", WINDOW)
    await wait(hass, freezer, minutes=11)
    assert len(await received(client)) == 1


async def test_hides_an_open_window_once_nobody_wants_to_know(
    hass: HomeAssistant, client, configure, freezer
) -> None:
    await configure(living_room={"openings_after": 10})
    await subscribe(client)
    hass.states.async_set("binary_sensor.window", "on", WINDOW)
    await wait(hass, freezer, minutes=11)
    assert len(await received(client)) == 1
    await configure(living_room={})
    assert await received(client) == []


async def test_forgets_only_the_rooms_that_no_longer_want_to_know(
    hass: HomeAssistant, client, configure, freezer
) -> None:
    kitchen = ar.async_get(hass).async_create("Kitchen")
    window = (
        er.async_get(hass)
        .async_get_or_create("binary_sensor", "test", "1", suggested_object_id="window")
        .entity_id
    )
    er.async_get(hass).async_update_entity(window, area_id=kitchen.id)
    wanted = {"openings_after": 10}
    await configure(living_room=wanted, bath=wanted, office=wanted, hall=wanted)
    hass.states.async_set(window, "on", WINDOW)
    await wait(hass, freezer, minutes=11)
    center = hass.data[DATA_NOTIFICATIONS]
    assert len(center.async_shown()) == 4
    await configure(
        living_room=wanted,
        bath={},
        office={**wanted, "openings_ignored": [window]},
        hall={**wanted, "area": kitchen.id},
    )
    assert center.async_shown() == [("living_room", f"opening:{window}")]


async def test_tells_nobody_about_what_they_may_not_see(
    hass: HomeAssistant,
    configure,
    freezer,
    notify,
) -> None:
    await configure(living_room={"openings_after": 10})
    hass.states.async_set("binary_sensor.window", "on", WINDOW)
    await wait(hass, freezer, minutes=11)
    await notify(message="For everyone", camera="camera.door")
    center = hass.data[DATA_NOTIFICATIONS]
    assert len(center.async_payload("living_room", lambda _: True)) == 2
    [shown] = center.async_payload("living_room", lambda _: False)
    assert (shown["message"], shown["camera"]) == ("For everyone", None)


async def test_a_garage_that_is_moving_is_not_left_open(
    hass: HomeAssistant, configure, freezer
) -> None:
    await configure(living_room={"openings_after": 5})
    center = hass.data[DATA_NOTIFICATIONS]
    garage = {"device_class": "garage"}
    hass.states.async_set("cover.garage", "open", garage)
    await wait(hass, freezer, minutes=4, seconds=50)
    hass.states.async_set("cover.garage", "closing", garage)
    await wait(hass, freezer, minutes=1)
    assert center.async_shown() == []
    # It counts from when it stood open.
    hass.states.async_set("cover.garage", "opening", garage)
    await wait(hass, freezer, minutes=4)
    hass.states.async_set("cover.garage", "open", garage)
    await wait(hass, freezer, minutes=4)
    assert center.async_shown() == []
    await wait(hass, freezer, minutes=2)
    assert len(center.async_shown()) == 1


async def test_a_window_that_is_closed_in_time_is_not_worth_it(
    hass: HomeAssistant, configure, freezer
) -> None:
    await configure(living_room={"openings_after": 10})
    hass.states.async_set("binary_sensor.window", "on", WINDOW)
    await wait(hass, freezer, minutes=5)
    hass.states.async_set("binary_sensor.window", "off", WINDOW)
    await wait(hass, freezer, minutes=10)
    # The connection does not survive such a jump in time.
    center = hass.data[DATA_NOTIFICATIONS]
    assert center.async_payload("living_room", lambda _: True) == []


@pytest.mark.parametrize(
    ("entity_id", "states"),
    [
        ("event.bell", ["unknown", "2026-01-01T10:00:00+00:00"]),
        ("binary_sensor.bell", ["off", "on"]),
    ],
)
async def test_the_doorbell_shows_the_camera_beside_it(  # noqa: PLR0913, PLR0917
    hass: HomeAssistant, loaded, client, configure, freezer, entity_id, states
) -> None:
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=loaded.entry_id, identifiers={("test", "door")}
    )
    for domain in (entity_id.partition(".")[0], "camera"):
        er.async_get(hass).async_get_or_create(
            domain, "test", "a", suggested_object_id="bell", device_id=device.id
        )
    await configure(living_room={"doorbells": [{"entity": entity_id, "name": "Door"}]})
    await subscribe(client)
    before, rung = states
    # Home Assistant starts: this happened yesterday.
    for state in ("unavailable", rung, "unavailable", before):
        hass.states.async_set(entity_id, state)
        await hass.async_block_till_done()
    assert await is_silent(client)

    hass.states.async_set(entity_id, rung)
    [shown] = await received(client)
    assert (shown["title"], shown["message"]) == ("Door", "Someone is at the door")
    assert shown["camera"]["entity"] == "camera.bell"
    await wait(hass, freezer, seconds=61)
    assert await received(client) == []


async def test_speaks_on_the_display_or_on_a_player(
    hass: HomeAssistant, client, notify, configure
) -> None:
    # Without any engine it is only shown.
    await notify(message="Silent", speak=True)
    assert (await subscribe(client))[0]["audio"] is None

    hass.config.components.add("tts")
    speaker = {"media_player": "media_player.kitchen", "announce": True}
    spoken = {"announce": True, "announce_volume": 40}
    await configure(living_room=spoken, kitchen=speaker, bath=speaker)
    calls = async_mock_service(hass, "tts", "speak")
    # The real one needs packages that Home Assistant only installs when it is used.
    with patch("homeassistant.components.tts", create=True) as tts:
        create = tts.async_create_stream
        create.return_value.url = "/api/tts_proxy/a.mp3"
        await notify(title="Oven", message="Done", id="oven")
        await hass.async_block_till_done()
        shown = (await received(client))[0]
        assert (shown["audio"], shown["volume"]) == ("/api/tts_proxy/a.mp3", 40)
        create.return_value.async_set_message.assert_called_once_with("Oven. Done")
        # Both rooms have the same player.
        [call] = calls
        assert call.data["media_player_entity_id"] == "media_player.kitchen"
        await notify(message="Quiet", id="oven", speak=False)
        assert (await received(client))[0]["audio"] is None


async def test_the_end_of_one_does_not_take_the_next_with_it(
    hass: HomeAssistant, loaded, notify, freezer
) -> None:
    icon = hass.loop.create_future()
    asked = asyncio.Event()

    def resolve(_icons) -> asyncio.Future[dict[str, str]]:
        asked.set()
        return icon

    await notify(id="a", message="First", duration=30)
    with patch.object(hass.data[DATA_REGISTRY].icons, "async_resolve", resolve):
        # Not a task that `async_block_till_done()` waits for.
        task = asyncio.create_task(notify(id="a", message="Second"))
        await asked.wait()
        freezer.tick(timedelta(seconds=31))
        async_fire_time_changed(hass)
        center = hass.data[DATA_NOTIFICATIONS]
        assert center.async_shown() == []
        icon.set_result({})
        await task
    assert center.async_shown() == [("living_room", "a")]


async def test_what_happens_while_an_icon_is_read_counts(
    hass: HomeAssistant, loaded, notify
) -> None:
    center = hass.data[DATA_NOTIFICATIONS]
    icons = hass.data[DATA_REGISTRY].icons
    waiting: list[asyncio.Future[dict[str, str]]] = []
    asked = asyncio.Event()

    def resolve(_icons) -> asyncio.Future[dict[str, str]]:
        waiting.append(hass.loop.create_future())
        asked.set()
        return waiting[-1]

    async def start(**data) -> asyncio.Task[None]:
        asked.clear()
        task = hass.async_create_task(notify(id="a", **data))
        await asked.wait()
        return task

    def messages() -> list[str]:
        shown = center.async_payload("living_room", lambda _: True)
        return [item["message"] for item in shown]

    with patch.object(icons, "async_resolve", resolve):
        slow, fast = await start(message="Old"), await start(message="New")
        waiting[1].set_result({})
        await fast
        waiting[0].set_result({})
        await slow
        assert messages() == ["New"]

        late = await start(message="Dismissed before it was there")
        await notify("dismiss_notification", id="a")
        waiting[2].set_result({})
        await late
        assert messages() == []


async def test_forgets_what_a_deleted_room_was_told(
    hass: HomeAssistant, client, notify, configure
) -> None:
    await configure(living_room={}, garden={})
    await notify(message="For long")
    await configure(garden={})
    await configure(living_room={}, garden={})
    assert await subscribe(client) == []
    assert len(await subscribe(client, "garden")) == 1


async def test_describes_the_action_with_the_rooms(
    hass: HomeAssistant, configure
) -> None:
    await configure(garden={})
    described = (await async_get_all_descriptions(hass))["room_panels"]
    rooms = described["notify"]["fields"]["rooms"]["selector"]["select"]["options"]
    assert rooms == [{"value": "garden", "label": "Garden"}]
