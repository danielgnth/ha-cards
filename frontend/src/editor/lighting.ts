import { html, type TemplateResult } from "lit";
import { customElement } from "lit/decorators.js";
import type { DraftLighting } from "./draft";
import type { DraftItem } from "./draft-items";
import { EditorSections } from "./sections";
import "./items";

/** Lamps on a smart plug or relay are switches in Home Assistant. */
const DOMAINS = ["light", "switch"];

/** The sections for lights of a room. */
@customElement("rp-editor-lighting")
export class EditorLighting extends EditorSections<DraftLighting> {
  protected override get addLabel(): string {
    return this.texts.add_lighting;
  }

  protected override renderContent(section: DraftLighting, index: number): TemplateResult {
    const { texts } = this;
    return html`
      ${this.renderFields(section, index, [{ name: "name", selector: { text: {} } }])}
      <rp-editor-items
        data-list="lights"
        data-index=${index}
        .hass=${this.hass}
        .texts=${texts}
        .items=${section.lights ?? []}
        .domain=${DOMAINS}
        .addLabel=${texts.add_light}
        @items-changed=${this.changeLights}
      ></rp-editor-items>
      ${this.renderFields({ lights_buttons: true, ...section }, index, [
        { name: "lights_buttons", selector: { boolean: {} } },
        { name: "lights_collapsed", selector: { boolean: {} } },
      ])}
    `;
  }

  private renderFields(
    section: DraftLighting,
    index: number,
    schema: readonly object[],
  ): TemplateResult {
    return html`
      <ha-form
        data-index=${index}
        .hass=${this.hass}
        .data=${section}
        .schema=${schema}
        .computeLabel=${this.label}
        @value-changed=${this.changeFields}
      ></ha-form>
    `;
  }

  private get label(): (field: { name: string }) => string {
    const { texts } = this;
    const labels: Record<string, string> = {
      name: texts.lights_name,
      lights_buttons: texts.lights_buttons,
      lights_collapsed: texts.lights_collapsed,
    };
    return ({ name }) => labels[name] ?? name;
  }

  private changeLights(event: CustomEvent<readonly DraftItem[]>): void {
    this.change(event, { lights: event.detail });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-lighting": EditorLighting;
  }
}
