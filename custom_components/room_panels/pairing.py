"""Logs in displays with a code, as a user without administrator rights.

A display without a login asks for a code and shows it. An administrator enters
that code in the editor. Then the display, which alone knows the secret that came
with the code, picks up its login.
"""

import asyncio
from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import StrEnum
import secrets
from typing import Any, Final

from homeassistant.auth.const import GROUP_ID_USER
from homeassistant.auth.models import RefreshToken, User
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.util import dt as dt_util
from homeassistant.util.hass_dict import HassKey

from .const import CONF_DISPLAY_USER, DOMAIN
from .registry import DATA_REGISTRY

USER_NAME: Final = "Room Panels displays"

CODE_LIFETIME: Final = timedelta(minutes=10)
# The answer can get lost on the way, so the display may ask for its login again.
CLAIM_LIFETIME: Final = timedelta(minutes=1)

# Anyone in the network can ask for codes. The oldest ones make room for new ones.
MAX_CODES_PER_ADDRESS: Final = 5
MAX_CODES: Final = 50


class PairingError(StrEnum):
    """Why something did not work. The editor has a text for each."""

    CODE_UNKNOWN = "code_unknown"
    DISPLAY_MISSING = "display_missing"
    NOT_LOADED = "not_loaded"


class PairingFailedError(Exception):
    """The display cannot be paired or removed."""

    def __init__(self, reason: PairingError) -> None:
        """Initialize the error."""
        super().__init__(reason)
        self.reason = reason


@dataclass(slots=True)
class Pairing:
    """A display that shows a code."""

    code: str
    secret: str
    slug: str
    address: str
    expires_at: datetime
    login: RefreshToken | None = None


class DisplayPairing:
    """Hands out codes and logins, and knows the displays that have one."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Initialize without any codes. They do not survive a restart."""
        self._hass = hass
        self._pairings: dict[str, Pairing] = {}
        self._lock = asyncio.Lock()

    @callback
    def async_start(self, slug: str, address: str) -> Pairing:
        """Return a new code for a display."""
        self._forget_expired()
        same_address = [p for p in self._pairings.values() if p.address == address]
        surplus = max(0, len(same_address) - MAX_CODES_PER_ADDRESS + 1)
        for pairing in same_address[:surplus]:
            del self._pairings[pairing.secret]
        while len(self._pairings) >= MAX_CODES:
            del self._pairings[next(iter(self._pairings))]

        used = {pairing.code for pairing in self._pairings.values()}
        while (code := f"{secrets.randbelow(1_000_000):06}") in used:
            pass
        pairing = Pairing(
            code=code,
            secret=secrets.token_urlsafe(32),
            slug=slug,
            address=address,
            expires_at=dt_util.utcnow() + CODE_LIFETIME,
        )
        self._pairings[pairing.secret] = pairing
        return pairing

    @callback
    def async_get(self, secret: str) -> Pairing | None:
        """Return the pairing of the display that knows this secret."""
        self._forget_expired()
        return self._pairings.get(secret)

    async def async_approve(self, code: str) -> dict[str, Any]:
        """Log in the display that shows this code."""
        # One at a time, or two displays could create two users.
        async with self._lock:
            self._forget_expired()
            pairing = next(
                (
                    pairing
                    for pairing in self._pairings.values()
                    if pairing.code == code and pairing.login is None
                ),
                None,
            )
            if pairing is None:
                raise PairingFailedError(PairingError.CODE_UNKNOWN)
            # Before creating the user, which reloads the rooms.
            room = self._hass.data[DATA_REGISTRY].rooms.get(pairing.slug)
            user = await self._async_get_or_create_user()
            pairing.login = await self._hass.auth.async_create_refresh_token(
                user, client_name=room.name if room else pairing.slug
            )
            pairing.expires_at = dt_util.utcnow() + CLAIM_LIFETIME
            return _describe(pairing.login)

    async def async_list_displays(self) -> list[dict[str, Any]]:
        """Return all displays that are logged in, the newest first."""
        user = await self._async_get_user(self._entry())
        logins = user.refresh_tokens.values() if user else ()
        return [
            _describe(login)
            for login in sorted(logins, key=lambda login: login.created_at)[::-1]
        ]

    async def async_remove_display(self, display_id: str) -> None:
        """End the login of a display. It shows a code again."""
        user = await self._async_get_user(self._entry())
        login = user.refresh_tokens.get(display_id) if user else None
        if login is None:
            raise PairingFailedError(PairingError.DISPLAY_MISSING)
        self._hass.auth.async_remove_refresh_token(login)

    async def async_remove_user(self, entry: ConfigEntry) -> None:
        """Log out all displays when the integration is removed."""
        self._pairings.clear()
        if user := await self._async_get_user(entry):
            await self._hass.auth.async_remove_user(user)

    def _entry(self) -> ConfigEntry:
        entries = self._hass.config_entries.async_entries(DOMAIN)
        if not entries:
            raise PairingFailedError(PairingError.NOT_LOADED)
        return entries[0]

    async def _async_get_user(self, entry: ConfigEntry) -> User | None:
        user_id = entry.data.get(CONF_DISPLAY_USER)
        return await self._hass.auth.async_get_user(user_id) if user_id else None

    async def _async_get_or_create_user(self) -> User:
        """Return the user of all displays, which only works at home.

        Nobody can give a system user a password or more rights. A normal one would
        also appear on the login page of trusted networks, and end the automatic
        login of others there.
        """
        entry = self._entry()
        if user := await self._async_get_user(entry):
            return user
        user = await self._hass.auth.async_create_system_user(
            USER_NAME, group_ids=[GROUP_ID_USER], local_only=True
        )
        self._hass.config_entries.async_update_entry(
            entry, data={**entry.data, CONF_DISPLAY_USER: user.id}
        )
        return user

    @callback
    def _forget_expired(self) -> None:
        now = dt_util.utcnow()
        self._pairings = {
            secret: pairing
            for secret, pairing in self._pairings.items()
            if pairing.expires_at > now
        }


def _describe(login: RefreshToken) -> dict[str, Any]:
    return {
        "id": login.id,
        "name": login.client_name,
        "address": login.last_used_ip,
        "last_used": login.last_used_at.isoformat() if login.last_used_at else None,
    }


DATA_PAIRING: HassKey[DisplayPairing] = HassKey(f"{DOMAIN}_pairing")
