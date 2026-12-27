"""Offers the reports as tools to language models.

The MCP server of Home Assistant shares them with programs that an administrator
connects. Voice assistants only get them if somebody chooses that.
"""

import json
from typing import Any, Final, cast, override

import probatio

from custom_components.room_panels.const import DOMAIN
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.json import json_dumps
from homeassistant.helpers.llm import (
    API,
    APIInstance,
    LLMContext,
    Tool,
    ToolAnnotations,
    ToolInput,
    ToolResult,
    async_register_api,
)

from .reports import (
    PARTS,
    NothingToReportError,
    Report,
    async_chauffage,
    async_house,
    async_overview,
    async_panel,
    async_schedules,
)

_PROMPT: Final = (
    "Room Panels shows panels on wall displays. Better Areas describes the house for "
    "them: its areas, windows, floor plans and schedules. These tools only read. Start "
    "with the overview."
)


class ReportTool(Tool):
    """Answers with a report."""

    integration = DOMAIN
    annotations = ToolAnnotations(
        read_only=True, destructive=False, idempotent=True, open_world=False
    )

    def __init__(
        self,
        name: str,
        title: str,
        description: str,
        report: Report,
        parameters: dict[Any, Any] | None = None,
    ) -> None:
        """Describe what it answers."""
        self.name = f"{DOMAIN}__{name}"
        self.title = title
        self.description = description
        self.parameters = probatio.Schema(parameters or {})
        self._report = report

    @override
    async def async_call(
        self, hass: HomeAssistant, tool_input: ToolInput, llm_context: LLMContext
    ) -> ToolResult:
        """Answer administrators, as they can see all of this anyway."""
        context = llm_context.context
        user = (
            await hass.auth.async_get_user(context.user_id)
            if context and context.user_id
            else None
        )
        if user is None or not user.is_admin:
            return _failed("Only administrators can look at the setup")
        try:
            answer = await self._report(hass, self.parameters(tool_input.tool_args))
        except (NothingToReportError, probatio.Invalid) as err:
            return _failed(str(err))
        # Dates and the like become text.
        return ToolResult(data=cast(dict[str, Any], json.loads(json_dumps(answer))))


def _failed(reason: str) -> ToolResult:
    return ToolResult(data={"error": reason}, error=True)


def _tools() -> list[Tool]:
    return [
        ReportTool(
            "get_overview",
            "Get overview",
            "What is set up in Room Panels and Better Areas: version, areas with "
            "their thermostats and lights, floor plans, schedules, panels, displays, "
            "and what still has to be sorted out.",
            async_overview,
        ),
        ReportTool(
            "get_house",
            "Get part of the house",
            "A part of the house in Better Areas, exactly as it is stored. Plans can "
            "be long, so give the id of one if you know it.",
            async_house,
            {
                probatio.Required("part"): probatio.In(PARTS),
                probatio.Optional("plan"): str,
            },
        ),
        ReportTool(
            "get_panel",
            "Get panel",
            "The settings of a panel, exactly as they are stored, and the global ones.",
            async_panel,
            {probatio.Required("panel"): str},
        ),
        ReportTool(
            "get_schedule_state",
            "Get state of the schedules",
            "What the schedules for heating and shutters want in each area right now, "
            "for what reason, and for the whole day.",
            async_schedules,
        ),
        ReportTool(
            "preview_chauffage_import",
            "Preview import from Chauffage",
            "What taking over the schedules of Chauffage would result in, and which "
            "thermostats it would skip. Changes nothing.",
            async_chauffage,
        ),
    ]


class RoomPanelsAPI(API):
    """All tools of Room Panels."""

    @override
    async def async_get_api_instance(self, llm_context: LLMContext) -> APIInstance:
        """Return the tools."""
        return APIInstance(
            api=self, api_prompt=_PROMPT, llm_context=llm_context, tools=_tools()
        )


@callback
def async_register_assistant(hass: HomeAssistant) -> None:
    """Offer the tools for as long as Home Assistant runs."""
    async_register_api(hass, RoomPanelsAPI(hass=hass, id=DOMAIN, name="Room Panels"))
