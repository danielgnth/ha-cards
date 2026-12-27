"""Sets the volume of a display while it speaks, and then back again."""

import asyncio
from dataclasses import dataclass
from datetime import datetime
import logging
from typing import Final

from homeassistant.components.media_player import (
    ATTR_MEDIA_VOLUME_LEVEL,
    DOMAIN as MEDIA_PLAYER,
)
from homeassistant.const import (
    ATTR_ENTITY_ID,
    SERVICE_VOLUME_SET,
    STATE_UNAVAILABLE,
    STATE_UNKNOWN,
)
from homeassistant.core import CALLBACK_TYPE, HassJob, HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.event import async_call_later

_LOGGER = logging.getLogger(__name__)

SPEECH_SECONDS: Final = 30
# The notification waits for it, so nobody may notice.
_TIMEOUT: Final = 1
_STEP: Final = 0.1
"""Displays only know ten volumes."""


@dataclass(slots=True)
class _Changed:
    before: float
    during: float
    cancel: CALLBACK_TYPE


class Loudness:
    """Knows how loud displays were before they had to say something."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Initialize without having changed any."""
        self._hass = hass
        self._changed: dict[str, _Changed] = {}

    async def async_set(self, player: str, volume: float) -> bool:
        """Set a volume for as long as a speech takes. Returns if that worked."""
        current = self._volume(player)
        if current is None:
            return False
        volume = max(volume, _STEP)
        before = current
        if changed := self._changed.pop(player, None):
            changed.cancel()
            before = changed.before

        @callback
        def restore(_now: datetime) -> None:
            self._restore(player)

        job = HassJob(restore, cancel_on_shutdown=True)
        self._changed[player] = _Changed(
            before, volume, async_call_later(self._hass, SPEECH_SECONDS, job)
        )
        return await self._async_send(player, volume)

    @callback
    def _restore(self, player: str) -> None:
        changed = self._changed.pop(player)
        current = self._volume(player)
        # Whoever turned it up or down meanwhile meant it.
        is_ours = current is not None and any(
            abs(current - known) < _STEP for known in (changed.during, changed.before)
        )
        if is_ours:
            self._hass.async_create_task(
                self._async_send(player, changed.before), "room_panels volume"
            )

    def _volume(self, player: str) -> float | None:
        state = self._hass.states.get(player)
        if state is None or state.state in (STATE_UNAVAILABLE, STATE_UNKNOWN):
            return None
        volume = state.attributes.get(ATTR_MEDIA_VOLUME_LEVEL)
        return float(volume) if volume is not None else None

    async def _async_send(self, player: str, volume: float) -> bool:
        data = {ATTR_ENTITY_ID: player, ATTR_MEDIA_VOLUME_LEVEL: volume}
        try:
            async with asyncio.timeout(_TIMEOUT):
                await self._hass.services.async_call(
                    MEDIA_PLAYER, SERVICE_VOLUME_SET, data, blocking=True
                )
        except (HomeAssistantError, TimeoutError) as err:
            _LOGGER.warning("Cannot set the volume of %s: %r", player, err)
            return False
        return True
