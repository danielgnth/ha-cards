"""Reads heights of the ground from pictures, in a grid around a place."""

from collections.abc import Callable
from dataclasses import dataclass
from functools import lru_cache
from io import BytesIO
from itertools import accumulate
from math import floor
import struct
from typing import Final
from zlib import decompressobj

from PIL import Image

from custom_components.room_panels.areas.house.model import GroundGrid

from .places import Middle, mercator, utm

type Sampler = Callable[[float, float], float | None]
"""Returns the height at a longitude and a latitude, or nothing beyond the edge."""

_LOWEST: Final = -500
_HIGHEST: Final = 9000
_LZW: Final = 5
_DEFLATE: Final = (8, 32946)
_CLEAR: Final = 256
_LONGEST_TABLE: Final = 4096
_WIDEST: Final = 20_000
_LARGEST_BLOCK: Final = 16_000_000
_END: Final = 257
_DIFFERENCE: Final = 2
_FLOATS: Final = 3
_MOST_BLOCKS: Final = 100_000
_TAGS: Final = frozenset(
    (256, 257, 258, 259, 273, 278, 279, 317, 322, 323, 324, 325, 339, 33550, 33922)
)
"""All that is looked at."""
_FORMATS: Final = {1: "B", 3: "H", 4: "I", 12: "d"}


def _unpacked(data: bytes, most: int) -> bytes:
    """Undo the LZW of a TIFF, whose codes are most significant bit first."""
    first = [bytes((i,)) for i in range(_CLEAR)] + [b"", b""]
    table = first.copy()
    result = bytearray()
    before = b""
    bits = held = 0
    width = 9
    for byte in data:
        held = (held << 8) | byte
        bits += 8
        if bits < width:
            continue
        bits -= width
        code = held >> bits
        held &= (1 << bits) - 1
        if code == _END or len(result) >= most:
            break
        if code == _CLEAR:
            table = first.copy()
            before = b""
            width = 9
            continue
        entry = table[code] if code < len(table) else before + before[:1]
        result += entry
        if before and len(table) < _LONGEST_TABLE:
            table.append(before + entry[:1])
        before = entry
        # It gets wider one code before it has to.
        width = min(12, max(9, (len(table) + 1).bit_length()))
    return bytes(result[:most])


def _sum8(a: int, b: int) -> int:
    return (a + b) & 0xFF


def _sum32(a: int, b: int) -> int:
    return (a + b) & 0xFFFFFFFF


