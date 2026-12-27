"""Resolves `mdi:` icons to SVG paths, so panels need no icon set."""

from bisect import bisect_right
from collections.abc import Iterable
import json
import logging
from pathlib import Path
from typing import Final

from homeassistant.core import HomeAssistant

_LOGGER = logging.getLogger(__name__)

_PREFIX: Final = "mdi:"


class IconLibrary:
    """Reads icons from the files the Home Assistant frontend ships.

    Those are split into alphabetical parts. Only the parts in use are read and
    only the requested icons are kept in memory.
    """

    def __init__(self, hass: HomeAssistant, directory: Path | None = None) -> None:
        """Initialize the library."""
        self._hass = hass
        self._directory = directory
        self._paths: dict[str, str | None] = {}

    async def async_resolve(self, icons: Iterable[str | None]) -> dict[str, str]:
        """Return the SVG paths of all icons that are known."""
        wanted = {icon for icon in icons if icon}
        if missing := wanted - self._paths.keys():
            self._paths.update(
                await self._hass.async_add_executor_job(self._load, missing)
            )
        return {icon: path for icon in wanted if (path := self._paths[icon])}

    def _load(self, icons: set[str]) -> dict[str, str | None]:
        """Read icons from disk. Unknown ones are remembered as `None`."""
        found: dict[str, str | None] = dict.fromkeys(icons)
        by_file: dict[str, set[str]] = {}
        try:
            directory = self._directory or _frontend_icon_directory()
            metadata = json.loads((directory / "iconMetadata.json").read_bytes())
            parts = metadata["parts"]
            starts = [part.get("start", "") for part in parts]
            for icon in icons:
                if icon.startswith(_PREFIX):
                    name = icon.removeprefix(_PREFIX)
                    part = parts[bisect_right(starts, name) - 1]
                    by_file.setdefault(part["file"], set()).add(name)
            for file, names in by_file.items():
                content = json.loads((directory / f"{file}.json").read_bytes())
                for name in names:
                    found[f"{_PREFIX}{name}"] = content.get(name)
        except (ImportError, OSError, ValueError, KeyError) as err:
            # Panels fall back to their built-in icons.
            _LOGGER.warning("Could not read the frontend's icons: %s", err)
        return found


def _frontend_icon_directory() -> Path:
    # Not importable in every environment, and only needed for custom icons.
    import hass_frontend  # noqa: PLC0415

    return Path(hass_frontend.where()) / "static" / "mdi"
