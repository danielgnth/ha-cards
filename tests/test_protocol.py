"""Tests that keep the descriptions of a room in step with each other."""

from dataclasses import fields
import subprocess
import sys

import pytest

from custom_components.room_panels.rooms import drafts, models, store
from custom_components.room_panels.rooms.drafts import (
    SHARED_GROUPS,
    RoomConfig,
    SharedConfig,
)


def keys(schema) -> set[str]:
    return {str(key) for key in schema}


def test_every_setting_is_checked_and_typed() -> None:
    assert keys(store.SHARED_FIELDS) == set(SharedConfig.__annotations__)
    assert keys(store.ROOM_FIELDS) == set(RoomConfig.__annotations__)


def test_every_shared_setting_is_in_one_group() -> None:
    grouped = [name for group in SHARED_GROUPS.values() for name in group]
    assert sorted(grouped) == sorted(SharedConfig.__annotations__)


def test_every_setting_reaches_the_model() -> None:
    known = {field.name for field in fields(models.RoomConfig)}
    # The editor needs these alone.
    assert keys(store.ROOM_FIELDS) - known == {"is_page", "ignored"}


@pytest.mark.parametrize(
    ("field", "draft", "model"),
    [
        ("items", drafts.DraftItem, models.RoomItem),
        ("doorbells", drafts.DraftDoorbell, models.RoomDoorbell),
        ("sections", drafts.DraftSection, models.SectionConfig),
    ],
)
def test_the_rows_of_lists_match(field, draft, model) -> None:
    [row] = (
        store.SECTION_FIELDS[field] if field == "items" else store.ROOM_FIELDS[field]
    )
    typed = {
        name
        for base in (draft, *draft.__orig_bases__)
        for name in getattr(base, "__annotations__", {})
    }
    assert keys(row) == typed == {field.name for field in fields(model)} - {"content"}


def test_the_types_of_the_frontend_are_up_to_date() -> None:
    script = [sys.executable, "scripts/generate_protocol.py", "--check"]
    assert subprocess.run(script, check=False).returncode == 0  # noqa: S603
