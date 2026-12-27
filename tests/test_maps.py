"""What maps know is somebody else's data, so it may be missing or broken."""

import asyncio
from base64 import b64encode
from datetime import timedelta
import gc
from io import BytesIO
import math
import re
import struct
import weakref

from PIL import Image, TiffImagePlugin
import probatio
import pytest
from pytest_homeassistant_custom_component.common import async_fire_time_changed

from custom_components.room_panels.areas.manager import DATA_AREAS
from custom_components.room_panels.areas.map_import import survey as maps
from custom_components.room_panels.areas.map_import.buildings import (
    mapped,
    surveyed,
    triangles,
)
from custom_components.room_panels.areas.map_import.elevation import (
    Extent,
    GeoTiff,
    fitted,
    grid,
)
from custom_components.room_panels.areas.map_import.places import Middle, utm
from custom_components.room_panels.areas.map_import.surroundings import (
    KEY,
    SurroundingsStore,
    checked_surroundings,
)
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util

PLACE = Middle(52.5163, 13.3777)
LEFT, TOP = 389000.0, 5820000.0


def tile(compression: str | None, height=lambda x, y: x / 10 + y / 100) -> bytes:
    """Write a square kilometre as the surveys do."""
    picture = Image.new("F", (1000, 1000))
    picture.putdata([height(x, y) for y in range(1000) for x in range(1000)])
    info = TiffImagePlugin.ImageFileDirectory_v2()
    info[33550] = (1.0, 1.0, 0.0)
    info[33922] = (0.0, 0.0, 0.0, LEFT, TOP, 0.0)
    for tag in (33550, 33922):
        info.tagtype[tag] = 12
    result = BytesIO()
    picture.save(result, "TIFF", compression=compression, tiffinfo=info)
    return result.getvalue()


@pytest.mark.parametrize("compression", [None, "tiff_lzw", "tiff_adobe_deflate"])
def test_reads_heights_of_every_square(compression):
    tiff = GeoTiff(tile(compression))
    for x, y in [(0, 0), (999, 999), (17, 640), (512, 3)]:
        found = tiff.height_at(LEFT + x + 0.5, TOP - y - 0.5)
        assert found == pytest.approx(x / 10 + y / 100, abs=1e-4)
    assert tiff.height_at(LEFT - 1, TOP - 5) is None


def test_ignores_what_is_no_height():
    tiff = GeoTiff(tile(None, lambda x, _: -9999.0 if x < 500 else 30.0))
    assert tiff.height_at(LEFT + 5, TOP - 5) is None
    assert tiff.height_at(LEFT + 505, TOP - 5) == 30


@pytest.mark.parametrize(
    "data", [b"", b"II*\0", b"GIF89a" * 20, b"II*\0\x08" + b"\xff" * 90]
)
def test_broken_pictures_are_no_accident(data):
    with pytest.raises(maps.BROKEN):
        GeoTiff(data)


def test_places_agree_with_the_grid_of_the_surveys():
    east, north = utm(13.3777, 52.5163, 33)
    assert (east, north) == (
        pytest.approx(389911, abs=40),
        pytest.approx(5819700, abs=60),
    )
    # A hundred metres stay a hundred metres.
    further = utm(*PLACE.at(100, 0), 33)
    assert math.dist((east, north), further) == pytest.approx(100, abs=0.1)
    x, y = PLACE.metres(*PLACE.at(12.5, -40))
    assert (x, y) == (pytest.approx(12.5), pytest.approx(-40))


