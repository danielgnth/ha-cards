"""Room Panels: fast per-room dashboards, made for wall displays."""

from homeassistant.components.frontend import add_extra_js_url, remove_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.start import async_at_started
from homeassistant.helpers.typing import ConfigType

from .areas.entity import setup_devices
from .areas.manager import DATA_AREAS, AreaManager
from .areas.websocket import async_register_areas
from .assets import ASSET_DIRECTORY, Assets, AssetsMissingError
from .assistant.api import async_register_assistant
from .const import CONF_DEV_SERVER, DOMAIN, STATIC_URL
from .displays.pairing import DATA_PAIRING, DisplayPairing
from .displays.sidebar import DATA_SIDEBAR, Sidebar
from .displays.views import PairingClaimView, PairingView, PreviewView, WallView
from .displays.websocket import async_register_commands
from .editor.websocket import async_register_editor
from .notifications.center import DATA_NOTIFICATIONS, NotificationCenter
from .notifications.reminders import Reminders
from .notifications.services import async_register_services
from .rooms.registry import DATA_REGISTRY, RoomRegistry
from .rooms.store import (
    async_migrate_layout,
    async_migrate_sections,
    async_migrate_subentries,
    load_rooms,
    stored_defaults,
)
from .screens.keeper import DATA_SCREENS, ScreenKeeper

LAYOUT_VERSION = 2
PLATFORMS = (Platform.BINARY_SENSOR, Platform.SENSOR, Platform.SWITCH)
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Set up what cannot be removed again: routes and commands."""
    manager = AreaManager(hass)
    await manager.async_load()
    hass.data[DATA_AREAS] = manager
    async_register_areas(hass)
    hass.data[DATA_REGISTRY] = RoomRegistry(hass)
    hass.data[DATA_SIDEBAR] = Sidebar(hass)
    hass.data[DATA_PAIRING] = DisplayPairing(hass)
    hass.data[DATA_SCREENS] = ScreenKeeper(hass)
    hass.data[DATA_NOTIFICATIONS] = NotificationCenter(hass)
    if await hass.async_add_executor_job(ASSET_DIRECTORY.is_dir):
        await hass.http.async_register_static_paths(
            [StaticPathConfig(STATIC_URL, str(ASSET_DIRECTORY), cache_headers=True)]
        )
    hass.http.register_view(WallView())
    hass.http.register_view(PreviewView())
    hass.http.register_view(PairingView())
    hass.http.register_view(PairingClaimView())
    async_register_commands(hass)
    async_register_editor(hass)
    async_register_assistant(hass)
    await async_register_services(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Publish the configured rooms."""
    if dev_server := entry.options.get(CONF_DEV_SERVER):
        assets = Assets.from_dev_server(dev_server)
    else:
        try:
            assets = await hass.async_add_executor_job(Assets.from_build)
        except AssetsMissingError as err:
            raise ConfigEntryError(
                translation_domain=DOMAIN, translation_key="assets_missing"
            ) from err

    rooms = load_rooms(entry)

    add_extra_js_url(hass, assets.dashboards_module)
    entry.async_on_unload(lambda: remove_extra_js_url(hass, assets.dashboards_module))

    sidebar = hass.data[DATA_SIDEBAR]
    await sidebar.async_show(rooms, assets)
    entry.async_on_unload(sidebar.async_unload)

    registry = hass.data[DATA_REGISTRY]
    registry.async_load(rooms, assets, stored_defaults(entry)["language"])
    entry.async_on_unload(registry.async_unload)

    screens = hass.data[DATA_SCREENS]
    screens.async_start(rooms)
    entry.async_on_unload(screens.async_stop)

    hass.data[DATA_NOTIFICATIONS].async_retain_rooms([room.slug for room in rooms])
    reminders = Reminders(hass, rooms)
    reminders.async_start()
    entry.async_on_unload(reminders.async_stop)

    setup_devices(hass, entry)
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)

    airing = hass.data[DATA_AREAS].airing
    entry.async_on_unload(async_at_started(hass, airing.start))
    entry.async_on_unload(airing.stop)
    schedules = hass.data[DATA_AREAS].schedules
    entry.async_on_unload(async_at_started(hass, schedules.start))
    entry.async_on_unload(schedules.stop)

    # Rooms are part of the entry, so saving one ends up here as well.
    entry.async_on_unload(entry.add_update_listener(_async_reload))
    return True


async def async_migrate_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Bring entries of older versions up to date."""
    if entry.version == 1:
        async_migrate_subentries(hass, entry)
    if entry.minor_version == 1:
        async_migrate_sections(hass, entry)
    if entry.minor_version == LAYOUT_VERSION:
        async_migrate_layout(hass, entry)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Withdraw area entities and the rooms of this entry."""
    # First, or the entities that go away would look like changes to it.
    hass.data[DATA_AREAS].airing.stop()
    hass.data[DATA_AREAS].schedules.stop()
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)


async def async_remove_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Log out the displays, and leave the sidebar."""
    # Missing if the integration was disabled since Home Assistant started.
    if sidebar := hass.data.get(DATA_SIDEBAR):
        sidebar.async_clear()
    pairing = hass.data.get(DATA_PAIRING) or DisplayPairing(hass)
    await pairing.async_remove_user(entry)


async def _async_reload(hass: HomeAssistant, entry: ConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)
