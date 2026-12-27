"""Asks maps what is around a place: the ground and the buildings on it.

Only when somebody wants that, as it tells their owners where the house is. In
Germany, both come from the surveys of its states. Everywhere else, buildings come from
OpenStreetMap and heights from what Mapzen has collected.
"""

import asyncio
from base64 import b64decode
from collections.abc import Awaitable, Coroutine
from http import HTTPStatus
import logging
from math import floor
import struct
from typing import Any, Final
import zlib

from aiohttp import ClientError, ClientSession, ClientTimeout
from PIL import UnidentifiedImageError

from custom_components.room_panels.areas.house.model import (
    GroundGrid,
    Survey,
    SurveyedBuilding,
)
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.util.json import json_loads

from .buildings import lifted, mapped, surveyed
from .elevation import (
    TILE,
    Extent,
    GeoTiff,
    fitted,
    grid,
    height_in,
    terrarium_sampler,
    tiff_sampler,
)
from .places import Middle, mercator, utm

_LOGGER = logging.getLogger(__name__)

SURVEYS: Final = "https://api.lodapi.de/v1/buildings"
OVERPASS: Final = "https://overpass-api.de/api/interpreter"
HEIGHTS: Final = "https://api.hoehendaten.de:14444/v1/"
WORLD: Final = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium"

NEAR: Final = Extent(reach=100, step=2.5)
FAR: Final = Extent(reach=3000, step=100)
_AROUND: Final = 110
"""How far away buildings may be, in metres."""
_PAGES: Final = 12
_PAGE: Final = 500
_MOST: Final = 200
_LARGEST: Final = 40_000_000
_TIMEOUT: Final = ClientTimeout(total=45)
_NEAR_ZOOM: Final = 15
_FAR_ZOOM: Final = 12
_KILOMETRE: Final = 1000
_FARTHEST_NORTH: Final = 84
"""Maps of the web end there, and nobody lives beyond."""
_MOST_TILES: Final = 36

BROKEN: Final = (
    ClientError,
    TimeoutError,
    AttributeError,
    ArithmeticError,
    KeyError,
    IndexError,
    TypeError,
    ValueError,
    struct.error,
    zlib.error,
    UnidentifiedImageError,
    OSError,
)
"""What it may lead to if somebody else answers with something else."""


class NothingFoundError(Exception):
    """No map knows this place, or none could be reached."""


async def _read(session: ClientSession, method: str, url: str, **options: Any) -> bytes:
    async with session.request(method, url, timeout=_TIMEOUT, **options) as answer:
        if answer.status != HTTPStatus.OK:
            msg = f"{url} answered {answer.status}"
            raise ValueError(msg)
        data = bytearray()
        async for chunk in answer.content.iter_chunked(1 << 16):
            data += chunk
            if len(data) > _LARGEST:
                msg = f"{url} sends too much"
                raise ValueError(msg)
        return bytes(data)


async def _json(session: ClientSession, method: str, url: str, **options: Any) -> Any:
    options.setdefault("headers", {"Accept": "application/json"})
    return json_loads(await _read(session, method, url, **options))


async def _together[T](*requests: Coroutine[Any, Any, T]) -> list[T]:
    """Wait for all of them, and stop the others as soon as one fails."""
    tasks = [asyncio.ensure_future(request) for request in requests]
    try:
        return await asyncio.gather(*tasks)
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


async def _surveyed(
    session: ClientSession, middle: Middle
) -> tuple[list[SurveyedBuilding], list[str]]:
    west, north = middle.at(-_AROUND, -_AROUND)
    east, south = middle.at(_AROUND, _AROUND)
    options = {
        "bbox": f"{west:.6f},{south:.6f},{east:.6f},{north:.6f}",
        "limit": str(_PAGE),
    }
    features: list[Any] = []
    names: dict[str, None] = {}
    for _ in range(_PAGES):
        page = await _json(session, "GET", SURVEYS, params=options)
        features += page["features"]
        about = page["lodapi"]
        for source in about["attribution"]:
            names[f"{source['attribution_text']}, {source['license_id']}"] = None
        if not (following := about.get("next")):
            break
        options["cursor"] = following
    loop = asyncio.get_running_loop()
    buildings = await loop.run_in_executor(None, surveyed, features, middle)
    return buildings, [*names, "Powered by Lodapi"] if buildings else []


async def _mapped(
    session: ClientSession, middle: Middle
) -> tuple[list[SurveyedBuilding], list[str]]:
    around = f"(around:{_AROUND},{middle.latitude:.6f},{middle.longitude:.6f})"
    query = (
        "[out:json][timeout:30];"
        f'(way["building"]{around};relation["building"]{around};);out tags geom;'
    )
    answer = await _json(session, "POST", OVERPASS, data={"data": query})
    loop = asyncio.get_running_loop()
    buildings = await loop.run_in_executor(None, mapped, answer["elements"], middle)
    return buildings, ["© OpenStreetMap contributors, ODbL"] if buildings else []


