import { html, type TemplateResult } from "lit";
import { customElement } from "lit/decorators.js";
import { withLights } from "./draft";
import { type Field, switchField, textField } from "./fields";
import type { DraftItem, DraftLighting } from "./protocol.generated";
import { DEFAULTS } from "./protocol.generated";
import { EditorSections, indexOf } from "./sections";
import "./items";

/** Lamps on a smart plug or relay are switches in Home Assistant. */
const DOMAINS = ["light", "switch"];

const NAME_FIELDS: readonly Field<keyof DraftLighting>[] = [textField("name", "lights_name")];
const SWITCH_FIELDS: readonly Field<keyof DraftLighting>[] = [
  switchField("lights_buttons"),
  switchField("lights_collapsed"),
];

/** The sections for lights of a room. Lights can be dragged from one to another. */
@customElement("rp-editor-lighting")
export class EditorLighting extends EditorSections<DraftLighting> {
  protected override get addLabel(): string {
    return this.texts.add_lighting;
  }

  protected override renderContent(section: DraftLighting, index: number): TemplateResult {
    const { hass, texts } = this;
    return html`
      <rp-editor-fields
        data-index=${index}
        .hass=${hass}
        .texts=${texts}
        .data=${section}
        .fields=${NAME_FIELDS}
        @fields-changed=${this.changeFields}
      ></rp-editor-fields>
      <rp-editor-items
        data-list="lights"
        data-index=${index}
        .hass=${hass}
        .texts=${texts}
        .items=${section.lights ?? []}
        .domain=${DOMAINS}
        .addLabel=${texts.add_light}
        .group=${"lights"}
        @items-changed=${this.changeLights}
      ></rp-editor-items>
      <rp-editor-fields
        data-index=${index}
        .hass=${hass}
        .texts=${texts}
        .data=${{ ...DEFAULTS.DraftLighting, ...section }}
        .fields=${SWITCH_FIELDS}
        @fields-changed=${this.changeFields}
      ></rp-editor-fields>
    `;
  }

  private changeLights(event: CustomEvent<readonly DraftItem[]>): void {
    this.announce(withLights(this.sections, indexOf(event), event.detail));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-lighting": EditorLighting;
  }
}
