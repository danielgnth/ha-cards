import { html, nothing, type TemplateResult } from "lit";
import type { AreaInfo, House, Opening } from "#shared/domain";
import { type AreasHass, listDomainEntities, usedBy } from "./hass";
import type { AreasTexts } from "./texts";

/** Both editors change the same links, whether or not the window is on a plan. */
export function openingFields(
  house: House,
  opening: Opening,
  areas: readonly AreaInfo[],
  source: AreasHass | undefined,
  texts: AreasTexts,
  onEntity: (event: Event) => void,
  onToggle: (event: Event) => void,
): TemplateResult {
  const contacts = listDomainEntities(source, ["binary_sensor"]);
  const field = (key: "contact" | "second_contact" | "shutter") => html`
    <div class="row">
      <div class="grow">${texts[key]}</div>
      <rp-entity-select
        .label=${texts[key]}
        data-field=${key}
        .value=${opening[key] ?? ""}
        .options=${key === "shutter" ? listDomainEntities(source, ["cover"]) : contacts}
        .used=${usedBy(house, opening, key)}
        .areas=${areas}
        .areaId=${opening.area}
        .source=${source}
        .texts=${texts}
        @change=${onEntity}
      ></rp-entity-select>
    </div>`;
  const toggle = (key: "is_alarmed" | "stays_shut", label: string) => html`
    <div class="row">
      <div class="grow">${label}</div>
      <button
        class="sw"
        role="switch"
        aria-label=${label}
        aria-checked=${Boolean(opening[key])}
        data-toggle=${key}
        data-val=${opening[key] ? "0" : "1"}
        @click=${onToggle}
      ></button>
    </div>`;
  const airing =
    house.plugins.includes("airing") &&
    house.plugins.includes("openings") &&
    opening.shutter &&
    (opening.contact || opening.second_contact);
  return html`
    ${field("contact")}
    ${opening.is_double ? field("second_contact") : nothing}
    ${field("shutter")}
    ${airing ? toggle("stays_shut", texts.stays_shut) : nothing}
    ${house.plugins.includes("alarm") ? toggle("is_alarmed", texts.secured_by_alarm) : nothing}
  `;
}