async def _german(session: ClientSession, middle: Middle) -> tuple[GroundGrid, str]:
    async def ask(kind: str, path: str, **attributes: Any) -> Any:
        answer = await _json(
            session,
            "POST",
            HEIGHTS + path,
            json={"Type": kind, "ID": "room-panels", "Attributes": attributes},
        )
        if (result := answer["Attributes"])["IsError"]:
            raise ValueError(result["Error"].get("Title"))
        return result

    point = await ask(
        "PointRequest",
        "point",
        Longitude=middle.longitude,
        Latitude=middle.latitude,
    )
    zone = int(point["TileIndex"].split("_")[0])
    reach = NEAR.reach
    corners = [
        utm(*middle.at(x, y), zone) for x in (-reach, reach) for y in (-reach, reach)
    ]
    keys = {(floor(e / _KILOMETRE), floor(n / _KILOMETRE)) for e, n in corners}
    answers = await _together(
        *(
            ask(
                "RawTIFRequest",
                "rawtif",
                Zone=zone,
                Easting=(e + 0.5) * _KILOMETRE,
                Northing=(n + 0.5) * _KILOMETRE,
            )
            for e, n in sorted(keys)
        )
    )

    def read() -> GroundGrid | None:
        tiles = [
            GeoTiff(b64decode(tile["Data"]))
            for answer in answers
            for tile in answer["RawTIFs"]
        ]
        return grid(tiff_sampler(tiles, zone), middle, NEAR)

    if (ground := await asyncio.get_running_loop().run_in_executor(None, read)) is None:
        msg = "Heights are missing"
        raise ValueError(msg)
    return ground, str(point.get("Attribution") or "hoehendaten.de")


async def _worldwide(
    session: ClientSession, middle: Middle, extent: Extent, zoom: int
) -> GroundGrid:
    reach = extent.reach
    # Between two tiles, both are needed.
    half = 0.5 / TILE
    left, top = (v - half for v in mercator(*middle.at(-reach, -reach), zoom))
    right, bottom = (v + half for v in mercator(*middle.at(reach, reach), zoom))
    keys = [
        (x % 2**zoom, y)
        for x in range(floor(left), floor(right) + 1)
        for y in range(floor(top), floor(bottom) + 1)
    ]
    if len(keys) > _MOST_TILES:
        msg = "Too many tiles"
        raise ValueError(msg)
    pictures = await _together(
        *(_read(session, "GET", f"{WORLD}/{zoom}/{x}/{y}.png") for x, y in keys)
    )

    def read() -> GroundGrid | None:
        sample = terrarium_sampler(dict(zip(keys, pictures, strict=True)), zoom)
        return grid(sample, middle, extent)

    if (ground := await asyncio.get_running_loop().run_in_executor(None, read)) is None:
        msg = "Heights are missing"
        raise ValueError(msg)
    return ground


async def _tried[T](what: str, answer: Awaitable[T]) -> T | None:
    try:
        return await answer
    except BROKEN as err:
        _LOGGER.info("No %s from maps: %s", what, err or type(err).__name__)
        return None


async def async_survey(hass: HomeAssistant, middle: Middle) -> Survey:
    """Return the ground and the buildings around a place."""
    if abs(middle.latitude) > _FARTHEST_NORTH:
        raise NothingFoundError
    session = async_get_clientsession(hass)
    found, german, far = await asyncio.gather(
        _tried("surveyed buildings", _surveyed(session, middle)),
        _tried("surveyed heights", _german(session, middle)),
        _tried("heights", _worldwide(session, middle, FAR, _FAR_ZOOM)),
    )
    sources: list[str] = []
    near: GroundGrid | None = None
    if german:
        near = german[0]
        sources.append(german[1])
    else:
        near = await _tried("heights", _worldwide(session, middle, NEAR, _NEAR_ZOOM))
    grids = [near] if near else []
    if far:
        grids.append(fitted(far, near) if near else far)
    if far or (near and not german):
        sources.append("Terrain Tiles: Mapzen, SRTM, EU-DEM and others")
    if not found or not found[0]:
        found = await _tried("buildings", _mapped(session, middle))
        if found and grids:
            found = [_grounded(b, grids[0]) for b in found[0]], found[1]
    buildings, names = found or ([], [])
    if not grids and not buildings:
        raise NothingFoundError
    buildings.sort(key=_away)
    return {
        "grids": grids,
        "buildings": buildings[:_MOST],
        "sources": [*names, *sources],
    }


def _grounded(building: SurveyedBuilding, ground: GroundGrid) -> SurveyedBuilding:
    heights = [
        height_in(ground, p["x"], p["y"]) for ring in building["outlines"] for p in ring
    ]
    return lifted(building, sum(heights) / len(heights))


def _away(building: SurveyedBuilding) -> float:
    return min(p["x"] ** 2 + p["y"] ** 2 for ring in building["outlines"] for p in ring)
