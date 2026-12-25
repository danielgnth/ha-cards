"""Constants for Room Panels."""

from typing import Final

DOMAIN: Final = "room_panels"

CONF_DEV_SERVER: Final = "dev_server"

CONF_ACTIONS: Final = "actions"
CONF_ANNOUNCE: Final = "announce"
CONF_AREA: Final = "area"
CONF_BATTERY_BELOW: Final = "battery_below"
CONF_BUTTON_SIZE: Final = "button_size"
CONF_CAMERA: Final = "camera"
CONF_CAMERAS: Final = "cameras"
CONF_CLIMATE: Final = "climate"
CONF_CLOCK: Final = "clock"
CONF_CLIMATE_PRESETS: Final = "climate_presets"
CONF_CLIMATE_TARGET: Final = "climate_target"
CONF_COLOR: Final = "color"
CONF_COVER_ACTIONS: Final = "cover_actions"
CONF_COVERS: Final = "covers"
CONF_COVERS_COLLAPSED: Final = "covers_collapsed"
CONF_COVER_TARGETS: Final = "cover_targets"
CONF_DEFAULTS: Final = "defaults"
CONF_DISPLAY_USER: Final = "display_user"
CONF_DOORBELLS: Final = "doorbells"
CONF_ENTITY: Final = "entity"
CONF_HEATING: Final = "heating"
CONF_HOUSE_ACTIONS: Final = "house_actions"
CONF_HUMIDITY: Final = "humidity"
CONF_ICON: Final = "icon"
CONF_IGNORED: Final = "ignored"
CONF_IS_PAGE: Final = "is_page"
CONF_LANGUAGE: Final = "language"
CONF_LAYOUT: Final = "layout"
CONF_LIGHTING: Final = "lighting"
CONF_LIGHTS: Final = "lights"
CONF_LIGHTS_BUTTONS: Final = "lights_buttons"
CONF_LIGHTS_COLLAPSED: Final = "lights_collapsed"
CONF_LINKS: Final = "links"
CONF_MEDIA_PLAYER: Final = "media_player"
CONF_NAME: Final = "name"
CONF_OPENINGS_AFTER: Final = "openings_after"
CONF_OPENINGS_IGNORED: Final = "openings_ignored"
CONF_POPUP_SPACING: Final = "popup_spacing"
CONF_ROOMS: Final = "rooms"
CONF_SCENES: Final = "scenes"
CONF_SECTION_SPACING: Final = "section_spacing"
CONF_SHOW_IN_SIDEBAR: Final = "show_in_sidebar"
CONF_STATUS: Final = "status"
CONF_STATUS_IGNORED: Final = "status_ignored"
CONF_TAB_NAME: Final = "tab_name"
CONF_TAB_NAMES: Final = "tab_names"
CONF_TAB_SIZE: Final = "tab_size"
CONF_TEMPERATURE: Final = "temperature"
CONF_TOP_SPACING: Final = "top_spacing"
CONF_TTS_ENGINE: Final = "tts_engine"

SECTIONS: Final = (
    "scenes",
    "lights",
    "covers",
    "climate",
    "actions",
    "status",
    "cameras",
)

# What a button for an action can run or switch.
ACTION_DOMAINS: Final = (
    "automation",
    "button",
    "fan",
    "input_boolean",
    "input_button",
    "light",
    "scene",
    "script",
    "switch",
)
# For the lights and covers of all rooms.
HOUSE_ACTIONS: Final = ("lights_off", "covers_close", "covers_open")
STATUS_CHECKS: Final = (
    "batteries",
    "openings",
    "locks",
    "alarms",
    "lights",
    "updates",
)
DEFAULT_BATTERY_BELOW: Final = 20

# What a button next to "open all" can trigger.
COVER_ACTION_DOMAINS: Final = (
    "automation",
    "button",
    "input_button",
    "scene",
    "script",
)

DOORBELL_DOMAINS: Final = ("binary_sensor", "event", "input_button")

# The one Home Assistant is set to. Not empty, because a room without a language
# follows the default instead.
LANGUAGE_SYSTEM: Final = "system"
LANGUAGES: Final = (LANGUAGE_SYSTEM, "de", "en")

DEFAULT_ROOM_ICON: Final = "mdi:sofa"
# In pixels, before displays scale the page.
DEFAULT_SECTION_SPACING: Final = 12
DEFAULT_TOP_SPACING: Final = 4
DEFAULT_POPUP_SPACING: Final = 24
MAX_SPACING: Final = 120
# Heights of the buttons next to headings, and of the tabs.
DEFAULT_BUTTON_SIZE: Final = 32
DEFAULT_TAB_SIZE: Final = 36
MIN_SIZE: Final = 24
MAX_SIZE: Final = 72

STATIC_URL: Final = "/room_panels_static"
WALL_URL: Final = "/wall"
PREVIEW_URL: Final = "/room_panels/preview"
PAIRING_URL: Final = "/api/room_panels/pairing"
EDITOR_URL_PATH: Final = "room-panels"
SIDEBAR_URL_PREFIX: Final = "room-"
PANEL_ELEMENT: Final = "room-panels-panel"
EDITOR_ELEMENT: Final = "room-panels-editor"

SIGNAL_NOTIFICATIONS_CHANGED: Final = "room_panels_notifications_changed"
SIGNAL_ROOMS_CHANGED: Final = "room_panels_rooms_changed"
