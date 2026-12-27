"""Keeps what maps know about the place, apart from the house itself."""

import json
import logging
import math
from typing import Any, Final, cast
from zlib import crc32

import probatio as p

from custom_components.room_panels.areas.house.model import Surroundings
from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store

_LOGGER = logging.getLogger(__name__)

VERSION: Final = 1
KEY: Final = "room_panels.surroundings"


def _finite(value: float) -> float:
    if not math.isfinite(value):
        msg = "Expected a finite number"
        raise p.Invalid(msg)
    return value


_NUMBER = p.All(float, _finite)
_SCHEMA = p.Schema(
    {
        p.Required("x"): _NUMBER,
        p.Required("y"): _NUMBER,
        p.Optional("latitude"): p.All(_NUMBER, p.Range(min=-90, max=90)),
        p.Optional("longitude"): p.All(_NUMBER, p.Range(min=-180, max=180)),
        p.Required("grids"): p.All(
            [
                {
                    p.Required("x"): _NUMBER,
                    p.Required("y"): _NUMBER,
                    p.Required("step"): p.All(
                        _NUMBER, p.Range(min=0, min_included=False)
                    ),
                    p.Required("columns"): p.All(int, p.Range(min=2, max=200)),
                    p.Required("heights"): p.All([_NUMBER], p.Length(max=40_000)),
                }
            ],
            p.Length(max=3),
        ),
        p.Required("neighbours"): p.All(
            [
                {
                    p.Required("base"): _NUMBER,
                    p.Required("roof"): p.All([_NUMBER], p.Length(max=20_000)),
                }
            ],
            p.Length(max=500),
        ),
        p.Required("sources"): [str],
    }
)


def checked_surroundings(data: object) -> Surroundings:
    """Validate what is stored, as everything from maps is somebody else's."""
    result = cast(Surroundings, _SCHEMA(data))
    for grid in result["grids"]:
        rows, rest = divmod(len(grid["heights"]), grid["columns"])
        if rows < 2 or rest:  # noqa: PLR2004
            msg = "A grid needs whole rows"
            raise p.Invalid(msg)
    return result


class SurroundingsStore:
    """It can always be asked for again, so a broken one is just forgotten."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Open the versioned store."""
        self._store = Store[Any](hass, VERSION, KEY)
        self.value: Surroundings | None = None
        self._revision = 0

    async def async_load(self) -> None:
        """Read what is stored, if anything."""
        if (data := await self._store.async_load()) is None:
            return
        try:
            self._set(checked_surroundings(data))
        except p.Invalid as err:
            _LOGGER.warning("The surroundings of the house cannot be read: %s", err)

    @property
    def revision(self) -> int:
        """Return a number that belongs to the content, 0 if there is none."""
        return self._revision

    def save(self, value: Surroundings | None) -> None:
        """Replace it with something checked, or forget it. Written with the house."""
        self._set(value)
        self._store.async_delay_save(lambda: self.value, 5)

    def _set(self, value: Surroundings | None) -> None:
        self.value = value
        self._revision = (
            crc32(json.dumps(value, sort_keys=True).encode()) if value else 0
        )
