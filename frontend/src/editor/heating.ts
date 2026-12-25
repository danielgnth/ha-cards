import { html, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { DraftHeating } from "./protocol.generated";
import { EditorSections } from "./sections";

/** The heating sections of a room. */
@customElement("rp-editor-heating")
export class EditorHeating extends EditorSections<DraftHeating> {
  /** The first section uses the sensors of the area, unless it has its own. */
  @property({ attribute: false }) hasArea = false;

  protected override get addLabel(): string {
    return this.texts.add_heating;
  }

  protected override renderContent(section: DraftHeating, index: number): TemplateResult {
    const sensor = (name: string): object => ({
      name,
      selector: { entity: { filter: { domain: "sensor", device_class: name } } },
    });
    const schema = [
      { name: "name", selector: { text: {} } },
      { name: "climate", selector: { entity: { filter: { domain: "climate" } } } },
      ...(section.climate ? [{ name: "climate_target", selector: { boolean: {} } }] : []),
      sensor("temperature"),
      sensor("humidity"),
    ];
    return html`
      <ha-form
        data-index=${index}
        .hass=${this.hass}
        .data=${section.climate ? { climate_target: true, ...section } : section}
        .schema=${schema}
        .computeLabel=${this.labels(this.hasArea && index === 0)}
        @value-changed=${this.changeFields}
      ></ha-form>
    `;
  }

  private labels(usesArea: boolean): (field: { name: string }) => string {
    const { texts } = this;
    const labels: Record<string, string> = {
      name: texts.heating_name,
      climate: texts.climate,
      climate_target: texts.climate_target,
      temperature: usesArea ? texts.temperature : texts.heating_temperature,
      humidity: usesArea ? texts.humidity : texts.heating_humidity,
    };
    return ({ name }) => labels[name] ?? name;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-heating": EditorHeating;
  }
}
