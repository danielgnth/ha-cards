"""An AI may answer anything."""

import pytest

from custom_components.room_panels.areas.drawing_import.reading import understood
from homeassistant.core import SupportsResponse
from homeassistant.exceptions import HomeAssistantError

AREAS = {"living": "Living room", "bath": "Bathroom"}
IMAGE = "0123456789abcdef" * 2


def room(name="Wohnen", x=250, y=500, area="living"):
    return {"name": name, "x": x, "y": y, "area": area}


def test_keeps_what_makes_sense():
    rooms = [
        room(),
        room("Twice", area="living"),
        room("Bad", x="700.5", area=""),
        room("Unknown", area="attic"),
        room("Outside", x=1200),
        room("  "),
        {"name": "No place"},
        "nonsense",
    ]
    reading = understood({"rooms": rooms, "width": "12.5"}, AREAS)
    assert [(r["name"], r["area"]) for r in reading["rooms"]] == [
        ("Wohnen", "living"),
        ("Twice", None),
        ("Bad", None),
        ("Unknown", None),
    ]
    assert reading["rooms"][0]["x"] == 0.25
    assert reading["width"] == 12.5


@pytest.mark.parametrize(
    "data", [None, "text", [], {"rooms": "x"}, {"rooms": None, "width": float("nan")}]
)
def test_understands_nothing_of_nonsense(data):
    assert understood(data, AREAS) == {"rooms": [], "width": None}


async def test_asks_the_chosen_ai(hass, loaded, hass_ws_client):
    calls = []

    async def answer(call):
        calls.append(call)
        if len(calls) > 1:
            raise HomeAssistantError if len(calls) == 2 else TimeoutError
        return {"data": {"rooms": [room(area="")], "width": 0}}

    hass.services.async_register(
        "ai_task", "generate_data", answer, supports_response=SupportsResponse.ONLY
    )
    client = await hass_ws_client(hass)
    command = {
        "type": "room_panels/areas/plan/read",
        "image": IMAGE,
        "entity_id": "ai_task.somebody",
    }
    await client.send_json_auto_id(command)
    result = (await client.receive_json())["result"]
    assert result["rooms"][0]["name"] == "Wohnen"
    assert result["width"] is None
    data = calls[0].data
    assert data["entity_id"] == "ai_task.somebody"
    assert data["attachments"][0]["media_content_id"].endswith(IMAGE)
    for _ in range(2):
        await client.send_json_auto_id(command)
        assert (await client.receive_json())["error"]["code"] == "failed"
    await client.send_json_auto_id({**command, "image": "../../secrets"})
    assert not (await client.receive_json())["success"]
