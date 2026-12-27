"""The standalone page for wall displays, and how they log in."""

from collections.abc import Callable
from html import escape
from http import HTTPStatus
from ipaddress import ip_address
from typing import Any, Final

from aiohttp import web
import probatio

from custom_components.room_panels.assets import Assets, Page
from custom_components.room_panels.const import PAIRING_URL, PREVIEW_URL, WALL_URL
from custom_components.room_panels.rooms.protocol import PairingClaim, PairingRequest
from custom_components.room_panels.rooms.registry import DATA_REGISTRY
from homeassistant.components.http import KEY_HASS, HomeAssistantView
from homeassistant.components.http.data_validator import RequestDataValidator
from homeassistant.core import HomeAssistant
from homeassistant.helpers.network import is_cloud_connection
from homeassistant.util.network import is_local

from .pairing import DATA_PAIRING

_PAGE: Final = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#111111">
<meta name="room-panels-build" content="{build}">
<title>Room Panel</title>
{head}
<style>
html {{ height: 100%; background: #111111; }}
body {{ min-height: 100%; margin: 0; overscroll-behavior: none; }}
rp-room {{ display: block; max-width: 1200px; margin: 0 auto; padding: 0 8px 8px; }}
/* Larger displays are looked at from further away. */
@media (min-width: 1000px) {{ rp-room {{ zoom: 1.2; }} }}
@media (min-width: 700px) and (min-height: 1000px) {{ rp-room {{ zoom: 1.35; }} }}
</style>
</head>
<body><rp-room></rp-room></body>
</html>
"""


# Between installing an update and restarting Home Assistant, the page names files
# that are gone. Displays do not reload by themselves, so the page has to.
_RETRY: Final = ' onerror="setTimeout(function(){location.reload()},10000)"'


def render_page(page: Page, build: str) -> str:
    """Return a page, which preloads all of its scripts at once."""
    preloads = [
        f'<link rel="modulepreload" href="{escape(url)}" crossorigin>'
        for url in page.preloads
    ]
    modules = [
        f'<script type="module" src="{escape(url)}" crossorigin{_RETRY}></script>'
        for url in page.modules
    ]
    return _PAGE.format(build=escape(build), head="\n".join([*preloads, *modules]))


def _respond(request: web.Request, select: Callable[[Assets], Page]) -> web.Response:
    assets = request.app[KEY_HASS].data[DATA_REGISTRY].assets
    if assets is None:
        # Seen while Home Assistant starts. Displays do not retry by themselves.
        return web.Response(
            status=503,
            headers={"Refresh": "5", "Retry-After": "5"},
            text="Room Panels is starting",
        )
    return web.Response(
        text=render_page(select(assets), assets.build),
        content_type="text/html",
        headers={"Cache-Control": "no-cache"},
    )


class WallView(HomeAssistantView):
    """Serves the same page for every room.

    Needs no authentication because it contains no data. The script on it logs
    in, and only then asks for the room named in the address.
    """

    url = f"{WALL_URL}/{{slug}}"
    name = "room_panels:wall"
    requires_auth = False

    async def get(
        self,
        request: web.Request,
        slug: str,  # noqa: ARG002
    ) -> web.Response:
        """Return the page."""
        return _respond(request, lambda assets: assets.wall)


class PreviewView(HomeAssistantView):
    """Serves the same page without a connection. The editor fills it from outside."""

    url = PREVIEW_URL
    name = "room_panels:preview"
    requires_auth = False

    async def get(self, request: web.Request) -> web.Response:
        """Return the page."""
        return _respond(request, lambda assets: assets.preview)


def _is_at_home(hass: HomeAssistant, request: web.Request) -> bool:
    """Return if a display may log in from here. Its user only works at home."""
    if is_cloud_connection(hass):
        return False
    try:
        return is_local(ip_address(request.remote or ""))
    except ValueError:
        return False


_NOT_CACHED: Final = {"Cache-Control": "no-store"}


class PairingView(HomeAssistantView):
    """Gives a display without a login a code to show.

    The code alone is worth nothing: an administrator has to enter it, and the
    login can only be picked up with the secret.
    """

    url = PAIRING_URL
    name = "api:room_panels:pairing"
    requires_auth = False

    @RequestDataValidator(
        {probatio.Required("slug"): probatio.All(str, probatio.Length(max=100))}
    )
    async def post(self, request: web.Request, data: dict[str, Any]) -> web.Response:
        """Return a new code."""
        hass = request.app[KEY_HASS]
        if not _is_at_home(hass, request):
            return self.json_message("Only at home", HTTPStatus.FORBIDDEN)
        if hass.data[DATA_REGISTRY].assets is None:
            return self.json_message("Not ready", HTTPStatus.SERVICE_UNAVAILABLE)
        pairing = hass.data[DATA_PAIRING].async_start(
            data["slug"], request.remote or ""
        )
        result: PairingRequest = {
            "code": pairing.code,
            "secret": pairing.secret,
            # The page cannot know it before the login. Not the one of the room,
            # which would tell whether that exists.
            "language": hass.data[DATA_REGISTRY].language,
        }
        return self.json(result, headers=_NOT_CACHED)


class PairingClaimView(HomeAssistantView):
    """Gives the login to the display once its code was entered."""

    url = f"{PAIRING_URL}/claim"
    name = "api:room_panels:pairing:claim"
    requires_auth = False

    @RequestDataValidator(
        {probatio.Required("secret"): probatio.All(str, probatio.Length(max=100))}
    )
    async def post(self, request: web.Request, data: dict[str, Any]) -> web.Response:
        """Return the state of the pairing, with the login if there is one."""
        pairing = request.app[KEY_HASS].data[DATA_PAIRING].async_get(data["secret"])
        result: PairingClaim
        if pairing is None:
            result = {"state": "expired"}
        elif pairing.login is None:
            result = {"state": "waiting"}
        else:
            result = {"state": "paired", "refresh_token": pairing.login.token}
        return self.json(result, headers=_NOT_CACHED)
