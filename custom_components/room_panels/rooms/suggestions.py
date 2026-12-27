"""Section sources shared by the editor and display resolution."""

from typing import cast

from custom_components.room_panels.areas.house.geometry import surroundings
from custom_components.room_panels.areas.house.model import (
    AreaGroup,
    AreaInfo,
    House,
    HouseSnapshot,
)
from custom_components.room_panels.areas.house.suggestions import area_entities
from custom_components.room_panels.areas.manager import DATA_AREAS
from custom_components.room_panels.const import DOMAIN
from homeassistant.core import HomeAssistant
from homeassistant.helpers import entity_registry as er

from .drafts import DraftItem, RoomConfig, SectionSource, Sources
from .protocol import Section


def summary_entity(hass: HomeAssistant, key: str, metric: str) -> str | None:
    """Follow entity renames of Better Areas summaries."""
    domain = "binary_sensor" if metric == "occupied" else "sensor"
    return er.async_get(hass).async_get_entity_id(
        domain, DOMAIN, f"area_{key}_{metric}"
    )


def sources(hass: HomeAssistant, snapshot: HouseSnapshot) -> Sources:
    """List only enabled features, in the order chosen in Better Areas."""
    house = snapshot["house"]
    plugins = house["plugins"]
    result: dict[str, SectionSource] = {}
    known = {area["id"] for area in snapshot["areas"]}
    groups = [group for group in house["groups"] if group["id"] not in known]
    all_areas: list[AreaInfo | AreaGroup] = [*snapshot["areas"], *groups]
    for area in all_areas:
        key = area["id"]
        settings = house["areas"].get(key, {})
        items: dict[Section, list[DraftItem]] = {}
        if "lights" in plugins:
            items["lights"] = [
                cast(DraftItem, light.copy()) for light in settings.get("lights", [])
            ]
        if "openings" in plugins:
            items["covers"] = _shutters(house, key)
        if "heating" in plugins and (
            climate := settings.get("heating", {}).get("climate")
        ):
            items["climate"] = [{"entity": climate}]
        entries = area_entities(hass, key)
        items["scenes"] = [
            {"entity": entry.entity_id} for entry in entries if entry.domain == "scene"
        ]
        items["cameras"] = [
            {"entity": entry.entity_id} for entry in entries if entry.domain == "camera"
        ]
        result[key] = {
            "id": key,
            "name": area["name"],
            "icon": area["icon"],
            "items": items,
            "temperature": area["temperature"]
            if "areas" not in area
            else summary_entity(hass, key, "temperature"),
            "humidity": area["humidity"]
            if "areas" not in area
            else summary_entity(hass, key, "humidity"),
        }
    _expand_groups(groups, result)
    return {
        "areas": list(result.values()),
        "plans": [
            {
                "id": plan["id"],
                "name": plan["name"],
                "areas": list(
                    dict.fromkeys(r["area"] for r in plan["rooms"] if r["area"])
                ),
                "outdoors": plan["building"] is None,
                "buildings": [
                    {"id": b["id"], "name": b["name"]}
                    for b in house["buildings"]
                    if plan["building"] is None and surroundings(house, b)
                ],
            }
            for plan in house["plans"]
        ],
    }


def _expand_groups(groups: list[AreaGroup], result: dict[str, SectionSource]) -> None:
    for group in groups:
        target = result[group["id"]]["items"]
        own_heating = bool(target.get("climate"))
        if not own_heating:
            result[group["id"]]["members"] = list(group["areas"])
        for member in group["areas"]:
            if member in result:
                for kind, rows in result[member]["items"].items():
                    if kind == "climate" and own_heating:
                        continue
                    target.setdefault(kind, []).extend(rows)


def async_suggest_room(hass: HomeAssistant, area_id: str) -> RoomConfig:
    """Start with live references, leaving item order to the area."""
    catalogue = sources(hass, hass.data[DATA_AREAS].snapshot())
    source = next(a for a in catalogue["areas"] if a["id"] == area_id)
    kinds: tuple[Section, ...] = ("scenes", "lights", "covers", "climate", "cameras")
    return {
        "sections": [
            {
                "id": kind,
                "kind": kind,
                "column": "left" if kind in ("scenes", "lights") else "right",
                "areas": [area_id],
            }
            for kind in kinds
            if source["items"].get(kind)
            or (kind == "climate" and (source["temperature"] or source["humidity"]))
        ]
    }


def _shutters(house: House, key: str) -> list[DraftItem]:
    shutters: dict[str, DraftItem] = {}
    for opening in house["openings"]:
        entity = opening.get("shutter")
        if opening["area"] == key and entity and entity not in shutters:
            shutter: DraftItem = {"entity": entity}
            if name := opening.get("name"):
                shutter["name"] = name
            shutters[entity] = shutter
    return list(shutters.values())
