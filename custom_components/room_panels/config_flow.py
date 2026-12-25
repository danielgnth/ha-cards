"""Config flow. Rooms are set up in the editor in the sidebar."""

from typing import Any, override

import probatio
from yarl import URL

from homeassistant.config_entries import (
    ConfigEntry,
    ConfigEntryState,
    ConfigFlow,
    ConfigFlowResult,
    OptionsFlow,
)
from homeassistant.core import callback
from homeassistant.helpers import selector

from .const import CONF_DEV_SERVER, CONF_ROOMS, DOMAIN


class RoomPanelsConfigFlow(ConfigFlow, domain=DOMAIN):
    """Adds the integration. There is nothing to ask."""

    VERSION = 2
    MINOR_VERSION = 2

    @override
    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Create the entry."""
        if user_input is None:
            return self.async_show_form(step_id="user")
        return self.async_create_entry(title="Room Panels", data={CONF_ROOMS: {}})

    @staticmethod
    @callback
    @override
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        """Return the options flow."""
        return RoomPanelsOptionsFlow()


class RoomPanelsOptionsFlow(OptionsFlow):
    """Lets developers load the frontend from their machine."""

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Ask for the development server."""
        errors: dict[str, str] = {}
        if user_input is not None:
            try:
                options = _dev_server_options(user_input.get(CONF_DEV_SERVER))
            except ValueError:
                errors[CONF_DEV_SERVER] = "invalid_url"
            else:
                if self.config_entry.state is not ConfigEntryState.LOADED:
                    # Without a build the entry failed to load. It listens to changes
                    # only while loaded, and this is how to get it to load.
                    self.hass.config_entries.async_update_entry(
                        self.config_entry, options=options
                    )
                    self.hass.config_entries.async_schedule_reload(
                        self.config_entry.entry_id
                    )
                return self.async_create_entry(data=options)
        return self.async_show_form(
            step_id="init",
            data_schema=self.add_suggested_values_to_schema(
                probatio.Schema(
                    {
                        probatio.Optional(CONF_DEV_SERVER): selector.TextSelector(
                            selector.TextSelectorConfig(
                                type=selector.TextSelectorType.URL
                            )
                        )
                    }
                ),
                user_input or self.config_entry.options,
            ),
            errors=errors,
        )


def _dev_server_options(value: str | None) -> dict[str, str]:
    """Return the options for a development server, reduced to its origin.

    Raises ValueError for anything else. The address ends up in a public page, so
    it must not contain credentials or tokens.
    """
    if not value:
        return {}
    url = URL(value.strip())
    if (
        url.scheme not in ("http", "https")
        or not url.host
        or url.user is not None
        or url.password is not None
        or url.query_string
        or url.fragment
        or url.path not in ("", "/")
    ):
        raise ValueError(value)
    return {CONF_DEV_SERVER: str(url.origin())}
