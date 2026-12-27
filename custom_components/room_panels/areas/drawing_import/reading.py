"""Lets an AI of Home Assistant read what is written on a floor plan.

Which one, somebody has chosen in Home Assistant's settings. It only names rooms and
measures. Walls are found in the picture itself, which is more exact.
"""

import asyncio
from collections.abc import Mapping
import math
from typing import Any, Final

from custom_components.room_panels.areas.house.model import PlanReading, ReadRoom
from homeassistant.core import HomeAssistant, ServiceResponse

_THOUSAND: Final = 1000
_PATIENCE: Final = 180
"""In seconds. An AI at home may take a while."""
_LARGEST: Final = 500
"""No floor is wider, in metres."""

_TASK: Final = """\
The picture shows a floor plan of a home. Read what is written on it.

rooms: every room that has a name on the plan. For each of them:
- name: the name as it is written, without its size.
- x, y: a point in the middle of that room, in thousandths of the width and of the \
height of the picture, from its upper left corner.
- area: the id from the list below if it is the same room, also in another language. \
Otherwise an empty text. Use no id twice.

width: how wide the whole picture is in reality, in metres. Work it out from the \
dimensions that are written on the plan, or from the sizes of the rooms. 0 if nothing \
tells.

Known rooms, one per line as id: name
"""


def _number(value: object) -> float | None:
    if isinstance(value, bool) or not isinstance(value, int | float | str):
        return None
    try:
        number = float(value)
    except ValueError:
        return None
    return number if math.isfinite(number) else None


def _structure() -> dict[str, Any]:
    text = {"required": True, "selector": {"text": {}}}
    number = {"required": True, "selector": {"number": {"mode": "box"}}}
    fields = {"name": text, "x": number, "y": number, "area": text}
    return {
        "rooms": {
            "description": "The rooms with a name on the plan",
            "required": True,
            "selector": {"object": {"multiple": True, "fields": fields}},
        },
        "width": {
            "description": "Width of the picture in metres, or 0",
            "required": True,
            "selector": {"number": {"mode": "box"}},
        },
    }


def understood(data: object, areas: Mapping[str, str]) -> PlanReading:
    """Keep what makes sense of an answer, as an AI may say anything."""
    answer = data if isinstance(data, dict) else {}
    rooms: list[ReadRoom] = []
    left = set(areas)
    listed = answer.get("rooms")
    for room in listed if isinstance(listed, list) else []:
        if not isinstance(room, dict) or not isinstance(room.get("name"), str):
            continue
        x, y = _number(room.get("x")), _number(room.get("y"))
        name = room["name"].strip()[:60]
        if not name or x is None or y is None:
            continue
        if not (0 <= x <= _THOUSAND and 0 <= y <= _THOUSAND):
            continue
        area = room.get("area")
        known = area if isinstance(area, str) and area in left else None
        left.discard(known or "")
        rooms.append(
            {"name": name, "area": known, "x": x / _THOUSAND, "y": y / _THOUSAND}
        )
    width = _number(answer.get("width"))
    return {
        "rooms": rooms,
        "width": width if width and 1 < width < _LARGEST else None,
    }


async def async_read_plan(
    hass: HomeAssistant, image: str, entity: str, areas: Mapping[str, str]
) -> PlanReading:
    """Ask about a picture that has been uploaded to Home Assistant."""
    known = "\n".join(f"{key}: {name}" for key, name in areas.items())
    async with asyncio.timeout(_PATIENCE):
        answer = await _ask(hass, image, entity, _TASK + known)
    return understood((answer or {}).get("data"), areas)


async def _ask(
    hass: HomeAssistant, image: str, entity: str, instructions: str
) -> ServiceResponse:
    return await hass.services.async_call(
        "ai_task",
        "generate_data",
        {
            "task_name": "Read a floor plan",
            "entity_id": entity,
            "instructions": instructions,
            "structure": _structure(),
            "attachments": [
                {
                    "media_content_id": f"media-source://image_upload/{image}",
                    "media_content_type": "image/jpeg",
                }
            ],
        },
        blocking=True,
        return_response=True,
    )
