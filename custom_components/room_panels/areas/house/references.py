"""Find unresolved references and follow renamed entities in a house."""

from copy import deepcopy

from custom_components.room_panels.const import DOMAIN
from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er

from .model import AreaSettings, HintKind, House, HouseHint


def renamed(house: House, old: str, new: str) -> House:
    """Rename only references, preserving labels and schedule values."""
    updated = deepcopy(house)
    if updated["alarm"] == old:
        updated["alarm"] = new
    for settings in updated["areas"].values():
        _rename_settings(settings, old, new)
    for opening in updated["openings"]:
        if opening.get("contact") == old:
            opening["contact"] = new
        if opening.get("second_contact") == old:
            opening["second_contact"] = new
        if opening.get("shutter") == old:
            opening["shutter"] = new
    _rename_plans(updated, old, new)
    _rename_conditions(updated, old, new)
    return updated


def _rename_settings(settings: AreaSettings, old: str, new: str) -> None:
    lights = settings.get("lights", [])
    for light in lights:
        if light["entity"] == old:
            light["entity"] = new
    if lights:
        settings["lights"] = list({light["entity"]: light for light in lights}.values())
    if (heating := settings.get("heating")) and heating.get("climate") == old:
        heating["climate"] = new
    if (presence := settings.get("presence")) and "sensors" in presence:
        presence["sensors"] = list(
            dict.fromkeys(
                new if sensor == old else sensor for sensor in presence["sensors"]
            )
        )


def _rename_conditions(updated: House, old: str, new: str) -> None:
    for layer in updated["schedules"]:
        if condition := layer["condition"]:
            for key, value in condition["options"].items():
                if value == old:
                    condition["options"][key] = new


class _Hints:
    def __init__(self, hass: HomeAssistant, house: House, areas: set[str]) -> None:
        self.hass = hass
        self.house = house
        self.areas = areas
        self.known = areas.union(group["id"] for group in house["groups"])
        self.found: dict[tuple[HintKind, str, str | None], HouseHint] = {}

    def add(self, kind: HintKind, subject: str, area: str | None) -> None:
        self.found[kind, subject, area] = {
            "kind": kind,
            "subject": subject,
            "area": area,
        }

    def check(self, entity: str | None, area: str | None) -> None:
        if not entity:
            return
        entry = er.async_get(self.hass).async_get(entity)
        if entry and entry.platform == DOMAIN:
            return
        if not entry and self.hass.states.get(entity) is None:
            self.add("entity_missing", entity, area)
        elif entry and not er.async_get_effective_area_id(self.hass, entry):
            self.add("without_area", entity, area)

    def plans(self) -> set[str]:
        placed: set[str | None] = set()
        for plan in self.house["plans"]:
            for item in plan["items"]:
                placed.add(item["entity"])
                for target in item.get("targets", []):
                    self.check(target["x"], None)
                    self.check(target["y"], None)
                self.check(item["entity"], None)
            for room in plan["rooms"]:
                if room["area"] not in self.known:
                    self.add("without_area", room["id"], room["area"])
        for tracker in self.house["trackers"]:
            self.check(tracker["entity"], None)
        for group in self.house["groups"]:
            for member in group["areas"]:
                if member not in self.areas:
                    self.add("without_area", group["id"], member)
        return {entity for entity in placed if entity}

    def settings(self, placed: set[str]) -> None:
        enabled = self.house["plugins"]
        drawn = {room["area"] for plan in self.house["plans"] for room in plan["rooms"]}
        for area, settings in self.house["areas"].items():
            if area not in self.known:
                self.add("without_area", area, area)
            if "lights" in enabled:
                for light in settings.get("lights", []):
                    self.check(light["entity"], area)
                    if area in drawn and light["entity"] not in placed:
                        self.add("light_not_placed", light["entity"], area)
            if "heating" in enabled:
                self.check(settings.get("heating", {}).get("climate"), area)
            if "presence" in enabled:
                for entity in settings.get("presence", {}).get("sensors", []):
                    self.check(entity, area)

    def schedules(self) -> None:
        for layer in self.house["schedules"]:
            for change in layer.get("presets", []):
                if change["target"] and change["target"] not in self.known:
                    self.add("without_area", change["target"], change["target"])
            for rows in layer["rows"].values():
                for row in rows:
                    for area in (row["target"], *row["except_areas"]):
                        if area and area not in self.known:
                            self.add("without_area", area, area)

    def openings(self) -> None:
        for opening in self.house["openings"]:
            area = opening["area"]
            if area not in self.known:
                self.add("without_area", opening["id"], area)
            # Few people want to know whether a door inside the house is open.
            if opening["kind"] in ("window", "garage") and not (
                opening.get("contact") or opening.get("second_contact")
            ):
                self.add("contact_missing", opening["id"], area)
            self.check(opening.get("contact"), area)
            self.check(opening.get("second_contact"), area)
            self.check(opening.get("shutter"), area)


def hints(hass: HomeAssistant, house: House, areas: set[str]) -> list[HouseHint]:
    """Point out missing sources, unassigned areas and incomplete plans."""
    checks = _Hints(hass, house, areas)
    checks.settings(checks.plans())
    if "openings" in house["plugins"]:
        checks.openings()
    if "schedules" in house["plugins"]:
        checks.schedules()
    if "alarm" in house["plugins"]:
        checks.check(house["alarm"], None)
    return list(checks.found.values())


def _rename_plans(updated: House, old: str, new: str) -> None:
    for plan in updated["plans"]:
        for item in plan["items"]:
            if item["entity"] == old:
                item["entity"] = new
            for target in item.get("targets", []):
                for axis in ("x", "y"):
                    if target[axis] == old:
                        target[axis] = new
    for tracker in updated["trackers"]:
        if tracker["entity"] == old:
            tracker["entity"] = new
