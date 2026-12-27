"""Adds the display without asking anything."""

from typing import Any

from homeassistant.config_entries import ConfigFlow, ConfigFlowResult


class ShellyFlow(ConfigFlow, domain="shelly"):
    """Adds the display."""

    async def async_step_user(
        self, _user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Add it right away."""
        return self.async_create_entry(title="Hallway display", data={})
