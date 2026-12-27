"""What needs attention in the whole house.

Worked out here, so that a display receives a few lines instead of the states of
every battery, window and update.
"""

from collections.abc import Callable
from datetime import datetime
from typing import Any, Final

from custom_components.room_panels.areas.manager import DATA_AREAS
from custom_components.room_panels.const import DOMAIN, SIGNAL_ROOMS_CHANGED
from homeassistant.components.lock import LockState
from homeassistant.const import (
    ATTR_DEVICE_CLASS,
    EVENT_STATE_CHANGED,
    STATE_CLOSED,
    STATE_OFF,
    STATE_ON,
    STATE_OPEN,
    STATE_UNAVAILABLE,
    STATE_UNKNOWN,
)
from homeassistant.core import (
    CALLBACK_TYPE,
    Event,
    EventStateChangedData,
    HomeAssistant,
    State,
    callback,
)
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.event import async_call_later

from .drafts import OPENING_DOMAINS
from .entities import async_area_of
from .protocol import HouseStatus, StatusCheck, StatusItem, StatusRequest
from .registry import DATA_REGISTRY

_BATTERY: Final = "battery"
_OPENINGS: Final = {"door", "garage_door", "opening", "window"}
_COVER_OPENINGS: Final = {"door", "garage", "gate", "window"}
_ALARMS: Final = {"carbon_monoxide", "gas", "heat", "moisture", "smoke"}
# Where the checks look, apart from the lights, which are those of the rooms.
_DOMAINS: Final[dict[StatusCheck, tuple[str, ...]]] = {
    "batteries": ("binary_sensor", "sensor"),
    "openings": OPENING_DOMAINS,
    "locks": ("lock",),
    "alarms": ("binary_sensor",),
    "updates": ("update",),
}

# Several states often change together, for example when a bridge reconnects.
_DELAY_SECONDS: Final = 0.5


def _check(state: State, battery_below: int) -> StatusCheck | None:
    """Return the check that this state belongs to, if it needs attention.

    What protects the house does unless it is surely fine. A lock that is offline may be
    open, and one that is still locking can get stuck.
    """
    device_class = state.attributes.get(ATTR_DEVICE_CLASS)
    match state.domain:
        case "sensor" if device_class == _BATTERY:
            level = _level(state)
            return "batteries" if level is not None and level < battery_below else None
        case "binary_sensor" if device_class == _BATTERY:
            return "batteries" if state.state == STATE_ON else None
        case "binary_sensor" if state.state != STATE_OFF:
            if device_class in _OPENINGS:
                return "openings"
            return "alarms" if device_class in _ALARMS else None
        case "cover" if state.state != STATE_CLOSED:
            return "openings" if device_class in _COVER_OPENINGS else None
        case "lock" if state.state != LockState.LOCKED:
            return "locks"
        case "update" if state.state == STATE_ON:
            return "updates"
    return None


def _domains(request: StatusRequest) -> frozenset[str]:
    return frozenset(
        domain for check in request["checks"] for domain in _DOMAINS.get(check, ())
    )


def is_open(state: State) -> bool:
    """Return if this is an open window, door or garage, and not one that is moving."""
    return state.state in (STATE_ON, STATE_OPEN) and _check(state, 0) == "openings"


def _is_unclear(state: State) -> bool:
    return state.state in (STATE_UNAVAILABLE, STATE_UNKNOWN)


def _level(state: State) -> float | None:
    try:
        return float(state.state)
    except ValueError:
        return None


def _value(state: State) -> float | str | None:
    if state.domain == "sensor":
        return _level(state)
    if state.domain == "update":
        version: str | None = state.attributes.get("latest_version")
        return version
    return None