def test_grids_meet_although_they_measure_from_elsewhere():
    near = grid(lambda _x, _y: 34.0, PLACE, Extent(10, 5))
    far = grid(
        lambda x, _y: 30.0 + (x > PLACE.longitude + 0.01), PLACE, Extent(1000, 100)
    )
    assert near
    assert far
    joined = fitted(far, near)
    assert joined["heights"][joined["columns"] // 2] == 34
    assert max(joined["heights"]) == 35
    assert grid(lambda _x, _y: None, PLACE, Extent(10, 5)) is None


def test_cuts_any_outline_into_triangles():
    corner = [(0, 0), (6, 0), (6, 3), (3, 3), (3, 8), (0, 8)]
    for ring in (corner, corner[::-1]):
        faces = list(triangles([(float(x), float(y), 0.0) for x, y in ring]))
        area = sum(
            abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2
            for a, b, c in faces
        )
        assert area == pytest.approx(33)


def surface(kind, corners, building=1):
    ring = [[*PLACE.at(x, y), z] for x, y, z in [*corners, corners[0]]]
    return {
        "properties": {"building_id": building, "surface_class": kind},
        "geometry": {"type": "MultiPolygon", "coordinates": [[ring]]},
    }


GABLE = [
    surface(710, [(0, 0, 34), (10, 0, 34), (10, 8, 34), (0, 8, 34)]),
    surface(712, [(0, 0, 40), (10, 0, 40), (10, 4, 43), (0, 4, 43)]),
    surface(712, [(0, 8, 40), (0, 4, 43), (10, 4, 43), (10, 8, 40)]),
    surface(709, [(0, 0, 34), (10, 0, 34), (10, 0, 40), (0, 0, 40)]),
]


def test_puts_buildings_together():
    half = [surface(712, [(90, 0, 3), (95, 0, 3), (95, 5, 3)], building=2)]
    (house,) = surveyed(GABLE + half, PLACE)
    assert house["base"] == 34
    assert len(house["roof"]) == 4 * 9
    assert max(house["roof"][2::3]) == 43
    assert len(house["outlines"][0]) == 4
    way = [
        {"lon": x, "lat": y}
        for x, y in (PLACE.at(*p) for p in [(0, 0), (9, 0), (9, 9), (0, 0)])
    ]
    (flat,) = mapped(
        [
            {
                "type": "way",
                "geometry": way,
                "tags": {"building": "yes", "height": "7.5 m"},
            }
        ],
        PLACE,
    )
    assert not flat["has_roof"]
    assert set(flat["roof"][2::3]) == {7.5}
    assert mapped([{"type": "way", "geometry": way[:2]}], PLACE) == []


def png(height: float) -> bytes:
    value = height + 32768
    color = (int(value // 256), int(value % 256), int(value % 1 * 256))
    result = BytesIO()
    Image.new("RGB", (256, 256), color).save(result, "PNG")
    return result.getvalue()


def heights(aioclient_mock, data: bytes) -> None:
    about = {"IsError": False, "TileIndex": "33_389_5819", "Attribution": "© Survey"}
    aioclient_mock.post(f"{maps.HEIGHTS}point", json={"Attributes": about})
    tiles = [{"Data": b64encode(data).decode()}]
    aioclient_mock.post(
        f"{maps.HEIGHTS}rawtif",
        json={"Attributes": {"IsError": False, "RawTIFs": tiles}},
    )


WORLD = re.compile(re.escape(maps.WORLD))
SOURCE = {"attribution_text": "© State", "license_id": "dl-de-zero-2.0"}


async def ask(hass, hass_ws_client):
    assert await async_setup_component(hass, "room_panels", {})
    client = await hass_ws_client(hass)
    await client.send_json_auto_id(
        {
            "type": "room_panels/areas/survey",
            "latitude": PLACE.latitude,
            "longitude": PLACE.longitude,
        }
    )
    return await client.receive_json()


async def test_surveys_a_place(hass, loaded, hass_ws_client, aioclient_mock):
    aioclient_mock.get(
        maps.SURVEYS,
        json={"features": GABLE, "lodapi": {"attribution": [SOURCE], "next": None}},
    )
    heights(aioclient_mock, tile("tiff_lzw", lambda _x, _y: 34.2))
    aioclient_mock.get(WORLD, content=png(30))
    answer = await ask(hass, hass_ws_client)
    survey = answer["result"]
    assert [b["has_roof"] for b in survey["buildings"]] == [True]
    near, far = survey["grids"]
    assert near["step"] < far["step"]
    assert set(near["heights"]) == {34.2}
    assert set(far["heights"]) == {34.2}
    assert survey["sources"][0] == "© State, dl-de-zero-2.0"
    assert "© Survey" in survey["sources"]
    # Nothing but the place is sent.
    sent = str(aioclient_mock.mock_calls)
    assert "Example" not in sent


def area_of(ring) -> float:
    return sum(
        abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2
        for a, b, c in triangles([(float(x), float(y), 0.0) for x, y in ring])
    )


def test_a_corner_on_the_cut_is_in_the_way():
    assert area_of([(0, 0), (6, 0), (6, 3), (3, 3), (3, 6), (0, 6)]) == 27


def test_missing_heights_go_on_in_their_own_row():
    west = PLACE.at(-9, 0)[0]
    found = grid(
        lambda x, _: None if x < west else round(PLACE.metres(x, PLACE.latitude)[0]),
        PLACE,
        Extent(10, 5),
    )
    assert found
    assert found["heights"][5:10] == [-5, -5, 0, 5, 10]


def test_a_tile_is_forgotten_with_its_survey():
    tiff = GeoTiff(tile(None))
    assert tiff.height_at(LEFT + 1, TOP - 1) is not None
    known = weakref.ref(tiff)
    del tiff
    gc.collect()
    assert known() is None


def test_huge_outlines_are_left_out():
    round_one = [
        (50 * math.cos(i / 400), 50 * math.sin(i / 400), 3.0) for i in range(2500)
    ]
    ground = surface(710, [(0, 0, 0), (9, 0, 0), (9, 9, 0)])
    assert surveyed([ground, surface(712, round_one)], PLACE) == []


def test_reads_only_what_it_needs():
    begin = 8
    count = 300
    tags = b"".join(
        struct.pack("<HHII", 60000 + i, 1, 50_000_000, 0) for i in range(count)
    )
    with pytest.raises(maps.BROKEN):
        GeoTiff(struct.pack("<2sHIH", b"II", 42, begin, count) + tags)
    tag = struct.pack("<HHII", 273, 4, 50_000_000, 0)
    with pytest.raises(ValueError, match="Too many"):
        GeoTiff(struct.pack("<2sHIH", b"II", 42, begin, 1) + tag)


def test_places_far_off_are_refused():
    roof = surface(712, [(0, 0, 3), (9, 0, 3), (9, 9, 3)])
    roof["geometry"]["coordinates"][0][0][1][0] = 1e308
    with pytest.raises(ValueError, match="nearby"):
        surveyed([roof], PLACE)


async def test_tiles_go_on_around_the_world(aioclient_mock, hass):
    aioclient_mock.get(WORLD, content=png(12))
    session = async_get_clientsession(hass)
    for longitude in (179.999, -179.999):
        ground = await maps._worldwide(  # noqa: SLF001
            session, Middle(-16.8, longitude), maps.FAR, 12
        )
        assert set(ground["heights"]) == {12}
    asked = {str(call[1]).split("/")[-2] for call in aioclient_mock.mock_calls}
    assert {"0", "4095"} <= asked
    assert not asked & {"-1", "4096"}


async def test_nobody_lives_at_the_pole(hass, aioclient_mock):
    for latitude in (89.9, -90):
        with pytest.raises(maps.NothingFoundError):
            await maps.async_survey(hass, Middle(latitude, 0))
    assert aioclient_mock.call_count == 0


async def test_one_broken_request_stops_the_others():
    stopped = []

    async def wait():
        try:
            await asyncio.sleep(60)
        except asyncio.CancelledError:
            stopped.append(1)
            raise

    async def fail():
        await asyncio.sleep(0)
        raise ValueError

    with pytest.raises(ValueError):  # noqa: PT011
        await maps._together(wait(), fail(), wait())  # noqa: SLF001
    assert stopped == [1, 1]


async def test_a_place_without_a_tile_is_no_accident(
    hass, loaded, hass_ws_client, aioclient_mock
):
    aioclient_mock.get(maps.SURVEYS, json=None)
    aioclient_mock.post(maps.OVERPASS, json={"elements": []})
    about = {"IsError": False, "TileIndex": None, "Attribution": None}
    aioclient_mock.post(f"{maps.HEIGHTS}point", json={"Attributes": about})
    aioclient_mock.get(WORLD, content=png(20))
    survey = (await ask(hass, hass_ws_client))["result"]
    assert set(survey["grids"][0]["heights"]) == {20}


async def test_falls_back_to_what_is_known_everywhere(
    hass, loaded, hass_ws_client, aioclient_mock
):
    aioclient_mock.get(
        maps.SURVEYS, json={"features": [], "lodapi": {"attribution": []}}
    )
    aioclient_mock.post(f"{maps.HEIGHTS}point", text="<html>", status=200)
    aioclient_mock.get(WORLD, content=png(170))
    corners = [PLACE.at(*p) for p in [(0, 0), (9, 0), (9, 9), (0, 9), (0, 0)]]
    way = [{"lon": x, "lat": y} for x, y in corners]
    aioclient_mock.post(
        maps.OVERPASS,
        json={
            "elements": [{"type": "way", "geometry": way, "tags": {"building": "yes"}}]
        },
    )
    survey = (await ask(hass, hass_ws_client))["result"]
    (house,) = survey["buildings"]
    assert house["base"] == 170
    assert not house["has_roof"]
    assert survey["sources"][0].startswith("© OpenStreetMap")


async def test_says_if_nobody_answers(hass, loaded, hass_ws_client, aioclient_mock):
    aioclient_mock.get(maps.SURVEYS, status=500)
    aioclient_mock.post(maps.OVERPASS, exc=TimeoutError)
    aioclient_mock.post(f"{maps.HEIGHTS}point", json=[])
    aioclient_mock.get(WORLD, content=b"nonsense")
    answer = await ask(hass, hass_ws_client)
    assert answer["error"]["code"] == "not_found"


AROUND = {
    "x": 1.0,
    "y": 2.0,
    "latitude": 52.5163,
    "longitude": 13.3777,
    "grids": [{"x": -5, "y": -5, "step": 5, "columns": 2, "heights": [0, 1, 2, 3]}],
    "neighbours": [{"base": 0, "roof": [0, 0, 3, 5, 0, 3, 5, 5, 3]}],
    "sources": ["© State"],
}


async def test_saves_the_house_and_its_surroundings_together(
    hass, loaded, hass_ws_client
):
    client = await hass_ws_client(hass)
    manager = hass.data[DATA_AREAS]

    async def send(command: str, **options):
        await client.send_json_auto_id(
            {"type": f"room_panels/areas/{command}", **options}
        )
        return await client.receive_json()

    async def save(north: int, **options):
        house = {**manager.snapshot()["house"], "north": north}
        return await send("save", house=house, revision=manager.revision, **options)

    assert (await send("surroundings"))["result"] is None
    assert manager.snapshot()["surroundings"] == 0
    first = (await save(10, surroundings=AROUND))["result"]
    assert (await send("surroundings"))["result"] == AROUND
    snapshot = manager.snapshot()
    assert first == {
        "revision": snapshot["revision"],
        "surroundings": snapshot["surroundings"],
    }
    assert first["surroundings"]
    # Without a word about them, they stay as they are.
    second = (await save(20))["result"]
    assert second["surroundings"] == first["surroundings"]
    # Neither of them is stored if one is wrong.
    broken = {**AROUND, "grids": [{**AROUND["grids"][0], "heights": [1, 2, 3]}]}
    assert (await save(30, surroundings=broken))["error"]["code"] == "invalid"
    assert manager.snapshot()["house"]["north"] == 20
    assert manager.surroundings.value == AROUND
    # Another tab with the old surroundings must not save either.
    moved = {**AROUND, "x": 5.0}
    third = (await save(20, surroundings=moved))["result"]
    assert third["revision"] != second["revision"]
    assert (await save(20, surroundings=None))["result"]["surroundings"] == 0
    assert (await send("surroundings"))["result"] is None


async def test_writes_the_surroundings(hass, hass_storage):
    store = SurroundingsStore(hass)
    store.save(checked_surroundings(AROUND))
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=6))
    await hass.async_block_till_done(wait_background_tasks=True)
    again = SurroundingsStore(hass)
    await again.async_load()
    assert again.value == AROUND
    assert again.revision == store.revision


async def test_forgets_broken_surroundings(hass, hass_storage):
    hass_storage[KEY] = {"version": 1, "key": KEY, "data": {"x": 1}}
    store = SurroundingsStore(hass)
    await store.async_load()
    assert store.value is None
    with pytest.raises(probatio.Invalid):
        checked_surroundings({**AROUND, "x": math.nan})
    with pytest.raises(probatio.Invalid):
        checked_surroundings({**AROUND, "latitude": 91})
    # Those of before had no place.
    before = {k: v for k, v in AROUND.items() if k not in ("latitude", "longitude")}
    assert checked_surroundings(before) == before
