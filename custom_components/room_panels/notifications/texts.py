"""Texts that displays do not write themselves, because they are also spoken."""

from typing import Final

_TEXTS: Final = {
    "en": {
        "doorbell": "Someone is at the door",
        "open_since": "Open since {time}",
        "open_for": "{name} has been open for {minutes} minutes.",
    },
    "de": {
        "doorbell": "Jemand ist an der Tür",
        "open_since": "Offen seit {time} Uhr",
        "open_for": "{name} ist seit {minutes} Minuten offen.",
    },
}


def text(language: str, key: str, **values: str | int) -> str:
    """Return a text in the language of a display."""
    texts = _TEXTS["de" if language.lower().startswith("de") else "en"]
    return texts[key].format(**values)
