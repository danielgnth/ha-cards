"""Locates the compiled frontend, or the development server replacing it."""

from dataclasses import dataclass
import hashlib
import json
from pathlib import Path
from typing import Final, Self

from .const import STATIC_URL

ASSET_DIRECTORY: Final = Path(__file__).parent / "frontend"

_DASHBOARDS_ENTRY: Final = "src/entries/dashboards.ts"
_LOVELACE_ENTRY: Final = "src/entries/lovelace.ts"
_WALL_ENTRY: Final = "src/entries/wall.ts"
_EDITOR_ENTRY: Final = "src/entries/editor.ts"
_AREAS_ENTRY: Final = "src/entries/areas.ts"
_PREVIEW_ENTRY: Final = "src/entries/preview.ts"


class AssetsMissingError(Exception):
    """The frontend has not been built."""


@dataclass(frozen=True, slots=True)
class Page:
    """The scripts of a page we serve ourselves."""

    modules: tuple[str, ...]
    preloads: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class Assets:
    """URLs of everything browsers have to load."""

    build: str
    dashboards_module: str
    """For all pages of Home Assistant. Loads the next one when it is time."""
    lovelace_module: str
    editor_module: str
    areas_module: str
    wall: Page
    preview: Page

    @classmethod
    def from_build(cls, directory: Path = ASSET_DIRECTORY) -> Self:
        """Read the manifest written by the build. Does blocking I/O."""
        try:
            content = (directory / "manifest.json").read_bytes()
        except FileNotFoundError as err:
            raise AssetsMissingError(directory) from err
        manifest = json.loads(content)

        def url(key: str) -> str:
            return f"{STATIC_URL}/{manifest[key]['file']}"

        def imports(key: str) -> list[str]:
            found: list[str] = []
            for imported in manifest[key].get("imports", ()):
                for item in (imported, *imports(imported)):
                    if item not in found:
                        found.append(item)
            return found

        def page(key: str) -> Page:
            return Page((url(key),), tuple(url(item) for item in imports(key)))

        return cls(
            # File names contain content hashes, so this changes with any of them.
            build=hashlib.sha256(content).hexdigest()[:12],
            dashboards_module=url(_DASHBOARDS_ENTRY),
            lovelace_module=url(_LOVELACE_ENTRY),
            editor_module=url(_EDITOR_ENTRY),
            areas_module=url(_AREAS_ENTRY),
            wall=page(_WALL_ENTRY),
            preview=page(_PREVIEW_ENTRY),
        )

    @classmethod
    def from_dev_server(cls, dev_server: str) -> Self:
        """Load the sources from Vite, with hot reload."""
        base = dev_server.rstrip("/")

        def page(entry: str) -> Page:
            return Page((f"{base}/@vite/client", f"{base}/{entry}"))

        return cls(
            build="development",
            dashboards_module=f"{base}/{_DASHBOARDS_ENTRY}",
            lovelace_module=f"{base}/{_LOVELACE_ENTRY}",
            editor_module=f"{base}/{_EDITOR_ENTRY}",
            areas_module=f"{base}/{_AREAS_ENTRY}",
            wall=page(_WALL_ENTRY),
            preview=page(_PREVIEW_ENTRY),
        )
