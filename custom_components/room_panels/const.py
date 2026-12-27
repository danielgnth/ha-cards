"""Constants for Room Panels."""

from typing import Final

DOMAIN: Final = "room_panels"

# In minutes, like all times in a schedule.
DAY: Final = 24 * 60

# Keys of the config entry. Those of a room are typed in `drafts.py`.
CONF_DEFAULTS: Final = "defaults"
CONF_DEV_SERVER: Final = "dev_server"
CONF_DISPLAY_USER: Final = "display_user"
CONF_ROOMS: Final = "rooms"

STATIC_URL: Final = "/room_panels_static"
WALL_URL: Final = "/wall"
PREVIEW_URL: Final = "/room_panels/preview"
PAIRING_URL: Final = "/api/room_panels/pairing"
EDITOR_URL_PATH: Final = "room-panels"
AREAS_URL_PATH: Final = "better-areas"
SIDEBAR_URL_PREFIX: Final = "room-"
PANEL_ELEMENT: Final = "room-panels-panel"
EDITOR_ELEMENT: Final = "room-panels-editor"
AREAS_ELEMENT: Final = "room-panels-areas"

SIGNAL_NOTIFICATIONS_CHANGED: Final = "room_panels_notifications_changed"
SIGNAL_ROOMS_CHANGED: Final = "room_panels_rooms_changed"
