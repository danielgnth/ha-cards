"""The standalone page for wall displays."""

from collections.abc import Callable
from html import escape
from typing import Final

from aiohttp import web

from homeassistant.components.http import KEY_HASS, HomeAssistantView

from .assets import Assets, Page
from .const import PREVIEW_URL, WALL_URL
from .registry import DATA_REGISTRY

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
rp-room {{ display: block; max-width: 1200px; margin: 0 auto; padding: 8px; }}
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
