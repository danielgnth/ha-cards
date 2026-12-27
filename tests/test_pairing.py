"""Tests for displays that log in with a code."""

from datetime import timedelta
from unittest.mock import patch

import pytest

from custom_components.room_panels.displays.pairing import (
    DATA_PAIRING,
    MAX_CODES_PER_ADDRESS,
    PairingFailedError,
)
from homeassistant.auth.const import GROUP_ID_USER
from homeassistant.core import HomeAssistant

URL = "/api/room_panels/pairing"


@pytest.fixture
async def display(hass: HomeAssistant, loaded, hass_client_no_auth):
    """Act as a display: send requests without a login."""
    client = await hass_client_no_auth()

    async def post(path: str, **data):
        response = await client.post(path, json=data)
        assert response.status == 200, await response.text()
        return await response.json()

    return post


@pytest.fixture
async def call(hass: HomeAssistant, loaded, hass_ws_client):
    """Act as an administrator in the editor."""
    client = await hass_ws_client(hass)

    async def send(command: str, **data):
        await client.send_json_auto_id(
            {"type": f"room_panels/editor/{command}", **data}
        )
        response = await client.receive_json()
        await hass.async_block_till_done()
        return response

    return send


async def _pair(display, call) -> str:
    """Pair a display and return its refresh token."""
    request = await display(URL, slug="living_room")
    assert (await call("pair_display", code=request["code"]))["success"]
    return (await display(f"{URL}/claim", secret=request["secret"]))["refresh_token"]


async def test_logs_in_as_a_user_without_rights(
    hass: HomeAssistant, loaded, display, call
) -> None:
    request = await display(URL, slug="living_room")
    assert len(request["code"]) == 6
    claim = {"secret": request["secret"]}
    assert await display(f"{URL}/claim", **claim) == {"state": "waiting"}

    paired = (await call("pair_display", code=request["code"]))["result"]
    assert paired["name"] == "Living room"
    result = await display(f"{URL}/claim", **claim)
    assert result["state"] == "paired"
    # The first answer may have been lost.
    assert await display(f"{URL}/claim", **claim) == result

    login = hass.auth.async_get_refresh_token_by_token(result["refresh_token"])
    assert not login.user.is_admin
    assert not login.user.is_owner
    assert login.user.local_only
    assert [group.id for group in login.user.groups] == [GROUP_ID_USER]
    # Never offered on a login page, and cannot be given more rights.
    assert login.user.system_generated


async def test_the_login_shows_rooms_but_changes_nothing(
    hass: HomeAssistant, display, call, hass_client_no_auth, hass_ws_client
) -> None:
    token = await _pair(display, call)
    # The way browsers get access.
    response = await (await hass_client_no_auth()).post(
        "/auth/token",
        data={
            "grant_type": "refresh_token",
            "refresh_token": token,
        },
    )
    assert response.status == 200
    access_token = (await response.json())["access_token"]
    socket = await hass_ws_client(hass, access_token)
    await socket.send_json_auto_id(
        {"type": "room_panels/subscribe_room", "slug": "living_room"}
    )
    assert (await socket.receive_json())["success"]
    assert (await socket.receive_json())["event"]["room"]["name"] == "Living room"
    await socket.send_json_auto_id(
        {"type": "room_panels/editor/pair_display", "code": "123456"}
    )
    assert (await socket.receive_json())["error"]["code"] == "unauthorized"


async def test_all_displays_share_one_user(
    hass: HomeAssistant, loaded, display, call
) -> None:
    tokens = [await _pair(display, call) for _ in range(2)]
    first, second = map(hass.auth.async_get_refresh_token_by_token, tokens)
    assert first.id != second.id
    assert first.user is second.user
    # Rooms are stored next to the user and must not overwrite it.
    await call("save", name="Office", config={})
    third = hass.auth.async_get_refresh_token_by_token(await _pair(display, call))
    assert third.user is first.user


async def test_codes_work_once_and_expire(
    hass: HomeAssistant, loaded, display, call, freezer
) -> None:
    async def code_of_new_display() -> tuple[str, str]:
        request = await display(URL, slug="living_room")
        return request["code"], request["secret"]

    async def error(code: str) -> str:
        return (await call("pair_display", code=code))["error"]["code"]

    code, secret = await code_of_new_display()
    wrong = f"{(int(code) + 1) % 1_000_000:06}"
    assert await error(wrong) == "code_unknown"
    assert (await call("pair_display", code=code))["success"]
    assert await error(code) == "code_unknown"
    freezer.tick(timedelta(minutes=2))
    assert await display(f"{URL}/claim", secret=secret) == {"state": "expired"}

    code, secret = await code_of_new_display()
    freezer.tick(timedelta(minutes=11))
    # Not through the connection of the editor, which does not survive the jump.
    with pytest.raises(PairingFailedError, match="code_unknown"):
        await hass.data[DATA_PAIRING].async_approve(code)
    assert await display(f"{URL}/claim", secret=secret) == {"state": "expired"}


async def test_an_address_cannot_collect_codes(display) -> None:
    secrets = [
        (await display(URL, slug="a"))["secret"]
        for _ in range(MAX_CODES_PER_ADDRESS + 1)
    ]
    states = [(await display(f"{URL}/claim", secret=s))["state"] for s in secrets]
    assert states == ["expired"] + ["waiting"] * MAX_CODES_PER_ADDRESS


async def test_removing_a_display_ends_its_login(
    hass: HomeAssistant, display, call, hass_admin_user
) -> None:
    token = await _pair(display, call)
    [listed] = (await call("displays"))["result"]
    assert listed["name"] == "Living room"
    # Logins of other users are none of our business.
    admin = next(iter(hass_admin_user.refresh_tokens))
    error = (await call("remove_display", display_id=admin))["error"]
    assert error["code"] == "display_missing"

    assert (await call("remove_display", display_id=listed["id"]))["success"]
    assert hass.auth.async_get_refresh_token_by_token(token) is None
    assert (await call("displays"))["result"] == []


async def test_removing_the_integration_logs_out_displays(
    hass: HomeAssistant, loaded, display, call
) -> None:
    token = await _pair(display, call)
    user = hass.auth.async_get_refresh_token_by_token(token).user
    await hass.config_entries.async_remove(loaded.entry_id)
    assert hass.auth.async_get_refresh_token_by_token(token) is None
    assert await hass.auth.async_get_user(user.id) is None


@pytest.mark.parametrize(
    ("data", "status"),
    [
        ({"slug": "a"}, 403),
        ({"slug": "a" * 101}, 400),
        ({}, 400),
    ],
)
async def test_refuses_displays_outside_and_nonsense(
    hass: HomeAssistant, loaded, hass_client_no_auth, data, status
) -> None:
    client = await hass_client_no_auth()
    with patch(
        "custom_components.room_panels.displays.views.is_local",
        return_value=status != 403,
    ):
        assert (await client.post(URL, json=data)).status == status


async def test_waits_until_the_integration_is_ready(
    hass: HomeAssistant, loaded, hass_client_no_auth
) -> None:
    await hass.config_entries.async_unload(loaded.entry_id)
    client = await hass_client_no_auth()
    response = await client.post(URL, json={"slug": "a"})
    assert response.status == 503
