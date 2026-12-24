"""Constants for Room Panels."""

from typing import Final

DOMAIN: Final = "room_panels"

CONF_DEV_SERVER: Final = "dev_server"

CONF_AREA: Final = "area"
CONF_CLIMATE: Final = "climate"
CONF_CLOCK: Final = "clock"
CONF_CLIMATE_PRESETS: Final = "climate_presets"
CONF_COLOR: Final = "color"
CONF_COVERS: Final = "covers"
CONF_COVER_TARGETS: Final = "cover_targets"
CONF_DISPLAY_USER: Final = "display_user"
CONF_ENTITY: Final = "entity"
CONF_HUMIDITY: Final = "humidity"
CONF_ICON: Final = "icon"
CONF_LAYOUT: Final = "layout"
CONF_LIGHTS: Final = "lights"
CONF_LINKS: Final = "links"
CONF_NAME: Final = "name"
CONF_ROOMS: Final = "rooms"
CONF_SCENES: Final = "scenes"
CONF_SHOW_IN_SIDEBAR: Final = "show_in_sidebar"
CONF_TEMPERATURE: Final = "temperature"

SECTIONS: Final = ("scenes", "lights", "covers", "climate")

DEFAULT_ROOM_ICON: Final = "mdi:sofa"

STATIC_URL: Final = "/room_panels_static"
WALL_URL: Final = "/wall"
PREVIEW_URL: Final = "/room_panels/preview"
PAIRING_URL: Final = "/api/room_panels/pairing"
EDITOR_URL_PATH: Final = "room-panels"
SIDEBAR_URL_PREFIX: Final = "room-"
PANEL_ELEMENT: Final = "room-panels-panel"
EDITOR_ELEMENT: Final = "room-panels-editor"

SIGNAL_ROOMS_CHANGED: Final = "room_panels_rooms_changed"
