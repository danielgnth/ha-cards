"""Better Areas editor and thermostat commands."""

from datetime import date
from pathlib import Path
from typing import Any, get_args

import probatio

from homeassistant.auth.permissions.const import POLICY_CONTROL, POLICY_READ
from homeassistant.components import websocket_api as ws
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.storage import STORAGE_DIR

from .drawing_import.reading import async_read_plan
from .house.model import ScheduleKind
from .house.store import checked_house
from .manager import DATA_AREAS, ConflictError
from .map_import.places import Middle
from .map_import.survey import NothingFoundError, async_survey
from .schedules.chauffage import convert, load


@callback
def async_register_areas(hass: HomeAssistant) -> None:
    """Register commands once, independently of entry reloads."""
    for command in (
        handle_subscribe,
        handle_save,
        handle_suggest,
        handle_draft,
        handle_schedules,
        handle_preview,
        handle_resume,
        handle_import,
        handle_survey,
        handle_read_plan,
        handle_surroundings,
        handle_save_surroundings,
        handle_preset,
        handle_hold,
        handle_release,
        handle_pause,
        handle_thermostat,
    ):
        ws.async_register_command(hass, command)


@ws.websocket_command({probatio.Required("type"): "room_panels/areas/subscribe"})
@ws.require_admin
@callback
def handle_subscribe(
    hass: HomeAssistant, connection: ws.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Send the house now and after changes."""
    manager = hass.data[DATA_AREAS]
    message_id = msg["id"]

    @callback
    def send() -> None:
        connection.send_event(message_id, manager.snapshot())

    connection.subscriptions[message_id] = manager.listen(send)
    connection.send_result(message_id)
    send()


@ws.websocket_command(
    {
        probatio.Required("type"): "room_panels/areas/save",
        probatio.Required("house"): object,
        probatio.Required("revision"): int,
    }
)
@ws.require_admin
@callback
def handle_save(
    hass: HomeAssistant, connection: ws.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Save only if the editor still has the current revision."""
    try:
        revision = hass.data[DATA_AREAS].save(msg["house"], msg["revision"])
    except ConflictError:
        connection.send_error(
            msg["id"], "conflict", "The house has changed. Reload before saving."
        )
    except probatio.Invalid as err:
        connection.send_error(msg["id"], "invalid", str(err))
    else:
        connection.send_result(msg["id"], {"revision": revision})


@ws.websocket_command(
    {
        probatio.Required("type"): "room_panels/areas/suggest",
        probatio.Required("area"): str,
    }
)
@ws.require_admin
@callback
def handle_suggest(
    hass: HomeAssistant, connection: ws.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Suggest sources for one area."""
    connection.send_result(msg["id"], hass.data[DATA_AREAS].suggest(msg["area"]))


@ws.websocket_command({probatio.Required("type"): "room_panels/areas/draft"})
@ws.require_admin
@callback
def handle_draft(
    hass: HomeAssistant, connection: ws.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Send a house to start from."""
    connection.send_result(msg["id"], hass.data[DATA_AREAS].draft())


@ws.websocket_command(
    {probatio.Required("type"): "room_panels/areas/schedules/subscribe"}
)
@ws.require_admin
@callback
def handle_schedules(
    hass: HomeAssistant, connection: ws.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Send what applies now and after each change."""
    runner = hass.data[DATA_AREAS].schedules
    message_id = msg["id"]

    @callback
    def send() -> None:
        connection.send_event(message_id, runner.state)

    connection.subscriptions[message_id] = runner.listen(send)
    connection.send_result(message_id)
    send()


@ws.websocket_command(
    {
        probatio.Required("type"): "room_panels/areas/schedules/preview",
        probatio.Required("house"): object,
        probatio.Optional("layers"): [str],
        probatio.Required("day"): str,
    }
)
@ws.require_admin
@callback
def handle_preview(
    hass: HomeAssistant, connection: ws.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Preview an unsaved house, with its conditions or with the given layers."""
    manager = hass.data[DATA_AREAS]
    try:
        day = date.fromisoformat(msg["day"])
        house = checked_house(msg["house"])
        result = manager.schedules.preview(house, msg.get("layers"), day)
    except (probatio.Invalid, ValueError, OverflowError) as err:
        connection.send_error(msg["id"], "invalid", str(err))
    else:
        connection.send_result(msg["id"], result)


@ws.websocket_command(
    {
        probatio.Required("type"): "room_panels/areas/schedules/resume",
        probatio.Required("kind"): probatio.In(get_args(ScheduleKind.__value__)),
        probatio.Required("area"): str,
    }
)
@ws.require_admin
@callback
def handle_resume(
    hass: HomeAssistant, connection: ws.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Release a manual hold."""
    hass.data[DATA_AREAS].schedules.resume(msg["kind"], msg["area"])
    connection.send_result(msg["id"])


@ws.websocket_command(
    {
        probatio.Required("type"): "room_panels/areas/presets/set",
        probatio.Required("area"): probatio.Any(str, None),
        probatio.Required("preset"): str,
        probatio.Required("temperature"): probatio.All(
            probatio.Coerce(float), probatio.Range(min=0, max=100)
        ),
    }
)
@ws.require_admin
@callback
def handle_preset(
    hass: HomeAssistant, connection: ws.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Change a temperature in Versatile Thermostat, at once."""
    schedules = hass.data[DATA_AREAS].schedules
    if schedules.set_preset(msg["area"], msg["preset"], msg["temperature"]):
        connection.send_result(msg["id"])
    else:
        connection.send_error(msg["id"], "not_found", "Not in Versatile Thermostat")


@ws.websocket_command({probatio.Required("type"): "room_panels/areas/schedules/import"})
@ws.require_admin
@ws.async_response
async def handle_import(
    hass: HomeAssistant, connection: ws.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Send the schedules of Chauffage. Nothing is stored."""
    storage = Path(hass.config.path(STORAGE_DIR))
    if (data := await hass.async_add_executor_job(load, storage)) is None:
        connection.send_error(msg["id"], "not_found", "Chauffage is not installed")
        return
    house = hass.data[DATA_AREAS].snapshot()["house"]
    if entries := hass.config_entries.async_entries("chauffage"):
        data["options"] = entries[0].options
    connection.send_result(msg["id"], convert(data, house))


@ws.websocket_command(
    {
        probatio.Required("type"): "room_panels/areas/survey",
        probatio.Required("latitude"): cv.latitude,
        probatio.Required("longitude"): cv.longitude,
    }
)
@ws.require_admin
@ws.async_response
async def handle_survey(
    hass: HomeAssistant, connection: ws.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Ask maps about a place. Nothing is stored."""
    try:
        survey = await async_survey(hass, Middle(msg["latitude"], msg["longitude"]))
    except NothingFoundError:
        connection.send_error(msg["id"], "not_found", "No map knows this place")
    else:
        connection.send_result(msg["id"], survey)


@ws.websocket_command(
    {
        probatio.Required("type"): "room_panels/areas/plan/read",
        probatio.Required("image"): probatio.All(
            str, probatio.Match(r"^[0-9a-f]{32}\Z")
        ),
        probatio.Required("entity_id"): cv.entity_domain("ai_task"),
    }
)
@ws.require_admin
@ws.async_response
async def handle_read_plan(
    hass: HomeAssistant, connection: ws.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Read an uploaded floor plan with an AI. Nothing is stored."""
    areas = {a["id"]: a["name"] for a in hass.data[DATA_AREAS].snapshot()["areas"]}
    try:
        reading = await async_read_plan(hass, msg["image"], msg["entity_id"], areas)
    except (HomeAssistantError, TimeoutError, probatio.Invalid) as err:
        connection.send_error(msg["id"], "failed", str(err))
    else:
        connection.send_result(msg["id"], reading)


@ws.websocket_command({probatio.Required("type"): "room_panels/areas/surroundings"})
@ws.require_admin
@callback
def handle_surroundings(
    hass: HomeAssistant, connection: ws.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Send what is around the house, or nothing."""
    connection.send_result(msg["id"], hass.data[DATA_AREAS].surroundings.value)


@ws.websocket_command(
    {
        probatio.Required("type"): "room_panels/areas/surroundings/save",
        probatio.Required("surroundings"): object,
    }
)
@ws.require_admin
@ws.async_response
async def handle_save_surroundings(
    hass: HomeAssistant, connection: ws.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Replace what is around the house, or forget it."""
    try:
        await hass.data[DATA_AREAS].surroundings.async_save(msg["surroundings"])
    except probatio.Invalid as err:
        connection.send_error(msg["id"], "invalid", str(err))
    else:
        connection.send_result(msg["id"])


def _thermostat(command: str, **options: Any) -> dict[Any, Any]:
    return {
        probatio.Required("type"): f"room_panels/areas/thermostat/{command}",
        probatio.Required("entity_id"): cv.entity_domain("climate"),
        **{probatio.Optional(k): v for k, v in options.items()},
    }


def _allowed(connection: ws.ActiveConnection, entity: str) -> bool:
    return all(
        connection.user.permissions.check_entity(entity, policy)
        for policy in (POLICY_READ, POLICY_CONTROL)
    )


@ws.websocket_command(_thermostat("subscribe"))
@callback
def handle_thermostat(
    hass: HomeAssistant, connection: ws.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Follow a single thermostat while the user may control it."""
    runner = hass.data[DATA_AREAS].schedules
    entity = msg["entity_id"]
    key = msg["id"]
    if not _allowed(connection, entity):
        connection.send_error(key, "unauthorized", "Access denied")
        return
    last: object = object()

    @callback
    def send() -> None:
        nonlocal last
        result = runner.thermostat(entity) if _allowed(connection, entity) else None
        if result != last:
            last = result
            connection.send_event(key, result)

    connection.subscriptions[key] = runner.observe(send)
    connection.send_result(key)
    send()


def _change(
    hass: HomeAssistant, connection: ws.ActiveConnection, msg: dict[str, Any]
) -> None:
    entity = msg["entity_id"]
    key = msg["id"]
    if not _allowed(connection, entity):
        connection.send_error(key, "unauthorized", "Access denied")
        return
    runner = hass.data[DATA_AREAS].schedules
    try:
        area = runner.area_for(entity)
        match msg["type"].rsplit("/", 1)[1]:
            case "hold":
                runner.hold(entity, msg)
            case "release":
                runner.resume("heating", area)
            case "pause":
                runner.pause(area, paused=msg["is_paused"])
    except ValueError, OverflowError:
        connection.send_error(key, "invalid", "Invalid heating schedule or hold")
        return
    connection.send_result(key)


@ws.websocket_command(
    _thermostat(
        "hold",
        value=str,
        minutes=probatio.All(int, probatio.Range(min=1)),
        until=probatio.Any(str, None),
        end=probatio.In(["next"]),
    )
)
@callback
def handle_hold(
    hass: HomeAssistant, connection: ws.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Set or extend a hold."""
    _change(hass, connection, msg)


@ws.websocket_command(_thermostat("release"))
@callback
def handle_release(
    hass: HomeAssistant, connection: ws.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Release a hold."""
    _change(hass, connection, msg)


@ws.websocket_command({**_thermostat("pause"), probatio.Required("is_paused"): bool})
@callback
def handle_pause(
    hass: HomeAssistant, connection: ws.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Pause or resume the area's schedule."""
    _change(hass, connection, msg)
