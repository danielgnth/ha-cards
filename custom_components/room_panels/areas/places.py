"""Converts between places on earth and metres around one of them."""

from dataclasses import dataclass
from math import (
    asinh,
    atan2,
    atanh,
    cos,
    cosh,
    hypot,
    pi,
    radians,
    sin,
    sinh,
    sqrt,
    tan,
)

_RADIUS = 6378137.0
_FLATTENING = 1 / 298.257223563
_ECCENTRICITY = _FLATTENING * (2 - _FLATTENING)


@dataclass(frozen=True, slots=True)
class Middle:
    """A place on earth. Metres go east and south from it, as on a plan."""

    latitude: float
    longitude: float

    @property
    def _scale(self) -> tuple[float, float]:
        """Return how many metres a degree is, to the east and to the north."""
        curve = 1 - _ECCENTRICITY * sin(radians(self.latitude)) ** 2
        north = _RADIUS * (1 - _ECCENTRICITY) / curve**1.5
        east = _RADIUS / sqrt(curve) * cos(radians(self.latitude))
        return radians(east), radians(north)

    def metres(self, longitude: float, latitude: float) -> tuple[float, float]:
        """Return how far a place is to the east and to the south."""
        east, north = self._scale
        return (
            (longitude - self.longitude) * east,
            (self.latitude - latitude) * north,
        )

    def at(self, x: float, y: float) -> tuple[float, float]:
        """Return the longitude and latitude of a place in metres."""
        east, north = self._scale
        return self.longitude + x / east, self.latitude - y / north


_THIRD = _FLATTENING / (2 - _FLATTENING)
_MEAN = _RADIUS / (1 + _THIRD) * (1 + _THIRD**2 / 4 + _THIRD**4 / 64)
_SERIES = (
    _THIRD / 2 - 2 * _THIRD**2 / 3 + 5 * _THIRD**3 / 16,
    13 * _THIRD**2 / 48 - 3 * _THIRD**3 / 5,
    61 * _THIRD**3 / 240,
)


def utm(longitude: float, latitude: float, zone: int) -> tuple[float, float]:
    """Return the easting and northing on the northern half of the earth."""
    away = radians(longitude - (zone * 6 - 183))
    sine = sin(radians(latitude))
    bend = 2 * sqrt(_THIRD) / (1 + _THIRD)
    t = sinh(atanh(sine) - bend * atanh(bend * sine))
    # The angles on a sphere that is not turned.
    xi = atan2(t, cos(away))
    eta = atanh(sin(away) / hypot(1, t))
    east, north = eta, xi
    for i, factor in enumerate(_SERIES, 1):
        east += factor * cos(2 * i * xi) * sinh(2 * i * eta)
        north += factor * sin(2 * i * xi) * cosh(2 * i * eta)
    return 500_000 + 0.9996 * _MEAN * east, 0.9996 * _MEAN * north


def mercator(longitude: float, latitude: float, zoom: int) -> tuple[float, float]:
    """Return a place on the map of the web, in tiles."""
    size = 2**zoom
    x = (longitude + 180) / 360 * size
    y = (1 - asinh(tan(radians(latitude))) / pi) / 2 * size
    return x, y