@callback
def async_house_status(
    hass: HomeAssistant, request: StatusRequest, can_read: Callable[[str], bool]
) -> HouseStatus:
    """Return what needs attention, by check."""
    found: dict[StatusCheck, list[State]] = {check: [] for check in request["checks"]}
    for state in hass.states.async_all(_domains(request)):
        check = _check(state, request["battery_below"])
        if check and check in found:
            found[check].append(state)
    if "lights" in found:
        lights = hass.data[DATA_REGISTRY].lights
        states = (hass.states.get(light) for light in lights)
        found["lights"] = [s for s in states if s and s.state == STATE_ON]

    registry = er.async_get(hass)
    result: HouseStatus = {}
    for check, states_found in found.items():
        items: dict[str, StatusItem] = {}
        for state in states_found:
            entry = registry.async_get(state.entity_id)
            if (
                state.entity_id in request["ignored"]
                or (
                    entry
                    and (
                        entry.hidden
                        or (check == "openings" and entry.platform == DOMAIN)
                    )
                )
                or not can_read(state.entity_id)
            ):
                continue
            item = _item(hass, state, entry, by_device=check == "batteries")
            # Many devices report their battery twice, as a level and as "low".
            key = state.entity_id
            if check == "batteries" and entry and entry.device_id:
                key = entry.device_id
            if check == "openings" and (manager := hass.data.get(DATA_AREAS)):
                key = min(key, manager.paired.get(key, key))
            known = items.get(key)
            if (
                known is None
                or known["unclear"]
                or (check == "batteries" and known["value"] is None)
            ):
                items[key] = item
        result[check] = sorted(items.values(), key=_order)
    return result


def _order(item: StatusItem) -> tuple[bool, float, str]:
    value = item["value"]
    level = value if isinstance(value, float) else 0
    return (item["unclear"], level, item["name"].casefold())


def _item(
    hass: HomeAssistant,
    state: State,
    entry: er.RegistryEntry | None,
    *,
    by_device: bool,
) -> StatusItem:
    area = async_area_of(hass, state.entity_id)
    name = state.name
    if by_device and entry and entry.device_id:
        device = dr.async_get(hass).async_get(entry.device_id)
        name = (device and (device.name_by_user or device.name)) or name
    return {
        "entity": state.entity_id,
        "name": name,
        "area": area.name if area else None,
        "value": _value(state),
        "unclear": _is_unclear(state),
    }


class StatusWatcher:
    """Keeps one display up to date with the status of the house."""

    def __init__(
        self,
        hass: HomeAssistant,
        request: StatusRequest,
        can_read: Callable[[str], bool],
        send: Callable[[HouseStatus], None],
    ) -> None:
        """Initialize the watcher."""
        self._hass = hass
        self._request = request
        self._domains = _domains(request)
        self._can_read = can_read
        self._send = send
        self._sent: HouseStatus | None = None
        self._stop_listening: list[CALLBACK_TYPE] = []
        self._cancel_refresh: CALLBACK_TYPE | None = None

    @callback
    def async_start(self) -> None:
        """Send the status and start following changes."""
        listen = self._hass.bus.async_listen
        self._stop_listening = [
            listen(EVENT_STATE_CHANGED, self._schedule, event_filter=self._is_relevant),
            listen(er.EVENT_ENTITY_REGISTRY_UPDATED, self._schedule),
            async_dispatcher_connect(self._hass, SIGNAL_ROOMS_CHANGED, self._schedule),
        ]
        self._refresh()

    @callback
    def async_stop(self) -> None:
        """Stop following changes."""
        for stop in self._stop_listening:
            stop()
        self._stop_listening = []
        if self._cancel_refresh:
            self._cancel_refresh()
            self._cancel_refresh = None

    @callback
    def _is_relevant(self, data: EventStateChangedData) -> bool:
        """Return if a change may matter. Runs for every state in the house."""
        old, new = data["old_state"], data["new_state"]
        domain = data["entity_id"].partition(".")[0]
        if domain not in self._domains:
            return (
                "lights" in self._request["checks"]
                and data["entity_id"] in self._hass.data[DATA_REGISTRY].lights
                and (old and old.state) != (new and new.state)
            )
        return self._outcome(old) != self._outcome(new)

    def _outcome(self, state: State | None) -> tuple[object, ...] | None:
        """Return what a display would show of it, if anything."""
        check = _check(state, self._request["battery_below"]) if state else None
        if state is None or check not in self._request["checks"]:
            return None
        return (check, _value(state), _is_unclear(state))

    @callback
    def _schedule(self, _event: Event[Any] | None = None) -> None:
        if self._cancel_refresh is None:
            self._cancel_refresh = async_call_later(
                self._hass, _DELAY_SECONDS, self._refresh
            )

    @callback
    def _refresh(self, _now: datetime | None = None) -> None:
        self._cancel_refresh = None
        status = async_house_status(self._hass, self._request, self._can_read)
        if status != self._sent:
            self._sent = status
            self._send(status)