class GeoTiff:
    """One tile of heights in metres, as the surveys of the German states have them.

    Only decodes the parts that somebody looks at.
    """

    def __init__(self, data: bytes) -> None:
        """Read where everything is."""
        if data[:4] != b"II*\0":
            msg = "Not a TIFF"
            raise ValueError(msg)
        self._data = data
        self._tags = self._read_tags()
        self.width, self.height = self._one(256), self._one(257)
        self._compression = self._one(259, 1)
        self._predictor = self._one(317, 1)
        if self._one(258) != 32 or self._one(339) != _FLOATS:  # noqa: PLR2004
            msg = "Not in 32-bit numbers"
            raise ValueError(msg)
        if 322 in self._tags:  # noqa: PLR2004
            self._block = (self._one(322), self._one(323))
            self._offsets, self._sizes = self._tags[324], self._tags[325]
        else:
            self._block = (self.width, self._one(278, self.height))
            self._offsets, self._sizes = self._tags[273], self._tags[279]
        self.left, self.top = self._tags[33922][3:5]
        self.step = self._tags[33550][0]
        wide, high = self._block
        if (
            not 0 < self.width <= _WIDEST
            or not 0 < self.height <= _WIDEST
            or min(wide, high) <= 0
            or wide * high * 4 > _LARGEST_BLOCK
            or not self.step > 0
        ):
            msg = "Not a tile of heights"
            raise ValueError(msg)
        # On the tile itself, or it would never be forgotten.
        self._row = lru_cache(maxsize=512)(self._read_row)
        self._decoded = lru_cache(maxsize=8)(self._read_block)

    def _read_tags(self) -> dict[int, tuple[float, ...]]:
        data = self._data
        begin = struct.unpack_from("<I", data, 4)[0]
        count = struct.unpack_from("<H", data, begin)[0]
        tags = {}
        for i in range(count):
            at = begin + 2 + i * 12
            tag, kind, length = struct.unpack_from("<HHI", data, at)
            if (letter := _FORMATS.get(kind)) is None or tag not in _TAGS:
                continue
            if length > _MOST_BLOCKS:
                msg = "Too many blocks"
                raise ValueError(msg)
            form = f"<{length}{letter}"
            place = (
                at + 8
                if struct.calcsize(form) <= 4  # noqa: PLR2004
                else struct.unpack_from("<I", data, at + 8)[0]
            )
            tags[tag] = struct.unpack_from(form, data, place)
        return tags

    def _one(self, tag: int, usual: int = 0) -> int:
        return int(self._tags.get(tag, (usual,))[0])

    def _read_row(self, row: int, column: int) -> tuple[float, ...]:
        """Return a row of a block."""
        wide, high = self._block
        block = self._decoded(row // high * -(-self.width // wide) + column)
        line = block[row % high * wide * 4 :][: wide * 4]
        if self._predictor == _DIFFERENCE:
            steps: tuple[int, ...] = struct.unpack(f"<{wide}I", line)
            total = accumulate(steps, _sum32)
            line = struct.pack(f"<{wide}I", *total)
        elif self._predictor == _FLOATS:
            summed: list[int] = list(accumulate(line, _sum8))
            joined = bytes(summed)
            parts = (joined[i * wide : (i + 1) * wide] for i in reversed(range(4)))
            line = bytes(b for number in zip(*parts, strict=True) for b in number)
        return struct.unpack(f"<{wide}f", line)

    def _read_block(self, index: int) -> bytes:
        begin = int(self._offsets[index])
        most = self._block[0] * self._block[1] * 4
        data = self._data[begin : begin + int(self._sizes[index])]
        if self._compression == _LZW:
            return _unpacked(data, most)
        if self._compression in _DEFLATE:
            return decompressobj().decompress(data, most)
        return data

    def height_at(self, east: float, north: float) -> float | None:
        """Return the height of a square of the grid."""
        column = floor((east - self.left) / self.step)
        row = floor((self.top - north) / self.step)
        if not (0 <= column < self.width and 0 <= row < self.height):
            return None
        wide = self._block[0]
        height = self._row(row, column // wide)[column % wide]
        return height if _LOWEST < height < _HIGHEST else None


def tiff_sampler(tiles: list[GeoTiff], zone: int) -> Sampler:
    """Look up heights in tiles in the grid of a zone."""

    def sample(longitude: float, latitude: float) -> float | None:
        place = utm(longitude, latitude, zone)
        heights = (tile.height_at(*place) for tile in tiles)
        return next((h for h in heights if h is not None), None)

    return sample


TILE: Final = 256


def terrarium_sampler(tiles: dict[tuple[int, int], bytes], zoom: int) -> Sampler:
    """Look up heights in tiles of the web, with heights as colors, between pixels."""
    pictures = {}
    for key, data in tiles.items():
        with Image.open(BytesIO(data), formats=["PNG"]) as picture:
            if picture.size != (TILE, TILE):
                msg = "Unexpected size of a tile"
                raise ValueError(msg)
            pictures[key] = picture.convert("RGB").tobytes()

    def pixel(x: int, y: int) -> float | None:
        # East of the last tile, the first one follows.
        if (data := pictures.get((x // TILE % 2**zoom, y // TILE))) is None:
            return None
        at = (y % TILE * TILE + x % TILE) * 3
        return data[at] * 256 + data[at + 1] + data[at + 2] / 256 - 32768

    def sample(longitude: float, latitude: float) -> float | None:
        x, y = (v * TILE - 0.5 for v in mercator(longitude, latitude, zoom))
        left, top = floor(x), floor(y)
        dx, dy = x - left, y - top
        corners = [
            (pixel(left, top), (1 - dx) * (1 - dy)),
            (pixel(left + 1, top), dx * (1 - dy)),
            (pixel(left, top + 1), (1 - dx) * dy),
            (pixel(left + 1, top + 1), dx * dy),
        ]
        known = [(h, w) for h, w in corners if h is not None]
        weight = sum(w for _, w in known)
        return sum(h * w for h, w in known) / weight if weight else None

    return sample


@dataclass(frozen=True, slots=True)
class Extent:
    """How far a grid goes in each direction, and how fine it is, in metres."""

    reach: float
    step: float

    @property
    def columns(self) -> int:
        """Return how many heights there are next to each other."""
        return round(2 * self.reach / self.step) + 1


def grid(sample: Sampler, middle: Middle, extent: Extent) -> GroundGrid | None:
    """Read a grid of heights, unless too many of them are missing."""
    columns, step, reach = extent.columns, extent.step, extent.reach
    heights = [
        sample(*middle.at(column * step - reach, row * step - reach))
        for row in range(columns)
        for column in range(columns)
    ]
    known = [h for h in heights if h is not None]
    if len(known) < 0.8 * len(heights):
        return None
    usual = sum(known) / len(known)
    filled: list[float] = []
    for begin in range(0, len(heights), columns):
        row = heights[begin : begin + columns]
        # Beyond the last tile, it goes on like its neighbour in the same row.
        last = next((h for h in row if h is not None), usual)
        for height in row:
            last = last if height is None else height
            filled.append(round(last, 2))
    return {
        "x": -reach,
        "y": -reach,
        "step": step,
        "columns": columns,
        "heights": filled,
    }


def height_in(ground: GroundGrid, x: float, y: float) -> float:
    """Return the height of the closest place in a grid."""
    columns = ground["columns"]
    rows = len(ground["heights"]) // columns
    column = min(columns - 1, max(0, round((x - ground["x"]) / ground["step"])))
    row = min(rows - 1, max(0, round((y - ground["y"]) / ground["step"])))
    return ground["heights"][row * columns + column]


def fitted(coarse: GroundGrid, fine: GroundGrid) -> GroundGrid:
    """Shift a grid so that it meets another one, which measures from elsewhere."""
    x, y, step, columns = fine["x"], fine["y"], fine["step"], fine["columns"]
    size = (columns - 1) * step
    edge = [
        (x + size * a, y + size * b)
        for share in range(11)
        for a, b in [(share / 10, 0), (share / 10, 1), (0, share / 10), (1, share / 10)]
    ]
    off = sum(height_in(fine, *p) - height_in(coarse, *p) for p in edge) / len(edge)
    return {**coarse, "heights": [round(h + off, 2) for h in coarse["heights"]]}
