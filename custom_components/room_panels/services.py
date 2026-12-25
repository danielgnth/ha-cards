"""Actions for automations: tell something on displays."""

from pathlib import Path
from typing import Any, Final
from uuid import uuid4

import probatio

from homeassistant.core import HomeAssistant, ServiceCall, callback
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.service import async_set_service_schema
from homeassistant.util.yaml import load_yaml_dict

from .const import DOMAIN, SIGNAL_ROOMS_CHANGED
from .models import RoomConfig, css_color
from .notifications import DATA_NOTIFICATIONS, Notification
from .registry import DATA_REGISTRY
from .store import COLOR

_DESCRIPTIONS: Final = str(Path(__file__).parent / "services.yaml")

SERVICE_NOTIFY: Final = "notify"
SERVICE_DISMISS: Final = "dismiss_notification"

ATTR_CAMERA: Final = "camera"
ATTR_COLOR: Final = "color"
ATTR_DURATION: Final = "duration"
ATTR_ICON: Final = "icon"
ATTR_ID: Final = "id"
ATTR_MESSAGE: Final = "message"
ATTR_ROOMS: Final = "rooms"
ATTR_SPEAK: Final = "speak"
ATTR_TITLE: Final = "title"

_ROOMS: Final = {
    probatio.Optional(ATTR_ROOMS): probatio.All(cv.ensure_list, [cv.string])
}
_NOTIFY_SCHEMA: Final = probatio.Schema(
    {
        probatio.Required(ATTR_MESSAGE): cv.string,
        probatio.Optional(ATTR_TITLE): cv.string,
        **_ROOMS,
        probatio.Optional(ATTR_CAMERA): cv.entity_domain("camera"),
        probatio.Optional(ATTR_ICON, default="mdi:bell"): cv.icon,
        probatio.Optional(ATTR_COLOR): COLOR,
        probatio.Optional(ATTR_DURATION): cv.positive_int,
        probatio.Optional(ATTR_SPEAK): cv.boolean,
        probatio.Optional(ATTR_ID): cv.string,
    }
)
_DISMISS_SCHEMA: Final = probatio.Schema(
    {probatio.Required(ATTR_ID): cv.string, **_ROOMS}
)


async def async_register_services(hass: HomeAssistant) -> None:
    """Register the actions, and keep the choice of rooms up to date."""

    async def notify(call: ServiceCall) -> None:
        title, message = call.data.get(ATTR_TITLE), call.data[ATTR_MESSAGE]
        notification = Notification(
            id=call.data.get(ATTR_ID) or uuid4().hex,
            title=title,
            message=message,
            speech=f"{title}. {message}" if title else message,
            icon=call.data[ATTR_ICON],
            color=css_color(call.data.get(ATTR_COLOR)),
            camera=call.data.get(ATTR_CAMERA),
        )
        await hass.data[DATA_NOTIFICATIONS].async_show(
            [(room, notification) for room in _chosen_rooms(hass, call)],
            duration=call.data.get(ATTR_DURATION),
            speak=call.data.get(ATTR_SPEAK),
        )

    @callback
    def dismiss(call: ServiceCall) -> None:
        slugs = [room.slug for room in _chosen_rooms(hass, call)]
        hass.data[DATA_NOTIFICATIONS].async_dismiss(call.data[ATTR_ID], slugs)

    hass.services.async_register(DOMAIN, SERVICE_NOTIFY, notify, _NOTIFY_SCHEMA)
    hass.services.async_register(DOMAIN, SERVICE_DISMISS, dismiss, _DISMISS_SCHEMA)

    descriptions = await hass.async_add_executor_job(load_yaml_dict, _DESCRIPTIONS)

    @callback
    def describe() -> None:
        _describe(hass, descriptions)

    describe()
    async_dispatcher_connect(hass, SIGNAL_ROOMS_CHANGED, describe)


def _chosen_rooms(hass: HomeAssistant, call: ServiceCall) -> list[RoomConfig]:
    rooms = hass.data[DATA_REGISTRY].rooms
    chosen = call.data.get(ATTR_ROOMS)
    if not chosen:
        return list(rooms.values())
    if unknown := [slug for slug in chosen if slug not in rooms]:
        raise ServiceValidationError(
            translation_domain=DOMAIN,
            translation_key="unknown_room",
            translation_placeholders={"room": ", ".join(unknown)},
        )
    return [rooms[slug] for slug in chosen]


@callback
def _describe(hass: HomeAssistant, descriptions: dict[str, Any]) -> None:
    """Tell the automation editor which rooms there are."""
    options = [
        {"value": room.slug, "label": room.name}
        for room in hass.data[DATA_REGISTRY].rooms.values()
    ]
    for service, description in descriptions.items():
        fields = description["fields"]
        select = {**fields[ATTR_ROOMS]["selector"]["select"], "options": options}
        rooms = {**fields[ATTR_ROOMS], "selector": {"select": select}}
        async_set_service_schema(
            hass, DOMAIN, service, {"fields": {**fields, ATTR_ROOMS: rooms}}
        )
